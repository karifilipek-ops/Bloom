-- bodymath.io Habits, file 3 of 5: XP and levels, policy version 1. Runs after 20261220000600_habits.sql.
-- Safe to run more than once: tables and functions are created or replaced, and the one-time cutover for
-- existing accounts runs only the first time (when policy version 1 is first installed).
--
-- The rules (policy 1):
--   * +35 XP when a habit is completed on its own local date (scheduled and at its target; a weekly goal's session
--     counts too). At most 3 different habits earn XP per account per local date (105 XP). One habit earns at most
--     once a date. Any habits, any categories.
--   * +45 XP once per account per week (Monday–Sunday, the account's local dates) when the week's XP goal is met.
--     The goal and its target are snapshotted when the week's first session is logged; switching or editing goals
--     only affects later weeks. Outside the daily cap. A fully rewarded week is 7 × 105 + 45 = 780 XP.
--   * Undo is a correction: a day's rewards are recalculated from what is completed (four done and one undone still
--     leaves three: 105), and a week that drops below its target loses its 45 until it qualifies again.
--   * Nothing for time passing, logging in, or missing a day. No XP for future dates (they can't be logged).
--   * Back-dating earns for 7 days: a check-in earns XP on its date or up to 6 days later (dates from log_max - 6 to
--     log_max, habit_log_max_for), and a weekly bonus is created or earned only for a week ending in that window.
--     Undoing is never limited: unchecking a check-in of any age takes its XP back, and a week that drops below its
--     target loses its bonus.
--
-- How: every change to habit_entries (and week pauses) recalculates that date and that week, in the same
-- transaction, under a per-account advisory lock, so retries and simultaneous requests can't pay twice or get past
-- the cap. Rewards are rows keyed by (account, habit, local date) and (account, week): the period a reward belongs
-- to is stored, so a time-zone change never moves or repeats one. The client never sends an XP amount.
--
-- Levels (titles and thresholds) are display: they live in assets/js/habits/logic.js (LEVELS), computed from the
-- total this database returns. Thresholds (level 1-10): 0, 300, 1,200, 2,100, 3,000, 3,900, 4,800, 5,800, 6,900, 8,100 XP;
-- the steps between levels never shrink (300, then 900 five times, then 1,000, 1,100, 1,200).

-- ---------- the reward amounts, by policy version (a grant keeps the amount it was given with) ----------
create table if not exists public.habit_xp_policy (
  version int primary key,
  habit_xp int not null check (habit_xp > 0),
  daily_rewards int not null check (daily_rewards > 0),
  weekly_xp int not null check (weekly_xp > 0),
  installed_at timestamptz not null default now()
);

-- ---------- per account: the first local date that earns XP ----------
-- Accounts that existed when XP went live start on that day (their history isn't paid out); later accounts start
-- from the beginning (row added on their first change).
create table if not exists public.habit_xp_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  xp_from date not null,
  created_at timestamptz not null default now()
);

-- ---------- habit rewards: one row per (account, habit, local date) that earned XP; at most 3 per account per date
create table if not exists public.habit_xp_awards (
  user_id uuid not null references auth.users (id) on delete cascade,
  habit_id uuid not null references public.habits (id) on delete cascade,
  local_date date not null,
  xp int not null check (xp > 0),
  policy int not null references public.habit_xp_policy (version),
  awarded_at timestamptz not null default now(),
  primary key (user_id, habit_id, local_date)
);
create index if not exists habit_xp_awards_day_idx on public.habit_xp_awards (user_id, local_date);

-- ---------- weekly bonus: one row per (account, week), with the goal and target snapshotted ----------
create table if not exists public.habit_xp_weeks (
  user_id uuid not null references auth.users (id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  goal_habit uuid references public.habits (id) on delete set null,
  target int not null check (target between 1 and 7),
  bonus int not null check (bonus > 0),             -- the policy's weekly XP when the week began
  earned boolean not null default false,
  first_earned_at timestamptz,
  policy int not null references public.habit_xp_policy (version),
  created_at timestamptz not null default now(),
  primary key (user_id, week_start)
);

-- the weekly goal chosen for the bonus (null: the first weekly goal)
alter table public.habit_settings add column if not exists xp_goal uuid references public.habits (id) on delete set null;

-- ---------- privacy: clients read their own rows only; all writes come from the functions below ----------
alter table public.habit_xp_policy enable row level security;
alter table public.habit_xp_accounts enable row level security;
alter table public.habit_xp_awards enable row level security;
alter table public.habit_xp_weeks enable row level security;
do $$
declare t text;
begin
  foreach t in array array['habit_xp_awards', 'habit_xp_weeks'] loop
    execute format('drop policy if exists "%1$s: own, testers" on public.%1$I', t);       -- the staging build's old name
    execute format('drop policy if exists "%1$s: own, with access" on public.%1$I', t);
    execute format('create policy "%1$s: own, with access" on public.%1$I for select to authenticated using (user_id = (select auth.uid()) and (select public.habit_access_ok()))', t);
  end loop;
end $$;
revoke all on public.habit_xp_policy, public.habit_xp_accounts, public.habit_xp_awards, public.habit_xp_weeks from anon, authenticated;
grant select on public.habit_xp_awards, public.habit_xp_weeks to authenticated;

-- =============================================================================================================
-- Internal (not callable by clients)
-- =============================================================================================================

-- One XP recalculation per account at a time (held until commit). Every change to a habit takes it BEFORE locking
-- the habit's row (habit_owned below), so two check-ins can never wait on each other in opposite orders.
create or replace function public.habit_xp_lock(p_user uuid) returns void
language sql security definer set search_path = public as $$
  select pg_advisory_xact_lock(hashtextextended('habit_xp:' || p_user::text, 0))
$$;

-- (replaces 20261220000600_habits.sql's version: same behavior, plus the account's XP lock first)
create or replace function public.habit_owned(p_user uuid, p_habit uuid) returns public.habits
language plpgsql security definer set search_path = public as $$
declare h public.habits;
begin
  perform public.habit_xp_lock(p_user);
  select * into h from public.habits where id = p_habit and user_id = p_user for update;
  if not found then raise exception 'habit not found' using errcode = 'P0002'; end if;
  return h;
end $$;

-- the habits completed on a date, in the order they were completed: eligible for the day's rewards
create or replace function public.habit_xp_eligible(p_user uuid, p_date date)
returns table (habit_id uuid, done_at timestamptz)
language sql stable security definer set search_path = public as $$
  select h.id, e.updated_at
    from public.habits h
    join public.habit_entries e on e.habit_id = h.id and e.local_date = p_date
    left join lateral public.habit_revision_at(h.id, p_date) r on true
   where h.user_id = p_user
     and h.start_date <= p_date and (h.archived_on is null or p_date < h.archived_on)
     and case when h.cadence = 'weekly' then e.value >= 1
              else r.target is not null and (r.days & public.habit_day_bit(p_date)) <> 0 and e.value >= r.target end
$$;

-- (Sessions before an account's first XP date don't count toward a bonus: history from before XP isn't paid.)
-- the weekly goal that earns the bonus in a week: the chosen one if it's a weekly goal active that week, else the
-- first weekly goal (by order, then age) active that week
create or replace function public.habit_xp_pick_goal(p_user uuid, p_week date) returns uuid
language sql stable security definer set search_path = public as $$
  select h.id from public.habits h
    left join public.habit_settings s on s.user_id = p_user
   where h.user_id = p_user and h.cadence = 'weekly'
     and h.start_date <= p_week + 6 and (h.archived_on is null or h.archived_on > p_week)
   order by (h.id = s.xp_goal) desc nulls last, h.sort_order, h.created_at
   limit 1
$$;

-- sessions of a weekly goal between two dates (a week, from the account's first XP date, up to today)
create or replace function public.habit_xp_sessions(p_habit uuid, p_from date, p_to date) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.habit_entries e join public.habits h on h.id = e.habit_id
   where e.habit_id = p_habit and e.local_date between p_from and p_to and e.value >= 1
     and e.local_date >= h.start_date and (h.archived_on is null or e.local_date < h.archived_on)
$$;

-- Recalculate one date's habit rewards and that week's bonus. Idempotent: the same data gives the same rewards.
-- 'today' here is the latest date that may be logged (habit_log_max_for). Rewards no longer earned are removed for any
-- date; free slots are filled only for dates from today - 6 to today; a week's bonus row is created, or earned, only
-- for a week ending on or after today - 6 (losing it is always allowed).
create or replace function public.habit_xp_sync(p_user uuid, p_date date) returns void
language plpgsql security definer set search_path = public as $$
declare
  pol public.habit_xp_policy; from_d date; today date; n int; ws date; w public.habit_xp_weeks;
  goal uuid; tgt int; ok boolean;
begin
  if p_user is null or p_date is null then return; end if;
  -- an account being deleted has nothing left to recalculate (and nothing may be added back for it)
  if not exists (select 1 from auth.users where id = p_user) then return; end if;
  -- one recalculation per account at a time (released at commit): concurrent check-ins can't pass the cap
  perform public.habit_xp_lock(p_user);
  select * into pol from public.habit_xp_policy order by version desc limit 1;
  if pol.version is null then return; end if;
  select a.xp_from into from_d from public.habit_xp_accounts a where a.user_id = p_user;
  if from_d is null then
    insert into public.habit_xp_accounts (user_id, xp_from) values (p_user, date '1900-01-01') on conflict do nothing;
    select a.xp_from into from_d from public.habit_xp_accounts a where a.user_id = p_user;
  end if;
  begin today := public.habit_log_max_for(p_user); exception when others then return; end;

  -- 1. the day: drop rewards no longer earned (any date: an undo always takes its XP back), then fill free slots in
  --    completion order (only within the 7-day window)
  delete from public.habit_xp_awards a
   where a.user_id = p_user and a.local_date = p_date
     and a.habit_id not in (select x.habit_id from public.habit_xp_eligible(p_user, p_date) x);
  if p_date >= from_d and p_date <= today and p_date >= today - 6 then
    select count(*) into n from public.habit_xp_awards a where a.user_id = p_user and a.local_date = p_date;
    if n < pol.daily_rewards then
      insert into public.habit_xp_awards (user_id, habit_id, local_date, xp, policy)
      select p_user, x.habit_id, p_date, pol.habit_xp, pol.version
        from public.habit_xp_eligible(p_user, p_date) x
       where not exists (select 1 from public.habit_xp_awards a where a.user_id = p_user and a.habit_id = x.habit_id and a.local_date = p_date)
       order by x.done_at, x.habit_id
       limit pol.daily_rewards - n
      on conflict do nothing;
    end if;
  end if;

  -- 2. the week: snapshot the goal when its first session is logged, then earned = sessions >= target (not paused)
  ws := public.habit_week_start(p_date);
  if ws + 6 >= from_d and ws <= today then
    select * into w from public.habit_xp_weeks where user_id = p_user and week_start = ws for update;
    if not found then
      if ws + 6 < today - 6 then return; end if;     -- outside the window: no new bonus row
      goal := public.habit_xp_pick_goal(p_user, ws);
      if goal is null or public.habit_xp_sessions(goal, greatest(ws, from_d), least(ws + 6, today)) = 0 then return; end if;
      tgt := coalesce((public.habit_revision_at(goal, ws)).target,
                      (public.habit_revision_at(goal, (select h.start_date from public.habits h where h.id = goal))).target, 1);
      insert into public.habit_xp_weeks (user_id, week_start, goal_habit, target, bonus, policy)
      values (p_user, ws, goal, least(7, greatest(1, tgt)), pol.weekly_xp, pol.version)
      on conflict (user_id, week_start) do nothing;
      select * into w from public.habit_xp_weeks where user_id = p_user and week_start = ws for update;
    end if;
    if w.goal_habit is null then return; end if;
    ok := public.habit_xp_sessions(w.goal_habit, greatest(ws, from_d), least(ws + 6, today)) >= w.target
          and not exists (select 1 from public.habit_week_pauses p where p.habit_id = w.goal_habit and p.week_start = ws);
    if ok and not w.earned and ws + 6 < today - 6 then ok := false; end if;   -- earned again only inside the window
    if ok is distinct from w.earned then
      update public.habit_xp_weeks set earned = ok, first_earned_at = case when ok then coalesce(first_earned_at, now()) else first_earned_at end
       where user_id = p_user and week_start = ws;
    end if;
  end if;
end $$;

-- An account's XP: total, today's habit rewards (with the cap) and this week's bonus
create or replace function public.habit_xp_state_for(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  pol public.habit_xp_policy; today date; ws date; total int; t_xp int; t_n int; credited jsonb;
  w public.habit_xp_weeks; goal uuid; tgt int; sessions int; from_d date;
begin
  select * into pol from public.habit_xp_policy order by version desc limit 1;
  if pol.version is null then return null; end if;
  begin today := public.habit_today_for(p_user); exception when others then return null; end;
  ws := public.habit_week_start(today);
  from_d := coalesce((select a.xp_from from public.habit_xp_accounts a where a.user_id = p_user), date '1900-01-01');
  select coalesce(sum(xp), 0) into total from public.habit_xp_awards where user_id = p_user;
  total := total + coalesce((select sum(bonus) from public.habit_xp_weeks where user_id = p_user and earned), 0);
  select coalesce(sum(xp), 0), count(*), coalesce(jsonb_agg(habit_id order by awarded_at, habit_id), '[]'::jsonb)
    into t_xp, t_n, credited from public.habit_xp_awards where user_id = p_user and local_date = today;
  select * into w from public.habit_xp_weeks where user_id = p_user and week_start = ws;
  if found then goal := w.goal_habit; tgt := w.target;
  else
    goal := public.habit_xp_pick_goal(p_user, ws);
    tgt := case when goal is null then null else coalesce((public.habit_revision_at(goal, ws)).target, (public.habit_revision_at(goal, today)).target) end;
  end if;
  sessions := case when goal is null then 0 else public.habit_xp_sessions(goal, greatest(ws, from_d), today) end;
  return jsonb_build_object(
    'policy', pol.version, 'total', total,
    'rules', jsonb_build_object('habit_xp', pol.habit_xp, 'daily_rewards', pol.daily_rewards, 'weekly_xp', pol.weekly_xp),
    'today', jsonb_build_object('date', today, 'xp', t_xp, 'rewards', t_n, 'max', pol.daily_rewards * pol.habit_xp, 'credited', credited),
    'week', jsonb_build_object('start', ws, 'goal', goal, 'target', tgt, 'sessions', sessions,
      'earned', coalesce(w.earned, false), 'bonus', coalesce(w.bonus, pol.weekly_xp), 'snapshot', w.week_start is not null));
end $$;

-- triggers: any change to a day's entries or a week's pause recalculates that date and week
-- (a row removed together with its habit, or with the whole account, recalculates nothing: whoever deletes a habit
-- recalculates the account's XP itself)
create or replace function public.habit_xp_on_entry() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.habits where id = old.habit_id) then return null; end if;
  if tg_op in ('INSERT', 'UPDATE') then perform public.habit_xp_sync(new.user_id, new.local_date); end if;
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and (old.local_date, old.user_id) is distinct from (new.local_date, new.user_id)) then
    perform public.habit_xp_sync(old.user_id, old.local_date);
  end if;
  return null;
end $$;
drop trigger if exists habit_entries_xp on public.habit_entries;
create trigger habit_entries_xp after insert or update or delete on public.habit_entries
  for each row execute function public.habit_xp_on_entry();

create or replace function public.habit_xp_on_pause() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.habits where id = old.habit_id) then return null; end if;
  if tg_op = 'INSERT' then perform public.habit_xp_sync(new.user_id, new.week_start); end if;
  if tg_op = 'DELETE' then perform public.habit_xp_sync(old.user_id, old.week_start); end if;
  return null;
end $$;
drop trigger if exists habit_week_pauses_xp on public.habit_week_pauses;
create trigger habit_week_pauses_xp after insert or delete on public.habit_week_pauses
  for each row execute function public.habit_xp_on_pause();

-- a changed target or schedule (it takes effect from its effective date, normally today) re-checks that date
create or replace function public.habit_xp_on_revision() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.habit_xp_sync(new.user_id, new.effective_from);
  return null;
end $$;
drop trigger if exists habit_revisions_xp on public.habit_revisions;
create trigger habit_revisions_xp after insert or update on public.habit_revisions
  for each row execute function public.habit_xp_on_revision();

-- Every check-in function returns this: the entry, and now the account's XP after the change (the page compares it
-- with what it had to show "+35 XP" or "Weekly goal complete! +45 XP" only when they were really earned).
create or replace function public.habit_entry_json(p_habit uuid, p_date date) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select jsonb_build_object('habit_id', e.habit_id, 'local_date', e.local_date, 'value', e.value, 'skipped', e.skipped, 'version', e.version)
       from public.habit_entries e where e.habit_id = p_habit and e.local_date = p_date),
    jsonb_build_object('habit_id', p_habit, 'local_date', p_date, 'value', 0, 'skipped', false, 'version', 0))
  || jsonb_build_object('xp', (select public.habit_xp_state_for(h.user_id) from public.habits h where h.id = p_habit))
$$;

-- =============================================================================================================
-- Client functions (signed-in accounts Habits is open to)
-- =============================================================================================================

create or replace function public.habit_xp_state() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u uuid := public.habit_require_user();
begin
  return public.habit_xp_state_for(u);
end $$;

-- Choose which weekly goal earns the weekly bonus. Takes effect for any week not started yet (a week whose goal
-- was already snapshotted keeps it).
create or replace function public.habit_set_xp_goal(p_habit uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := public.habit_require_user(); h public.habits := public.habit_owned(u, p_habit);
begin
  if h.cadence <> 'weekly' then raise exception 'only a weekly goal can earn the weekly bonus' using errcode = '22023'; end if;
  if h.archived_at is not null then raise exception 'habit is archived' using errcode = '22023'; end if;
  update public.habit_settings set xp_goal = h.id, updated_at = now() where user_id = u;
  return public.habit_xp_state_for(u);
end $$;

revoke all on function public.habit_xp_lock(uuid), public.habit_xp_eligible(uuid, date), public.habit_xp_pick_goal(uuid, date), public.habit_xp_sessions(uuid, date, date),
  public.habit_xp_sync(uuid, date), public.habit_xp_state_for(uuid), public.habit_xp_on_entry(), public.habit_xp_on_pause(), public.habit_xp_on_revision() from public, anon, authenticated;
revoke all on function public.habit_xp_state(), public.habit_set_xp_goal(uuid) from public, anon;
grant execute on function public.habit_xp_state(), public.habit_set_xp_goal(uuid) to authenticated;

-- =============================================================================================================
-- Install policy 1, once. Accounts that already exist start earning on their local today: history from before XP
-- isn't paid out (no XP was ever stored before this; the page only showed an estimate). Today's completions that
-- were already logged are counted once, within today's cap, and this week's goal is snapshotted if it has started.
-- =============================================================================================================
do $$
declare r record;
begin
  if exists (select 1 from public.habit_xp_policy where version = 1) then return; end if;
  insert into public.habit_xp_policy (version, habit_xp, daily_rewards, weekly_xp) values (1, 35, 3, 45);
  insert into public.habit_xp_accounts (user_id, xp_from)
  select s.user_id, (now() at time zone s.time_zone)::date from public.habit_settings s
  on conflict (user_id) do nothing;
  for r in select a.user_id, a.xp_from from public.habit_xp_accounts a loop
    perform public.habit_xp_sync(r.user_id, r.xp_from);
  end loop;
end $$;

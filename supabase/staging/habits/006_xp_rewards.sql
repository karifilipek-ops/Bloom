-- Bodymath Habits: more ways to earn XP (policy version 2). STAGING / TEST ONLY (see README). Never run on production.
-- Run after 001_habits.sql, 005_xp.sql and the main site's account tables (supabase/migrations/*.sql: profiles,
-- weight_log, saved_results) in the SAME project. Safe to run more than once: the one-time grants for existing
-- accounts happen only the first time (when policy 2 is first installed).
--
-- New rewards, all OUTSIDE the daily habit cap (habits stay 35 each, 3 a day = 105; weekly goal 45):
--   * Log your weight             +10 once per local date (the entry's date), whatever the weight did
--   * Record a body measurement   +20 once per calendar month (the entry's date), all measurement types together
--   * Create a profile            +20 once per account
--   * Save your first calculator result +20 once per account (not once per calculator)
--
-- Rules:
--   * Each reward is a row keyed by (account, kind, period): a repeat save, an edit, a refresh, or deleting and
--     re-creating the entry can't pay twice. Deleting an entry doesn't take its reward back (and re-creating it can't
--     earn again).
--   * Weight and measurements only earn for an entry dated today or in the 6 days before (the account's time zone),
--     so importing a history (CSV, Apple Health) doesn't pay out years of rewards.
--   * Linked habits ("Log my weight", "Take body measurements"): saving the entry checks the habit off for that date.
--     Only the larger reward counts: the habit's 35 replaces the 10 or 20 (if the smaller one was already credited,
--     only the difference is added). If the habit can't earn that day (daily cap reached), the 10 or 20 stays.
--   * Existing accounts: the profile and first-result rewards are granted once if the profile / a saved result already
--     exists. Weight and measurement history is not paid out.
--   * The time zone is the one saved for Habits; accounts without one use UTC.

-- X5a guard: runs only on a project marked 'staging' (see supabase/staging/README.md). Anything else: nothing changes.
do $x5a$
begin
  if to_regclass('bm_private.environment') is null then
    if to_regclass('public.profiles') is not null then
      raise exception 'UNMARKED existing database: run the marker step first (see supabase/staging/README.md). Nothing changed.';
    end if;
    raise exception 'Run setup-all.sql on a brand-new project first. Nothing changed.';
  elsif coalesce((select name from bm_private.environment), 'unknown') <> 'staging' then
    raise exception 'STAGING ONLY: this database is not marked staging. Nothing changed.';
  end if;
end $x5a$;

-- ---------- the amounts (a new policy row; grants keep the policy they were given under) ----------
alter table public.habit_xp_policy add column if not exists weight_xp int check (weight_xp > 0);
alter table public.habit_xp_policy add column if not exists measure_xp int check (measure_xp > 0);
alter table public.habit_xp_policy add column if not exists profile_xp int check (profile_xp > 0);
alter table public.habit_xp_policy add column if not exists result_xp int check (result_xp > 0);

-- ---------- body measurements: one dated value per type per day (the site has no page for these yet) ----------
create table if not exists public.body_measurements (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind        text not null check (kind in ('waist', 'hips', 'chest', 'neck', 'arm', 'forearm', 'thigh', 'calf', 'shoulders')),
  measured_on date not null check (measured_on >= date '2000-01-01'),
  value       numeric(5, 1) not null check (value > 0 and value < 500),
  unit        text not null check (unit in ('in', 'cm')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint body_measurements_one_per_day unique (user_id, kind, measured_on)
);
alter table public.body_measurements enable row level security;
drop policy if exists "Users can read their own measurements" on public.body_measurements;
create policy "Users can read their own measurements" on public.body_measurements for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Users can add their own measurements" on public.body_measurements;
create policy "Users can add their own measurements" on public.body_measurements for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Users can change their own measurements" on public.body_measurements;
create policy "Users can change their own measurements" on public.body_measurements for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "Users can delete their own measurements" on public.body_measurements;
create policy "Users can delete their own measurements" on public.body_measurements for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on table public.body_measurements from anon, authenticated;
grant select, insert, update, delete on table public.body_measurements to authenticated;
grant select, insert, update, delete on table public.body_measurements to service_role;

-- ---------- the reward ledger ----------
create table if not exists public.habit_xp_rewards (
  user_id    uuid not null references auth.users (id) on delete cascade,
  kind       text not null check (kind in ('weight', 'measure', 'profile', 'first_result')),
  period     text not null,          -- weight: the local date; measure: YYYY-MM; one-time rewards: 'once'
  local_date date,                   -- the entry's date (weight, measure)
  base       int not null check (base > 0),      -- the policy's amount when it was granted
  xp         int not null check (xp >= 0),       -- what it counts for now: base, less a linked habit's reward
  source_id  uuid,
  policy     int not null references public.habit_xp_policy (version),
  awarded_at timestamptz not null default now(),
  primary key (user_id, kind, period)
);
create index if not exists habit_xp_rewards_date_idx on public.habit_xp_rewards (user_id, local_date);
alter table public.habit_xp_rewards enable row level security;
drop policy if exists "habit_xp_rewards: own" on public.habit_xp_rewards;
create policy "habit_xp_rewards: own" on public.habit_xp_rewards for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.habit_xp_rewards from anon, authenticated;
grant select on public.habit_xp_rewards to authenticated;

-- =============================================================================================================
-- Internal (not callable by clients)
-- =============================================================================================================

-- the account's local today: its Habits time zone, else UTC
create or replace function public.habit_xp_today(p_user uuid) returns date
language sql stable security definer set search_path = public as $$
  select (now() at time zone coalesce((select time_zone from public.habit_settings where user_id = p_user), 'UTC'))::date
$$;

-- the account's first XP date (a row is added the first time; accounts that existed at install got their today)
create or replace function public.habit_xp_from(p_user uuid) returns date
language plpgsql security definer set search_path = public as $$
declare d date;
begin
  select xp_from into d from public.habit_xp_accounts where user_id = p_user;
  if d is null then
    insert into public.habit_xp_accounts (user_id, xp_from) values (p_user, date '1900-01-01') on conflict do nothing;
    select xp_from into d from public.habit_xp_accounts where user_id = p_user;
  end if;
  return d;
end $$;

-- Linked habits: a reward counts for base less the linked habit's reward on the same date (only the larger counts)
create or replace function public.habit_xp_link_sync(p_user uuid, p_date date) returns void
language sql security definer set search_path = public as $$
  update public.habit_xp_rewards r
     set xp = greatest(0, r.base - coalesce((
           select max(a.xp) from public.habit_xp_awards a join public.habits h on h.id = a.habit_id
            where a.user_id = p_user and a.local_date = p_date
              and h.template = case r.kind when 'weight' then 'weigh_in' when 'measure' then 'measure' end), 0))
   where r.user_id = p_user and r.local_date = p_date and r.kind in ('weight', 'measure')
     and r.xp is distinct from greatest(0, r.base - coalesce((
           select max(a.xp) from public.habit_xp_awards a join public.habits h on h.id = a.habit_id
            where a.user_id = p_user and a.local_date = p_date
              and h.template = case r.kind when 'weight' then 'weigh_in' when 'measure' then 'measure' end), 0))
$$;

-- Grant a reward once (a repeat does nothing), then apply the linked-habit rule for its date
create or replace function public.habit_xp_grant(p_user uuid, p_kind text, p_period text, p_date date, p_source uuid) returns void
language plpgsql security definer set search_path = public as $$
declare pol public.habit_xp_policy; amt int;
begin
  select * into pol from public.habit_xp_policy where weight_xp is not null order by version desc limit 1;
  if pol.version is null then return; end if;
  amt := case p_kind when 'weight' then pol.weight_xp when 'measure' then pol.measure_xp when 'profile' then pol.profile_xp when 'first_result' then pol.result_xp end;
  insert into public.habit_xp_rewards (user_id, kind, period, local_date, base, xp, source_id, policy)
  values (p_user, p_kind, p_period, p_date, amt, amt, p_source, pol.version)
  on conflict (user_id, kind, period) do nothing;
  if p_date is not null then perform public.habit_xp_link_sync(p_user, p_date); end if;
end $$;

-- Check off the linked habits for a date (only active ones, and only for a date that can earn: no imported history)
create or replace function public.habit_xp_check_linked(p_user uuid, p_template text, p_date date) returns void
language plpgsql security definer set search_path = public as $$
declare h public.habits; r public.habit_revisions;
begin
  for h in select * from public.habits where user_id = p_user and template = p_template
             and start_date <= p_date and (archived_on is null or p_date < archived_on) order by sort_order, created_at loop
    if h.cadence = 'daily' then
      r := public.habit_revision_at(h.id, p_date);
      if r.target is null or (r.days & public.habit_day_bit(p_date)) = 0 then continue; end if;
    end if;
    insert into public.habit_entries as e (habit_id, user_id, local_date, value) values (h.id, p_user, p_date, 1)
    on conflict (habit_id, local_date) do update set value = greatest(e.value, 1), skipped = false, version = e.version + 1, updated_at = now()
      where e.value < 1;
  end loop;
end $$;

-- an entry dated today or in the 6 days before (and not before the account's first XP date) can earn
create or replace function public.habit_xp_recent(p_user uuid, p_date date) returns boolean
language plpgsql security definer set search_path = public as $$
declare t date := public.habit_xp_today(p_user);
begin
  return p_date is not null and p_date <= t and p_date >= greatest(t - 6, public.habit_xp_from(p_user));
end $$;

-- ---------- the triggers on the account tables ----------
create or replace function public.habit_xp_on_weight() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.habit_xp_lock(new.user_id);
  if new.weight is null or new.weight <= 0 or not public.habit_xp_recent(new.user_id, new.logged_on) then return null; end if;
  perform public.habit_xp_grant(new.user_id, 'weight', new.logged_on::text, new.logged_on, new.id);
  perform public.habit_xp_check_linked(new.user_id, 'weigh_in', new.logged_on);
  return null;
end $$;

create or replace function public.habit_xp_on_measure() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.habit_xp_lock(new.user_id);
  if new.value is null or new.value <= 0 or not public.habit_xp_recent(new.user_id, new.measured_on) then return null; end if;
  perform public.habit_xp_grant(new.user_id, 'measure', to_char(new.measured_on, 'YYYY-MM'), new.measured_on, new.id);
  perform public.habit_xp_check_linked(new.user_id, 'measure', new.measured_on);
  return null;
end $$;

create or replace function public.habit_xp_on_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.habit_xp_lock(new.user_id);
  perform public.habit_xp_grant(new.user_id, 'profile', 'once', null, null);
  return null;
end $$;

create or replace function public.habit_xp_on_result() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.habit_xp_lock(new.user_id);
  perform public.habit_xp_grant(new.user_id, 'first_result', 'once', null, new.id);
  return null;
end $$;

-- a habit reward appearing or going away on a date re-applies the linked-habit rule for that date
create or replace function public.habit_xp_on_award() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then perform public.habit_xp_link_sync(old.user_id, old.local_date);
  else perform public.habit_xp_link_sync(new.user_id, new.local_date); end if;
  return null;
end $$;
drop trigger if exists habit_xp_awards_link on public.habit_xp_awards;
create trigger habit_xp_awards_link after insert or delete on public.habit_xp_awards
  for each row execute function public.habit_xp_on_award();

drop trigger if exists body_measurements_xp on public.body_measurements;
create trigger body_measurements_xp after insert on public.body_measurements
  for each row execute function public.habit_xp_on_measure();

do $$
begin
  if to_regclass('public.weight_log') is not null then
    execute 'drop trigger if exists weight_log_xp on public.weight_log';
    execute 'create trigger weight_log_xp after insert or update of weight, logged_on, unit on public.weight_log for each row execute function public.habit_xp_on_weight()';
  else raise warning 'weight_log not found: run the main site migrations on this project, then this file again'; end if;
  if to_regclass('public.profiles') is not null then
    execute 'drop trigger if exists profiles_xp on public.profiles';
    execute 'create trigger profiles_xp after insert on public.profiles for each row execute function public.habit_xp_on_profile()';
  else raise warning 'profiles not found: run the main site migrations on this project, then this file again'; end if;
  if to_regclass('public.saved_results') is not null then
    execute 'drop trigger if exists saved_results_xp on public.saved_results';
    execute 'create trigger saved_results_xp after insert on public.saved_results for each row execute function public.habit_xp_on_result()';
  else raise warning 'saved_results not found: run the main site migrations on this project, then this file again'; end if;
end $$;

-- ---------- XP state: now with the other rewards (replaces 005's version) ----------
create or replace function public.habit_xp_state_for(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  pol public.habit_xp_policy; today date; ws date; total int; t_xp int; t_n int; credited jsonb;
  w public.habit_xp_weeks; goal uuid; tgt int; sessions int; from_d date; rw jsonb; rx int;
begin
  select * into pol from public.habit_xp_policy order by version desc limit 1;
  if pol.version is null then return null; end if;
  today := public.habit_xp_today(p_user);
  ws := public.habit_week_start(today);
  from_d := coalesce((select a.xp_from from public.habit_xp_accounts a where a.user_id = p_user), date '1900-01-01');
  select coalesce(sum(xp), 0) into total from public.habit_xp_awards where user_id = p_user;
  total := total + coalesce((select sum(bonus) from public.habit_xp_weeks where user_id = p_user and earned), 0);
  select coalesce(sum(xp), 0) into rx from public.habit_xp_rewards where user_id = p_user;
  total := total + rx;
  select coalesce(sum(xp), 0), count(*), coalesce(jsonb_agg(habit_id order by awarded_at, habit_id), '[]'::jsonb)
    into t_xp, t_n, credited from public.habit_xp_awards where user_id = p_user and local_date = today;
  select * into w from public.habit_xp_weeks where user_id = p_user and week_start = ws;
  if found then goal := w.goal_habit; tgt := w.target;
  else
    goal := public.habit_xp_pick_goal(p_user, ws);
    tgt := case when goal is null then null else coalesce((public.habit_revision_at(goal, ws)).target, (public.habit_revision_at(goal, today)).target) end;
  end if;
  sessions := case when goal is null then 0 else public.habit_xp_sessions(goal, greatest(ws, from_d), today) end;
  rw := jsonb_build_object(
    'xp', rx,
    'weight', (select jsonb_build_object('date', today, 'earned', count(*) > 0, 'xp', coalesce(sum(xp), 0)) from public.habit_xp_rewards where user_id = p_user and kind = 'weight' and period = today::text),
    'measure', (select jsonb_build_object('month', to_char(today, 'YYYY-MM'), 'earned', count(*) > 0, 'xp', coalesce(sum(xp), 0)) from public.habit_xp_rewards where user_id = p_user and kind = 'measure' and period = to_char(today, 'YYYY-MM')),
    'profile', (select jsonb_build_object('earned', count(*) > 0, 'xp', coalesce(sum(xp), 0)) from public.habit_xp_rewards where user_id = p_user and kind = 'profile'),
    'first_result', (select jsonb_build_object('earned', count(*) > 0, 'xp', coalesce(sum(xp), 0)) from public.habit_xp_rewards where user_id = p_user and kind = 'first_result'));
  return jsonb_build_object(
    'policy', pol.version, 'total', total,
    'rules', jsonb_build_object('habit_xp', pol.habit_xp, 'daily_rewards', pol.daily_rewards, 'weekly_xp', pol.weekly_xp,
      'weight_xp', pol.weight_xp, 'measure_xp', pol.measure_xp, 'profile_xp', pol.profile_xp, 'result_xp', pol.result_xp),
    'today', jsonb_build_object('date', today, 'xp', t_xp, 'rewards', t_n, 'max', pol.daily_rewards * pol.habit_xp, 'credited', credited),
    'week', jsonb_build_object('start', ws, 'goal', goal, 'target', tgt, 'sessions', sessions,
      'earned', coalesce(w.earned, false), 'bonus', coalesce(w.bonus, pol.weekly_xp), 'snapshot', w.week_start is not null),
    'rewards', rw);
end $$;

revoke all on function public.habit_xp_today(uuid), public.habit_xp_from(uuid), public.habit_xp_link_sync(uuid, date),
  public.habit_xp_grant(uuid, text, text, date, uuid), public.habit_xp_check_linked(uuid, text, date), public.habit_xp_recent(uuid, date),
  public.habit_xp_on_weight(), public.habit_xp_on_measure(), public.habit_xp_on_profile(), public.habit_xp_on_result(),
  public.habit_xp_on_award(), public.habit_xp_state_for(uuid) from public, anon, authenticated;

-- =============================================================================================================
-- Install policy 2, once: same habit amounts, plus the new rewards. Existing accounts get the one-time rewards for a
-- profile / saved result they already have; no weight or measurement history is paid out (accounts that existed
-- start earning those from today).
-- =============================================================================================================
do $$
declare r record;
begin
  if exists (select 1 from public.habit_xp_policy where version = 2) then return; end if;
  insert into public.habit_xp_policy (version, habit_xp, daily_rewards, weekly_xp, weight_xp, measure_xp, profile_xp, result_xp)
  values (2, 35, 3, 45, 10, 20, 20, 20);
  insert into public.habit_xp_accounts (user_id, xp_from)
  select u.id, public.habit_xp_today(u.id) from auth.users u
  on conflict (user_id) do nothing;
  if to_regclass('public.profiles') is not null then
    for r in execute 'select user_id from public.profiles' loop
      perform public.habit_xp_grant(r.user_id, 'profile', 'once', null, null);
    end loop;
  end if;
  if to_regclass('public.saved_results') is not null then
    for r in execute 'select distinct on (user_id) user_id, id from public.saved_results order by user_id, saved_at, id' loop
      perform public.habit_xp_grant(r.user_id, 'first_result', 'once', null, r.id);
    end loop;
  end if;
end $$;

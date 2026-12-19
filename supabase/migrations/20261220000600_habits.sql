-- bodymath.io Habits, file 2 of 5: habits, check-ins, reminders.
--
-- Access model (20261220000500_habits_access.sql decides who: habit_access_ok / habit_access_ok_id)
--   * Clients (the publishable key + a signed-in session) can only SELECT their own rows, and only while Habits is
--     open to their account. Every write goes through the security-definer functions below, which check the session
--     user, access and ownership themselves; an account Habits isn't open to gets 'habits unavailable' (42501).
--   * Push subscriptions, the dispatch outbox and receipts are invisible to clients. The Vercel functions reach them
--     with the service role key and call the service-only functions, which re-check access for the row's account
--     (the service role bypasses RLS, so the checks live in the functions).
--
-- Weekdays are a 7-bit mask: Monday = 1, Tuesday = 2, ... Sunday = 64 (bit = isodow - 1). All days = 127.
-- Safe to run more than once.

create extension if not exists pgcrypto;

-- =============================================================================================================
-- Helpers
-- =============================================================================================================

create or replace function public.habit_valid_tz(tz text) returns boolean
language plpgsql stable set search_path = pg_catalog as $$
begin
  -- IANA region names only ("America/Los_Angeles", "Europe/London") plus UTC. Never a bare offset.
  if tz is null or tz !~ '^(UTC|[A-Za-z]+(/[A-Za-z0-9_+-]+){1,2})$' then return false; end if;
  perform now() at time zone tz;
  return true;
exception when others then
  return false;
end $$;

create or replace function public.habit_day_bit(d date) returns int
language sql immutable set search_path = pg_catalog as $$ select 1 << (extract(isodow from d)::int - 1) $$;

create or replace function public.habit_week_start(d date) returns date
language sql immutable set search_path = pg_catalog as $$ select d - (extract(isodow from d)::int - 1) $$;

-- Local wall time -> instant, with the daylight-saving rules the app promises:
--   * a time that doesn't exist (clocks spring forward) moves forward by the gap (02:30 -> 03:30);
--   * a time that happens twice (clocks fall back) uses the FIRST occurrence.
-- (Postgres's own "AT TIME ZONE" picks the second occurrence for repeated times, so it isn't used directly.)
create or replace function public.habit_local_to_utc(ts timestamp, tz text) returns timestamptz
language plpgsql stable set search_path = pg_catalog as $$
declare
  o1 interval; o2 interval; c1 timestamptz; c2 timestamptz; v1 boolean; v2 boolean;
begin
  -- the zone's UTC offset a day before and a day after (at most one transition in between)
  o1 := ((ts - interval '1 day') at time zone 'UTC' at time zone tz) - (ts - interval '1 day');
  o2 := ((ts + interval '1 day') at time zone 'UTC' at time zone tz) - (ts + interval '1 day');
  c1 := (ts - o1) at time zone 'UTC';
  c2 := (ts - o2) at time zone 'UTC';
  v1 := (c1 at time zone tz) = ts;
  v2 := (c2 at time zone tz) = ts;
  if v1 and v2 then return least(c1, c2); end if;   -- repeated: first occurrence
  if v1 then return c1; end if;
  if v2 then return c2; end if;
  return c1;                                         -- in the gap: the old offset == shifted forward by the gap
end $$;

-- =============================================================================================================
-- Tables
-- =============================================================================================================

-- ---------- per-account settings ----------
create table if not exists public.habit_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  time_zone text not null check (public.habit_valid_tz(time_zone)),
  reminders_paused boolean not null default false,
  show_names boolean not null default false,          -- habit names on the Lock Screen
  updated_at timestamptz not null default now()
);
-- Time zone changes (habit_save_settings): when the zone last changed (a change waits 12 hours after the last one), and
-- the zone whose local date caps logging for 26 hours after a change (habit_log_max_for), so moving to a zone that is
-- already on tomorrow can't open tomorrow early. Through a chain of changes it keeps the zone with the earliest clock.
alter table public.habit_settings add column if not exists prev_time_zone text check (prev_time_zone is null or public.habit_valid_tz(prev_time_zone));
alter table public.habit_settings add column if not exists tz_changed_at timestamptz;

-- ---------- habits ----------
create table if not exists public.habits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  template text check (template is null or template ~ '^[a-z][a-z0-9_]{0,23}$'),
  icon text not null default 'check' check (icon ~ '^[a-z][a-z0-9-]{0,23}$'),
  color text not null default 'lavender' check (color in ('lavender', 'mint', 'peach', 'sky', 'sand', 'rose')),
  kind text not null check (kind in ('binary', 'amount')),
  unit text check (unit is null or char_length(btrim(unit)) between 1 and 16),
  quick_add int check (quick_add is null or quick_add between 1 and 100000),
  cadence text not null check (cadence in ('daily', 'weekly')),  -- daily: every day or chosen weekdays
  start_date date not null,                           -- local date the habit begins
  archived_at timestamptz,                            -- archived: hidden from Today, no reminders
  archived_on date,                                   -- first local date no longer tracked (history kept)
  reminder_enabled boolean not null default false,
  reminder_time time,                                 -- local wall time in the account's time zone
  reminder_days smallint check (reminder_days is null or reminder_days between 1 and 127),  -- weekly only
  reminder_paused boolean not null default false,     -- notifications only; tracking unchanged
  sort_order int not null default 0,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint habits_amount_fields check (kind = 'binary' or (unit is not null and quick_add is not null)),
  constraint habits_weekly_binary check (cadence = 'daily' or kind = 'binary'),
  constraint habits_weekly_days check ((cadence = 'weekly') = (reminder_days is not null)),
  constraint habits_reminder_time check (not reminder_enabled or reminder_time is not null),
  constraint habits_reminder_minute check (reminder_time is null or extract(second from reminder_time) = 0)
);
create index if not exists habits_user_idx on public.habits (user_id);
create index if not exists habits_reminder_idx on public.habits (reminder_time) where reminder_enabled and archived_at is null;

-- ---------- schedule / target history ----------
-- One row per change, with the local date it starts to apply. Daily edits start the next local day, weekly
-- target edits the next Monday, so past days and weeks keep the target and schedule they had.
create table if not exists public.habit_revisions (
  habit_id uuid not null references public.habits (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  effective_from date not null,
  target int not null check (target between 1 and 100000),  -- binary daily: 1; amount: daily target; weekly: sessions 1-7
  days smallint not null check (days between 1 and 127),    -- daily: scheduled weekdays; weekly: 127 (any day)
  created_at timestamptz not null default now(),
  primary key (habit_id, effective_from)
);

-- ---------- what happened on each local date ----------
create table if not exists public.habit_entries (
  habit_id uuid not null references public.habits (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  local_date date not null,
  value int not null default 0 check (value between 0 and 1000000),  -- binary/weekly: 0 or 1; amount: total
  skipped boolean not null default false,             -- daily habits: excused, not a completion
  version int not null default 1,
  updated_at timestamptz not null default now(),
  primary key (habit_id, local_date)
);
create index if not exists habit_entries_user_idx on public.habit_entries (user_id, local_date);

-- ---------- weekly goals: "Pause this week" ----------
create table if not exists public.habit_week_pauses (
  habit_id uuid not null references public.habits (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  created_at timestamptz not null default now(),
  primary key (habit_id, week_start)
);

-- ---------- idempotency receipts (quick-add retries, habit creation) ----------
create table if not exists public.habit_receipts (
  request_id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  result jsonb not null,
  created_at timestamptz not null default now()
);

-- ---------- push subscriptions (one per installation) ----------
create table if not exists public.habit_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  installation_id uuid not null,
  endpoint text not null unique check (char_length(endpoint) <= 1000),
  endpoint_hash text not null,                         -- sha256 hex, so the page can compare without the endpoint
  p256dh text not null check (char_length(p256dh) <= 200),
  auth_secret text not null check (char_length(auth_secret) <= 100),
  label text check (label is null or char_length(label) <= 60),
  enabled boolean not null default true,
  disabled_reason text,
  failures int not null default 0,
  last_success_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, installation_id)
);

-- ---------- outbox: one row per reminder occurrence per device ----------
create table if not exists public.habit_dispatch (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('reminder', 'test')),
  user_id uuid not null references auth.users (id) on delete cascade,
  habit_id uuid references public.habits (id) on delete cascade,
  device_id uuid references public.habit_devices (id) on delete cascade,
  local_date date,
  slot smallint not null default 1,                   -- v1: one reminder per habit per day
  due_at timestamptz not null,
  expires_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'claimed', 'sent', 'cancelled', 'expired', 'failed')),
  reason text,
  attempts smallint not null default 0,
  lease_until timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz,
  constraint habit_dispatch_once unique (habit_id, local_date, slot, device_id)
);
create index if not exists habit_dispatch_due_idx on public.habit_dispatch (due_at) where status in ('pending', 'claimed');
create index if not exists habit_dispatch_tests_idx on public.habit_dispatch (user_id, created_at) where kind = 'test';

-- =============================================================================================================
-- Row level security: clients may only read their own rows, and only while Habits is open to them
-- =============================================================================================================

-- (one release) the old name of habit_access_ok(), for pages that still ask it
create or replace function public.habit_am_i_tester() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.habit_access_ok()
$$;

alter table public.habit_settings enable row level security;
alter table public.habits enable row level security;
alter table public.habit_revisions enable row level security;
alter table public.habit_entries enable row level security;
alter table public.habit_week_pauses enable row level security;
alter table public.habit_receipts enable row level security;
alter table public.habit_devices enable row level security;
alter table public.habit_dispatch enable row level security;

-- own rows, and only while Habits is open to the account (habit_access_ok, 20261220000500_habits_access.sql)
do $$
declare t text;
begin
  foreach t in array array['habit_settings', 'habits', 'habit_revisions', 'habit_entries', 'habit_week_pauses'] loop
    execute format('drop policy if exists "%1$s: own, testers" on public.%1$I', t);       -- the staging build's old name
    execute format('drop policy if exists "%1$s: own, with access" on public.%1$I', t);
    execute format('create policy "%1$s: own, with access" on public.%1$I for select to authenticated using (user_id = (select auth.uid()) and (select public.habit_access_ok()))', t);
  end loop;
end $$;
-- habit_receipts, habit_devices, habit_dispatch: no policies = no client access at all.

-- Table privileges: clients read only (writes go through the functions); no anonymous access.
revoke all on public.habit_settings, public.habits, public.habit_revisions, public.habit_entries,
  public.habit_week_pauses, public.habit_receipts, public.habit_devices, public.habit_dispatch from anon, authenticated;
grant select on public.habit_settings, public.habits, public.habit_revisions, public.habit_entries, public.habit_week_pauses to authenticated;

-- =============================================================================================================
-- Per-account limits, kept in the database (the API's own limits are per server instance; these are the ones that
-- count). habit_rate(p_user, p_bucket, p_max, p_window) raises 'too many requests' (errcode 54000) when the account
-- already has p_max hits in that bucket within p_window; otherwise it records one. Called by the functions below:
-- 'create' 50 a day (habit_create), 'writes' 200 a minute (habit_set_done, habit_add_amount, habit_set_amount,
-- habit_set_skip), 'device' 10 an hour (habit_device_register). Service role and the Habits functions only: no client
-- can fill a bucket. habit_cleanup() prunes hits after 2 days.
-- =============================================================================================================
create table if not exists public.habit_rate_hits (
  user_id uuid not null references auth.users (id) on delete cascade,
  bucket  text not null check (char_length(bucket) between 1 and 40),
  at      timestamptz not null default now()
);
create index if not exists habit_rate_hits_idx on public.habit_rate_hits (user_id, bucket, at);
alter table public.habit_rate_hits enable row level security;                 -- no policies: no client access
revoke all on table public.habit_rate_hits from public, anon, authenticated;
grant select, insert, update, delete on table public.habit_rate_hits to service_role;

create or replace function public.habit_rate(p_user uuid, p_bucket text, p_max int, p_window interval) returns void
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if p_user is null or p_bucket is null or p_max is null or p_window is null then return; end if;
  -- one count-and-record per account and bucket at a time, so simultaneous requests can't all slip under the limit
  perform pg_advisory_xact_lock(hashtextextended('habit_rate:' || p_user::text || ':' || p_bucket, 0));
  select count(*) into n from public.habit_rate_hits h
   where h.user_id = p_user and h.bucket = p_bucket and h.at > now() - p_window;
  if n >= p_max then raise exception 'too many requests' using errcode = '54000'; end if;
  insert into public.habit_rate_hits (user_id, bucket) values (p_user, p_bucket);
end $$;

-- =============================================================================================================
-- Shared internal helpers (not callable by clients)
-- =============================================================================================================

-- (the staging build's old helper; access is habit_access_ok_id now)
drop function if exists public.habit_is_tester_id(uuid);

-- the current session user, who must have access to Habits now
create or replace function public.habit_require_user() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'not signed in' using errcode = '28000'; end if;
  if not public.habit_access_ok_id(u) then raise exception 'habits unavailable' using errcode = '42501'; end if;
  return u;
end $$;

-- (one release) the old name of habit_require_user()
create or replace function public.habit_require_tester() returns uuid
language sql stable security definer set search_path = public as $$
  select public.habit_require_user()
$$;

create or replace function public.habit_today_for(p_user uuid) returns date
language plpgsql stable security definer set search_path = public as $$
declare tz text;
begin
  select time_zone into tz from public.habit_settings where user_id = p_user;
  if tz is null then raise exception 'time zone not set' using errcode = '22023'; end if;
  return (now() at time zone tz)::date;
end $$;

-- The latest local date that may be logged (and earn XP): today in the account's zone, but for 26 hours after a time
-- zone change no later than today in the zone it left (prev_time_zone, the earliest clock through a chain of changes).
create or replace function public.habit_log_max_for(p_user uuid) returns date
language plpgsql stable security definer set search_path = public as $$
declare s public.habit_settings; t date;
begin
  select * into s from public.habit_settings where user_id = p_user;
  if s.user_id is null then raise exception 'time zone not set' using errcode = '22023'; end if;
  t := (now() at time zone s.time_zone)::date;
  if s.prev_time_zone is not null and s.tz_changed_at > now() - interval '26 hours' then
    t := least(t, (now() at time zone s.prev_time_zone)::date);
  end if;
  return t;
end $$;

create or replace function public.habit_revision_at(p_habit uuid, p_date date) returns public.habit_revisions
language sql stable security definer set search_path = public as $$
  select r.* from public.habit_revisions r
   where r.habit_id = p_habit and r.effective_from <= p_date
   order by r.effective_from desc limit 1
$$;

-- an owned habit, locked, that the session user may change
create or replace function public.habit_owned(p_user uuid, p_habit uuid) returns public.habits
language plpgsql security definer set search_path = public as $$
declare h public.habits;
begin
  select * into h from public.habits where id = p_habit and user_id = p_user for update;
  if not found then raise exception 'habit not found' using errcode = 'P0002'; end if;
  return h;
end $$;

-- A date that may be logged: not after p_today (the latest date that may be logged, habit_log_max_for), not before the
-- habit began, not after it was archived, not more than 400 days back. p_zone_today is today in the account's current
-- zone: a date already open there but above p_today (right after a time zone change) gets its own message.
drop function if exists public.habit_check_log_date(public.habits, date, date);
create or replace function public.habit_check_log_date(h public.habits, p_date date, p_today date, p_zone_today date default null) returns void
language plpgsql stable set search_path = pg_catalog as $$
begin
  if p_date is not null and p_date > p_today and p_zone_today is not null and p_date <= p_zone_today then
    raise exception 'time zone changed recently: date not open yet' using errcode = '22023';
  end if;
  if p_date is null or p_date > p_today then raise exception 'future dates can''t be logged yet' using errcode = '22023'; end if;
  if p_date < h.start_date then raise exception 'before this habit started' using errcode = '22023'; end if;
  if h.archived_on is not null and p_date >= h.archived_on then raise exception 'habit is archived' using errcode = '22023'; end if;
  if p_date < p_today - 400 then raise exception 'too far back' using errcode = '22023'; end if;
end $$;

create or replace function public.habit_entry_json(p_habit uuid, p_date date) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select jsonb_build_object('habit_id', e.habit_id, 'local_date', e.local_date, 'value', e.value, 'skipped', e.skipped, 'version', e.version)
       from public.habit_entries e where e.habit_id = p_habit and e.local_date = p_date),
    jsonb_build_object('habit_id', p_habit, 'local_date', p_date, 'value', 0, 'skipped', false, 'version', 0))
$$;

-- =============================================================================================================
-- Client functions (signed-in accounts Habits is open to)
-- =============================================================================================================

-- What the page asks first. Never raises: a signed-out visitor, or an account Habits isn't open to, learns only that
-- it has no access (and the mode, which habit_status tells anyone). 'tester' is the old name of 'access' (one release).
-- log_max is the latest local date that may be logged (habit_log_max_for: today, or earlier for 26 hours after a time
-- zone change), tz_locked_until when the time zone may change again (null when it may change now).
create or replace function public.habit_me() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u uuid := auth.uid(); s public.habit_settings; c public.habit_config; ok boolean; today date;
begin
  select * into c from public.habit_config;
  if u is null then
    return jsonb_build_object('signed_in', false, 'access', false, 'tester', false, 'mode', coalesce(c.mode, 'off'));
  end if;
  ok := public.habit_access_ok_id(u);
  if not ok then
    return jsonb_build_object('signed_in', true, 'access', false, 'tester', false, 'mode', coalesce(c.mode, 'off'));
  end if;
  select * into s from public.habit_settings where user_id = u;
  today := case when s.user_id is null then null else (now() at time zone s.time_zone)::date end;
  return jsonb_build_object('signed_in', true, 'access', true, 'tester', true, 'mode', c.mode,
    'push_enabled', coalesce(c.push_enabled, false),
    'rewards_enabled', exists (select 1 from pg_trigger where tgname = 'weight_log_xp' and not tgisinternal),
    'settings', case when s.user_id is null then null else jsonb_build_object(
      'time_zone', s.time_zone, 'reminders_paused', s.reminders_paused, 'show_names', s.show_names) end,
    'today', today,
    'log_max', case when s.user_id is null then null else public.habit_log_max_for(u) end,
    'tz_locked_until', case when s.tz_changed_at > now() - interval '12 hours' then s.tz_changed_at + interval '12 hours' end);
end $$;

-- Save the account's settings. The first save sets the time zone freely. After that a time zone change waits 12 hours
-- after the previous one ('time zone changed recently'), and for 26 hours after a change the dates that may be logged stop
-- at today in the zone with the earliest clock among the zones involved (prev_time_zone; habit_log_max_for), so a chain
-- of changes can never open a date early.
create or replace function public.habit_save_settings(p_time_zone text, p_show_names boolean default null, p_reminders_paused boolean default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid := public.habit_require_user(); s public.habit_settings; ceiling text;
begin
  if not public.habit_valid_tz(p_time_zone) then raise exception 'invalid time zone' using errcode = '22023'; end if;
  insert into public.habit_settings (user_id, time_zone, show_names, reminders_paused)
  values (u, p_time_zone, coalesce(p_show_names, false), coalesce(p_reminders_paused, false))
  on conflict (user_id) do nothing;
  if found then return public.habit_me(); end if;                -- the first save
  select * into s from public.habit_settings where user_id = u for update;
  if s.time_zone is distinct from p_time_zone then
    if s.tz_changed_at > now() - interval '12 hours' then
      raise exception 'time zone changed recently' using errcode = '22023';
    end if;
    -- the zone whose date caps logging: while a cap is still on, whichever of it and the zone being left has the
    -- earlier wall clock now (a tie keeps the current cap); otherwise the zone being left
    if s.prev_time_zone is not null and s.tz_changed_at > now() - interval '26 hours' then
      ceiling := case when (now() at time zone s.time_zone) < (now() at time zone s.prev_time_zone) then s.time_zone else s.prev_time_zone end;
    else
      ceiling := s.time_zone;
    end if;
    update public.habit_settings set time_zone = p_time_zone, prev_time_zone = ceiling, tz_changed_at = now() where user_id = u;
  end if;
  update public.habit_settings set
    show_names = coalesce(p_show_names, show_names),
    reminders_paused = coalesce(p_reminders_paused, reminders_paused),
    updated_at = now()
  where user_id = u;
  return public.habit_me();
end $$;

-- p: {name, template, icon, color, kind, unit, target, quick_add, cadence, days, reminder_enabled,
--     reminder_time "HH:MM", reminder_days, request_id}
create or replace function public.habit_create(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  u uuid := public.habit_require_user();
  today date := public.habit_today_for(u);
  rid uuid := nullif(p->>'request_id', '')::uuid;
  prior jsonb; h public.habits; target int; days int; cadence text := p->>'cadence';
begin
  if rid is not null then
    select result into prior from public.habit_receipts where request_id = rid and user_id = u;
    if found then return prior; end if;
  end if;
  perform public.habit_rate(u, 'create', 50, '1 day');
  if (select count(*) from public.habits where user_id = u and archived_at is null) >= 30 then
    raise exception 'too many habits' using errcode = '54000';
  end if;
  -- archived habits count too: at most 100 habits per account in all
  if (select count(*) from public.habits where user_id = u) >= 100 then
    raise exception 'too many habits in total' using errcode = '54000';
  end if;
  target := coalesce((p->>'target')::int, 1);
  days := case when cadence = 'weekly' then 127 else coalesce((p->>'days')::int, 127) end;
  if cadence = 'weekly' and target not between 1 and 7 then raise exception 'weekly target must be 1-7' using errcode = '22023'; end if;
  if (p->>'kind') = 'binary' and cadence = 'daily' then target := 1; end if;

  insert into public.habits (user_id, name, template, icon, color, kind, unit, quick_add, cadence, start_date,
    reminder_enabled, reminder_time, reminder_days, sort_order)
  values (u, btrim(p->>'name'), nullif(p->>'template', ''), coalesce(nullif(p->>'icon', ''), 'check'),
    coalesce(nullif(p->>'color', ''), 'lavender'), p->>'kind',
    case when p->>'kind' = 'amount' then btrim(p->>'unit') end,
    case when p->>'kind' = 'amount' then (p->>'quick_add')::int end,
    cadence, today,
    coalesce((p->>'reminder_enabled')::boolean, false), nullif(p->>'reminder_time', '')::time,
    case when cadence = 'weekly' then coalesce((p->>'reminder_days')::int, 127) end,
    coalesce((select max(sort_order) + 1 from public.habits where user_id = u), 0))
  returning * into h;
  insert into public.habit_revisions (habit_id, user_id, effective_from, target, days)
  values (h.id, u, case when cadence = 'weekly' then least(today, public.habit_week_start(today)) else today end, target, days);

  prior := jsonb_build_object('id', h.id, 'start_date', h.start_date);
  if rid is not null then insert into public.habit_receipts (request_id, user_id, result) values (rid, u, prior); end if;
  return prior;
end $$;

-- Change a habit. Name, look, unit, quick add and reminder settings apply now. Target and schedule apply from
-- the next local day (daily) or the next Monday (weekly); the earlier history keeps what it had.
create or replace function public.habit_update(p_habit uuid, p jsonb, p_expected_version int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  u uuid := public.habit_require_user();
  today date := public.habit_today_for(u);
  h public.habits := public.habit_owned(u, p_habit);
  cur public.habit_revisions; eff date; new_target int; new_days int;
begin
  if p_expected_version is not null and h.version <> p_expected_version then
    raise exception 'habit changed elsewhere; reload' using errcode = '40001';
  end if;
  if h.archived_at is not null then raise exception 'habit is archived' using errcode = '22023'; end if;

  update public.habits set
    name = coalesce(btrim(p->>'name'), name),
    icon = coalesce(nullif(p->>'icon', ''), icon),
    color = coalesce(nullif(p->>'color', ''), color),
    unit = case when kind = 'amount' then coalesce(btrim(p->>'unit'), unit) end,
    quick_add = case when kind = 'amount' then coalesce((p->>'quick_add')::int, quick_add) end,
    reminder_enabled = coalesce((p->>'reminder_enabled')::boolean, reminder_enabled),
    reminder_time = case when p ? 'reminder_time' then nullif(p->>'reminder_time', '')::time else reminder_time end,
    reminder_days = case when cadence = 'weekly' then coalesce((p->>'reminder_days')::int, reminder_days) end,
    reminder_paused = coalesce((p->>'reminder_paused')::boolean, reminder_paused),
    version = version + 1, updated_at = now()
  where id = h.id;

  if p ? 'target' or p ? 'days' then
    eff := case when h.cadence = 'weekly' then public.habit_week_start(today) + 7 else today + 1 end;
    cur := public.habit_revision_at(h.id, eff);
    new_target := coalesce((p->>'target')::int, cur.target);
    new_days := case when h.cadence = 'weekly' then 127 else coalesce((p->>'days')::int, cur.days) end;
    if h.kind = 'binary' and h.cadence = 'daily' then new_target := 1; end if;
    if h.cadence = 'weekly' and new_target not between 1 and 7 then raise exception 'weekly target must be 1-7' using errcode = '22023'; end if;
    if new_target <> cur.target or new_days <> cur.days then
      delete from public.habit_revisions where habit_id = h.id and effective_from > eff;
      insert into public.habit_revisions (habit_id, user_id, effective_from, target, days)
      values (h.id, u, eff, new_target, new_days)
      on conflict (habit_id, effective_from) do update set target = excluded.target, days = excluded.days, created_at = now();
    end if;
  end if;
  return jsonb_build_object('id', h.id, 'version', h.version + 1);
end $$;

-- Archive: stops reminders now and tracking from tomorrow; history stays.
create or replace function public.habit_archive(p_habit uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := public.habit_require_user(); h public.habits := public.habit_owned(u, p_habit); today date := public.habit_today_for(u);
begin
  update public.habits set archived_at = coalesce(archived_at, now()), archived_on = coalesce(archived_on, today + 1),
    reminder_enabled = false, version = version + 1, updated_at = now() where id = h.id;
  return jsonb_build_object('id', h.id, 'archived_on', coalesce(h.archived_on, today + 1));
end $$;

-- Delete a habit and all of its history (revisions, check-ins, paused weeks, reminders and the XP it earned). The dates
-- it earned XP on, and the weeks it was the weekly goal for, are read first (its awards go with it), then each is
-- recalculated: another habit done that day can take the freed slot, and a week whose goal it was picks a goal again.
-- (A habit's own rows removed with it recalculate nothing by themselves: see the XP triggers in 20261220000700_habits_xp.sql.)
create or replace function public.habit_delete(p_habit uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := public.habit_require_user(); h public.habits; dts date[]; wks date[]; d date;
begin
  perform public.habit_xp_lock(u);
  h := public.habit_owned(u, p_habit);
  select coalesce(array_agg(distinct local_date), '{}') into dts from public.habit_xp_awards where habit_id = h.id;
  select coalesce(array_agg(week_start), '{}') into wks from public.habit_xp_weeks where user_id = u and goal_habit = h.id;
  delete from public.habit_xp_weeks where user_id = u and goal_habit = h.id;
  delete from public.habits where id = h.id;
  foreach d in array dts loop perform public.habit_xp_sync(u, d); end loop;
  foreach d in array wks loop perform public.habit_xp_sync(u, d); end loop;
  return jsonb_build_object('id', h.id, 'deleted', true, 'xp', public.habit_xp_state_for(u));
end $$;

-- Undo an archive, on the day it was made only (archived_on is still tomorrow, so no day was ever left untracked).
-- Reminders stay off. An older archive can't be undone: start the habit again as a new one (habit_create).
create or replace function public.habit_unarchive(p_habit uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := public.habit_require_user(); h public.habits; today date;
begin
  perform public.habit_xp_lock(u);
  h := public.habit_owned(u, p_habit);
  today := public.habit_today_for(u);
  if h.archived_at is null and h.archived_on is null then            -- not archived (a repeated Undo): nothing to do
    return jsonb_build_object('id', h.id, 'archived_on', null, 'version', h.version, 'xp', public.habit_xp_state_for(u));
  end if;
  if h.archived_on is distinct from today + 1 then raise exception 'can only undo today' using errcode = '22023'; end if;
  if (select count(*) from public.habits where user_id = u and archived_at is null) >= 30 then
    raise exception 'too many habits' using errcode = '54000';
  end if;
  update public.habits set archived_at = null, archived_on = null, reminder_enabled = false,
    version = version + 1, updated_at = now() where id = h.id;
  perform public.habit_xp_sync(u, today);
  return jsonb_build_object('id', h.id, 'archived_on', null, 'version', h.version + 1, 'xp', public.habit_xp_state_for(u));
end $$;

-- ---------- lifetime stats: what Progress shows for the history before the window the page loads ----------
-- The group each built-in habit belongs to (logic.js TEMPLATES, including the Mobility focus options). Generated from
-- logic.js; tests/habits/db.test.js checks it equals tests/habits/fixtures/template-groups.json, which
-- tests/habits/logic.test.js checks against TEMPLATES. Custom and unknown templates have no group.
create or replace function public.habit_template_groups() returns table (template text, grp text)
language sql immutable set search_path = '' as $$
  values ('steps', 'Move'), ('train', 'Move'), ('cardio', 'Move'), ('mobility', 'Move'), ('mobility_hips', 'Move'),
    ('mobility_upper_back', 'Move'), ('mobility_shoulders', 'Move'), ('mobility_ankles', 'Move'), ('mobility_full', 'Move'),
    ('calorie_target', 'Fuel'), ('protein_goal', 'Fuel'), ('fiber', 'Fuel'), ('water', 'Fuel'), ('fruit_veg', 'Fuel'),
    ('creatine', 'Fuel'), ('meal_prep', 'Fuel'), ('read', 'Focus'), ('meditate', 'Focus'), ('journal', 'Focus'),
    ('screen_time', 'Focus'), ('weigh_in', 'Focus'), ('measure', 'Focus'), ('skill', 'Focus')
$$;
create or replace function public.habit_template_group(p_template text) returns text
language sql immutable set search_path = '' as $$
  select g.grp from public.habit_template_groups() g where g.template = p_template
$$;

-- The page's Progress rules (player() in assets/js/habits/app.js; logic.js lifetimeStats) over the days before p_before
-- (daily habits) and the weeks starting before it (weekly goals), with p_today as today. p_before is a Monday, so no
-- day or week is split between this part and the window the page counts itself.
--   checks: daily habits done + weekly sessions; perfect_days: days with 2+ daily habits due and all done;
--   week_met: a closed weekly goal week met; rounded_week: a week with a Move, a Fuel and a Focus habit all done.
create or replace function public.habit_lifetime_stats_for(p_user uuid, p_before date, p_today date) returns jsonb
language sql stable security definer set search_path = public as $$
  with
  dd as (                                    -- daily habits: each day from the start, before p_before, up to today
    select h.id, h.template, g.d::date as d, h.start_date
      from public.habits h
      cross join lateral generate_series(h.start_date, least(p_before - 1, p_today, coalesce(h.archived_on - 1, p_today)), interval '1 day') g(d)
     where h.user_id = p_user and h.cadence = 'daily'),
  ds as (
    select dd.id, dd.template, dd.d,
           case when r.target is null or (r.days & public.habit_day_bit(dd.d)) = 0 then null      -- inactive or off
                when coalesce(e.value, 0) >= r.target then 'done'
                when coalesce(e.skipped, false) then 'skipped'
                when dd.d = p_today then 'pending'
                else 'open' end as st
      from dd
      left join lateral (select x.target, x.days from public.habit_revisions x
                          where x.habit_id = dd.id and x.effective_from <= dd.d order by x.effective_from desc limit 1) r on true
      left join public.habit_entries e on e.habit_id = dd.id and e.local_date = dd.d),
  ww as (                                    -- weekly goals: each week from the start week, starting before p_before
    select h.id, h.template, h.start_date, h.archived_on, g.ws::date as ws
      from public.habits h
      cross join lateral generate_series(public.habit_week_start(h.start_date), least(p_before - 1, p_today), interval '7 days') g(ws)
     where h.user_id = p_user and h.cadence = 'weekly' and (h.archived_on is null or g.ws::date < h.archived_on)),
  wk as (
    select ww.id, ww.template, ww.ws,
           (select count(*) from public.habit_entries e
             where e.habit_id = ww.id and e.local_date between ww.ws and ww.ws + 6 and e.value >= 1
               and e.local_date >= ww.start_date and (ww.archived_on is null or e.local_date < ww.archived_on)
               and e.local_date <= p_today)::int as sessions,
           p_today > ww.ws + 6
             and not exists (select 1 from public.habit_week_pauses p where p.habit_id = ww.id and p.week_start = ww.ws)
             and ww.start_date <= ww.ws
             and (select count(*) from public.habit_entries e
                   where e.habit_id = ww.id and e.local_date between ww.ws and ww.ws + 6 and e.value >= 1
                     and e.local_date >= ww.start_date and (ww.archived_on is null or e.local_date < ww.archived_on))
                 >= coalesce((public.habit_revision_at(ww.id, ww.ws)).target, (public.habit_revision_at(ww.id, ww.start_date)).target, 1) as met
      from ww),
  marks as (                                 -- (week, group) pairs with something done
    select public.habit_week_start(d) as ws, coalesce(public.habit_template_group(template), 'Other') as grp from ds where st = 'done'
    union
    select ws, coalesce(public.habit_template_group(template), 'Other') from wk where sessions > 0)
  select jsonb_build_object(
    'before', p_before,
    'checks', (select count(*) from ds where st = 'done') + (select coalesce(sum(sessions), 0) from wk),
    'perfect_days', (select count(*) from (select d from ds where st in ('done', 'open', 'pending') group by d
                                             having count(*) >= 2 and bool_and(st = 'done')) p),
    'week_met', exists (select 1 from wk where met),
    'rounded_week', exists (select 1 from marks group by ws having count(*) filter (where grp in ('Move', 'Fuel', 'Focus')) = 3))
$$;

-- The signed-in account's lifetime stats before p_before (a Monday; the page passes the first day of its loaded window).
create or replace function public.habit_lifetime_stats(p_before date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u uuid := public.habit_require_user();
begin
  if p_before is null or extract(isodow from p_before) <> 1 then
    raise exception 'lifetime stats start on a Monday' using errcode = '22023';
  end if;
  return public.habit_lifetime_stats_for(u, p_before, public.habit_today_for(u));
end $$;

-- Binary and weekly habits: set the desired state explicitly (never a blind toggle). A stale version only
-- conflicts if the stored value differs from what was asked for.
create or replace function public.habit_set_done(p_habit uuid, p_date date, p_done boolean, p_expected_version int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  u uuid := public.habit_require_user();
  h public.habits := public.habit_owned(u, p_habit);
  e public.habit_entries; want int := case when p_done then 1 else 0 end;
begin
  perform public.habit_rate(u, 'writes', 200, '1 minute');
  if h.kind <> 'binary' then raise exception 'use amounts for this habit' using errcode = '22023'; end if;
  -- Unchecking only lowers an entry, so it isn't held to the upper date bound: after a move to a zone further west, a
  -- check-in dated the old zone's today is "tomorrow" here and must still be undoable (and its XP taken back). The
  -- lower bounds (start, archive, 400 days) still apply; checking off is held to log_max as before.
  perform public.habit_check_log_date(h, p_date,
    case when not p_done then greatest(public.habit_log_max_for(u), p_date) else public.habit_log_max_for(u) end,
    public.habit_today_for(u));
  select * into e from public.habit_entries where habit_id = h.id and local_date = p_date for update;
  if found then
    if e.value = want then return public.habit_entry_json(h.id, p_date) || '{"changed": false}'; end if;
    if p_expected_version is not null and e.version <> p_expected_version then
      return public.habit_entry_json(h.id, p_date) || '{"conflict": true}';
    end if;
    update public.habit_entries set value = want, skipped = case when p_done then false else skipped end,
      version = version + 1, updated_at = now() where habit_id = h.id and local_date = p_date;
  elsif p_done then
    insert into public.habit_entries (habit_id, user_id, local_date, value) values (h.id, u, p_date, 1);
  end if;
  return public.habit_entry_json(h.id, p_date) || '{"changed": true}';
end $$;

-- Amount habits: add (quick add). The request id makes a retried request count once.
create or replace function public.habit_add_amount(p_habit uuid, p_date date, p_delta int, p_request uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  u uuid := public.habit_require_user();
  prior jsonb; h public.habits; res jsonb;
begin
  if p_request is null then raise exception 'request id required' using errcode = '22023'; end if;
  h := public.habit_owned(u, p_habit);                -- row lock: requests for one habit run one at a time
  select result into prior from public.habit_receipts where request_id = p_request and user_id = u;
  if found then return prior || '{"replayed": true}'; end if;
  perform public.habit_rate(u, 'writes', 200, '1 minute');
  if h.kind <> 'amount' then raise exception 'not an amount habit' using errcode = '22023'; end if;
  if p_delta is null or p_delta = 0 or abs(p_delta) > 100000 then raise exception 'invalid amount' using errcode = '22023'; end if;
  -- a negative amount on an existing entry only lowers it: not held to the upper date bound (see habit_set_done)
  perform public.habit_check_log_date(h, p_date,
    case when p_delta < 0 and exists (select 1 from public.habit_entries x where x.habit_id = h.id and x.local_date = p_date)
         then greatest(public.habit_log_max_for(u), p_date) else public.habit_log_max_for(u) end,
    public.habit_today_for(u));
  insert into public.habit_entries as e (habit_id, user_id, local_date, value)
  values (h.id, u, p_date, greatest(0, p_delta))
  on conflict (habit_id, local_date) do update
    set value = least(1000000, greatest(0, e.value + p_delta)), version = e.version + 1, updated_at = now();
  res := public.habit_entry_json(h.id, p_date);
  begin
    insert into public.habit_receipts (request_id, user_id, result) values (p_request, u, res);
  exception when unique_violation then
    -- the same request raced itself: undo this second application and report the first
    update public.habit_entries set value = greatest(0, value - p_delta), version = version + 1 where habit_id = h.id and local_date = p_date;
    select result into prior from public.habit_receipts where request_id = p_request;
    return prior || '{"replayed": true}';
  end;
  return res;
end $$;

-- Amount habits: set an exact amount (editing a mistake).
create or replace function public.habit_set_amount(p_habit uuid, p_date date, p_value int, p_expected_version int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  u uuid := public.habit_require_user();
  h public.habits := public.habit_owned(u, p_habit);
  e public.habit_entries;
begin
  perform public.habit_rate(u, 'writes', 200, '1 minute');
  if h.kind <> 'amount' then raise exception 'not an amount habit' using errcode = '22023'; end if;
  if p_value is null or p_value < 0 or p_value > 1000000 then raise exception 'invalid amount' using errcode = '22023'; end if;
  -- a smaller value only lowers an entry: not held to the upper date bound (see habit_set_done)
  perform public.habit_check_log_date(h, p_date,
    case when p_value < coalesce((select x.value from public.habit_entries x where x.habit_id = h.id and x.local_date = p_date), 0)
         then greatest(public.habit_log_max_for(u), p_date) else public.habit_log_max_for(u) end,
    public.habit_today_for(u));
  select * into e from public.habit_entries where habit_id = h.id and local_date = p_date for update;
  if found then
    if e.value = p_value then return public.habit_entry_json(h.id, p_date) || '{"changed": false}'; end if;
    if p_expected_version is not null and e.version <> p_expected_version then
      return public.habit_entry_json(h.id, p_date) || '{"conflict": true}';
    end if;
    update public.habit_entries set value = p_value, version = version + 1, updated_at = now() where habit_id = h.id and local_date = p_date;
  else
    insert into public.habit_entries (habit_id, user_id, local_date, value) values (h.id, u, p_date, p_value);
  end if;
  return public.habit_entry_json(h.id, p_date) || '{"changed": true}';
end $$;

-- Daily habits: skip a day (today or a past day). Excused, not completed; no reminder.
create or replace function public.habit_set_skip(p_habit uuid, p_date date, p_skip boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  u uuid := public.habit_require_user();
  h public.habits := public.habit_owned(u, p_habit);
  r public.habit_revisions; e public.habit_entries;
begin
  perform public.habit_rate(u, 'writes', 200, '1 minute');
  if h.cadence <> 'daily' then raise exception 'weekly goals use Pause this week' using errcode = '22023'; end if;
  -- un-skipping an existing entry only lowers it: not held to the upper date bound (see habit_set_done)
  perform public.habit_check_log_date(h, p_date,
    case when not p_skip and exists (select 1 from public.habit_entries x where x.habit_id = h.id and x.local_date = p_date)
         then greatest(public.habit_log_max_for(u), p_date) else public.habit_log_max_for(u) end,
    public.habit_today_for(u));
  r := public.habit_revision_at(h.id, p_date);
  select * into e from public.habit_entries where habit_id = h.id and local_date = p_date for update;
  if p_skip and found and e.value >= r.target then raise exception 'already complete; undo it first' using errcode = '22023'; end if;
  insert into public.habit_entries as x (habit_id, user_id, local_date, skipped) values (h.id, u, p_date, p_skip)
  on conflict (habit_id, local_date) do update set skipped = p_skip, version = x.version + 1, updated_at = now()
    where x.skipped is distinct from p_skip;
  return public.habit_entry_json(h.id, p_date);
end $$;

-- Weekly goals: pause (or un-pause) a week; the week is left out of the success rate and gets no reminders.
create or replace function public.habit_set_week_pause(p_habit uuid, p_week_start date, p_paused boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  u uuid := public.habit_require_user();
  h public.habits := public.habit_owned(u, p_habit);
  today date := public.habit_today_for(u);
begin
  if h.cadence <> 'weekly' then raise exception 'only weekly goals can pause a week' using errcode = '22023'; end if;
  if extract(isodow from p_week_start) <> 1 then raise exception 'weeks start on Monday' using errcode = '22023'; end if;
  if p_week_start > public.habit_week_start(today) then raise exception 'future weeks can''t be paused yet' using errcode = '22023'; end if;
  if p_week_start < public.habit_week_start(h.start_date) then raise exception 'before this habit started' using errcode = '22023'; end if;
  if p_paused then
    insert into public.habit_week_pauses (habit_id, user_id, week_start) values (h.id, u, p_week_start) on conflict do nothing;
  else
    delete from public.habit_week_pauses where habit_id = h.id and week_start = p_week_start;
  end if;
  return jsonb_build_object('habit_id', h.id, 'week_start', p_week_start, 'paused', p_paused);
end $$;

-- Is this installation connected? Compares a hash of the browser's live subscription, so the endpoint itself
-- never has to come back to the page.
create or replace function public.habit_device_status(p_installation uuid, p_endpoint_hash text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u uuid := public.habit_require_user(); d public.habit_devices; others int;
begin
  select * into d from public.habit_devices where user_id = u and installation_id = p_installation;
  select count(*) into others from public.habit_devices where user_id = u and enabled and installation_id is distinct from p_installation;
  return jsonb_build_object(
    'here', case when d.id is null then 'none'
                 when not d.enabled then 'disabled'
                 when p_endpoint_hash is not null and d.endpoint_hash <> p_endpoint_hash then 'mismatch'
                 else 'connected' end,
    'disabled_reason', d.disabled_reason,
    'elsewhere', others);
end $$;

-- =============================================================================================================
-- Server-only functions (service role: the Vercel functions, or an administrator in the SQL editor)
-- =============================================================================================================

-- Save this installation's subscription for an account Habits is open to, while push is on (habit_config.push_enabled;
-- off: 'push disabled'). The newest owner of an endpoint wins, so a browser that switches accounts stops receiving the
-- previous account's reminders.
create or replace function public.habit_device_register(p_user uuid, p_installation uuid, p_endpoint text,
  p_p256dh text, p_auth text, p_label text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare d public.habit_devices; h text := encode(digest(p_endpoint, 'sha256'), 'hex');
begin
  if not public.habit_access_ok_id(p_user) then raise exception 'habits unavailable' using errcode = '42501'; end if;
  if not coalesce((select c.push_enabled from public.habit_config c), false) then raise exception 'push disabled' using errcode = '42501'; end if;
  perform public.habit_rate(p_user, 'device', 10, '1 hour');
  delete from public.habit_devices where endpoint = p_endpoint and (user_id <> p_user or installation_id <> p_installation);
  delete from public.habit_devices where installation_id = p_installation and user_id <> p_user;
  insert into public.habit_devices as x (user_id, installation_id, endpoint, endpoint_hash, p256dh, auth_secret, label)
  values (p_user, p_installation, p_endpoint, h, p_p256dh, p_auth, left(p_label, 60))
  on conflict (user_id, installation_id) do update set endpoint = excluded.endpoint, endpoint_hash = excluded.endpoint_hash,
    p256dh = excluded.p256dh, auth_secret = excluded.auth_secret, label = excluded.label,
    enabled = true, disabled_reason = null, failures = 0, updated_at = now()
  returning * into d;
  -- at most 10 devices per account: drop the oldest
  delete from public.habit_devices where id in (
    select id from public.habit_devices where user_id = p_user order by updated_at desc offset 10);
  return jsonb_build_object('device_id', d.id, 'endpoint_hash', h);
end $$;

-- Turn this installation off (Turn off on this device), or forget it entirely (sign-out / account switch).
create or replace function public.habit_device_remove(p_user uuid, p_installation uuid, p_forget boolean default false) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if p_forget then
    delete from public.habit_devices where installation_id = p_installation and user_id = p_user;
  else
    update public.habit_devices set enabled = false, disabled_reason = 'turned_off', updated_at = now()
     where installation_id = p_installation and user_id = p_user;
  end if;
  get diagnostics n = row_count;
  return n;
end $$;

-- Why a reminder should NOT go out now (null = send it). Checked again right before every send.
create or replace function public.habit_reminder_block(p_habit uuid, p_date date, p_device uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  h public.habits; s public.habit_settings; dv public.habit_devices; r public.habit_revisions;
  e public.habit_entries; wk date; sessions int;
begin
  select * into h from public.habits where id = p_habit;
  if not found then return 'gone'; end if;
  if not public.habit_access_ok_id(h.user_id) then return 'not_tester'; end if;
  if h.archived_at is not null or p_date < h.start_date or (h.archived_on is not null and p_date >= h.archived_on) then return 'inactive'; end if;
  if not h.reminder_enabled or h.reminder_time is null then return 'reminder_off'; end if;
  if h.reminder_paused then return 'habit_paused'; end if;
  select * into s from public.habit_settings where user_id = h.user_id;
  if not found then return 'no_settings'; end if;
  if s.reminders_paused then return 'all_paused'; end if;
  select * into dv from public.habit_devices where id = p_device;
  if not found or not dv.enabled or dv.user_id <> h.user_id then return 'device_off'; end if;
  r := public.habit_revision_at(h.id, p_date);
  if r.habit_id is null then return 'unscheduled'; end if;
  select * into e from public.habit_entries where habit_id = h.id and local_date = p_date;
  if h.cadence = 'daily' then
    if (r.days & public.habit_day_bit(p_date)) = 0 then return 'unscheduled'; end if;
    if e.skipped then return 'skipped'; end if;
    if coalesce(e.value, 0) >= r.target then return 'done'; end if;
  else
    if (h.reminder_days & public.habit_day_bit(p_date)) = 0 then return 'unscheduled'; end if;
    wk := public.habit_week_start(p_date);
    if exists (select 1 from public.habit_week_pauses where habit_id = h.id and week_start = wk) then return 'week_paused'; end if;
    if coalesce(e.value, 0) >= 1 then return 'logged_today'; end if;
    select count(*) into sessions from public.habit_entries
     where habit_id = h.id and local_date between wk and wk + 6 and value >= 1;
    if sessions >= r.target then return 'goal_met'; end if;
  end if;
  return null;
end $$;

-- The scheduler: queue reminders that are due now, expire late ones, then claim a bounded batch with a lease. While push
-- is off (habit_config.push_enabled) it queues and claims nothing, whatever reminder settings and devices are stored.
-- Overlapping runs are safe: the unique constraint stops double queuing and SKIP LOCKED stops double claiming.
-- A worker that dies mid-batch leaves claimed rows whose lease runs out; they are claimed again (a send that
-- had already gone out can then repeat once, so delivery is at-least-once within the 30-minute window).
create or replace function public.habit_dispatch_claim(p_now timestamptz default now(), p_limit int default 50, p_lease_seconds int default 120)
returns table (dispatch_id bigint, kind text, endpoint text, p256dh text, auth_secret text, title text, body text, url text, tag text, ttl int)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare x record; why text; h public.habits; s public.habit_settings;
begin
  if not coalesce((select c.push_enabled from public.habit_config c), false) then return; end if;
  -- 1. queue what is due: one row per habit, local date and enabled device (tests excluded)
  insert into public.habit_dispatch (kind, user_id, habit_id, device_id, local_date, due_at, expires_at)
  select 'reminder', hb.user_id, hb.id, dv.id, q.d, q.due,
         least(q.due + interval '30 minutes', public.habit_local_to_utc((q.d + 1)::timestamp, st.time_zone))
    from public.habits hb
    join public.habit_settings st on st.user_id = hb.user_id
    join public.habit_devices dv on dv.user_id = hb.user_id and dv.enabled
    cross join lateral (select (p_now at time zone st.time_zone)::date as d) dd
    cross join lateral (select dd.d, public.habit_local_to_utc(dd.d + hb.reminder_time, st.time_zone) as due) q
   where hb.reminder_enabled and hb.archived_at is null and hb.reminder_time is not null
     and public.habit_access_ok_id(hb.user_id)
     and hb.start_date <= q.d
     and q.due <= p_now
     and p_now < least(q.due + interval '30 minutes', public.habit_local_to_utc((q.d + 1)::timestamp, st.time_zone))
     and (case when hb.cadence = 'weekly' then hb.reminder_days
               else (public.habit_revision_at(hb.id, q.d)).days end & public.habit_day_bit(q.d)) <> 0
  on conflict on constraint habit_dispatch_once do nothing;

  -- 2. too late: more than 30 minutes, or the local day ended
  update public.habit_dispatch set status = 'expired', lease_until = null, updated_at = now()
   where status in ('pending', 'claimed') and expires_at <= p_now and (status = 'pending' or lease_until < p_now);

  -- 3. claim, re-checking every condition right before the send
  for x in
    select d.* from public.habit_dispatch d
     where d.due_at <= p_now and d.expires_at > p_now
       and (d.status = 'pending' or (d.status = 'claimed' and d.lease_until < p_now))
     order by d.due_at
     limit greatest(1, least(p_limit, 500))
     for update skip locked
  loop
    if x.kind = 'test' then
      why := case when not public.habit_access_ok_id(x.user_id) then 'not_tester' end;
    else
      why := public.habit_reminder_block(x.habit_id, x.local_date, x.device_id);
    end if;
    if why is not null then
      update public.habit_dispatch set status = 'cancelled', reason = why, lease_until = null, updated_at = now() where id = x.id;
      continue;
    end if;
    if x.attempts >= 3 then
      update public.habit_dispatch set status = 'failed', reason = 'too_many_attempts', lease_until = null, updated_at = now() where id = x.id;
      continue;
    end if;
    update public.habit_dispatch set status = 'claimed', attempts = attempts + 1,
      lease_until = p_now + make_interval(secs => p_lease_seconds), updated_at = now() where id = x.id;
    select * into h from public.habits where id = x.habit_id;
    select * into s from public.habit_settings where user_id = x.user_id;
    return query
      select x.id, x.kind, dv.endpoint, dv.p256dh, dv.auth_secret,
             coalesce((select c.push_title from public.habit_config c), 'Bodymath'),
             case when x.kind = 'test' then 'Test notification. Reminders on this device are working.'
                  when s.show_names then h.name
                  else 'Your habit reminder is ready.' end,
             case when x.kind = 'test' then '/habits/?view=reminders'
                  else '/habits/?habit=' || x.habit_id || '&date=' || x.local_date end,
             case when x.kind = 'test' then 'bm-test' else 'bm-' || left(x.habit_id::text, 8) || '-' || x.local_date end,
             greatest(60, least(1800, extract(epoch from (x.expires_at - p_now))::int))
        from public.habit_devices dv where dv.id = x.device_id;
  end loop;
end $$;

-- Record what the push service said. 'sent' = accepted by the push service (not proof the phone showed it).
drop function if exists public.habit_dispatch_result(bigint, text, text);
create or replace function public.habit_dispatch_result(p_id bigint, p_outcome text, p_error text default null, p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public as $$
declare d public.habit_dispatch;
begin
  select * into d from public.habit_dispatch where id = p_id for update;
  if not found or d.status <> 'claimed' then return 'ignored'; end if;
  if p_outcome = 'sent' then
    update public.habit_dispatch set status = 'sent', sent_at = now(), lease_until = null, last_error = null, updated_at = now() where id = p_id;
    update public.habit_devices set last_success_at = now(), failures = 0 where id = d.device_id;
  elsif p_outcome = 'gone' then                      -- 404/410: the subscription no longer exists
    update public.habit_dispatch set status = 'failed', reason = 'subscription_gone', last_error = left(p_error, 300), lease_until = null, updated_at = now() where id = p_id;
    update public.habit_devices set enabled = false, disabled_reason = 'subscription_expired', updated_at = now() where id = d.device_id;
  elsif p_outcome = 'retry' and d.attempts < 3 and d.expires_at > p_now then
    update public.habit_dispatch set status = 'pending', lease_until = null, last_error = left(p_error, 300), updated_at = now() where id = p_id;
    update public.habit_devices set failures = failures + 1 where id = d.device_id;
  else                                               -- permanent/configuration error, or out of retries
    update public.habit_dispatch set status = 'failed', reason = coalesce(nullif(p_outcome, 'retry'), 'retries_exhausted'),
      last_error = left(p_error, 300), lease_until = null, updated_at = now() where id = p_id;
    update public.habit_devices set failures = failures + 1 where id = d.device_id;
  end if;
  return 'ok';
end $$;

-- A test notification for one installation, while push is on ('push disabled' otherwise): rate limited (5 per 10
-- minutes per account), queued and claimed at once so it goes through the same sender and result handling as reminders.
create or replace function public.habit_test_claim(p_user uuid, p_installation uuid)
returns table (dispatch_id bigint, kind text, endpoint text, p256dh text, auth_secret text, title text, body text, url text, tag text, ttl int)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare dv public.habit_devices; recent int; new_id bigint;
begin
  if not public.habit_access_ok_id(p_user) then raise exception 'habits unavailable' using errcode = '42501'; end if;
  if not coalesce((select c.push_enabled from public.habit_config c), false) then raise exception 'push disabled' using errcode = '42501'; end if;
  select * into dv from public.habit_devices where user_id = p_user and installation_id = p_installation and enabled;
  if not found then raise exception 'this device is not connected' using errcode = 'P0002'; end if;
  select count(*) into recent from public.habit_dispatch t where t.user_id = p_user and t.kind = 'test' and t.created_at > now() - interval '10 minutes';
  if recent >= 5 then raise exception 'too many test notifications; wait a few minutes' using errcode = '54000'; end if;
  insert into public.habit_dispatch (kind, user_id, device_id, due_at, expires_at, status, attempts, lease_until)
  values ('test', p_user, dv.id, now(), now() + interval '10 minutes', 'claimed', 1, now() + interval '60 seconds')
  returning id into new_id;
  return query select new_id, 'test'::text, dv.endpoint, dv.p256dh, dv.auth_secret, coalesce((select c.push_title from public.habit_config c), 'Bodymath'),
    'Test notification. Reminders on this device are working.'::text, '/habits/?view=reminders'::text, 'bm-test'::text, 600;
end $$;

-- Housekeeping, run daily (supabase/ops/ops_cron_enable.sql schedules it, whether or not push is on).
create or replace function public.habit_cleanup() returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from public.habit_dispatch where created_at < now() - interval '30 days';
  delete from public.habit_receipts where created_at < now() - interval '3 days';
  delete from public.habit_rate_hits where at < now() - interval '2 days';
end $$;

-- =============================================================================================================
-- Function privileges (20261220000900_habits_ops.sql closes every habit_ function again at the end)
-- =============================================================================================================
do $$
declare f text;
begin
  -- everything starts closed
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'habit\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- signed-in clients (each one checks access itself)
grant execute on function public.habit_status() to anon, authenticated;
grant execute on function public.habit_access_ok() to authenticated;
grant execute on function public.habit_am_i_tester() to authenticated;
grant execute on function public.habit_me() to authenticated;
grant execute on function public.habit_save_settings(text, boolean, boolean) to authenticated;
grant execute on function public.habit_create(jsonb) to authenticated;
grant execute on function public.habit_update(uuid, jsonb, int) to authenticated;
grant execute on function public.habit_archive(uuid) to authenticated;
grant execute on function public.habit_delete(uuid) to authenticated;
grant execute on function public.habit_unarchive(uuid) to authenticated;
grant execute on function public.habit_lifetime_stats(date) to authenticated;
grant execute on function public.habit_set_done(uuid, date, boolean, int) to authenticated;
grant execute on function public.habit_add_amount(uuid, date, int, uuid) to authenticated;
grant execute on function public.habit_set_amount(uuid, date, int, int) to authenticated;
grant execute on function public.habit_set_skip(uuid, date, boolean) to authenticated;
grant execute on function public.habit_set_week_pause(uuid, date, boolean) to authenticated;
grant execute on function public.habit_device_status(uuid, text) to authenticated;
-- needed inside check constraints
grant execute on function public.habit_valid_tz(text) to authenticated;

-- last: the health-consent trigger on habits (when the consent migration is installed)
do $$ begin if to_regprocedure('bm_private.attach_health_consent()') is not null then perform bm_private.attach_health_consent(); end if; end $$;

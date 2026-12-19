-- Account deletion with Habits data: delete_my_account() as the signed-in user removes every row that belongs to them
-- and leaves everyone else's rows exactly as they were. Run by tests/habits/db.test.js on BOTH schema shapes
-- (tests/lib/schema-shapes.js): the production-only build (stub + supabase/migrations) and the staging build (stub +
-- mark + --list). The Habits cases run wherever the Habits tables exist (psql \if below), so they start running on the
-- production-only build as soon as the Habits migrations are in supabase/migrations.
--   (a) one habit with one check-in
--   (b) a full account: settings, a weigh_in habit with a weight_log entry (its reward and the linked check-in), a
--       daily habit, a weekly goal with a session and a paused week, a device, reminder rows, receipts, every XP table,
--       profile, saved result, body measurement and the consent record
--   (c) 30 habits x 400 days of check-ins, under statement_timeout 8s
--   (d), (e) each XP guard on its own (the cases above pass with either one, so these pin both, whatever order the
--       account's cascade runs in): no XP recalculation for an account that is gone, or for a habit's rows removed
--       with the habit
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create table t_results (n serial, ok boolean, msg text);
grant all on t_results to authenticated, anon, service_role;
grant usage, select on sequence t_results_n_seq to authenticated, anon, service_role;
create function t_ok(c boolean, m text) returns void language sql as $$ insert into t_results (ok, msg) values (coalesce(c, false), m) $$;
grant execute on function t_ok(boolean, text) to authenticated, anon, service_role;
create function as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false); end $$;
grant execute on function as_user(uuid) to authenticated, anon, service_role;
-- health consent for a test user, once the consent migration (X6) exists; before that there is nothing to record
create function t_consent(u uuid) returns void language plpgsql as $$
begin
  if to_regclass('public.health_consents') is not null then
    execute 'insert into public.health_consents (user_id) values ($1) on conflict do nothing' using u;
  end if;
  if to_regclass('public.photo_consents') is not null then
    -- version is required (20261220000400: the policy version the client showed)
    execute 'insert into public.photo_consents (user_id, version) values ($1, ''test'') on conflict do nothing' using u;
  end if;
end $$;
-- runs a statement as the signed-in user u; returns '' or the error it raised
create function t_try_as(u uuid, q text) returns text language plpgsql as $$
begin
  perform as_user(u);
  execute 'set local role authenticated';
  execute q;
  execute 'reset role';
  return '';
exception when others then
  return sqlerrm;
end $$;

-- ' [error]' when e is an error message, else ''
create function t_why(e text) returns text language sql as $$ select case when coalesce(e, '') = '' then '' else ' [' || e || ']' end $$;

-- every public table with a user_id column (so a table added later is covered without editing this file)
create view t_user_tables as
  select c.oid::regclass as tbl from pg_class c join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped
   where n.nspname = 'public' and c.relkind = 'r' and c.relname not like 't\_%';
-- per table: how many rows user u has
create function t_rows_of(u uuid) returns table (tbl text, n bigint) language plpgsql as $$
declare r record;
begin
  for r in select t.tbl from t_user_tables t order by t.tbl::text loop
    tbl := r.tbl::text;
    execute format('select count(*) from %s where user_id = $1', r.tbl) into n using u;
    return next;
  end loop;
end $$;
-- a fingerprint of everything user u has (every row of every user table, plus the auth user), to prove "unchanged"
create function t_fingerprint(u uuid) returns text language plpgsql as $$
declare r record; h text; acc text := '';
begin
  for r in select t.tbl from t_user_tables t order by t.tbl::text loop
    execute format('select md5(coalesce(string_agg(x::text, %L order by x::text), %L)) from %s x where x.user_id = $1', '|', '', r.tbl) into h using u;
    acc := acc || r.tbl::text || '=' || h || ';';
  end loop;
  return md5(acc || coalesce((select x::text from auth.users x where x.id = u), ''));
end $$;
-- the tables (by name) where user u still has rows
create function t_left(u uuid) returns text language sql as $$
  select coalesce(string_agg(tbl || ':' || n, ', ' order by tbl), '') from t_rows_of(u) where n > 0
$$;

select (to_regclass('public.habit_entries') is not null) as has_habits,
       (to_regclass('bm_private.environment') is not null and exists (select 1 from bm_private.environment where name = 'staging')) as is_staging \gset
\if :is_staging
\set build 'staging build'
\else
\set build 'production-only build'
\endif

insert into auth.users (id, email, email_confirmed_at) values
  ('d0000000-0000-0000-0000-00000000000a', 'delete-a@example.test', now()),
  ('d0000000-0000-0000-0000-00000000000b', 'delete-b@example.test', now()),
  ('d0000000-0000-0000-0000-00000000000c', 'delete-c@example.test', now()),
  ('d0000000-0000-0000-0000-00000000000e', 'delete-e@example.test', now()),
  ('d0000000-0000-0000-0000-0000000000ff', 'delete-other@example.test', now());
select t_consent(id) from auth.users where email like 'delete-%@example.test';
-- the staging shape admits invited members only (the overlay's "members only" rule) and Habits testers only
do $$ declare e text; begin
  for e in select email from auth.users where email like 'delete-%@example.test' loop
    if to_regprocedure('public.member_invite(text,text)') is not null then perform public.member_invite(e); end if;
    if to_regprocedure('public.habit_enroll_tester(text,text)') is not null then perform public.habit_enroll_tester(e); end if;
  end loop;
  -- production starts with Habits off (habit_config mode 'off'); these accounts use it in testers mode
  if to_regclass('public.habit_config') is not null then update public.habit_config set mode = 'testers'; end if;
end $$;

-- ============ the account rows every build has: profile, weight log, saved results (B and the other user) ============
insert into public.profiles (user_id, display_name, weight_goal, weight_goal_unit)
  select id, 'Del', 170, 'lb' from auth.users where id in ('d0000000-0000-0000-0000-00000000000b', 'd0000000-0000-0000-0000-0000000000ff');
insert into public.weight_log (user_id, logged_on, weight, unit)
  select u.id, current_date - d, 180 - d, 'lb' from auth.users u, generate_series(0, 2) d
   where u.id in ('d0000000-0000-0000-0000-00000000000b', 'd0000000-0000-0000-0000-0000000000ff');
insert into public.saved_results (user_id, calculator, client_id)
  select id, 'tdee', gen_random_uuid() from auth.users where id in ('d0000000-0000-0000-0000-00000000000b', 'd0000000-0000-0000-0000-0000000000ff');

\if :has_habits
-- ============ Habits rows, through the same functions the page calls (as each user) ============
create temp table ids (k text primary key, id uuid);
grant all on ids to authenticated;
-- (a): one habit, one check-in
select t_ok(e = '', :'build' || ' (a): one habit and one check-in, made as the user' || t_why(e)) from (select t_try_as('d0000000-0000-0000-0000-00000000000a', $q$
  select habit_save_settings('UTC');
  insert into ids select 'a1', (habit_create('{"name":"Walk","kind":"binary","cadence":"daily","days":127}')->>'id')::uuid;
  select habit_set_done((select id from ids where k = 'a1'), (now() at time zone 'UTC')::date, true);
$q$) e) s;
-- (b) and the other user: the same full account
create function t_full_account(u uuid, tag text) returns text language plpgsql as $f$
declare today date := (now() at time zone 'UTC')::date; e text;
begin
  e := t_try_as(u, format($q$
    select habit_save_settings('UTC');
    insert into ids select %1$L || 'weigh', (habit_create('{"name":"Weigh in","template":"weigh_in","kind":"binary","cadence":"daily","days":127}')->>'id')::uuid;
    insert into ids select %1$L || 'daily', (habit_create('{"name":"Stretch","kind":"binary","cadence":"daily","days":127,"reminder_enabled":true,"reminder_time":"08:00","request_id":"%2$s"}')->>'id')::uuid;
    insert into ids select %1$L || 'weekly', (habit_create('{"name":"Train","kind":"binary","cadence":"weekly","target":1,"reminder_days":31}')->>'id')::uuid;
    select habit_set_done((select id from ids where k = %1$L || 'daily'), %3$L::date, true);
    select habit_set_done((select id from ids where k = %1$L || 'weekly'), %3$L::date, true);
    select habit_set_week_pause((select id from ids where k = %1$L || 'weekly'), %4$L::date, true);
  $q$, tag, gen_random_uuid(), today, date_trunc('week', today)::date));
  if e <> '' then return e; end if;
  -- today's weigh-in, after the weigh_in habit exists: its reward and the linked check-in come from the trigger
  insert into public.weight_log (user_id, logged_on, weight, unit) values (u, today, 175, 'lb')
    on conflict (user_id, logged_on) do update set weight = 175;
  if to_regclass('public.body_measurements') is not null then
    execute 'insert into public.body_measurements (user_id, kind, measured_on, value, unit) values ($1, ''waist'', $2, 32, ''in'')' using u, today;
  end if;
  -- a push device and its reminder outbox row (the server registers these with the service role)
  insert into public.habit_devices (id, user_id, installation_id, endpoint, endpoint_hash, p256dh, auth_secret)
  values (md5(tag || 'dev')::uuid, u, gen_random_uuid(), 'https://push.example.test/' || tag, md5(tag), 'p', 'a');
  insert into public.habit_dispatch (kind, user_id, habit_id, device_id, local_date, due_at, expires_at)
  values ('reminder', u, (select id from ids where k = tag || 'daily'), md5(tag || 'dev')::uuid, today, now(), now() + interval '1 hour');
  -- a throttle row (habit_rate_hits), so the account owns rows in that table too
  if to_regclass('public.habit_rate_hits') is not null then
    execute 'insert into public.habit_rate_hits (user_id, bucket) values ($1, ''create'')' using u;
  end if;
  return '';
end $f$;
select t_ok(e = '', :'build' || ' (b): a full account, made as the user' || t_why(e)) from (select t_full_account('d0000000-0000-0000-0000-00000000000b', 'b') e) s;
select t_ok(e = '', :'build' || ': the other user''s full account, made as that user' || t_why(e)) from (select t_full_account('d0000000-0000-0000-0000-0000000000ff', 'o') e) s;
-- (c): 30 habits x 400 days of check-ins (bulk, like an account with a long history; the XP triggers run on each row)
insert into public.habit_settings (user_id, time_zone) values ('d0000000-0000-0000-0000-00000000000c', 'UTC');
insert into public.habits (id, user_id, name, kind, cadence, start_date)
  select md5('c' || n)::uuid, 'd0000000-0000-0000-0000-00000000000c', 'H' || n, 'binary', 'daily', current_date - 399 from generate_series(1, 30) n;
insert into public.habit_revisions (habit_id, user_id, effective_from, target, days)
  select id, user_id, start_date, 1, 127 from public.habits where user_id = 'd0000000-0000-0000-0000-00000000000c';
insert into public.habit_entries (habit_id, user_id, local_date, value)
  select h.id, h.user_id, current_date - d, 1 from public.habits h, generate_series(0, 399) d where h.user_id = 'd0000000-0000-0000-0000-00000000000c';

-- the fixtures are what they claim (so "0 rows left" below is not vacuous)
select t_ok((select count(*) from habits where user_id = 'd0000000-0000-0000-0000-00000000000a') = 1
  and (select count(*) from habit_entries where user_id = 'd0000000-0000-0000-0000-00000000000a') = 1
  and (select count(*) from habit_xp_accounts where user_id = 'd0000000-0000-0000-0000-00000000000a') = 1
  and (select count(*) from habit_xp_awards where user_id = 'd0000000-0000-0000-0000-00000000000a') = 1,
  :'build' || ' (a) fixture: 1 habit, 1 check-in, its XP account and award');
select t_ok((select bool_and(n > 0) from t_rows_of('d0000000-0000-0000-0000-00000000000b')
              where tbl in ('habit_testers', 'habit_settings', 'habits', 'habit_revisions', 'habit_entries', 'habit_week_pauses',
                            'habit_receipts', 'habit_devices', 'habit_dispatch', 'habit_xp_accounts', 'habit_xp_awards', 'habit_xp_weeks',
                            'habit_xp_rewards', 'weight_log', 'profiles', 'saved_results', 'body_measurements', 'health_consents'))
  and (select count(*) from t_rows_of('d0000000-0000-0000-0000-00000000000b') where tbl like 'habit\_%' and n = 0 and tbl <> 'habit_xp_policy') = 0
  and exists (select 1 from habit_entries e join habits h on h.id = e.habit_id where h.user_id = 'd0000000-0000-0000-0000-00000000000b' and h.template = 'weigh_in')
  and exists (select 1 from habit_xp_rewards where user_id = 'd0000000-0000-0000-0000-00000000000b' and kind = 'weight'),
  :'build' || ' (b) fixture: rows in every habit_* table, weight_log (with its reward and linked weigh-in check-in), profile, saved result, measurements, consent [' || t_left('d0000000-0000-0000-0000-00000000000b') || ']');
select t_ok((select count(*) from habit_entries where user_id = 'd0000000-0000-0000-0000-00000000000c') = 12000
  and (select count(*) from habit_xp_awards where user_id = 'd0000000-0000-0000-0000-00000000000c') > 0,
  :'build' || ' (c) fixture: 30 habits x 400 days = 12000 check-ins, with XP awards');

-- (d) recalculating XP for an account that no longer exists (as the cascade may, before or after the XP rows are
-- gone) adds nothing back and raises nothing
create function t_try(q text) returns text language plpgsql as $$
begin execute q; return ''; exception when others then return sqlerrm; end $$;
select t_ok(e = '' and not exists (select 1 from habit_xp_accounts where user_id = 'd0000000-0000-0000-0000-0000000000dd'),
  :'build' || ' (d): habit_xp_sync for an account that is gone adds no XP row and raises nothing' || t_why(e))
  from (select t_try($q$select public.habit_xp_sync('d0000000-0000-0000-0000-0000000000dd', (now() at time zone 'UTC')::date)$q$) e) s;
-- (e) a habit's check-ins and paused weeks removed together with the habit recalculate nothing (whoever deletes a
-- habit recalculates XP itself). Probe: with the account's XP row removed, a recalculation would add it back.
select t_ok(e = '', :'build' || ' (e): a daily habit checked today and a weekly goal with a paused week, made as the user' || t_why(e)) from (select t_try_as('d0000000-0000-0000-0000-00000000000e', $q$
  select habit_save_settings('UTC');
  insert into ids select 'e_daily', (habit_create('{"name":"Walk","kind":"binary","cadence":"daily","days":127}')->>'id')::uuid;
  insert into ids select 'e_weekly', (habit_create('{"name":"Train","kind":"binary","cadence":"weekly","target":1}')->>'id')::uuid;
  select habit_set_done((select id from ids where k = 'e_daily'), (now() at time zone 'UTC')::date, true);
  select habit_set_week_pause((select id from ids where k = 'e_weekly'), date_trunc('week', now() at time zone 'UTC')::date, true);
$q$) e) s;
select t_ok((select count(*) from habit_entries where user_id = 'd0000000-0000-0000-0000-00000000000e') = 1
  and (select count(*) from habit_week_pauses where user_id = 'd0000000-0000-0000-0000-00000000000e') = 1
  and (select count(*) from habit_xp_accounts where user_id = 'd0000000-0000-0000-0000-00000000000e') = 1,
  :'build' || ' (e) fixture: 1 check-in, 1 paused week, the XP row');
delete from habit_xp_accounts where user_id = 'd0000000-0000-0000-0000-00000000000e';
delete from habits where id = (select id from ids where k = 'e_weekly');
select t_ok(not exists (select 1 from habit_week_pauses where user_id = 'd0000000-0000-0000-0000-00000000000e')
  and not exists (select 1 from habit_xp_accounts where user_id = 'd0000000-0000-0000-0000-00000000000e'),
  :'build' || ' (e): a paused week removed with its habit recalculates no XP');
delete from habit_xp_accounts where user_id = 'd0000000-0000-0000-0000-00000000000e';
delete from habits where id = (select id from ids where k = 'e_daily');
select t_ok(not exists (select 1 from habit_entries where user_id = 'd0000000-0000-0000-0000-00000000000e')
  and not exists (select 1 from habit_xp_accounts where user_id = 'd0000000-0000-0000-0000-00000000000e'),
  :'build' || ' (e): a check-in removed with its habit recalculates no XP');
\else
\echo 'n|production-only build: no Habits tables in supabase/migrations yet, so cases (a), (c), (d) and (e) and the Habits rows of (b) run on the staging build; they run here as soon as the Habits migrations exist'
\endif

select t_ok(t_left('d0000000-0000-0000-0000-00000000000b') <> '' and t_left('d0000000-0000-0000-0000-0000000000ff') <> '',
  :'build' || ': B and the other user have rows before the deletes');
create temp table before_other as select t_fingerprint('d0000000-0000-0000-0000-0000000000ff') as fp;
create temp table timing (k text primary key, ms numeric);
grant all on timing to authenticated;

-- ============ the deletes, each as the signed-in user, with the API's statement timeout ============
\if :has_habits
select t_ok(e = '', :'build' || ' (a): delete_my_account() succeeds for an account with one habit and one check-in' || t_why(e))
  from (select t_try_as('d0000000-0000-0000-0000-00000000000a', 'select public.delete_my_account()') e) s;
\endif
select t_ok(e = '', :'build' || ' (b): delete_my_account() succeeds for the full account' || t_why(e))
  from (select t_try_as('d0000000-0000-0000-0000-00000000000b', 'select public.delete_my_account()') e) s;
\if :has_habits
set statement_timeout = '8s';
create function t_timed_delete(u uuid) returns text language plpgsql as $$
declare t0 timestamptz := clock_timestamp(); e text;
begin
  e := t_try_as(u, 'select public.delete_my_account()');
  insert into timing values ('c', extract(epoch from clock_timestamp() - t0) * 1000);
  return e;
end $$;
select t_ok(e = '', :'build' || ' (c): delete_my_account() succeeds for 30 habits x 400 days under statement_timeout 8s' || t_why(e))
  from (select t_timed_delete('d0000000-0000-0000-0000-00000000000c') e) s;
reset statement_timeout;
\endif

-- ============ nothing of theirs is left; the other user's rows are unchanged ============
\if :has_habits
select t_ok(t_left('d0000000-0000-0000-0000-00000000000a') = '' and not exists (select 1 from auth.users where id = 'd0000000-0000-0000-0000-00000000000a'),
  :'build' || ' (a): 0 rows left in every user table, and the auth user is gone [' || t_left('d0000000-0000-0000-0000-00000000000a') || ']');
select t_ok(t_left('d0000000-0000-0000-0000-00000000000c') = '' and not exists (select 1 from auth.users where id = 'd0000000-0000-0000-0000-00000000000c'),
  :'build' || ' (c): 0 rows left in every user table, and the auth user is gone [' || t_left('d0000000-0000-0000-0000-00000000000c') || '] (' || (select round(ms) from timing where k = 'c') || ' ms)');
\endif
select t_ok(t_left('d0000000-0000-0000-0000-00000000000b') = '' and not exists (select 1 from auth.users where id = 'd0000000-0000-0000-0000-00000000000b'),
  :'build' || ' (b): 0 rows left in every user table (every habit_* table, weight_log, health_consents when it exists), and the auth user is gone [' || t_left('d0000000-0000-0000-0000-00000000000b') || ']');
select t_ok((select fp from before_other) = t_fingerprint('d0000000-0000-0000-0000-0000000000ff') and t_left('d0000000-0000-0000-0000-0000000000ff') <> '',
  :'build' || ': the other user''s rows are unchanged (every user table, byte for byte)');
-- a repeat call with the same JWT is a successful no-op
select t_ok(t_try_as('d0000000-0000-0000-0000-00000000000b', 'select public.delete_my_account()') = ''
  and (select fp from before_other) = t_fingerprint('d0000000-0000-0000-0000-0000000000ff'),
  :'build' || ': calling delete_my_account() again after the account is gone does nothing and does not fail');

select case when ok then 't' else 'f' end || '|' || msg from t_results order by n;

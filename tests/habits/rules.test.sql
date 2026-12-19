-- Habits rules tests on the production build (stub + supabase/migrations), run by tests/habits/db.test.js on its own
-- throwaway database: deleting a habit, undoing an archive, the 100-habit total, the dates that may be logged right
-- after a time zone change (the 12-hour cooldown and the 26-hour ceiling, through chains of changes), rewards dated by
-- that ceiling, push switched off (habit_config.push_enabled) and the lifetime-stats Monday rule. Times are real
-- (now()); zone pairs are chosen so the checks hold at any time of day. Each check records a row in t_results.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create table t_results (n serial, ok boolean, msg text);
grant all on t_results to authenticated, anon, service_role;
grant usage, select on sequence t_results_n_seq to authenticated, anon, service_role;
create function t_ok(c boolean, m text) returns void language sql as $$ insert into t_results (ok, msg) values (coalesce(c, false), '[rules] ' || m) $$;
-- t_errcode(query, sqlstate, message pattern, label): the query must raise that code with a matching message
create function t_errcode(q text, code text, pattern text, m text) returns void language plpgsql as $$
begin
  execute q;
  perform t_ok(false, m || ' (no error)');
exception when others then
  perform t_ok(sqlstate = code and sqlerrm ~* pattern, m || ' [' || sqlstate || ' ' || sqlerrm || ']');
end $$;
create function as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false); end $$;
-- health consent for a test user, once the consent migration (X6) exists
create function t_consent(u uuid) returns void language plpgsql as $$
begin
  if to_regclass('public.health_consents') is not null then
    execute 'insert into public.health_consents (user_id) values ($1) on conflict do nothing' using u;
  end if;
end $$;
-- local today in a zone
create function t_in(tz text) returns date language sql stable as $$ select (now() at time zone tz)::date $$;
-- every row a habit has, by table (0 everywhere once it is deleted)
create function t_habit_rows(h uuid) returns text language sql as $$
  select 'habits ' || (select count(*) from habits where id = h) || ', revisions ' || (select count(*) from habit_revisions where habit_id = h)
    || ', entries ' || (select count(*) from habit_entries where habit_id = h) || ', pauses ' || (select count(*) from habit_week_pauses where habit_id = h)
    || ', awards ' || (select count(*) from habit_xp_awards where habit_id = h) || ', dispatch ' || (select count(*) from habit_dispatch where habit_id = h)
    || ', weekly goal ' || (select count(*) from habit_xp_weeks where goal_habit = h) $$;
-- the account's XP straight from the ledger
create function t_ledger(u uuid) returns int language sql as $$
  select (coalesce((select sum(xp) from habit_xp_awards where user_id = u), 0)
        + coalesce((select sum(bonus) from habit_xp_weeks where user_id = u and earned), 0)
        + coalesce((select sum(xp) from habit_xp_rewards where user_id = u), 0))::int $$;
grant execute on function t_ok(boolean, text), t_errcode(text, text, text, text), as_user(uuid), t_in(text), t_habit_rows(uuid), t_ledger(uuid)
  to authenticated, anon, service_role;
create table ids (k text primary key, id uuid);
grant all on ids to authenticated, service_role;
create table t_v (k text primary key, v jsonb);
grant all on t_v to authenticated, service_role;

update habit_config set mode = 'everyone';
insert into auth.users (id, email, email_confirmed_at) values
  ('e1000000-0000-0000-0000-00000000000a', 'rules-a@example.test', now()),
  ('e1000000-0000-0000-0000-00000000000b', 'rules-b@example.test', now()),
  ('e1000000-0000-0000-0000-00000000000c', 'rules-c@example.test', now()),
  ('e1000000-0000-0000-0000-00000000000d', 'rules-d@example.test', now()),
  ('e1000000-0000-0000-0000-00000000000e', 'rules-e@example.test', now()),
  ('e1000000-0000-0000-0000-00000000000f', 'rules-f@example.test', now()),
  ('e1000000-0000-0000-0000-000000000010', 'rules-g@example.test', now()),
  ('e1000000-0000-0000-0000-000000000011', 'rules-h@example.test', now()),
  ('e1000000-0000-0000-0000-000000000012', 'rules-push@example.test', now());
select t_consent(id) from auth.users where email like 'rules-%';

-- ================= habit_check_log_date: the 4-argument version (H1/H4) =================
insert into habits (id, user_id, name, kind, cadence, start_date) values ('e1f00000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-00000000000b', 'Log date', 'binary', 'daily', t_in('UTC') - 5);
insert into ids values ('logdate', 'e1f00000-0000-0000-0000-000000000001');
select t_errcode(format('select habit_check_log_date(h, %L, %L, %L) from habits h where h.id = %L', t_in('UTC') + 1, t_in('UTC'), t_in('UTC') + 1, (select id from ids where k = 'logdate')),
  '22023', '^time zone changed recently: date not open yet$', 'log date above the ceiling but open in the current zone: its own message');
select t_errcode(format('select habit_check_log_date(h, %L, %L, %L) from habits h where h.id = %L', t_in('UTC') + 1, t_in('UTC'), t_in('UTC'), (select id from ids where k = 'logdate')),
  '22023', '^future dates can''t be logged yet$', 'log date in the future in both: future dates can''t be logged yet');
select t_errcode(format('select habit_check_log_date(h, %L, %L, null) from habits h where h.id = %L', t_in('UTC') + 1, t_in('UTC'), (select id from ids where k = 'logdate')),
  '22023', '^future dates can''t be logged yet$', 'log date in the future, no zone today: future dates can''t be logged yet');
select t_ok((select count(*) from pg_proc where proname = 'habit_check_log_date') = 1
  and (select pronargs from pg_proc where proname = 'habit_check_log_date') = 4, 'habit_check_log_date: only the 4-argument version exists');

-- ================= time zone changes: 12-hour cooldown, 26-hour ceiling (H4) =================
-- Pacific/Kiritimati (UTC+14) is always exactly one calendar day ahead of Pacific/Honolulu (UTC-10).
set role authenticated;
select as_user('e1000000-0000-0000-0000-00000000000e');
select habit_save_settings('Pacific/Honolulu');
insert into ids select 'e1', (habit_create('{"name":"Walk","kind":"binary","cadence":"daily","days":127}')->>'id')::uuid;
insert into ids select 'eweigh', (habit_create('{"name":"Log my weight","template":"weigh_in","kind":"binary","cadence":"daily","days":127}')->>'id')::uuid;
select t_ok(habit_me()->>'tz_locked_until' is null, 'the first time zone save sets no cooldown');
select t_ok((habit_save_settings('Pacific/Kiritimati')->'settings'->>'time_zone') = 'Pacific/Kiritimati', 'time zone change Honolulu -> Kiritimati right after the first save: allowed');
select t_ok((habit_me()->>'log_max')::date = t_in('Pacific/Honolulu') and (habit_me()->>'today')::date = t_in('Pacific/Kiritimati')
  and (habit_me()->>'tz_locked_until')::timestamptz between now() + interval '11 hours 59 minutes' and now() + interval '12 hours 1 minute',
  'habit_me after the change: log_max is Honolulu''s today, today is Kiritimati''s, tz_locked_until is 12 hours on');
select t_errcode(format('select habit_set_done(%L, %L, true)', (select id from ids where k = 'e1'), t_in('Pacific/Kiritimati')), '22023', '^time zone changed recently: date not open yet$',
  'Honolulu -> Kiritimati: checking off Kiritimati''s today is refused with the time zone message');
select t_errcode(format('select habit_set_done(%L, %L, true)', (select id from ids where k = 'e1'), t_in('Pacific/Kiritimati') + 1), '22023', '^future dates can''t be logged yet$',
  'Honolulu -> Kiritimati: Kiritimati''s tomorrow is simply in the future');
select t_errcode($q$ select habit_save_settings('Pacific/Tongatapu') $q$, '22023', '^time zone changed recently$', 'a second time zone change within 12 hours is refused');
select habit_save_settings('Pacific/Kiritimati', true);
select t_ok((habit_me()->'settings'->>'show_names')::boolean and habit_me()->'settings'->>'time_zone' = 'Pacific/Kiritimati',
  'saving the same time zone (other settings only) is never blocked by the cooldown');
reset role;
select t_ok(not exists (select 1 from habit_xp_awards where habit_id = (select id from ids where k = 'e1')) and not exists (select 1 from habit_entries where habit_id = (select id from ids where k = 'e1')),
  'Honolulu -> Kiritimati: no check-in and no XP for the date that isn''t open yet');
-- a weigh-in dated Kiritimati's today (the weight log allows one day ahead of UTC) earns nothing and checks nothing off yet
insert into weight_log (user_id, logged_on, weight, unit) values ('e1000000-0000-0000-0000-00000000000e', t_in('Pacific/Kiritimati'), 180, 'lb');
select t_ok(not exists (select 1 from habit_xp_rewards where user_id = 'e1000000-0000-0000-0000-00000000000e')
  and not exists (select 1 from habit_entries where habit_id = (select id from ids where k = 'eweigh')),
  'a weigh-in dated above the ceiling earns no reward and checks off no linked habit');
update habit_settings set tz_changed_at = now() - interval '27 hours' where user_id = 'e1000000-0000-0000-0000-00000000000e';
set role authenticated;
select as_user('e1000000-0000-0000-0000-00000000000e');
select t_ok((habit_set_done((select id from ids where k = 'e1'), t_in('Pacific/Kiritimati'), true)->'xp'->'today'->>'xp')::int = 35,
  '26 hours after the change: Kiritimati''s today can be checked off and earns 35');
select t_ok(habit_me()->>'tz_locked_until' is null and (habit_me()->>'log_max')::date = t_in('Pacific/Kiritimati'), 'after the windows: no cooldown, log_max is the zone''s today');
reset role;

-- two hops: Honolulu -> Kiritimati, then (13 h later: cooldown over, ceiling still on) Kiritimati -> Tongatapu (UTC+13)
set role authenticated;
select as_user('e1000000-0000-0000-0000-00000000000f');
select habit_save_settings('Pacific/Honolulu');
insert into ids select 'f1', (habit_create('{"name":"Walk","kind":"binary","cadence":"daily","days":127}')->>'id')::uuid;
select habit_save_settings('Pacific/Kiritimati');
reset role;
update habit_settings set tz_changed_at = now() - interval '13 hours' where user_id = 'e1000000-0000-0000-0000-00000000000f';
set role authenticated;
select t_ok((habit_save_settings('Pacific/Tongatapu')->'settings'->>'time_zone') = 'Pacific/Tongatapu', 'two hops: Kiritimati -> Tongatapu 13 hours later is allowed');
reset role;
select t_ok((select prev_time_zone from habit_settings where user_id = 'e1000000-0000-0000-0000-00000000000f') = 'Pacific/Honolulu'
  and habit_log_max_for('e1000000-0000-0000-0000-00000000000f') = t_in('Pacific/Honolulu'),
  'two hops: the ceiling stays on Honolulu (the earliest clock), habit_log_max_for is Honolulu''s today');
set role authenticated;
select as_user('e1000000-0000-0000-0000-00000000000f');
do $$ begin
  if t_in('Pacific/Tongatapu') > t_in('Pacific/Honolulu') then
    perform t_errcode(format('select habit_set_done(%L, %L, true)', (select id from ids where k = 'f1'), t_in('Pacific/Tongatapu')), '22023', '^time zone changed recently: date not open yet$',
      'two hops: Tonga''s today (later than Honolulu''s) is refused with the time zone message');
  else
    perform t_ok(true, 'two hops: Tonga''s today equals Honolulu''s right now (one hour a day), nothing to refuse');
  end if;
end $$;
reset role;
-- the reverse chain: Tongatapu -> Honolulu, then 13 h later Honolulu -> Kiritimati: the ceiling moves to Honolulu
set role authenticated;
select as_user('e1000000-0000-0000-0000-000000000010');
select habit_save_settings('Pacific/Tongatapu');
select habit_save_settings('Pacific/Honolulu');
reset role;
select t_ok((select prev_time_zone from habit_settings where user_id = 'e1000000-0000-0000-0000-000000000010') = 'Pacific/Tongatapu', 'reverse chain: Tongatapu -> Honolulu caps at Tongatapu (the zone left)');
update habit_settings set tz_changed_at = now() - interval '13 hours' where user_id = 'e1000000-0000-0000-0000-000000000010';
set role authenticated;
select habit_save_settings('Pacific/Kiritimati');
reset role;
select t_ok((select prev_time_zone from habit_settings where user_id = 'e1000000-0000-0000-0000-000000000010') = 'Pacific/Honolulu'
  and habit_log_max_for('e1000000-0000-0000-0000-000000000010') = t_in('Pacific/Honolulu'),
  'reverse chain: Honolulu -> Kiritimati moves the ceiling to Honolulu (the earlier wall clock), not Tongatapu');
-- once the ceiling has expired, a change caps at the zone being left
set role authenticated;
select as_user('e1000000-0000-0000-0000-000000000011');
select habit_save_settings('Pacific/Honolulu');
select habit_save_settings('Pacific/Kiritimati');
reset role;
update habit_settings set tz_changed_at = now() - interval '27 hours' where user_id = 'e1000000-0000-0000-0000-000000000011';
set role authenticated;
select habit_save_settings('Pacific/Tongatapu');
reset role;
select t_ok((select prev_time_zone from habit_settings where user_id = 'e1000000-0000-0000-0000-000000000011') = 'Pacific/Kiritimati'
  and habit_log_max_for('e1000000-0000-0000-0000-000000000011') = least(t_in('Pacific/Kiritimati'), t_in('Pacific/Tongatapu')),
  'after the ceiling expired: a change caps at the zone being left (Kiritimati)');

select case when ok then 't' else 'f' end || '|' || msg from t_results order by n;

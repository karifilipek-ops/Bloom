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
-- t_consent(uid) (health-data consent for a test user) comes from tests/lib/consent-helper.sql, loaded in front of this file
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

-- ================= delete a habit (H1) =================
set role authenticated;
select as_user('e1000000-0000-0000-0000-00000000000a');
select habit_save_settings('UTC');
insert into ids select 'a' || n, (habit_create(format('{"name":"Daily %s","kind":"binary","cadence":"daily","days":127}', n)::jsonb)->>'id')::uuid from generate_series(1, 4) n;
insert into ids select 'aw1', (habit_create('{"name":"Train","kind":"binary","cadence":"weekly","target":1,"reminder_days":127}')->>'id')::uuid;
insert into ids select 'aw2', (habit_create('{"name":"Cardio","kind":"binary","cadence":"weekly","target":1,"reminder_days":127}')->>'id')::uuid;
-- four habits done today: the first three earn (105)
select habit_set_done((select id from ids where k = 'a' || n), t_in('UTC'), true) from generate_series(1, 4) n;
-- both weekly goals have a session this week; the first one is the week's goal and earns the bonus
select habit_set_done((select id from ids where k = 'aw1'), t_in('UTC'), true);
select habit_set_done((select id from ids where k = 'aw2'), t_in('UTC'), true);
reset role;
-- a paused week and a reminder outbox row for the first daily habit (made directly: they cascade with the habit)
insert into habit_week_pauses (habit_id, user_id, week_start) select id, 'e1000000-0000-0000-0000-00000000000a', habit_week_start(t_in('UTC')) - 7 from ids where k = 'aw1';
insert into habit_devices (id, user_id, installation_id, endpoint, endpoint_hash, p256dh, auth_secret)
  values ('e1d00000-0000-0000-0000-00000000000a', 'e1000000-0000-0000-0000-00000000000a', gen_random_uuid(), 'https://push.example.test/rules-a', md5('rules-a'), 'p', 'a');
insert into habit_dispatch (kind, user_id, habit_id, device_id, local_date, due_at, expires_at)
  select 'reminder', 'e1000000-0000-0000-0000-00000000000a', id, 'e1d00000-0000-0000-0000-00000000000a', t_in('UTC'), now(), now() + interval '1 hour' from ids where k = 'a1';
select t_ok((select count(*) from habit_xp_awards where user_id = 'e1000000-0000-0000-0000-00000000000a' and local_date = t_in('UTC')) = 3
  and exists (select 1 from habit_xp_awards where habit_id = (select id from ids where k = 'a1'))
  and not exists (select 1 from habit_xp_awards where habit_id = (select id from ids where k = 'a4'))
  and (select goal_habit from habit_xp_weeks where user_id = 'e1000000-0000-0000-0000-00000000000a' and week_start = habit_week_start(t_in('UTC'))) = (select id from ids where k = 'aw1'),
  'delete fixture: 4 daily habits done today (the first 3 rewarded), the first weekly goal is this week''s bonus goal');
-- another account can't delete it
set role authenticated;
select as_user('e1000000-0000-0000-0000-00000000000b');
select habit_save_settings('UTC');
select t_errcode(format('select habit_delete(%L)', (select id from ids where k = 'a1')), 'P0002', '^habit not found$', 'delete: another account''s habit gives habit not found');
select as_user('e1000000-0000-0000-0000-00000000000a');
insert into t_v select 'del', habit_delete((select id from ids where k = 'a1'));
reset role;
select t_ok(t_habit_rows((select id from ids where k = 'a1')) = 'habits 0, revisions 0, entries 0, pauses 0, awards 0, dispatch 0, weekly goal 0',
  'delete: 0 rows for the habit in habits, habit_revisions, habit_entries, habit_week_pauses, habit_xp_awards, habit_dispatch and habit_xp_weeks ('
  || t_habit_rows((select id from ids where k = 'a1')) || ')');
select t_ok((select count(*) from habit_xp_awards where user_id = 'e1000000-0000-0000-0000-00000000000a' and local_date = t_in('UTC')) = 3
  and exists (select 1 from habit_xp_awards where habit_id = (select id from ids where k = 'a4')),
  'delete: the freed slot is refilled by the fourth habit done that day (still 105 XP that date)');
select t_ok(((select v from t_v where k = 'del')->>'deleted')::boolean and ((select v from t_v where k = 'del')->'xp'->>'total')::int = t_ledger('e1000000-0000-0000-0000-00000000000a'),
  'delete: the answer says deleted and its XP total equals the remaining awards, earned weekly bonuses and rewards');
-- deleting the weekly XP goal: that week's bonus row goes, and the week picks the other weekly goal again
set role authenticated;
select as_user('e1000000-0000-0000-0000-00000000000a');
select habit_delete((select id from ids where k = 'aw1'));
reset role;
select t_ok(t_habit_rows((select id from ids where k = 'aw1')) = 'habits 0, revisions 0, entries 0, pauses 0, awards 0, dispatch 0, weekly goal 0'
  and (select goal_habit = (select id from ids where k = 'aw2') and earned from habit_xp_weeks where user_id = 'e1000000-0000-0000-0000-00000000000a' and week_start = habit_week_start(t_in('UTC'))),
  'delete the weekly XP goal: its bonus row (and paused week) go; the week re-picks the other weekly goal, which earns it');
set role authenticated;
select t_ok((habit_xp_state()->>'total')::int = t_ledger('e1000000-0000-0000-0000-00000000000a'), 'delete: habit_xp_state total equals the ledger');
reset role;
-- a habit with 400 days of check-ins deletes within 2 seconds
insert into habits (id, user_id, name, kind, cadence, start_date) values ('e1a00000-0000-0000-0000-000000000400', 'e1000000-0000-0000-0000-00000000000a', 'Long', 'binary', 'daily', t_in('UTC') - 399);
insert into habit_revisions values ('e1a00000-0000-0000-0000-000000000400', 'e1000000-0000-0000-0000-00000000000a', t_in('UTC') - 399, 1, 127);
insert into habit_entries (habit_id, user_id, local_date, value) select 'e1a00000-0000-0000-0000-000000000400', 'e1000000-0000-0000-0000-00000000000a', t_in('UTC') - d, 1 from generate_series(0, 399) d;
select t_ok((select count(*) from habit_entries where habit_id = 'e1a00000-0000-0000-0000-000000000400') = 400, 'delete fixture: a habit with 400 check-ins');
set role authenticated;
set statement_timeout = '2s';
select t_ok(habit_delete('e1a00000-0000-0000-0000-000000000400') ? 'deleted', 'delete: a habit with 400 check-ins is deleted under statement_timeout 2s');
reset statement_timeout;
reset role;
select t_ok(not exists (select 1 from habit_entries where habit_id = 'e1a00000-0000-0000-0000-000000000400'), 'delete: its 400 check-ins are gone');

-- ================= undo an archive, the same day (H1) =================
reset role;
update habits set reminder_enabled = true, reminder_time = '08:00' where id = (select id from ids where k = 'a2');
set role authenticated;
select as_user('e1000000-0000-0000-0000-00000000000a');
select habit_archive((select id from ids where k = 'a2'));
insert into t_v select 'v_before', to_jsonb((select version from habits where id = (select id from ids where k = 'a2')));
insert into t_v select 'unarch', habit_unarchive((select id from ids where k = 'a2'));
select t_ok((select archived_at is null and archived_on is null and not reminder_enabled and version = (select v from t_v where k = 'v_before')::int + 1
              from habits where id = (select id from ids where k = 'a2')),
  'unarchive the same day: active again, reminders stay off, version bumped once');
select t_ok((habit_set_done((select id from ids where k = 'a2'), t_in('UTC'), false)->>'value')::int = 0
  and (habit_set_done((select id from ids where k = 'a2'), t_in('UTC'), true)->>'value')::int = 1, 'after the undo: today can be logged');
select t_errcode(format('select habit_set_done(%L, %L, true)', (select id from ids where k = 'a2'), t_in('UTC') + 1), '22023', 'future', 'after the undo: tomorrow is still refused');
select t_ok((habit_unarchive((select id from ids where k = 'a2'))->>'archived_on') is null, 'unarchive again (a repeated Undo): nothing to undo, no error');
select habit_archive((select id from ids where k = 'a3'));
reset role;
update habits set archived_on = t_in('UTC') where id = (select id from ids where k = 'a3');       -- archived yesterday
set role authenticated;
select t_errcode(format('select habit_unarchive(%L)', (select id from ids where k = 'a3')), '22023', '^can only undo today$', 'unarchive an older archive: can only undo today');
select t_ok((select archived_on = t_in('UTC') from habits where id = (select id from ids where k = 'a3')), 'the older archive stays archived');
reset role; select as_user(null);   -- the administrator writes another account's rows: no JWT left over
-- 30 active habits: undoing an archive would make 31
insert into habits (id, user_id, name, kind, cadence, start_date)
  select ('e1b00000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'e1000000-0000-0000-0000-00000000000d', 'D' || n, 'binary', 'daily', t_in('UTC') from generate_series(1, 31) n;
insert into habit_revisions select id, user_id, start_date, 1, 127 from habits where user_id = 'e1000000-0000-0000-0000-00000000000d';
insert into habit_settings (user_id, time_zone) values ('e1000000-0000-0000-0000-00000000000d', 'UTC');
update habits set archived_at = now(), archived_on = t_in('UTC') + 1 where id = 'e1b00000-0000-0000-0000-000000000031';
set role authenticated;
select as_user('e1000000-0000-0000-0000-00000000000d');
select t_errcode($q$ select habit_unarchive('e1b00000-0000-0000-0000-000000000031') $q$, '54000', '^too many habits$', 'unarchive with 30 active habits: too many habits');
reset role; select as_user(null);   -- the administrator writes another account's rows: no JWT left over

-- ================= at most 100 habits per account, archived ones included (H1) =================
insert into habit_settings (user_id, time_zone) values ('e1000000-0000-0000-0000-00000000000c', 'UTC');
insert into habits (id, user_id, name, kind, cadence, start_date, archived_at, archived_on)
  select gen_random_uuid(), 'e1000000-0000-0000-0000-00000000000c', 'C' || n, 'binary', 'daily', t_in('UTC') - 30,
         case when n <= 70 then now() end, case when n <= 70 then t_in('UTC') - 1 end from generate_series(1, 99) n;
insert into habit_revisions select id, user_id, start_date, 1, 127 from habits where user_id = 'e1000000-0000-0000-0000-00000000000c';
select t_ok((select count(*) filter (where archived_at is not null) || ':' || count(*) filter (where archived_at is null) from habits where user_id = 'e1000000-0000-0000-0000-00000000000c') = '70:29',
  'cap fixture: 70 archived and 29 active habits');
set role authenticated;
select as_user('e1000000-0000-0000-0000-00000000000c');
insert into ids select 'c100', (habit_create('{"name":"Hundredth","kind":"binary","cadence":"daily"}')->>'id')::uuid;
select t_ok((select count(*) from habits) = 100, 'cap: the 100th habit (counting archived ones) is created');
select t_errcode($q$ select habit_create('{"name":"One more","kind":"binary","cadence":"daily"}') $q$, '54000', '^too many habits$', 'cap: with 30 active, the next create is refused by the active limit first');
select habit_archive((select id from ids where k = 'c100'));
select t_errcode($q$ select habit_create('{"name":"One more","kind":"binary","cadence":"daily"}') $q$, '54000', '^too many habits in total$', 'cap: with 29 active and 71 archived, the 101st habit is refused (too many habits in total)');
select t_ok((select count(*) from habits) = 100, 'cap: still 100 habits');
reset role; select as_user(null);   -- the administrator writes another account's rows: no JWT left over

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
reset role; select as_user(null);   -- the administrator writes another account's rows: no JWT left over
select t_ok((select prev_time_zone from habit_settings where user_id = 'e1000000-0000-0000-0000-000000000011') = 'Pacific/Kiritimati'
  and habit_log_max_for('e1000000-0000-0000-0000-000000000011') = least(t_in('Pacific/Kiritimati'), t_in('Pacific/Tongatapu')),
  'after the ceiling expired: a change caps at the zone being left (Kiritimati)');

-- ================= push switched off (habit_config.push_enabled false, as production starts) (H5 Track A) =================
select t_ok(not (select push_enabled from habit_config), 'push starts off on the production build');
insert into habit_settings (user_id, time_zone) values ('e1000000-0000-0000-0000-000000000012', 'UTC');
insert into habits (id, user_id, name, kind, cadence, start_date, reminder_enabled, reminder_time)
  values ('e1c00000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000012', 'Walk', 'binary', 'daily', t_in('UTC') - 1, true, '11:55');
insert into habit_revisions values ('e1c00000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000012', t_in('UTC') - 1, 1, 127);
insert into habit_devices (user_id, installation_id, endpoint, endpoint_hash, p256dh, auth_secret)
  values ('e1000000-0000-0000-0000-000000000012', 'e1e00000-0000-0000-0000-000000000001', 'https://push.example.test/rules-push', md5('rules-push'), 'p', 'a');
create table t_at as select (((now() at time zone 'UTC')::date + time '12:00') at time zone 'UTC') as at;
grant select on t_at to service_role;
set role service_role;
select t_errcode($q$ select habit_device_register('e1000000-0000-0000-0000-000000000012', gen_random_uuid(), 'https://push.example.test/new', 'p', 'a') $q$, '42501', '^push disabled$',
  'push off: habit_device_register raises push disabled');
select t_errcode($q$ select * from habit_test_claim('e1000000-0000-0000-0000-000000000012', 'e1e00000-0000-0000-0000-000000000001') $q$, '42501', '^push disabled$',
  'push off: habit_test_claim raises push disabled');
select t_ok((select count(*) from habit_dispatch_claim((select at from t_at))) = 0 and (select count(*) from habit_dispatch) = 0,
  'push off: habit_dispatch_claim returns no rows and queues nothing, even with an enabled device and a due reminder');
reset role;
update habit_config set push_enabled = true;
set role service_role;
select t_ok((select count(*) from habit_dispatch_claim((select at from t_at))) = 1, 'push on: the same due reminder is queued and claimed');
select t_ok(habit_device_register('e1000000-0000-0000-0000-000000000012', gen_random_uuid(), 'https://push.example.test/new', 'p', 'a') ? 'device_id', 'push on: a device can be registered');
reset role;
update habit_config set push_enabled = false;
select t_ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'habit\_%' and p.prosrc like '%Bodymath Test%'),
  'no Habits function names the test title (the notification title comes from habit_config.push_title)');

-- ================= lifetime stats: before a Monday (H3) =================
set role authenticated;
select as_user('e1000000-0000-0000-0000-00000000000a');
select t_errcode($q$ select habit_lifetime_stats(date '2026-12-15') $q$, '22023', 'Monday', 'lifetime stats: a p_before that is not a Monday raises 22023');
select t_errcode($q$ select habit_lifetime_stats(null) $q$, '22023', 'Monday', 'lifetime stats: a missing p_before raises 22023');
select t_ok((select array_agg(k order by k) from jsonb_object_keys(habit_lifetime_stats(date '2026-12-14')) k) = array['before', 'checks', 'perfect_days', 'rounded_week', 'week_met']
  and (habit_lifetime_stats(date '2026-12-14')->>'before')::date = date '2026-12-14',
  'lifetime stats: a Monday returns before, checks, perfect_days, week_met and rounded_week');
reset role;

select case when ok then 't' else 'f' end || '|' || msg from t_results order by n;

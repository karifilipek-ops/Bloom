-- XP rewards tests, part 2 (after xp2.pre.sql, then 20261220000800_habits_xp_rewards.sql twice). Each check records a row in t_results.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create table t_results (n serial, ok boolean, msg text);
grant all on t_results to authenticated, anon, service_role;
grant usage, select on sequence t_results_n_seq to authenticated, anon, service_role;
create function t_ok(c boolean, m text) returns void language sql as $$ insert into t_results (ok, msg) values (coalesce(c, false), m) $$;
create function t_err(q text, m text, pattern text default null) returns void language plpgsql as $$
begin
  execute q;
  perform t_ok(false, m || ' (no error)');
exception when others then
  perform t_ok(pattern is null or sqlerrm ~* pattern, m || ' [' || sqlerrm || ']');
end $$;
grant execute on function t_ok(boolean, text), t_err(text, text, text), t_today() to authenticated, anon, service_role;
create function as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false); end $$;
grant execute on function as_user(uuid) to authenticated, anon, service_role;
create function t_total(u uuid) returns int language sql as $$
  select (coalesce((select sum(xp) from habit_xp_awards where user_id = u), 0)
        + coalesce((select sum(bonus) from habit_xp_weeks where user_id = u and earned), 0)
        + coalesce((select sum(xp) from habit_xp_rewards where user_id = u), 0))::int $$;
create function t_kind(u uuid, k text) returns int language sql as $$ select coalesce(sum(xp), 0)::int from habit_xp_rewards where user_id = u and kind = k $$;
create function t_rows(u uuid, k text) returns int language sql as $$ select count(*)::int from habit_xp_rewards where user_id = u and kind = k $$;

-- ================= migration =================
select t_ok((select count(*) from habit_xp_policy where version = 2) = 1 and exists (select 1 from habit_xp_policy where version = 1), 'migration: policy 2 added once (file run twice), policy 1 kept');
select t_ok((select habit_xp = 35 and daily_rewards = 3 and weekly_xp = 45 and weight_xp = 10 and measure_xp = 20 and profile_xp = 20 and result_xp = 20 from habit_xp_policy where version = 2), 'migration: policy 2 is 35 / 3 / 45 and 10 / 20 / 20 / 20');
select t_ok(t_kind('aaaa0000-0000-0000-0000-000000000001', 'profile') = 20 and t_kind('aaaa0000-0000-0000-0000-000000000001', 'first_result') = 20, 'migration: existing profile and saved results earn their one-time rewards (20 + 20)');
select t_ok(t_rows('aaaa0000-0000-0000-0000-000000000001', 'first_result') = 1, 'migration: two saved results still earn the first-result reward once');
select t_ok(t_rows('aaaa0000-0000-0000-0000-000000000001', 'weight') = 0, 'migration: 31 days of weight history earn nothing');
select t_ok(t_total('aaaa0000-0000-0000-0000-000000000002') = 0, 'migration: an account with nothing gets nothing');

-- the existing account: editing an old weigh-in earns nothing, a save today does
set role authenticated;
select as_user('aaaa0000-0000-0000-0000-000000000001');
update weight_log set weight = 190 where logged_on = t_today() - 5;
select t_ok(t_rows('aaaa0000-0000-0000-0000-000000000001', 'weight') = 0, 'history: editing a weigh-in from before the update earns nothing');
update weight_log set weight = 189 where logged_on = t_today();
select t_ok(t_kind('aaaa0000-0000-0000-0000-000000000001', 'weight') = 10, 'weight: saving today''s weigh-in earns 10');
reset role;

-- ================= weight: once per date, whatever happens to the entry =================
insert into auth.users (id, email, email_confirmed_at) values ('aaaa0000-0000-0000-0000-000000000003', 'new@example.test', now());
select t_consent(id) from auth.users;  -- health-data consent for the test accounts (tests/lib/consent-helper.sql)
set role authenticated;
select as_user('aaaa0000-0000-0000-0000-000000000003');
insert into weight_log (logged_on, weight, unit) values (t_today(), 180, 'lb');
select t_ok(t_kind('aaaa0000-0000-0000-0000-000000000003', 'weight') = 10, 'weight: a new weigh-in today earns 10');
insert into weight_log (logged_on, weight, unit) values (t_today(), 181, 'lb') on conflict (user_id, logged_on) do update set weight = excluded.weight;
update weight_log set weight = 179.5 where logged_on = t_today();
select t_ok(t_kind('aaaa0000-0000-0000-0000-000000000003', 'weight') = 10, 'weight: saving again and editing the same day earns nothing more (up or down)');
delete from weight_log where logged_on = t_today();
insert into weight_log (logged_on, weight, unit) values (t_today(), 180, 'lb');
select t_ok(t_kind('aaaa0000-0000-0000-0000-000000000003', 'weight') = 10 and t_rows('aaaa0000-0000-0000-0000-000000000003', 'weight') = 1, 'weight: deleting and re-creating the entry earns nothing more');
insert into weight_log (logged_on, weight, unit) values (t_today() - 1, 181, 'lb'), (t_today() - 6, 182, 'lb');
select t_ok(t_kind('aaaa0000-0000-0000-0000-000000000003', 'weight') = 30, 'weight: yesterday and 6 days ago each earn 10 (a different date)');
insert into weight_log (logged_on, weight, unit) values (t_today() - 7, 183, 'lb'), (t_today() - 400, 190, 'lb');
select t_ok(t_kind('aaaa0000-0000-0000-0000-000000000003', 'weight') = 30, 'weight: entries from more than 6 days ago (an import) earn nothing');
insert into weight_log (logged_on, weight, unit) values (t_today() + 1, 180, 'lb');
select t_ok(t_kind('aaaa0000-0000-0000-0000-000000000003', 'weight') = 30, 'weight: a future date earns nothing');

-- ================= body measurements: once per calendar month, all types together =================
insert into body_measurements (kind, measured_on, value, unit) values ('waist', t_today(), 34, 'in');
select t_ok(t_kind('aaaa0000-0000-0000-0000-000000000003', 'measure') = 20, 'measurement: a new waist measurement earns 20');
insert into body_measurements (kind, measured_on, value, unit) values ('chest', t_today(), 42, 'in'), ('arm', t_today(), 15, 'in');
select t_ok(t_kind('aaaa0000-0000-0000-0000-000000000003', 'measure') = 20, 'measurement: chest and arm the same month earn nothing more');
delete from body_measurements where kind = 'waist';
insert into body_measurements (kind, measured_on, value, unit) values ('waist', t_today(), 33.5, 'in');
update body_measurements set value = 33 where kind = 'waist';
select t_ok(t_rows('aaaa0000-0000-0000-0000-000000000003', 'measure') = 1 and t_kind('aaaa0000-0000-0000-0000-000000000003', 'measure') = 20, 'measurement: editing, deleting and re-creating earn nothing more');
insert into body_measurements (kind, measured_on, value, unit) values ('hips', t_today() - 20, 40, 'in');
select t_ok(t_rows('aaaa0000-0000-0000-0000-000000000003', 'measure') = 1, 'measurement: one from 20 days ago earns nothing');
-- a measurement in the previous month (only possible in the first days of a month)
insert into body_measurements (kind, measured_on, value, unit) values ('neck', t_today() - 6, 15, 'in');
select t_ok(t_rows('aaaa0000-0000-0000-0000-000000000003', 'measure') = case when to_char(t_today() - 6, 'YYYY-MM') = to_char(t_today(), 'YYYY-MM') then 1 else 2 end,
  'measurement: the limit is per calendar month of the entry''s date');

-- ================= profile and first saved result: once per account =================
insert into profiles (display_name) values ('New');
select t_ok(t_kind('aaaa0000-0000-0000-0000-000000000003', 'profile') = 20, 'profile: creating a profile earns 20');
update profiles set display_name = 'Renamed';
insert into profiles (display_name) values ('Again') on conflict (user_id) do update set display_name = excluded.display_name;
delete from profiles;
insert into profiles (display_name) values ('Recreated');
select t_ok(t_kind('aaaa0000-0000-0000-0000-000000000003', 'profile') = 20 and t_rows('aaaa0000-0000-0000-0000-000000000003', 'profile') = 1, 'profile: editing or re-creating it earns nothing more');
insert into saved_results (calculator, client_id) values ('tdee', gen_random_uuid());
select t_ok(t_kind('aaaa0000-0000-0000-0000-000000000003', 'first_result') = 20, 'first result: the first saved calculator result earns 20');
insert into saved_results (calculator, client_id) values ('protein', gen_random_uuid()), ('tdee', gen_random_uuid());
delete from saved_results;
insert into saved_results (calculator, client_id) values ('bmr', gen_random_uuid());
select t_ok(t_kind('aaaa0000-0000-0000-0000-000000000003', 'first_result') = 20 and t_rows('aaaa0000-0000-0000-0000-000000000003', 'first_result') = 1, 'first result: other calculators, deleting and saving again earn nothing more');

-- ================= security =================
select t_err($q$ insert into habit_xp_rewards values ('aaaa0000-0000-0000-0000-000000000003', 'profile', 'x', null, 20, 20, null, 2) $q$, 'client: cannot write rewards', 'permission denied');
select t_err($q$ select habit_xp_grant('aaaa0000-0000-0000-0000-000000000003', 'weight', '2030-01-01', null, null) $q$, 'client: cannot grant itself a reward', 'permission denied');
select t_err($q$ update habit_xp_rewards set xp = 999 $q$, 'client: cannot change rewards', 'permission denied');
select t_ok((select count(distinct user_id) from habit_xp_rewards) = 1, 'client: sees only its own rewards');
select t_ok((select count(*) from body_measurements) > 0, 'client: reads its own measurements');
select as_user('aaaa0000-0000-0000-0000-000000000001');
select t_ok((select count(*) from body_measurements) = 0, 'client: can''t read another account''s measurements');
select t_err($q$ insert into body_measurements (user_id, kind, measured_on, value, unit) values ('aaaa0000-0000-0000-0000-000000000003', 'waist', t_today(), 30, 'in') $q$, 'client: can''t add a measurement for another account', 'row-level security');
reset role;
select as_user(null);   -- fixtures as the administrator: no signed-in account's JWT left over
select t_ok(t_total('aaaa0000-0000-0000-0000-000000000003') = 30 + 20 * (select count(*) from habit_xp_rewards where user_id = 'aaaa0000-0000-0000-0000-000000000003' and kind = 'measure') + 20 + 20,
  'total: the rewards add up (weight 30 + measurements + profile 20 + first result 20)');

-- ================= outside the daily habit cap; linked habits =================
-- three testers with habits (UTC): D has 3 daily habits + "Log my weight"; E has "Log my weight", "Take body measurements"
-- and one more habit; F has no linked habit yet
insert into auth.users (id, email, email_confirmed_at) values
  ('aaaa0000-0000-0000-0000-00000000000d', 'd@example.test', now()), ('aaaa0000-0000-0000-0000-00000000000e', 'e@example.test', now()),
  ('aaaa0000-0000-0000-0000-00000000000f', 'f@example.test', now());
select t_consent(id) from auth.users;  -- health-data consent for the test accounts (tests/lib/consent-helper.sql)
select habit_enroll_tester(e) from (values ('d@example.test'), ('e@example.test'), ('f@example.test')) v(e);
insert into habit_settings (user_id, time_zone) values ('aaaa0000-0000-0000-0000-00000000000d', 'UTC'), ('aaaa0000-0000-0000-0000-00000000000e', 'UTC'), ('aaaa0000-0000-0000-0000-00000000000f', 'UTC');
insert into habits (id, user_id, name, template, kind, cadence, start_date, reminder_days, sort_order) values
  ('dddd0000-0000-0000-0000-000000000001', 'aaaa0000-0000-0000-0000-00000000000d', 'D1', null, 'binary', 'daily', t_today() - 10, null, 1),
  ('dddd0000-0000-0000-0000-000000000002', 'aaaa0000-0000-0000-0000-00000000000d', 'D2', null, 'binary', 'daily', t_today() - 10, null, 2),
  ('dddd0000-0000-0000-0000-000000000003', 'aaaa0000-0000-0000-0000-00000000000d', 'D3', null, 'binary', 'daily', t_today() - 10, null, 3),
  ('dddd0000-0000-0000-0000-000000000004', 'aaaa0000-0000-0000-0000-00000000000d', 'Log my weight', 'weigh_in', 'binary', 'daily', t_today() - 10, null, 4),
  ('eeee0000-0000-0000-0000-000000000001', 'aaaa0000-0000-0000-0000-00000000000e', 'Log my weight', 'weigh_in', 'binary', 'daily', t_today() - 10, null, 1),
  ('eeee0000-0000-0000-0000-000000000002', 'aaaa0000-0000-0000-0000-00000000000e', 'Take body measurements', 'measure', 'binary', 'weekly', t_today() - 10, 64, 2),
  ('eeee0000-0000-0000-0000-000000000003', 'aaaa0000-0000-0000-0000-00000000000e', 'E3', null, 'binary', 'daily', t_today() - 10, null, 3);
insert into habit_revisions select id, user_id, start_date, 1, 127 from habits where user_id in ('aaaa0000-0000-0000-0000-00000000000d', 'aaaa0000-0000-0000-0000-00000000000e');
set role authenticated;
select as_user('aaaa0000-0000-0000-0000-00000000000d');
select habit_set_done(('dddd0000-0000-0000-0000-00000000000' || n)::uuid, t_today(), true) from generate_series(1, 3) n;
select t_ok(t_total('aaaa0000-0000-0000-0000-00000000000d') = 105, 'cap: 3 habits = 105');
insert into weight_log (logged_on, weight, unit) values (t_today(), 200, 'lb');
select t_ok(t_total('aaaa0000-0000-0000-0000-00000000000d') = 115, 'outside the cap: weight still earns 10 after the 3 habits (115)');
select t_ok((select value from habit_entries where habit_id = 'dddd0000-0000-0000-0000-000000000004' and local_date = t_today()) = 1
        and not exists (select 1 from habit_xp_awards where habit_id = 'dddd0000-0000-0000-0000-000000000004'), 'linked: "Log my weight" is checked off; it can''t earn past the cap, so the 10 stays');
select t_ok((habit_xp_state()->'rewards'->'weight'->>'earned')::boolean and (habit_xp_state()->>'total')::int = 115, 'state: shows today''s weight reward and the total');

select as_user('aaaa0000-0000-0000-0000-00000000000e');
insert into weight_log (logged_on, weight, unit) values (t_today(), 160, 'kg');
select t_ok(t_total('aaaa0000-0000-0000-0000-00000000000e') = 35 and t_kind('aaaa0000-0000-0000-0000-00000000000e', 'weight') = 0,
  'linked: logging weight checks off "Log my weight": 35, not 35 + 10');
select habit_set_done('eeee0000-0000-0000-0000-000000000001', t_today(), false);
select t_ok(t_total('aaaa0000-0000-0000-0000-00000000000e') = 10, 'linked: undoing the habit leaves the weight''s 10');
select habit_set_done('eeee0000-0000-0000-0000-000000000001', t_today(), true);
select t_ok(t_total('aaaa0000-0000-0000-0000-00000000000e') = 35, 'linked: checking it again: 35 again, never 45');
insert into body_measurements (kind, measured_on, value, unit) values ('waist', t_today(), 80, 'cm');
select t_ok(t_total('aaaa0000-0000-0000-0000-00000000000e') = 35 + 35 + 45 and t_kind('aaaa0000-0000-0000-0000-00000000000e', 'measure') = 0
        and (select value from habit_entries where habit_id = 'eeee0000-0000-0000-0000-000000000002' and local_date = t_today()) = 1,
  'linked: a measurement logs a "Take body measurements" session: 35 (not 35 + 20), plus 45 as it meets that weekly goal');

select as_user('aaaa0000-0000-0000-0000-00000000000f');
insert into weight_log (logged_on, weight, unit) values (t_today(), 150, 'lb');
select t_ok(t_total('aaaa0000-0000-0000-0000-00000000000f') = 10, 'smaller first: weight earns 10');
reset role;
select as_user(null);   -- fixtures as the administrator: no signed-in account's JWT left over
insert into habits (id, user_id, name, template, kind, cadence, start_date, sort_order) values
  ('ffff0000-0000-0000-0000-000000000001', 'aaaa0000-0000-0000-0000-00000000000f', 'Log my weight', 'weigh_in', 'binary', 'daily', t_today(), 1);
insert into habit_revisions values ('ffff0000-0000-0000-0000-000000000001', 'aaaa0000-0000-0000-0000-00000000000f', t_today(), 1, 127);
set role authenticated;
select as_user('aaaa0000-0000-0000-0000-00000000000f');
select habit_set_done('ffff0000-0000-0000-0000-000000000001', t_today(), true);
select t_ok(t_total('aaaa0000-0000-0000-0000-00000000000f') = 35, 'smaller first: the linked habit then adds only the difference (+25, total 35)');
reset role;

select (case when ok then 't' else 'f' end) || '|' || msg from t_results order by n;

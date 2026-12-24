-- XP tests, part 1: an account that already has history BEFORE the XP file (20261220000700_habits_xp.sql) is installed
-- (run after the files before it in the staging build).
-- After the migration it must not be paid for its history; today's completions are credited once, within the cap.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
-- Habits open to testers, as on the staging project (its overlay, which sets this, runs later in the build)
update habit_config set mode = 'testers';
insert into auth.users (id, email, email_confirmed_at) values
  ('11111111-1111-1111-1111-111111111111', 'legacy@example.test', now()),
  ('22222222-2222-2222-2222-222222222222', 'new@example.test', now()),
  ('33333333-3333-3333-3333-333333333333', 'east@example.test', now()),
  ('44444444-4444-4444-4444-444444444444', 'west@example.test', now()),
  ('55555555-5555-5555-5555-555555555555', 'other@example.test', now());
select t_consent(id) from auth.users;  -- health-data consent for the test accounts (tests/lib/consent-helper.sql)
select habit_enroll_tester(e) from (values ('legacy@example.test'), ('new@example.test'), ('east@example.test'), ('west@example.test'), ('other@example.test')) v(e);
insert into habit_settings (user_id, time_zone) values ('11111111-1111-1111-1111-111111111111', 'UTC');

-- legacy account: four daily check habits and a weekly goal (3×/week), started 60 days ago
create function t_today() returns date language sql stable as $$ select (now() at time zone 'UTC')::date $$;
insert into habits (id, user_id, name, kind, cadence, start_date, reminder_days, sort_order)
select ('a000000' || n || '-0000-0000-0000-000000000000')::uuid, '11111111-1111-1111-1111-111111111111', 'Legacy ' || n,
       'binary', case when n = 5 then 'weekly' else 'daily' end, t_today() - 60, case when n = 5 then 127 end, n
  from generate_series(1, 5) n;
insert into habit_revisions (habit_id, user_id, effective_from, target, days)
select id, user_id, start_date, case when cadence = 'weekly' then 3 else 1 end, 127 from habits;
-- 60 days of history: every habit done every day before today
insert into habit_entries (habit_id, user_id, local_date, value)
select h.id, h.user_id, d::date, 1 from habits h, generate_series(t_today() - 60, t_today() - 1, interval '1 day') d;
-- today: four daily habits already done (only three can earn)
insert into habit_entries (habit_id, user_id, local_date, value)
select id, user_id, t_today(), 1 from habits where cadence = 'daily';

-- XP rewards tests, part 1: accounts that exist BEFORE the XP rewards file (20261220000800_habits_xp_rewards.sql)
-- (run after the files before it in the staging build).
\set ON_ERROR_STOP 1
set client_min_messages = warning;
-- Habits open to everyone, so every account here may earn (mode 'off' and 'testers' are tested in tests/habits/access.test.sql)
update habit_config set mode = 'everyone';
create function t_today() returns date language sql stable as $$ select (now() at time zone 'UTC')::date $$;
insert into auth.users (id, email, email_confirmed_at) values
  ('aaaa0000-0000-0000-0000-000000000001', 'old@example.test', now()),      -- profile, 2 saved results, weight history
  ('aaaa0000-0000-0000-0000-000000000002', 'plain@example.test', now());    -- nothing yet
insert into profiles (user_id, display_name) values ('aaaa0000-0000-0000-0000-000000000001', 'Old');
select t_consent(id) from auth.users;  -- health-data consent for the test accounts (tests/lib/consent-helper.sql)
insert into saved_results (user_id, calculator, client_id) values
  ('aaaa0000-0000-0000-0000-000000000001', 'tdee', gen_random_uuid()), ('aaaa0000-0000-0000-0000-000000000001', 'protein', gen_random_uuid());
insert into weight_log (user_id, logged_on, weight, unit)
select 'aaaa0000-0000-0000-0000-000000000001', d::date, 200 - n * 0.1, 'lb'
  from generate_series(t_today() - 30, t_today(), interval '1 day') with ordinality g(d, n);

-- XP tests, part 2 (after xp.pre.sql, then 20261220000700_habits_xp.sql twice). Each check records a row in t_results.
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
-- totals straight from the ledger (as the administrator)
create function t_total(u uuid) returns int language sql as $$
  select (coalesce((select sum(xp) from habit_xp_awards where user_id = u), 0)
        + coalesce((select sum(bonus) from habit_xp_weeks where user_id = u and earned), 0))::int $$;
create function t_day(u uuid, d date) returns int language sql as $$
  select coalesce(sum(xp), 0)::int from habit_xp_awards where user_id = u and local_date = d $$;
-- A simulated clock for sections that need a whole past week to be loggable at once (check-ins only earn XP on their
-- date or up to 6 days later): t_clock(d) makes "today" d for every account (habit_today_for and habit_log_max_for, the
-- two functions every date rule reads), t_clock_reset() puts the real definitions back.
create table t_real_clock as select pg_get_functiondef(p.oid) as def from pg_proc p
  where p.oid in ('public.habit_today_for(uuid)'::regprocedure, 'public.habit_log_max_for(uuid)'::regprocedure);
create function t_clock(d date) returns void language plpgsql as $f$
begin
  execute format($q$create or replace function public.habit_today_for(p_user uuid) returns date language sql stable security definer set search_path = public as $b$ select %L::date $b$$q$, d);
  execute format($q$create or replace function public.habit_log_max_for(p_user uuid) returns date language sql stable security definer set search_path = public as $b$ select %L::date $b$$q$, d);
end $f$;
create function t_clock_reset() returns void language plpgsql as $f$
declare r record;
begin
  for r in select def from t_real_clock loop execute r.def; end loop;
end $f$;

-- ================= 9. migration: existing history isn't paid; today is credited once, within the cap =================
select t_ok((select count(*) from habit_xp_policy) = 1, 'migration: policy 1 installed once (file run twice)');
select t_ok((select habit_xp = 35 and daily_rewards = 3 and weekly_xp = 45 from habit_xp_policy where version = 1), 'migration: policy 1 is 35 / 3 a day / 45 a week');
select t_ok((select xp_from from habit_xp_accounts where user_id = '11111111-1111-1111-1111-111111111111') = t_today(), 'migration: existing account starts earning on its local today');
select t_ok((select count(*) from habit_xp_awards where user_id = '11111111-1111-1111-1111-111111111111' and local_date < t_today()) = 0, 'migration: 60 days of history earn nothing');
select t_ok(t_total('11111111-1111-1111-1111-111111111111') = 105, 'migration: four habits already done today credit 105, not 140');
select t_ok((select count(*) from habit_xp_weeks where user_id = '11111111-1111-1111-1111-111111111111' and earned) = 0, 'migration: this week''s earlier sessions don''t pay a bonus');
-- run the cutover again by hand: nothing changes
do $$ begin perform habit_xp_sync('11111111-1111-1111-1111-111111111111', t_today()); perform habit_xp_sync('11111111-1111-1111-1111-111111111111', t_today() - 3); end $$;
select t_ok(t_total('11111111-1111-1111-1111-111111111111') = 105, 'migration: recalculating today and a past day changes nothing (idempotent)');

-- ================= security =================
set role authenticated;
select as_user('11111111-1111-1111-1111-111111111111');
select t_err($q$ select habit_xp_sync('11111111-1111-1111-1111-111111111111', t_today()) $q$, 'client: cannot call the XP recalculation', 'permission denied');
select t_err($q$ select habit_xp_state_for('22222222-2222-2222-2222-222222222222') $q$, 'client: cannot read another account''s XP state', 'permission denied');
select t_err($q$ insert into habit_xp_awards values ('11111111-1111-1111-1111-111111111111', 'a0000001-0000-0000-0000-000000000000', t_today() - 1, 35, 1) $q$, 'client: cannot write XP awards', 'permission denied');
select t_err($q$ update habit_xp_weeks set earned = true $q$, 'client: cannot change weekly bonuses', 'permission denied');
select t_ok((select count(*) from habit_xp_awards) = 3, 'client: sees only its own awards');
select t_ok((habit_xp_state()->>'total')::int = 105, 'client: habit_xp_state total 105');
select t_ok((habit_xp_state()->'today'->>'max')::int = 105 and (habit_xp_state()->'today'->>'rewards')::int = 3, 'client: today shows 3 of 3 rewards, max 105');
reset role;
insert into auth.users (id, email, email_confirmed_at) values ('66666666-6666-6666-6666-666666666666', 'notester@example.test', now());
select t_consent(id) from auth.users;  -- health-data consent for the test accounts (tests/lib/consent-helper.sql)
set role authenticated;
select as_user('66666666-6666-6666-6666-666666666666');
select t_err($q$ select habit_xp_state() $q$, 'not on the allowlist: no XP state', 'habits unavailable');
reset role;

-- ================= 4. undo after the cap (legacy account, today) =================
set role authenticated;
select as_user('11111111-1111-1111-1111-111111111111');
-- weekly goal session today: a completion, but the cap is used up -> no XP
select t_ok((habit_set_done('a0000005-0000-0000-0000-000000000000', t_today(), true)->'xp'->>'total')::int = 105, 'cap: a fifth completion earns nothing (105)');
select t_ok((habit_set_done('a0000001-0000-0000-0000-000000000000', t_today(), false)->'xp'->>'total')::int = 105, 'undo: 5 done -> 4 done stays 105 (another habit fills the slot)');
select t_ok((habit_set_done('a0000002-0000-0000-0000-000000000000', t_today(), false)->'xp'->>'total')::int = 105, 'undo: 4 done -> 3 done stays 105');
select t_ok((habit_set_done('a0000003-0000-0000-0000-000000000000', t_today(), false)->'xp'->>'total')::int = 70, 'undo: 3 done -> 2 done is 70');
select t_ok((habit_set_done('a0000003-0000-0000-0000-000000000000', t_today(), true)->'xp'->>'total')::int = 105, 'recheck: back to 105');
select t_ok((habit_set_done('a0000003-0000-0000-0000-000000000000', t_today(), true)->'xp'->>'total')::int = 105, 'duplicate request: same answer, no extra XP');
-- backdating before the account's first XP date earns nothing
select habit_set_done('a0000001-0000-0000-0000-000000000000', t_today() - 2, false);
select t_ok((habit_set_done('a0000001-0000-0000-0000-000000000000', t_today() - 2, true)->'xp'->>'total')::int = 105, 'history: re-checking a day before XP started earns nothing');
select t_err($q$ select habit_set_done('a0000001-0000-0000-0000-000000000000', t_today() + 1, true) $q$, 'no future XP: tomorrow can''t be logged', 'future');
reset role;

-- ================= new account (created after XP went live): America/New_York =================
select as_user(null);   -- fixtures as the administrator: no signed-in account's JWT left over
insert into habit_settings (user_id, time_zone) values ('22222222-2222-2222-2222-222222222222', 'America/New_York');
create function t_ny() returns date language sql stable as $$ select (now() at time zone 'America/New_York')::date $$;
grant execute on function t_ny() to authenticated;
-- 5 daily check habits (b1..b5), a daily amount habit (b6: 8000 steps), two weekly goals (b7: 3×, b8: 2×), started 120 days ago
insert into habits (id, user_id, name, kind, unit, quick_add, cadence, start_date, reminder_days, sort_order)
select ('b000000' || n || '-0000-0000-0000-000000000000')::uuid, '22222222-2222-2222-2222-222222222222', 'New ' || n,
       case when n = 6 then 'amount' else 'binary' end, case when n = 6 then 'steps' end, case when n = 6 then 1000 end,
       case when n >= 7 then 'weekly' else 'daily' end, t_ny() - 120, case when n >= 7 then 127 end, n
  from generate_series(1, 8) n;
insert into habit_revisions (habit_id, user_id, effective_from, target, days)
select id, user_id, start_date, case id::text when 'b0000006-0000-0000-0000-000000000000' then 8000
  when 'b0000007-0000-0000-0000-000000000000' then 3 when 'b0000008-0000-0000-0000-000000000000' then 2 else 1 end, 127
  from habits where user_id = '22222222-2222-2222-2222-222222222222';
set role authenticated;
select as_user('22222222-2222-2222-2222-222222222222');

-- ================= 1. the daily cap =================
select habit_set_done('b0000001-0000-0000-0000-000000000000', t_ny(), true);
select t_ok((habit_xp_state()->>'total')::int = 35, 'cap: 1 habit = 35');
select habit_set_done('b0000002-0000-0000-0000-000000000000', t_ny(), true);
select t_ok((habit_xp_state()->>'total')::int = 70, 'cap: 2 habits = 70');
select habit_set_done('b0000003-0000-0000-0000-000000000000', t_ny(), true);
select habit_set_done('b0000004-0000-0000-0000-000000000000', t_ny(), true);
select habit_set_done('b0000005-0000-0000-0000-000000000000', t_ny(), true);
select t_ok((habit_xp_state()->>'total')::int = 105, 'cap: 5 habits in a day = 105');
select t_ok((habit_xp_state()->'today'->>'xp')::int = 105 and jsonb_array_length(habit_xp_state()->'today'->'credited') = 3, 'cap: today lists the 3 habits that earned');
select t_ok((habit_xp_state()->'today'->>'date')::date = t_ny(), 'today is the account''s local date');

-- ================= 2. repeats and partial progress (yesterday) =================
select habit_add_amount('b0000006-0000-0000-0000-000000000000', t_ny() - 1, 5000, gen_random_uuid());
select t_ok(t_day('22222222-2222-2222-2222-222222222222', t_ny() - 1) = 0, 'partial: 5,000 of 8,000 steps earns nothing');
select habit_add_amount('b0000006-0000-0000-0000-000000000000', t_ny() - 1, 3000, gen_random_uuid());
select t_ok(t_day('22222222-2222-2222-2222-222222222222', t_ny() - 1) = 35, 'numeric: reaching 8,000 earns 35');
select habit_add_amount('b0000006-0000-0000-0000-000000000000', t_ny() - 1, 4000, gen_random_uuid());
select t_ok(t_day('22222222-2222-2222-2222-222222222222', t_ny() - 1) = 35, 'numeric: going over the target earns nothing extra');
select habit_set_amount('b0000006-0000-0000-0000-000000000000', t_ny() - 1, 7000);
select t_ok(t_day('22222222-2222-2222-2222-222222222222', t_ny() - 1) = 0, 'numeric: editing below the target takes the 35 back');
select habit_set_amount('b0000006-0000-0000-0000-000000000000', t_ny() - 1, 9000);
select habit_set_done('b0000001-0000-0000-0000-000000000000', t_ny() - 1, true);
select habit_set_done('b0000001-0000-0000-0000-000000000000', t_ny() - 1, false);
select habit_set_done('b0000001-0000-0000-0000-000000000000', t_ny() - 1, true);
select t_ok(t_day('22222222-2222-2222-2222-222222222222', t_ny() - 1) = 70, 'repeat: done, undone, done again is still one reward (70 for 2 habits)');
select t_ok((select count(*) from habit_xp_awards where habit_id = 'b0000001-0000-0000-0000-000000000000' and local_date = t_ny() - 1) = 1, 'repeat: one reward row per habit per date');
-- a skip is not a completion
select habit_set_skip('b0000002-0000-0000-0000-000000000000', t_ny() - 1, true);
select t_ok(t_day('22222222-2222-2222-2222-222222222222', t_ny() - 1) = 70, 'skip: a skipped day earns nothing');
-- not scheduled that day: no reward
reset role;
update habit_revisions set days = 0 + 1 where habit_id = 'b0000003-0000-0000-0000-000000000000';  -- Mondays only
set role authenticated;
select as_user('22222222-2222-2222-2222-222222222222');
create temp table t_offday as select d::date d from generate_series(t_ny() - 6, t_ny() - 2, interval '1 day') d where extract(isodow from d) <> 1 and d::date <> t_ny() - 3 limit 1;
select habit_set_done('b0000003-0000-0000-0000-000000000000', (select d from t_offday), true);
select t_ok(t_day('22222222-2222-2222-2222-222222222222', (select d from t_offday)) = 0, 'schedule: a habit done on a day it isn''t scheduled earns nothing');
reset role;
update habit_revisions set days = 127 where habit_id = 'b0000003-0000-0000-0000-000000000000';
set role authenticated;
select as_user('22222222-2222-2222-2222-222222222222');

-- ================= 4. undo: 2 done -> 1 done (3 days ago) =================
select habit_set_done('b0000001-0000-0000-0000-000000000000', t_ny() - 3, true);
select habit_set_done('b0000002-0000-0000-0000-000000000000', t_ny() - 3, true);
select t_ok(t_day('22222222-2222-2222-2222-222222222222', t_ny() - 3) = 70, 'undo: 2 done = 70');
select habit_set_done('b0000002-0000-0000-0000-000000000000', t_ny() - 3, false);
select t_ok(t_day('22222222-2222-2222-2222-222222222222', t_ny() - 3) = 35, 'undo: 2 done -> 1 done = 35');

-- ================= 3. a full week, and the weekly bonus once (two weeks ago, Monday–Sunday) =================
-- logged as if it were that week's Sunday (the simulated clock), so every day of the week can still earn
reset role;
create temp table t_w as select habit_week_start(t_ny()) - 14 as ws;
grant select on t_w to authenticated;
select t_clock((select ws from t_w) + 6);
set role authenticated;
select as_user('22222222-2222-2222-2222-222222222222');
select habit_set_done(h, (select ws from t_w) + i, true)
  from unnest(array['b0000001-0000-0000-0000-000000000000', 'b0000002-0000-0000-0000-000000000000', 'b0000004-0000-0000-0000-000000000000']::uuid[]) h,
       generate_series(0, 6) i;
select t_ok((select sum(xp) from habit_xp_awards where user_id = '22222222-2222-2222-2222-222222222222' and local_date between (select ws from t_w) and (select ws from t_w) + 6) = 735, 'week: 3 habits × 7 days = 735');
select t_ok(not exists (select 1 from habit_xp_weeks where user_id = '22222222-2222-2222-2222-222222222222' and week_start = (select ws from t_w)), 'week: no bonus row before the goal''s first session');
select habit_set_done('b0000007-0000-0000-0000-000000000000', (select ws from t_w) + 0, true);
select t_ok((select goal_habit = 'b0000007-0000-0000-0000-000000000000' and target = 3 and not earned from habit_xp_weeks where user_id = '22222222-2222-2222-2222-222222222222' and week_start = (select ws from t_w)), 'week: first session snapshots the goal (3×) and its target');
select habit_set_done('b0000007-0000-0000-0000-000000000000', (select ws from t_w) + 2, true);
select habit_set_done('b0000007-0000-0000-0000-000000000000', (select ws from t_w) + 6, true);   -- Sunday counts for this week
create temp table t_wk as select (select sum(xp) from habit_xp_awards where user_id = '22222222-2222-2222-2222-222222222222' and local_date between (select ws from t_w) and (select ws from t_w) + 6)
  + coalesce((select bonus from habit_xp_weeks where user_id = '22222222-2222-2222-2222-222222222222' and week_start = (select ws from t_w) and earned), 0) as total;
select t_ok((select total from t_wk) = 780, 'week: a perfect week is exactly 780 (735 + 45)');
select habit_set_done('b0000007-0000-0000-0000-000000000000', (select ws from t_w) + 3, true);
select t_ok((select count(*) from habit_xp_weeks where user_id = '22222222-2222-2222-2222-222222222222' and week_start = (select ws from t_w)) = 1
        and (select sum(bonus) from habit_xp_weeks where user_id = '22222222-2222-2222-2222-222222222222' and week_start = (select ws from t_w) and earned) = 45, 'week: a 4th session doesn''t pay the bonus again');
-- switching or editing goals can't pay twice
select habit_set_xp_goal('b0000008-0000-0000-0000-000000000000');
select habit_set_done('b0000008-0000-0000-0000-000000000000', (select ws from t_w) + 4, true);
select habit_set_done('b0000008-0000-0000-0000-000000000000', (select ws from t_w) + 5, true);
select t_ok((select count(*) from habit_xp_weeks where user_id = '22222222-2222-2222-2222-222222222222' and week_start = (select ws from t_w) and earned) = 1
        and (select goal_habit from habit_xp_weeks where user_id = '22222222-2222-2222-2222-222222222222' and week_start = (select ws from t_w)) = 'b0000007-0000-0000-0000-000000000000', 'week: choosing another goal mid-week doesn''t pay a second bonus (snapshot kept)');
reset role;
update habit_revisions set target = 7 where habit_id = 'b0000007-0000-0000-0000-000000000000';
set role authenticated;
select as_user('22222222-2222-2222-2222-222222222222');
select habit_set_done('b0000007-0000-0000-0000-000000000000', (select ws from t_w) + 1, true);
select t_ok((select target = 3 and earned from habit_xp_weeks where user_id = '22222222-2222-2222-2222-222222222222' and week_start = (select ws from t_w)), 'week: raising the target later doesn''t change a snapshotted week');
reset role;
update habit_revisions set target = 3 where habit_id = 'b0000007-0000-0000-0000-000000000000';
set role authenticated;
select as_user('22222222-2222-2222-2222-222222222222');
-- weekly undo below the target reverses the 45; rechecking restores the same entitlement
select habit_set_done('b0000007-0000-0000-0000-000000000000', (select ws from t_w) + 1, false);
select habit_set_done('b0000007-0000-0000-0000-000000000000', (select ws from t_w) + 3, false);
create temp table t_first as select first_earned_at from habit_xp_weeks where user_id = '22222222-2222-2222-2222-222222222222' and week_start = (select ws from t_w);
select habit_set_done('b0000007-0000-0000-0000-000000000000', (select ws from t_w) + 6, false);
select t_ok((select not earned from habit_xp_weeks where user_id = '22222222-2222-2222-2222-222222222222' and week_start = (select ws from t_w)), 'week undo: 2 of 3 sessions -> bonus reversed');
select habit_set_done('b0000007-0000-0000-0000-000000000000', (select ws from t_w) + 6, true);
select t_ok((select earned and bonus = 45 from habit_xp_weeks where user_id = '22222222-2222-2222-2222-222222222222' and week_start = (select ws from t_w)), 'week recheck: the same 45 comes back');
select t_ok((select first_earned_at from habit_xp_weeks where user_id = '22222222-2222-2222-2222-222222222222' and week_start = (select ws from t_w)) = (select first_earned_at from t_first), 'week recheck: it''s the original entitlement (first earned time unchanged)');
select t_ok((select count(*) from habit_xp_weeks where user_id = '22222222-2222-2222-2222-222222222222' and week_start = (select ws from t_w)) = 1, 'week recheck: still one bonus row for the week');
-- pause the goal's week: no bonus; un-pause: back
select habit_set_week_pause('b0000007-0000-0000-0000-000000000000', (select ws from t_w), true);
select t_ok((select not earned from habit_xp_weeks where user_id = '22222222-2222-2222-2222-222222222222' and week_start = (select ws from t_w)), 'week pause: a paused week earns no bonus');
select habit_set_week_pause('b0000007-0000-0000-0000-000000000000', (select ws from t_w), false);
select t_ok((select earned from habit_xp_weeks where user_id = '22222222-2222-2222-2222-222222222222' and week_start = (select ws from t_w)), 'week un-pause: bonus back');
-- the next week (chosen goal b8 from now on): the snapshot follows the new choice (as if it were that week's Tuesday)
reset role;
select t_clock((select ws from t_w) + 8);
set role authenticated;
select as_user('22222222-2222-2222-2222-222222222222');
select habit_set_done('b0000008-0000-0000-0000-000000000000', (select ws from t_w) + 7, true);
select habit_set_done('b0000008-0000-0000-0000-000000000000', (select ws from t_w) + 8, true);
select t_ok((select goal_habit = 'b0000008-0000-0000-0000-000000000000' and target = 2 and earned from habit_xp_weeks where user_id = '22222222-2222-2222-2222-222222222222' and week_start = (select ws from t_w) + 7), 'week: a new choice applies from the following week');
-- maximum XP for any one week (the weeks above)
reset role;
select t_clock_reset();
select t_ok((select max(t) from (select habit_week_start(local_date) w, sum(xp) t from habit_xp_awards where user_id = '22222222-2222-2222-2222-222222222222' group by 1) a) <= 735, 'week: habit XP never exceeds 735 in a week');
select t_ok((select max(n) from (select local_date, count(*) n from habit_xp_awards group by user_id, local_date) a) <= 3, 'cap: no account has more than 3 rewards on any date');
set role authenticated;
select as_user('22222222-2222-2222-2222-222222222222');

-- ================= 6. periods: midnight on opposite sides of the date line, Monday boundary, DST =================
reset role;
select as_user(null);   -- fixtures as the administrator: no signed-in account's JWT left over
insert into habit_settings (user_id, time_zone) values ('33333333-3333-3333-3333-333333333333', 'Pacific/Kiritimati'), ('44444444-4444-4444-4444-444444444444', 'Pacific/Pago_Pago');
insert into habits (id, user_id, name, kind, cadence, start_date) values
  ('c0000001-0000-0000-0000-000000000000', '33333333-3333-3333-3333-333333333333', 'East', 'binary', 'daily', t_today() - 10),
  ('d0000001-0000-0000-0000-000000000000', '44444444-4444-4444-4444-444444444444', 'West', 'binary', 'daily', t_today() - 10);
insert into habit_revisions select id, user_id, start_date, 1, 127 from habits where id in ('c0000001-0000-0000-0000-000000000000', 'd0000001-0000-0000-0000-000000000000');
create temp table t_tz as select (now() at time zone 'Pacific/Kiritimati')::date east, (now() at time zone 'Pacific/Pago_Pago')::date west;
grant select on t_tz to authenticated;
set role authenticated;
select as_user('33333333-3333-3333-3333-333333333333');
select habit_set_done('c0000001-0000-0000-0000-000000000000', (select east from t_tz), true);
select t_ok((habit_xp_state()->'today'->>'date')::date = (select east from t_tz) and (habit_xp_state()->'today'->>'xp')::int = 35, 'midnight: UTC+14 account earns on its own local date');
select as_user('44444444-4444-4444-4444-444444444444');
select t_err($q$ select habit_set_done('d0000001-0000-0000-0000-000000000000', (select east from t_tz), true) $q$, 'midnight: UTC−11 account can''t log the UTC+14 date (future for it)', 'future');
select habit_set_done('d0000001-0000-0000-0000-000000000000', (select west from t_tz), true);
select t_ok((habit_xp_state()->'today'->>'date')::date = (select west from t_tz) and (habit_xp_state()->'today'->>'xp')::int = 35, 'midnight: UTC−11 account earns on its own (earlier) local date');
reset role;
select t_ok((select local_date from habit_xp_awards where user_id = '33333333-3333-3333-3333-333333333333') <> (select local_date from habit_xp_awards where user_id = '44444444-4444-4444-4444-444444444444'), 'midnight: the same instant is credited to each account''s own local date');
select t_ok(habit_week_start(date '2026-03-08') = date '2026-03-02' and habit_week_start(date '2026-03-09') = date '2026-03-09', 'Monday: Sunday belongs to the week before; Monday starts a new one (US DST start weekend)');
select t_ok(habit_week_start(date '2026-11-01') = date '2026-10-26' and habit_week_start(date '2026-11-02') = date '2026-11-02', 'DST: the fall-back Sunday stays in its week (weeks are local dates, not hours)');
-- changing time zone never moves or repeats a reward
create temp table t_before as select t_total('22222222-2222-2222-2222-222222222222') t, (select count(*) from habit_xp_awards where user_id = '22222222-2222-2222-2222-222222222222') n;
update habit_settings set time_zone = 'Asia/Tokyo' where user_id = '22222222-2222-2222-2222-222222222222';
set role authenticated;
select as_user('22222222-2222-2222-2222-222222222222');
select habit_set_done('b0000001-0000-0000-0000-000000000000', t_ny() - 3, false);  -- touch an old day after the move
select habit_set_done('b0000001-0000-0000-0000-000000000000', t_ny() - 3, true);
reset role;
select t_ok(t_total('22222222-2222-2222-2222-222222222222') = (select t from t_before) and (select count(*) from habit_xp_awards where user_id = '22222222-2222-2222-2222-222222222222') = (select n from t_before),
  'time zone change: existing rewards keep their dates; re-checking a day doesn''t pay again');
update habit_settings set time_zone = 'America/New_York' where user_id = '22222222-2222-2222-2222-222222222222';

-- ================= archiving keeps XP =================
create temp table t_arch as select t_total('22222222-2222-2222-2222-222222222222') t;
set role authenticated;
select as_user('22222222-2222-2222-2222-222222222222');
select habit_archive('b0000004-0000-0000-0000-000000000000');
reset role;
select t_ok(t_total('22222222-2222-2222-2222-222222222222') = (select t from t_arch), 'archive: archiving a habit keeps the XP it earned');

-- ================= state agrees with the ledger =================
set role authenticated;
select as_user('22222222-2222-2222-2222-222222222222');
create temp table t_state as select habit_xp_state() s;
reset role;
select t_ok(((select s from t_state)->>'total')::int = t_total('22222222-2222-2222-2222-222222222222'), 'state: total equals the ledger');
select t_ok(((select s from t_state)->'week'->>'goal')::uuid = 'b0000008-0000-0000-0000-000000000000', 'state: this week''s goal is the chosen one');
select t_ok((select bool_and(policy = 1) from habit_xp_awards) and (select bool_and(policy = 1 and bonus = 45) from habit_xp_weeks), 'grants record the policy and amount they were given with');

-- ================= 7. back-dating earns for 7 days (log_max - 6 to log_max); undoing always takes XP back =================
reset role;
select as_user(null);   -- fixtures as the administrator: no signed-in account's JWT left over
insert into auth.users (id, email, email_confirmed_at) values ('77777777-7777-7777-7777-777777777777', 'window@example.test', now());
select t_consent('77777777-7777-7777-7777-777777777777');  -- health-data consent (tests/lib/consent-helper.sql)
select habit_enroll_tester('window@example.test');
insert into habit_settings (user_id, time_zone) values ('77777777-7777-7777-7777-777777777777', 'UTC');
insert into habits (id, user_id, name, kind, cadence, start_date, reminder_days, sort_order) values
  ('f7000001-0000-0000-0000-000000000000', '77777777-7777-7777-7777-777777777777', 'W1', 'binary', 'daily', t_today() - 30, null, 1),
  ('f7000002-0000-0000-0000-000000000000', '77777777-7777-7777-7777-777777777777', 'W2', 'binary', 'daily', t_today() - 30, null, 2),
  ('f7000003-0000-0000-0000-000000000000', '77777777-7777-7777-7777-777777777777', 'W3', 'binary', 'weekly', t_today() - 30, 127, 3);
insert into habit_revisions select id, user_id, start_date, 1, 127 from habits where user_id = '77777777-7777-7777-7777-777777777777';
create temp table t_old as select habit_week_start(t_today() - 16) as ws;    -- a week that ended 10 or more days ago
grant select on t_old to authenticated;
set role authenticated;
select as_user('77777777-7777-7777-7777-777777777777');
select habit_set_done('f7000001-0000-0000-0000-000000000000', t_today() - 7, true);
select t_ok((select value from habit_entries where habit_id = 'f7000001-0000-0000-0000-000000000000' and local_date = t_today() - 7) = 1
  and t_day('77777777-7777-7777-7777-777777777777', t_today() - 7) = 0, 'window: a check-in dated log_max - 7 is saved but earns no XP');
select habit_set_done('f7000001-0000-0000-0000-000000000000', t_today() - 6, true);
select t_ok(t_day('77777777-7777-7777-7777-777777777777', t_today() - 6) = 35, 'window: a check-in dated log_max - 6 earns 35');
select habit_set_done('f7000002-0000-0000-0000-000000000000', t_today() - 2, true);
select t_ok(t_day('77777777-7777-7777-7777-777777777777', t_today() - 2) = 35, 'window: a check-in two days back earns 35');
-- 8 days pass (the habit's start, schedule, check-in and award move 8 days back): the award now sits 10 days back
reset role;
set session_replication_role = replica;
update habits set start_date = start_date - 8 where id = 'f7000002-0000-0000-0000-000000000000';
update habit_revisions set effective_from = effective_from - 8 where habit_id = 'f7000002-0000-0000-0000-000000000000';
update habit_entries set local_date = local_date - 8 where habit_id = 'f7000002-0000-0000-0000-000000000000';
update habit_xp_awards set local_date = local_date - 8 where habit_id = 'f7000002-0000-0000-0000-000000000000';
set session_replication_role = origin;
set role authenticated;
select as_user('77777777-7777-7777-7777-777777777777');
select habit_set_done('f7000002-0000-0000-0000-000000000000', t_today() - 10, false);
select t_ok(not exists (select 1 from habit_xp_awards where habit_id = 'f7000002-0000-0000-0000-000000000000'), 'window: unchecking a check-in whose XP was earned 10 days back still takes the XP back');
-- weekly bonus: a back-dated session in a week that ended 10+ days ago earns none; this week's does
select habit_set_done('f7000003-0000-0000-0000-000000000000', (select ws from t_old) + 2, true);
select t_ok((select value from habit_entries where habit_id = 'f7000003-0000-0000-0000-000000000000' and local_date = (select ws from t_old) + 2) = 1
  and not exists (select 1 from habit_xp_weeks where user_id = '77777777-7777-7777-7777-777777777777' and week_start = (select ws from t_old) and earned),
  'window: a back-dated session in a week that ended 10 or more days ago earns no weekly bonus');
select habit_set_done('f7000003-0000-0000-0000-000000000000', t_today(), true);
reset role;
select t_ok((select earned and bonus = 45 from habit_xp_weeks where user_id = '77777777-7777-7777-7777-777777777777' and week_start = habit_week_start(t_today())),
  'window: a session this week earns the weekly bonus (target 1)');

-- ================= 7b. a weekly bonus lost by an uncheck isn't earned again once its week is out of the window =================
-- (the bonus row exists with earned = false; re-checking the old session 10+ days later must not pay the 45 again)
reset role;
select as_user(null);   -- fixtures as the administrator: no signed-in account's JWT left over
insert into auth.users (id, email, email_confirmed_at) values ('88888888-8888-8888-8888-888888888888', 'relost@example.test', now());
select t_consent('88888888-8888-8888-8888-888888888888');  -- health-data consent (tests/lib/consent-helper.sql)
select habit_enroll_tester('relost@example.test');
insert into habit_settings (user_id, time_zone) values ('88888888-8888-8888-8888-888888888888', 'UTC');
insert into habits (id, user_id, name, kind, cadence, start_date, reminder_days, sort_order) values
  ('f8000001-0000-0000-0000-000000000000', '88888888-8888-8888-8888-888888888888', 'Gym', 'binary', 'weekly', t_today() - 60, 127, 1);
insert into habit_revisions select id, user_id, start_date, 1, 127 from habits where user_id = '88888888-8888-8888-8888-888888888888';
create temp table t_lost as select habit_week_start(t_today()) - 28 as ws;
grant select on t_lost to authenticated;
select t_clock((select ws from t_lost) + 6);                       -- that week's Sunday
set role authenticated;
select as_user('88888888-8888-8888-8888-888888888888');
select habit_set_done('f8000001-0000-0000-0000-000000000000', (select ws from t_lost) + 2, true);
reset role;
select t_ok((select earned and bonus = 45 from habit_xp_weeks where user_id = '88888888-8888-8888-8888-888888888888' and week_start = (select ws from t_lost))
  and t_total('88888888-8888-8888-8888-888888888888') = 80, 'lost bonus: a session in its own week earns 35 + the 45 bonus');
set role authenticated;
select as_user('88888888-8888-8888-8888-888888888888');
select habit_set_done('f8000001-0000-0000-0000-000000000000', (select ws from t_lost) + 2, false);
reset role;
select t_ok((select not earned from habit_xp_weeks where user_id = '88888888-8888-8888-8888-888888888888' and week_start = (select ws from t_lost))
  and t_total('88888888-8888-8888-8888-888888888888') = 0, 'lost bonus: unchecking the session loses the bonus and the 35 (row kept, earned false)');
create temp table t_lost_total as select t_total('88888888-8888-8888-8888-888888888888') t;
select t_clock((select ws from t_lost) + 6 + 10);                  -- 10 days after the week ended
set role authenticated;
select as_user('88888888-8888-8888-8888-888888888888');
select habit_set_done('f8000001-0000-0000-0000-000000000000', (select ws from t_lost) + 2, true);
reset role;
select t_ok((select value from habit_entries where habit_id = 'f8000001-0000-0000-0000-000000000000' and local_date = (select ws from t_lost) + 2) = 1
  and (select not earned from habit_xp_weeks where user_id = '88888888-8888-8888-8888-888888888888' and week_start = (select ws from t_lost)),
  'lost bonus: re-checking the session 10 days after its week ended saves it, but the bonus stays unearned');
select t_ok(t_total('88888888-8888-8888-8888-888888888888') = (select t from t_lost_total), 'lost bonus: the XP total is unchanged by the late re-check');
select t_clock_reset();

-- ================= 8. undo after a move west (Kiritimati -> Honolulu): lowering isn't held to the upper date bound =================
-- Kiritimati (UTC+14) is always one calendar day ahead of Honolulu (UTC-10). After the move, Kiritimati's today is
-- Honolulu's tomorrow: raising or creating an entry there is refused, but unchecking / lowering it works and takes
-- the XP back. The lower bounds still apply.
reset role;
select as_user(null);   -- fixtures as the administrator: no signed-in account's JWT left over
insert into auth.users (id, email, email_confirmed_at) values ('99999999-9999-9999-9999-999999999999', 'zone-west@example.test', now());
select t_consent('99999999-9999-9999-9999-999999999999');  -- health-data consent (tests/lib/consent-helper.sql)
select habit_enroll_tester('zone-west@example.test');
insert into habits (id, user_id, name, kind, unit, quick_add, cadence, start_date, sort_order) values
  ('f9000001-0000-0000-0000-000000000000', '99999999-9999-9999-9999-999999999999', 'E1', 'binary', null, null, 'daily', t_today() - 10, 1),
  ('f9000002-0000-0000-0000-000000000000', '99999999-9999-9999-9999-999999999999', 'E2', 'binary', null, null, 'daily', t_today() - 10, 2),
  ('f9000003-0000-0000-0000-000000000000', '99999999-9999-9999-9999-999999999999', 'A1', 'amount', 'glasses', 1, 'daily', t_today() - 10, 3),
  ('f9000004-0000-0000-0000-000000000000', '99999999-9999-9999-9999-999999999999', 'A2', 'amount', 'glasses', 1, 'daily', t_today() - 10, 4),
  ('f9000005-0000-0000-0000-000000000000', '99999999-9999-9999-9999-999999999999', 'S1', 'binary', null, null, 'daily', t_today() - 10, 5);
insert into habit_revisions select id, user_id, start_date, case when kind = 'amount' then 8 else 1 end, 127 from habits where user_id = '99999999-9999-9999-9999-999999999999';
create temp table t_west as select (now() at time zone 'Pacific/Kiritimati')::date k, (now() at time zone 'Pacific/Honolulu')::date h;
grant select on t_west to authenticated;
set role authenticated;
select as_user('99999999-9999-9999-9999-999999999999');
select habit_save_settings('Pacific/Kiritimati');                  -- the first save
select habit_set_done('f9000001-0000-0000-0000-000000000000', (select k from t_west), true);
select habit_set_amount('f9000003-0000-0000-0000-000000000000', (select k from t_west), 15);
select habit_set_skip('f9000005-0000-0000-0000-000000000000', (select k from t_west), true);
reset role;
select t_ok((select k from t_west) = (select h from t_west) + 1 and exists (select 1 from habit_xp_awards where habit_id = 'f9000001-0000-0000-0000-000000000000' and local_date = (select k from t_west))
  and exists (select 1 from habit_xp_awards where habit_id = 'f9000003-0000-0000-0000-000000000000' and local_date = (select k from t_west)),
  'west: on Kiritimati, checking off its today and reaching an amount target earn XP');
set role authenticated;
select as_user('99999999-9999-9999-9999-999999999999');
select habit_save_settings('Pacific/Honolulu');
select t_ok((habit_me()->>'log_max')::date = (select h from t_west), 'west: after the move, log_max is Honolulu''s today');
-- raising or creating on Kiritimati's today (now tomorrow) is still refused
select t_err(format('select habit_set_done(%L, %L, true)', 'f9000002-0000-0000-0000-000000000000', (select k from t_west)), 'west: checking off a new habit on the old today is refused', 'future|not open');
select t_err(format('select habit_set_done(%L, %L, true)', 'f9000001-0000-0000-0000-000000000000', (select k from t_west)), 'west: re-checking a done habit on the old today is refused too (checking off is never exempt)', 'future|not open');
select t_err(format('select habit_set_amount(%L, %L, 20)', 'f9000003-0000-0000-0000-000000000000', (select k from t_west)), 'west: raising an amount on the old today is refused', 'future|not open');
select t_err(format('select habit_add_amount(%L, %L, 1, %L)', 'f9000003-0000-0000-0000-000000000000', (select k from t_west), gen_random_uuid()), 'west: adding to an amount on the old today is refused', 'future|not open');
select t_err(format('select habit_set_amount(%L, %L, 3)', 'f9000004-0000-0000-0000-000000000000', (select k from t_west)), 'west: creating an amount entry on the old today is refused', 'future|not open');
select t_err(format('select habit_add_amount(%L, %L, -1, %L)', 'f9000004-0000-0000-0000-000000000000', (select k from t_west), gen_random_uuid()), 'west: a negative amount with no entry to lower is refused', 'future|not open');
select t_err(format('select habit_set_skip(%L, %L, true)', 'f9000002-0000-0000-0000-000000000000', (select k from t_west)), 'west: skipping on the old today is refused', 'future|not open');
select t_err(format('select habit_set_done(%L, %L, true)', 'f9000002-0000-0000-0000-000000000000', (select k from t_west) + 1), 'west: two days ahead is refused', 'future');
-- lowering is allowed, and the XP goes
select habit_set_done('f9000001-0000-0000-0000-000000000000', (select k from t_west), false);
reset role;
select t_ok((select value from habit_entries where habit_id = 'f9000001-0000-0000-0000-000000000000' and local_date = (select k from t_west)) = 0
  and not exists (select 1 from habit_xp_awards where habit_id = 'f9000001-0000-0000-0000-000000000000'), 'west: unchecking the old today''s check-in works and removes its XP');
set role authenticated;
select as_user('99999999-9999-9999-9999-999999999999');
select habit_set_amount('f9000003-0000-0000-0000-000000000000', (select k from t_west), 12);
select habit_add_amount('f9000003-0000-0000-0000-000000000000', (select k from t_west), -5, gen_random_uuid());
select habit_set_skip('f9000005-0000-0000-0000-000000000000', (select k from t_west), false);
reset role;
select t_ok((select value from habit_entries where habit_id = 'f9000003-0000-0000-0000-000000000000' and local_date = (select k from t_west)) = 7
  and not exists (select 1 from habit_xp_awards where habit_id = 'f9000003-0000-0000-0000-000000000000'), 'west: a smaller amount and a negative add lower the old today''s entry (15 -> 12 -> 7, below the target: its XP goes)');
select t_ok((select not skipped from habit_entries where habit_id = 'f9000005-0000-0000-0000-000000000000' and local_date = (select k from t_west)), 'west: un-skipping the old today works');
select t_ok(not exists (select 1 from habit_entries where habit_id in ('f9000002-0000-0000-0000-000000000000', 'f9000004-0000-0000-0000-000000000000') and local_date >= (select k from t_west)),
  'west: nothing was created on the old today');
-- the lower bounds still apply to lowering
set role authenticated;
select as_user('99999999-9999-9999-9999-999999999999');
select t_err(format('select habit_set_done(%L, %L, false)', 'f9000001-0000-0000-0000-000000000000', t_today() - 11), 'west: unchecking before the habit started is still refused', 'before this habit started');
select t_err(format('select habit_set_amount(%L, %L, 0)', 'f9000003-0000-0000-0000-000000000000', t_today() - 11), 'west: lowering before the habit started is still refused', 'before this habit started');
reset role;

select (case when ok then 't' else 'f' end) || '|' || msg from t_results order by n;

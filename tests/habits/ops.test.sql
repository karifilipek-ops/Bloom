-- Habits ops tests: habit_ops_status() (what /api/health reports about Habits), habit_cleanup() and the per-account limits. Run by
-- tests/habits/db.test.js on its own throwaway database: the production build (stub + supabase/migrations), marked
-- 'production'. The runner replaces the line "-- @cron-stub" with tests/lib/cron-stub.sql, so the checks above that
-- line run with no cron schema at all. Each check records a row in t_results; the runner prints them.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create table t_results (n serial, ok boolean, msg text);
grant all on t_results to authenticated, anon, service_role;
grant usage, select on sequence t_results_n_seq to authenticated, anon, service_role;
create function t_ok(c boolean, m text) returns void language sql as $$ insert into t_results (ok, msg) values (coalesce(c, false), '[ops] ' || m) $$;
create function t_err(q text, m text, pattern text default null) returns void language plpgsql as $$
begin
  execute q;
  perform t_ok(false, m || ' (no error)');
exception when others then
  perform t_ok(pattern is null or sqlerrm ~* pattern, m || ' [' || sqlerrm || ']');
end $$;
-- the error code too: t_errcode(query, sqlstate, message pattern, label)
create function t_errcode(q text, code text, pattern text, m text) returns void language plpgsql as $$
begin
  execute q;
  perform t_ok(false, m || ' (no error)');
exception when others then
  perform t_ok(sqlstate = code and sqlerrm ~* pattern, m || ' [' || sqlstate || ' ' || sqlerrm || ']');
end $$;
create function as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false); end $$;
-- habit_ops_status() as the caller, or {"error": ...} when it raises (so one broken call fails its checks, not the run)
create function t_status() returns jsonb language plpgsql as $$
begin return public.habit_ops_status(); exception when others then return jsonb_build_object('error', sqlerrm); end $$;
create function t_reasons(s jsonb) returns text[] language sql as $$
  select coalesce(array(select jsonb_array_elements_text(s->'reasons')), '{}') $$;
create function t_show(s jsonb) returns text language sql as $$ select ' (' || coalesce(s::text, 'null') || ')' $$;
grant execute on function t_ok(boolean, text), t_err(text, text, text), t_errcode(text, text, text, text), as_user(uuid),
  t_status(), t_reasons(jsonb), t_show(jsonb) to authenticated, anon, service_role;
create table t_s (s jsonb);
grant all on t_s to authenticated, anon, service_role;

-- ================= habit_ops_status: no cron schema at all =================
set role service_role;
insert into t_s select t_status();
select t_ok((select array_agg(k order by k) from jsonb_object_keys((select s from t_s)) k) =
  array['accounts_with_habits', 'check_ins_24h', 'cleanup', 'environment', 'mode', 'ok', 'push', 'push_enabled', 'reasons', 'table_rows'],
  'habit_ops_status returns the documented keys' || t_show((select s from t_s)));
select t_ok((select s->>'environment' from t_s) = 'production' and not ('environment_unmarked' = any (t_reasons((select s from t_s)))),
  'marked production: environment ''production'', no environment_unmarked' || t_show((select s from t_s)));
select t_ok('cleanup_not_scheduled' = any (t_reasons((select s from t_s))) and (select (s->>'ok')::boolean = false from t_s),
  'no cron schema: reasons has cleanup_not_scheduled, ok false' || t_show((select s from t_s)));
select t_ok((select (s->'table_rows') ?& array['habit_entries', 'habit_dispatch', 'habit_receipts', 'habit_rate_hits']
  and (s->'cleanup') ?& array['scheduled', 'last_run', 'last_success'] and s->'push' = 'null'::jsonb from t_s),
  'table_rows and cleanup carry their documented keys; push is null while reminders are off' || t_show((select s from t_s)));
reset role;
truncate t_s;

-- ================= only the service role may ask =================
set role authenticated;
select as_user('e1111111-1111-1111-1111-111111111111');
select t_err($q$ select habit_ops_status() $q$, 'authenticated: habit_ops_status is permission denied', 'permission denied');
reset role;
set role anon;
select as_user(null);
select t_err($q$ select habit_ops_status() $q$, 'anon: habit_ops_status is permission denied', 'permission denied');
reset role;

-- @cron-stub

-- ================= with pg_cron (the stand-in) =================
set role service_role;
insert into t_s select t_status();
select t_ok('cleanup_not_scheduled' = any (t_reasons((select s from t_s))) and (select (s->'cleanup'->>'scheduled')::boolean = false from t_s),
  'pg_cron with no habits-cleanup job: cleanup_not_scheduled' || t_show((select s from t_s)));
reset role;
truncate t_s;
insert into cron.job (jobname, schedule, command) values ('habits-cleanup', '17 4 * * *', 'select public.habit_cleanup()');
insert into cron.job_run_details (jobid, status, start_time, end_time)
  select jobid, 'succeeded', now() - interval '30 hours', now() - interval '30 hours' from cron.job where jobname = 'habits-cleanup';
set role service_role;
insert into t_s select t_status();
select t_ok(not ('cleanup_not_scheduled' = any (t_reasons((select s from t_s)))) and 'cleanup' = any (t_reasons((select s from t_s))),
  'habits-cleanup scheduled but last succeeded 30 hours ago: reason cleanup, not cleanup_not_scheduled' || t_show((select s from t_s)));
reset role;
truncate t_s;
insert into cron.job_run_details (jobid, status, start_time, end_time)
  select jobid, 'succeeded', now() - interval '1 hour', now() - interval '1 hour' from cron.job where jobname = 'habits-cleanup';
set role service_role;
insert into t_s select t_status();
select t_ok(t_reasons((select s from t_s)) = '{}' and (select (s->>'ok')::boolean and (s->'cleanup'->>'scheduled')::boolean from t_s),
  'habits-cleanup scheduled and ran an hour ago, marked production, reminders off: no reasons, ok' || t_show((select s from t_s)));
reset role;
truncate t_s;
-- reminders on, but no habits-dispatch run, a backlog and failures: those reasons, and the push block
update habit_config set push_enabled = true;
insert into auth.users (id, email, email_confirmed_at) values ('e4444444-4444-4444-4444-444444444444', 'push@ops.test', now());
insert into habit_dispatch (kind, user_id, due_at, expires_at, status)
  select 'test', 'e4444444-4444-4444-4444-444444444444', now() - interval '5 minutes', now() + interval '1 hour', 'pending' from generate_series(1, 201);
insert into habit_dispatch (kind, user_id, due_at, expires_at, status)
  select 'test', 'e4444444-4444-4444-4444-444444444444', now() - interval '1 hour', now() - interval '30 minutes', 'failed' from generate_series(1, 20);
set role service_role;
insert into t_s select t_status();
select t_ok(t_reasons((select s from t_s)) @> array['dispatch', 'backlog', 'failures']
  and (select (s->'push') ?& array['backlog', 'failed_24h', 'expired_24h', 'last_sent', 'dispatch_scheduled', 'last_dispatch_run', 'net_errors_1h'] from t_s),
  'reminders on with no dispatch run, a backlog of 201 and 20 failures: reasons dispatch, backlog, failures; push block filled' || t_show((select s from t_s)));
reset role;
truncate t_s;
delete from habit_dispatch where user_id = 'e4444444-4444-4444-4444-444444444444';
update habit_config set push_enabled = false;

-- ================= habit_cleanup: what it prunes and what it keeps =================
insert into auth.users (id, email, email_confirmed_at) values ('e2222222-2222-2222-2222-222222222222', 'clean@ops.test', now());
insert into habit_settings (user_id, time_zone) values ('e2222222-2222-2222-2222-222222222222', 'UTC');
insert into habit_receipts (request_id, user_id, result, created_at) values
  ('e3000000-0000-0000-0000-000000000001', 'e2222222-2222-2222-2222-222222222222', '{}', now() - interval '3 days 1 hour'),
  ('e3000000-0000-0000-0000-000000000002', 'e2222222-2222-2222-2222-222222222222', '{}', now() - interval '2 days 23 hours');
insert into habit_dispatch (kind, user_id, due_at, expires_at, status, created_at) values
  ('test', 'e2222222-2222-2222-2222-222222222222', now() - interval '31 days', now() - interval '31 days', 'sent', now() - interval '30 days 1 hour'),
  ('test', 'e2222222-2222-2222-2222-222222222222', now() - interval '29 days', now() - interval '29 days', 'sent', now() - interval '29 days 23 hours');
insert into habit_rate_hits (user_id, bucket, at) values
  ('e2222222-2222-2222-2222-222222222222', 'create', now() - interval '2 days 1 hour'),
  ('e2222222-2222-2222-2222-222222222222', 'create', now() - interval '1 day 23 hours');
set role service_role;
select habit_cleanup();
reset role;
select t_ok((select count(*) from habit_receipts where user_id = 'e2222222-2222-2222-2222-222222222222') = 1
  and exists (select 1 from habit_receipts where request_id = 'e3000000-0000-0000-0000-000000000002'),
  'habit_cleanup deletes receipts older than 3 days and keeps newer ones');
select t_ok((select count(*) from habit_dispatch where user_id = 'e2222222-2222-2222-2222-222222222222') = 1
  and (select min(created_at) from habit_dispatch where user_id = 'e2222222-2222-2222-2222-222222222222') > now() - interval '30 days',
  'habit_cleanup deletes dispatch rows older than 30 days and keeps newer ones');
select t_ok((select count(*) from habit_rate_hits where user_id = 'e2222222-2222-2222-2222-222222222222') = 1
  and (select min(at) from habit_rate_hits where user_id = 'e2222222-2222-2222-2222-222222222222') > now() - interval '2 days',
  'habit_cleanup deletes rate hits older than 2 days and keeps newer ones');

-- ================= per-account limits (habit_rate), called by the Habits functions =================
-- 50 new habits a day, 200 check-in writes a minute (set_done, add_amount, set_amount and set_skip share one bucket),
-- 10 device registrations an hour. Over the limit: 'too many requests', errcode 54000. The loops run as the database
-- owner with the account's id set, so they can archive between creates (30 active habits is a separate limit).
update habit_config set mode = 'everyone';
insert into auth.users (id, email, email_confirmed_at) values ('e5555555-5555-5555-5555-555555555555', 'rate@ops.test', now());
select t_consent('e5555555-5555-5555-5555-555555555555');  -- health-data consent (tests/lib/consent-helper.sql)
insert into habit_settings (user_id, time_zone) values ('e5555555-5555-5555-5555-555555555555', 'UTC');
select as_user('e5555555-5555-5555-5555-555555555555');
do $$ begin
  for i in 1..50 loop
    perform habit_create('{"name":"R","kind":"binary","cadence":"daily"}');
    update habits set archived_at = now() where user_id = 'e5555555-5555-5555-5555-555555555555' and archived_at is null;
  end loop;
end $$;
select t_ok((select count(*) from habits where user_id = 'e5555555-5555-5555-5555-555555555555') = 50, 'limits: 50 habit_create calls in a day all work');
set role authenticated;
select t_errcode($q$ select habit_create('{"name":"R","kind":"binary","cadence":"daily"}') $q$, '54000', '^too many requests$',
  'limits: the 51st habit_create in a day raises too many requests (54000)');
reset role;
update habit_rate_hits set at = at - interval '1 day 1 minute' where user_id = 'e5555555-5555-5555-5555-555555555555' and bucket = 'create';
set role authenticated;
select t_ok(habit_create('{"name":"R","kind":"binary","cadence":"daily"}') ? 'id', 'limits: once the day has passed, habit_create works again');
reset role;
-- check-ins: a binary habit (done), another binary habit (skip) and an amount habit
insert into habits (id, user_id, name, kind, unit, quick_add, cadence, start_date) values
  ('e6000000-0000-0000-0000-000000000001', 'e5555555-5555-5555-5555-555555555555', 'Done', 'binary', null, null, 'daily', (now() at time zone 'UTC')::date - 3),
  ('e6000000-0000-0000-0000-000000000002', 'e5555555-5555-5555-5555-555555555555', 'Skip', 'binary', null, null, 'daily', (now() at time zone 'UTC')::date - 3),
  ('e6000000-0000-0000-0000-000000000003', 'e5555555-5555-5555-5555-555555555555', 'Water', 'amount', 'cups', 1, 'daily', (now() at time zone 'UTC')::date - 3);
insert into habit_revisions select id, user_id, start_date, case when kind = 'amount' then 8 else 1 end, 127 from habits where id::text like 'e6000000-%';
do $$
declare d date := (now() at time zone 'UTC')::date;
begin
  for i in 1..50 loop
    perform habit_set_done('e6000000-0000-0000-0000-000000000001', d, i % 2 = 1);
    perform habit_add_amount('e6000000-0000-0000-0000-000000000003', d, 1, gen_random_uuid());
    perform habit_set_amount('e6000000-0000-0000-0000-000000000003', d, i);
    perform habit_set_skip('e6000000-0000-0000-0000-000000000002', d, i % 2 = 1);
  end loop;
end $$;
select t_ok((select count(*) from habit_rate_hits where user_id = 'e5555555-5555-5555-5555-555555555555' and bucket = 'writes') = 200,
  'limits: 200 check-in writes in a minute all work, 50 each of set_done, add_amount, set_amount and set_skip');
set role authenticated;
select t_errcode($q$ select habit_set_done('e6000000-0000-0000-0000-000000000001', (now() at time zone 'UTC')::date, true) $q$, '54000', '^too many requests$',
  'limits: the 201st check-in write in a minute (habit_set_done) raises too many requests (54000)');
select t_errcode($q$ select habit_add_amount('e6000000-0000-0000-0000-000000000003', (now() at time zone 'UTC')::date, 1, gen_random_uuid()) $q$, '54000', '^too many requests$',
  'limits: habit_add_amount over the write limit raises too many requests');
select t_errcode($q$ select habit_set_amount('e6000000-0000-0000-0000-000000000003', (now() at time zone 'UTC')::date, 3) $q$, '54000', '^too many requests$',
  'limits: habit_set_amount over the write limit raises too many requests');
select t_errcode($q$ select habit_set_skip('e6000000-0000-0000-0000-000000000002', (now() at time zone 'UTC')::date, false) $q$, '54000', '^too many requests$',
  'limits: habit_set_skip over the write limit raises too many requests');
reset role;
update habit_rate_hits set at = at - interval '61 seconds' where user_id = 'e5555555-5555-5555-5555-555555555555' and bucket = 'writes';
set role authenticated;
select t_ok(habit_set_done('e6000000-0000-0000-0000-000000000001', (now() at time zone 'UTC')::date, true) ? 'value', 'limits: a minute later, check-in writes work again');
reset role;
-- devices (the service registers them for the account, while push is on: production starts with it off)
update habit_config set push_enabled = true;
set role service_role;
select habit_device_register('e5555555-5555-5555-5555-555555555555', gen_random_uuid(), 'https://web.push.apple.com/rate-' || g, 'p', 'a') from generate_series(1, 10) g;
select t_errcode($q$ select habit_device_register('e5555555-5555-5555-5555-555555555555', gen_random_uuid(), 'https://web.push.apple.com/rate-11', 'p', 'a') $q$, '54000', '^too many requests$',
  'limits: the 11th habit_device_register in an hour raises too many requests (54000)');
reset role;
update habit_rate_hits set at = at - interval '61 minutes' where user_id = 'e5555555-5555-5555-5555-555555555555' and bucket = 'device';
set role service_role;
select t_ok(habit_device_register('e5555555-5555-5555-5555-555555555555', gen_random_uuid(), 'https://web.push.apple.com/rate-12', 'p', 'a') ? 'device_id',
  'limits: an hour later, device registration works again');
reset role;
update habit_config set push_enabled = false;
-- no client can fill a bucket (its own or anyone else's)
set role authenticated;
select as_user('e5555555-5555-5555-5555-555555555555');
select t_err($q$ select habit_rate('e5555555-5555-5555-5555-555555555555', 'create', 1, interval '1 day') $q$, 'limits: authenticated calling habit_rate directly is permission denied', 'permission denied');
reset role;
set role anon;
select as_user(null);
select t_err($q$ select habit_rate('e5555555-5555-5555-5555-555555555555', 'create', 1, interval '1 day') $q$, 'limits: anon calling habit_rate directly is permission denied', 'permission denied');
reset role;
update habit_config set mode = 'off';

-- ================= the marker: empty, then gone =================
delete from bm_private.environment;
set role service_role;
insert into t_s select t_status();
select t_ok((select s ? 'environment' and s->'environment' = 'null'::jsonb from t_s) and 'environment_unmarked' = any (t_reasons((select s from t_s))),
  'empty marker table: environment null and reason environment_unmarked' || t_show((select s from t_s)));
reset role;
truncate t_s;
drop table bm_private.environment;
set role service_role;
insert into t_s select t_status();
select t_ok((select s ? 'environment' and s->'environment' = 'null'::jsonb from t_s) and 'environment_unmarked' = any (t_reasons((select s from t_s))),
  'bm_private.environment dropped: still runs, environment null and reason environment_unmarked' || t_show((select s from t_s)));
reset role;
truncate t_s;
drop schema bm_private cascade;
set role service_role;
insert into t_s select t_status();
select t_ok((select s ? 'environment' and s->'environment' = 'null'::jsonb from t_s) and 'environment_unmarked' = any (t_reasons((select s from t_s))),
  'bm_private schema dropped: still runs, environment null and reason environment_unmarked' || t_show((select s from t_s)));
reset role;

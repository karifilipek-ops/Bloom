-- The ops schema in the database (supabase/migrations/20261220000100_ops.sql): who can reach it (b), the hourly cap
-- of ops_report (c), ops.ops_check() opening and closing alerts (d) and ops.ops_retention() (e). Run by
-- tests/ops/db.test.js on a throwaway LOCAL Postgres database built as the production-only shape (no cron, no net,
-- no Habits tables) and marked 'staging'. The cron.job, net._http_response and habit_dispatch stand-ins below are
-- created only after the "absent sources" checks and only with the columns ops reads.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create table t_results (n serial, ok boolean, msg text);
grant all on t_results to authenticated, anon, service_role;
grant usage, select on sequence t_results_n_seq to authenticated, anon, service_role;
create function t_ok(c boolean, m text) returns void language sql as $$ insert into t_results (ok, msg) values (coalesce(c, false), m) $$;
create function t_err(q text, m text, code text) returns void language plpgsql as $$
declare st text; msg text;
begin
  execute q;
  perform t_ok(false, m || ' (no error)');
exception when others then
  get stacked diagnostics st = returned_sqlstate, msg = message_text;
  perform t_ok(st = code, m || ' [' || st || ': ' || msg || ']');
end $$;
grant execute on function t_ok(boolean, text), t_err(text, text, text) to authenticated, anon, service_role;
create function t_alerts() returns text language sql as $$ select coalesce(string_agg(key, ',' order by key collate "C"), '') from ops.alerts where closed_at is null $$;

-- ---------------------------------------------------------------------------------------------------------------
-- (b) anon and authenticated reach nothing in ops; the four public entry points are service_role only
-- ---------------------------------------------------------------------------------------------------------------
select t_ok(not has_schema_privilege('anon', 'ops', 'USAGE') and not has_schema_privilege('authenticated', 'ops', 'USAGE'), '(b) anon and authenticated have no USAGE on schema ops');
select t_ok(not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace, unnest(array['anon', 'authenticated']) r, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p
  where n.nspname = 'ops' and c.relkind in ('r', 'p', 'v', 'S') and c.relkind <> 'S' and has_table_privilege(r, c.oid, p)),
  '(b) anon and authenticated hold no SELECT, INSERT, UPDATE or DELETE on any ops table');
select t_ok((select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'ops' and c.relkind = 'r') = 5
  and (select bool_and(c.relrowsecurity) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'ops' and c.relkind = 'r'),
  '(b) the five ops tables exist with row level security on');
select t_ok(not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace, unnest(array['anon', 'authenticated']) r
  where n.nspname = 'ops' and has_function_privilege(r, p.oid, 'EXECUTE')), '(b) anon and authenticated cannot execute any ops function');
set role anon;
select t_err('select count(*) from ops.client_errors', '(b) anon: select from ops.client_errors refused', '42501');
select t_err($q$insert into ops.alerts (key) values ('x')$q$, '(b) anon: insert into ops.alerts refused', '42501');
select t_err('select ops.ops_check()', '(b) anon: ops.ops_check() refused', '42501');
select t_err($q$select public.ops_report('error', 'x')$q$, '(b) anon: public.ops_report refused', '42501');
select t_err('select public.ops_health()', '(b) anon: public.ops_health refused', '42501');
reset role;
set role authenticated;
select t_err('select count(*) from ops.heartbeats', '(b) authenticated: select from ops.heartbeats refused', '42501');
select t_err($q$select public.ops_heartbeat('dispatch', true, null)$q$, '(b) authenticated: public.ops_heartbeat refused', '42501');
select t_err('select public.ops_unauth_hit()', '(b) authenticated: public.ops_unauth_hit refused', '42501');
select t_err('select ops.ops_retention()', '(b) authenticated: ops.ops_retention() refused', '42501');
reset role;
select t_ok(bool_and(not has_function_privilege('anon', f, 'EXECUTE') and not has_function_privilege('authenticated', f, 'EXECUTE') and has_function_privilege('service_role', f, 'EXECUTE')
  and not exists (select 1 from aclexplode((select proacl from pg_proc where oid = f)) a where a.grantee = 0)),
  '(b) ops_report, ops_heartbeat, ops_unauth_hit and ops_health: EXECUTE for service_role only (not PUBLIC, anon or authenticated)')
from unnest(array['public.ops_report(text, text, text, integer, text, text, text, text, text, jsonb)'::regprocedure, 'public.ops_heartbeat(text, boolean, jsonb)'::regprocedure,
  'public.ops_unauth_hit()'::regprocedure, 'public.ops_health()'::regprocedure]) f;
select t_ok(count(*) = 4 and bool_and(p.prosecdef and p.proconfig = array['search_path=""']), '(b) each of the four is security definer with search_path '''' (' || count(*) || ')')
from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('ops_report', 'ops_heartbeat', 'ops_unauth_hit', 'ops_health');
select t_ok(count(*) = 0, '(b) no other public function starts with ops_ (' || count(*) || ')')
from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'ops\_%' and p.proname not in ('ops_report', 'ops_heartbeat', 'ops_unauth_hit', 'ops_health');
set role service_role;
select t_ok(public.ops_report('error', 'service role works', null, null, '/x/') = 'new' and public.ops_heartbeat('svc', true, null) and public.ops_unauth_hit()
  and public.ops_health() ? 'reasons', '(b) service_role can call all four');
reset role;
delete from ops.client_errors; delete from ops.error_counts; delete from ops.heartbeats; delete from ops.unauth_hits;

-- ---------------------------------------------------------------------------------------------------------------
-- (c) ops_report: upsert, scrub limits, the 500-new-fingerprints-per-hour cap
-- ---------------------------------------------------------------------------------------------------------------
create temp table t_r (k text, v text);
insert into t_r values ('first', public.ops_report('error', 'a', '/a.js', 1, '/p/'));
insert into t_r values ('second', public.ops_report('error', 'a', '/a.js', 1, '/p/'));
select t_ok((select string_agg(v, ',' order by k collate "C") from t_r) = 'new,counted' and (select count from ops.client_errors) = 2, '(c) a repeat increments count on the same fingerprint (new, then counted)');
select t_ok(public.ops_report('nonsense', 'a') = 'invalid' and (select count(*) from ops.client_errors) = 1, '(c) an unknown kind is refused');
insert into t_r values ('long', public.ops_report('report', repeat('m', 500)));
select t_ok((select v from t_r where k = 'long') = 'new' and (select max(length(message)) from ops.client_errors) = 200, '(c) messages are cut to 200 characters');
insert into ops.client_errors (fingerprint, kind, message, first_seen) select 'fill' || g, 'error', 'fill', now() - interval '10 minutes' from generate_series(1, 498) g;
select t_ok((select count(*) from ops.client_errors where first_seen > now() - interval '1 hour') = 500, '(c) 500 new fingerprints in the last hour');
insert into t_r values ('over', public.ops_report('error', 'one too many'));
select t_ok((select v from t_r where k = 'over') = 'capped' and not exists (select 1 from ops.client_errors where message = 'one too many'), '(c) the 501st new fingerprint in an hour is refused (capped)');
insert into t_r values ('capped-known', public.ops_report('error', 'a', '/a.js', 1, '/p/'));
select t_ok((select v from t_r where k = 'capped-known') = 'counted' and (select count from ops.client_errors where message = 'a') = 3, '(c) known fingerprints are still counted while capped');
select t_ok((select sum(errors) from ops.error_counts) = 5, '(c) capped and repeated reports still count towards the spike signal (' || (select sum(errors) from ops.error_counts) || ')');
update ops.client_errors set first_seen = now() - interval '2 hours' where fingerprint like 'fill%';
select t_ok(public.ops_report('error', 'after the hour') = 'new', '(c) fingerprints first seen over an hour ago no longer count towards the cap');
delete from ops.client_errors; delete from ops.error_counts;

-- ---------------------------------------------------------------------------------------------------------------
-- (d) ops.ops_check(): runs with no optional sources, then opens and closes alerts
-- ---------------------------------------------------------------------------------------------------------------
select t_ok(to_regclass('cron.job') is null and to_regclass('net._http_response') is null and to_regclass('public.habit_dispatch') is null,
  '(d) this build has no cron.job, net._http_response or habit_dispatch');
select t_ok(ops.ops_check() = '{"closed": [], "firing": [], "opened": []}'::jsonb and t_alerts() = '', '(d) ops_check runs without error when they are absent, and opens nothing');
select t_ok((public.ops_health()->>'dispatch_backlog') is null and (public.ops_health()->>'net_http_errors_1h') is null and (public.ops_health()->>'ops_check_job') is null,
  '(d) ops_health reports null for the missing sources');
insert into ops.error_counts (bucket, errors) values (date_trunc('minute', now()), 11);
select t_ok(ops.ops_check()->'opened' = '[]' and t_alerts() = '', '(d) 11 errors in an hour with a quiet week: below the floor (c_spike_floor = 20), no error_spike');
update ops.error_counts set errors = 19 where bucket = date_trunc('minute', now());
select t_ok(ops.ops_check()->'opened' = '[]' and t_alerts() = '', '(d) 19 errors in an hour with a quiet week: one under the floor, no error_spike');
update ops.error_counts set errors = 20 where bucket = date_trunc('minute', now());
select t_ok(ops.ops_check()->'opened' = '["error_spike"]' and t_alerts() = 'error_spike', '(d) 20 errors in an hour with a quiet week: at the floor, error_spike opens');
select t_ok(ops.ops_check()->'opened' = '[]' and (select count(*) from ops.alerts) = 1, '(d) a second check does not open a duplicate');
insert into ops.error_counts (bucket, errors) select date_trunc('hour', now()) - g * interval '1 hour', 20 from generate_series(1, 168) g;
update ops.error_counts set errors = 50 where bucket = date_trunc('minute', now());
select t_ok(ops.ops_check()->'closed' = '["error_spike"]' and t_alerts() = '', '(d) with a 7-day hourly median of 20, 50 errors (over the floor) is no spike (not over 10x): the alert closes');
update ops.error_counts set errors = 200 where bucket = date_trunc('minute', now());
select t_ok(ops.ops_check()->'opened' = '[]' and t_alerts() = '', '(d) 200 errors against a median of 20 (exactly 10x, not over): still no error_spike');
update ops.error_counts set errors = 201 where bucket = date_trunc('minute', now());
select t_ok(ops.ops_check()->'opened' = '["error_spike"]', '(d) 201 errors against a median of 20 (over 10x): error_spike opens again');
delete from ops.error_counts; select ops.ops_check();
create table public.habit_dispatch (id bigint generated always as identity primary key, status text, due_at timestamptz, updated_at timestamptz default now());
insert into public.habit_dispatch (status, due_at) select 'pending', now() - interval '11 minutes' from generate_series(1, 51);
insert into public.habit_dispatch (status, due_at) select 'pending', now() - interval '5 minutes' from generate_series(1, 100);
select t_ok(ops.ops_check()->'opened' = '["backlog"]', '(d) 51 reminders pending for over 10 minutes: backlog opens (recent ones do not count)');
update public.habit_dispatch set status = 'sent' where due_at < now() - interval '10 minutes';
insert into public.habit_dispatch (status, due_at, updated_at) select 'failed', now(), now() - interval '30 minutes' from generate_series(1, 21);
insert into public.habit_dispatch (status, due_at, updated_at) select 'failed', now(), now() - interval '2 hours' from generate_series(1, 50);
select t_ok((ops.ops_check() - 'firing') = '{"closed": ["backlog"], "opened": ["failed_sends"]}'::jsonb, '(d) backlog cleared closes; 21 failed sends in the last hour opens failed_sends (older failures do not count)');
drop table public.habit_dispatch; select ops.ops_check();
create schema cron; create table cron.job (jobid bigserial primary key, jobname text, active boolean default true);
create schema net; create table net._http_response (id bigserial, status_code integer, created timestamptz default now());
insert into net._http_response (status_code) values (200), (401), (502), (null);
select t_ok((public.ops_health()->>'net_http_errors_1h')::int = 3, '(d) net._http_response, when present: non-200 responses in the last hour counted (3)');
select t_ok(ops.ops_check()->'opened' = '[]', '(d) cron.job present without a habits-dispatch job (push Track A): dispatch staleness is skipped');
insert into cron.job (jobname, active) values ('habits-dispatch', true);
select t_ok(ops.ops_check()->'opened' = '["dispatch_stale"]', '(d) active habits-dispatch job and no heartbeat: dispatch_stale opens');
select public.ops_heartbeat('dispatch', true, '{"sent": 1}');
select t_ok(ops.ops_check()->'closed' = '["dispatch_stale"]', '(d) a fresh heartbeat closes dispatch_stale');
update ops.heartbeats set last_ok_at = now() - interval '6 minutes';
select public.ops_heartbeat('dispatch', false, '{"reason": "claim failed"}');
select t_ok(ops.ops_check()->'opened' = '["dispatch_stale"]', '(d) last good run 6 minutes ago (a failed run does not count): dispatch_stale opens');
update cron.job set active = false;
select t_ok(ops.ops_check()->'closed' = '["dispatch_stale"]' and t_alerts() = '', '(d) the dispatch job switched off: the alert closes');
select t_ok((select count(*) from ops.alerts where closed_at is not null) >= 5 and (select count(*) from ops.alerts where closed_at is null) = 0, '(d) closed alerts are kept (history), none left open');
drop schema cron cascade; drop schema net cascade;
select t_ok(ops.ops_check() is not null, '(d) and runs again once the sources are gone');

-- ---------------------------------------------------------------------------------------------------------------
-- (e) ops.ops_retention()
-- ---------------------------------------------------------------------------------------------------------------
delete from ops.alerts; delete from ops.client_errors; delete from ops.unauth_hits; delete from ops.error_counts;
insert into ops.client_errors (fingerprint, kind, first_seen, last_seen) values ('old', 'error', now() - interval '40 days', now() - interval '31 days'), ('new', 'error', now() - interval '40 days', now() - interval '29 days');
insert into ops.unauth_hits (bucket, count) values (now() - interval '8 days', 1), (now() - interval '6 days', 1);
insert into ops.error_counts (bucket, errors) values (now() - interval '31 days', 1), (now() - interval '29 days', 1);
insert into ops.alerts (key, opened_at, closed_at) values ('old_closed', now() - interval '100 days', now() - interval '91 days'), ('recent_closed', now() - interval '100 days', now() - interval '89 days'),
  ('old_open', now() - interval '200 days', null);
select t_ok(ops.ops_retention() = '{"alerts": 1, "unauth_hits": 1, "error_counts": 1, "client_errors": 1}'::jsonb, '(e) one row of each class deleted');
select t_ok((select string_agg(fingerprint, ',') from ops.client_errors) = 'new', '(e) client errors last seen within 30 days are kept, older deleted');
select t_ok((select count(*) from ops.unauth_hits) = 1 and (select min(bucket) from ops.unauth_hits) > now() - interval '7 days', '(e) refused-call buckets older than 7 days deleted');
select t_ok((select count(*) from ops.error_counts) = 1 and (select min(bucket) from ops.error_counts) > now() - interval '30 days', '(e) error count buckets older than 30 days deleted');
select t_ok((select string_agg(key, ',' order by key collate "C") from ops.alerts) = 'old_open,recent_closed', '(e) alerts closed over 90 days ago deleted; recent closed and open alerts kept');
select t_ok(ops.ops_retention() = '{"alerts": 0, "unauth_hits": 0, "error_counts": 0, "client_errors": 0}'::jsonb, '(e) a second run deletes nothing');

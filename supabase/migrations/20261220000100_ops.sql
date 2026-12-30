-- bodymath.io: error monitoring and health (the ops schema). Applies to production and to staging.
--
-- What it stores (schema ops, never exposed to the Data API and never granted to anon or authenticated):
--   ops.client_errors  one row per distinct browser error or CSP report (fingerprint), with a running count.
--                      Scrubbed before it gets here: no account id, nothing anyone typed.
--   ops.error_counts   5-minute buckets of how many reports arrived (the error-spike signal).
--   ops.heartbeats     the last good and last failed run of a scheduled job ('dispatch').
--   ops.unauth_hits    5-minute buckets of refused (wrong secret) calls to the scheduled sender.
--   ops.alerts         alerts opened and closed by ops.ops_check().
--
-- Who calls what:
--   pg_cron only (kept in ops):  ops.ops_check() every 5 minutes, ops.ops_retention() daily. They are scheduled by
--                                supabase/ops/ops_cron_enable.sql, never by a migration.
--   Vercel functions (in public, because only public is exposed and the server sends no Content-Profile):
--     public.ops_report(...)      /api/monitor/report and /api/monitor/csp store a report
--     public.ops_heartbeat(...)   /api/habits/dispatch records a run
--     public.ops_unauth_hit()     /api/habits/dispatch counts a refused call
--     public.ops_health()         /api/health reads the current state
--   Each of the four is security definer with an empty search_path and executable by service_role only.
--
-- Optional sources (the Habits outbox public.habit_dispatch, pg_net's net._http_response, pg_cron's cron.job,
-- storage.objects sizes, auth.users sign-up times) are read only when they exist, through EXECUTE in plpgsql, so this
-- file applies on a database without pg_cron, pg_net or the Habits tables, and reports null for what is missing.
-- Schedules nothing (jobs are added only by supabase/ops/ops_cron_enable.sql). Safe to run more than once; one transaction (the Supabase CLI wraps each file in one).

create schema if not exists ops;
revoke all on schema ops from public, anon, authenticated;

create table if not exists ops.client_errors (
  fingerprint text primary key,
  first_seen  timestamptz not null default now(),
  last_seen   timestamptz not null default now(),
  count       integer not null default 1,
  kind        text not null,
  message     text not null default '',
  source      text,
  line        integer,
  path        text,
  area        text,
  release     text,
  env         text,
  ua_family   text,
  detail      jsonb
);
create index if not exists client_errors_last_seen_idx on ops.client_errors (last_seen);
create index if not exists client_errors_first_seen_idx on ops.client_errors (first_seen);

create table if not exists ops.error_counts (
  bucket timestamptz primary key,
  errors integer not null default 0,
  csp    integer not null default 0
);

create table if not exists ops.heartbeats (
  name         text primary key,
  last_ok_at   timestamptz,
  last_fail_at timestamptz,
  detail       jsonb
);

create table if not exists ops.unauth_hits (
  bucket timestamptz primary key,
  count  integer not null default 0
);

create table if not exists ops.alerts (
  id        bigint generated always as identity primary key,
  opened_at timestamptz not null default now(),
  key       text not null,
  detail    jsonb,
  closed_at timestamptz
);
create unique index if not exists alerts_one_open_per_key on ops.alerts (key) where closed_at is null;

alter table ops.client_errors enable row level security;
alter table ops.error_counts enable row level security;
alter table ops.heartbeats enable row level security;
alter table ops.unauth_hits enable row level security;
alter table ops.alerts enable row level security;
revoke all on all tables in schema ops from public, anon, authenticated;
revoke all on all sequences in schema ops from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- Internal helpers (ops schema, not callable over REST)
-- ---------------------------------------------------------------------------------------------------------------

-- Runs a query that returns one number; null when its source is missing or the query fails.
create or replace function ops.try_number(p_sql text)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare v numeric;
begin
  execute p_sql into v;
  return v;
exception when others then
  return null;
end $$;

-- The current signals, shared by ops.ops_check() (which opens and closes alerts) and public.ops_health().
-- 'firing' lists the alert keys whose condition holds right now:
--   dispatch_stale  the 'habits-dispatch' cron job is active and the dispatch heartbeat is older than 5 minutes
--                   (skipped where cron.job or that job does not exist: push Track A has no dispatch job)
--   backlog         more than 50 reminders pending for over 10 minutes
--   failed_sends    more than 20 failed sends in the last hour
--   error_spike     at least c_spike_floor (20) browser errors in the last hour AND more than 10x the 7-day hourly
--                   median. The floor is noise control for when the median is 0: monitor.js sends at most 5 reports per
--                   page load, so 20 means at least four separate broken page loads in an hour. It is not a security
--                   control (forged reports can pass any floor). To change it: edit c_spike_floor below before
--                   launch; after launch, a follow-up migration with `create or replace function ops.ops_signals()`
--                   (docs/ops.md section 4).
create or replace function ops.ops_signals()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c_spike_floor constant integer := 20;   -- error_spike's minimum hourly count (see above and docs/ops.md section 4)
  v_has_cron boolean := to_regclass('cron.job') is not null;
  v_has_dispatch boolean := to_regclass('public.habit_dispatch') is not null;
  v_has_net boolean := to_regclass('net._http_response') is not null;
  v_dispatch_job boolean;
  v_ops_check_job boolean;
  v_cleanup_job boolean;
  v_last_ok timestamptz;
  v_age numeric;
  v_backlog numeric;
  v_failed numeric;
  v_net numeric;
  v_err_1h numeric;
  v_median numeric;
  v_csp numeric;
  v_storage numeric;
  v_firing text[] := '{}';
begin
  if v_has_cron then
    v_dispatch_job := coalesce(ops.try_number($q$select count(*) from cron.job where jobname = 'habits-dispatch' and active$q$), 0) > 0;
    v_ops_check_job := coalesce(ops.try_number($q$select count(*) from cron.job where jobname = 'ops-check'$q$), 0) > 0;
    v_cleanup_job := coalesce(ops.try_number($q$select count(*) from cron.job where jobname = 'habits-cleanup'$q$), 0) > 0;
  end if;

  select h.last_ok_at into v_last_ok from ops.heartbeats h where h.name = 'dispatch';
  v_age := case when v_last_ok is null then null else floor(extract(epoch from now() - v_last_ok)) end;

  if v_has_dispatch then
    v_backlog := ops.try_number($q$select count(*) from public.habit_dispatch where status = 'pending' and due_at < now() - interval '10 minutes'$q$);
    v_failed := ops.try_number($q$select count(*) from public.habit_dispatch where status = 'failed' and updated_at > now() - interval '1 hour'$q$);
  end if;
  if v_has_net then
    v_net := ops.try_number($q$select count(*) from net._http_response where status_code is distinct from 200 and created > now() - interval '1 hour'$q$);
  end if;
  if to_regclass('storage.objects') is not null then
    v_storage := ops.try_number($q$select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects$q$);
  end if;

  select coalesce(sum(c.errors), 0) into v_err_1h from ops.error_counts c where c.bucket > now() - interval '1 hour';
  select coalesce(sum(c.csp), 0) into v_csp from ops.error_counts c where c.bucket > now() - interval '24 hours';
  select coalesce(percentile_cont(0.5) within group (order by x.n), 0) into v_median
  from (
    select coalesce(sum(c.errors), 0) as n
    from generate_series(date_trunc('hour', now()) - interval '168 hours', date_trunc('hour', now()) - interval '1 hour', interval '1 hour') g(h)
    left join ops.error_counts c on c.bucket >= g.h and c.bucket < g.h + interval '1 hour'
    group by g.h
  ) x;

  if coalesce(v_dispatch_job, false) and (v_last_ok is null or v_last_ok < now() - interval '5 minutes') then
    v_firing := v_firing || 'dispatch_stale'::text;
  end if;
  if coalesce(v_backlog, 0) > 50 then v_firing := v_firing || 'backlog'::text; end if;
  if coalesce(v_failed, 0) > 20 then v_firing := v_firing || 'failed_sends'::text; end if;
  if v_err_1h >= c_spike_floor and v_err_1h > 10 * greatest(v_median, 1) then v_firing := v_firing || 'error_spike'::text; end if;

  return jsonb_build_object(
    'scheduler_age_s', v_age,
    'dispatch_job_active', v_dispatch_job,
    'ops_check_job', v_ops_check_job,
    'habits_cleanup_job', v_cleanup_job,
    'dispatch_backlog', v_backlog,
    'failed_sends_1h', v_failed,
    'net_http_errors_1h', v_net,
    'client_errors_1h', v_err_1h,
    'client_errors_hourly_median_7d', v_median,
    'csp_reports_24h', v_csp,
    'storage_bytes', v_storage,
    'firing', to_jsonb(v_firing)
  );
end $$;

-- Every 5 minutes (pg_cron): opens an alert for each firing signal that has no open alert, and closes open alerts
-- whose signal has cleared. Returns what it did.
create or replace function ops.ops_check()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_s jsonb := ops.ops_signals();
  v_firing text[] := array(select jsonb_array_elements_text(v_s->'firing'));
  v_opened text[];
  v_closed text[];
begin
  with ins as (
    insert into ops.alerts (key, detail)
    select k, v_s - 'firing' from unnest(v_firing) k
    on conflict (key) where closed_at is null do nothing
    returning key
  ) select coalesce(array_agg(key order by key), '{}') into v_opened from ins;
  with upd as (
    update ops.alerts a set closed_at = now()
    where a.closed_at is null and not (a.key = any (v_firing))
    returning a.key
  ) select coalesce(array_agg(key order by key), '{}') into v_closed from upd;
  return jsonb_build_object('firing', to_jsonb(v_firing), 'opened', to_jsonb(v_opened), 'closed', to_jsonb(v_closed));
end $$;

-- Daily (pg_cron): browser errors not seen for 30 days, counters older than 30 days (refused calls: 7 days),
-- and alerts closed more than 90 days ago.
create or replace function ops.ops_retention()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare e bigint; c bigint; u bigint; a bigint;
begin
  delete from ops.client_errors where last_seen < now() - interval '30 days'; get diagnostics e = row_count;
  delete from ops.error_counts where bucket < now() - interval '30 days'; get diagnostics c = row_count;
  delete from ops.unauth_hits where bucket < now() - interval '7 days'; get diagnostics u = row_count;
  delete from ops.alerts where closed_at is not null and closed_at < now() - interval '90 days'; get diagnostics a = row_count;
  return jsonb_build_object('client_errors', e, 'error_counts', c, 'unauth_hits', u, 'alerts', a);
end $$;

revoke all on function ops.try_number(text), ops.ops_signals(), ops.ops_check(), ops.ops_retention() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- The four entry points the Vercel functions call over /rest/v1/rpc (service_role only)
-- ---------------------------------------------------------------------------------------------------------------

-- Stores one scrubbed report. Returns 'new', 'counted' (a repeat of a known fingerprint), 'capped' (more than 500
-- new fingerprints in the last hour: counted in the spike signal but not stored) or 'invalid'.
create or replace function public.ops_report(
  p_kind text, p_message text, p_source text default null, p_line integer default null, p_path text default null,
  p_area text default null, p_release text default null, p_env text default null, p_ua_family text default null,
  p_detail jsonb default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text := lower(coalesce(p_kind, ''));
  v_msg text := left(coalesce(p_message, ''), 200);
  v_source text := left(p_source, 300);
  v_path text := left(p_path, 200);
  v_env text := left(p_env, 20);
  v_fp text;
  v_bucket timestamptz := to_timestamp(floor(extract(epoch from now()) / 300) * 300);
begin
  if v_kind not in ('error', 'rejection', 'csp-dom', 'report', 'csp') then return 'invalid'; end if;
  if p_detail is not null and (jsonb_typeof(p_detail) <> 'object' or length(p_detail::text) > 500) then p_detail := null; end if;

  insert into ops.error_counts as c (bucket, errors, csp)
  values (v_bucket, case when v_kind = 'csp' then 0 else 1 end, case when v_kind = 'csp' then 1 else 0 end)
  on conflict (bucket) do update set errors = c.errors + excluded.errors, csp = c.csp + excluded.csp;

  v_fp := md5(concat_ws('|', v_kind, v_msg, coalesce(v_source, ''), coalesce(p_line::text, ''), coalesce(v_path, ''), coalesce(v_env, '')));
  update ops.client_errors e set last_seen = now(), count = e.count + 1, release = coalesce(left(p_release, 20), e.release),
    ua_family = coalesce(left(p_ua_family, 20), e.ua_family), detail = coalesce(p_detail, e.detail)
  where e.fingerprint = v_fp;
  if found then return 'counted'; end if;

  if (select count(*) from ops.client_errors e where e.first_seen > now() - interval '1 hour') >= 500 then
    return 'capped';
  end if;
  insert into ops.client_errors as e (fingerprint, kind, message, source, line, path, area, release, env, ua_family, detail)
  values (v_fp, v_kind, v_msg, v_source, p_line, v_path, left(p_area, 40), left(p_release, 20), v_env, left(p_ua_family, 20), p_detail)
  on conflict (fingerprint) do update set last_seen = now(), count = e.count + 1;
  return 'new';
end $$;

-- Records one run of a scheduled job: ok sets last_ok_at, otherwise last_fail_at. detail is kept as sent (counts).
create or replace function public.ops_heartbeat(p_name text, p_ok boolean, p_detail jsonb default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_name is null or p_name !~ '^[a-z0-9_-]{1,40}$' then return false; end if;
  if p_detail is not null and length(p_detail::text) > 1000 then p_detail := jsonb_build_object('truncated', true); end if;
  insert into ops.heartbeats as h (name, last_ok_at, last_fail_at, detail)
  values (p_name, case when p_ok then now() end, case when p_ok then null else now() end, p_detail)
  on conflict (name) do update set
    last_ok_at = case when p_ok then now() else h.last_ok_at end,
    last_fail_at = case when p_ok then h.last_fail_at else now() end,
    detail = excluded.detail;
  return true;
end $$;

-- Counts one refused call in the current 5-minute bucket. Touches nothing else (no heartbeat, no alert).
create or replace function public.ops_unauth_hit()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into ops.unauth_hits as u (bucket, count)
  values (to_timestamp(floor(extract(epoch from now()) / 300) * 300), 1)
  on conflict (bucket) do update set count = u.count + 1;
  return true;
end $$;

-- The current state for /api/health and the ops-watch digest. Counts and scrubbed error text only: no personal data,
-- no keys, no URLs. Keys: environment, the ops_signals() numbers, db_size, db_quota_bytes, storage_quota_bytes,
-- storage_pct (null when storage.objects is not readable), signups_24h, open_alerts [{key, opened_at}],
-- top_errors [{count, kind, message, path}] (last 24 h, at most 5), csp_by_directive {message: count} (last 24 h),
-- reasons. tests/ops/fixtures/ops-health.json is a real /api/health response; tests/ops/api.test.mjs keeps it in step.
-- reasons: environment_unmarked (no marker row), every firing signal and open alert key. Ops only: the Habits
-- section and its reasons are added by api/health.mjs from Habits' own module (api/_lib/habits-health.mjs).
create or replace function public.ops_health()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_env text;
  v_s jsonb := ops.ops_signals();
  v_reasons text[] := array(select jsonb_array_elements_text(v_s->'firing'));
  v_alerts jsonb;
  v_signups numeric;
  v_top jsonb;
  v_csp jsonb;
  v_storage_quota constant bigint := 1073741824;
begin
  if to_regclass('bm_private.environment') is not null then
    execute 'select (select name from bm_private.environment)' into v_env;
  end if;
  if v_env is null then v_reasons := v_reasons || 'environment_unmarked'::text; end if;

  select coalesce(jsonb_agg(jsonb_build_object('key', a.key, 'opened_at', a.opened_at) order by a.opened_at), '[]'::jsonb),
         v_reasons || coalesce(array_agg(a.key), '{}')
    into v_alerts, v_reasons
  from ops.alerts a where a.closed_at is null;

  v_signups := ops.try_number($q$select count(*) from auth.users where created_at > now() - interval '24 hours'$q$);

  -- The five most frequent browser error fingerprints seen in the last 24 hours (CSP reports are counted apart).
  -- Scrubbed text only: count, kind, message, path. No source, release or browser details.
  select coalesce(jsonb_agg(jsonb_build_object('count', t.count, 'kind', t.kind, 'message', t.message, 'path', t.path)
           order by t.count desc, t.message), '[]'::jsonb)
    into v_top
  from (
    select e.count, e.kind, e.message, e.path from ops.client_errors e
    where e.last_seen > now() - interval '24 hours' and e.kind <> 'csp'
    order by e.count desc, e.message limit 5
  ) t;

  -- CSP reports seen in the last 24 hours, by message ('<directive> <blocked origin>'), at most 20 entries.
  select coalesce(jsonb_object_agg(t.message, t.n), '{}'::jsonb)
    into v_csp
  from (
    select e.message, sum(e.count) as n from ops.client_errors e
    where e.last_seen > now() - interval '24 hours' and e.kind = 'csp'
    group by e.message order by n desc, e.message limit 20
  ) t;

  return (v_s - 'firing') || jsonb_build_object(
    'environment', v_env,
    'db_size', pg_database_size(current_database()),
    'db_quota_bytes', 524288000,
    'storage_quota_bytes', v_storage_quota,
    'storage_pct', case when v_s->>'storage_bytes' is null then null
                        else round((v_s->>'storage_bytes')::numeric * 100 / v_storage_quota, 1) end,
    'signups_24h', v_signups,
    'open_alerts', v_alerts,
    'top_errors', v_top,
    'csp_by_directive', v_csp,
    'reasons', to_jsonb(array(select distinct r from unnest(v_reasons) r order by r))
  );
end $$;

revoke all on function public.ops_report(text, text, text, integer, text, text, text, text, text, jsonb),
  public.ops_heartbeat(text, boolean, jsonb), public.ops_unauth_hit(), public.ops_health() from public, anon, authenticated;
grant execute on function public.ops_report(text, text, text, integer, text, text, text, text, text, jsonb),
  public.ops_heartbeat(text, boolean, jsonb), public.ops_unauth_hit(), public.ops_health() to service_role;

-- bodymath.io Habits, file 5 of 5: limits, the status the health check reads, launch numbers, and the closing grants.
--
-- * habit_rate(p_user, p_bucket, p_max, p_window): a per-account limit kept in the database (the API's own limits
--   are per server instance; these are the ones that count). Raises 'too many requests' (errcode 54000) when the
--   account already has p_max hits in that bucket within p_window; otherwise records one. Service role and the
--   Habits functions only: no client can fill another account's bucket. habit_cleanup() prunes hits after 2 days.
-- * habit_ops_status(): what /api/health reports about Habits (service role only). Which database answered
--   (bm_private.environment), the mode, counts and table sizes, whether the daily cleanup is scheduled and ran, and
--   when push is on the sender's backlog and failures. 'reasons' lists what is wrong; empty means healthy.
-- * habit_launch_stats: a read-only view of adoption numbers by day (no personal data), service role only.
-- * Last: every habit_ function (and is_member_id) is closed to clients, then exactly the client list is opened.
-- No pg_cron here: the cleanup is scheduled by supabase/ops/ops_cron_enable.sql. Safe to run more than once.

create table if not exists public.habit_rate_hits (
  user_id uuid not null references auth.users (id) on delete cascade,
  bucket  text not null check (char_length(bucket) between 1 and 40),
  at      timestamptz not null default now()
);
create index if not exists habit_rate_hits_idx on public.habit_rate_hits (user_id, bucket, at);
alter table public.habit_rate_hits enable row level security;                 -- no policies: no client access
revoke all on table public.habit_rate_hits from public, anon, authenticated;
grant select, insert, update, delete on table public.habit_rate_hits to service_role;

create or replace function public.habit_rate(p_user uuid, p_bucket text, p_max int, p_window interval) returns void
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if p_user is null or p_bucket is null or p_max is null or p_window is null then return; end if;
  -- one count-and-record per account and bucket at a time, so simultaneous requests can't all slip under the limit
  perform pg_advisory_xact_lock(hashtextextended('habit_rate:' || p_user::text || ':' || p_bucket, 0));
  select count(*) into n from public.habit_rate_hits h
   where h.user_id = p_user and h.bucket = p_bucket and h.at > now() - p_window;
  if n >= p_max then raise exception 'too many requests' using errcode = '54000'; end if;
  insert into public.habit_rate_hits (user_id, bucket) values (p_user, p_bucket);
end $$;

create or replace function public.habit_ops_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  env text; c public.habit_config; reasons text[] := '{}';
  accounts bigint; checkins bigint; rows jsonb;
  job boolean := false; last_ok timestamptz; last_run timestamptz;
  push jsonb := null; backlog bigint; failed24 bigint; total24 bigint; expired24 bigint; last_sent timestamptz;
  disp_job boolean := false; last_disp timestamptz; net_bad bigint;
begin
  -- which database this is (the marker); missing or empty: unmarked
  if to_regclass('bm_private.environment') is not null then
    execute 'select name from bm_private.environment' into env;
  end if;
  if env is null then reasons := array_append(reasons, 'environment_unmarked'); end if;
  select * into c from public.habit_config;

  select count(distinct user_id) into accounts from public.habits;
  select count(*) into checkins from public.habit_entries where updated_at > now() - interval '24 hours';
  rows := jsonb_build_object(
    'habit_entries', (select count(*) from public.habit_entries),
    'habit_dispatch', (select count(*) from public.habit_dispatch),
    'habit_receipts', (select count(*) from public.habit_receipts),
    'habit_rate_hits', (select count(*) from public.habit_rate_hits));
  if (rows->>'habit_receipts')::bigint > 1000000 then reasons := array_append(reasons, 'receipts'); end if;

  -- the daily cleanup (pg_cron), whatever push does
  if to_regclass('cron.job') is not null then
    execute $q$select exists (select 1 from cron.job where jobname = 'habits-cleanup')$q$ into job;
    execute $q$select exists (select 1 from cron.job where jobname = 'habits-dispatch')$q$ into disp_job;
    if to_regclass('cron.job_run_details') is not null then
      execute $q$select max(d.end_time) filter (where d.status = 'succeeded'), max(d.start_time)
                   from cron.job_run_details d join cron.job j on j.jobid = d.jobid where j.jobname = 'habits-cleanup'$q$
        into last_ok, last_run;
      execute $q$select max(d.start_time) from cron.job_run_details d join cron.job j on j.jobid = d.jobid
                  where j.jobname = 'habits-dispatch'$q$ into last_disp;
    end if;
  end if;
  if not job then reasons := array_append(reasons, 'cleanup_not_scheduled');
  elsif last_ok is null or last_ok < now() - interval '26 hours' then reasons := array_append(reasons, 'cleanup'); end if;

  -- reminders, only when push is on
  if coalesce(c.push_enabled, false) then
    select count(*) into backlog from public.habit_dispatch where status in ('pending', 'claimed') and due_at < now() - interval '2 minutes';
    select count(*) filter (where status = 'failed'), count(*) filter (where status in ('sent', 'failed')), count(*) filter (where status = 'expired')
      into failed24, total24, expired24 from public.habit_dispatch where created_at > now() - interval '24 hours';
    select max(sent_at) into last_sent from public.habit_dispatch;
    if to_regclass('net._http_response') is not null then
      execute $q$select count(*) from net._http_response where created > now() - interval '1 hour' and (status_code is null or status_code not between 200 and 299)$q$ into net_bad;
    end if;
    if backlog > 200 then reasons := array_append(reasons, 'backlog'); end if;
    if total24 > 0 and failed24 * 20 > total24 then reasons := array_append(reasons, 'failures'); end if;
    if last_disp is null or last_disp < now() - interval '10 minutes' then reasons := array_append(reasons, 'dispatch'); end if;
    push := jsonb_build_object('backlog', backlog, 'failed_24h', failed24, 'expired_24h', expired24, 'last_sent', last_sent,
      'dispatch_scheduled', disp_job, 'last_dispatch_run', last_disp, 'net_errors_1h', net_bad);
  end if;

  return jsonb_build_object(
    'environment', env,
    'mode', coalesce(c.mode, 'off'),
    'push_enabled', coalesce(c.push_enabled, false),
    'accounts_with_habits', accounts,
    'check_ins_24h', checkins,
    'table_rows', rows,
    'cleanup', jsonb_build_object('scheduled', job, 'last_run', last_run, 'last_success', last_ok),
    'push', push,
    'reasons', to_jsonb(reasons),
    'ok', cardinality(reasons) = 0);
end $$;

-- adoption by day, last 28 days: no personal data leaves the database
create or replace view public.habit_launch_stats as
  select g.day::date as day,
         (select count(distinct h.user_id) from public.habits h where h.created_at < g.day::date + 1) as accounts_with_habit,
         (select count(distinct e.user_id) from public.habit_entries e
           where e.local_date between g.day::date - 6 and g.day::date and e.value > 0) as weekly_active_loggers,
         (select count(*) from public.habit_entries e where e.local_date = g.day::date and e.value > 0) as check_ins
    from generate_series(current_date - 27, current_date, interval '1 day') g(day);
revoke all on table public.habit_launch_stats from public, anon, authenticated;
grant select on table public.habit_launch_stats to service_role;

-- =============================================================================================================
-- Closing grants: the LAST block of the last Habits file. Any later Habits migration ends with a copy of it.
-- Every public habit_ function and public.is_member_id(uuid): closed to public, anon and authenticated, open to
-- service_role. Then anon gets exactly habit_status(), and authenticated exactly the client list below. A listed
-- function that doesn't exist stops the migration (a renamed function can't silently lose its grant).
-- =============================================================================================================
do $grants$
declare
  f text;
  anon_list text[] := array['public.habit_status()'];
  -- BEGIN client_functions
  client_list text[] := array[
    'public.habit_status()',
    'public.habit_am_i_tester()',
    'public.habit_access_ok()',
    'public.habit_me()',
    'public.habit_save_settings(text, boolean, boolean)',
    'public.habit_create(jsonb)',
    'public.habit_update(uuid, jsonb, integer)',
    'public.habit_archive(uuid)',
    'public.habit_set_done(uuid, date, boolean, integer)',
    'public.habit_add_amount(uuid, date, integer, uuid)',
    'public.habit_set_amount(uuid, date, integer, integer)',
    'public.habit_set_skip(uuid, date, boolean)',
    'public.habit_set_week_pause(uuid, date, boolean)',
    'public.habit_device_status(uuid, text)',
    'public.habit_valid_tz(text)',
    'public.habit_xp_state()',
    'public.habit_set_xp_goal(uuid)'];
  -- END client_functions
begin
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and (p.proname like 'habit\_%' or p.oid = 'public.is_member_id(uuid)'::regprocedure) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  foreach f in array anon_list loop
    if to_regprocedure(f) is null then raise exception 'closing grants: % does not exist', f; end if;
    execute format('grant execute on function %s to anon', f);
  end loop;
  foreach f in array client_list loop
    if to_regprocedure(f) is null then raise exception 'closing grants: % does not exist', f; end if;
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $grants$;

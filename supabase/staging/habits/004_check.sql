-- Bodymath Habits: read-only checks for the STAGING project (safe to run any time).

-- X5a guard: runs only on a project marked 'staging' (see supabase/staging/README.md). Anything else: nothing changes.
do $x5a$
begin
  if to_regclass('bm_private.environment') is null then
    if to_regclass('public.profiles') is not null then
      raise exception 'UNMARKED existing database: run the marker step first (see supabase/staging/README.md). Nothing changed.';
    end if;
    raise exception 'Run setup-all.sql on a brand-new project first. Nothing changed.';
  elsif coalesce((select name from bm_private.environment), 'unknown') <> 'staging' then
    raise exception 'STAGING ONLY: this database is not marked staging. Nothing changed.';
  end if;
end $x5a$;

select 'mode' as what, coalesce((select mode || case when push_enabled then ', reminders on' else ', reminders off' end from public.habit_config), 'no habit_config row') as value
union all select 'testers', count(*)::text from public.habit_testers
union all select 'enabled devices', count(*)::text from public.habit_devices where enabled
union all select 'scheduler', coalesce((select string_agg(jobname || ' ' || schedule || case when active then ' (on)' else ' (off)' end, ', ') from cron.job where jobname like 'habits-%'), 'not scheduled')
union all select 'last 24h: ' || status, count(*)::text from public.habit_dispatch where created_at > now() - interval '1 day' group by status;
-- most recent scheduler calls (pg_net keeps responses for a few hours)
select id, status_code, left(content::text, 200) as body, created from net._http_response order by created desc limit 10;
-- the same status the health check reads
select public.habit_ops_status();

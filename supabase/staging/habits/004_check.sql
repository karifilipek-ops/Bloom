-- Bodymath Habits: read-only checks for the STAGING project (safe to run any time).
select 'testers' as what, count(*)::text as value from public.habit_testers
union all select 'enabled devices', count(*)::text from public.habit_devices where enabled
union all select 'scheduler', coalesce((select string_agg(jobname || ' ' || schedule || case when active then ' (on)' else ' (off)' end, ', ') from cron.job where jobname like 'habits-%'), 'not scheduled')
union all select 'last 24h: ' || status, count(*)::text from public.habit_dispatch where created_at > now() - interval '1 day' group by status;
-- most recent scheduler calls (pg_net keeps responses for a few hours)
select id, status_code, left(content::text, 200) as body, created from net._http_response order by created desc limit 10;

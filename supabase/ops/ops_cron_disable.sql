-- Bodymath: turn OFF the always-on database jobs that supabase/ops/ops_cron_enable.sql schedules (ops-check,
-- ops-retention, habits-cleanup). Not a migration. Safe to run any time, and again; data is kept. Reminders
-- (habits-dispatch) are left alone: supabase/ops/scheduler_disable.sql turns those off.
-- From the command line run it with psql -v ON_ERROR_STOP=1.
begin;

do $ops_cron$
declare env text;
begin
  -- the project must be marked (bm_private.environment): 'production' or 'staging'. Anything else: nothing changes.
  if to_regclass('bm_private.environment') is not null then
    execute 'select name from bm_private.environment' into env;
  end if;
  if env is null then
    raise exception 'UNMARKED database: mark it production or staging first (bm_private.environment). Nothing changed.';
  end if;
  if env not in ('production', 'staging') then
    raise exception 'Unknown environment marker %. Nothing changed.', env;
  end if;
  if to_regclass('cron.job') is null then
    raise notice 'pg_cron is not enabled (Database -> Extensions -> pg_cron): no jobs to remove';
    return;
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname in ('ops-check', 'ops-retention', 'habits-cleanup');
end $ops_cron$;

commit;

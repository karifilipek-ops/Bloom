-- bodymath.io: stop the ops jobs (ops-check, ops-retention, habits-cleanup) scheduled by ops_cron_enable.sql.
-- Leaves the ops tables and the push scheduler ('habits-dispatch') alone. Refuses a database that is not marked
-- 'production' or 'staging'. Safe to run again.
do $ops_cron$
declare v_env text;
begin
  if to_regclass('bm_private.environment') is not null then
    execute 'select (select name from bm_private.environment)' into v_env;
  end if;
  if v_env is null or v_env not in ('production', 'staging') then
    raise exception 'UNMARKED database: bm_private.environment must say production or staging (see the launch runbook). Nothing changed.';
  end if;
  if to_regnamespace('cron') is null or to_regclass('cron.job') is null then
    raise exception 'pg_cron is required: enable it in Database -> Extensions, then re-run';
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname in ('ops-check', 'ops-retention', 'habits-cleanup');
end $ops_cron$;

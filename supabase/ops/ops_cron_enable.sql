-- bodymath.io: schedule the ops jobs with pg_cron. Run in the SQL Editor of the production project (launch runbook,
-- after the migrations and the 'production' marker) and of the staging project. Safe to run again.
--
--   ops-check       */5 * * * *   select ops.ops_check()          opens and closes alerts (supabase/migrations/*_ops.sql)
--   ops-retention   41 3 * * *    select ops.ops_retention()      deletes old error reports, counters and alerts
--   habits-cleanup  17 4 * * *    select public.habit_cleanup()   only once the Habits migrations are installed
--
-- Needs pg_cron only (no Vault secrets, no push): Habits cleanup does not depend on the push scheduler, which is
-- scheduled separately and only where push runs. Refuses a database that is not marked 'production' or 'staging'
-- (bm_private.environment). Without pg_cron it stops and changes nothing.
-- Check afterwards: select jobname, schedule, active from cron.job where jobname in ('ops-check','ops-retention','habits-cleanup') order by 1;
do $ops_cron$
declare v_env text;
begin
  if to_regclass('bm_private.environment') is not null then
    execute 'select (select name from bm_private.environment)' into v_env;
  end if;
  if v_env is null or v_env not in ('production', 'staging') then
    raise exception 'UNMARKED database: bm_private.environment must say production or staging (see the launch runbook). Nothing changed.';
  end if;
  if to_regnamespace('cron') is null or to_regclass('cron.job') is null or to_regprocedure('cron.schedule(text,text,text)') is null then
    raise exception 'pg_cron is required: enable it in Database -> Extensions, then re-run';
  end if;
  if to_regprocedure('ops.ops_check()') is null or to_regprocedure('ops.ops_retention()') is null then
    raise exception 'The ops migration (20261220000100_ops.sql) is not applied yet. Nothing changed.';
  end if;

  perform cron.unschedule(jobid) from cron.job where jobname in ('ops-check', 'ops-retention', 'habits-cleanup');
  perform cron.schedule('ops-check', '*/5 * * * *', $job$ select ops.ops_check() $job$);
  perform cron.schedule('ops-retention', '41 3 * * *', $job$ select ops.ops_retention() $job$);
  if to_regprocedure('public.habit_cleanup()') is not null then
    perform cron.schedule('habits-cleanup', '17 4 * * *', $job$ select public.habit_cleanup() $job$);
  else
    raise notice 'habit_cleanup() not installed yet; re-run after the Habits migrations';
  end if;
end $ops_cron$;

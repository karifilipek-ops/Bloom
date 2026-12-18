-- Bodymath: turn ON the always-on database jobs (pg_cron). Not a migration: run it by hand in the SQL Editor, on
-- production (launch step L7, whatever is decided about reminders) and on staging (S9c). Safe to run again: each job
-- is unscheduled and scheduled afresh, so there is never more than one of each.
--
--   ops-check        */5 * * * *   select ops.ops_check()          (only if ops.ops_check() exists)
--   ops-retention    41 3 * * *    select ops.ops_retention()      (only if ops.ops_retention() exists)
--   habits-cleanup   17 4 * * *    select public.habit_cleanup()   (only if public.habit_cleanup() exists)
--
-- A job whose function isn't there yet is skipped with a NOTICE; run this file again once it exists. Reminders
-- (habits-dispatch) are NOT here: supabase/ops/scheduler_enable.sql turns them on, only where push is decided on.
-- Undo: supabase/ops/ops_cron_disable.sql. Needs pg_cron: Supabase dashboard -> Database -> Extensions -> pg_cron.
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
  if to_regclass('cron.job') is null or to_regprocedure('cron.schedule(text, text, text)') is null then
    raise exception 'pg_cron is not enabled: Supabase dashboard -> Database -> Extensions -> pg_cron, enable it, then run this file again. Nothing changed.';
  end if;

  -- unschedule first, so a second run doesn't add a second copy of any job
  perform cron.unschedule(jobid) from cron.job where jobname in ('ops-check', 'ops-retention', 'habits-cleanup');

  if to_regprocedure('ops.ops_check()') is not null then
    perform cron.schedule('ops-check', '*/5 * * * *', 'select ops.ops_check()');
  else
    raise notice 'ops.ops_check() does not exist yet: ops-check not scheduled (run this file again once it exists)';
  end if;
  if to_regprocedure('ops.ops_retention()') is not null then
    perform cron.schedule('ops-retention', '41 3 * * *', 'select ops.ops_retention()');
  else
    raise notice 'ops.ops_retention() does not exist yet: ops-retention not scheduled (run this file again once it exists)';
  end if;
  if to_regprocedure('public.habit_cleanup()') is not null then
    perform cron.schedule('habits-cleanup', '17 4 * * *', 'select public.habit_cleanup()');
  else
    raise notice 'public.habit_cleanup() does not exist yet: habits-cleanup not scheduled (run this file again after the Habits migrations)';
  end if;
end $ops_cron$;

commit;

-- what is scheduled now
select jobname, schedule, active from cron.job where jobname in ('ops-check', 'ops-retention', 'habits-cleanup') order by jobname;

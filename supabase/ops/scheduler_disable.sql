-- bodymath.io Habits: turn OFF scheduled reminders. Unschedules ONLY 'habits-dispatch' and cancels anything already
-- queued so it can't go out later. Safe to run any time; data is kept. habits-cleanup, ops-check and ops-retention
-- keep running (supabase/ops/ops_cron_disable.sql stops those). Refuses a database that is not marked 'production'
-- or 'staging' (bm_private.environment). Turn back on: scheduler_enable.sql.
do $sched$
declare v_env text;
begin
  if to_regclass('bm_private.environment') is not null then
    execute 'select (select name from bm_private.environment)' into v_env;
  end if;
  if v_env is null or v_env not in ('production', 'staging') then
    raise exception 'UNMARKED database: bm_private.environment must say production or staging (see the launch runbook). Nothing changed.';
  end if;
  if to_regclass('cron.job') is null or to_regprocedure('cron.unschedule(bigint)') is null then
    raise exception 'pg_cron and pg_net are required: enable both in Database -> Extensions, then re-run. Nothing changed.';
  end if;

  perform cron.unschedule(jobid) from cron.job where jobname = 'habits-dispatch';
  if to_regclass('public.habit_dispatch') is not null then
    execute $q$update public.habit_dispatch set status = 'cancelled', reason = 'scheduler_off', updated_at = now()
             where status in ('pending', 'claimed')$q$;
  end if;
end $sched$;

select jobname, schedule, active from cron.job order by jobname;

-- Bodymath Habits: turn OFF scheduled reminders (the habits-dispatch job). Not a migration. Safe to run any time;
-- data is kept. The daily habits-cleanup job stays (supabase/ops/ops_cron_disable.sql removes it).

-- the project must be marked (bm_private.environment): 'production' or 'staging'. Anything else: nothing changes.
do $guard$
begin
  if to_regclass('bm_private.environment') is null or (select name from bm_private.environment) is null then
    raise exception 'UNMARKED database: mark it production or staging first (bm_private.environment). Nothing changed.';
  end if;
  if (select name from bm_private.environment) not in ('production', 'staging') then
    raise exception 'Unknown environment marker. Nothing changed.';
  end if;
end $guard$;

do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'habits-dispatch';
  end if;
end $$;
-- anything already queued is cancelled so it can't go out later
update public.habit_dispatch set status = 'cancelled', reason = 'scheduler_off', updated_at = now()
 where status in ('pending', 'claimed');

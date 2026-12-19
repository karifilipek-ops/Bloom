-- Bodymath Habits: turn OFF scheduled reminders (STAGING project). Safe to run any time; data is kept.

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

select cron.unschedule(jobid) from cron.job where jobname in ('habits-dispatch', 'habits-cleanup');
-- anything already queued is cancelled so it can't go out later
update public.habit_dispatch set status = 'cancelled', reason = 'scheduler_off', updated_at = now()
 where status in ('pending', 'claimed');

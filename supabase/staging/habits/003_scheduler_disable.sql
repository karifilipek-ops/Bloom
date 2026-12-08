-- Bodymath Habits: turn OFF scheduled reminders (STAGING project). Safe to run any time; data is kept.
select cron.unschedule(jobid) from cron.job where jobname in ('habits-dispatch', 'habits-cleanup');
-- anything already queued is cancelled so it can't go out later
update public.habit_dispatch set status = 'cancelled', reason = 'scheduler_off', updated_at = now()
 where status in ('pending', 'claimed');

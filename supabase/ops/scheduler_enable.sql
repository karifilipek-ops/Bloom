-- Bodymath Habits: turn ON scheduled reminders (the habits-dispatch job, every minute). Not a migration.
-- Where: the staging project (testers' reminders), and production only once push is decided on (Track B).
-- Run it after the Habits migrations, after the Vercel environment variables are set, and after the three Vault
-- secrets below exist (Supabase dashboard -> Project Settings -> Vault). Never paste the secret values into this file
-- or into Git.
--
--   habits_dispatch_url      full URL of the sender, e.g. https://<host>/api/habits/dispatch
--   habits_dispatch_secret   the same value as HABITS_DISPATCH_SECRET in Vercel
--   habits_vercel_bypass     Vercel "Protection Bypass for Automation" secret for this project (or an empty string
--                            if the origin has no Vercel deployment protection)
--
-- Every minute Supabase Cron asks the sender to process due reminders (one HTTP call a minute, ~43,000 a month).
-- The sender itself re-checks access and every condition before each send. The daily habits-cleanup job is not
-- here: supabase/ops/ops_cron_enable.sql schedules it whether or not reminders are on.
-- Undo: supabase/ops/scheduler_disable.sql. Safe to run again.

-- the project must be marked (bm_private.environment): 'production' or 'staging'. Anything else: nothing changes.
-- (the marker is read with execute, so a database without the table gets the UNMARKED message, not a parse error)
do $guard$
declare v_env text;
begin
  if to_regclass('bm_private.environment') is not null then
    execute 'select (select name from bm_private.environment)' into v_env;
  end if;
  if v_env is null then
    raise exception 'UNMARKED database: mark it production or staging first (bm_private.environment). Nothing changed.';
  end if;
  if v_env not in ('production', 'staging') then
    raise exception 'Unknown environment marker. Nothing changed.';
  end if;
end $guard$;

create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
begin
  if (select count(*) from vault.decrypted_secrets where name in ('habits_dispatch_url', 'habits_dispatch_secret', 'habits_vercel_bypass')) < 3 then
    raise exception 'Create the three Vault secrets first (habits_dispatch_url, habits_dispatch_secret, habits_vercel_bypass).';
  end if;
end $$;

select cron.unschedule(jobid) from cron.job where jobname = 'habits-dispatch';

select cron.schedule('habits-dispatch', '* * * * *', $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'habits_dispatch_url'),
    headers := jsonb_strip_nulls(jsonb_build_object(
      'content-type', 'application/json',
      'authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'habits_dispatch_secret'),
      'x-vercel-protection-bypass', nullif((select decrypted_secret from vault.decrypted_secrets where name = 'habits_vercel_bypass'), ''))),
    body := '{}'::jsonb,
    timeout_milliseconds := 25000)
$job$);

select jobname, schedule, active from cron.job where jobname like 'habits-%';

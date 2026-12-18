-- bodymath.io Habits: turn ON scheduled reminders (the push scheduler). Schedules ONLY 'habits-dispatch'.
-- Run in the SQL Editor of the staging project (always) and of the production project only with push Track B
-- (TONY D10 = B). Run it LAST: after the Habits migrations, after the Vercel environment variables are set, and
-- after the three Vault secrets below exist (Supabase dashboard -> Project Settings -> Vault, or the SQL in
-- supabase/staging/habits/README.md). Never paste the secret values into this file or into Git.
--
--   habits_dispatch_url      full URL of the sender, e.g. https://<stable host>/api/habits/dispatch
--   habits_dispatch_secret   the same value as HABITS_DISPATCH_SECRET in Vercel (Preview for staging, Production)
--   habits_vercel_bypass     Vercel "Protection Bypass for Automation" secret for this project (or an empty string
--                            if the origin has no Vercel deployment protection)
--
-- Every minute Supabase Cron asks the sender to process due reminders (one HTTP call a minute, ~43,000 a month).
-- The sender itself re-checks the allowlist and every condition before each send.
-- habits-cleanup, ops-check and ops-retention are NOT scheduled here: supabase/ops/ops_cron_enable.sql owns them.
-- Refuses a database that is not marked 'production' or 'staging' (bm_private.environment), and stops without
-- pg_cron and pg_net. Safe to run again (the job is replaced, never duplicated). Turn off: scheduler_disable.sql.
-- Check afterwards: select jobname, schedule, active from cron.job order by 1;
do $sched$
declare v_env text;
begin
  if to_regclass('bm_private.environment') is not null then
    execute 'select (select name from bm_private.environment)' into v_env;
  end if;
  if v_env is null or v_env not in ('production', 'staging') then
    raise exception 'UNMARKED database: bm_private.environment must say production or staging (see the launch runbook). Nothing changed.';
  end if;
  if to_regclass('cron.job') is null or to_regprocedure('cron.schedule(text,text,text)') is null
     or to_regnamespace('net') is null
     or not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'net' and p.proname = 'http_post') then
    raise exception 'pg_cron and pg_net are required: enable both in Database -> Extensions, then re-run. Nothing changed.';
  end if;
  if to_regclass('vault.decrypted_secrets') is null
     or (select count(*) from vault.decrypted_secrets where name in ('habits_dispatch_url', 'habits_dispatch_secret', 'habits_vercel_bypass')) < 3 then
    raise exception 'Create the three Vault secrets first (habits_dispatch_url, habits_dispatch_secret, habits_vercel_bypass). Nothing changed.';
  end if;

  perform cron.unschedule(jobid) from cron.job where jobname = 'habits-dispatch';
  perform cron.schedule('habits-dispatch', '* * * * *', $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'habits_dispatch_url'),
    headers := jsonb_strip_nulls(jsonb_build_object(
      'content-type', 'application/json',
      'authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'habits_dispatch_secret'),
      'x-vercel-protection-bypass', nullif((select decrypted_secret from vault.decrypted_secrets where name = 'habits_vercel_bypass'), ''))),
    body := '{}'::jsonb,
    timeout_milliseconds := 25000)
$job$);
end $sched$;

select jobname, schedule, active from cron.job order by jobname;

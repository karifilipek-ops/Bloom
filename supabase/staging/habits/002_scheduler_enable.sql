-- Bodymath Habits: turn ON scheduled reminders. TARGET: the STAGING Supabase project only.
-- Run this LAST, after 001_habits.sql, after the Vercel environment variables are set, and after the three
-- Vault secrets below exist (Supabase dashboard -> Project Settings -> Vault, or the SQL in README.md).
-- Never paste the secret values into this file or into Git.
--
--   habits_dispatch_url      full URL of the sender, e.g. https://<stable staging host>/api/habits/dispatch
--   habits_dispatch_secret   the same value as HABITS_DISPATCH_SECRET in Vercel (Preview environment)
--   habits_vercel_bypass     Vercel "Protection Bypass for Automation" secret for this project (or an empty string
--                            if the staging origin has no Vercel deployment protection)
--
-- Every minute Supabase Cron asks the sender to process due reminders (one HTTP call a minute, ~43,000 a
-- month). The sender itself re-checks the allowlist and every condition before each send.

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

create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
begin
  if (select count(*) from vault.decrypted_secrets where name in ('habits_dispatch_url', 'habits_dispatch_secret', 'habits_vercel_bypass')) < 3 then
    raise exception 'Create the three Vault secrets first (habits_dispatch_url, habits_dispatch_secret, habits_vercel_bypass).';
  end if;
end $$;

select cron.unschedule(jobid) from cron.job where jobname in ('habits-dispatch', 'habits-cleanup');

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

select cron.schedule('habits-cleanup', '17 4 * * *', $job$ select public.habit_cleanup() $job$);

select jobname, schedule, active from cron.job where jobname like 'habits-%';

-- Bodymath Progress photos: turn ON the daily photo sweep. TARGET: the STAGING Supabase project only.
-- (Production doesn't use this file: Vercel Cron calls /api/photos/sweep there, from vercel.json "crons".)
-- Not a migration: it is never in supabase/migrations, setup-all.sql or `node tools/build-staging-setup.mjs --list`.
-- Run it in the SQL Editor (or `psql -v ON_ERROR_STOP=1 -f`) after the Preview environment in Vercel has
-- SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY, PHOTOS_LIVE=1 and CRON_SECRET, and after these three
-- Vault secrets exist. Never paste the secret values into this file or into Git.
--
--   photos_sweep_url            the stable staging (Preview) address, e.g. https://<staging host>  (no path)
--   photos_sweep_cron_secret    the same value as CRON_SECRET in Vercel (Preview environment)
--   photos_sweep_vercel_bypass  Vercel "Protection Bypass for Automation" secret for this project (or an empty string
--                               if the staging host has no Vercel Deployment Protection)
--
-- Create them once in the SQL Editor (values in place of the <...>; the statements are in supabase/staging/README.md):
--   select vault.create_secret('<https://staging host>', 'photos_sweep_url');
--   select vault.create_secret('<CRON_SECRET value>', 'photos_sweep_cron_secret');
--   select vault.create_secret('<bypass secret, or empty>', 'photos_sweep_vercel_bypass');
--
-- Once a day (04:17 UTC) Supabase Cron POSTs to <photos_sweep_url>/api/photos/sweep with
-- "Authorization: Bearer <CRON_SECRET>" (and the bypass header). Safe to run again: the job is replaced, never doubled.
-- Undo: supabase/ops/photos_sweep_disable.sql.

-- Everything below is ONE statement, so a refusal (wrong project, missing Vault secrets) changes nothing even when
-- the script is run without ON_ERROR_STOP: no extension is created and no job is scheduled.
do $enable$
begin
  -- X5a guard: runs only on a project marked 'staging' (see supabase/staging/README.md).
  if to_regclass('bm_private.environment') is null then
    if to_regclass('public.profiles') is not null then
      raise exception 'UNMARKED existing database: run the marker step first (see supabase/staging/README.md). Nothing changed.';
    end if;
    raise exception 'Run setup-all.sql on a brand-new project first. Nothing changed.';
  elsif coalesce((select name from bm_private.environment), 'unknown') <> 'staging' then
    raise exception 'STAGING ONLY: this database is not marked staging. Nothing changed.';
  end if;

  -- pg_cron and pg_net (Supabase: Database -> Extensions); created here when missing
  if to_regnamespace('cron') is null then create extension pg_cron; end if;
  if to_regnamespace('net') is null then create extension pg_net; end if;

  -- the three Vault secrets
  if to_regclass('vault.decrypted_secrets') is null then
    raise exception 'Vault is not available on this project. Nothing changed.';
  end if;
  if (select count(distinct name) from vault.decrypted_secrets
       where name in ('photos_sweep_url', 'photos_sweep_cron_secret', 'photos_sweep_vercel_bypass')) < 3 then
    raise exception 'Create the three Vault secrets first (photos_sweep_url, photos_sweep_cron_secret, photos_sweep_vercel_bypass). Nothing changed.';
  end if;
  if not exists (select 1 from vault.decrypted_secrets where name = 'photos_sweep_url' and decrypted_secret ~ '^https://[^/[:space:]]+/?$') then
    raise exception 'photos_sweep_url must be the staging address only, like https://<staging host> (no path). Nothing changed.';
  end if;
  if not exists (select 1 from vault.decrypted_secrets where name = 'photos_sweep_cron_secret' and length(decrypted_secret) >= 16) then
    raise exception 'photos_sweep_cron_secret must be the CRON_SECRET value from Vercel (Preview). Nothing changed.';
  end if;

  perform cron.unschedule(jobid) from cron.job where jobname = 'photos-sweep';
  perform cron.schedule('photos-sweep', '17 4 * * *', $job$
  select net.http_post(
    url := rtrim((select decrypted_secret from vault.decrypted_secrets where name = 'photos_sweep_url'), '/') || '/api/photos/sweep',
    headers := jsonb_strip_nulls(jsonb_build_object(
      'content-type', 'application/json',
      'authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'photos_sweep_cron_secret'),
      'x-vercel-protection-bypass', nullif((select decrypted_secret from vault.decrypted_secrets where name = 'photos_sweep_vercel_bypass'), ''))),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000)
$job$);
end $enable$;

select jobname, schedule, active from cron.job where jobname = 'photos-sweep';

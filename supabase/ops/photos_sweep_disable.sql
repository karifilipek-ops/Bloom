-- Bodymath Progress photos: turn OFF the daily photo sweep (STAGING project). Safe to run any time, also when the
-- sweep was never on; no data or file is touched. Not a migration. Turn it back on: photos_sweep_enable.sql.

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

do $off$
begin
  if to_regclass('cron.job') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'photos-sweep';
  end if;
end $off$;

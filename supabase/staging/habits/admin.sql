-- Bodymath Habits: administrator conveniences for the STAGING (test) project. Not part of setup-all.sql and never
-- run on production. Paste into the staging SQL Editor. It shows who has access; the commands below it are examples
-- to copy (they are commented out, so running this file changes nothing).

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

-- who may use Habits on this project right now
select 'mode' as what, coalesce((select mode || case when push_enabled then ', reminders on' else ', reminders off' end from public.habit_config), 'no habit_config row') as value
union all
select 'tester: ' || coalesce(a.email, t.user_id::text), coalesce(t.note, '') from public.habit_testers t left join auth.users a on a.id = t.user_id;

-- Examples (copy one line, remove the leading --, run it):
--   select public.habit_enroll_tester('you@example.com');              -- add a tester (sign in once on the test site first)
--   select public.habit_remove_tester('you@example.com');              -- remove a tester (their queued reminders are cancelled)
--   update public.habit_config set mode = 'testers';                   -- testers only (the staging default)
--   update public.habit_config set mode = 'members';                   -- everyone invited to the members beta
--   update public.habit_config set mode = 'off';                       -- Habits off for everyone (kill switch)
--   update public.habit_config set push_enabled = false;               -- reminders off
--   select public.habit_ops_status();                                  -- what the health check reads

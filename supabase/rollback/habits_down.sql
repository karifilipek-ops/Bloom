-- Bodymath Habits: undo the six Habits migrations (supabase/migrations/20261220000500_habits_access.sql to
-- 20261220000900_habits_ops.sql, and 20261220001100_habits_me_has_data.sql, whose habit_me() goes with every other
-- habit_ function). Not a migration: run it by hand in the SQL Editor only when Habits has to be taken out of a
-- database completely. To turn Habits off for everyone, use the kill switch instead (nothing is deleted):
--   update public.habit_config set mode = 'off';
--
-- DELETES every habit, check-in, reminder device, XP award and the testers list, for every account. Export first if
-- anything should be kept. Removed: every public habit_ table, view and function (habit_status included), the XP
-- triggers on weight_log, profiles, saved_results and body_measurements, and the habits-* scheduled jobs when pg_cron
-- is installed. Kept: weight_log, profiles, saved_results, body_measurements and their rows, is_member_id() and
-- is_member() (they belong to 20261220000300_members.sql), and the pgcrypto extension (other code may use it).
--
-- Works on production and staging alike, and safely when there is nothing to undo. All or nothing: one transaction.
-- To install Habits again afterwards, run the six migrations again (setup-all.sql on staging).
begin;
set local lock_timeout = '10s';
set local statement_timeout = '120s';

-- scheduled jobs that call Habits functions (habits-dispatch, habits-cleanup)
do $$
begin
  if to_regclass('cron.job') is not null then
    execute $q$select cron.unschedule(jobid) from cron.job where jobname like 'habits-%'$q$;
  end if;
end $$;

-- the XP triggers on the main site's tables (the tables and their rows stay)
do $$
declare r record;
begin
  for r in select * from (values ('weight_log', 'weight_log_xp'), ('profiles', 'profiles_xp'),
                                 ('saved_results', 'saved_results_xp'), ('body_measurements', 'body_measurements_xp')) v(tbl, trg) loop
    if to_regclass('public.' || r.tbl) is not null then
      execute format('drop trigger if exists %I on public.%I', r.trg, r.tbl);
    end if;
  end loop;
end $$;

drop view if exists public.habit_launch_stats;

-- every Habits table (their policies, triggers, indexes and sequences go with them)
drop table if exists
  public.habit_xp_rewards, public.habit_xp_weeks, public.habit_xp_awards, public.habit_xp_accounts, public.habit_xp_policy,
  public.habit_dispatch, public.habit_devices, public.habit_receipts, public.habit_week_pauses, public.habit_entries,
  public.habit_revisions, public.habits, public.habit_settings, public.habit_rate_hits, public.habit_testers,
  public.habit_config
  cascade;

-- every remaining public habit_ function (habit_status, habit_access_ok_id, the client and sender functions, ...)
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'habit\_%' loop
    execute format('drop function if exists %s', f);
  end loop;
end $$;

-- nothing of Habits may be left behind
do $$
begin
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
              where n.nspname = 'public' and (c.relname like 'habit\_%' or c.relname = 'habits'))
     or exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'public' and p.proname like 'habit\_%')
     or exists (select 1 from pg_trigger where not tgisinternal and tgname in ('weight_log_xp', 'profiles_xp', 'saved_results_xp', 'body_measurements_xp')) then
    raise exception 'Habits rollback: objects are left over; nothing was changed.';
  end if;
end $$;

commit;

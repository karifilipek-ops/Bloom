-- Bodymath: the body_measurements table, for the STAGING build only, until the production progress photos and
-- measurements migration (supabase/migrations/*_progress_photos_measurements.sql) lands. Never run on production.
--
-- It used to be part of 006_xp_rewards.sql, which became supabase/migrations/20261220000800_habits_xp_rewards.sql
-- (triggers only). tools/build-staging-setup.mjs puts this file FIRST in the staging build and leaves it out by
-- itself as soon as the production measurements migration exists (that migration then creates the table, before the
-- Habits files). 007_photos_measurements.sql adds its side and method columns. Safe to run more than once.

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

-- ---------- body measurements: one dated value per type per day (the site has no page for these yet) ----------
create table if not exists public.body_measurements (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind        text not null check (kind in ('waist', 'hips', 'chest', 'neck', 'arm', 'forearm', 'thigh', 'calf', 'shoulders')),
  measured_on date not null check (measured_on >= date '2000-01-01'),
  value       numeric(5, 1) not null check (value > 0 and value < 500),
  unit        text not null check (unit in ('in', 'cm')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint body_measurements_one_per_day unique (user_id, kind, measured_on)
);
alter table public.body_measurements enable row level security;
drop policy if exists "Users can read their own measurements" on public.body_measurements;
create policy "Users can read their own measurements" on public.body_measurements for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Users can add their own measurements" on public.body_measurements;
create policy "Users can add their own measurements" on public.body_measurements for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Users can change their own measurements" on public.body_measurements;
create policy "Users can change their own measurements" on public.body_measurements for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "Users can delete their own measurements" on public.body_measurements;
create policy "Users can delete their own measurements" on public.body_measurements for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on table public.body_measurements from anon, authenticated;
grant select, insert, update, delete on table public.body_measurements to authenticated;
grant select, insert, update, delete on table public.body_measurements to service_role;

-- the XP trigger, when the Habits XP rewards are installed (normally they run after this file and attach it themselves)
do $$
begin
  if to_regprocedure('public.habit_xp_on_measure()') is not null then
    execute 'drop trigger if exists body_measurements_xp on public.body_measurements';
    execute 'create trigger body_measurements_xp after insert on public.body_measurements for each row execute function public.habit_xp_on_measure()';
  end if;
end $$;

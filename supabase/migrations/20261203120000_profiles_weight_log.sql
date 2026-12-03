-- bodymath.io: profile settings (name, character, weight goal) and a dated weight log.
-- Each person can only read and change their own rows. Logged-out visitors get nothing.
-- delete_my_account() is updated to remove both. Safe to run more than once.

-- ---------- profiles: one row per person ----------
create table if not exists public.profiles (
  user_id          uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  display_name     text check (display_name is null or char_length(display_name) between 1 and 40),
  -- { "id": "tiny", "options": { "hair": "blonde" }, "items": { "hat": "cap-red" } }; checked in code
  character        jsonb not null default '{}'::jsonb
                   check (jsonb_typeof(character) = 'object' and pg_column_size(character) <= 2048),
  weight_goal      numeric(5, 1) check (weight_goal is null or (weight_goal > 0 and weight_goal < 1500)),
  weight_goal_unit text check (weight_goal_unit is null or weight_goal_unit in ('lb', 'kg')),
  -- stats that have been filled at least once, so "surprised" only plays the first time (any device)
  seen_stats       text[] not null default '{}' check (cardinality(seen_stats) <= 20),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint weight_goal_has_unit check ((weight_goal is null) = (weight_goal_unit is null))
);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;

drop policy if exists "Users can read their own profile" on public.profiles;
create policy "Users can read their own profile" on public.profiles
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Users can create their own profile" on public.profiles;
create policy "Users can create their own profile" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their own profile" on public.profiles;
create policy "Users can delete their own profile" on public.profiles
  for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on table public.profiles from anon, authenticated;
grant select, insert, update, delete on table public.profiles to authenticated;
grant select, insert, update, delete on table public.profiles to service_role;

-- ---------- weight_log: one entry per person per day ----------
create table if not exists public.weight_log (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  logged_on  date not null check (logged_on >= date '2000-01-01'),
  weight     numeric(5, 1) not null check (weight > 0 and weight < 1500),
  unit       text not null check (unit in ('lb', 'kg')),
  created_at timestamptz not null default now(),
  constraint weight_log_one_per_day unique (user_id, logged_on)
);

alter table public.weight_log enable row level security;

drop policy if exists "Users can read their own weight log" on public.weight_log;
create policy "Users can read their own weight log" on public.weight_log
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Users can add to their own weight log" on public.weight_log;
create policy "Users can add to their own weight log" on public.weight_log
  for insert to authenticated with check ((select auth.uid()) = user_id);

-- logging again on the same day replaces that day's entry (upsert), which needs update
drop policy if exists "Users can change their own weight log" on public.weight_log;
create policy "Users can change their own weight log" on public.weight_log
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete from their own weight log" on public.weight_log;
create policy "Users can delete from their own weight log" on public.weight_log
  for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on table public.weight_log from anon, authenticated;
grant select, insert, update, delete on table public.weight_log to authenticated;
grant select, insert, update, delete on table public.weight_log to service_role;

-- ---------- delete_my_account(): now also removes the profile and weight log ----------
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  delete from public.weight_log where user_id = uid;       -- these three are also covered by the cascade;
  delete from public.profiles where user_id = uid;         -- explicit so nothing depends on it
  delete from public.saved_results where user_id = uid;
  delete from auth.users where id = uid;
end;
$$;

revoke all on function public.delete_my_account() from public, anon, authenticated, service_role;
grant execute on function public.delete_my_account() to authenticated;

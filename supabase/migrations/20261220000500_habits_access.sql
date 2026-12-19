-- bodymath.io Habits, file 1 of 5: who may use Habits.
--
-- * public.habit_config: one row, the switch. mode is 'off' (nobody), 'testers' (habit_testers only), 'members'
--   (public.is_member_id: on production every account, on staging the invite allowlist) or 'everyone' (every
--   account). This file inserts the row with mode 'off' and push off; it never changes an existing row. The kill
--   switch is `update public.habit_config set mode = 'off';` (no deploy). updated_at stays null until the row is
--   first changed (a trigger sets it), so the staging overlay can tell the untouched first row from a hand change.
-- * public.habit_testers: the testers list (mode 'testers'), keyed by account. RLS on, no policies, no client
--   privileges. Administrators use habit_enroll_tester / habit_remove_tester (service role, SQL editor).
-- * habit_access_ok_id(p_user): may this account use Habits now? Service role only (clients can't ask about others).
--   habit_access_ok(): the same for the signed-in caller (the Habits RLS policies call it).
--   habit_status(): {mode}, nothing else; the only Habits function a signed-out visitor may call.
-- is_member_id() comes from 20261220000300_members.sql. Safe to run more than once.

create table if not exists public.habit_config (
  id           boolean primary key default true check (id),                  -- at most one row
  mode         text not null default 'off' check (mode in ('off', 'testers', 'members', 'everyone')),
  push_enabled boolean not null default false,
  push_title   text not null default 'Bodymath' check (char_length(btrim(push_title)) between 1 and 40),
  updated_at   timestamptz                                                     -- null until the row is first changed
);
alter table public.habit_config enable row level security;                    -- no policies: no client access
revoke all on table public.habit_config from public, anon, authenticated;
grant select, insert, update, delete on table public.habit_config to service_role;
insert into public.habit_config (id) values (true) on conflict (id) do nothing;

create or replace function public.habit_config_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists habit_config_touch on public.habit_config;
create trigger habit_config_touch before update on public.habit_config
  for each row execute function public.habit_config_touch();

create table if not exists public.habit_testers (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now(),
  note     text check (note is null or char_length(note) <= 200)
);
alter table public.habit_testers enable row level security;                   -- no policies: no client access
revoke all on table public.habit_testers from public, anon, authenticated;
grant select, insert, update, delete on table public.habit_testers to service_role;

-- Administrator enrollment by email. The account must exist and its email must be verified (sign in once first).
create or replace function public.habit_enroll_tester(p_email text, p_note text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid;
begin
  select id into uid from auth.users where lower(email) = lower(btrim(p_email)) and email_confirmed_at is not null;
  if uid is null then raise exception 'no verified account with that email; sign in on the site once first'; end if;
  insert into public.habit_testers (user_id, note) values (uid, p_note) on conflict (user_id) do nothing;
  return uid;
end $$;

-- Removal: no access (in mode 'testers'), and no more reminders (pending ones are cancelled).
create or replace function public.habit_remove_tester(p_email text) returns int
language plpgsql security definer set search_path = '' as $$
declare n int := 0; gone uuid[];
begin
  with d as (
    delete from public.habit_testers t using auth.users a
     where a.id = t.user_id and lower(a.email) = lower(btrim(p_email)) returning t.user_id)
  select coalesce(array_agg(user_id), '{}') into gone from d;
  if to_regclass('public.habit_dispatch') is not null and cardinality(gone) > 0 then
    execute $q$update public.habit_dispatch set status = 'cancelled', reason = 'not_tester', updated_at = now()
               where user_id = any($1) and status in ('pending', 'claimed')
                 and not public.habit_access_ok_id(user_id)$q$ using gone;
    get diagnostics n = row_count;
  end if;
  return n;
end $$;

-- May this account use Habits now? (service role only)
create or replace function public.habit_access_ok_id(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user is not null and case coalesce((select c.mode from public.habit_config c), 'off')
    when 'everyone' then exists (select 1 from auth.users u where u.id = p_user)
    when 'members'  then coalesce(public.is_member_id(p_user), false)
    when 'testers'  then exists (select 1 from public.habit_testers t where t.user_id = p_user)
    else false end
$$;

-- The signed-in caller (RLS policies and client functions)
create or replace function public.habit_access_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.habit_access_ok_id(auth.uid())
$$;

-- What a signed-out visitor may know: the mode, nothing else
create or replace function public.habit_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('mode', coalesce((select c.mode from public.habit_config c), 'off'))
$$;

-- privileges (20261220000900_habits_ops.sql closes every habit_ function again at the end)
revoke all on function public.habit_config_touch(), public.habit_enroll_tester(text, text), public.habit_remove_tester(text),
  public.habit_access_ok_id(uuid), public.habit_access_ok(), public.habit_status() from public, anon, authenticated;
grant execute on function public.habit_config_touch(), public.habit_enroll_tester(text, text), public.habit_remove_tester(text),
  public.habit_access_ok_id(uuid), public.habit_access_ok(), public.habit_status() to service_role;
grant execute on function public.habit_access_ok() to authenticated;
grant execute on function public.habit_status() to anon, authenticated;

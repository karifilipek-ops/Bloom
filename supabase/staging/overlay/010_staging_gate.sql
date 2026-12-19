-- Staging gate (STAGING / TEST project only; never production). Part of supabase/staging/setup-all.sql.
--
-- The production migrations make every signed-in account a member. This overlay turns the staging project into the
-- invite-only members beta:
--   * member_invites: who may use Profile, Weight, measurements and photos, by email (an invitation can exist before
--     the account does). Only an administrator (SQL editor / service role) can add or revoke; clients can't see it.
--   * is_member_id(): replaced with the invite allowlist (a confirmed email on the list and not revoked, OR an
--     existing Habits tester). is_member() (production migration) follows it, and so does Habits mode 'members'.
--   * A RESTRICTIVE "members only" policy on every private member table (profiles, weight_log, saved_results,
--     body_measurements, progress_photo_sessions, progress_photos, photo_consents and the progress-photos files when
--     present): AND-ed with each table's "own rows only" policies, checked on every request.
--   * member_me(): what the signed-in user may see ({member, tester}); the site uses it to choose the screen.
--   * member_invite(), member_revoke(), member_access_status(): administrator helpers (SQL editor only).
--   * Deleting an account by any route removes its invitation (trigger member_invites_on_user_delete on auth.users).
--   * The staging Habits configuration row (mode 'testers', reminders on), when Habits access is installed.
--   * Drops, by name, the policies of the old staging build that the current build no longer creates.
--   * Last: the health-consent trigger on every health table present (when the consent migration is installed).
-- Undo: 010_staging_gate_down.sql. Runs safely more than once. One transaction: all of it or none of it.

begin;
set local lock_timeout = '10s';                         -- never sit waiting behind a busy table
set local statement_timeout = '60s';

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

-- the member tables this gate protects must exist (setup-all.sql creates them)
do $need$
declare need text[] := array['public.profiles', 'public.weight_log', 'public.saved_results'];
        t text; missing text[] := '{}';
begin
  foreach t in array need loop if to_regclass(t) is null then missing := missing || t; end if; end loop;
  if array_length(missing, 1) > 0 then
    raise exception 'This is not the set-up test project (missing: %). Stopped: nothing was changed. Run setup-all.sql on the test project first.', array_to_string(missing, ', ');
  end if;
end $need$;

-- Legacy policies: every policy of the old staging build, generated once by applying tests/fixtures/staging-993ecb1.sql
-- to tests/habits/supabase-stub.sql and reading pg_policies (42 rows). 'kept': the current build still creates it.
-- 'drop': the current build no longer creates it, so it is dropped here by name and an upgraded project ends with the
-- same policies as a fresh one. A PR that stops creating one of these policies (for example by retiring staging 001,
-- 005 or 006) changes its status to 'drop' in the same PR. Staging 007's policies are all still created, under the
-- same names, by supabase/migrations/20261220000400_progress_photos_measurements.sql, so they stay 'kept'.
do $legacy$
declare p text[];
begin
  foreach p slice 1 in array array[
    ['public', 'body_measurements', 'Users can add their own measurements', 'kept'],
    ['public', 'body_measurements', 'Users can change their own measurements', 'kept'],
    ['public', 'body_measurements', 'Users can delete their own measurements', 'kept'],
    ['public', 'body_measurements', 'Users can read their own measurements', 'kept'],
    ['public', 'body_measurements', 'members only', 'kept'],
    ['public', 'habit_entries', 'habit_entries: own, testers', 'drop'],
    ['public', 'habit_revisions', 'habit_revisions: own, testers', 'drop'],
    ['public', 'habit_settings', 'habit_settings: own, testers', 'drop'],
    ['public', 'habit_week_pauses', 'habit_week_pauses: own, testers', 'drop'],
    ['public', 'habit_xp_awards', 'habit_xp_awards: own, testers', 'drop'],
    ['public', 'habit_xp_rewards', 'habit_xp_rewards: own', 'drop'],
    ['public', 'habit_xp_weeks', 'habit_xp_weeks: own, testers', 'drop'],
    ['public', 'habits', 'habits: own, testers', 'drop'],
    ['public', 'profiles', 'Users can create their own profile', 'kept'],
    ['public', 'profiles', 'Users can delete their own profile', 'kept'],
    ['public', 'profiles', 'Users can read their own profile', 'kept'],
    ['public', 'profiles', 'Users can update their own profile', 'kept'],
    ['public', 'profiles', 'members only', 'kept'],
    ['public', 'progress_photo_sessions', 'members only', 'kept'],
    ['public', 'progress_photo_sessions', 'progress_photo_sessions: own delete', 'kept'],
    ['public', 'progress_photo_sessions', 'progress_photo_sessions: own insert', 'kept'],
    ['public', 'progress_photo_sessions', 'progress_photo_sessions: own select', 'kept'],
    ['public', 'progress_photo_sessions', 'progress_photo_sessions: own update', 'kept'],
    ['public', 'progress_photos', 'members only', 'kept'],
    ['public', 'progress_photos', 'progress_photos: own delete', 'kept'],
    ['public', 'progress_photos', 'progress_photos: own insert', 'kept'],
    ['public', 'progress_photos', 'progress_photos: own select', 'kept'],
    ['public', 'progress_photos', 'progress_photos: own update', 'kept'],
    ['public', 'saved_results', 'Users can delete their own saved results', 'kept'],
    ['public', 'saved_results', 'Users can read their own saved results', 'kept'],
    ['public', 'saved_results', 'Users can save their own results', 'kept'],
    ['public', 'saved_results', 'members only', 'kept'],
    ['public', 'weight_log', 'Users can add to their own weight log', 'kept'],
    ['public', 'weight_log', 'Users can change their own weight log', 'kept'],
    ['public', 'weight_log', 'Users can delete from their own weight log', 'kept'],
    ['public', 'weight_log', 'Users can read their own weight log', 'kept'],
    ['public', 'weight_log', 'members only', 'kept'],
    ['storage', 'objects', 'progress-photos: members only', 'kept'],
    ['storage', 'objects', 'progress-photos: own change', 'kept'],
    ['storage', 'objects', 'progress-photos: own delete', 'kept'],
    ['storage', 'objects', 'progress-photos: own read', 'kept'],
    ['storage', 'objects', 'progress-photos: own upload', 'kept']
  ]::text[] loop
    if p[4] = 'drop' and to_regclass(format('%I.%I', p[1], p[2])) is not null then
      execute format('drop policy if exists %I on %I.%I', p[3], p[1], p[2]);
    end if;
  end loop;
end $legacy$;

create table if not exists public.member_invites (
  email      text primary key check (email = lower(btrim(email)) and position('@' in email) > 1),
  invited_at timestamptz not null default now(),
  revoked_at timestamptz,
  note       text check (note is null or char_length(note) <= 200)
);
alter table public.member_invites enable row level security;     -- no policies: no client access at all
revoke all on table public.member_invites from public, anon, authenticated;
grant select, insert, update, delete on table public.member_invites to service_role;

-- the invite allowlist (replaces the production body from supabase/migrations/20261220000300_members.sql)
create or replace function public.is_member_id(p_user uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare ok boolean := false;
begin
  if p_user is null then return false; end if;
  select exists (
    select 1 from auth.users a join public.member_invites i on i.email = lower(a.email)
     where a.id = p_user and a.email_confirmed_at is not null and i.revoked_at is null) into ok;
  if not ok and to_regclass('public.habit_testers') is not null then
    execute 'select exists (select 1 from public.habit_testers t where t.user_id = $1)' into ok using p_user;
  end if;
  return coalesce(ok, false);
end $$;
revoke all on function public.is_member_id(uuid) from public, anon, authenticated;
grant execute on function public.is_member_id(uuid) to service_role;

create or replace function public.member_me() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := auth.uid(); t boolean := false;
begin
  if u is null then raise exception 'sign in first' using errcode = '28000'; end if;
  if to_regclass('public.habit_testers') is not null then
    execute 'select exists (select 1 from public.habit_testers x where x.user_id = $1)' into t using u;
  end if;
  return jsonb_build_object('member', public.is_member(), 'tester', coalesce(t, false));
end $$;
revoke all on function public.member_me() from public, anon;
grant execute on function public.member_me() to authenticated;

-- administrator only (SQL editor): invite or revoke by email
create or replace function public.member_invite(p_email text, p_note text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare e text := lower(btrim(p_email));
begin
  insert into public.member_invites (email, note) values (e, p_note)
    on conflict (email) do update set revoked_at = null, note = coalesce(excluded.note, public.member_invites.note);
  return e;
end $$;
create or replace function public.member_revoke(p_email text) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.member_invites set revoked_at = now() where email = lower(btrim(p_email)) and revoked_at is null;
  get diagnostics n = row_count; return n;
end $$;
revoke all on function public.member_invite(text, text), public.member_revoke(text) from public, anon, authenticated;

-- administrator only (SQL editor): everything about one person's access, read-only, no private data
--   select public.member_access_status('them@example.com');
create or replace function public.member_access_status(p_email text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare e text := lower(btrim(p_email)); a auth.users; i public.member_invites; t boolean := false;
begin
  select * into a from auth.users where lower(email) = e limit 1;
  select * into i from public.member_invites where email = e;
  if a.id is not null and to_regclass('public.habit_testers') is not null then
    execute 'select exists (select 1 from public.habit_testers x where x.user_id = $1)' into t using a.id;
  end if;
  return jsonb_build_object(
    'email', e,
    'has_account', a.id is not null,
    'email_confirmed', a.email_confirmed_at is not null,
    'invited', i.email is not null and i.revoked_at is null,
    'revoked', i.revoked_at is not null,
    'habits_tester', coalesce(t, false),
    'profile_and_weight_access', a.id is not null and a.email_confirmed_at is not null and ((i.email is not null and i.revoked_at is null) or coalesce(t, false)),
    'habits_access', coalesce(t, false));
end $$;
revoke all on function public.member_access_status(text) from public, anon, authenticated;

-- deleting an account by any route (delete_my_account, or Authentication > Users > Delete user) removes its invitation
create or replace function bm_private.member_invite_cleanup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.member_invites where email = lower(old.email);
  return old;
end $$;
revoke all on function bm_private.member_invite_cleanup() from public, anon, authenticated;
drop trigger if exists member_invites_on_user_delete on auth.users;
create trigger member_invites_on_user_delete after delete on auth.users
  for each row execute function bm_private.member_invite_cleanup();

-- members only, on top of "own rows only"
do $$
declare t text;
begin
  foreach t in array array['profiles', 'weight_log', 'saved_results', 'body_measurements', 'progress_photo_sessions', 'progress_photos', 'photo_consents'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists "members only" on public.%I', t);
      execute format('create policy "members only" on public.%I as restrictive for all to authenticated using ((select public.is_member())) with check ((select public.is_member()))', t);
    end if;
  end loop;
  if to_regclass('storage.objects') is not null and exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'progress-photos:%') then
    execute 'drop policy if exists "progress-photos: members only" on storage.objects';
    execute $p$create policy "progress-photos: members only" on storage.objects as restrictive for all to authenticated
      using (bucket_id <> 'progress-photos' or (select public.is_member())) with check (bucket_id <> 'progress-photos' or (select public.is_member()))$p$;
  end if;
end $$;

-- staging Habits configuration: testers only, reminders on, notifications titled 'Bodymath Test'. The Habits access
-- migration creates the row with mode 'off' and updated_at null; this sets the staging values only while the row is
-- untouched (updated_at null), so a change made by hand (the kill switch, or another mode) is kept when this file
-- runs again.
do $$
begin
  if to_regclass('public.habit_config') is not null then
    execute $q$insert into public.habit_config (id, mode, push_enabled, push_title) values (true, 'testers', true, 'Bodymath Test')
               on conflict (id) do update set mode = 'testers', push_enabled = true, push_title = 'Bodymath Test'
               where public.habit_config.updated_at is null$q$;
  end if;
end $$;

-- last: the health-consent trigger on every health table present
do $$ begin if to_regprocedure('bm_private.attach_health_consent()') is not null then perform bm_private.attach_health_consent(); end if; end $$;

commit;

-- 008: the members beta is invite-only (TEST / STAGING project only; never the production project).
--
-- What it does
--   * member_invites: who may use Profile and Weight in the beta, by email (an invitation can exist before the
--     account does). Only an administrator (SQL editor / service role) can add or revoke; clients can't see it.
--   * is_member(): the signed-in user has a verified email on the list and isn't revoked, OR is an existing Habits
--     tester (their four-tab experience is kept). An invitation never adds anyone to the Habits list.
--   * A RESTRICTIVE "members only" policy on every private member table (profiles, weight_log, saved_results, and
--     the measurement/photo tables when present): it is AND-ed with each table's existing "own rows only" policies,
--     so every read, save, edit, delete and export needs both ownership and membership, checked on every request.
--     Revoking takes effect on the next request, even in an open session.
--   * member_me(): what the signed-in user may see ({member, tester}); the site uses it to choose the screen.
-- Undo: 008_member_invites_down.sql removes all of it and leaves every table exactly as before.
-- Runs safely more than once. One transaction: all of it or none of it.

-- All or nothing: the whole file is one transaction. If any statement fails, nothing is changed.
begin;
set local lock_timeout = '10s';                         -- never sit waiting behind a busy table
set local statement_timeout = '60s';

-- Safety: run only on the TEST project. Production never has the Habits tables; the test project always has them,
-- along with the member tables this rule protects. Anything else stops here with nothing changed.
do $guard$
declare need text[] := array['public.habits', 'public.habit_testers', 'public.profiles', 'public.weight_log', 'public.saved_results'];
        t text; missing text[] := '{}';
begin
  if to_regclass('public.profiles') is not null and to_regclass('public.habits') is null then
    raise exception 'This looks like the PRODUCTION database (it has profiles but no Habits). Stopped: nothing was changed. Run this only on the staging project.';
  end if;
  foreach t in array need loop if to_regclass(t) is null then missing := missing || t; end if; end loop;
  if array_length(missing, 1) > 0 then
    raise exception 'This is not the set-up test project (missing: %). Stopped: nothing was changed. Run setup-all.sql on the test project first.', array_to_string(missing, ', ');
  end if;
end $guard$;

create table if not exists public.member_invites (
  email      text primary key check (email = lower(btrim(email)) and position('@' in email) > 1),
  invited_at timestamptz not null default now(),
  revoked_at timestamptz,
  note       text check (note is null or char_length(note) <= 200)
);
alter table public.member_invites enable row level security;     -- no policies: no client access at all
revoke all on table public.member_invites from public, anon, authenticated;
grant select, insert, update, delete on table public.member_invites to service_role;

create or replace function public.is_member() returns boolean
language plpgsql stable security definer set search_path = public, auth as $$
declare u uuid := auth.uid(); ok boolean := false;
begin
  if u is null then return false; end if;
  select exists (
    select 1 from auth.users a join public.member_invites i on i.email = lower(a.email)
     where a.id = u and a.email_confirmed_at is not null and i.revoked_at is null) into ok;
  if not ok and to_regclass('public.habit_testers') is not null then
    execute 'select exists (select 1 from public.habit_testers t where t.user_id = $1)' into ok using u;
  end if;
  return coalesce(ok, false);
end $$;
revoke all on function public.is_member() from public, anon;
grant execute on function public.is_member() to authenticated, service_role;

create or replace function public.member_me() returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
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
language plpgsql security definer set search_path = public as $$
declare e text := lower(btrim(p_email));
begin
  insert into public.member_invites (email, note) values (e, p_note)
    on conflict (email) do update set revoked_at = null, note = coalesce(excluded.note, public.member_invites.note);
  return e;
end $$;
create or replace function public.member_revoke(p_email text) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.member_invites set revoked_at = now() where email = lower(btrim(p_email)) and revoked_at is null;
  get diagnostics n = row_count; return n;
end $$;
revoke all on function public.member_invite(text, text), public.member_revoke(text) from public, anon, authenticated;

-- administrator only (SQL editor): everything about one person's access, read-only, no private data
--   select public.member_access_status('them@example.com');
create or replace function public.member_access_status(p_email text) returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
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

-- members only, on top of "own rows only"
do $$
declare t text;
begin
  foreach t in array array['profiles', 'weight_log', 'saved_results', 'body_measurements', 'progress_photo_sessions', 'progress_photos'] loop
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

commit;

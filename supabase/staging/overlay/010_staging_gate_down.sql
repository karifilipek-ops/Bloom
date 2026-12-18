-- Undo the staging gate (010_staging_gate.sql): every table is back to "own rows only" for any signed-in account,
-- and is_member_id() gets back its PRODUCTION body (every account is a member), exactly as the production migration
-- (supabase/migrations/20261220000300_members.sql) defines it. The invitation list is deleted with it (export it first
-- if you want to keep it: select * from public.member_invites order by invited_at;).
-- Kept: the Habits configuration row and the consent triggers (they belong to the production schema).
-- All or nothing: one transaction. Runs only on a project marked 'staging', and safely when there is nothing to undo.
begin;
set local lock_timeout = '10s';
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

do $info$
begin
  if to_regclass('public.member_invites') is null then
    raise notice 'The staging gate is not applied here: nothing to undo (any leftover pieces are still cleared below).';
  end if;
end $info$;

do $$
declare t text;
begin
  foreach t in array array['profiles', 'weight_log', 'saved_results', 'body_measurements', 'progress_photo_sessions', 'progress_photos', 'photo_consents'] loop
    if to_regclass('public.' || t) is not null then execute format('drop policy if exists "members only" on public.%I', t); end if;
  end loop;
  if to_regclass('storage.objects') is not null then execute 'drop policy if exists "progress-photos: members only" on storage.objects'; end if;
end $$;

-- the production definition of is_member_id (same as supabase/migrations/20261220000300_members.sql)
create or replace function public.is_member_id(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user is not null and exists (select 1 from auth.users where id = p_user)
$$;
revoke all on function public.is_member_id(uuid) from public, anon, authenticated;
grant execute on function public.is_member_id(uuid) to service_role;

drop trigger if exists member_invites_on_user_delete on auth.users;
drop function if exists bm_private.member_invite_cleanup();
drop function if exists public.member_access_status(text);
drop function if exists public.member_invite(text, text);
drop function if exists public.member_revoke(text);
drop function if exists public.member_me();
drop table if exists public.member_invites;

commit;

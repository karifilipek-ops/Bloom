-- bodymath.io: who counts as a member. PRODUCTION definitions (open sign-up: every signed-in account is a member).
--
--   public.is_member_id(p_user uuid): true when p_user is an existing account. Server-side only (service_role).
--   public.is_member(): is_member_id(auth.uid()), the signed-in caller.
-- No production policy calls these. The staging overlay (supabase/staging/overlay/) replaces is_member_id's body
-- with the invite allowlist, so on staging is_member() follows the invitations. Safe to run more than once.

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

create or replace function public.is_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_member_id(auth.uid())
$$;

revoke all on function public.is_member() from public, anon;
grant execute on function public.is_member() to authenticated, service_role;

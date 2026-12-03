-- bodymath.io: let a signed-in person delete their own account and all their data.
--
-- Called from the profile page with supabase.rpc('delete_my_account'). Needs no service key: the function runs
-- with its owner's rights (security definer) but only ever acts on auth.uid(), the person calling it.
-- Removes their saved results, then their auth user (Supabase cascades that to their Google identity,
-- sessions and refresh tokens). Safe to run more than once.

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
  delete from public.saved_results where user_id = uid;   -- also covered by the cascade; explicit for clarity
  delete from auth.users where id = uid;
end;
$$;

comment on function public.delete_my_account() is
  'Deletes the calling user''s saved results and auth account. Only acts on auth.uid().';

-- Only signed-in users may call it (Supabase grants new functions to everyone by default).
revoke all on function public.delete_my_account() from public, anon, authenticated, service_role;
grant execute on function public.delete_my_account() to authenticated;

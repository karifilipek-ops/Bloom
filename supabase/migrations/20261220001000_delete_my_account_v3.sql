-- bodymath.io: delete_my_account() v3, the only definition (it replaces the versions in 20261203000000 and
-- 20261203120000). Called with the signed-in person's own session: by POST /api/account/delete (api/account/delete.mjs),
-- which first removes their progress photo files from Storage, then calls this with the caller's token.
--
--   1. Not signed in: refused (42501).
--   2. Photos first: while any file is still in the progress-photos bucket under the caller's folder (<uid>/...),
--      this refuses with 'photos remain' (55000) and deletes nothing. The endpoint removes the files, then calls again.
--      Checked only where Storage exists (storage.objects); security definer, so it sees the files whatever the
--      caller's own Storage policies allow.
--   3. delete from auth.users: every user table references auth.users on delete cascade, so this removes the
--      account and every row that belongs to it in one statement.
-- A second call with the same token finds no account and changes nothing (a successful no-op).
-- Safe to run more than once.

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
  if to_regclass('storage.objects') is not null then
    if exists (select 1 from storage.objects o
                where o.bucket_id = 'progress-photos' and (storage.foldername(o.name))[1] = uid::text) then
      raise exception 'photos remain' using errcode = '55000';
    end if;
  end if;
  delete from auth.users where id = uid;
end;
$$;

comment on function public.delete_my_account() is
  'Deletes the signed-in account and everything in it (cascade). Refuses with photos remain (55000) while progress photo files are left in Storage.';

revoke all on function public.delete_my_account() from public, anon, authenticated, service_role;
grant execute on function public.delete_my_account() to authenticated;

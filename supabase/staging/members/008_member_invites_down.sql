-- Undo 008: remove the invite rule. Every table is back to "own rows only" for any signed-in account, exactly as
-- before 008. The invitation list is deleted with it (export it first if you want to keep it).
do $$
declare t text;
begin
  foreach t in array array['profiles', 'weight_log', 'saved_results', 'body_measurements', 'progress_photo_sessions', 'progress_photos'] loop
    if to_regclass('public.' || t) is not null then execute format('drop policy if exists "members only" on public.%I', t); end if;
  end loop;
  if to_regclass('storage.objects') is not null then execute 'drop policy if exists "progress-photos: members only" on storage.objects'; end if;
end $$;
drop function if exists public.member_invite(text, text);
drop function if exists public.member_revoke(text);
drop function if exists public.member_me();
drop function if exists public.is_member();
drop table if exists public.member_invites;

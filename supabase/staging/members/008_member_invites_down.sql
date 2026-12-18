-- Undo 008: remove the invite rule. Every table is back to "own rows only" for any signed-in account, exactly as
-- before 008. The invitation list is deleted with it (export it first if you want to keep it:
--   select * from public.member_invites order by invited_at;).
-- All or nothing: one transaction. Runs only on the TEST project, and safely when there is nothing to undo.
begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

do $guard$
begin
  if to_regclass('public.profiles') is not null and to_regclass('public.habits') is null then
    raise exception 'This looks like the PRODUCTION database (it has profiles but no Habits). Stopped: nothing was changed. Run this only on the staging project.';
  end if;
  if to_regclass('public.habits') is null or to_regclass('public.habit_testers') is null then
    raise exception 'This is not the set-up test project (no Habits tables). Stopped: nothing was changed.';
  end if;
  if to_regclass('public.member_invites') is null then
    raise notice '008 is not applied here: nothing to undo (any leftover pieces are still cleared below).';
  end if;
end $guard$;

do $$
declare t text;
begin
  foreach t in array array['profiles', 'weight_log', 'saved_results', 'body_measurements', 'progress_photo_sessions', 'progress_photos'] loop
    if to_regclass('public.' || t) is not null then execute format('drop policy if exists "members only" on public.%I', t); end if;
  end loop;
  if to_regclass('storage.objects') is not null then execute 'drop policy if exists "progress-photos: members only" on storage.objects'; end if;
end $$;
drop function if exists public.member_access_status(text);
drop function if exists public.member_invite(text, text);
drop function if exists public.member_revoke(text);
drop function if exists public.member_me();
drop function if exists public.is_member();
drop table if exists public.member_invites;

commit;

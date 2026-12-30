-- Supabase's platform can add public.rls_auto_enable() (its "enable RLS on new tables" event-trigger function) with
-- the default EXECUTE grant to PUBLIC, which verify_production.sql flags: anon and authenticated may call only the
-- listed client functions. Revoke it where it exists; a no-op where it doesn't (local, CI). If a platform update
-- grants it again, verify flags it again and the fix is the same revoke (docs/ops.md).
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;

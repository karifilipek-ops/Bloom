-- bodymath.io Habits, file 6: habit_me() tells a signed-in account Habits is not open to whether Habits data is still
-- stored for it, so the account page can say so before deleting the account (Profile P7).
-- * habit_me(): the same function as in 20261220000600_habits.sql, word for word, except the no-access answer, which
--   adds has_data: true when any Habits table holds a row with the caller's own user id (habits, habit_settings,
--   habit_revisions, habit_entries, habit_week_pauses, habit_receipts, habit_devices, habit_dispatch, habit_rate_hits,
--   habit_xp_accounts, habit_xp_awards, habit_xp_weeks, habit_xp_rewards; habit_testers is the access list, not data).
--   Only auth.uid() is ever looked up, so no caller learns anything about another account. Signed out: unchanged.
-- * Last: a copy of the closing grants block of 20261220000900_habits_ops.sql (habit_me keeps its grants).
-- Safe to run more than once. Rollback: supabase/rollback/habits_down.sql removes every habit_ function.

-- What the page asks first. Never raises: a signed-out visitor learns only that it has no access (and the mode, which
-- habit_status tells anyone); an account Habits isn't open to also learns whether its own Habits data is still stored
-- (has_data). 'tester' is the old name of 'access' (one release). log_max is the latest local date that may be logged
-- (habit_log_max_for: today, or earlier for 26 hours after a time zone change), tz_locked_until when the time zone may
-- change again (null when it may change now).
create or replace function public.habit_me() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u uuid := auth.uid(); s public.habit_settings; c public.habit_config; ok boolean; today date;
begin
  select * into c from public.habit_config;
  if u is null then
    return jsonb_build_object('signed_in', false, 'access', false, 'tester', false, 'mode', coalesce(c.mode, 'off'));
  end if;
  ok := public.habit_access_ok_id(u);
  if not ok then
    return jsonb_build_object('signed_in', true, 'access', false, 'tester', false, 'mode', coalesce(c.mode, 'off'),
      'has_data', exists (select 1 from public.habits where user_id = u)
        or exists (select 1 from public.habit_settings where user_id = u)
        or exists (select 1 from public.habit_revisions where user_id = u)
        or exists (select 1 from public.habit_entries where user_id = u)
        or exists (select 1 from public.habit_week_pauses where user_id = u)
        or exists (select 1 from public.habit_receipts where user_id = u)
        or exists (select 1 from public.habit_devices where user_id = u)
        or exists (select 1 from public.habit_dispatch where user_id = u)
        or exists (select 1 from public.habit_rate_hits where user_id = u)
        or exists (select 1 from public.habit_xp_accounts where user_id = u)
        or exists (select 1 from public.habit_xp_awards where user_id = u)
        or exists (select 1 from public.habit_xp_weeks where user_id = u)
        or exists (select 1 from public.habit_xp_rewards where user_id = u));
  end if;
  select * into s from public.habit_settings where user_id = u;
  today := case when s.user_id is null then null else (now() at time zone s.time_zone)::date end;
  return jsonb_build_object('signed_in', true, 'access', true, 'tester', true, 'mode', c.mode,
    'push_enabled', coalesce(c.push_enabled, false),
    'rewards_enabled', exists (select 1 from pg_trigger where tgname = 'weight_log_xp' and not tgisinternal),
    'settings', case when s.user_id is null then null else jsonb_build_object(
      'time_zone', s.time_zone, 'reminders_paused', s.reminders_paused, 'show_names', s.show_names) end,
    'today', today,
    'log_max', case when s.user_id is null then null else public.habit_log_max_for(u) end,
    'tz_locked_until', case when s.tz_changed_at > now() - interval '12 hours' then s.tz_changed_at + interval '12 hours' end);
end $$;

-- =============================================================================================================
-- Closing grants: the LAST block of the last Habits file. Any later Habits migration ends with a copy of it.
-- Every public habit_ function and public.is_member_id(uuid): closed to public, anon and authenticated, open to
-- service_role. Then anon gets exactly habit_status(), and authenticated exactly the client list below. A listed
-- function that doesn't exist stops the migration (a renamed function can't silently lose its grant).
-- =============================================================================================================
do $grants$
declare
  f text;
  anon_list text[] := array['public.habit_status()'];
  -- BEGIN client_functions
  client_list text[] := array[
    'public.habit_status()',
    'public.habit_am_i_tester()',
    'public.habit_access_ok()',
    'public.habit_me()',
    'public.habit_save_settings(text, boolean, boolean)',
    'public.habit_create(jsonb)',
    'public.habit_update(uuid, jsonb, integer)',
    'public.habit_archive(uuid)',
    'public.habit_delete(uuid)',
    'public.habit_unarchive(uuid)',
    'public.habit_lifetime_stats(date)',
    'public.habit_set_done(uuid, date, boolean, integer)',
    'public.habit_add_amount(uuid, date, integer, uuid)',
    'public.habit_set_amount(uuid, date, integer, integer)',
    'public.habit_set_skip(uuid, date, boolean)',
    'public.habit_set_week_pause(uuid, date, boolean)',
    'public.habit_device_status(uuid, text)',
    'public.habit_valid_tz(text)',
    'public.habit_xp_state()',
    'public.habit_set_xp_goal(uuid)'];
  -- END client_functions
begin
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and (p.proname like 'habit\_%' or p.oid = 'public.is_member_id(uuid)'::regprocedure) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  foreach f in array anon_list loop
    if to_regprocedure(f) is null then raise exception 'closing grants: % does not exist', f; end if;
    execute format('grant execute on function %s to anon', f);
  end loop;
  foreach f in array client_list loop
    if to_regprocedure(f) is null then raise exception 'closing grants: % does not exist', f; end if;
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $grants$;

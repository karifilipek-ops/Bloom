-- Bodymath Habits: remove what seed_1500.sql added to ONE test account on the STAGING (test) project: its five
-- seeded "Seed · …" habits (matched by the seed's fingerprint, not by name alone) with their check-ins, and the XP
-- they earned (the account's XP is recalculated, as Delete habit does).
-- Nothing else of that account, and nothing of any other account, is touched. Not part of setup-all.sql and never
-- run on production.
--
-- How: change the email on the line marked EDIT below (the same one you seeded), paste the whole file into the staging
-- SQL Editor and press Run. Safe to run again: with nothing left to remove it changes nothing.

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

do $cleanup$
declare
  v_email text := 'you@example.com';  -- EDIT: the test account's email (the only parameter)
  names text[] := array['Seed · Walk', 'Seed · Water', 'Seed · Stretch', 'Seed · Read', 'Seed · Sleep'];
  u uuid; ids uuid[]; dts date[]; wks date[]; d date;
begin
  if coalesce((select name from bm_private.environment), 'unknown') <> 'staging' then
    raise exception 'STAGING ONLY: this database is not marked staging. Nothing changed.';
  end if;
  if lower(btrim(v_email)) = 'you@example.com' then
    raise exception 'The email is still the placeholder you@example.com: change the line marked EDIT to the test account''s email. Nothing changed.';
  end if;
  begin
    select id into strict u from auth.users where lower(email) = lower(btrim(v_email));
  exception
    when no_data_found then
      raise exception 'No account with the email "%": change the line marked EDIT. Nothing changed.', v_email;
    when too_many_rows then
      raise exception 'More than one account has the email "%" (ignoring case): clean up one account by hand instead. Nothing changed.', v_email;
  end;
  perform public.habit_xp_lock(u);
  -- the seeded set's fingerprint (the same test as seed_1500.sql): the five exact names, binary and daily, all five
  -- created in the seed's single transaction (one created_at). Hand-made habits, even one named "Seed · Walk", stay.
  select array_agg(h.id) into ids from public.habits h
   where h.user_id = u and h.name = any (names) and h.kind = 'binary' and h.cadence = 'daily'
     and h.created_at in (select created_at from public.habits
                           where user_id = u and name = any (names) and kind = 'binary' and cadence = 'daily'
                           group by created_at having count(*) = 5 and count(distinct name) = 5);
  if ids is null then
    raise notice 'Nothing to remove: % has no seeded "Seed · " habits.', v_email;
    return;
  end if;
  -- as habit_delete does: read the dates they earned XP on and the weeks they were the goal for, remove them, then
  -- recalculate those dates and weeks (another habit done that day can take a freed slot)
  select coalesce(array_agg(distinct local_date), '{}') into dts from public.habit_xp_awards where habit_id = any (ids);
  select coalesce(array_agg(week_start), '{}') into wks from public.habit_xp_weeks where user_id = u and goal_habit = any (ids);
  delete from public.habit_xp_weeks where user_id = u and goal_habit = any (ids);
  delete from public.habits where user_id = u and id = any (ids);
  foreach d in array dts loop perform public.habit_xp_sync(u, d); end loop;
  foreach d in array wks loop perform public.habit_xp_sync(u, d); end loop;
  raise notice 'Removed % seeded "Seed · " habits and their check-ins for %.', cardinality(ids), v_email;
end $cleanup$;

-- Bodymath Habits: seed 1,500 check-ins into ONE test account on the STAGING (test) project, for the Progress check
-- (5 daily habits × 300 days, the 300 days before today in the account's time zone; today is left open). Not part of
-- setup-all.sql and never run on production. Remove the seeded habits afterwards with cleanup_1500.sql.
--
-- How: sign in to Habits on the test site once with the test account (so it has a time zone), change the email on the
-- line marked EDIT below, paste the whole file into the staging SQL Editor and press Run.
-- The seeded set has one fingerprint: the five names below, each a daily done/not-done habit, all five created in this
-- script's single transaction (the same created_at). cleanup_1500.sql removes exactly that set, for that account only;
-- a habit the account made by hand ("Seed · Mine", or its own "Seed · Walk") is never part of it.
-- Running it again while the set exists refuses (ALREADY SEEDED) and changes nothing.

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

do $seed$
declare
  v_email text := 'you@example.com';  -- EDIT: the test account's email (the only parameter)
  names text[] := array['Seed · Walk', 'Seed · Water', 'Seed · Stretch', 'Seed · Read', 'Seed · Sleep'];
  colors text[] := array['lavender', 'mint', 'peach', 'sky', 'sand'];
  u uuid; today date; first_day date; base int; hid uuid;
begin
  -- the same check again, so nothing below can run if the guard above was skipped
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
      raise exception 'More than one account has the email "%" (ignoring case): seed one account by hand instead. Nothing changed.', v_email;
  end;
  -- the seeded set's fingerprint (the same test as cleanup_1500.sql): the five names, binary and daily, created together
  if exists (select 1 from public.habits
              where user_id = u and name = any (names) and kind = 'binary' and cadence = 'daily'
              group by created_at having count(*) = 5 and count(distinct name) = 5) then
    raise exception 'ALREADY SEEDED: this account already has the seeded "Seed · " habits. Run cleanup_1500.sql first. Nothing changed.';
  end if;
  if not exists (select 1 from public.habit_settings where user_id = u) then
    raise exception 'No time zone for this account yet: open Habits on the test site once, signed in as it. Nothing changed.';
  end if;
  if (select count(*) from public.habits where user_id = u and archived_at is null) > 25
     or (select count(*) from public.habits where user_id = u) > 95 then
    raise exception 'Not enough room for 5 more habits (30 active, 100 in all). Nothing changed.';
  end if;

  perform public.habit_xp_lock(u);
  today := public.habit_today_for(u);
  first_day := today - 300;
  select coalesce(max(sort_order) + 1, 0) into base from public.habits where user_id = u;
  for i in 1 .. 5 loop
    insert into public.habits (user_id, name, icon, color, kind, cadence, start_date, sort_order)
    values (u, names[i], 'check', colors[i], 'binary', 'daily', first_day, base + i - 1)
    returning id into hid;
    insert into public.habit_revisions (habit_id, user_id, effective_from, target, days) values (hid, u, first_day, 1, 127);
    insert into public.habit_entries (habit_id, user_id, local_date, value)
    select hid, u, d::date, 1 from generate_series(first_day, today - 1, interval '1 day') g(d);
  end loop;
  raise notice 'Seeded 5 habits × 300 days = % check-ins for % (% to %).',
    (select count(*) from public.habit_entries e join public.habits h on h.id = e.habit_id where h.user_id = u and h.name = any (names) and h.created_at = now()),
    v_email, first_day, today - 1;
end $seed$;

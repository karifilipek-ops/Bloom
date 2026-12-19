-- Bodymath, STAGING ONLY: 1,200 daily test weigh-ins for ONE empty throwaway test account, ending today, to check on
-- the real staging project that the Weight tab, Profile and Progress photos read past Supabase's 1,000-row cap.
--
-- How to run (SQL Editor of the STAGING project):
--   1. On the line marked EMAIL below, put the throwaway account's sign-in email.
--   2. On the line marked TODAY, leave null to end on today's date in UTC. If your own date is different from UTC's
--      right now (late evening in the Americas, early morning in Asia/Australia), put your date there instead, for
--      example  date '2026-12-19'  so the last seeded weigh-in is your today.
--   3. Run the whole file. It refuses an unknown email, an account that already has weigh-ins it didn't make, and
--      any project not marked staging. Rows it adds carry the note 'seed-1200'.
-- Then: the Weight tab says "logged today", the logbook starts today, and a progress photo taken today shows a
-- trend weight. Undo (also staging only): the commented block at the end. It removes these weigh-ins and the Habits
-- XP they earned, so the account is left as it was.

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
  v_email text := 'replace-with-the-test-account@example.com';   -- EMAIL: the test account's sign-in email
  v_uid uuid;
  v_local_today date := null;   -- TODAY: your local date, e.g. date '2026-12-19'; leave null for today in UTC
  v_today date;
  v_n int;
begin
  v_today := coalesce(v_local_today, (now() at time zone 'utc')::date);
  select id into v_uid from auth.users where lower(email) = lower(btrim(v_email));
  if v_uid is null then
    raise exception 'No account with the email %: change the EMAIL line first. Nothing changed.', v_email;
  end if;
  if exists (select 1 from public.weight_log where user_id = v_uid and coalesce(note, '') <> 'seed-1200') then
    raise exception 'This account already has its own weigh-ins: use an empty test account. Nothing changed.';
  end if;
  insert into public.weight_log (user_id, logged_on, weight, unit, note, tags)
  select v_uid, v_today - k, round((200 - 20.0 * (1199 - k) / 1199 + sin(k) * 0.8)::numeric, 1), 'lb', 'seed-1200', '{}'
    from generate_series(0, 1199) k
  on conflict (user_id, logged_on) do nothing;
  select count(*) into v_n from public.weight_log where user_id = v_uid and note = 'seed-1200';
  raise notice 'seed-1200: % test weigh-ins for % (% to %)', v_n, v_email, v_today - 1199, v_today;
end $seed$;

-- Undo (staging only): put the same email on the line marked UNDO-EMAIL, then select the lines from "do $undo$" to
-- the last "end $undo$;", remove the leading "-- " (Cmd+/ or Ctrl+/ in the SQL Editor) and run them. It removes the
-- Habits XP these weigh-ins earned first, then exactly the rows this file added for that account.
-- do $undo$
-- declare
--   v_email text := 'replace-with-the-test-account@example.com';   -- UNDO-EMAIL: the same email as above
--   v_uid uuid;
-- begin
--   select id into v_uid from auth.users where lower(email) = lower(btrim(v_email));
--   if v_uid is null then raise exception 'No account with the email %. Nothing changed.', v_email; end if;
--   if to_regclass('public.habit_xp_rewards') is not null then
--     delete from public.habit_xp_rewards r
--      where r.user_id = v_uid and r.kind = 'weight'
--        and r.source_id in (select w.id from public.weight_log w where w.user_id = v_uid and w.note = 'seed-1200');
--   end if;
--   delete from public.weight_log where user_id = v_uid and note = 'seed-1200';
-- end $undo$;

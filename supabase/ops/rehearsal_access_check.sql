-- bodymath.io: rehearsal access check (launch runbook Phase 2; tools/rehearse.sh runs it after the migrations).
-- NEVER on production or staging: it creates two throwaway accounts. Everything happens in one transaction that ends
-- with a rollback, so nothing it creates is left behind, even when a check fails.
--
-- What it proves on the migrated, production-shaped rehearsal database:
--   1. Track A switches: habit_config has one row, mode 'off', push_enabled false.
--   2. anon has no select, insert, update or delete privilege on any table or view in public, and a real select as
--      anon on profiles and weight_log is denied (42501).
--   3. authenticated with account A's JWT claims sees only A's rows (profiles, health_consents, weight_log), cannot
--      change or delete B's rows (0 rows), and cannot add a row in B's name (denied).
-- The last line it prints is "ACCESS CHECK OK"; any failure stops it with "ACCESS CHECK FAILED: ...".
\set ON_ERROR_STOP 1
begin;
set local client_min_messages = warning;
select set_config('rh.a', gen_random_uuid()::text, true), set_config('rh.b', gen_random_uuid()::text, true) \g /dev/null

-- 1 and the seed, as the database owner (no JWT claims, so the health-consent trigger does not apply)
do $c1$
declare a uuid := current_setting('rh.a')::uuid; b uuid := current_setting('rh.b')::uuid; t text;
begin
  if (select count(*) from public.habit_config) <> 1 or (select mode from public.habit_config) <> 'off'
     or (select push_enabled from public.habit_config) then
    raise exception 'ACCESS CHECK FAILED: habit_config is not one row with mode off and push off (Track A)';
  end if;
  for t in select format('%I.%I', n.nspname, c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm') loop
    if has_table_privilege('anon', t, 'select, insert, update, delete') then
      raise exception 'ACCESS CHECK FAILED: anon has a privilege on %', t;
    end if;
  end loop;
  insert into auth.users (id, email) values (a, 'rehearsal-a-' || a || '@example.invalid'), (b, 'rehearsal-b-' || b || '@example.invalid');
  insert into public.profiles (user_id, display_name) values (a, 'Rehearsal A'), (b, 'Rehearsal B');
  insert into public.health_consents (user_id, version) values (a, 'rehearsal'), (b, 'rehearsal');
  insert into public.weight_log (user_id, logged_on, weight, unit) values (a, current_date, 180.0, 'lb'), (b, current_date, 150.0, 'lb');
end $c1$;

-- 2: a real select as anon
set local role anon;
do $c2$
declare t text;
begin
  foreach t in array array['public.profiles', 'public.weight_log'] loop
    begin
      execute 'select 1 from ' || t || ' limit 1';
      raise exception 'ACCESS CHECK FAILED: anon could select from %', t;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $c2$;
reset role;

-- 3: authenticated as account A
set local role authenticated;
select set_config('request.jwt.claim.sub', current_setting('rh.a'), true),
       set_config('request.jwt.claim.role', 'authenticated', true),
       set_config('request.jwt.claims', json_build_object('sub', current_setting('rh.a'), 'role', 'authenticated')::text, true) \g /dev/null
do $c3$
declare a uuid := current_setting('rh.a')::uuid; b uuid := current_setting('rh.b')::uuid; n bigint;
begin
  if (select count(*) from public.profiles) <> 1 or (select user_id from public.profiles) <> a then
    raise exception 'ACCESS CHECK FAILED: account A does not see exactly its own profile';
  end if;
  if (select count(*) from public.health_consents) <> 1 or exists (select 1 from public.health_consents where user_id <> a) then
    raise exception 'ACCESS CHECK FAILED: account A sees another account''s health consent';
  end if;
  if exists (select 1 from public.weight_log where user_id <> a) or (select count(*) from public.weight_log where user_id = a) <> 1 then
    raise exception 'ACCESS CHECK FAILED: account A does not see exactly its own weigh-ins';
  end if;
  update public.weight_log set weight = 1.0 where user_id = b; get diagnostics n = row_count;
  if n <> 0 then raise exception 'ACCESS CHECK FAILED: account A changed account B''s weigh-in'; end if;
  delete from public.profiles where user_id = b; get diagnostics n = row_count;
  if n <> 0 then raise exception 'ACCESS CHECK FAILED: account A deleted account B''s profile'; end if;
  begin
    insert into public.weight_log (user_id, logged_on, weight, unit) values (b, current_date - 1, 160.0, 'lb');
    raise exception 'ACCESS CHECK FAILED: account A added a weigh-in in account B''s name';
  exception when insufficient_privilege then null;
  end;
end $c3$;
reset role;

select 'ACCESS CHECK OK';
rollback;

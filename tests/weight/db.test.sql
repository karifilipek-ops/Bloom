-- The weight log in the database: the future-date guard (supabase/migrations/20261219000000_weight_log_guards.sql),
-- its date bounds, row-level security between two accounts, and account deletion. Run by tests/weight/db.test.js
-- on a throwaway LOCAL Postgres database built as one of the two schema shapes (tests/lib/schema-shapes.js).
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create table t_results (n serial, ok boolean, msg text);
grant all on t_results to authenticated, anon, service_role;
grant usage, select on sequence t_results_n_seq to authenticated, anon, service_role;
create function t_ok(c boolean, m text) returns void language sql as $$ insert into t_results (ok, msg) values (coalesce(c, false), m) $$;
-- runs q and expects it to fail with errcode code (and, when given, hint): records the result either way
create function t_err(q text, m text, code text, want_hint text default null) returns void language plpgsql as $$
declare st text; h text; msg text;
begin
  execute q;
  perform t_ok(false, m || ' (no error)');
exception when others then
  get stacked diagnostics st = returned_sqlstate, h = pg_exception_hint, msg = message_text;
  perform t_ok(st = code and (want_hint is null or h = want_hint), m || ' [' || st || coalesce(' hint ' || nullif(h, ''), '') || ': ' || msg || ']');
end $$;
-- runs q, which must succeed; returns the number of rows it touched
create function t_rows(q text) returns bigint language plpgsql as $$ declare n bigint; begin execute q; get diagnostics n = row_count; return n; end $$;
grant execute on function t_ok(boolean, text), t_err(text, text, text, text), t_rows(text) to authenticated, anon, service_role;
create function as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false); end $$;
grant execute on function as_user(uuid) to authenticated, anon, service_role;
-- health consent for a test user, once the consent migration (X6) exists; before that there is nothing to record
create function t_consent(u uuid) returns void language plpgsql as $$
begin
  if to_regclass('public.health_consents') is not null then
    execute 'insert into public.health_consents (user_id) values ($1) on conflict do nothing' using u;
  end if;
  if to_regclass('public.photo_consents') is not null then
    execute 'insert into public.photo_consents (user_id, version) values ($1, ''test'') on conflict do nothing' using u;   -- version is required (the client writes BMLegal.POLICY_VERSION)
  end if;
end $$;

insert into auth.users (id, email, email_confirmed_at) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', 'weigher-a@example.test', now()),
  ('bbbbbbbb-0000-0000-0000-00000000000b', 'weigher-b@example.test', now());
-- the staging shape admits invited members only (the overlay's "members only" rule); production admits everyone
do $$ begin
  if to_regprocedure('public.member_invite(text,text)') is not null then
    perform public.member_invite('weigher-a@example.test'); perform public.member_invite('weigher-b@example.test');
  end if;
end $$;
select t_consent('aaaaaaaa-0000-0000-0000-00000000000a');
select t_consent('bbbbbbbb-0000-0000-0000-00000000000b');

-- ===== exactly one date trigger =====
-- a date guard is a BEFORE row trigger; AFTER triggers that only read logged_on (Habits' weight_log_xp) don't count
select t_ok((select array_agg(t.tgname::text order by t.tgname) from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'public.weight_log'::regclass and not t.tgisinternal and t.tgtype & 2 = 2 and p.prosrc ilike '%logged_on%') = array['weight_log_date_guard'],
  'weight_log has exactly one BEFORE trigger whose function mentions logged_on: weight_log_date_guard');
select t_ok((select count(*) from pg_trigger t where t.tgrelid = 'public.weight_log'::regclass and t.tgname = 'weight_log_date_guard'
  and t.tgtype & 2 = 2 and t.tgtype & 4 = 4 and t.tgtype & 16 = 16 and t.tgtype & 1 = 1) = 1,
  'weight_log_date_guard fires BEFORE INSERT OR UPDATE, FOR EACH ROW');
select t_ok((select prosecdef = false and proconfig @> array['search_path=""'] from pg_proc where oid = 'public.weight_log_date_guard()'::regprocedure),
  'the guard function is not security definer and pins search_path to empty');

-- ===== as member A: the date bounds =====
set role authenticated; select as_user('aaaaaaaa-0000-0000-0000-00000000000a');
select t_ok(t_rows($q$ insert into public.weight_log (user_id, logged_on, weight, unit)
  select 'aaaaaaaa-0000-0000-0000-00000000000a', (now() at time zone 'utc')::date - k, 180 + k / 10.0, 'lb' from generate_series(0, 1199) k $q$) = 1200,
  'member A: 1,200 daily weigh-ins ending today (UTC) are accepted');
select t_ok(t_rows($q$ insert into public.weight_log (user_id, logged_on, weight, unit) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', (now() at time zone 'utc')::date + 1, 181, 'lb') $q$) = 1,
  'tomorrow (UTC today + 1) is accepted: a time zone ahead of UTC is already there');
select t_err($q$ insert into public.weight_log (user_id, logged_on, weight, unit) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', (now() at time zone 'utc')::date + 2, 181, 'lb') $q$,
  'UTC today + 2 is refused with 23514 and hint logged_on_future', '23514', 'logged_on_future');
select t_err($q$ insert into public.weight_log (user_id, logged_on, weight, unit) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', date '2099-01-01', 181, 'lb') $q$,
  '2099-01-01 is refused (logged_on_future)', '23514', 'logged_on_future');
select t_err($q$ update public.weight_log set logged_on = (now() at time zone 'utc')::date + 30
  where logged_on = (now() at time zone 'utc')::date - 5 $q$,
  'moving a weigh-in into the future is refused too (logged_on_future)', '23514', 'logged_on_future');
select t_err($q$ insert into public.weight_log (user_id, logged_on, weight, unit) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', (now() at time zone 'utc')::date + 3, 181, 'lb') on conflict (user_id, logged_on) do update set weight = excluded.weight $q$,
  'an upsert into the future is refused (logged_on_future)', '23514', 'logged_on_future');
select t_err($q$ insert into public.weight_log (user_id, logged_on, weight, unit) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', date '1999-12-31', 181, 'lb') $q$,
  '1999-12-31 is refused by the table''s lower bound (23514, no future hint)', '23514', '');
select t_err($q$ insert into public.weight_log (user_id, logged_on, weight, unit) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', date '2001-01-01', 181, 'lb'),
  ('aaaaaaaa-0000-0000-0000-00000000000a', '2026-04-31', 181, 'lb') $q$,
  'a batch containing 2026-04-31 is refused as an impossible date (22008), not as a future one', '22008');
select t_ok((select count(*) from public.weight_log where logged_on in (date '2001-01-01', date '1999-12-31')
  or logged_on > (now() at time zone 'utc')::date + 1) = 0, 'no refused row was saved, not even the valid row of the refused batch');
select t_ok((select count(*) from public.weight_log) = 1201, 'member A sees exactly its own 1,201 weigh-ins');

-- ===== member B: row-level security =====
select as_user('bbbbbbbb-0000-0000-0000-00000000000b');
select t_ok(t_rows($q$ insert into public.weight_log (user_id, logged_on, weight, unit) values
  ('bbbbbbbb-0000-0000-0000-00000000000b', (now() at time zone 'utc')::date, 150, 'kg'),
  ('bbbbbbbb-0000-0000-0000-00000000000b', (now() at time zone 'utc')::date - 1, 150.4, 'kg') $q$) = 2, 'member B saves two weigh-ins');
select t_ok((select count(*) from public.weight_log) = 2, 'member B sees only its own 2 weigh-ins, none of A''s');
select t_ok(t_rows($q$ select * from public.weight_log where user_id = 'aaaaaaaa-0000-0000-0000-00000000000a' $q$) = 0, 'member B: selecting A''s rows returns 0 rows');
select t_ok(t_rows($q$ update public.weight_log set weight = 1 where user_id = 'aaaaaaaa-0000-0000-0000-00000000000a' $q$) = 0, 'member B: updating A''s rows changes 0 rows');
select t_ok(t_rows($q$ delete from public.weight_log where user_id = 'aaaaaaaa-0000-0000-0000-00000000000a' $q$) = 0, 'member B: deleting A''s rows removes 0 rows');
select t_err($q$ insert into public.weight_log (user_id, logged_on, weight, unit) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', date '2010-01-01', 1, 'lb') $q$, 'member B: inserting a row for A is refused by row-level security', '42501');
set role anon; select as_user(null);
select t_err($q$ select count(*) from public.weight_log $q$, 'signed out: the weight log can''t be read', '42501');
set role authenticated;

-- ===== account deletion removes only that account's weigh-ins =====
select as_user('aaaaaaaa-0000-0000-0000-00000000000a');
select public.delete_my_account();
reset role;
select t_ok((select count(*) from public.weight_log where user_id = 'aaaaaaaa-0000-0000-0000-00000000000a') = 0
  and (select count(*) from auth.users where id = 'aaaaaaaa-0000-0000-0000-00000000000a') = 0, 'delete_my_account() as A removes A and all of A''s weigh-ins');
select t_ok((select count(*) from public.weight_log where user_id = 'bbbbbbbb-0000-0000-0000-00000000000b') = 2, 'B''s weigh-ins are untouched');

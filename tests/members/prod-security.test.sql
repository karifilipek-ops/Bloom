-- Database security on the PRODUCTION shape (tests/habits/supabase-stub.sql, then supabase/migrations/* sorted), on a
-- throwaway LOCAL Postgres database. Run by tests/members/prod.test.js; never against a Supabase project.
-- Covers: every write verb between two accounts and from signed-out visitors (reads: X5's migrations test), the
-- saved_results limits (20261218000000_limits.sql) and the display_name characters rule.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create table t_results (n serial, ok boolean, msg text);
grant all on t_results to authenticated, anon, service_role;
grant usage, select on sequence t_results_n_seq to authenticated, anon, service_role;
create function t_ok(c boolean, m text) returns void language sql as $$ insert into t_results (ok, msg) values (coalesce(c, false), m) $$;
-- runs q, expects an error whose SQLSTATE is state (null: any) and whose message matches pattern (null: any)
create function t_err(q text, m text, pattern text default null, state text default null) returns void language plpgsql as $$
begin execute q; perform t_ok(false, m || ' (no error)');
exception when others then perform t_ok((pattern is null or sqlerrm ~* pattern) and (state is null or sqlstate = state), m || ' [' || sqlstate || ' ' || sqlerrm || ']'); end $$;
-- runs q, returns how many rows it changed
create function t_rows(q text) returns bigint language plpgsql as $$ declare n bigint; begin execute q; get diagnostics n = row_count; return n; end $$;
-- runs q, expects no error
create function t_no_err(q text, m text) returns void language plpgsql as $$
begin execute q; perform t_ok(true, m);
exception when others then perform t_ok(false, m || ' [' || sqlstate || ' ' || sqlerrm || ']'); end $$;
create function t_count(q text) returns bigint language plpgsql as $$ declare n bigint; begin execute 'select count(*) from (' || q || ') x' into n; return n; end $$;
grant execute on function t_ok(boolean, text), t_err(text, text, text, text), t_rows(text), t_no_err(text, text), t_count(text) to authenticated, anon, service_role;
create function as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false); end $$;
grant execute on function as_user(uuid) to authenticated, anon, service_role;
-- health consent (CONTRACTS C9): once the consent migration is in the build, every account that writes health rows
-- gets a consent record first. Until then this does nothing.
create function t_consent(u uuid) returns void language plpgsql as $$
begin
  if to_regclass('public.health_consents') is not null then
    execute 'insert into public.health_consents (user_id) values ($1) on conflict do nothing' using u;
  end if;
  if to_regclass('public.photo_consents') is not null then
    execute 'insert into public.photo_consents (user_id, version) values ($1, ''test'') on conflict do nothing' using u;
  end if;
end $$;

insert into auth.users (id, email, email_confirmed_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'a@example.test', now()),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'b@example.test', now()),
  ('cccccccc-0000-0000-0000-000000000003', 'c@example.test', now());
select t_consent('aaaaaaaa-0000-0000-0000-000000000001'), t_consent('bbbbbbbb-0000-0000-0000-000000000002'), t_consent('cccccccc-0000-0000-0000-000000000003');

-- ===== A writes its own rows =====
set role authenticated; select as_user('aaaaaaaa-0000-0000-0000-000000000001');
insert into profiles (user_id, display_name) values ('aaaaaaaa-0000-0000-0000-000000000001', 'A');
insert into weight_log (user_id, logged_on, weight, unit, note) values ('aaaaaaaa-0000-0000-0000-000000000001', current_date, 200.0, 'lb', 'A note');
insert into saved_results (user_id, calculator, inputs, results, client_id) values ('aaaaaaaa-0000-0000-0000-000000000001', 'tdee', '{}', '{"r_tdee":"2,000"}', 'a0000000-0000-0000-0000-0000000000a1');

-- ===== B against A's rows: every write verb affects nothing or is refused =====
select as_user('bbbbbbbb-0000-0000-0000-000000000002');
select t_err($q$ insert into profiles (user_id, display_name) values ('aaaaaaaa-0000-0000-0000-000000000001', 'B was here') $q$, 'profiles insert: B cannot create a row for A', 'row-level security', '42501');
select t_ok(t_rows($q$ update profiles set display_name = 'B was here' where user_id = 'aaaaaaaa-0000-0000-0000-000000000001' $q$) = 0, 'profiles update: B changes 0 of A''s rows');
select t_ok(t_rows($q$ delete from profiles where user_id = 'aaaaaaaa-0000-0000-0000-000000000001' $q$) = 0, 'profiles delete: B deletes 0 of A''s rows');
select t_err($q$ insert into weight_log (user_id, logged_on, weight, unit) values ('aaaaaaaa-0000-0000-0000-000000000001', current_date - 1, 1, 'lb') $q$, 'weight_log insert: B cannot write into A''s log', 'row-level security', '42501');
select t_ok(t_rows($q$ update weight_log set weight = 1, note = 'B' where user_id = 'aaaaaaaa-0000-0000-0000-000000000001' $q$) = 0, 'weight_log update: B changes 0 of A''s rows');
select t_ok(t_rows($q$ delete from weight_log where user_id = 'aaaaaaaa-0000-0000-0000-000000000001' $q$) = 0, 'weight_log delete: B deletes 0 of A''s rows');
select t_err($q$ insert into weight_log (user_id, logged_on, weight, unit) values ('aaaaaaaa-0000-0000-0000-000000000001', current_date, 1, 'lb') on conflict (user_id, logged_on) do update set weight = excluded.weight $q$, 'weight_log upsert: B cannot overwrite A''s day', 'row-level security', '42501');
select t_err($q$ insert into saved_results (user_id, calculator, inputs, results, client_id) values ('aaaaaaaa-0000-0000-0000-000000000001', 'tdee', '{}', '{}', 'b0000000-0000-0000-0000-0000000000f1') $q$, 'saved_results insert: B cannot save into A''s results', 'row-level security', '42501');
select t_err($q$ update saved_results set results = '{}' where user_id = 'aaaaaaaa-0000-0000-0000-000000000001' $q$, 'saved_results update: refused for every signed-in user (saves are snapshots)', 'permission denied', '42501');
select t_ok(t_rows($q$ delete from saved_results where user_id = 'aaaaaaaa-0000-0000-0000-000000000001' $q$) = 0, 'saved_results delete: B deletes 0 of A''s rows');
reset role;
select t_ok((select display_name from profiles where user_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 'A'
  and (select weight from weight_log where user_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 200.0
  and (select note from weight_log where user_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 'A note'
  and (select count(*) from saved_results where user_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 1
  and (select results->>'r_tdee' from saved_results where user_id = 'aaaaaaaa-0000-0000-0000-000000000001') = '2,000',
  'A''s rows are exactly as A wrote them');

-- ===== signed out: every verb on every member table is refused =====
set role anon; select as_user(null);
select t_err($q$ insert into profiles (user_id, display_name) values ('aaaaaaaa-0000-0000-0000-000000000001', 'x') $q$, 'anon: profiles insert denied', 'permission denied', '42501');
select t_err($q$ update profiles set display_name = 'x' $q$, 'anon: profiles update denied', 'permission denied', '42501');
select t_err($q$ delete from profiles $q$, 'anon: profiles delete denied', 'permission denied', '42501');
select t_err($q$ insert into weight_log (user_id, logged_on, weight, unit) values ('aaaaaaaa-0000-0000-0000-000000000001', current_date - 3, 1, 'lb') $q$, 'anon: weight_log insert denied', 'permission denied', '42501');
select t_err($q$ update weight_log set weight = 1 $q$, 'anon: weight_log update denied', 'permission denied', '42501');
select t_err($q$ delete from weight_log $q$, 'anon: weight_log delete denied', 'permission denied', '42501');
select t_err($q$ insert into saved_results (user_id, calculator, client_id) values ('aaaaaaaa-0000-0000-0000-000000000001', 'tdee', gen_random_uuid()) $q$, 'anon: saved_results insert denied', 'permission denied', '42501');
select t_err($q$ update saved_results set results = '{}' $q$, 'anon: saved_results update denied', 'permission denied', '42501');
select t_err($q$ delete from saved_results $q$, 'anon: saved_results delete denied', 'permission denied', '42501');
select t_err($q$ select delete_my_account() $q$, 'anon: cannot call delete_my_account', 'permission denied', '42501');
reset role;

-- ===== saved_results: calculated_at bound =====
set role authenticated; select as_user('bbbbbbbb-0000-0000-0000-000000000002');
select t_err($q$ insert into saved_results (calculator, client_id, calculated_at) values ('tdee', gen_random_uuid(), now() + interval '2 days') $q$, 'calculated_at two days ahead: refused (calculated_at_future)', '^calculated_at_future$', 'P0001');
select t_no_err($q$ insert into saved_results (calculator, client_id, calculated_at) values ('tdee', 'b0000000-0000-0000-0000-0000000000b1', now() + interval '1 hour') $q$, 'calculated_at an hour ahead (a clock running fast): accepted');
select t_no_err($q$ insert into saved_results (calculator, client_id, calculated_at) values ('tdee', gen_random_uuid(), now() - interval '400 days') $q$, 'calculated_at in the past (a queued save from long ago): accepted');
select t_ok(t_count('select * from saved_results') = 2, 'B has exactly the two accepted rows');

-- ===== saved_results: 1,000 per account =====
select as_user('aaaaaaaa-0000-0000-0000-000000000001');
insert into saved_results (calculator, client_id) select 'protein', gen_random_uuid() from generate_series(1, 998);
select t_ok(t_count('select * from saved_results') = 999, 'A reaches 999 saved results (one batch)');
select t_err($q$ insert into saved_results (calculator, client_id) values ('bmr', 'a0000000-0000-0000-0000-00000000c001'), ('bmr', 'a0000000-0000-0000-0000-00000000c002'), ('bmr', 'a0000000-0000-0000-0000-00000000c003') $q$,
  'at 999: a 3-row batch that would cross the cap is refused (saved_results_limit)', '^saved_results_limit$', 'P0001');
select t_ok(t_count('select * from saved_results') = 999 and t_count($q$ select * from saved_results where calculator = 'bmr' $q$) = 0, 'the refused batch is rejected whole: still 999, none of its rows kept');
select t_no_err($q$ insert into saved_results (calculator, client_id) values ('bmr', 'a0000000-0000-0000-0000-0000000003e8') $q$, 'the 1,000th save: accepted');
select t_err($q$ insert into saved_results (calculator, client_id) values ('bmr', gen_random_uuid()) $q$, 'the 1,001st save: refused (saved_results_limit)', '^saved_results_limit$', 'P0001');
select t_no_err($q$ insert into saved_results (calculator, client_id) values ('bmr', 'a0000000-0000-0000-0000-0000000003e8') on conflict (user_id, client_id) do nothing $q$, 'at 1,000: re-sending the already-saved client_id (on conflict do nothing) is a no-op, not an error');
select t_no_err($q$ insert into saved_results (calculator, client_id) values ('tdee', 'a0000000-0000-0000-0000-0000000000a1') on conflict (user_id, client_id) do nothing $q$, 'at 1,000: re-sending the first save''s client_id is a no-op too');
select t_err($q$ insert into saved_results (calculator, client_id) values ('bmr', 'a0000000-0000-0000-0000-0000000003e8'), ('bmr', gen_random_uuid()) on conflict (user_id, client_id) do nothing $q$, 'at 1,000: a retry batch that also carries a new row is refused for the new row', '^saved_results_limit$', 'P0001');
select t_err($q$ insert into saved_results (calculator, client_id, calculated_at) values ('bmr', gen_random_uuid(), now() + interval '3 days') $q$, 'at 1,000: a far-future calculated_at reports calculated_at_future (checked before the cap)', '^calculated_at_future$', 'P0001');
select t_ok(t_count('select * from saved_results') = 1000, 'A holds exactly 1,000');
select t_no_err($q$ delete from saved_results where client_id = 'a0000000-0000-0000-0000-0000000003e8' $q$, 'A deletes one saved result');
select t_no_err($q$ insert into saved_results (calculator, client_id) values ('bmr', gen_random_uuid()) $q$, 'with space freed, the next save is accepted');
select t_ok(t_count('select * from saved_results') = 1000, 'back at exactly 1,000');
select as_user('bbbbbbbb-0000-0000-0000-000000000002');
select t_no_err($q$ insert into saved_results (calculator, client_id) values ('bmr', gen_random_uuid()) $q$, 'A''s cap does not limit B: B saves');
reset role;
select t_ok((select count(*) from saved_results where user_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 1000, 'the cap counts every row of A''s (checked without row-level security)');

-- ===== display_name: no control, zero-width or bidi characters =====
set role authenticated; select as_user('bbbbbbbb-0000-0000-0000-000000000002');
select t_err(format('insert into profiles (user_id, display_name) values (%L, %L)', 'bbbbbbbb-0000-0000-0000-000000000002', 'B' || chr(7)), 'display_name with U+0007 (bell): refused on insert', 'profiles_display_name_chars', '23514');
select t_err(format('insert into profiles (user_id, display_name) values (%L, %L)', 'bbbbbbbb-0000-0000-0000-000000000002', chr(8238) || 'evil'), 'display_name with U+202E (right-to-left override): refused on insert', 'profiles_display_name_chars', '23514');
select t_no_err($q$ insert into profiles (user_id, display_name) values ('bbbbbbbb-0000-0000-0000-000000000002', 'Zoë Ångström 💪 José') $q$, 'a plain name with accents and emoji: accepted');
select t_err(format('update profiles set display_name = %L', 'Zo' || chr(8203) || 'ë'), 'display_name with U+200B (zero-width space): refused on update', 'profiles_display_name_chars', '23514');
select t_err(format('update profiles set display_name = %L', 'B' || chr(8294) || 'x' || chr(8297)), 'display_name with U+2066/U+2069 (bidi isolate): refused on update', 'profiles_display_name_chars', '23514');
select t_err(format('update profiles set display_name = %L', 'tab' || chr(9) || 'name'), 'display_name with a tab: refused on update', 'profiles_display_name_chars', '23514');
select t_ok((select display_name from profiles) = 'Zoë Ångström 💪 José', 'B''s name is unchanged by the refused updates');
select t_no_err($q$ update profiles set display_name = null $q$, 'clearing the name (null) is allowed');
reset role;

-- ===== the trigger function itself =====
select t_ok((select proconfig @> array['search_path=""'] and not prosecdef and provolatile = 'v' from pg_proc where oid = to_regprocedure('public.saved_results_guard()')),
  'saved_results_guard: search_path pinned to '''' in proconfig, security invoker, volatile');
select t_ok(not has_function_privilege('authenticated', 'public.saved_results_guard()', 'execute') and not has_function_privilege('anon', 'public.saved_results_guard()', 'execute'),
  'saved_results_guard: not callable by clients');
select t_ok((select string_agg(tgname::text, ',' order by tgname) from pg_trigger where tgrelid = 'public.saved_results'::regclass and not tgisinternal and tgtype & 2 = 2 and tgtype & 4 = 4)
            = case when to_regprocedure('bm_private.require_health_consent()') is not null then 'bm_10_health_consent,bm_20_saved_results_cap' else 'bm_20_saved_results_cap' end,
  'BEFORE INSERT triggers on saved_results, by name: consent (when present) then bm_20_saved_results_cap');
select t_ok(not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid where t.tgrelid = 'public.weight_log'::regclass and p.proname = 'saved_results_guard'),
  'the limits migration adds no weight_log trigger');

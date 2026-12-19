-- delete_my_account() as the account's owner would call it (POST /api/account/delete calls it with the caller's own
-- token), on BOTH schema shapes (tests/lib/schema-shapes.js), run by tests/members/prod.test.js:
--   * who may call it: not the signed-out (anon) role; a session without a user id is refused with 42501
--   * photos first: while a file is left under the caller's folder in the progress-photos bucket it refuses with
--     'photos remain' (55000) and changes nothing; a file under ANOTHER user's folder doesn't block it
--   * it removes every row in every public table with a user_id column, and the auth user; the other user's rows
--     are byte for byte unchanged; a second call with the same token is a successful no-op
--   * staging build only: photo rows, a habit with a check-in, and the invitation (P2's trigger) go too, and a
--     revoked (uninvited) account can delete itself
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create table t_results (n serial, ok boolean, msg text);
grant all on t_results to authenticated, anon, service_role;
grant usage, select on sequence t_results_n_seq to authenticated, anon, service_role;
create function t_ok(c boolean, m text) returns void language sql as $$ insert into t_results (ok, msg) values (coalesce(c, false), m) $$;
create function as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false); end $$;
grant execute on function as_user(uuid) to authenticated, anon, service_role;
create function t_consent(u uuid) returns void language plpgsql as $$
begin
  if to_regclass('public.health_consents') is not null then
    execute 'insert into public.health_consents (user_id) values ($1) on conflict do nothing' using u;
  end if;
  if to_regclass('public.photo_consents') is not null then
    -- version is required (20261220000400: the policy version the client showed)
    execute 'insert into public.photo_consents (user_id, version) values ($1, ''test'') on conflict do nothing' using u;
  end if;
end $$;
-- runs q as role r with request.jwt.claim.sub = u; returns '' or '<sqlstate> <message>'
create function t_try(r text, u uuid, q text) returns text language plpgsql as $$
begin
  perform as_user(u);
  execute format('set local role %I', r);
  execute q;
  execute 'reset role';
  return '';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;
create function t_why(e text) returns text language sql as $$ select case when coalesce(e, '') = '' then '' else ' [' || e || ']' end $$;
-- every public table with a user_id column (a table added later is covered without editing this file)
create view t_user_tables as
  select c.oid::regclass as tbl from pg_class c join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped
   where n.nspname = 'public' and c.relkind = 'r' and c.relname not like 't\_%';
create function t_left(u uuid) returns text language plpgsql as $$
declare r record; k bigint; acc text := '';
begin
  for r in select t.tbl from t_user_tables t order by t.tbl::text loop
    execute format('select count(*) from %s where user_id = $1', r.tbl) into k using u;
    if k > 0 then acc := acc || case when acc = '' then '' else ', ' end || r.tbl::text || ':' || k; end if;
  end loop;
  return acc;
end $$;
-- everything user u has (every row of every user table, the auth user and their Storage objects), to prove "unchanged"
create function t_fingerprint(u uuid) returns text language plpgsql as $$
declare r record; h text; acc text := '';
begin
  for r in select t.tbl from t_user_tables t order by t.tbl::text loop
    execute format('select md5(coalesce(string_agg(x::text, %L order by x::text), %L)) from %s x where x.user_id = $1', '|', '', r.tbl) into h using u;
    acc := acc || r.tbl::text || '=' || h || ';';
  end loop;
  return md5(acc || coalesce((select x::text from auth.users x where x.id = u), '')
    || coalesce((select string_agg(o.name, ',' order by o.name) from storage.objects o where (storage.foldername(o.name))[1] = u::text), ''));
end $$;

select (to_regclass('bm_private.environment') is not null and exists (select 1 from bm_private.environment where name = 'staging')) as is_staging,
       (to_regclass('public.habit_entries') is not null) as has_habits,
       (to_regclass('public.progress_photos') is not null) as has_photos \gset
\if :is_staging
\set build 'staging build'
\else
\set build 'production-only build'
\endif

-- A: the account deleted; B: the other account; R: a revoked account (staging build)
insert into auth.users (id, email, email_confirmed_at) values
  ('a0000000-0000-0000-0000-00000000000a', 'prod-a@example.test', now()),
  ('a0000000-0000-0000-0000-00000000000b', 'prod-b@example.test', now()),
  ('a0000000-0000-0000-0000-00000000000c', 'prod-r@example.test', now());
select t_consent(id) from auth.users where email like 'prod-%@example.test';
do $$ declare e text; begin
  for e in select email from auth.users where email like 'prod-%@example.test' loop
    if to_regprocedure('public.member_invite(text,text)') is not null then perform public.member_invite(e); end if;
    -- R is not a Habits tester (on staging a tester counts as a member, and R is to be revoked)
    if to_regprocedure('public.habit_enroll_tester(text,text)') is not null and e <> 'prod-r@example.test' then perform public.habit_enroll_tester(e); end if;
  end loop;
  -- production starts with Habits off (habit_config mode 'off'); the testers use it in testers mode
  if to_regclass('public.habit_config') is not null then update public.habit_config set mode = 'testers'; end if;
end $$;
insert into public.profiles (user_id, display_name, weight_goal, weight_goal_unit) select id, 'Prod', 170, 'lb' from auth.users where email like 'prod-%@example.test';
insert into public.weight_log (user_id, logged_on, weight, unit, note, tags)
  select u.id, current_date - d, 180 - d, 'lb', 'note ' || d, array['tag'] from auth.users u, generate_series(0, 4) d where u.email like 'prod-%@example.test';
insert into public.saved_results (user_id, calculator, client_id, inputs, results)
  select u.id, 'tdee', gen_random_uuid(), '{"w":180}'::jsonb, '{"r":"2,500"}'::jsonb from auth.users u, generate_series(1, 3) where u.email like 'prod-%@example.test';
\if :has_photos
insert into public.body_measurements (user_id, kind, measured_on, value, unit) select id, 'waist', current_date, 32, 'in' from auth.users where email like 'prod-%@example.test';
insert into public.progress_photo_sessions (id, user_id, taken_on) select md5(id::text)::uuid, id, current_date from auth.users where email like 'prod-%@example.test';
insert into public.progress_photos (user_id, session_id, angle, path, thumb_path, width, height, source)
  select id, md5(id::text)::uuid, 'front', id || '/s_front.jpg', id || '/s_front_t.jpg', 450, 600, 'upload' from auth.users where email like 'prod-%@example.test';
\endif
\if :has_habits
-- a habit with one check-in, as the user (the same functions the page calls)
select t_ok(e = '', :'build' || ': A has one habit with one check-in, made as A' || t_why(e)) from (select t_try('authenticated', 'a0000000-0000-0000-0000-00000000000a', $q$
  select habit_save_settings('UTC');
  select habit_set_done((habit_create('{"name":"Walk","kind":"binary","cadence":"daily","days":127}')->>'id')::uuid, (now() at time zone 'UTC')::date, true);
$q$) e) s;
\endif

select t_ok(t_left('a0000000-0000-0000-0000-00000000000a') ~ 'profiles:1' and t_left('a0000000-0000-0000-0000-00000000000a') ~ 'saved_results:3'
  and t_left('a0000000-0000-0000-0000-00000000000a') ~ 'weight_log:5' and t_left('a0000000-0000-0000-0000-00000000000b') <> '',
  :'build' || ': fixture: A and B have rows in every account table [' || t_left('a0000000-0000-0000-0000-00000000000a') || ']');

-- ============ who may call it ============
select t_ok(e ~ '^42501 permission denied', :'build' || ': the signed-out role (anon) may not run delete_my_account()' || t_why(e))
  from (select t_try('anon', 'a0000000-0000-0000-0000-00000000000a', 'select public.delete_my_account()') e) s;
select t_ok(e ~ '^42501 Not signed in', :'build' || ': a session without a user id is refused with 42501' || t_why(e))
  from (select t_try('authenticated', null, 'select public.delete_my_account()') e) s;
select t_ok(exists (select 1 from auth.users where id = 'a0000000-0000-0000-0000-00000000000a') and t_left('a0000000-0000-0000-0000-00000000000a') ~ 'weight_log:5',
  :'build' || ': after both refusals A is untouched');

-- ============ photos first: the guard ============
insert into storage.buckets (id, name) values ('progress-photos', 'progress-photos') on conflict (id) do nothing;
insert into storage.objects (bucket_id, name, owner) values
  ('progress-photos', 'a0000000-0000-0000-0000-00000000000a/a.jpg', 'a0000000-0000-0000-0000-00000000000a'),
  ('progress-photos', 'a0000000-0000-0000-0000-00000000000b/b.jpg', 'a0000000-0000-0000-0000-00000000000b');
create temp table before_a as select t_fingerprint('a0000000-0000-0000-0000-00000000000a') as fp;
select t_ok(e ~ '^55000 photos remain', :'build' || ': with a file left in A''s progress-photos folder, delete_my_account() as A raises 55000 photos remain' || t_why(e))
  from (select t_try('authenticated', 'a0000000-0000-0000-0000-00000000000a', 'select public.delete_my_account()') e) s;
select t_ok((select fp from before_a) = t_fingerprint('a0000000-0000-0000-0000-00000000000a'),
  :'build' || ': ... and changes nothing (every row of A, the auth user and the file are exactly as before)');
-- a file in another bucket, or with A's id further down a path, doesn't count; another user's folder doesn't block A
insert into storage.buckets (id, name) values ('other-bucket', 'other-bucket') on conflict (id) do nothing;
insert into storage.objects (bucket_id, name) values ('other-bucket', 'a0000000-0000-0000-0000-00000000000a/x.jpg'),
  ('progress-photos', 'shared/a0000000-0000-0000-0000-00000000000a/y.jpg');
delete from storage.objects where name = 'a0000000-0000-0000-0000-00000000000a/a.jpg';
create temp table before_b as select t_fingerprint('a0000000-0000-0000-0000-00000000000b') as fp;

-- ============ the delete ============
select t_ok(e = '', :'build' || ': with A''s folder empty (B''s file, another bucket''s file and a deeper path left), delete_my_account() as A succeeds' || t_why(e))
  from (select t_try('authenticated', 'a0000000-0000-0000-0000-00000000000a', 'select public.delete_my_account()') e) s;
select t_ok(t_left('a0000000-0000-0000-0000-00000000000a') = '' and not exists (select 1 from auth.users where id = 'a0000000-0000-0000-0000-00000000000a'),
  :'build' || ': A has 0 rows in every public user table (' || (select count(*) from t_user_tables) || ' tables) and no auth.users row [' || t_left('a0000000-0000-0000-0000-00000000000a') || ']');
select t_ok((select fp from before_b) = t_fingerprint('a0000000-0000-0000-0000-00000000000b'),
  :'build' || ': B is untouched (every row, the auth user, B''s file)');
select t_ok(e = '' and (select fp from before_b) = t_fingerprint('a0000000-0000-0000-0000-00000000000b'),
  :'build' || ': a second call with A''s token is a successful no-op' || t_why(e))
  from (select t_try('authenticated', 'a0000000-0000-0000-0000-00000000000a', 'select public.delete_my_account()') e) s;
select t_ok((select count(*) from pg_proc where proname = 'delete_my_account' and pronamespace = 'public'::regnamespace) = 1
  and (select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = 'public.delete_my_account()'::regprocedure),
  :'build' || ': exactly one delete_my_account(), security definer with an empty search_path');

\if :is_staging
-- ============ staging: invitations, revoked accounts ============
select t_ok(not exists (select 1 from public.member_invites where email = 'prod-a@example.test') and exists (select 1 from public.member_invites where email = 'prod-b@example.test'),
  :'build' || ': A''s invitation is gone with the account (member_invites_on_user_delete); B''s stays');
select public.member_revoke('prod-r@example.test');
select t_ok(not public.is_member_id('a0000000-0000-0000-0000-00000000000c'), :'build' || ': R is revoked (no longer a member)');
insert into storage.objects (bucket_id, name, owner) values ('progress-photos', 'a0000000-0000-0000-0000-00000000000c/r.jpg', 'a0000000-0000-0000-0000-00000000000c');
create temp table before_r as select t_fingerprint('a0000000-0000-0000-0000-00000000000c') as fp;
select t_ok(e ~ '^55000 photos remain' and (select fp from before_r) = t_fingerprint('a0000000-0000-0000-0000-00000000000c'),
  :'build' || ': the revoked account with a file left: 55000 photos remain, nothing changed' || t_why(e))
  from (select t_try('authenticated', 'a0000000-0000-0000-0000-00000000000c', 'select public.delete_my_account()') e) s;
delete from storage.objects where name = 'a0000000-0000-0000-0000-00000000000c/r.jpg';
create temp table r_delete as select t_try('authenticated', 'a0000000-0000-0000-0000-00000000000c', 'select public.delete_my_account()') as e;
select t_ok(e = '', :'build' || ': the revoked account, its files gone, deletes itself' || t_why(e)) from r_delete;
select t_ok(t_left('a0000000-0000-0000-0000-00000000000c') = '' and not exists (select 1 from auth.users where id = 'a0000000-0000-0000-0000-00000000000c')
  and not exists (select 1 from public.member_invites where email = 'prod-r@example.test'),
  :'build' || ': ... 0 rows in every user table, no auth user, no invitation [' || t_left('a0000000-0000-0000-0000-00000000000c') || ']');
\endif

select case when ok then 't' else 'f' end || '|' || msg from t_results order by n;

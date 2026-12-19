-- Health-data consent in the database (supabase/migrations/20261220000200_consent.sql), on a throwaway LOCAL Postgres
-- database built as the production shape or the staging shape (tests/consent/db.test.js runs it on both).
-- tests/lib/consent-helper.sql (t_consent) is loaded in front of this file. Tables the build doesn't have yet get a
-- stand-in with the same name, and the attach helper is run again (as each later health-table file does).
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create table t_results (n serial, ok boolean, msg text);
grant all on t_results to authenticated, anon, service_role;
grant usage, select on sequence t_results_n_seq to authenticated, anon, service_role;
create sequence t_seq;
grant usage, select on sequence t_seq to authenticated, anon, service_role;
create function t_ok(c boolean, m text) returns void language sql as $$ insert into t_results (ok, msg) values (coalesce(c, false), m) $$;
-- runs q, which must fail with sqlstate st (null: any) and a message matching pattern (null: any)
create function t_err(q text, m text, st text default null, pattern text default null) returns void language plpgsql as $$
begin execute q; perform t_ok(false, m || ' (no error)');
exception when others then perform t_ok((st is null or sqlstate = st) and (pattern is null or sqlerrm ~* pattern), m || ' [' || sqlstate || ' ' || sqlerrm || ']'); end $$;
-- runs q, which must succeed and touch exactly one row (or, for a select, run without error)
create function t_pass(q text, m text) returns void language plpgsql as $$
declare n bigint;
begin execute q; get diagnostics n = row_count; perform t_ok(n = 1, m || ' (' || n || ' row)');
exception when others then perform t_ok(false, m || ' [' || sqlstate || ' ' || sqlerrm || ']'); end $$;
grant execute on function t_ok(boolean, text), t_err(text, text, text, text), t_pass(text, text) to authenticated, anon, service_role;
-- a request with a JWT, as Supabase sends it (request.jwt.claims; the stub's auth.uid() reads request.jwt.claim.sub)
create function as_jwt(u uuid, r text default 'authenticated') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', r)::text, false);
  perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false);
end $$;
-- no JWT at all: the SQL editor, migrations, maintenance
create function as_nojwt() returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', '', false); perform set_config('request.jwt.claim.sub', '', false); end $$;
grant execute on function as_jwt(uuid, text), as_nojwt() to authenticated, anon, service_role;

-- which health tables this build has, before any stand-in
create table t_present as
  select t from unnest(bm_private.health_tables()) t where to_regclass('public.' || t) is not null;
create view t_consent_triggers as
  select c.relname::text as t, tg.tgtype, tg.tgenabled
  from pg_trigger tg join pg_class c on c.oid = tg.tgrelid join pg_namespace s on s.oid = c.relnamespace
  where s.nspname = 'public' and tg.tgname = 'bm_10_health_consent' and not tg.tgisinternal;

-- ===== the table, its rules and the one list =====
select t_ok(bm_private.health_tables() = array['saved_results', 'weight_log', 'body_measurements', 'progress_photo_sessions', 'progress_photos', 'habits', 'profiles'],
  'one health-table list: saved_results, weight_log, body_measurements, progress_photo_sessions, progress_photos, habits, profiles');
select t_ok((select string_agg(column_name || ':' || data_type || ':' || is_nullable || ':' || (column_default is not null), ',' order by ordinal_position)
    from information_schema.columns where table_schema = 'public' and table_name = 'health_consents')
  = 'user_id:uuid:NO:false,version:text:NO:false,consented_at:timestamp with time zone:NO:true',
  'health_consents: user_id, version (required, no default), consented_at (default now())');
select t_ok(exists (select 1 from pg_constraint where conrelid = 'public.health_consents'::regclass and contype = 'p' and conkey = array[1]::int2[])
  and exists (select 1 from pg_constraint where conrelid = 'public.health_consents'::regclass and contype = 'f' and confrelid = 'auth.users'::regclass and confdeltype = 'c'),
  'health_consents: user_id is the primary key and references auth.users on delete cascade');
select t_ok((select relrowsecurity from pg_class where oid = 'public.health_consents'::regclass), 'health_consents: row-level security is on');
select t_ok((select count(*) from pg_policies where schemaname = 'public' and tablename = 'health_consents' and roles = '{authenticated}'
    and coalesce(qual, with_check) ~ 'auth\.uid\(\)' and coalesce(with_check, qual) ~ 'auth\.uid\(\)') = 4
  and (select string_agg(cmd, ',' order by cmd collate "C") from pg_policies where schemaname = 'public' and tablename = 'health_consents') = 'DELETE,INSERT,SELECT,UPDATE',
  'health_consents: four owner-only policies (select, insert, update, delete) on (select auth.uid())');
select t_ok(not has_table_privilege('anon', 'public.health_consents', 'select') and not has_table_privilege('anon', 'public.health_consents', 'insert')
  and has_table_privilege('authenticated', 'public.health_consents', 'select, insert, update, delete'),
  'health_consents: nothing for anon; select, insert, update and delete for signed-in accounts');
select t_ok(not has_function_privilege('authenticated', 'bm_private.attach_health_consent()', 'execute')
  and not has_function_privilege('anon', 'bm_private.require_health_consent()', 'execute')
  and not has_schema_privilege('authenticated', 'bm_private', 'usage'),
  'the consent functions live in bm_private, which clients cannot use');
select t_ok((select prosecdef and proconfig = array['search_path=""'] from pg_proc where oid = 'bm_private.require_health_consent()'::regprocedure)
  and not has_function_privilege('public', 'bm_private.require_health_consent()', 'execute')
  and not has_function_privilege('anon', 'bm_private.require_health_consent()', 'execute')
  and not has_function_privilege('authenticated', 'bm_private.require_health_consent()', 'execute'),
  'the trigger function is security definer with search_path '''' (its consent lookup ignores the caller''s row-level security), and nobody can execute it directly');

-- ===== attach: every table present has the trigger, absent ones are skipped =====
select t_ok((select count(*) from t_present) >= 3, 'the build has at least saved_results, weight_log and profiles (' || (select string_agg(t, ', ') from t_present) || ')');
select t_ok((select count(*) from t_consent_triggers) = (select count(*) from t_present)
  and not exists (select 1 from t_present p where (select count(*) from t_consent_triggers g where g.t = p.t) <> 1),
  'bm_10_health_consent is on every health table present, exactly once');
-- tgtype bits: 1 row, 2 before, 4 insert, 8 delete, 16 update
select t_ok(not exists (select 1 from t_consent_triggers where tgenabled <> 'O' or tgtype <> 1 + 2 + 4 + 16),
  'each is a BEFORE row trigger on INSERT OR UPDATE (never DELETE), enabled');
select t_ok(not exists (
    select 1 from pg_trigger tg join pg_class c on c.oid = tg.tgrelid join pg_namespace s on s.oid = c.relnamespace
    where s.nspname = 'public' and c.relname in (select t from t_present) and not tg.tgisinternal and tg.tgtype & 2 = 2 and tg.tgtype & 4 = 4
      and tg.tgname::text < 'bm_10_health_consent'),
  'on every health table it sorts first among BEFORE INSERT triggers, so it fires before the other guards');
select bm_private.attach_health_consent();
select t_ok((select count(*) from t_consent_triggers) = (select count(*) from t_present), 'attach runs again safely: still one trigger per table');

-- stand-ins for the health tables this build doesn't have yet (same name, own-rows rules), then attach again
do $$
declare t text;
begin
  foreach t in array bm_private.health_tables() loop
    if to_regclass('public.' || t) is null then
      execute format('create table public.%I (id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users (id) on delete cascade)', t);
      execute format('alter table public.%I enable row level security', t);
      execute format('create policy own on public.%I for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
      execute format('grant select, insert, update, delete on public.%I to authenticated, service_role', t);
    end if;
  end loop;
end $$;
select t_ok(not exists (select 1 from t_consent_triggers where t not in (select t from t_present)),
  'a health table created after the consent migration has no trigger until attach runs again');
select bm_private.attach_health_consent();
select t_ok((select count(*) from t_consent_triggers) = 7 and (select count(distinct t) from t_consent_triggers) = 7,
  'attach run again attaches it to the new tables: all seven health tables now carry it');

-- ===== accounts =====
insert into auth.users (id, email, email_confirmed_at) values
  ('a0000000-0000-0000-0000-00000000000a', 'none@example.test', now()),      -- N: no consent
  ('b0000000-0000-0000-0000-00000000000b', 'health@example.test', now()),    -- H: health consent only
  ('c0000000-0000-0000-0000-00000000000c', 'both@example.test', now()),      -- C: t_consent (health and photos)
  ('d0000000-0000-0000-0000-00000000000d', 'fresh@example.test', now());     -- F: no consent, no profile
insert into public.health_consents (user_id, version) values ('b0000000-0000-0000-0000-00000000000b', 'test');
-- the members-only rule (invitations, staging only) and the Habits allowlist; production's Habits switch starts 'off'
-- (20261220000500), so the testers mode is turned on here for the Habits rows (staging's overlay already has it)
do $$ begin
  if to_regprocedure('public.member_invite(text,text)') is not null then
    perform public.member_invite(e) from (values ('none@example.test'), ('health@example.test'), ('both@example.test'), ('fresh@example.test')) v(e);
  end if;
  if to_regprocedure('public.habit_enroll_tester(text,text)') is not null then
    perform public.habit_enroll_tester(e) from (values ('none@example.test'), ('health@example.test'), ('both@example.test')) v(e);
    update public.habit_config set mode = 'testers' where mode = 'off';
    insert into public.habit_settings (user_id, time_zone) select id, 'UTC' from auth.users;
  end if;
end $$;
-- photo sessions to add photos to, made with no JWT (allowed: maintenance)
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'progress_photo_sessions' and column_name = 'taken_on') then
    insert into public.progress_photo_sessions (user_id, taken_on) select u.id, date '2025-01-01' + g from auth.users u, generate_series(0, 9) g;
  end if;
end $$;

-- t_write(table, uid): the statement that stores one row of that table as the signed-in account uid. Habits on the
-- staging shape go through the security definer RPC habit_create (signed-in accounts cannot insert directly).
create function t_write(t text, u uuid) returns text language plpgsql as $$
declare real_cols boolean := exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t
  and column_name in ('calculator', 'logged_on', 'kind', 'taken_on', 'session_id'));
  d text := quote_literal((date '2024-01-01' + nextval('t_seq')::int)::text) || '::date';
begin
  if not real_cols then return format('insert into public.%I (user_id) values (%L)', t, u); end if;
  return case t
    when 'saved_results' then format('insert into public.saved_results (user_id, calculator, client_id) values (%L, ''tdee'', gen_random_uuid())', u)
    when 'weight_log' then format('insert into public.weight_log (user_id, logged_on, weight, unit) values (%L, %s, 150, ''lb'')', u, d)
    when 'body_measurements' then format('insert into public.body_measurements (user_id, kind, measured_on, value, unit) values (%L, ''waist'', %s, 30, ''in'')', u, d)
    when 'progress_photo_sessions' then format('insert into public.progress_photo_sessions (user_id, taken_on) values (%L, %s)', u, d)
    when 'progress_photos' then format('insert into public.progress_photos (user_id, session_id, angle, path, thumb_path, source) '
      || 'select %1$L, s.id, ''front'', %1$L || ''/p.jpg'', %1$L || ''/t.jpg'', ''upload'' from public.progress_photo_sessions s '
      || 'where s.user_id = %1$L and not exists (select 1 from public.progress_photos p where p.session_id = s.id) order by s.taken_on limit 1', u)
    when 'habits' then 'select public.habit_create(''{"name":"Walk","kind":"binary","cadence":"daily"}'')'
  end;
end $$;
-- the same row written directly (service_role and maintenance, which may insert into every table)
create function t_direct(t text, u uuid) returns text language plpgsql as $$
begin
  if t = 'habits' and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'habits' and column_name = 'kind') then
    return format('insert into public.habits (user_id, name, kind, cadence, start_date) values (%L, ''Walk'', ''binary'', ''daily'', current_date)', u);
  end if;
  return t_write(t, u);
end $$;
-- t_edit(table, uid): an edit of one existing row of uid's (an UPDATE). Habits on the staging shape go through the
-- security definer RPC habit_update; habit_archive is checked on its own below. saved_results has no UPDATE grant
-- for signed-in accounts, so it is not edited here.
create function t_edit(t text, u uuid) returns text language plpgsql as $$
begin
  if t = 'habits' and to_regprocedure('public.habit_update(uuid,jsonb,integer)') is not null then
    return format('select public.habit_update((select id from public.habits where user_id = %L and archived_at is null order by created_at limit 1), ''{"name":"Run"}''::jsonb)', u);
  end if;
  return format('update public.%1$I set user_id = user_id where ctid = (select ctid from public.%1$I where user_id = %2$L limit 1)', t, u);
end $$;
-- t_remove(table, uid): deletes one row of uid's
create function t_remove(t text, u uuid) returns text language sql as $$
  select format('delete from public.%1$I where ctid = (select ctid from public.%1$I where user_id = %2$L limit 1)', t, u) $$;
grant execute on function t_write(text, uuid), t_direct(text, uuid), t_edit(text, uuid), t_remove(text, uuid) to authenticated, anon, service_role;
create table t_writes (t text, ord int);
insert into t_writes values ('saved_results', 1), ('weight_log', 2), ('body_measurements', 3), ('habits', 4), ('progress_photo_sessions', 5), ('progress_photos', 6);
grant select on t_writes to authenticated, anon, service_role;

-- ===== no consent: every health table refuses (habits through the security definer RPC habit_create) =====
set role authenticated; select as_jwt('a0000000-0000-0000-0000-00000000000a');
select t_err(t_write(t, 'a0000000-0000-0000-0000-00000000000a'), 'no consent: ' || t || ' refused with P0001 consent_required', 'P0001', '^consent_required$')
  from t_writes order by ord;
select t_ok((select count(*) from habits where user_id = 'a0000000-0000-0000-0000-00000000000a') = 0, 'no consent: habit_create stored nothing');

-- ===== profiles: a name passes, a weight goal needs consent =====
select t_pass($q$ insert into profiles (user_id, display_name) values ('a0000000-0000-0000-0000-00000000000a', 'N') $q$, 'no consent: a profile with only a name is stored');
select t_pass($q$ update profiles set display_name = 'Nora', character = '{"id":"tiny"}' where user_id = 'a0000000-0000-0000-0000-00000000000a' $q$, 'no consent: changing the name and character is fine');
select t_err($q$ update profiles set weight_goal = 150, weight_goal_unit = 'lb' where user_id = 'a0000000-0000-0000-0000-00000000000a' $q$, 'no consent: setting profiles.weight_goal is refused', 'P0001', '^consent_required$');
select t_err($q$ update profiles set goal_range_low = 140 where user_id = 'a0000000-0000-0000-0000-00000000000a' $q$, 'no consent: setting goal_range_low is refused', 'P0001', '^consent_required$');
select t_err($q$ update profiles set goal_range_high = 160 where user_id = 'a0000000-0000-0000-0000-00000000000a' $q$, 'no consent: setting goal_range_high is refused', 'P0001', '^consent_required$');
select t_err($q$ update profiles set goal_mode = 'lose' where user_id = 'a0000000-0000-0000-0000-00000000000a' $q$, 'no consent: setting goal_mode is refused', 'P0001', '^consent_required$');
select t_err($q$ update profiles set goal_start = 180, weight_goal_unit = 'lb' where user_id = 'a0000000-0000-0000-0000-00000000000a' $q$, 'no consent: setting goal_start is refused', 'P0001', '^consent_required$');
select t_err($q$ update profiles set milestone_step = 5, weight_goal_unit = 'lb' where user_id = 'a0000000-0000-0000-0000-00000000000a' $q$, 'no consent: setting milestone_step is refused', 'P0001', '^consent_required$');
select t_err($q$ update profiles set weight_goal_unit = 'kg' where user_id = 'a0000000-0000-0000-0000-00000000000a' $q$, 'no consent: setting weight_goal_unit is refused', 'P0001', '^consent_required$');
select as_jwt('d0000000-0000-0000-0000-00000000000d');
select t_err($q$ insert into profiles (user_id, display_name, weight_goal, weight_goal_unit) values ('d0000000-0000-0000-0000-00000000000d', 'F', 150, 'lb') $q$, 'no consent: a new profile with a weight goal is refused', 'P0001', '^consent_required$');
reset role; select as_nojwt();
update profiles set weight_goal = 150, weight_goal_unit = 'lb', goal_mode = 'lose', goal_start = 170, milestone_step = 5   -- a goal from before consent existed
  where user_id = 'a0000000-0000-0000-0000-00000000000a';
set role authenticated; select as_jwt('a0000000-0000-0000-0000-00000000000a');
select t_pass($q$ update profiles set display_name = 'N' where user_id = 'a0000000-0000-0000-0000-00000000000a' $q$, 'no consent: an existing goal does not block a name change');
select t_pass($q$ update profiles set display_name = 'N', weight_goal = 150.0, weight_goal_unit = 'lb', goal_mode = 'lose', goal_start = 170, milestone_step = 5, goal_range_low = null
  where user_id = 'a0000000-0000-0000-0000-00000000000a' $q$, 'no consent: a body that repeats the unchanged goal values passes');
select t_err($q$ update profiles set weight_goal = 145 where user_id = 'a0000000-0000-0000-0000-00000000000a' $q$, 'no consent: changing an existing goal is refused', 'P0001', '^consent_required$');
select t_err($q$ update profiles set goal_mode = 'gain' where user_id = 'a0000000-0000-0000-0000-00000000000a' $q$, 'no consent: changing goal_mode is refused', 'P0001', '^consent_required$');
select t_err($q$ update profiles set goal_start = 171 where user_id = 'a0000000-0000-0000-0000-00000000000a' $q$, 'no consent: changing goal_start is refused', 'P0001', '^consent_required$');
select t_err($q$ update profiles set milestone_step = 2 where user_id = 'a0000000-0000-0000-0000-00000000000a' $q$, 'no consent: changing milestone_step is refused', 'P0001', '^consent_required$');
select t_pass($q$ update profiles set goal_mode = null, weight_goal = null, goal_start = null, milestone_step = null, goal_range_low = null, goal_range_high = null, weight_goal_unit = null
  where user_id = 'a0000000-0000-0000-0000-00000000000a' $q$, 'no consent: clearing the goal (every goal column to null) is fine');

-- ===== a security definer function is checked on the caller's JWT, not on current_user =====
reset role; select as_nojwt();
create function t_definer_weigh(d date) returns void language sql security definer set search_path = '' as $$
  insert into public.weight_log (user_id, logged_on, weight, unit) values (auth.uid(), d, 150, 'lb') $$;
grant execute on function t_definer_weigh(date) to authenticated;
set role authenticated; select as_jwt('a0000000-0000-0000-0000-00000000000a');
select t_err($q$ select t_definer_weigh(date '2023-01-01') $q$, 'no consent: a security definer function (runs as its owner) is still refused', 'P0001', '^consent_required$');
reset role; select as_jwt('a0000000-0000-0000-0000-00000000000a');
select t_err(t_direct('weight_log', 'a0000000-0000-0000-0000-00000000000a'), 'no consent: even the database owner (superuser) is refused while the request carries a signed-in JWT', 'P0001', '^consent_required$');
select set_config('request.jwt.claims', 'not json', false);
select t_err(t_direct('weight_log', 'a0000000-0000-0000-0000-00000000000a'), 'unreadable JWT claims are no exemption', 'P0001', '^consent_required$');
select as_nojwt();

-- ===== health consent but no photo consent: everything but photos =====
set role authenticated; select as_jwt('b0000000-0000-0000-0000-00000000000b');
select t_pass(t_write(t, 'b0000000-0000-0000-0000-00000000000b'), 'health consent: ' || t || ' stored') from t_writes where t not like 'progress%' order by ord;
select t_pass($q$ insert into profiles (user_id, display_name, weight_goal, weight_goal_unit) values ('b0000000-0000-0000-0000-00000000000b', 'H', 150, 'lb') $q$, 'health consent: a weight goal is stored');
select t_err(t_write(t, 'b0000000-0000-0000-0000-00000000000b'), 'health consent, no photo_consents table: ' || t || ' still refused', 'P0001', '^consent_required$')
  from t_writes where t like 'progress%' order by ord;
reset role; select as_nojwt();
-- photo_consents: the real table once the photos migration exists, else a stand-in
do $$ begin
  if to_regclass('public.photo_consents') is null then
    create table public.photo_consents (user_id uuid primary key references auth.users (id) on delete cascade, version text not null, consented_at timestamptz not null default now());
    alter table public.photo_consents enable row level security;
    create policy own on public.photo_consents for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
    grant select, insert, update, delete on public.photo_consents to authenticated, service_role;
  end if;
end $$;
set role authenticated; select as_jwt('b0000000-0000-0000-0000-00000000000b');
select t_err(t_write(t, 'b0000000-0000-0000-0000-00000000000b'), 'health consent, no photo_consents row: ' || t || ' still refused', 'P0001', '^consent_required$')
  from t_writes where t like 'progress%' order by ord;

-- ===== t_consent: everything is stored =====
reset role; select as_nojwt();
select t_consent('c0000000-0000-0000-0000-00000000000c');
select t_consent('c0000000-0000-0000-0000-00000000000c');
select t_ok((select count(*) from health_consents where user_id = 'c0000000-0000-0000-0000-00000000000c') = 1
  and (select count(*) from photo_consents where user_id = 'c0000000-0000-0000-0000-00000000000c') = 1, 't_consent records health and photo consent, once');
set role authenticated; select as_jwt('c0000000-0000-0000-0000-00000000000c');
select t_pass(t_write(t, 'c0000000-0000-0000-0000-00000000000c'), 'with consent: ' || t || ' stored') from t_writes order by ord;
select t_pass($q$ insert into profiles (user_id, display_name, weight_goal, weight_goal_unit) values ('c0000000-0000-0000-0000-00000000000c', 'C', 150, 'lb') $q$, 'with consent: a weight goal is stored');
select t_pass($q$ update profiles set goal_range_low = 140, goal_range_high = 160 where user_id = 'c0000000-0000-0000-0000-00000000000c' $q$, 'with consent: a goal range is stored');
select t_pass($q$ select t_definer_weigh(date '2023-01-02') $q$, 'with consent: the security definer path stores too');
select t_pass(t_edit(t, 'c0000000-0000-0000-0000-00000000000c'), 'with consent: editing an existing ' || t || ' row works' || case when t = 'habits' then ' (habit_update)' else '' end)
  from t_writes where t <> 'saved_results' order by ord;

-- ===== another account's rows: refused like row-level security, never a consent answer =====
select t_err($q$ insert into weight_log (user_id, logged_on, weight, unit) values ('a0000000-0000-0000-0000-00000000000a', date '2023-02-01', 150, 'lb') $q$,
  'a consenting account cannot write into an account without consent (row-level security, not consent_required)', '42501', 'row-level security');
select t_err($q$ insert into weight_log (user_id, logged_on, weight, unit) values ('b0000000-0000-0000-0000-00000000000b', date '2023-02-02', 150, 'lb') $q$,
  'nor into another consenting account', '42501', 'row-level security');
select as_jwt('a0000000-0000-0000-0000-00000000000a');
select t_err($q$ insert into weight_log (user_id, logged_on, weight, unit) values ('c0000000-0000-0000-0000-00000000000c', date '2023-02-03', 150, 'lb') $q$,
  'an account without consent cannot write into a consenting account', '42501', 'row-level security');

-- future-dated rows for another account: the same 42501 whether that account has agreed (C) or not (F), never the
-- date guards' answer (the consent trigger sorts first and refuses another account's row before reading consent)
reset role;
create function t_errtext(q text) returns text language plpgsql as $$
begin execute q; return 'no error';
exception when others then return sqlstate || ' ' || sqlerrm; end $$;
grant execute on function t_errtext(text) to authenticated, anon, service_role;
create function t_future(t text, u uuid) returns text language plpgsql as $$
begin
  return case t
    when 'weight_log' then format('insert into public.weight_log (user_id, logged_on, weight, unit) values (%L, current_date + 30, 150, ''lb'')', u)
    when 'body_measurements' then format('insert into public.body_measurements (user_id, kind, measured_on, value, unit) values (%L, ''waist'', current_date + 30, 34, ''in'')', u)
    when 'progress_photo_sessions' then format('insert into public.progress_photo_sessions (user_id, taken_on) values (%L, current_date + 30)', u)
  end;
end $$;
grant execute on function t_future(text, uuid) to authenticated, anon, service_role;
create table t_fut as select t from unnest(array['weight_log', 'body_measurements', 'progress_photo_sessions']) t
  where exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name in ('logged_on', 'measured_on', 'taken_on'));
grant select on t_fut to authenticated;
set role authenticated; select as_jwt('a0000000-0000-0000-0000-00000000000a');
select t_ok((select count(*) from t_fut) = 3, 'future-dated foreign rows: weight_log, body_measurements and progress_photo_sessions are real tables here');
select t_ok(t_errtext(t_future(t, 'c0000000-0000-0000-0000-00000000000c')) = t_errtext(t_future(t, 'd0000000-0000-0000-0000-00000000000d'))
  and t_errtext(t_future(t, 'c0000000-0000-0000-0000-00000000000c')) ~ '^42501 new row violates row-level security policy',
  'a future-dated ' || t || ' row for another account: identical 42501 for a victim with consent and one without, not the date guard ('
  || t_errtext(t_future(t, 'c0000000-0000-0000-0000-00000000000c')) || ' | ' || t_errtext(t_future(t, 'd0000000-0000-0000-0000-00000000000d')) || ')')
  from t_fut order by t;

-- ===== service_role and no JWT: not checked =====
reset role; set role service_role; select as_jwt('a0000000-0000-0000-0000-00000000000a', 'service_role');
select t_pass(t_direct(t, 'a0000000-0000-0000-0000-00000000000a'), 'service_role claims: ' || t || ' stored without consent') from t_writes order by ord;
reset role; select as_nojwt();
select t_pass(t_direct(t, 'a0000000-0000-0000-0000-00000000000a'), 'no JWT (SQL editor, maintenance): ' || t || ' stored without consent') from t_writes order by ord;
select t_pass($q$ update profiles set weight_goal = 150, weight_goal_unit = 'lb' where user_id = 'a0000000-0000-0000-0000-00000000000a' $q$, 'no JWT: a weight goal is stored without consent');

-- ===== saved_results: retrying a save that is already stored still works after consent is withdrawn =====
set role authenticated; select as_jwt('c0000000-0000-0000-0000-00000000000c');
select t_pass($q$ insert into saved_results (user_id, calculator, client_id) values ('c0000000-0000-0000-0000-00000000000c', 'bmi', 'c1000000-0000-0000-0000-000000000001') $q$, 'with consent: a result is saved');
select t_pass($q$ delete from health_consents where user_id = 'c0000000-0000-0000-0000-00000000000c' $q$, 'withdraw: an account deletes its own health_consents row');
select t_ok((select count(*) from saved_results where client_id = 'c1000000-0000-0000-0000-000000000001') = 1, 'withdrawing keeps the data already stored');
do $$ begin
  insert into public.saved_results (user_id, calculator, client_id) values ('c0000000-0000-0000-0000-00000000000c', 'bmi', 'c1000000-0000-0000-0000-000000000001') on conflict (user_id, client_id) do nothing;
  perform t_ok(true, 'after withdrawing: a retry of an already stored result (same user_id, client_id) passes the consent check');
exception when others then perform t_ok(false, 'after withdrawing: retry of a stored result [' || sqlstate || ' ' || sqlerrm || ']'); end $$;
select t_err($q$ insert into saved_results (user_id, calculator, client_id) values ('c0000000-0000-0000-0000-00000000000c', 'bmi', 'c1000000-0000-0000-0000-000000000001') $q$,
  'after withdrawing: a plain retry hits the unique key, not the consent check', '23505', null);
select t_err($q$ insert into saved_results (user_id, calculator, client_id) values ('c0000000-0000-0000-0000-00000000000c', 'bmi', 'c1000000-0000-0000-0000-000000000002') $q$,
  'after withdrawing: a new result is refused', 'P0001', '^consent_required$');
select t_err(t_write('weight_log', 'c0000000-0000-0000-0000-00000000000c'), 'after withdrawing: a new weigh-in is refused', 'P0001', '^consent_required$');
-- withdrawing stops every new save, edits of existing rows included (habits: habit_update and habit_archive)
select t_err(t_edit(t, 'c0000000-0000-0000-0000-00000000000c'), 'after withdrawing: editing an existing ' || t || ' row is refused' || case when t = 'habits' then ' (habit_update)' else '' end, 'P0001', '^consent_required$')
  from t_writes where t <> 'saved_results' order by ord;
do $$ begin
  if to_regprocedure('public.habit_archive(uuid)') is not null then
    perform t_err(format('select public.habit_archive((select id from public.habits where user_id = %L order by created_at limit 1))', 'c0000000-0000-0000-0000-00000000000c'),
      'after withdrawing: archiving a habit (an edit) is refused until the person agrees again', 'P0001', '^consent_required$');
  else
    perform t_err(format('update public.habits set user_id = user_id where user_id = %L', 'c0000000-0000-0000-0000-00000000000c'),
      'after withdrawing: archiving a habit (an edit) is refused until the person agrees again', 'P0001', '^consent_required$');
  end if;
end $$;
select t_err($q$ update profiles set weight_goal = 140 where user_id = 'c0000000-0000-0000-0000-00000000000c' $q$, 'after withdrawing: changing the weight goal is refused', 'P0001', '^consent_required$');
select t_pass($q$ update profiles set display_name = 'Cleo' where user_id = 'c0000000-0000-0000-0000-00000000000c' $q$, 'after withdrawing: a name change still works');
-- and deleting stays allowed, so people can always remove their data (habits: no delete for signed-in accounts on
-- the staging shape; they go with the account)
select t_pass(t_remove(t, 'c0000000-0000-0000-0000-00000000000c'), 'after withdrawing: deleting a ' || t || ' row still works')
  from t_writes where t <> 'habits' or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'habits' and column_name = 'kind')
  order by ord desc;
-- the real habits table (both shapes now): signed-in accounts have no delete on it, so withdrawing consent leaves
-- nothing stuck; the habit goes with archiving or account deletion (the stand-in above, when used, takes deletes)
select t_ok(not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'habits' and column_name = 'kind')
  or not has_table_privilege('authenticated', 'public.habits', 'DELETE'),
  'habits: signed-in accounts have no delete on the real table (rows go with the account), so consent never blocks removal');

-- ===== health_consents: own row only; anon gets nothing =====
reset role; set role anon; select as_nojwt();
select t_err($q$ select count(*) from health_consents $q$, 'anon cannot read health_consents', '42501', 'permission denied');
select t_err($q$ insert into health_consents (user_id, version) values ('a0000000-0000-0000-0000-00000000000a', 'x') $q$, 'anon cannot write health_consents', '42501', 'permission denied');
reset role; set role authenticated; select as_jwt('a0000000-0000-0000-0000-00000000000a');
select t_ok((select count(*) from health_consents) = 0, 'an account without consent sees no health_consents rows (not even other accounts'')');
select t_err($q$ insert into health_consents (user_id, version) values ('b0000000-0000-0000-0000-00000000000b', 'x') $q$, 'an account cannot record consent for another account', '42501', 'row-level security');
select t_ok((select count(*) from health_consents where user_id = 'b0000000-0000-0000-0000-00000000000b') = 0, 'and cannot see that another account has consented');
do $$ declare n int; begin
  update public.health_consents set version = 'hacked' where user_id = 'b0000000-0000-0000-0000-00000000000b'; get diagnostics n = row_count;
  perform t_ok(n = 0, 'an account cannot change another account''s consent (0 rows)');
  delete from public.health_consents where user_id = 'b0000000-0000-0000-0000-00000000000b'; get diagnostics n = row_count;
  perform t_ok(n = 0, 'an account cannot withdraw another account''s consent (0 rows)');
end $$;
select t_pass($q$ insert into health_consents (user_id, version) values ('a0000000-0000-0000-0000-00000000000a', '2027-01-a') $q$, 'an account records its own consent (I agree)');
select t_pass($q$ update health_consents set version = '2027-02-a', consented_at = now() where user_id = 'a0000000-0000-0000-0000-00000000000a' $q$, 'and updates it (a new policy version)');
select t_ok((select count(*) from health_consents) = 1, 'and sees only its own row');
select t_pass(t_write('weight_log', 'a0000000-0000-0000-0000-00000000000a'), 'after agreeing, its weigh-in is stored');
reset role; select as_nojwt();
select t_ok((select version from health_consents where user_id = 'b0000000-0000-0000-0000-00000000000b') = 'test', 'the other account''s consent is unchanged');

-- ===== deleting the account removes its consent records =====
delete from auth.users where id = 'b0000000-0000-0000-0000-00000000000b';
select t_ok(not exists (select 1 from health_consents where user_id = 'b0000000-0000-0000-0000-00000000000b'), 'deleting the user removes its health_consents row');
select t_ok((select count(*) from health_consents) = 1, 'and no one else''s');

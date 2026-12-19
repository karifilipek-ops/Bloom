-- Progress photos and body measurements (supabase/migrations/20261220000400_progress_photos_measurements.sql), run by
-- tests/habits/db.test.js on three databases: the production shape (migrations only), the staging shape (setup-all's
-- parts, twice) and an upgraded legacy staging project (tests/fixtures/staging-993ecb1.sql, then the parts).
-- Every client check runs as the client role (set role authenticated, request.jwt.claim.sub = the user), never as postgres.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create table t_results (n serial, ok boolean, msg text);
grant all on t_results to authenticated, anon, service_role;
grant usage, select on sequence t_results_n_seq to authenticated, anon, service_role;
create function t_ok(c boolean, m text) returns void language sql as $$ insert into t_results (ok, msg) values (coalesce(c, false), m) $$;
-- q must fail; with a pattern, its message must match it
create function t_err(q text, m text, pattern text default null) returns void language plpgsql as $$
begin
  execute q;
  perform t_ok(false, m || ' (no error)');
exception when others then
  perform t_ok(pattern is null or sqlerrm ~* pattern, m || ' [' || sqlerrm || ']');
end $$;
-- q must fail with errcode P0001 and exactly this hint
create function t_hint(q text, m text, want text) returns void language plpgsql as $$
declare h text; st text;
begin
  execute q;
  perform t_ok(false, m || ' (no error)');
exception when others then
  get stacked diagnostics h = pg_exception_hint, st = returned_sqlstate;
  perform t_ok(st = 'P0001' and h = want, m || ' [' || st || ' ' || sqlerrm || ' / hint ' || coalesce(h, '-') || ']');
end $$;
-- q must succeed
create function t_does(q text, m text) returns void language plpgsql as $$
begin
  execute q;
  perform t_ok(true, m);
exception when others then
  perform t_ok(false, m || ' [' || sqlerrm || ']');
end $$;
grant execute on function t_ok(boolean, text), t_err(text, text, text), t_hint(text, text, text), t_does(text, text) to authenticated, anon, service_role;
create function as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false); end $$;
grant execute on function as_user(uuid) to authenticated, anon, service_role;
-- health and photo consent for a test user, once the consent tables exist (C9)
create function t_consent(u uuid) returns void language plpgsql as $$
begin
  if to_regclass('public.health_consents') is not null then
    execute 'insert into public.health_consents (user_id) values ($1) on conflict do nothing' using u;
  end if;
  if to_regclass('public.photo_consents') is not null then
    execute 'insert into public.photo_consents (user_id, version) values ($1, ''test'') on conflict do nothing' using u;
  end if;
end $$;
-- the same paths, in any order (no collation dependence)
create function t_same(a text[], b text[]) returns boolean language sql as $$
  select coalesce(array(select x from unnest(a) x order by x collate "C") = array(select x from unnest(b) x order by x collate "C"), false) $$;
grant execute on function t_same(text[], text[]) to authenticated, anon, service_role;

insert into auth.users (id, email, email_confirmed_at) values
  ('a1000000-0000-0000-0000-000000000001', 'a@example.test', now()), ('b2000000-0000-0000-0000-000000000002', 'b@example.test', now()),
  ('c3000000-0000-0000-0000-000000000003', 'l@example.test', now()), ('d4000000-0000-0000-0000-000000000004', 'm@example.test', now()),
  ('e5000000-0000-0000-0000-000000000005', 'n@example.test', now()), ('f6000000-0000-0000-0000-000000000006', 's@example.test', now()),
  ('07000000-0000-0000-0000-000000000007', 'w@example.test', now());
-- the staging shape admits invited members only (the overlay's "members only" rule); production admits everyone
do $$ declare e text; begin
  if to_regprocedure('public.member_invite(text,text)') is not null then
    foreach e in array array['a', 'b', 'l', 'm', 'n', 's', 'w'] loop perform public.member_invite(e || '@example.test'); end loop;
  end if;
end $$;
select t_consent(id) from auth.users;

-- =============================================================================================================
-- catalog: privileges, definer functions, the bucket
-- =============================================================================================================
create temp table t_fns (f regprocedure);
insert into t_fns values ('public.photo_limit(text)'), ('public.photo_storage_ok()'), ('public.photo_usage()'),
  ('public.progress_photo_sessions_guard()'), ('public.body_measurements_date_guard()'),
  ('public.save_progress_photo(date,text,text,text,int,int,text,timestamptz,boolean,text[])'),
  ('public.delete_progress_photos(uuid,text)'), ('public.withdraw_photo_consent()'), ('public.photo_orphans(int)');
select t_ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p
              where p.oid in ('public.progress_photo_sessions_guard()'::regprocedure, 'public.photo_limit(text)'::regprocedure,
                              'public.photo_storage_ok()'::regprocedure, 'public.photo_usage()'::regprocedure, 'public.photo_orphans(int)'::regprocedure)),
  'catalog: progress_photo_sessions_guard, photo_limit, photo_storage_ok, photo_usage and photo_orphans are security definer with an empty search_path');
select t_ok((select bool_and(not has_function_privilege('anon', f, 'execute')) from t_fns), 'catalog: anon can execute none of the nine new functions');
select t_ok((select bool_and(p.proacl is not null and not exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE'))
               from pg_proc p join t_fns on p.oid = t_fns.f), 'catalog: PUBLIC holds no EXECUTE on any of them');
select t_ok((select string_agg(p.proname, ',' order by p.proname) from pg_proc p join t_fns on p.oid = t_fns.f where has_function_privilege('authenticated', p.oid, 'execute'))
              = 'delete_progress_photos,photo_storage_ok,photo_usage,save_progress_photo,withdraw_photo_consent',
  'catalog: signed-in users execute only save, delete, usage, storage check and withdraw (not photo_limit, photo_orphans or the guards)');
select t_ok(has_function_privilege('service_role', 'public.photo_orphans(int)', 'execute'), 'catalog: the service role executes photo_orphans');
select t_ok((select bool_and(c.relrowsecurity) from pg_class c where c.oid in ('public.body_measurements'::regclass, 'public.progress_photo_sessions'::regclass,
              'public.progress_photos'::regclass, 'public.photo_consents'::regclass, 'public.photo_limits'::regclass)), 'catalog: row-level security is on for all five tables');
select t_ok((select bool_and(not has_table_privilege('anon', t, 'select') and not has_table_privilege('anon', t, 'insert') and not has_table_privilege('anon', t, 'update') and not has_table_privilege('anon', t, 'delete'))
               from unnest(array['public.body_measurements', 'public.progress_photo_sessions', 'public.progress_photos', 'public.photo_consents', 'public.photo_limits']) t),
  'catalog: signed-out visitors have no table privileges on them');
select t_ok(not has_table_privilege('authenticated', 'public.photo_limits', 'select') and not has_table_privilege('authenticated', 'public.photo_limits', 'update'),
  'catalog: signed-in users can neither read nor change photo_limits');
select t_ok((select not public from storage.buckets where id = 'progress-photos'), 'storage: the progress-photos bucket is private');
select t_ok((select file_size_limit = 4194304 and allowed_mime_types = array['image/jpeg', 'image/png'] from storage.buckets where id = 'progress-photos'),
  'storage: 4 MB at most, JPEG and PNG only');
select t_ok((select sessions = 1100 and files = 10000 and bytes = 5368709120 from photo_limits) and (select count(*) from photo_limits) = 1,
  'limits: one row, 1,100 dates, 10,000 files, 5 GB');
-- the catalog results so far, printed now: if a later statement stops the file, db.test.js still counts these
select (case when ok then 't' else 'f' end) || '|' || msg from t_results order by n;
delete from t_results;

-- =============================================================================================================
-- A's photos, direct table access
-- =============================================================================================================
set role authenticated;
select as_user('a1000000-0000-0000-0000-000000000001');
insert into progress_photo_sessions (id, taken_on) values ('5e550000-0000-0000-0000-00000000000a', '2026-11-01');
insert into progress_photos (session_id, angle, path, thumb_path, source, width, height) values
  ('5e550000-0000-0000-0000-00000000000a', 'front', 'a1000000-0000-0000-0000-000000000001/s1_front.jpg', 'a1000000-0000-0000-0000-000000000001/s1_front_t.jpg', 'camera', 1200, 1600);
select t_ok((select count(*) from progress_photos) = 1, 'owner: adds a session and a front photo');
select t_err($q$ insert into progress_photo_sessions (taken_on) values ('2026-11-01') $q$, 'one session per date', 'unique');
select t_err($q$ insert into progress_photos (session_id, angle, path, thumb_path, source) values ('5e550000-0000-0000-0000-00000000000a', 'front', 'a1000000-0000-0000-0000-000000000001/x.jpg', 'a1000000-0000-0000-0000-000000000001/xt.jpg', 'upload') $q$,
  'one photo per angle per session (replacing is explicit)', 'unique');
select t_err($q$ insert into progress_photos (session_id, angle, path, thumb_path, source) values ('5e550000-0000-0000-0000-00000000000a', 'side', 'b2000000-0000-0000-0000-000000000002/x.jpg', 'a1000000-0000-0000-0000-000000000001/xt.jpg', 'upload') $q$,
  'a photo''s files must be in the owner''s own folder', 'check');
select t_err($q$ insert into progress_photos (session_id, angle, path, thumb_path, source) values ('5e550000-0000-0000-0000-00000000000a', 'top', 'a1000000-0000-0000-0000-000000000001/x.jpg', 'a1000000-0000-0000-0000-000000000001/xt.jpg', 'upload') $q$,
  'only front, side and back', 'check');
insert into storage.objects (bucket_id, name) values ('progress-photos', 'a1000000-0000-0000-0000-000000000001/s1_front.jpg');
select t_ok((select count(*) from storage.objects) = 1, 'storage: owner uploads into their own folder');
select t_err($q$ insert into storage.objects (bucket_id, name) values ('progress-photos', 'b2000000-0000-0000-0000-000000000002/sneaky.jpg') $q$, 'storage: can''t upload into another account''s folder', 'row-level security');
select t_err($q$ insert into storage.objects (bucket_id, name) values ('progress-photos', 'loose.jpg') $q$, 'storage: can''t upload outside a folder', 'row-level security');

-- B can't see or touch A's
select as_user('b2000000-0000-0000-0000-000000000002');
select t_ok((select count(*) from progress_photo_sessions) = 0 and (select count(*) from progress_photos) = 0, 'other account: sees none of the rows');
select t_ok((select count(*) from storage.objects) = 0, 'other account: sees none of the files (direct requests too)');
update progress_photos set adjust = '{"x":1}';
delete from progress_photo_sessions;
delete from storage.objects;
select as_user('a1000000-0000-0000-0000-000000000001');
select t_ok((select count(*) from progress_photos where adjust = '{}') = 1 and (select count(*) from progress_photo_sessions) = 1 and (select count(*) from storage.objects) = 1,
  'other account: can''t change or delete them');
select as_user('b2000000-0000-0000-0000-000000000002');
insert into progress_photo_sessions (id, taken_on) values ('5e550000-0000-0000-0000-00000000000b', '2026-11-01');
select t_err($q$ insert into progress_photos (user_id, session_id, angle, path, thumb_path, source) values ('a1000000-0000-0000-0000-000000000001', '5e550000-0000-0000-0000-00000000000b', 'side', 'a1000000-0000-0000-0000-000000000001/x.jpg', 'a1000000-0000-0000-0000-000000000001/xt.jpg', 'upload') $q$,
  'other account: can''t add a photo as someone else', 'row-level security');
select t_err($q$ insert into progress_photos (session_id, angle, path, thumb_path, source) values ('5e550000-0000-0000-0000-00000000000a', 'side', 'b2000000-0000-0000-0000-000000000002/x.jpg', 'b2000000-0000-0000-0000-000000000002/xt.jpg', 'upload') $q$,
  'other account: can''t attach a photo to someone else''s session', 'foreign key|violates');
reset role;
set role anon;
select as_user(null);
select t_err($q$ select * from progress_photos $q$, 'signed out: no access', 'permission denied');
select t_err($q$ select * from photo_consents $q$, 'signed out: no access to consent rows', 'permission denied');
reset role;

-- edits and deleting
set role authenticated;
select as_user('a1000000-0000-0000-0000-000000000001');
update progress_photos set adjust = '{"x":0.05,"y":-0.02,"s":1.1,"r":-2}';
select t_ok((select (adjust->>'s')::numeric = 1.1 from progress_photos), 'owner: saves an alignment (position, scale, rotation)');
update progress_photo_sessions set taken_on = '2026-10-30';
select t_ok((select taken_on = '2026-10-30' from progress_photo_sessions), 'owner: changes the session date');
delete from progress_photo_sessions where id = '5e550000-0000-0000-0000-00000000000a';
select t_ok((select count(*) from progress_photos) = 0, 'deleting a session deletes its photo rows');

-- =============================================================================================================
-- the database refuses future dates (UTC date + 1 is the last allowed day)
-- =============================================================================================================
select t_hint(format($q$ insert into progress_photo_sessions (taken_on) values (%L) $q$, (now() at time zone 'utc')::date + 2), 'future: a session dated the day after tomorrow (UTC) is refused', 'photo_future_date');
select t_does(format($q$ insert into progress_photo_sessions (taken_on) values (%L) $q$, (now() at time zone 'utc')::date + 1), 'future: a session dated tomorrow (UTC) is accepted (time zones ahead of UTC)');
select t_hint(format($q$ update progress_photo_sessions set taken_on = %L where taken_on = %L $q$, (now() at time zone 'utc')::date + 2, (now() at time zone 'utc')::date + 1),
  'future: moving a session to the day after tomorrow is refused', 'photo_future_date');
select t_hint(format($q$ select save_progress_photo(%L, 'front', 'a1000000-0000-0000-0000-000000000001/f.jpg', 'a1000000-0000-0000-0000-000000000001/f_t.jpg', 10, 10, 'upload', null) $q$, (now() at time zone 'utc')::date + 2),
  'future: save_progress_photo refuses a future date', 'photo_future_date');
delete from progress_photo_sessions;

-- =============================================================================================================
-- save_progress_photo and delete_progress_photos (F7)
-- =============================================================================================================
create temp table t_r (k text primary key, v jsonb);
grant all on t_r to authenticated;
insert into t_r select 'first', save_progress_photo('2026-11-05', 'front', 'a1000000-0000-0000-0000-000000000001/r1.jpg', 'a1000000-0000-0000-0000-000000000001/r1_t.jpg', 1200, 1600, 'upload', '2026-11-05 08:00+00');
select t_ok((select count(*) from progress_photo_sessions where taken_on = '2026-11-05') = 1 and (select count(*) from progress_photos) = 1
            and (select v->'old' = '[]'::jsonb and v->'session'->>'taken_on' = '2026-11-05' and v->'photo'->>'path' = 'a1000000-0000-0000-0000-000000000001/r1.jpg' from t_r where k = 'first'),
  'save: one call creates the date and the photo, and returns them with no old paths');
select t_hint($q$ select save_progress_photo('2026-11-05', 'front', 'a1000000-0000-0000-0000-000000000001/r2.jpg', 'a1000000-0000-0000-0000-000000000001/r2_t.jpg', 1200, 1600, 'upload', null) $q$,
  'save: the same date and angle again without p_replace is refused with photo_exists', 'photo_exists');
select t_ok((select path = 'a1000000-0000-0000-0000-000000000001/r1.jpg' and thumb_path = 'a1000000-0000-0000-0000-000000000001/r1_t.jpg' from progress_photos)
            and (select count(*) from progress_photo_sessions) = 1, 'save: after photo_exists the first photo is unchanged and no extra date exists');
update progress_photos set mask_path = 'a1000000-0000-0000-0000-000000000001/r1_m.png', adjust = '{"x":0.1}';
insert into t_r select 'replace', save_progress_photo('2026-11-05', 'front', 'a1000000-0000-0000-0000-000000000001/r3.jpg', 'a1000000-0000-0000-0000-000000000001/r3_t.jpg', 900, 1200, 'camera', null, true);
select t_ok((select v->'old' = '["a1000000-0000-0000-0000-000000000001/r1.jpg", "a1000000-0000-0000-0000-000000000001/r1_t.jpg", "a1000000-0000-0000-0000-000000000001/r1_m.png"]'::jsonb from t_r where k = 'replace')
            and (select path = 'a1000000-0000-0000-0000-000000000001/r3.jpg' and mask_path is null and adjust = '{}' and source = 'camera' and width = 900 from progress_photos),
  'save: with p_replace true it replaces the photo and returns the old paths (mask included)');
insert into t_r select 'prior', save_progress_photo('2026-11-05', 'front', 'a1000000-0000-0000-0000-000000000001/r4.jpg', 'a1000000-0000-0000-0000-000000000001/r4_t.jpg', 900, 1200, 'upload', null, false,
  array['a1000000-0000-0000-0000-000000000001/r3.jpg', 'a1000000-0000-0000-0000-000000000001/r3_t.jpg']);
select t_ok((select path = 'a1000000-0000-0000-0000-000000000001/r4.jpg' from progress_photos) and (select jsonb_array_length(v->'old') = 2 from t_r where k = 'prior'),
  'save: p_replace false with the existing photo''s path in p_prior_paths (its own earlier attempt) replaces it');
select t_hint($q$ select save_progress_photo('2026-11-05', 'front', 'a1000000-0000-0000-0000-000000000001/r5.jpg', 'a1000000-0000-0000-0000-000000000001/r5_t.jpg', 9, 9, 'upload', null, false, array['a1000000-0000-0000-0000-000000000001/someone-else.jpg']) $q$,
  'save: p_prior_paths that don''t name the existing photo don''t replace it (photo_exists)', 'photo_exists');
select t_err($q$ select save_progress_photo('2026-11-06', 'top', 'a1000000-0000-0000-0000-000000000001/x.jpg', 'a1000000-0000-0000-0000-000000000001/x_t.jpg', 9, 9, 'upload', null) $q$, 'save: an invalid angle is refused', 'check');
select t_ok((select count(*) from progress_photo_sessions where taken_on = '2026-11-06') = 0, 'save: the refused call left no date behind (one transaction)');
select as_user('b2000000-0000-0000-0000-000000000002');
select t_err($q$ select save_progress_photo('2026-11-05', 'side', 'a1000000-0000-0000-0000-000000000001/b.jpg', 'a1000000-0000-0000-0000-000000000001/b_t.jpg', 9, 9, 'upload', null) $q$,
  'save: account B can''t write into A''s folder', 'check');
select t_does($q$ select save_progress_photo('2026-11-05', 'side', 'b2000000-0000-0000-0000-000000000002/b.jpg', 'b2000000-0000-0000-0000-000000000002/b_t.jpg', 9, 9, 'upload', null) $q$,
  'save: account B saves the same date in its own folder');
select t_ok((select count(*) from progress_photos) = 1 and (select user_id from progress_photo_sessions where taken_on = '2026-11-05') = 'b2000000-0000-0000-0000-000000000002',
  'save: account B''s photo went to B''s own date, not A''s');
select t_ok((select delete_progress_photos((select (v->'session'->>'id')::uuid from t_r where k = 'first'))) = '{}', 'delete: account B deleting A''s date removes nothing');
select as_user('a1000000-0000-0000-0000-000000000001');
select t_ok((select count(*) from progress_photos) = 1, 'delete: A''s photo is still there');
select save_progress_photo('2026-11-05', 'side', 'a1000000-0000-0000-0000-000000000001/s.jpg', 'a1000000-0000-0000-0000-000000000001/s_t.jpg', 9, 9, 'upload', null);
select save_progress_photo('2026-11-05', 'back', 'a1000000-0000-0000-0000-000000000001/k.jpg', 'a1000000-0000-0000-0000-000000000001/k_t.jpg', 9, 9, 'upload', null);
update progress_photos set mask_path = 'a1000000-0000-0000-0000-000000000001/k_m.png' where angle = 'back';
insert into t_r select 'del-side', to_jsonb(delete_progress_photos((select id from progress_photo_sessions where taken_on = '2026-11-05'), 'side'));
select t_ok(t_same((select array(select jsonb_array_elements_text(v)) from t_r where k = 'del-side'),
              array['a1000000-0000-0000-0000-000000000001/s.jpg', 'a1000000-0000-0000-0000-000000000001/s_t.jpg'])
            and (select count(*) from progress_photos) = 2 and (select count(*) from progress_photo_sessions) = 1,
  'delete: one angle returns its two paths and keeps the date');
insert into t_r select 'del-date', to_jsonb(delete_progress_photos((select id from progress_photo_sessions where taken_on = '2026-11-05')));
select t_ok(t_same((select array(select jsonb_array_elements_text(v)) from t_r where k = 'del-date'),
              array['a1000000-0000-0000-0000-000000000001/k.jpg', 'a1000000-0000-0000-0000-000000000001/k_m.png', 'a1000000-0000-0000-0000-000000000001/k_t.jpg',
                    'a1000000-0000-0000-0000-000000000001/r4.jpg', 'a1000000-0000-0000-0000-000000000001/r4_t.jpg'])
            and (select count(*) from progress_photos) = 0 and (select count(*) from progress_photo_sessions) = 0,
  'delete: a whole date returns every path of its photos (masks included) and removes the date');
select save_progress_photo('2026-11-07', 'front', 'a1000000-0000-0000-0000-000000000001/o.jpg', 'a1000000-0000-0000-0000-000000000001/o_t.jpg', 9, 9, 'upload', null);
insert into t_r select 'del-last', to_jsonb(delete_progress_photos((select id from progress_photo_sessions where taken_on = '2026-11-07'), 'front'));
select t_ok(t_same((select array(select jsonb_array_elements_text(v)) from t_r where k = 'del-last'), array['a1000000-0000-0000-0000-000000000001/o.jpg', 'a1000000-0000-0000-0000-000000000001/o_t.jpg'])
            and (select count(*) from progress_photo_sessions) = 0, 'delete: deleting the last angle removes the date too');

-- =============================================================================================================
-- body measurements (F9): both sides per day, nulls not distinct, future dates
-- =============================================================================================================
insert into body_measurements (kind, measured_on, value, unit, side, method) values ('arm', '2026-11-01', 15.2, 'in', 'right', 'mid_relaxed');
select t_ok((select side = 'right' and method = 'mid_relaxed' from body_measurements), 'measurement: keeps the side and the method');
select t_does($q$ insert into body_measurements (kind, measured_on, value, unit, side) values ('arm', '2026-11-01', 15.0, 'in', 'left') $q$, 'measurement: the left and right arm of one day are both kept');
select t_err($q$ insert into body_measurements (kind, measured_on, value, unit, side) values ('arm', '2026-11-01', 15.4, 'in', 'right') $q$, 'measurement: the same side twice on one day is refused', 'unique|duplicate');
insert into body_measurements (kind, measured_on, value, unit) values ('waist', '2026-11-01', 32, 'in');
select t_err($q$ insert into body_measurements (kind, measured_on, value, unit) values ('waist', '2026-11-01', 33, 'in') $q$, 'measurement: a kind without a side twice on one day is refused (nulls not distinct)', 'unique|duplicate');
select t_does($q$ insert into body_measurements (kind, measured_on, value, unit, side) values ('arm', '2026-11-01', 15.3, 'in', 'right') on conflict (user_id, kind, side, measured_on) do update set value = excluded.value $q$,
  'measurement: an upsert on (user_id, kind, side, measured_on) updates that side');
select t_ok((select string_agg(side || '=' || value, ',' order by side) from body_measurements where kind = 'arm') = 'left=15.0,right=15.3', 'measurement: and leaves the other side alone');
select t_err($q$ insert into body_measurements (kind, measured_on, value, unit, side) values ('thigh', '2026-11-01', 23, 'in', 'middle') $q$, 'measurement: side is left or right', 'check');
select t_hint(format($q$ insert into body_measurements (kind, measured_on, value, unit) values ('neck', %L, 15, 'in') $q$, (now() at time zone 'utc')::date + 2), 'measurement: a date after tomorrow (UTC) is refused', 'measure_future_date');
select t_hint(format($q$ update body_measurements set measured_on = %L where kind = 'waist' $q$, (now() at time zone 'utc')::date + 2), 'measurement: moving a reading to the future is refused', 'measure_future_date');
select t_does(format($q$ insert into body_measurements (kind, measured_on, value, unit) values ('neck', %L, 15, 'in') $q$, (now() at time zone 'utc')::date + 1), 'measurement: tomorrow (UTC) is accepted');
reset role;
select t_ok((select count(*) from pg_constraint where conrelid = 'public.body_measurements'::regclass and contype = 'u') = 1
            and (select pg_get_constraintdef(oid) from pg_constraint where conname = 'body_measurements_one_per_day') = 'UNIQUE NULLS NOT DISTINCT (user_id, kind, side, measured_on)',
  'measurement: one unique key, (user_id, kind, side, measured_on) nulls not distinct');

-- =============================================================================================================
-- photo consent rows (F10): owner only
-- =============================================================================================================
delete from photo_consents where user_id in ('a1000000-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-000000000002');
set role authenticated;
-- before A has a row, so only the owner rule (not the one-row-per-account key) can stop it
select as_user('b2000000-0000-0000-0000-000000000002');
select t_err($q$ insert into photo_consents (user_id, version) values ('a1000000-0000-0000-0000-000000000001', 'x') $q$, 'consent: another account can''t record one for an account that has none', 'row-level security');
select as_user('a1000000-0000-0000-0000-000000000001');
insert into photo_consents (user_id, version) values ('a1000000-0000-0000-0000-000000000001', 'v1');
insert into photo_consents (user_id, version) values ('a1000000-0000-0000-0000-000000000001', 'v2') on conflict (user_id) do update set version = excluded.version, consented_at = now();
select t_ok((select count(*) = 1 and min(version) = 'v2' from photo_consents), 'consent: the owner records and updates one row');
select as_user('b2000000-0000-0000-0000-000000000002');
select t_ok((select count(*) from photo_consents) = 0, 'consent: another account can''t read it');
select t_err($q$ insert into photo_consents (user_id, version) values ('a1000000-0000-0000-0000-000000000001', 'x') $q$, 'consent: another account can''t write one for it', 'row-level security');
update photo_consents set version = 'hacked';
delete from photo_consents;
reset role;
select t_ok((select version from photo_consents where user_id = 'a1000000-0000-0000-0000-000000000001') = 'v2', 'consent: another account can''t change or delete it');
select t_consent('b2000000-0000-0000-0000-000000000002');

-- =============================================================================================================
-- withdraw_photo_consent (F10)
-- =============================================================================================================
set role authenticated;
select as_user('07000000-0000-0000-0000-000000000007');
select save_progress_photo('2026-10-01', 'front', '07000000-0000-0000-0000-000000000007/w1.jpg', '07000000-0000-0000-0000-000000000007/w1_t.jpg', 9, 9, 'upload', null);
select save_progress_photo('2026-10-02', 'back', '07000000-0000-0000-0000-000000000007/w2.jpg', '07000000-0000-0000-0000-000000000007/w2_t.jpg', 9, 9, 'upload', null);
update progress_photos set mask_path = '07000000-0000-0000-0000-000000000007/w2_m.png' where angle = 'back';
select t_ok(t_same(withdraw_photo_consent(), array['07000000-0000-0000-0000-000000000007/w1.jpg', '07000000-0000-0000-0000-000000000007/w1_t.jpg',
              '07000000-0000-0000-0000-000000000007/w2.jpg', '07000000-0000-0000-0000-000000000007/w2_m.png', '07000000-0000-0000-0000-000000000007/w2_t.jpg']),
  'withdraw: returns every file path of the account''s photos');
reset role;
select t_ok((select count(*) from progress_photo_sessions where user_id = '07000000-0000-0000-0000-000000000007') = 0
            and (select count(*) from progress_photos where user_id = '07000000-0000-0000-0000-000000000007') = 0
            and (select count(*) from photo_consents where user_id = '07000000-0000-0000-0000-000000000007') = 0
            and (select count(*) from photo_consents where user_id = 'a1000000-0000-0000-0000-000000000001') = 1
            and (select count(*) from progress_photo_sessions where user_id = 'b2000000-0000-0000-0000-000000000002') >= 1,
  'withdraw: leaves 0 dates, photos and consent rows for the account, and other accounts'' rows untouched');

-- =============================================================================================================
-- limits (F5), lowered for the test, always exercised as the signed-in client
-- =============================================================================================================
update photo_limits set sessions = 3, files = 4, bytes = 1000;
-- a bucket with an open rule, to show the limits only concern progress-photos
insert into storage.buckets (id, name, public) values ('other-test', 'other-test', false) on conflict do nothing;
create policy "other-test: anyone signed in" on storage.objects for insert to authenticated with check (bucket_id = 'other-test');
set role authenticated;
select as_user('c3000000-0000-0000-0000-000000000003');
select t_does($q$ insert into progress_photo_sessions (taken_on) values ('2026-01-01') $q$, 'limits: the 1st date, inserted by the signed-in client, is accepted');
select t_does($q$ insert into progress_photo_sessions (taken_on) values ('2026-01-02') $q$, 'limits: the 2nd date is accepted');
select t_does($q$ insert into progress_photo_sessions (taken_on) values ('2026-01-03') $q$, 'limits: the 3rd date is accepted');
select t_hint($q$ insert into progress_photo_sessions (taken_on) values ('2026-01-04') $q$, 'limits: the 4th date is refused with photo_session_limit (not permission denied)', 'photo_session_limit');
select as_user('d4000000-0000-0000-0000-000000000004');
select t_does($q$ select save_progress_photo('2026-02-01', 'front', 'd4000000-0000-0000-0000-000000000004/1.jpg', 'd4000000-0000-0000-0000-000000000004/1_t.jpg', 9, 9, 'upload', null) $q$, 'limits: save_progress_photo''s first date is accepted');
select save_progress_photo('2026-02-02', 'front', 'd4000000-0000-0000-0000-000000000004/2.jpg', 'd4000000-0000-0000-0000-000000000004/2_t.jpg', 9, 9, 'upload', null);
select save_progress_photo('2026-02-03', 'front', 'd4000000-0000-0000-0000-000000000004/3.jpg', 'd4000000-0000-0000-0000-000000000004/3_t.jpg', 9, 9, 'upload', null);
select t_hint($q$ select save_progress_photo('2026-02-04', 'front', 'd4000000-0000-0000-0000-000000000004/4.jpg', 'd4000000-0000-0000-0000-000000000004/4_t.jpg', 9, 9, 'upload', null) $q$,
  'limits: save_progress_photo''s (limit+1)th date is refused with photo_session_limit', 'photo_session_limit');
select t_does($q$ select save_progress_photo('2026-02-03', 'side', 'd4000000-0000-0000-0000-000000000004/3s.jpg', 'd4000000-0000-0000-0000-000000000004/3s_t.jpg', 9, 9, 'upload', null) $q$,
  'limits: at the date limit, a new angle on an existing date is accepted');
select t_does($q$ select save_progress_photo('2026-02-03', 'front', 'd4000000-0000-0000-0000-000000000004/3b.jpg', 'd4000000-0000-0000-0000-000000000004/3b_t.jpg', 9, 9, 'upload', null, true) $q$,
  'limits: at the date limit, replacing a photo on an existing date is accepted');
select t_ok((select count(*) from progress_photo_sessions) = 3 and (select count(*) from progress_photos) = 4, 'limits: still 3 dates, now 4 photos');
-- an insert for a date the account already has passes the guard and is left to ON CONFLICT (two saves of one new date
-- racing: the second one's insert finds the first one's row), even at the limit
select t_does($q$ insert into progress_photo_sessions (taken_on) values ('2026-02-03') on conflict (user_id, taken_on) do nothing $q$,
  'limits: at the date limit, an insert for a date the account already has (on conflict do nothing) is not refused');
select t_ok((select count(*) from progress_photo_sessions) = 3, 'limits: still 3 dates after it');
select as_user('e5000000-0000-0000-0000-000000000005');
select t_does($q$ insert into progress_photo_sessions (taken_on) values ('2026-01-01') $q$, 'limits: another account still adds its first date while the others are at the limit');
-- files and bytes
select as_user('c3000000-0000-0000-0000-000000000003');
insert into storage.objects (bucket_id, name, metadata) select 'progress-photos', 'c3000000-0000-0000-0000-000000000003/f' || g || '.jpg', '{"size": 10, "mimetype": "image/jpeg"}' from generate_series(1, 4) g;
select t_ok((select count(*) from storage.objects) = 4, 'limits: files up to the file limit are accepted');
select t_err($q$ insert into storage.objects (bucket_id, name, metadata) values ('progress-photos', 'c3000000-0000-0000-0000-000000000003/f5.jpg', '{"size": 10, "mimetype": "image/jpeg"}') $q$,
  'limits: one more file than the limit is refused', 'row-level security');
select t_does($q$ insert into storage.objects (bucket_id, name) values ('other-test', 'c3000000-0000-0000-0000-000000000003/elsewhere.jpg') $q$, 'limits: another bucket is unaffected');
select as_user('e5000000-0000-0000-0000-000000000005');
insert into storage.objects (bucket_id, name, metadata) values ('progress-photos', 'e5000000-0000-0000-0000-000000000005/b1.jpg', '{"size": 600, "mimetype": "image/jpeg"}');
insert into storage.objects (bucket_id, name, metadata) values ('progress-photos', 'e5000000-0000-0000-0000-000000000005/b2.jpg', '{"size": 500, "mimetype": "image/jpeg"}');
select t_err($q$ insert into storage.objects (bucket_id, name, metadata) values ('progress-photos', 'e5000000-0000-0000-0000-000000000005/b3.jpg', '{"size": 1, "mimetype": "image/jpeg"}') $q$,
  'limits: once the bytes reach the limit, the next file is refused', 'row-level security');
select t_ok((select (u->>'sessions')::int = 1 and (u->>'files')::int = 2 and (u->>'bytes')::bigint = 1100 and (u->'limits'->>'sessions')::int = 3
                    and (u->'limits'->>'files')::int = 4 and (u->'limits'->>'bytes')::bigint = 1000 from (select photo_usage() u) x),
  'usage: photo_usage() returns the caller''s own dates, files and bytes, and the limits');
select t_err($q$ select public.photo_limit('sessions') $q$, 'limits: signed-in users can''t call photo_limit', 'permission denied');
reset role;
update photo_limits set sessions = 1100, files = 10000, bytes = 5368709120;
-- each file: 4 MB at most, JPEG or PNG (when Storage records size and type with the row)
set role authenticated;
select as_user('a1000000-0000-0000-0000-000000000001');
select t_err($q$ insert into storage.objects (bucket_id, name, metadata) values ('progress-photos', 'a1000000-0000-0000-0000-000000000001/big.jpg', '{"size": 4194305, "mimetype": "image/jpeg"}') $q$,
  'limits: a file over 4 MB is refused', 'row-level security');
select t_err($q$ insert into storage.objects (bucket_id, name, metadata) values ('progress-photos', 'a1000000-0000-0000-0000-000000000001/x.webp', '{"size": 100, "mimetype": "image/webp"}') $q$,
  'limits: a file that isn''t JPEG or PNG is refused', 'row-level security');
select t_does($q$ insert into storage.objects (bucket_id, name, metadata) values ('progress-photos', 'a1000000-0000-0000-0000-000000000001/max.png', '{"size": 4194304, "mimetype": "image/png"}') $q$,
  'limits: a 4 MB PNG is accepted');
-- signed out
set role anon;
select as_user(null);
select t_err($q$ select public.photo_usage() $q$, 'signed out: photo_usage is denied', 'permission denied');
select t_err($q$ select public.photo_storage_ok() $q$, 'signed out: photo_storage_ok is denied', 'permission denied');
select t_err($q$ select public.save_progress_photo('2026-01-01', 'front', 'x/a.jpg', 'x/b.jpg', 1, 1, 'upload', null) $q$, 'signed out: save_progress_photo is denied', 'permission denied');
select t_err($q$ select public.delete_progress_photos('5e550000-0000-0000-0000-00000000000b') $q$, 'signed out: delete_progress_photos is denied', 'permission denied');
select t_err($q$ select public.withdraw_photo_consent() $q$, 'signed out: withdraw_photo_consent is denied', 'permission denied');
select t_err($q$ select * from public.photo_orphans() $q$, 'signed out: photo_orphans is denied', 'permission denied');
reset role;

-- =============================================================================================================
-- photo_orphans (F8): files of deleted accounts, and unreferenced files older than 24 hours
-- =============================================================================================================
insert into progress_photo_sessions (id, user_id, taken_on) values ('5e550000-0000-0000-0000-0000000000a2', 'a1000000-0000-0000-0000-000000000001', '2026-09-01');
insert into progress_photos (user_id, session_id, angle, path, thumb_path, mask_path, source) values ('a1000000-0000-0000-0000-000000000001', '5e550000-0000-0000-0000-0000000000a2', 'front',
  'a1000000-0000-0000-0000-000000000001/kept.jpg', 'a1000000-0000-0000-0000-000000000001/kept_t.jpg', 'a1000000-0000-0000-0000-000000000001/kept_m.png', 'upload');
insert into storage.objects (bucket_id, name, created_at) values
  ('progress-photos', '99999999-9999-4999-8999-999999999999/gone.jpg', now()),
  ('progress-photos', 'a1000000-0000-0000-0000-000000000001/old-orphan.jpg', now() - interval '25 hours'),
  ('progress-photos', 'a1000000-0000-0000-0000-000000000001/young-orphan.jpg', now() - interval '1 hour'),
  ('progress-photos', 'a1000000-0000-0000-0000-000000000001/kept.jpg', now() - interval '30 days'),
  ('progress-photos', 'a1000000-0000-0000-0000-000000000001/kept_t.jpg', now() - interval '30 days'),
  ('progress-photos', 'a1000000-0000-0000-0000-000000000001/kept_m.png', now() - interval '30 days'),
  ('other-test', '99999999-9999-4999-8999-999999999999/not-ours.jpg', now() - interval '30 days');
set role service_role;
create temp table t_orphans as select name from photo_orphans(1000);
select t_ok(t_same((select array_agg(name) from t_orphans), array['99999999-9999-4999-8999-999999999999/gone.jpg', 'a1000000-0000-0000-0000-000000000001/old-orphan.jpg']),
  'orphans: the files of an account that no longer exists, and unreferenced files older than 24 h; not referenced files, files younger than 24 h or other buckets');
select t_ok((select count(*) from photo_orphans(1)) = 1, 'orphans: p_limit caps the batch');
reset role;
set role authenticated;
select as_user('a1000000-0000-0000-0000-000000000001');
select t_err($q$ select * from public.photo_orphans() $q$, 'orphans: signed-in users are denied', 'permission denied');
reset role;

-- =============================================================================================================
-- the default limits agree with each other: 1,100 dates x 3 angles x 3 files at 1.2 MB, 50 KB and 50 KB
-- =============================================================================================================
insert into progress_photo_sessions (user_id, taken_on) select 'f6000000-0000-0000-0000-000000000006', date '2020-01-01' + g from generate_series(0, 1098) g;
insert into storage.objects (bucket_id, name, metadata)
select 'progress-photos', 'f6000000-0000-0000-0000-000000000006/' || g || '_' || a || f.suffix, jsonb_build_object('size', f.size, 'mimetype', f.mime)
  from generate_series(0, 1099) g, unnest(array['front', 'side', 'back']) a,
       (values ('.jpg', 1200000, 'image/jpeg'), ('_t.jpg', 50000, 'image/jpeg'), ('_m.png', 50000, 'image/png')) f(suffix, size, mime)
 where not (g = 1099 and a = 'back' and f.suffix = '_m.png');
set role authenticated;
select as_user('f6000000-0000-0000-0000-000000000006');
select t_does(format($q$ insert into progress_photo_sessions (taken_on) values (%L) $q$, date '2020-01-01' + 1099), 'default limits: the 1,100th date is accepted');
select t_does($q$ insert into storage.objects (bucket_id, name, metadata) values ('progress-photos', 'f6000000-0000-0000-0000-000000000006/1099_back_m.png', '{"size": 50000, "mimetype": "image/png"}') $q$,
  'default limits: the 9,900th file (about 4.3 GB in all) is still within the file and byte limits');
select t_hint(format($q$ insert into progress_photo_sessions (taken_on) values (%L) $q$, date '2020-01-01' + 1100), 'default limits: the 1,101st date is refused with photo_session_limit', 'photo_session_limit');
select t_ok((select (u->>'sessions')::int = 1100 and (u->>'files')::int = 9900 and (u->>'bytes')::bigint = 4290000000 from (select photo_usage() u) x),
  'default limits: photo_usage counts 1,100 dates, 9,900 files and 4,290,000,000 bytes');
reset role;

-- deleting an account deletes its rows
delete from auth.users where id = 'b2000000-0000-0000-0000-000000000002';
select t_ok((select count(*) from progress_photo_sessions where user_id = 'b2000000-0000-0000-0000-000000000002') = 0
            and (select count(*) from photo_consents where user_id = 'b2000000-0000-0000-0000-000000000002') = 0,
  'deleting an account deletes its dates, photos and consent row');

select (case when ok then 't' else 'f' end) || '|' || msg from t_results order by n;

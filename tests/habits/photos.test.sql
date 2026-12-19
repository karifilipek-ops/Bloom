-- Progress photos and measurement details (007), run after 001, the main site tables, 005, 006 and 007 twice.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create table t_results (n serial, ok boolean, msg text);
grant all on t_results to authenticated, anon, service_role;
grant usage, select on sequence t_results_n_seq to authenticated, anon, service_role;
create function t_ok(c boolean, m text) returns void language sql as $$ insert into t_results (ok, msg) values (coalesce(c, false), m) $$;
create function t_err(q text, m text, pattern text default null) returns void language plpgsql as $$
begin
  execute q;
  perform t_ok(false, m || ' (no error)');
exception when others then
  perform t_ok(pattern is null or sqlerrm ~* pattern, m || ' [' || sqlerrm || ']');
end $$;
grant execute on function t_ok(boolean, text), t_err(text, text, text) to authenticated, anon, service_role;
create function as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false); end $$;
grant execute on function as_user(uuid) to authenticated, anon, service_role;
insert into auth.users (id, email, email_confirmed_at) values
  ('a1000000-0000-0000-0000-000000000001', 'a@example.test', now()), ('b2000000-0000-0000-0000-000000000002', 'b@example.test', now());
select t_consent(id) from auth.users;  -- health-data consent for the test accounts (tests/lib/consent-helper.sql)

select t_ok((select not public from storage.buckets where id = 'progress-photos'), 'storage: the progress-photos bucket is private');
select t_ok((select file_size_limit = 10485760 and allowed_mime_types @> array['image/jpeg'] from storage.buckets where id = 'progress-photos'), 'storage: images only, 10 MB at most');

-- ---------- A's photos ----------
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

-- ---------- B can't see or touch A's ----------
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
reset role;

-- ---------- edits and deleting ----------
set role authenticated;
select as_user('a1000000-0000-0000-0000-000000000001');
update progress_photos set adjust = '{"x":0.05,"y":-0.02,"s":1.1,"r":-2}';
select t_ok((select (adjust->>'s')::numeric = 1.1 from progress_photos), 'owner: saves an alignment (position, scale, rotation)');
update progress_photo_sessions set taken_on = '2026-10-30';
select t_ok((select taken_on = '2026-10-30' from progress_photo_sessions), 'owner: changes the session date');
delete from progress_photo_sessions where id = '5e550000-0000-0000-0000-00000000000a';
select t_ok((select count(*) from progress_photos) = 0, 'deleting a session deletes its photo rows');
reset role;
delete from auth.users where id = 'b2000000-0000-0000-0000-000000000002';
select t_ok((select count(*) from progress_photo_sessions where user_id = 'b2000000-0000-0000-0000-000000000002') = 0, 'deleting an account deletes its sessions');

-- ---------- measurement side and method ----------
set role authenticated;
select as_user('a1000000-0000-0000-0000-000000000001');
insert into body_measurements (kind, measured_on, value, unit, side, method) values ('arm', '2026-11-01', 15.2, 'in', 'right', 'mid_relaxed');
select t_ok((select side = 'right' and method = 'mid_relaxed' from body_measurements), 'measurement: keeps the side and the method');
select t_err($q$ insert into body_measurements (kind, measured_on, value, unit, side) values ('thigh', '2026-11-01', 23, 'in', 'middle') $q$, 'measurement: side is left or right', 'check');
reset role;

select (case when ok then 't' else 'f' end) || '|' || msg from t_results order by n;

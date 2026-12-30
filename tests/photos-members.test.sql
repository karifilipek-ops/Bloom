-- Progress photos and measurements are members only on staging (F4): the staging gate's restrictive "members only"
-- rules on body_measurements, progress_photo_sessions, progress_photos, photo_consents and the progress-photos files.
-- An uninvited account and a revoked one read nothing (0 rows) and every write is refused or changes nothing; an
-- invited member keeps its own rows (the control); objects in another bucket are untouched by the photo rule.
-- Run by tests/photos-members.test.js on a throwaway LOCAL database built as the staging shape.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create table t_results (n serial, ok boolean, msg text);
grant all on t_results to authenticated, anon, service_role;
grant usage, select on sequence t_results_n_seq to authenticated, anon, service_role;
create function t_ok(c boolean, m text) returns void language sql as $$ insert into t_results (ok, msg) values (coalesce(c, false), m) $$;
create function t_err(q text, m text, pattern text default null) returns void language plpgsql as $$
begin execute q; perform t_ok(false, m || ' (no error)');
exception when others then perform t_ok(pattern is null or sqlerrm ~* pattern, m || ' [' || sqlerrm || ']'); end $$;
create function t_count(q text) returns bigint language plpgsql as $$ declare n bigint; begin execute 'select count(*) from (' || q || ') x' into n; return n; end $$;
-- the number of rows a statement changed (0 when the rules filter every row out)
create function t_rows(q text) returns bigint language plpgsql as $$ declare n bigint; begin execute q; get diagnostics n = row_count; return n; end $$;
grant execute on function t_ok(boolean, text), t_err(text, text, text), t_count(text), t_rows(text) to authenticated, anon, service_role;
create function as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false); end $$;
grant execute on function as_user(uuid) to authenticated, anon, service_role;

insert into auth.users (id, email, email_confirmed_at) values
  ('a1111111-0000-0000-0000-000000000001', 'photo-member@example.test', now()),
  ('b2222222-0000-0000-0000-000000000002', 'photo-revoked@example.test', now()),
  ('c3333333-0000-0000-0000-000000000003', 'photo-uninvited@example.test', now());
select member_invite('photo-member@example.test');
select member_invite('photo-revoked@example.test');
-- health-data consent first (X6's consent trigger on the health tables); the photo consent rows are written below
insert into health_consents (user_id, version)
  select u, 'test' from (values ('a1111111-0000-0000-0000-000000000001'::uuid), ('b2222222-0000-0000-0000-000000000002'), ('c3333333-0000-0000-0000-000000000003')) v(u);

-- every account has a date, a photo, a measurement, a consent row and a file (written by the service, as before a revoke)
insert into progress_photo_sessions (id, user_id, taken_on) values
  ('51111111-0000-0000-0000-000000000001', 'a1111111-0000-0000-0000-000000000001', '2026-11-01'),
  ('52222222-0000-0000-0000-000000000002', 'b2222222-0000-0000-0000-000000000002', '2026-11-01'),
  ('53333333-0000-0000-0000-000000000003', 'c3333333-0000-0000-0000-000000000003', '2026-11-01');
insert into progress_photos (user_id, session_id, angle, path, thumb_path, source)
  select u, s, 'front', u || '/a.jpg', u || '/a_t.jpg', 'upload' from (values
    ('a1111111-0000-0000-0000-000000000001'::uuid, '51111111-0000-0000-0000-000000000001'::uuid),
    ('b2222222-0000-0000-0000-000000000002', '52222222-0000-0000-0000-000000000002'),
    ('c3333333-0000-0000-0000-000000000003', '53333333-0000-0000-0000-000000000003')) v(u, s);
insert into body_measurements (user_id, kind, measured_on, value, unit)
  select u, 'waist', '2026-11-01', 34, 'in' from (values ('a1111111-0000-0000-0000-000000000001'::uuid), ('b2222222-0000-0000-0000-000000000002'), ('c3333333-0000-0000-0000-000000000003')) v(u);
insert into photo_consents (user_id, version)
  select u, 'v1' from (values ('a1111111-0000-0000-0000-000000000001'::uuid), ('b2222222-0000-0000-0000-000000000002'), ('c3333333-0000-0000-0000-000000000003')) v(u);
insert into storage.buckets (id, name) values ('other', 'other') on conflict do nothing;
insert into storage.objects (bucket_id, name, owner)
  select 'progress-photos', u || '/a.jpg', u from (values ('a1111111-0000-0000-0000-000000000001'::uuid), ('b2222222-0000-0000-0000-000000000002'), ('c3333333-0000-0000-0000-000000000003')) v(u);
-- another bucket with an open rule of its own: the photo rule must not reach it
create policy "test: other bucket open" on storage.objects for all to authenticated using (bucket_id = 'other') with check (bucket_id = 'other');

select member_revoke('photo-revoked@example.test');

-- ===== the control: an invited member sees and changes its own rows and file =====
set role authenticated; select as_user('a1111111-0000-0000-0000-000000000001');
select t_ok(t_count('select * from progress_photo_sessions') = 1 and t_count('select * from progress_photos') = 1 and t_count('select * from body_measurements') = 1
  and t_count('select * from photo_consents') = 1 and t_count($q$ select * from storage.objects where bucket_id = 'progress-photos' $q$) = 1,
  'member: reads its own date, photo, measurement, consent row and file');
select t_ok(t_rows($q$ update body_measurements set value = 33 $q$) = 1, 'member: changes its own measurement');
reset role;

-- ===== uninvited and revoked accounts =====
create function t_denied(who uuid, label text) returns void language plpgsql as $$
declare me text := who::text;
begin
  perform as_user(who);
  -- reads: nothing, although each account has rows
  perform t_ok(t_count('select * from progress_photo_sessions') = 0, label || ': reads 0 photo dates');
  perform t_ok(t_count('select * from progress_photos') = 0, label || ': reads 0 photos');
  perform t_ok(t_count('select * from body_measurements') = 0, label || ': reads 0 measurements');
  perform t_ok(t_count('select * from photo_consents') = 0, label || ': reads 0 photo consent rows');
  perform t_ok(t_count($q$ select * from storage.objects where bucket_id = 'progress-photos' $q$) = 0, label || ': lists 0 progress-photos files');
  -- inserts: refused
  perform t_err(format($q$ insert into progress_photo_sessions (user_id, taken_on) values (%L, '2026-11-02') $q$, me), label || ': cannot add a photo date', 'row-level security');
  perform t_err(format($q$ insert into progress_photos (user_id, session_id, angle, path, thumb_path, source) values (%L, (select id from public.progress_photo_sessions limit 1), 'side', %L, %L, 'upload') $q$, me, me || '/b.jpg', me || '/b_t.jpg'),
    label || ': cannot add a photo', 'row-level security|null value|violates');
  perform t_err(format($q$ insert into body_measurements (user_id, kind, measured_on, value, unit) values (%L, 'hips', '2026-11-02', 40, 'in') $q$, me), label || ': cannot add a measurement', 'row-level security');
  perform t_err(format($q$ insert into photo_consents (user_id, version) values (%L, 'v2') $q$, me), label || ': cannot write a photo consent row', 'row-level security|duplicate');
  perform t_err(format($q$ insert into storage.objects (bucket_id, name, owner) values ('progress-photos', %L, %L) $q$, me || '/c.jpg', me), label || ': cannot upload a progress-photos file', 'row-level security');
  -- updates and deletes: no row is reachable, so nothing changes
  perform t_ok(t_rows($q$ update progress_photo_sessions set taken_on = '2026-11-03' $q$) = 0, label || ': changes 0 photo dates');
  perform t_ok(t_rows($q$ update progress_photos set adjust = '{"x": 0.1}' $q$) = 0, label || ': changes 0 photos');
  perform t_ok(t_rows($q$ update body_measurements set value = 1 $q$) = 0, label || ': changes 0 measurements');
  perform t_ok(t_rows($q$ update photo_consents set version = 'v9' $q$) = 0, label || ': changes 0 photo consent rows');
  perform t_ok(t_rows($q$ update storage.objects set name = name || '.x' where bucket_id = 'progress-photos' $q$) = 0, label || ': renames 0 progress-photos files');
  perform t_ok(t_rows($q$ delete from progress_photos $q$) = 0 and t_rows($q$ delete from progress_photo_sessions $q$) = 0, label || ': deletes 0 photos and dates');
  perform t_ok(t_rows($q$ delete from body_measurements $q$) = 0, label || ': deletes 0 measurements');
  perform t_ok(t_rows($q$ delete from photo_consents $q$) = 0, label || ': deletes 0 photo consent rows');
  perform t_ok(t_rows($q$ delete from storage.objects where bucket_id = 'progress-photos' $q$) = 0, label || ': deletes 0 progress-photos files');
  -- another bucket: the photo rule doesn't reach it
  perform t_ok(t_rows(format($q$ insert into storage.objects (bucket_id, name, owner) values ('other', %L, %L) $q$, me || '/o.txt', me)) = 1
    and t_count($q$ select * from storage.objects where bucket_id = 'other' $q$) >= 1
    and t_rows(format($q$ delete from storage.objects where bucket_id = 'other' and name = %L $q$, me || '/o.txt')) = 1, label || ': objects in another bucket are unaffected (add, list, delete)');
end $$;
grant execute on function t_denied(uuid, text) to authenticated;

set role authenticated; select t_denied('c3333333-0000-0000-0000-000000000003', 'uninvited'); reset role;
set role authenticated; select t_denied('b2222222-0000-0000-0000-000000000002', 'revoked'); reset role;

-- nothing the refused accounts tried got through: their rows and files are exactly as written
select t_ok((select count(*) from progress_photo_sessions where user_id in ('b2222222-0000-0000-0000-000000000002', 'c3333333-0000-0000-0000-000000000003') and taken_on = '2026-11-01') = 2
  and (select count(*) from progress_photos where user_id in ('b2222222-0000-0000-0000-000000000002', 'c3333333-0000-0000-0000-000000000003') and adjust = '{}'::jsonb) = 2
  and (select count(*) from body_measurements where user_id in ('b2222222-0000-0000-0000-000000000002', 'c3333333-0000-0000-0000-000000000003') and value = 34) = 2
  and (select count(*) from photo_consents where version = 'v1' and user_id in ('b2222222-0000-0000-0000-000000000002', 'c3333333-0000-0000-0000-000000000003')) = 2
  and (select count(*) from storage.objects where bucket_id = 'progress-photos' and name ~ '^(b2222222|c3333333)-0000-0000-0000-00000000000[23]/a\.jpg$') = 2
  and (select count(*) from storage.objects where bucket_id = 'progress-photos') = 3,
  'afterwards: the uninvited and revoked accounts'' rows and files are untouched, and nothing was added');

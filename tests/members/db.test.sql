-- Invite-only members beta (the staging gate, supabase/staging/overlay/010_staging_gate.sql), on a throwaway LOCAL
-- Postgres database built as the staging shape (supabase-stub.sql, tests/lib/mark-staging.sql, then the --list files).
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
grant execute on function t_ok(boolean, text), t_err(text, text, text), t_count(text) to authenticated, anon, service_role;
create function as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false); end $$;
grant execute on function as_user(uuid) to authenticated, anon, service_role;

insert into auth.users (id, email, email_confirmed_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'member-a@example.test', now()),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'member-b@example.test', now()),
  ('cccccccc-0000-0000-0000-000000000003', 'uninvited@example.test', now()),
  ('dddddddd-0000-0000-0000-000000000004', 'tester@example.test', now()),
  ('eeeeeeee-0000-0000-0000-000000000005', 'unverified@example.test', null);
-- health-data consent for every account that writes health rows (tests/lib/consent-helper.sql), so the checks below
-- test the members-only rule, not the consent trigger
select t_consent(id) from auth.users where id in ('aaaaaaaa-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002', 'cccccccc-0000-0000-0000-000000000003', 'dddddddd-0000-0000-0000-000000000004', 'eeeeeeee-0000-0000-0000-000000000005');
-- the member records photo consent in the photo checks below (t_consent also gives it, now that photo_consents exists)
delete from photo_consents where user_id = 'bbbbbbbb-0000-0000-0000-000000000002';
-- administrator: invites (case and spaces don't matter), the unverified address too (it must still not count)
select member_invite(' Member-A@Example.test ');
select member_invite('member-b@example.test');
select member_invite('unverified@example.test');
select habit_enroll_tester('tester@example.test');
select t_ok((select count(*) from member_invites) = 3, 'administrator invites by email (normalised)');
select t_ok((select count(*) from habit_testers) = 1, 'the Habits list has only the existing tester (an invitation adds no one)');

-- ===== clients can't see or change the invitation list =====
set role authenticated; select as_user('aaaaaaaa-0000-0000-0000-000000000001');
select t_err($q$ select * from member_invites $q$, 'member: cannot read the invitation list', 'permission denied');
select t_err($q$ select member_invite('x@example.test') $q$, 'member: cannot invite', 'permission denied');
select t_err($q$ select member_revoke('member-b@example.test') $q$, 'member: cannot revoke', 'permission denied');
select t_ok((member_me()->>'member')::boolean and not (member_me()->>'tester')::boolean, 'member A: member, not a Habits tester');

-- ===== nobody but the administrator can grant or change invitations =====
-- an ordinary signed-in account (uninvited C), straight at the table and through every function
select as_user('cccccccc-0000-0000-0000-000000000003');
select t_err($q$ insert into member_invites (email) values ('uninvited@example.test') $q$, 'signed in: cannot insert itself into the invitation list', 'permission denied');
select t_err($q$ update member_invites set revoked_at = null $q$, 'signed in: cannot un-revoke or edit invitations', 'permission denied');
select t_err($q$ delete from member_invites $q$, 'signed in: cannot delete invitations', 'permission denied');
select t_err($q$ select member_invite('uninvited@example.test') $q$, 'signed in: cannot call member_invite for itself', 'permission denied');
select t_err($q$ select member_revoke('member-b@example.test') $q$, 'signed in: cannot revoke someone else', 'permission denied');
select t_err($q$ update auth.users set email = 'member-b@example.test', email_confirmed_at = now() where id = 'cccccccc-0000-0000-0000-000000000003' $q$, 'signed in: cannot rewrite its own account email to an invited one', 'permission denied');
select t_err($q$ insert into habit_testers (user_id) values ('cccccccc-0000-0000-0000-000000000003') $q$, 'signed in: cannot add itself to the Habits list', 'permission denied');
select t_ok(not is_member(), 'signed in, uninvited: still not a member after all of that');
-- signed out
set role anon; select as_user(null);
select t_err($q$ select * from member_invites $q$, 'signed out: cannot read the invitation list', 'permission denied');
select t_err($q$ insert into member_invites (email) values ('anyone@example.test') $q$, 'signed out: cannot insert an invitation', 'permission denied');
select t_err($q$ update member_invites set revoked_at = null $q$, 'signed out: cannot edit invitations', 'permission denied');
select t_err($q$ delete from member_invites $q$, 'signed out: cannot delete invitations', 'permission denied');
select t_err($q$ select member_invite('anyone@example.test') $q$, 'signed out: cannot call member_invite', 'permission denied');
select t_err($q$ select member_revoke('member-a@example.test') $q$, 'signed out: cannot call member_revoke', 'permission denied');
select t_err($q$ select is_member() $q$, 'signed out: cannot call is_member', 'permission denied');
set role authenticated;
reset role;
select t_ok((select count(*) from member_invites) = 3 and (select count(*) from member_invites where revoked_at is null) = 3, 'the invitation list is exactly what the administrator wrote');
-- an email change that isn't confirmed yet never counts (Supabase keeps the old address until the new one is confirmed;
-- here the address is set directly with no confirmation, which is the worst case)
update auth.users set email = 'member-b@example.test', email_confirmed_at = null where id = 'cccccccc-0000-0000-0000-000000000003';
set role authenticated; select as_user('cccccccc-0000-0000-0000-000000000003');
select t_ok(not is_member(), 'an invited address without a confirmed email: not a member');
reset role;
update auth.users set email = 'uninvited@example.test', email_confirmed_at = now() where id = 'cccccccc-0000-0000-0000-000000000003';
set role authenticated; select as_user('aaaaaaaa-0000-0000-0000-000000000001');

-- ===== A and B each write their own records =====
insert into profiles (user_id, display_name, weight_goal, weight_goal_unit) values ('aaaaaaaa-0000-0000-0000-000000000001', 'A', 180, 'lb');
insert into weight_log (user_id, logged_on, weight, unit, note) values ('aaaaaaaa-0000-0000-0000-000000000001', current_date, 200.0, 'lb', 'A note');
insert into saved_results (user_id, calculator, inputs, results, client_id) values ('aaaaaaaa-0000-0000-0000-000000000001', 'tdee', '{}', '{"g_cal":"2,000"}', 'a0000000-0000-0000-0000-0000000000a1');
select as_user('bbbbbbbb-0000-0000-0000-000000000002');
insert into profiles (user_id, display_name, weight_goal, weight_goal_unit) values ('bbbbbbbb-0000-0000-0000-000000000002', 'B', 150, 'lb');
insert into weight_log (user_id, logged_on, weight, unit, note) values ('bbbbbbbb-0000-0000-0000-000000000002', current_date, 160.0, 'lb', 'B note');
insert into saved_results (user_id, calculator, inputs, results, client_id) values ('bbbbbbbb-0000-0000-0000-000000000002', 'protein', '{}', '{"r_opt":"120"}', 'b0000000-0000-0000-0000-0000000000b1');
select t_ok(t_count('select * from weight_log') = 1 and (select note from weight_log) = 'B note', 'B reads only B''s weigh-ins (export reads the same rows)');
select t_ok(t_count('select * from saved_results') = 1 and t_count('select * from profiles') = 1, 'B reads only B''s results and profile');
select t_err($q$ insert into weight_log (user_id, logged_on, weight, unit) values ('aaaaaaaa-0000-0000-0000-000000000001', current_date - 1, 1, 'lb') $q$, 'B cannot write into A''s log', 'row-level security');
update weight_log set weight = 1 where user_id = 'aaaaaaaa-0000-0000-0000-000000000001';
delete from saved_results where client_id = 'a0000000-0000-0000-0000-0000000000a1';
reset role; select t_ok((select weight from weight_log where user_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 200.0 and (select count(*) from saved_results where client_id = 'a0000000-0000-0000-0000-0000000000a1') = 1, 'B''s edit and delete of A''s rows change nothing');

-- ===== uninvited (and unverified) accounts: public calculators only, no member data =====
set role authenticated; select as_user('cccccccc-0000-0000-0000-000000000003');
select t_ok(not (member_me()->>'member')::boolean, 'uninvited: member_me says not a member');
select t_err($q$ insert into saved_results (user_id, calculator, inputs, results, client_id) values ('cccccccc-0000-0000-0000-000000000003', 'tdee', '{}', '{}', 'c0000000-0000-0000-0000-0000000000c1') $q$, 'uninvited: cannot save a result (a pending save never lands)', 'row-level security');
select t_err($q$ insert into weight_log (user_id, logged_on, weight, unit) values ('cccccccc-0000-0000-0000-000000000003', current_date, 100, 'lb') $q$, 'uninvited: cannot log a weight', 'row-level security');
select t_err($q$ insert into profiles (user_id, display_name) values ('cccccccc-0000-0000-0000-000000000003', 'C') $q$, 'uninvited: cannot create a profile', 'row-level security');
select t_ok(t_count('select * from weight_log') = 0 and t_count('select * from saved_results') = 0 and t_count('select * from profiles') = 0, 'uninvited: reads nothing');
select as_user('eeeeeeee-0000-0000-0000-000000000005');
select t_ok(not is_member(), 'invited but unverified email: not a member');
set role anon; select as_user(null);
select t_err($q$ select * from weight_log $q$, 'signed out: no member data', 'permission denied');
select t_err($q$ select member_me() $q$, 'signed out: cannot ask member_me', 'permission denied');

-- ===== progress photos and photo consent: members only (the overlay's rule on photo_consents and the photo tables) =====
set role authenticated; select as_user('cccccccc-0000-0000-0000-000000000003');
select t_err($q$ select save_progress_photo('2026-11-01', 'front', 'cccccccc-0000-0000-0000-000000000003/a.jpg', 'cccccccc-0000-0000-0000-000000000003/a_t.jpg', 9, 9, 'upload', null) $q$,
  'uninvited: save_progress_photo is refused', 'row-level security');
select t_err($q$ insert into photo_consents (user_id, version) values ('cccccccc-0000-0000-0000-000000000003', 'v1') $q$, 'uninvited: cannot record photo consent', 'row-level security');
select t_ok(t_count('select * from progress_photo_sessions') = 0 and t_count('select * from photo_consents') = 0, 'uninvited: no photo date or consent row was written');
select as_user('bbbbbbbb-0000-0000-0000-000000000002');
insert into photo_consents (user_id, version) values ('bbbbbbbb-0000-0000-0000-000000000002', 'v1');
select save_progress_photo('2026-11-01', 'front', 'bbbbbbbb-0000-0000-0000-000000000002/a.jpg', 'bbbbbbbb-0000-0000-0000-000000000002/a_t.jpg', 9, 9, 'upload', null) is not null as saved \gset
select t_ok(t_count('select * from progress_photos') = 1 and t_count('select * from photo_consents') = 1, 'member: records photo consent and saves a photo through save_progress_photo');
reset role;
select t_ok((select count(*) from pg_policies where tablename = 'photo_consents' and policyname = 'members only' and permissive = 'RESTRICTIVE') = 1, 'photo_consents carries the restrictive members-only rule');

-- ===== the existing Habits tester keeps Profile and Weight =====
set role authenticated; select as_user('dddddddd-0000-0000-0000-000000000004');
select t_ok((member_me()->>'member')::boolean and (member_me()->>'tester')::boolean, 'existing Habits tester: member and tester');
insert into weight_log (user_id, logged_on, weight, unit) values ('dddddddd-0000-0000-0000-000000000004', current_date, 170, 'lb');
select t_ok(t_count('select * from weight_log') = 1, 'tester: own weigh-ins as before');

-- ===== revocation during an open session takes effect on the next request =====
select as_user('aaaaaaaa-0000-0000-0000-000000000001');
select t_ok(t_count('select * from weight_log') = 1, 'A before revocation: reads A''s log');
reset role; select member_revoke('member-a@example.test');
set role authenticated; select as_user('aaaaaaaa-0000-0000-0000-000000000001');
select t_ok(t_count('select * from weight_log') = 0 and t_count('select * from saved_results') = 0, 'A after revocation (same session): reads nothing');
select t_err($q$ insert into weight_log (user_id, logged_on, weight, unit) values ('aaaaaaaa-0000-0000-0000-000000000001', current_date - 2, 199, 'lb') $q$, 'A after revocation: cannot write', 'row-level security');
select t_ok(not (member_me()->>'member')::boolean, 'A after revocation: member_me says not a member');
reset role; select t_ok((select count(*) from weight_log where user_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 1, 'revocation keeps A''s data (nothing deleted)');
select member_invite('member-a@example.test');
set role authenticated; select as_user('aaaaaaaa-0000-0000-0000-000000000001');
select t_ok(t_count('select * from weight_log') = 1, 'invited again: A''s data is back');
-- ===== an existing Habits tester who is also invited, then revoked =====
reset role;
select member_invite('tester@example.test');
select t_ok((member_access_status('tester@example.test')->>'invited')::boolean and (member_access_status('tester@example.test')->>'habits_tester')::boolean, 'tester also invited: status shows both');
select member_revoke('tester@example.test');
set role authenticated; select as_user('dddddddd-0000-0000-0000-000000000004');
select t_ok(is_member() and (member_me()->>'tester')::boolean and t_count('select * from weight_log') = 1, 'invitation revoked, still a Habits tester: Profile, Weight and Habits stay (the tester rule is separate)');
reset role;
select t_ok((member_access_status('tester@example.test')->>'profile_and_weight_access')::boolean and (member_access_status('tester@example.test')->>'revoked')::boolean, 'status says: invitation revoked, access kept through the Habits list');
-- removing ALL access without deleting data: revoke the invitation AND take them off the Habits list
select habit_remove_tester('tester@example.test');
set role authenticated; select as_user('dddddddd-0000-0000-0000-000000000004');
select t_ok(not is_member() and not (member_me()->>'tester')::boolean, 'revoked and off the Habits list: no member access, no Habits access');
select t_ok(t_count('select * from weight_log') = 0 and t_count('select * from habits') = 0, 'they read nothing (weigh-ins, habits)');
reset role;
select t_ok((select count(*) from weight_log where user_id = 'dddddddd-0000-0000-0000-000000000004') = 1, 'their data is kept (nothing deleted)');
select t_ok(not (member_access_status('tester@example.test')->>'profile_and_weight_access')::boolean and not (member_access_status('tester@example.test')->>'habits_access')::boolean, 'status: no access of any kind');
-- giving it back: Habits list again restores both, exactly as before
select habit_enroll_tester('tester@example.test');
set role authenticated; select as_user('dddddddd-0000-0000-0000-000000000004');
select t_ok(is_member() and t_count('select * from weight_log') = 1, 'back on the Habits list: access and data back');
set role anon; select as_user(null);
select t_err($q$ select member_access_status('tester@example.test') $q$, 'signed out: cannot ask anyone''s access status', 'permission denied');
set role authenticated; select as_user('cccccccc-0000-0000-0000-000000000003');
select t_err($q$ select member_access_status('tester@example.test') $q$, 'signed in: cannot ask anyone''s access status', 'permission denied');
reset role;

-- ===== is_member_id: server-side only; on staging it is the invite allowlist =====
set role authenticated; select as_user('aaaaaaaa-0000-0000-0000-000000000001');
select t_err($q$ select is_member_id('aaaaaaaa-0000-0000-0000-000000000001') $q$, 'signed in: cannot call is_member_id (server-side only)', 'permission denied');
set role anon; select as_user(null);
select t_err($q$ select is_member_id('aaaaaaaa-0000-0000-0000-000000000001') $q$, 'signed out: cannot call is_member_id', 'permission denied');
reset role;
select t_ok(is_member_id('bbbbbbbb-0000-0000-0000-000000000002') and not is_member_id('cccccccc-0000-0000-0000-000000000003') and not is_member_id(null),
  'staging is_member_id follows the invitations (invited: yes; uninvited and null: no)');

-- ===== deleting an account by any route removes its invitation (trigger member_invites_on_user_delete) =====
insert into auth.users (id, email, email_confirmed_at) values
  ('f0000000-0000-0000-0000-000000000006', 'leaver-app@example.test', now()),
  ('f0000000-0000-0000-0000-000000000007', 'leaver-dashboard@example.test', now()),
  ('f0000000-0000-0000-0000-000000000008', 'stayer@example.test', now());
select member_invite('Leaver-App@example.test'); select member_invite('leaver-dashboard@example.test'); select member_invite('stayer@example.test');
set role authenticated; select as_user('f0000000-0000-0000-0000-000000000006');
select delete_my_account();
reset role; select as_user(null);
select t_ok(not exists (select 1 from member_invites where email = 'leaver-app@example.test') and not exists (select 1 from auth.users where id = 'f0000000-0000-0000-0000-000000000006'),
  'delete_my_account: the account and its invitation are gone');
delete from auth.users where id = 'f0000000-0000-0000-0000-000000000007';     -- the dashboard route (Authentication > Users > Delete user)
select t_ok(not exists (select 1 from member_invites where email = 'leaver-dashboard@example.test') and not exists (select 1 from auth.users where id = 'f0000000-0000-0000-0000-000000000007'),
  'deleting the user directly: the account and its invitation are gone');
select t_ok(exists (select 1 from member_invites where email = 'stayer@example.test' and revoked_at is null) and (select count(*) from member_invites) = 5,
  'every other invitation is kept');
select t_ok((select count(*) from pg_proc where proname = 'delete_my_account') = 1 and (select count(*) from pg_trigger where tgrelid = 'auth.users'::regclass and tgname = 'member_invites_on_user_delete') = 1,
  'one delete_my_account (the staging gate does not re-create it) and one invite-cleanup trigger');

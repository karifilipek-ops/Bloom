-- Database tests for the Habits migrations (staging build). Run by tests/habits/db.test.js on a throwaway local
-- Postgres database (never a Supabase project). Each check records a row in t_results; the runner prints them.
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

-- as a client: role + verified user id (what Supabase derives from the JWT)
create function as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false); end $$;
grant execute on function as_user(uuid) to authenticated, anon, service_role;

insert into auth.users (id, email, email_confirmed_at) values
  ('11111111-1111-1111-1111-111111111111', 'tester@example.test', now()),
  ('22222222-2222-2222-2222-222222222222', 'ordinary@example.test', now()),
  ('33333333-3333-3333-3333-333333333333', 'unverified@example.test', null),
  ('44444444-4444-4444-4444-444444444444', 'second-tester@example.test', now());
select t_consent(id) from auth.users;  -- health-data consent for the test accounts (tests/lib/consent-helper.sql)

-- ============ the Supabase stand-in ============
-- real Storage keeps each object's size and type in storage.objects.metadata (the F5 storage limit policy sums it)
select t_ok(exists (select 1 from information_schema.columns where table_schema = 'storage' and table_name = 'objects'
  and column_name = 'metadata' and data_type = 'jsonb'), 'the Supabase stub has storage.objects.metadata jsonb, like real Storage');

-- ============ allowlist ============
select t_ok((select count(*) from habit_testers) = 0, 'allowlist starts empty');
select t_err($q$ select habit_enroll_tester('unverified@example.test') $q$, 'unverified email cannot be enrolled', 'verified');
select habit_enroll_tester('Tester@Example.test');
select habit_enroll_tester('second-tester@example.test');
select t_ok((select count(*) from habit_testers) = 2, 'administrator enrolls by verified email (case-insensitive)');

-- ============ signed out ============
set role anon;
select as_user(null);
select t_err($q$ select * from habits $q$, 'anon: cannot read habits', 'permission denied');
select t_err($q$ select habit_me() $q$, 'anon: cannot call habit_me', 'permission denied');
select t_err($q$ select habit_create('{"name":"x","kind":"binary","cadence":"daily"}') $q$, 'anon: cannot create', 'permission denied');
reset role;

-- ============ ordinary signed-in account (not on the allowlist) ============
set role authenticated;
select as_user('22222222-2222-2222-2222-222222222222');
select t_ok((select habit_me()->>'tester') = 'false', 'ordinary account: habit_me says no access');
select t_ok(not habit_am_i_tester(), 'ordinary account: not a tester');
select t_err($q$ select habit_save_settings('America/Los_Angeles') $q$, 'ordinary account: cannot save settings', 'habits unavailable');
select t_err($q$ select habit_create('{"name":"x","kind":"binary","cadence":"daily"}') $q$, 'ordinary account: cannot create a habit', 'habits unavailable');
select t_err($q$ insert into habit_testers (user_id) values ('22222222-2222-2222-2222-222222222222') $q$, 'ordinary account: cannot add itself to the allowlist', 'permission denied');
select t_err($q$ select habit_enroll_tester('ordinary@example.test') $q$, 'ordinary account: cannot call enrollment', 'permission denied');
select t_err($q$ select * from habit_testers $q$, 'ordinary account: cannot read the allowlist', 'permission denied');
select t_err($q$ select * from habit_devices $q$, 'ordinary account: cannot read devices', 'permission denied');
select t_err($q$ select * from habit_dispatch $q$, 'ordinary account: cannot read the outbox', 'permission denied');
select t_err($q$ select habit_dispatch_claim() $q$, 'ordinary account: cannot run the sender', 'permission denied');
select t_err($q$ select habit_device_register('22222222-2222-2222-2222-222222222222', gen_random_uuid(), 'https://x', 'a', 'b') $q$, 'ordinary account: cannot register devices directly', 'permission denied');
reset role;

-- ============ tester ============
set role authenticated;
select as_user('11111111-1111-1111-1111-111111111111');
select t_ok((select habit_me()->>'tester') = 'true' and habit_me()->'settings' = 'null'::jsonb, 'tester: access, settings not set yet');
select t_err($q$ select habit_save_settings('+05:00') $q$, 'bad time zone rejected (offset)', 'invalid time zone');
select t_err($q$ select habit_save_settings('Mars/Base') $q$, 'bad time zone rejected (unknown)', 'invalid time zone');
select habit_save_settings('America/Los_Angeles');
select t_ok((select habit_me()->'settings'->>'time_zone') = 'America/Los_Angeles', 'tester: time zone saved');
select t_err($q$ insert into habits (user_id, name, kind, cadence, start_date) values (auth.uid(), 'x', 'binary', 'daily', current_date) $q$, 'tester: direct table writes refused (functions only)', 'permission denied');

create temp table ids (k text primary key, id uuid);
grant all on ids to authenticated, service_role;
insert into ids select 'walk', (habit_create('{"name":"Go for a walk","kind":"amount","unit":"min","target":20,"quick_add":5,"cadence":"daily","days":127,"reminder_enabled":true,"reminder_time":"18:00"}')->>'id')::uuid;
insert into ids select 'creatine', (habit_create('{"name":"Take creatine","kind":"binary","cadence":"daily","days":127}')->>'id')::uuid;
insert into ids select 'train', (habit_create('{"name":"Train","kind":"binary","cadence":"weekly","target":3,"reminder_enabled":true,"reminder_time":"17:30","reminder_days":31}')->>'id')::uuid;
select t_ok((select count(*) from habits) = 3, 'tester: three habits created and readable');
select t_err($q$ select habit_create('{"name":"Bad","kind":"binary","cadence":"weekly","target":9}') $q$, 'weekly target above 7 rejected', '1-7');
select t_err($q$ select habit_create('{"name":"   ","kind":"binary","cadence":"daily"}') $q$, 'blank name rejected', 'check');

-- idempotent creation
select habit_create('{"name":"Fruit","kind":"binary","cadence":"daily","request_id":"aaaaaaaa-0000-0000-0000-000000000001"}');
select habit_create('{"name":"Fruit","kind":"binary","cadence":"daily","request_id":"aaaaaaaa-0000-0000-0000-000000000001"}');
select t_ok((select count(*) from habits where name = 'Fruit') = 1, 'retried create with the same request id makes one habit');

-- binary: explicit desired state, undo, version conflict
do $$ declare id uuid := (select id from ids where k = 'creatine'); t date := (habit_me()->>'today')::date; r jsonb;
begin
  r := habit_set_done(id, t, true, 0);
  perform t_ok((r->>'value')::int = 1 and (r->>'version')::int = 1, 'binary: done');
  r := habit_set_done(id, t, true, 0);
  perform t_ok((r->>'changed') = 'false', 'binary: asking for done again changes nothing (not a toggle)');
  r := habit_set_done(id, t, false, 1);
  perform t_ok((r->>'value')::int = 0, 'binary: undo');
  r := habit_set_done(id, t, true, 0);
  perform t_ok((r->>'conflict') = 'true' and (r->>'value')::int = 0, 'binary: stale version is reported as a conflict, nothing changed');
  perform t_err(format('select habit_set_done(%L, %L, true)', id, t + 1), 'binary: future date refused', 'future');
  perform t_err(format('select habit_set_done(%L, %L, true)', id, t - 1), 'binary: date before the habit started refused', 'before');
end $$;

-- binary: a check and a quick Undo, in the order the page sends them. The page waits for the first answer and sends the
-- Undo with the version that answer returned, so the Undo lands (no conflict). Sending both with the version the page
-- had before the check (what the page did before its write queue) is refused as a conflict and leaves the habit done.
do $$ declare id uuid := (select id from habits where name = 'Fruit'); t date := (habit_me()->>'today')::date; r jsonb; v int;
begin
  r := habit_set_done(id, t, true, 0);
  r := habit_set_done(id, t, false, (r->>'version')::int);
  perform t_ok((r->>'value')::int = 0 and coalesce(r->>'conflict', 'false') = 'false' and r->>'changed' = 'true', 'binary: check, then Undo with the version the check returned: value 0, no conflict');
  r := habit_set_done(id, t, true, (r->>'version')::int);
  r := habit_set_done(id, t, false, (r->>'version')::int);
  r := habit_set_done(id, t, true, (r->>'version')::int);
  perform t_ok((r->>'value')::int = 1 and coalesce(r->>'conflict', 'false') = 'false', 'binary: done, Undo, done in sequence ends done, no conflict');
  r := habit_set_done(id, t, false, (r->>'version')::int);
  v := (r->>'version')::int;
  r := habit_set_done(id, t, true, v);
  r := habit_set_done(id, t, false, v);
  perform t_ok((r->>'conflict') = 'true' and (r->>'value')::int = 1, 'binary: an Undo sent with the version from before its check is a conflict (why the page queues writes)');
  r := habit_set_done(id, t, false, (r->>'version')::int);
  perform t_ok((r->>'value')::int = 0, 'binary: Fruit back to not done');
end $$;

-- amounts: idempotent quick add, explicit edit, above-target kept
do $$ declare id uuid := (select id from ids where k = 'walk'); t date := (habit_me()->>'today')::date; r jsonb;
begin
  r := habit_add_amount(id, t, 5, 'bbbbbbbb-0000-0000-0000-000000000001');
  r := habit_add_amount(id, t, 5, 'bbbbbbbb-0000-0000-0000-000000000001');
  perform t_ok((r->>'value')::int = 5 and r->>'replayed' = 'true', 'amount: a retried quick add counts once');
  r := habit_add_amount(id, t, 5, 'bbbbbbbb-0000-0000-0000-000000000002');
  perform t_ok((r->>'value')::int = 10, 'amount: a new quick add adds');
  r := habit_set_amount(id, t, 35, (r->>'version')::int);
  perform t_ok((r->>'value')::int = 35, 'amount: above the target is kept (35 of 20)');
  r := habit_add_amount(id, t, -50, 'bbbbbbbb-0000-0000-0000-000000000003');
  perform t_ok((r->>'value')::int = 0, 'amount: never below zero');
  perform t_err(format('select habit_set_amount(%L, %L, -1)', id, t), 'amount: negative exact amount refused', 'invalid');
end $$;

-- skip: daily only, not over a completion
do $$ declare c uuid := (select id from ids where k = 'creatine'); tr uuid := (select id from ids where k = 'train'); t date := (habit_me()->>'today')::date; r jsonb;
begin
  r := habit_set_skip(c, t, true);
  perform t_ok((r->>'skipped')::boolean and (r->>'value')::int = 0, 'skip today');
  r := habit_set_done(c, t, true);
  perform t_ok((r->>'skipped') = 'false' and (r->>'value')::int = 1, 'completing a skipped day clears the skip');
  perform t_err(format('select habit_set_skip(%L, %L, true)', c, t), 'cannot skip a completed day', 'already complete');
  perform t_err(format('select habit_set_skip(%L, %L, true)', tr, t), 'weekly goals cannot skip a day', 'Pause this week');
  perform t_err(format('select habit_set_week_pause(%L, %L, true)', tr, t + 7 - extract(isodow from t)::int + 1), 'cannot pause a future week', 'future');
end $$;

-- edits: daily from tomorrow, weekly from next Monday; history keeps the old target
do $$ declare w uuid := (select id from ids where k = 'walk'); tr uuid := (select id from ids where k = 'train'); t date := (habit_me()->>'today')::date;
begin
  perform habit_update(w, '{"target": 30, "name": "Walk"}');
  perform t_ok((select name from habits where id = w) = 'Walk', 'edit: name applies now');
  perform t_ok((select target from habit_revisions where habit_id = w and effective_from = t) = 20
           and (select target from habit_revisions where habit_id = w and effective_from = t + 1) = 30, 'edit: daily target applies from tomorrow');
  perform habit_update(w, '{"target": 25}');
  perform t_ok((select count(*) from habit_revisions where habit_id = w) = 2 and (select target from habit_revisions where habit_id = w and effective_from = t + 1) = 25, 'edit twice in a day: one pending revision');
  perform habit_update(tr, '{"target": 4}');
  perform t_ok((select effective_from from habit_revisions where habit_id = tr and target = 4) = t - (extract(isodow from t)::int - 1) + 7, 'edit: weekly target applies from next Monday');
  perform t_err(format('select habit_update(%L, %L, 1)', w, '{"name":"x"}'), 'edit with a stale version refused', 'changed elsewhere');
end $$;

-- device status (no device yet)
select t_ok((habit_device_status(gen_random_uuid())->>'here') = 'none', 'device status: none yet');
reset role;

-- ============ isolation between accounts ============
set role authenticated;
select as_user('44444444-4444-4444-4444-444444444444');
select habit_save_settings('Europe/London');
select t_ok((select count(*) from habits) = 0, 'second tester sees none of the first tester''s habits');
select t_ok((select count(*) from habit_entries) = 0, 'second tester sees none of the first tester''s entries');
select t_err(format('select habit_set_done(%L, current_date, true)', (select id from ids where k = 'creatine')), 'second tester cannot change the first tester''s habit', 'not found');
select t_err(format('select habit_archive(%L)', (select id from ids where k = 'creatine')), 'second tester cannot archive the first tester''s habit', 'not found');
reset role;

-- removing a tester: data unreadable at once
delete from habit_testers where user_id = '44444444-4444-4444-4444-444444444444';
set role authenticated;
select as_user('44444444-4444-4444-4444-444444444444');
select t_ok((select habit_me()->>'tester') = 'false', 'removed tester: no access');
select t_ok((select count(*) from habit_settings) = 0, 'removed tester: own rows hidden by RLS');
-- has_data (for the account page's delete warning): only ever about the caller's own rows
select t_ok(habit_me() ? 'has_data' and (habit_me()->>'has_data')::boolean, 'removed tester with Habits rows: habit_me says has_data true');
select as_user('22222222-2222-2222-2222-222222222222');
select t_ok(habit_me() ? 'has_data' and not (habit_me()->>'has_data')::boolean,
  'never a tester, no Habits rows (while two other accounts have some): habit_me says has_data false');
reset role;
select habit_enroll_tester('second-tester@example.test');

-- ============ time zones and daylight saving ============
select t_ok(habit_local_to_utc('2026-07-01 18:00', 'America/Los_Angeles') = '2026-07-02 01:00+00', 'local -> UTC in summer (PDT)');
select t_ok(habit_local_to_utc('2026-12-01 18:00', 'America/Los_Angeles') = '2026-12-02 02:00+00', 'local -> UTC in winter (PST)');
select t_ok(habit_local_to_utc('2026-03-08 02:30', 'America/Los_Angeles') = '2026-03-08 10:30+00', 'spring forward: 02:30 (does not exist) moves to 03:30 PDT');
select t_ok(habit_local_to_utc('2026-11-01 01:30', 'America/Los_Angeles') = '2026-11-01 08:30+00', 'fall back: 01:30 happens twice; the first (PDT) is used');
select t_ok(habit_local_to_utc('2026-03-29 01:30', 'Europe/London') = '2026-03-29 01:30+00', 'London spring forward gap: 01:30 -> 02:30 BST');
select t_ok(habit_local_to_utc('2026-10-25 01:30', 'Europe/London') = '2026-10-25 00:30+00', 'London fall back: first 01:30 (BST)');
select t_ok(habit_local_to_utc('2026-06-01 09:00', 'Asia/Kolkata') = '2026-06-01 03:30+00', 'half-hour zone');
select t_ok(habit_local_to_utc('2026-06-02 00:00', 'Pacific/Auckland') = '2026-06-01 12:00+00', 'local midnight, far east zone');

-- ============ scheduler ============
-- fixtures written as the administrator, on fixed dates, so "now" can be chosen
reset role; select as_user(null);   -- the administrator: no signed-in account's JWT left over
do $$
declare u uuid := '11111111-1111-1111-1111-111111111111'; dev uuid; dev2 uuid;
begin
  delete from habit_dispatch; delete from habit_devices; delete from habit_entries;
  update habits set start_date = '2026-11-02', archived_at = null, archived_on = null where user_id = u;
  delete from habit_revisions where habit_id in (select id from habits where user_id = u);
  insert into habit_revisions (habit_id, user_id, effective_from, target, days)
    select id, u, '2026-11-02', case name when 'Walk' then 20 when 'Train' then 3 else 1 end, 127 from habits where user_id = u;
  update habits set reminder_enabled = false where user_id = u;
  update habits set reminder_enabled = true, reminder_time = '18:00' where id = (select id from ids where k = 'walk');
  update habits set reminder_enabled = true, reminder_time = '09:00' where id = (select id from ids where k = 'creatine');
  update habits set reminder_enabled = true, reminder_time = '17:30', reminder_days = 127 where id = (select id from ids where k = 'train');
  perform habit_device_register(u, 'cccccccc-0000-0000-0000-000000000001', 'https://web.push.apple.com/abc', 'p', 'a', 'iPhone');
  perform habit_device_register(u, 'cccccccc-0000-0000-0000-000000000002', 'https://fcm.googleapis.com/fcm/send/xyz', 'p', 'a', 'Android');
end $$;
select t_ok((select count(*) from habit_devices where enabled) = 2, 'two devices registered');
select t_err($q$ select habit_device_register('22222222-2222-2222-2222-222222222222', gen_random_uuid(), 'https://web.push.apple.com/zzz', 'p', 'a') $q$, 'sender refuses to register a device for a non-tester', 'habits unavailable');

-- before 09:00 local on Mon 2026-11-09 (PST, UTC-8): nothing due
select t_ok((select count(*) from habit_dispatch_claim('2026-11-09 16:59+00')) = 0, 'nothing due before the reminder time');
-- 09:00 local = 17:00Z: creatine due, one per device
create temp table c1 as select * from habit_dispatch_claim('2026-11-09 17:00+00');
select t_ok((select count(*) from c1) = 2 and (select bool_and(body = 'Your habit reminder is ready.' and title = 'Bodymath Test') from c1), 'due at 09:00 local: one per device, private wording by default');
select t_ok((select bool_and(url like '/habits/?habit=%&date=2026-11-09') from c1), 'notification opens that habit and date');
-- an overlapping run a few seconds later claims nothing new
select t_ok((select count(*) from habit_dispatch_claim('2026-11-09 17:00:20+00')) = 0, 'overlapping run: no duplicates while claimed');
select habit_dispatch_result(dispatch_id, 'sent') from c1;
select t_ok((select count(*) from habit_dispatch where status = 'sent') = 2, 'results recorded as sent (accepted by push service)');
select t_ok((select count(*) from habit_dispatch_claim('2026-11-09 17:05+00')) = 0, 'sent reminders are not sent again');

-- completion cancels: walk at 18:00 (02:00Z next day) after logging 20 min
insert into habit_entries (habit_id, user_id, local_date, value) values ((select id from ids where k = 'walk'), '11111111-1111-1111-1111-111111111111', '2026-11-09', 20);
select t_ok((select count(*) from habit_dispatch_claim('2026-11-10 02:00+00')) = 0, 'amount reached: no reminder');
select t_ok((select count(*) from habit_dispatch where reason = 'done') = 2, 'cancelled with reason "done" (both devices)');
-- undo after the slot passed: no surprise catch-up
update habit_entries set value = 0 where local_date = '2026-11-09' and habit_id = (select id from ids where k = 'walk');
select t_ok((select count(*) from habit_dispatch_claim('2026-11-10 02:03+00')) = 0, 'undo after the reminder time: no catch-up notification');

-- partial amount still reminds
insert into habit_entries (habit_id, user_id, local_date, value) values ((select id from ids where k = 'walk'), '11111111-1111-1111-1111-111111111111', '2026-11-10', 12);
select t_ok((select count(*) from habit_dispatch_claim('2026-11-11 02:00+00')) = 2, 'partial amount (12 of 20): reminded');
update habit_dispatch set status = 'sent' where status = 'claimed';

-- skip suppresses
insert into habit_entries (habit_id, user_id, local_date, skipped) values ((select id from ids where k = 'creatine'), '11111111-1111-1111-1111-111111111111', '2026-11-10', true);
select t_ok((select count(*) from habit_dispatch_claim('2026-11-10 17:00+00')) = 0, 'skipped today: no reminder');

-- undo before the reminder time restores it
insert into habit_entries (habit_id, user_id, local_date, value) values ((select id from ids where k = 'creatine'), '11111111-1111-1111-1111-111111111111', '2026-11-11', 1);
delete from habit_entries where habit_id = (select id from ids where k = 'creatine') and local_date = '2026-11-11';
select t_ok((select count(*) from habit_dispatch_claim('2026-11-11 17:00+00')) = 2, 'done then undone before 09:00: reminder still goes');
update habit_dispatch set status = 'sent' where status = 'claimed';

-- weekly: a session logged this morning suppresses this evening, even below the goal
insert into habit_entries (habit_id, user_id, local_date, value) values ((select id from ids where k = 'train'), '11111111-1111-1111-1111-111111111111', '2026-11-12', 1);
select t_ok((select count(*) from habit_dispatch_claim('2026-11-13 01:30+00')) = 0, 'weekly: session already logged today, no reminder (1 of 3)');
select t_ok((select count(*) from habit_dispatch_claim('2026-11-14 01:30+00')) = 2, 'weekly: next day, goal not met, reminded');
update habit_dispatch set status = 'sent' where status = 'claimed';
insert into habit_entries (habit_id, user_id, local_date, value) values
  ((select id from ids where k = 'train'), '11111111-1111-1111-1111-111111111111', '2026-11-13', 1),
  ((select id from ids where k = 'train'), '11111111-1111-1111-1111-111111111111', '2026-11-14', 1);
select t_ok((select count(*) from habit_dispatch_claim('2026-11-16 01:30+00')) = 0, 'weekly: goal met (3 of 3), no more reminders this week');
select t_ok((select count(*) from habit_dispatch_claim('2026-11-17 01:30+00')) = 2, 'weekly: new week (Monday) starts reminding again');
update habit_dispatch set status = 'sent' where status = 'claimed';
insert into habit_week_pauses (habit_id, user_id, week_start) values ((select id from ids where k = 'train'), '11111111-1111-1111-1111-111111111111', '2026-11-16');
select t_ok((select count(*) from habit_dispatch_claim('2026-11-18 01:30+00')) = 0, 'weekly: paused week, no reminder');

-- pauses: reminders only
update habits set reminder_paused = true where id = (select id from ids where k = 'creatine');
select t_ok((select count(*) from habit_dispatch_claim('2026-11-18 17:00+00')) = 0, 'habit reminder paused: none');
update habits set reminder_paused = false where id = (select id from ids where k = 'creatine');
update habit_settings set reminders_paused = true where user_id = '11111111-1111-1111-1111-111111111111';
select t_ok((select count(*) from habit_dispatch_claim('2026-11-19 17:00+00')) = 0, 'all reminders paused: none');
update habit_settings set reminders_paused = false where user_id = '11111111-1111-1111-1111-111111111111';

-- schedule days: creatine Mon-Fri only from 2026-11-20
insert into habit_revisions (habit_id, user_id, effective_from, target, days) values ((select id from ids where k = 'creatine'), '11111111-1111-1111-1111-111111111111', '2026-11-20', 1, 31);
select t_ok((select count(*) from habit_dispatch_claim('2026-11-21 17:00+00')) = 0, 'unscheduled weekday (Saturday): none queued');
select t_ok((select count(*) from habit_dispatch where local_date = '2026-11-21') = 0, 'off-days are not queued at all');

-- late: more than 30 minutes after the reminder time
select t_ok((select count(*) from habit_dispatch_claim('2026-11-23 17:31+00')) = 0, 'more than 30 minutes late: not sent');
-- a run that missed the slot by 10 minutes still sends
select t_ok((select count(*) from habit_dispatch_claim('2026-11-24 17:10+00')) = 2, '10 minutes late (a missed run): still sent');
-- crashed worker: lease runs out, row is claimed again
select t_ok((select count(*) from habit_dispatch_claim('2026-11-24 17:13+00')) = 2, 'crashed worker: claimed again after the lease (at-least-once)');
-- transient errors retry a bounded number of times
select habit_dispatch_result(id, 'retry', '503', '2026-11-24 17:14+00') from habit_dispatch where status = 'claimed';
select t_ok((select count(*) from habit_dispatch where status = 'pending' and attempts = 2) = 2, 'transient error: back to pending');
select habit_dispatch_result(dispatch_id, 'retry', '503', '2026-11-24 17:16+00') from habit_dispatch_claim('2026-11-24 17:16+00');
select t_ok((select count(*) from habit_dispatch_claim('2026-11-24 17:17+00')) = 0 and (select count(*) from habit_dispatch where local_date = '2026-11-24' and status = 'failed') = 2, 'after 3 attempts: failed, no endless retries');
-- the window also ends at local midnight
update habits set reminder_time = '23:50' where id = (select id from ids where k = 'creatine');
select t_ok((select count(*) from habit_dispatch_claim('2026-11-26 08:05+00')) = 0, 'reminder at 23:50: not sent after local midnight (00:05)');
select t_ok((select count(*) from habit_dispatch_claim('2026-11-26 07:55+00')) = 2, 'reminder at 23:50: sent at 23:55');
update habit_dispatch set status = 'sent' where status = 'claimed';
update habits set reminder_time = '09:00' where id = (select id from ids where k = 'creatine');

-- expired subscription (404/410) disables the device
create temp table c2 as select * from habit_dispatch_claim('2026-11-27 17:00+00');
select habit_dispatch_result(dispatch_id, case when endpoint like '%apple%' then 'gone' else 'sent' end, '410') from c2;
select t_ok((select enabled from habit_devices where label = 'iPhone') = false and (select disabled_reason from habit_devices where label = 'iPhone') = 'subscription_expired', 'gone subscription: device disabled');
select t_ok((select count(*) from habit_dispatch_claim('2026-11-30 17:00+00')) = 1, 'disabled device gets nothing; the other still does');
update habit_dispatch set status = 'sent' where status = 'claimed';

-- removing a tester stops sends, including ones already queued
select habit_device_register('11111111-1111-1111-1111-111111111111', 'cccccccc-0000-0000-0000-000000000001', 'https://web.push.apple.com/new', 'p', 'a', 'iPhone');
insert into habit_dispatch (kind, user_id, habit_id, device_id, local_date, due_at, expires_at)
  select 'reminder', user_id, (select id from ids where k = 'creatine'), id, '2026-12-01', '2026-12-01 17:00+00', '2026-12-01 17:30+00' from habit_devices;
select habit_remove_tester('tester@example.test');
select t_ok((select count(*) from habit_dispatch where local_date = '2026-12-01' and status = 'cancelled' and reason = 'not_tester') = 2, 'removed tester: queued reminders cancelled');
select t_ok((select count(*) from habit_dispatch_claim('2026-12-02 17:00+00')) = 0, 'removed tester: nothing new queued or sent');
select habit_enroll_tester('tester@example.test');

-- account switch on one browser: the endpoint moves to the new account
select habit_device_register('44444444-4444-4444-4444-444444444444', 'cccccccc-0000-0000-0000-000000000001', 'https://web.push.apple.com/new', 'p', 'a', 'iPhone');
select t_ok((select user_id from habit_devices where endpoint = 'https://web.push.apple.com/new') = '44444444-4444-4444-4444-444444444444'
  and (select count(*) from habit_devices where user_id = '11111111-1111-1111-1111-111111111111' and installation_id = 'cccccccc-0000-0000-0000-000000000001') = 0,
  'account switch: the installation now belongs only to the new account');

-- test sends: rate limited
select habit_device_register('11111111-1111-1111-1111-111111111111', 'cccccccc-0000-0000-0000-000000000009', 'https://web.push.apple.com/t', 'p', 'a', 'iPhone');
select habit_test_claim('11111111-1111-1111-1111-111111111111', 'cccccccc-0000-0000-0000-000000000009') from generate_series(1, 5);
select t_err($q$ select habit_test_claim('11111111-1111-1111-1111-111111111111', 'cccccccc-0000-0000-0000-000000000009') $q$, 'test sends: 6th within 10 minutes refused', 'too many');
select t_err($q$ select habit_test_claim('22222222-2222-2222-2222-222222222222', 'cccccccc-0000-0000-0000-000000000009') $q$, 'test sends: non-tester refused', 'habits unavailable');

-- device status as the client sees it
set role authenticated;
select as_user('11111111-1111-1111-1111-111111111111');
select t_ok((habit_device_status('cccccccc-0000-0000-0000-000000000009', encode(sha256('https://web.push.apple.com/t'), 'hex'))->>'here') = 'connected', 'device status: connected when the live subscription matches');
select t_ok((habit_device_status('cccccccc-0000-0000-0000-000000000009', encode(sha256('https://web.push.apple.com/other'), 'hex'))->>'here') = 'mismatch', 'device status: mismatch when the browser has a different subscription');
reset role;

-- archive keeps history, stops tracking tomorrow and stops reminders now
set role authenticated;
select as_user('11111111-1111-1111-1111-111111111111');
select habit_archive((select id from ids where k = 'creatine'));
select t_ok((select archived_on from habits where id = (select id from ids where k = 'creatine')) = (habit_me()->>'today')::date + 1
  and (select count(*) from habit_entries where habit_id = (select id from ids where k = 'creatine')) > 0, 'archive: history kept, tracking ends tomorrow');
reset role;

-- ============ has_data: every Habits table with a user_id, each on its own ============
-- habit_me's no-access answer names every Habits table that has a user_id (habit_testers is the access list, not data)
select t_ok((select count(*) from information_schema.columns c join information_schema.tables tb using (table_schema, table_name)
   where c.table_schema = 'public' and c.column_name = 'user_id' and tb.table_type = 'BASE TABLE' and (c.table_name = 'habits' or c.table_name like 'habit\_%')
     and c.table_name <> 'habit_testers' and position(format('exists (select 1 from public.%s where user_id = u)', c.table_name) in pg_get_functiondef('public.habit_me()'::regprocedure)) > 0) = 13
  and (select count(*) from information_schema.columns c join information_schema.tables tb using (table_schema, table_name)
   where c.table_schema = 'public' and c.column_name = 'user_id' and tb.table_type = 'BASE TABLE' and (c.table_name = 'habits' or c.table_name like 'habit\_%')) = 14,
  'has_data looks at all 13 Habits tables with a user_id (14 with habit_testers, which it leaves out)');
-- the XP tables this file doesn't otherwise fill get one row each, another account's (a Monday week, policy in use), so
-- every one of the 13 tables is checked below
insert into habit_xp_awards (user_id, habit_id, local_date, xp, policy)
  select h.user_id, h.id, date '2000-01-03', 10, (select max(version) from habit_xp_policy) from habits h
  where h.user_id <> '22222222-2222-2222-2222-222222222222' order by h.id limit 1 on conflict do nothing;
insert into habit_xp_rewards (user_id, kind, period, base, xp, policy)
  select h.user_id, 'first_result', 'once', 10, 10, (select max(version) from habit_xp_policy) from habits h
  where h.user_id <> '22222222-2222-2222-2222-222222222222' order by h.id limit 1 on conflict do nothing;
insert into habit_xp_weeks (user_id, week_start, target, bonus, policy)
  select h.user_id, date '2000-01-03', 3, 45, (select max(version) from habit_xp_policy) from habits h
  where h.user_id <> '22222222-2222-2222-2222-222222222222' order by h.id limit 1 on conflict do nothing;
-- for each of them that holds another account's row here: the never-tester sees has_data false, then true once that one
-- row is its own (moved in a rolled-back step, triggers and foreign-key checks off)
create table t_hd (tbl text, other_rows boolean, before_move boolean, after_move boolean);
do $$
declare t text; me uuid := '22222222-2222-2222-2222-222222222222'; n bigint; r1 boolean; r2 boolean;
begin
  for t in select c.table_name from information_schema.columns c join information_schema.tables tb using (table_schema, table_name)
            where c.table_schema = 'public' and c.column_name = 'user_id' and tb.table_type = 'BASE TABLE'
              and (c.table_name = 'habits' or c.table_name like 'habit\_%') and c.table_name <> 'habit_testers' order by 1 loop
    execute format('select count(*) from public.%I where user_id is distinct from $1', t) into n using me;
    r1 := null; r2 := null;
    if n > 0 then
      begin
        perform set_config('request.jwt.claim.sub', me::text, true);
        set local role authenticated;
        r1 := (public.habit_me()->>'has_data')::boolean;
        reset role;
        set local session_replication_role = replica;
        execute format('update public.%I set user_id = $1 where ctid = (select ctid from public.%I where user_id is distinct from $1 limit 1)', t, t) using me;
        set local role authenticated;
        r2 := (public.habit_me()->>'has_data')::boolean;
        raise exception 'undo the move' using errcode = 'P0001';
      exception when sqlstate 'P0001' then null;
      end;
    end if;
    insert into t_hd values (t, n > 0, r1, r2);
  end loop;
end $$;
select t_ok(not exists (select 1 from t_hd where other_rows and (before_move is distinct from false or after_move is distinct from true))
  and (select count(*) from t_hd where other_rows) = 13,
  'never a tester: another account''s row in a Habits table never counts, its own one row does, table by table ('
  || (select string_agg(tbl || case when not other_rows then ' (no rows here)' when before_move = false and after_move then '' else ' FAIL ' || coalesce(before_move::text, '?') || '/' || coalesce(after_move::text, '?') end, ', ' order by tbl) from t_hd) || ')');
set role authenticated;
select as_user('22222222-2222-2222-2222-222222222222');
select t_ok(not (habit_me()->>'has_data')::boolean, 'never a tester: still has_data false after the table-by-table checks (every move rolled back)');
reset role;

select ok, msg from t_results order by n;

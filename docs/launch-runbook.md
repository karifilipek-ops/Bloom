# Members launch runbook

The only runbook for turning on Bodymath's member features (accounts, Trending Weight Tracker, progress photos and
measurements, Habits) on the live site. Internal: `docs/` is excluded from deploys (`.vercelignore`), so this file is
never served on bodymath.io.

**Every step that touches production needs Tony's explicit, dated "go"** (record it in the Go log at the end). The
session prepares, scripts and rehearses each step; it never runs anything against production itself.

How to read a step: each numbered step names its **checklist ID** in square brackets (the IDs in Tony's launch
checklist: S = accounts and settings, T = real-device tests, L = launch steps, D = decisions, G = legal), its
**Owner** (Tony, the session, or both) and a **Pass:** check. A step without a passing check is not done. `[terminal]`
marks a step that needs a command line on Tony's computer; each one also says what to do without a terminal.

Projects: production is `ibuoklisbfeomrtjedui` (bodymath), staging is `ybhxqpeylfomfprdbkud` (bodymath-test). Before
any SQL, check the Supabase top bar and the address: running a production step on staging, or the other way round,
is the mistake this runbook is built to prevent (staging files refuse a database marked production, and the
production marker is set before any migration).

Order of the phases: Phases 1 and 2 touch no production data and may run before Phase 0 is ticked (in the checklist
L5 comes before L6). Phase 0 must be ticked before Phase 3. Phases 3 to 9 run in order.

## Phase 0: Gates

1. **[L6]** Owner: session prepares, Tony confirms. The latest re-grade report (run after G1 to G5 and T1 to T5) grades every part A, or "A pending Tony <ID>" where every pending ID is L7 or later or a step already passed with its evidence recorded here. Pass: the report is linked in the Go log and lists no other pending item.
2. **[L6]** Owner: session. X1 to X4 and X6 are done to the same standard. Pass: each shows A (or an allowed pending ID) in the report.
3. **[T1]** Owner: Tony. Sign-in on every phone and in-app browser passed on staging. Pass: all four T1 lines PASS, with screenshots sent.
4. **[S9]** Owner: Tony runs, session checks. Staging is marked and rebuilt: S9a (marker), the latest S9b (regenerated `supabase/staging/setup-all.sql`) and S9c (ops scripts and the full pass list) are done on the commit the session names, and no staging SQL has changed since. Pass: on staging, `select name from bm_private.environment` returns `staging`; the latest `setup-all.sql` run said "Success" and `004_check.sql` showed the same row counts before and after it; the staging variant of `verify_production.sql` (`psql "$STAGING_DB_URL" -X -v ON_ERROR_STOP=1 -v target=staging -f supabase/ops/verify_production.sql`; psql only, the SQL Editor can't run it) shows every row ok, the marker row reading `staging`; the commit and the date of that run are in the Go log.
5. **[G5]** Owner: Tony. The legal go is recorded. Pass: `docs/legal-signoff.md` shows the dated G5 go.
6. **[G3]** Owner: session, with the facts from Tony. Publish the signed-off privacy policy, only after step 5 (G5) and the G3 privacy sign-off are recorded in `docs/legal-signoff.md`. In the launch PR: copy `docs/drafts/privacy.html` into `privacy/index.html` with every "TONY:" placeholder filled in from Tony's answers and the draft note removed; on `terms/index.html` and `consumer-health-data/index.html` too, remove the `draft-note` paragraph and the `noindex` robots tag, and fill every `data-effective` span (all three pages, including each "What changed" line) with the launch date, by running `node tools/set-launch-date.mjs "Month D, YYYY"` (it also fills the cookieless-analytics date); switch the privacy page constant from `docs/drafts/privacy.html` to `privacy/index.html` in `tests/privacy-coverage.test.js` (`PRIVACY_PAGE`), `tests/legal-age.test.js` (`PRIVACY_PAGE`) and `tests/legal-links.browser.js` (`PRIVACY_DRAFT`); and run `tests/privacy.browser.js` in its live mode, which it switches to by itself once `privacy/index.html` has `id="photos"` (it then reads /privacy/ instead of the draft). Pass: `grep -c "TONY:" privacy/index.html` prints 0; `node tests/privacy-coverage.test.js`, `node tests/legal-age.test.js` and `node tests/launch-switch.test.mjs` (section 7: with `ACCOUNTS_LIVE = true` the published page must carry the error-reports paragraph and the Progress photos section) are green on the launch PR head; `BASE=http://localhost:8765 node tests/privacy.browser.js` prints `Progress photos in /privacy/` as its first line and exits 0; `tests/legal-links.browser.js` is green (both run in the `browser (launch)` job).
7. **[L6]** Owner: session. CI is green on the launch PR head and the branch is not behind `main`. Pass: every job (`static-unit`, `db (15)`, `db (17)`, the five `browser (...)` shards, `behind-main`, `main-checks`) is green on the same commit.
8. **[L6]** Owner: Tony. Tony approves the launch itself. Pass: a dated "go" for the launch in the Go log.

## Phase 1: Plans, facts and backup tools

1. **[S13]** Owner: Tony. Production Supabase on **Pro** (daily backups, no pausing) with the Spend Cap on. Pass: Settings > Billing shows Pro, and Database > Backups lists daily backups; plan name and quotas written into `docs/ops.md`.
2. **[S14]** Owner: Tony. Usage and spend alerts, weekly project email, storage and egress quotas checked for photos. Pass: Billing > Usage shows alerts to Tony's email (screenshot).
3. **[S19]** Owner: Tony. Vercel plan allows commercial use (Pro if commercial); deployment-failure notifications on; spend alerts on if Pro. Pass: notification and billing pages show these (screenshots); the plan is recorded in `docs/ops.md`.
4. **[S15]** Owner: Tony, session records. Region and Postgres version of each project, backup retention, and whether a GitHub integration is connected (Project Settings > Integrations). Pass: each value is in the Facts table below and in `docs/data-inventory.md`, and the CI `db` matrix includes production's Postgres major version.
5. **[S12]** Owner: Tony. Max rows on both projects (Project Settings > Data API > Max rows). Pass: both read 1000, recorded in the Facts table.
6. **[L7.1]** Owner: Tony. Backup tool prerequisite, checked now so Phase 3 does not stall: **either** Docker Desktop is running (the Supabase CLI runs pg_dump in a container) **or** a local `pg_dump` of the same major version as production is installed. `[terminal]` Pass: `docker info` prints a "Server:" section and `supabase --version` prints a version, **or** `pg_dump --version` prints the same major version as production (Facts table). Without a terminal: Phase 3 step 3 uses the Pro plan's daily backup instead.
7. **[D15]** Owner: Tony. Custom sign-in domain (such as auth.bodymath.io). Default (D15 = A): use one if the add-on cost is acceptable; the cost call is Tony's (checklist S33). Pass: the decision, yes or no, is recorded in the Decisions table.

## Phase 2: Rehearsal on a throwaway project

The rehearsal runs the whole production path on a NEW project named `bodymath-rehearsal` (never staging), with the
launch PR's code on a Preview environment scoped to the release branch. Record every result in the Rehearsal results
table below.

**One command (S17 and steps 4 to 11 and 18, plus the access check):** `bash tools/rehearse.sh` from the repo root.
It asks for the rehearsal and production connection strings without showing them, refuses production and staging as
its target, uses production only for the read-only schema copy, stops at the first error, and prints the rows it
covers in the Rehearsal results format. The numbered steps below stay as the reference for what it runs and for a
manual re-run.

**Cut 2026-12-22 (lead, on Tony's time): steps 12 to 17** (rehearsal Auth, the release-branch Preview, its headers,
T7 on the Preview, the seeded Preview and the HTTP RLS probe). Covered instead by: the Auth settings proven on staging
and production in Sitting B; T7's flows on staging (T1 to T5) and T8 on production; the live header check at L11
step 6; the RLS probe and the cross-user checks on staging (S11.14); and, on this production-shaped rehearsal database,
`supabase/ops/rehearsal_access_check.sql`, which `tools/rehearse.sh` runs after step 9 (anon denied on every public
table, a throwaway account sees and changes only its own rows, habit_config off with push off; all rolled back).

1. **[S13, L5]** Owner: Tony. Project count first: Organization > Billing. On the Free plan only 2 projects can be active, and production and staging already are. Either do Phase 1 step 1 (Pro) first, or pause staging for the rehearsal and unpause it in step 19. Pass: the organization can create a third project; which option was used is noted in the Rehearsal results table.
2. **[S17]** Owner: session. The normalised production schema fixture `tests/fixtures/prod-schema.sql` is committed (made from Tony's S17 dump with `tools/normalize-prod-schema.mjs`; the raw dump never enters the repo) and the migrations test restores it. Pass: `grep -c '^CREATE SCHEMA public;' tests/fixtures/prod-schema.sql` prints 0, `grep -cE '^\\(un)?restrict' tests/fixtures/prod-schema.sql` prints 0, `grep -c 'COMMENT ON SCHEMA public' tests/fixtures/prod-schema.sql` prints 0, and `db (15)` and `db (17)` are green.
3. **[L5]** Owner: Tony. Create the project `bodymath-rehearsal` in the same region as production. Pass: its project ref is neither `ibuoklisbfeomrtjedui` nor `ybhxqpeylfomfprdbkud`.
4. **[L5]** Owner: Tony. `[terminal]` Restore ONLY the committed public-schema fixture. The auth and storage schemas are never restored (the new project already has them, owned by Supabase roles), and the Phase 3 backups are never used here. Pass: the command below exits 0, and `psql "$REHEARSAL_DB_URL" -tAc 'select count(*) from public.profiles'` prints 0. Without a terminal: paste the whole fixture into the rehearsal SQL Editor; pass = "Success" and the same count query returns 0.
   ```
   psql "$REHEARSAL_DB_URL" -v ON_ERROR_STOP=1 -f tests/fixtures/prod-schema.sql
   ```
5. **[L5]** Owner: Tony. `[terminal]` Re-run the four existing migration files on the restored schema, in version order, each in one transaction. Why: a schema-only restore gives the restored tables the new project's default table privileges, and these files set the intended ones, as they did on production. They are idempotent and record no versions, so the repair in step 8 is still needed. Pass: the block below exits 0, and `psql "$REHEARSAL_DB_URL" -tAc "select count(*) from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public'"` prints 0. Without a terminal: paste each of the four files into the rehearsal SQL Editor, in this order, and Run each; pass = "Success" each time and the same count query returns 0.
   ```
   psql "$REHEARSAL_DB_URL" -X -v ON_ERROR_STOP=1 --single-transaction -f supabase/migrations/20261202000000_saved_results.sql && \
   psql "$REHEARSAL_DB_URL" -X -v ON_ERROR_STOP=1 --single-transaction -f supabase/migrations/20261203000000_delete_my_account.sql && \
   psql "$REHEARSAL_DB_URL" -X -v ON_ERROR_STOP=1 --single-transaction -f supabase/migrations/20261203120000_profiles_weight_log.sql && \
   psql "$REHEARSAL_DB_URL" -X -v ON_ERROR_STOP=1 --single-transaction -f supabase/migrations/20261204000000_weight_tracker.sql
   ```
6. **[L5]** Owner: Tony. Practice the preflight on the rehearsal project. Pass: `psql "$REHEARSAL_DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/ops/preflight_production.sql` exits 0, its `transaction_read_only` row reads `on`, and its environment marker row reads `(table absent)`.
7. **[L5]** Owner: Tony. Marker bootstrap with `production`, BEFORE any migration (the same SQL as Phase 3 step 5), so the staging guards are tested against a production-marked database for real. Pass: `select name from bm_private.environment` returns `production`.
8. **[L5]** Owner: Tony. `[terminal]` Exercise the migration repair path, exactly as Phase 3 step 7 will on production: `supabase link --project-ref <rehearsal ref>`, then, because the restored fixture brings the four existing migrations' objects but no `supabase_migrations.schema_migrations` rows (the preflight in step 6 shows no versions), `supabase migration repair --status applied 20261202000000 20261203000000 20261203120000 20261204000000`. Without this step, the push in step 9 would simply re-apply those four files (they are idempotent), and the repair path would first be exercised on production. Pass: `supabase migration list` shows those four versions as applied on the remote and every newer version as local only.
9. **[L5]** Owner: Tony. `[terminal]` Apply the migrations: `supabase db push`. Pass: `supabase db push` lists only versions newer than 20261204000000 (none of the four repaired ones), `select version from supabase_migrations.schema_migrations order by 1` equals the versions in `supabase/migrations/README.md`, and `select mode from habit_config` returns `off`.
10. **[L5]** Owner: Tony. Database > Extensions: enable pg_cron and pg_net (as in Phase 3 step 6: step 18's verify checks both), then run `supabase/ops/ops_cron_enable.sql`. Do NOT run `scheduler_enable.sql` (Track A, D10-A). Pass: `select jobname from cron.job order by 1` lists exactly habits-cleanup, ops-check and ops-retention.
11. **[L5]** Owner: Tony. Staging guard proof: paste `supabase/staging/setup-all.sql` into the rehearsal SQL Editor and Run. Pass: it stops with "STAGING ONLY" and a second preflight run shows the same tables and row counts as before it.
12. **[L5]** Owner: Tony. Configure Auth on the rehearsal project exactly as Phase 4 will configure production (SMTP, templates, rate limits, Google, URLs with the rehearsal Preview host). Pass: `https://<rehearsal ref>.supabase.co/auth/v1/settings?apikey=<rehearsal publishable key>` shows `"google": true` and `"email": true`.
13. **[L5]** Owner: Tony. Vercel > Settings > Environment Variables > Preview, **branch = the release branch only**: the rehearsal project's `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` plus the production-style switches from the Environment variables table (Track A). Deploy the launch PR's code there with `ACCOUNTS_LIVE` true. Pass: the release-branch preview's `/api/habits/env` names the rehearsal project, and the staging host's `/api/habits/env` still returns the staging URL (`ybhxqpeylfomfprdbkud`).
14. **[L5]** Owner: session. Header order on the release-branch Preview URL from step 13 (where the launch PR's code and its vercel.json are deployed; the staging host still runs older code). Pass: `curl -sI <release-branch preview URL>/habits/` shows `Referrer-Policy: same-origin` and `curl -sI <release-branch preview URL>/` shows `Referrer-Policy: strict-origin-when-cross-origin`, `Reporting-Endpoints: csp="/api/monitor/csp"` and `Content-Security-Policy-Report-Only`; both outputs pasted into the Rehearsal results table.
15. **[T7]** Owner: session, automated (Playwright, desktop + phone emulation: iPhone 13 and Pixel 7); real devices are covered by T1 to T5 on staging and T8 on production (Tony, 2026-12-21). On the rehearsal Preview URL, at each viewport: email-code sign-in, save a result and see it on the profile, a weight entry (add, edit, delete), a photo upload and view, a measurements save, a habits tick and Undo, export, then delete account. Google sign-in is n/a here (the throwaway project's callback isn't on the Google client; proven on production at T8). Pass: every T7 row in the Rehearsal results table reads PASS (Google rows n/a), the deleted account's Storage folder is empty, and step 18's verify_production.sql shows every row ok.
16. **[L5]** Owner: Tony with the session. Seed a 1,500-row weight log and 1,200 habit entries for one rehearsal test account. Pass: the Weight tab and Habits show the newest entries.
17. **[L5]** Owner: Tony. `[terminal]` `node tools/rls-probe.mjs` against the rehearsal project (publishable key and two throwaway accounts). Pass: every line PASS and the last line says both accounts are cleaned up.
18. **[L5]** Owner: Tony. `[terminal]` `supabase/ops/verify_production.sql` on the rehearsal project, plus the Track A checks: no reminder UI appears, and `POST <rehearsal preview>/api/habits/device` returns 404. Pass: the command below prints nothing and exits 0 (every row ok = true; habits-dispatch absent while `push_enabled` is false), and both Track A checks hold.
   ```
   psql "$REHEARSAL_DB_URL" -X -q -A -t -F '|' -v ON_ERROR_STOP=1 -f supabase/ops/verify_production.sql | cut -d'|' -f1-3 | diff - supabase/ops/verify_production.platform.expected
   ```
19. **[L5]** Owner: Tony. Clean up: delete `bodymath-rehearsal` (no Preview variables were added: steps 12 to 17 are cut), unpause staging if step 1 paused it. Pass: the project is gone from the organization's list and the staging host's `/api/habits/env` still returns the staging URL.

## Phase 3: Production database

The production database gets the whole migration set once, here. Paste each output to the session; it contains no
secrets.

**Launch day database, in three moves (steps 3 to 10 and 13, plus S17):**
- **(A) Tony:** `bash tools/launch-db.sh --schema-only`. Read only: the preflight and the public-schema fixture
  `tests/fixtures/prod-schema.sql` (schema only, no data). About 2 minutes; he sends the session the file and the table.
- **(B) Session:** reads the file whole (no INSERT/COPY, no role passwords, no auth or storage schema), restores it into
  a local Postgres and replays the exact chain with `REHEARSE_TEST_MODE=1 bash tools/rehearse.sh` (restore, the four
  old files, preflight, marker, repair, push, access check, cron, staging guard, verify), then commits the fixture.
  About 10 minutes, no input from Tony. (C) runs only if every row passes.
- **(C) Tony:** `bash tools/launch-db.sh --apply`. It refuses unless production's public schema still hashes the same as
  the replayed fixture, saves the preflight and backups to `~/bodymath-launch-<date>/` (never the repo), changes nothing
  until LAUNCH is typed, then runs the marker, extensions, repair (only if needed), push, ops cron, verify with its
  diff, the after-preflight with a no-row-lost check and the date guard, stopping at the first failure, and prints the
  L7 rows to paste.

Without (B) (Tony may skip it), `bash tools/launch-db.sh` runs (A) and (C) in one go. It is production only (it refuses
staging and every other project) and asks for the connection string without showing it. Steps 1, 2, 11 and 12 stay
manual. Phase 2 (the rehearsal on a throwaway project) was cut on 2026-12-23 by Tony; (B) replays the same chain on the
real production schema instead.

**If (C) stops partway.** The site keeps running the old code (the launch PR is not merged), so visitors are not
affected, and every step is safe to run again: fix the cause, then run `--apply` again (repair is skipped once done,
`db push` applies only what is missing). The script sees the earlier run by itself, skips the schema hash (the schema
now differs on purpose) and never overwrites that run's backup. By step:
- before LAUNCH (preflight, hash, backups): nothing changed. Run `--schema-only` again if the hash differed.
- marker or extensions: the marker row or an extension may exist; both are wanted and harmless. Re-run.
- repair: version rows recorded without schema changes; harmless. Re-run.
- `db push`: the failing file rolled back on its own; the files before it are applied and recorded (each in one
  transaction). Default: fix forward (a migration fix on the release branch, then re-run). Restore from the backup only
  if a migration damaged existing data, which the no-row-lost check would show, and only with the session.
- cron, verify, after-preflight, date guard: the schema is complete; these only read or schedule. Re-run after the fix.
The full dumps in `~/bodymath-launch-<date>/` are for disaster recovery only and are never restored into another
project.

1. **[S15, L7]** Owner: Tony. Supabase production > Project Settings > Integrations: is a GitHub integration connected? Pass: none is connected (expected: the repo has no `supabase/config.toml`), or it is connected with automatic migration deploys off; the answer is in the Facts table.
2. **[L7.4]** Owner: Tony. `[terminal]` `supabase link --project-ref ibuoklisbfeomrtjedui` (asks for the database password; it changes nothing on the project). Pass: `supabase migration list` prints the local and remote version columns without an error.
3. **[L7.1]** Owner: Tony. `[terminal]` Back up (disaster recovery only), stored off the repo by Tony. These full dumps include Supabase-managed schemas and are never restored into another project; they are used only for disaster recovery, with Tony. Pass: the schema file starts with the pg_dump header (`head -n 5 prod-<date>.sql` shows "PostgreSQL database dump") and both files are non-empty. Without a terminal: confirm Database > Backups lists today's daily backup and download it; wait for that day's backup before continuing.
   ```
   supabase db dump --linked -f prod-<date>.sql
   supabase db dump --linked --data-only -f prod-data-<date>.sql
   # without Docker (pg_dump of production's major version):
   pg_dump --no-owner --schema=public --schema=storage --schema=auth "$PROD_DB_URL" -f prod-<date>.sql
   ```
4. **[L7.2]** Owner: Tony. Preflight BEFORE: `psql "$PROD_DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/ops/preflight_production.sql > preflight-before.txt` (or the SQL Editor route at the top of the file), and paste the output. It runs in a read-only transaction and ends with a rollback, so it cannot change anything. Pass: it finishes without an error, the `transaction_read_only` row reads `on`, and the output is saved for step 10.
5. **[L7.6]** Owner: Tony. Marker bootstrap FIRST, before any migration (the environment migration then applies as a no-op; the SQL below is that migration's DDL, revokes included, plus the insert). Why first: every staging-only script decides which database it is on from this marker alone, and `supabase/ops/ops_cron_enable.sql` requires it to read `production` or `staging`; marking production before anything else means no staging script and no ops script ever runs against an unmarked production database, not even one pasted into the wrong project halfway through the launch. This deliberately moves the checklist's L7 step 6 ahead of steps 4 and 5. Pass: `select name, (select count(*) from bm_private.environment) from bm_private.environment` returns `production | 1`.
   ```
   create schema if not exists bm_private; revoke all on schema bm_private from public, anon, authenticated; create table if not exists bm_private.environment(id boolean primary key default true check (id), name text not null check (name in ('production','staging'))); revoke all on table bm_private.environment from public, anon, authenticated; insert into bm_private.environment values (true,'production') on conflict (id) do nothing;
   ```
6. **[L7.3]** Owner: Tony. Database > Extensions: enable **pg_cron** before the Habits migrations, and **pg_net** (`verify_production.sql` checks both, and Vault, which Supabase turns on by default). Why pg_net on Track A: Track A sends no pushes (habits-dispatch is not scheduled), but verify expects the extension, so a later switch to Track B (D10-B: `scheduler_enable.sql` in Phase 8) needs no schema change. Pass: `select extname from pg_extension where extname in ('pg_cron', 'pg_net', 'supabase_vault') order by 1` returns three rows.
7. **[L7.4]** Owner: Tony. `[terminal]` Only if the preflight's migration versions row lacks the four existing versions: `supabase migration repair --status applied 20261202000000 20261203000000 20261203120000 20261204000000`. Pass: `supabase migration list` shows those four as applied on the remote (or the step was not needed, noted).
8. **[L7.5]** Owner: Tony. `[terminal]` `supabase db push`. Without a terminal: ask the session for the SQL Editor route (each new file pasted in version order, plus the block that records each version as applied). Pass: `select version from supabase_migrations.schema_migrations order by 1` equals the versions in `supabase/migrations/README.md`; `select mode from habit_config` returns `off`; `select count(*) from pg_tables where tablename like 'habit%'` is at least 12.
9. **[L7.6b]** Owner: Tony. Run `supabase/ops/ops_cron_enable.sql` (always, whatever D10 says). `scheduler_enable.sql` is NOT run here (Track A; with D10-B it runs in Phase 8, L9). Pass: `select jobname from cron.job order by 1` lists exactly habits-cleanup, ops-check and ops-retention.
10. **[L7.7]** Owner: Tony, session compares. `[terminal]` Run `psql "$PROD_DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/ops/verify_production.sql > verify-production.txt` (read-only, ends with a rollback; psql only, the SQL Editor can't run it) and paste it, then the one-line check `psql "$PROD_DB_URL" -X -q -A -t -F '|' -v ON_ERROR_STOP=1 -f supabase/ops/verify_production.sql | cut -d'|' -f1-3 | diff - supabase/ops/verify_production.platform.expected`, then the preflight again into `preflight-after.txt`. Pass: every verify row reads ok = true and the diff prints nothing (platform rows for exactly the Track A job set; the habit_config row reads `mode=off, push_enabled=false`); every table in `preflight-before.txt` has the same row count in `preflight-after.txt`; the marker row reads `production`; auth users unchanged.
11. **[L7.7]** Owner: Tony. Database > Advisors > Security Advisor. Pass: no ERROR findings and no `function_search_path_mutable` for the new functions; any WARN finding is fixed or noted in the Facts table.
12. **[L7]** Owner: Tony. Table Editor and Storage: progress_photo_sessions, progress_photos, body_measurements and photo_consents exist with RLS enabled; Storage > progress-photos is Private, 4 MB, image/jpeg and image/png (D36). Pass: all of these hold (screenshot).
13. **[L7]** Owner: Tony. Weight date guard, with Tony's own production uid (Authentication > Users > ID). It runs as the SQL Editor's role on purpose (no production account has a consent record yet). Pass: it fails with "weigh-in date is in the future" (the rollback means nothing is saved either way).
   ```
   begin;
   insert into public.weight_log (user_id, logged_on, weight, unit) values ('<your uid>', current_date + 2, 80, 'kg');
   rollback;
   ```

## Phase 4: Auth, Storage and API settings

The detailed Auth steps live in the "Auth steps (P1)" section below; this phase is the production tick list.

1. **[S3]** Owner: Tony. Custom SMTP on production: sender `no-reply@bodymath.io`, sender name `Bodymath`, the provider's host, port, user and password (typed into Supabase only). Pass: step 2's test works.
2. **[S4]** Owner: Tony. Code-only templates from `supabase/production/email-templates/` ("Confirm signup" and "Magic Link", `{{ .Token }}` only, never `{{ .ConfirmationURL }}`); email OTP expiry 600 seconds, length 6. Pass: a brand-new and an existing address each get a 6-digit code with no link, in the inbox (not spam), within 60 seconds, at Gmail, iCloud and Outlook; Gmail "Show original" shows `DMARC: PASS`.
3. **[S5, D12]** Owner: Tony. Rate limits: emails per hour 1,000 (D12-A) with the 60-second per-address wait kept; token verifications default or lower. Pass: the dashboard shows these values, and the email provider's daily quota exceeds 24,000 or the expected daily sign-ups, whichever is smaller.
4. **[S6, D13]** Owner: Tony. Secure email change on; JWT expiry 3600 seconds; CAPTCHA off (D13-A: only if abuse appears, after rate limits). Pass: each matches (screenshot).
5. **[S7]** Owner: Tony. Google Cloud: consent screen app name Bodymath, logo, authorized domain bodymath.io, privacy and terms URLs, publishing status **In production**; the OAuth client's redirect URI `https://ibuoklisbfeomrtjedui.supabase.co/auth/v1/callback` and JavaScript origin `https://www.bodymath.io`. Pass: the consent screen shows both links and "In production" (the non-test-user sign-in is checked in Phase 8).
6. **[S8]** Owner: Tony. URL Configuration: Site URL `https://www.bodymath.io`; Redirect URLs exactly `https://www.bodymath.io/**` and `https://bodymath.io/**` (remove the vercel.app alias, localhost and preview wildcards). Pass: production lists only those two redirect URLs.
7. **[L8.1]** Owner: Tony. API settings: exposed schemas = `public` only (not `ops`, not `bm_private`); Max rows 1000; pg_graphql off if unused. Pass: Settings > API shows exposed schemas `public` only and Max rows 1000.
8. **[D15]** Owner: Tony, then the session. Only if D15 = yes: Tony sets up the custom Auth domain, with the Google redirect URI updated to it; the session then adds `https://<custom domain>` and `wss://<custom domain>` to the site CSP in vercel.json (`connect-src` and `img-src`) and switches the client's Supabase URL to the custom domain, both in the launch PR. Pass: `node tests/headers.test.js` is green on the launch PR; `curl -sI <release-branch preview URL>/` (and after the flip `curl -sI https://www.bodymath.io/`) shows the custom domain in `Content-Security-Policy-Report-Only`; the Google account chooser names bodymath.io (checked in Phase 8). With D15 = no: "not used" is recorded. Recorded 2026-12-21: D15 = no, not used.
9. **[D11]** Owner: Tony. No Sign in with Apple at launch (D11-A). Pass: the Apple provider is off.

## Phase 5: Vercel production environment

The variable names are fixed by the Environment variables table below. Tony types every value; never paste one into
the chat.

1. **[L8.2]** Owner: Tony. Vercel > Settings > Environment Variables, scope **Production**: `SUPABASE_URL=https://ibuoklisbfeomrtjedui.supabase.co`, `SUPABASE_PUBLISHABLE_KEY` (production publishable key), `SUPABASE_SECRET_KEY` (a production secret key), `HABITS_MODE=live`, `CRON_SECRET` and `OPS_HEALTH_SECRET` (production values). `PHOTOS_LIVE` waits for Phase 7. If any `HABITS_SUPABASE_*`, `PHOTOS_SUPABASE_*` or `HABITS_HEALTH_SECRET` name is present in the Production scope, remove it from Production (the Preview scope keeps its staging `HABITS_SUPABASE_*` until they are retired). Pass: the Production scope lists exactly these names (plus Vercel's own) and nothing named `HABITS_SUPABASE_*`, `PHOTOS_SUPABASE_*` or `HABITS_HEALTH_SECRET`.
2. **[S20, D10]** Owner: Tony. Track A: no push variables on Production. Pass: none of `HABITS_PUSH_ENABLED`, `HABITS_VAPID_PUBLIC_KEY`, `HABITS_VAPID_PRIVATE_KEY`, `HABITS_VAPID_SUBJECT`, `HABITS_DISPATCH_SECRET` or `HABITS_DISPATCH_ENABLED` is listed in the Production scope.
3. **[L8.3]** Owner: Tony. Do not redeploy now: the server code these settings feed only reaches production with the launch PR (Phase 7), and its checks run in Phase 8 (L12). Pass: Vercel > Deployments shows no new production deployment since step 1.
4. **[S23]** Owner: Tony. GitHub > Settings > Secrets and variables > Actions holds `OPS_HEALTH_SECRET` (the same production value), `OPS_STAGING_HEALTH_SECRET` and `OPS_STAGING_URL`. Pass: the three secrets are listed (values are never shown).

## Phase 6: Monitoring and ops jobs before the flip

The ops details (queries, digest, the incident issue flow) are in `docs/ops.md`.

1. **[S23]** Owner: Tony. Monitoring secrets set up as in `docs/ops.md`. Pass: the latest ops-watch staging run in GitHub > Actions shows the authenticated health check passing.
2. **[S24]** Owner: Tony. Repo Watch > Custom > Issues, so incident issues reach Tony's inbox. Pass: the issue from the S31 drill (or the S26 simulate run) arrives by email.
3. **[S26]** Owner: Tony. Uptime monitors on `https://www.bodymath.io/` and `https://ibuoklisbfeomrtjedui.supabase.co/auth/v1/health?apikey=<publishable key>` (see `docs/ops.md`). The third monitor (keyword `"ok":true` on production `/api/health`) is added on launch day, Phase 8 step 12, because production doesn't serve that endpoint before L11. Pass: both show Up with HTTP 200 for 24 hours (screenshots); a paused-monitor test notification arrives; ops-watch "Run workflow" with `simulate = true` opens an incident issue within 10 minutes and a `simulate = false` run closes it with "recovered".
4. **[S31]** Owner: Tony. The staging alarm drill (X4), as written in `docs/ops.md`. Pass: an "incident" issue labelled `staging` opens within 30 minutes, and closes within 30 minutes after the real value is restored; both run links are recorded in `docs/ops.md`. Status 2026-12-22: met by the real setup-time incident #14 (opened by a scheduled run, closed `recovered` on the first run after the cause cleared; links in `docs/ops.md` section 12), but that email went to the shared owner inbox; after the `@trainbloom` mention fix, the #20 re-test's open and recovered emails both reached Tony (2026-12-22, `docs/ops.md` section 12). Passed.
5. **[L7.6b]** Owner: Tony. The production ops jobs from Phase 3 are running. Pass: 10 minutes after Phase 3 step 9, `select count(*) from ops.heartbeats` is above 0 and `select d.status from cron.job_run_details d join cron.job j using (jobid) where j.jobname = 'ops-check' order by d.start_time desc limit 1` returns `succeeded`.

## Phase 7: The flip

1. **[G3]** Owner: session runs, Tony confirms. Privacy page gate, before any L11 step: `assets/js/monitor.js` (error reports) and the photos features must not reach production without the published privacy page that describes them (`docs/ops.md` section 14). On the launch PR's Preview deployment, `curl -s <launch PR preview URL>/privacy/ | grep -c "short technical report"` and `curl -s <launch PR preview URL>/privacy/ | grep -c 'id="photos"'` each print 1 or more. Right after the merge (step 4), the same two checks on production: `curl -s https://www.bodymath.io/privacy/ | grep -c "short technical report"` prints 1 or more, and so does `curl -s https://www.bodymath.io/privacy/ | grep -c 'id="photos"'`; if either prints 0, the Rollback plan applies. Pass: all four counts are 1 or more, pasted into the Go log.
2. **[L11]** Owner: Tony, session prepares. The session's draft PR "Members launch (do not merge)" holds the launch changes (accounts and photos switched on, live-host redirects removed except /habits/demo/, tracker indexable and in sitemap.xml, beta and test wording removed, Habits app name per D44, footer legal links, PRODUCT.md and README updates). Tony marks it "Ready for review". Pass: every CI job is green on its head commit.
3. **[L11]** Owner: Tony. **Immediately before merging**, set `PHOTOS_LIVE=1` in Vercel Production (the server switch; the PR flips the matching client constant). Pass: `PHOTOS_LIVE` is listed in the Production scope, and the time it was set is in the Go log.
4. **[L11]** Owner: Tony. Merge the launch PR with "Create a merge commit"; Vercel deploys it. Habits stays `off` in the database. Pass: `curl -sI https://www.bodymath.io/progress-photos/` and `curl -sI https://www.bodymath.io/trending-weight-tracker/` return 200 (not 307); https://www.bodymath.io/habits/ returns 200 and shows "Habits isn't available right now." signed out and signed in; https://www.bodymath.io/habits/demo/ redirects to /habits/. Then record today's date as the date cookieless analytics went live: in `docs/data-inventory.md` (PostHog ingest row) and in the privacy page's "Before <date> the cookieless change went live" line.
5. **[S21]** Owner: Tony. Ruleset switch, right after the merge: "main protection" required checks become `static-unit`, `db (15)`, `db (17)`, `browser (members)`, `browser (flows)`, `browser (tools)`, `browser (habits)`, `browser (launch)` and `main-checks`, keeping the D6-A bypass. Pass: a test PR into main lists all nine as Required and they report; the next Supplement Check run still lands its commit.
6. **[L11]** Owner: session. Live headers. Pass: `curl -sI https://www.bodymath.io/` shows `Strict-Transport-Security: max-age=63072000` (D14-A: no includeSubDomains or preload unless Tony confirmed), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `X-Frame-Options: DENY`, `Reporting-Endpoints: csp="/api/monitor/csp"` and `Content-Security-Policy-Report-Only`; `/habits/` shows `Referrer-Policy: same-origin`; `/progress-photos/` shows an enforced `Content-Security-Policy` (D47-A).

## Phase 8: Live checks within 15 minutes, then Habits testers

1. **[L12]** Owner: session, then Tony sets the variable. `node tests/live-smoke.browser.js` against the live site. It reads the launch mode from the site itself (`GET /profile/` answering 200, or `BM_ACCOUNTS_ON` true), so its first line must say `post-launch mode`; the ops-watch smoke run started by the launch merge checks the same way. Then, and not before the launch deployment is Ready, Tony sets the repository variable `OPS_PRODUCTION_LIVE` to `true` (GitHub > Settings > Secrets and variables > Actions > Variables; see `docs/ops.md`). Pass: it exits 0 in post-launch mode, and `OPS_PRODUCTION_LIVE` is listed as `true`.
2. **[T8]** Owner: Tony. The live device smoke test on iPhone and Android (save, weigh-in, photo, export, delete a throwaway account; tracker landing in a private window; /habits/ says it isn't available). Pass: every T8 line works and Supabase > Logs (Auth) shows no errors.
3. **[L12, A14]** Owner: the session (A14 = yes: one read-only GET after an S30 prompt for the production Supabase address, which is removed right after); Tony opens it in a browser if he declines the prompt. `https://ibuoklisbfeomrtjedui.supabase.co/auth/v1/settings?apikey=<publishable key>`. Pass: `"google": true`, `"email": true` and `disable_signup` false (D8-A open sign-up).
4. **[L12]** Owner: session or Tony. `GET https://www.bodymath.io/api/habits/env`. Pass: `enabled: true, live: true`.
5. **[L12]** Owner: Tony. `[terminal]` The health check, with the secret read from the keyboard into a shell variable (nothing is echoed, and only the variable name reaches the shell history), never typed into the command itself: the block below. Without a terminal: the first production ops-watch run after the flip, read by the session. Pass: `habits.projectRef` is `ibuoklisbfeomrtjedui`, `habits.environment` is `production`, `habits.mode` is `off`, and no `cleanup_not_scheduled` reason.
   ```
   read -rs OPS_HEALTH_SECRET
   curl -sS -H "Authorization: Bearer $OPS_HEALTH_SECRET" https://www.bodymath.io/api/health
   unset OPS_HEALTH_SECRET
   ```
6. **[L12]** Owner: Tony. Vercel > Settings > Cron Jobs lists `/api/photos/sweep`. Pass: listed now, and within 24 hours its log shows a run with status 200.
7. **[S20]** Owner: session. Track A: `POST https://www.bodymath.io/api/habits/device` returns 404. Pass: 404.
8. **[L9]** Owner: Tony. Track B only (D10-B): the one-off device reset, Vault secrets, `supabase/ops/scheduler_enable.sql`, `HABITS_DISPATCH_ENABLED=1` and `HABITS_PUSH_ENABLED=1`, then `update habit_config set push_enabled = true;`. With D10-A (the default) this step is skipped. Before push is turned on anywhere (this step, or staging push again), the dispatch heartbeat becomes a required check: within 5 minutes `select count(*) from ops.heartbeats` is above 0 (on staging it reads 0 while push is off, recorded as n/a under Track A on 2026-12-22). Pass: with D10-A, "not applicable (Track A)" recorded; with D10-B, both habits jobs active, the latest `net._http_response` status 200 and the dispatch heartbeat fresh within 2 minutes.
9. **[L10]** Owner: Tony. Habits in "testers" mode, following the "Habits rollout" section. Pass: the L10 checks in that section all pass.
10. **[L10]** Owner: Tony. `[terminal]` `node tools/rls-probe.mjs` against production (publishable key, two throwaway accounts). Pass: every line PASS and both accounts cleaned up; the output is pasted into the Production check log.
11. **[L13]** Owner: Tony. Delete a throwaway production account that has a saved result and a weigh-in. Pass: it is gone from Authentication > Users and the leftover-rows query in "Deletion requests by email" returns 0 for every table.
12. **[S26]** Owner: Tony. Right after the L11 merge, add the third UptimeRobot monitor: type Keyword, URL `https://www.bodymath.io/api/health`, keyword `"ok":true`, alert when the keyword does not exist, interval 5 minutes, alert contact Tony (`docs/ops.md` section 9, monitor 3). Pass: it shows Up within 10 minutes, and pointing it at `https://www.bodymath.io/api/health?simulate=fail` for one check sends an alert email (then switch it back).

## Phase 9: Watch, then follow-ups

1. **[L16]** Owner: Tony, session reads the digest. Watch for 48 hours with the ops digest (`docs/ops.md`). Pass: 48 hours with no rollback trigger (see the Rollback plan).
2. **[L15]** Owner: Tony. Google consent screen privacy and terms links, if not added earlier. Pass: the consent screen shows both links.
3. **[L14]** Owner: Tony. Habits "everyone", after a week in testers mode with no problems (D9-A) and the Habits privacy text signed off (G3), following the "Habits rollout" section. Pass: the L14 checks in that section pass.
4. **[L17]** Owner: Tony approves, session prepares. Enforce the Content Security Policy site-wide, as described in "CSP promotion" below, no earlier than 14 days after launch. Pass: the 14-day query output is recorded and Tony approves the `claude/csp-enforce` PR.
5. **[S25]** Owner: Tony. GitHub Actions minutes after a week of PRs. Pass: no billing warning in Settings > Billing.

## Environment variables

Server code reads the project credentials only through `api/_lib/env.mjs` `projectConfig()`: `SUPABASE_URL`,
`SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY` first, then the legacy `HABITS_SUPABASE_*` and `PHOTOS_SUPABASE_*`
names; two names for the same value with different values are a config error (health reason `config`).

| Name | Preview (staging) | Production | Owner |
|---|---|---|---|
| SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY | staging values (S18) | production values (L8) | X5 |
| HABITS_SUPABASE_URL/_PUBLISHABLE_KEY/_SECRET_KEY | existing staging values; may stay until removed | never set | H7 (legacy alias) |
| PHOTOS_SUPABASE_* | never set | never set | (legacy alias only) |
| HABITS_MODE (off/staging/live) | staging | live (L8) | H7 |
| HABITS_ALLOWED_HOSTS | the staging host | not set | H7 |
| HABITS_PUSH_ENABLED | 1 (testers' push on staging) | never set while D10-A holds; 1 only with D10-B (L9). Unless it is exactly `1`, `/api/habits/device` and `/api/habits/test` answer 404 in every HABITS_MODE | H5 |
| HABITS_VAPID_PUBLIC_KEY / _PRIVATE_KEY / _SUBJECT, HABITS_DISPATCH_SECRET, HABITS_DISPATCH_ENABLED | set (staging keys) | only with D10-B (new production keys) | H5 |
| PHOTOS_LIVE (server switch, value '1') | 1 | set right before the L11 merge, together with the client PHOTOS_LIVE flip | F1 / P7 |
| CRON_SECRET | set | set (L8) | F8 |
| OPS_HEALTH_SECRET | staging value | production value (L8) | X4 |
| VERCEL_ENV, VERCEL_GIT_COMMIT_SHA | Vercel-provided | Vercel-provided | X4 |

Never created: `HABITS_HEALTH_SECRET`, and `DISPATCH_ENABLED` (the real name is `HABITS_DISPATCH_ENABLED`). With
`PHOTOS_LIVE` unset, deletion, the photo wipe and the sweep never touch Storage.

GitHub secrets: `OPS_HEALTH_SECRET`, `OPS_STAGING_HEALTH_SECRET`, `OPS_STAGING_URL`, `VERCEL_BYPASS_SECRET` (only if
D4 = B; with D4-A, Deployment Protection stays off until launch and no bypass is needed) and `SUPPLEMENT_DEPLOY_KEY`
(only if the D6-A bypass actor is not offered).

## Track A and Track B

Track A (D10-A, the default) ships Habits with push built but off. Track B (D10-B) also turns on reminders. No
migration, overlay file or `setup-all.sql` schedules anything: the schedulers live only in `supabase/ops/`.

| Script | Jobs | Needs | Where it runs |
|---|---|---|---|
| ops_cron_enable.sql / ops_cron_disable.sql | `ops-check` `*/5 * * * *`, `ops-retention` `41 3 * * *`, `habits-cleanup` `17 4 * * *` (only if habit_cleanup() exists, else NOTICE) | pg_cron | production (L7, always, whatever D10 says) and staging (S9c) |
| scheduler_enable.sql / scheduler_disable.sql | `habits-dispatch` `* * * * *` only | pg_cron, pg_net, Vault | staging (testers' push); production only with D10 = B (L9) |
| photos_sweep_enable.sql / photos_sweep_disable.sql | `photos-sweep` daily, POST /api/photos/sweep with CRON_SECRET and the bypass token | pg_cron, pg_net, Vault | staging only (refuses unless marker = 'staging') |

Production's photo sweep is the Vercel cron in vercel.json (`/api/photos/sweep`, `17 4 * * *`).

| Environment | Track A (D10-A, default) | Track B (D10-B) |
|---|---|---|
| Production cron.job | ops-check, ops-retention, habits-cleanup | the same plus habits-dispatch |
| Production Vercel cron | /api/photos/sweep | same |
| Production push config | habit_config.push_enabled false; no HABITS_PUSH_ENABLED, VAPID, DISPATCH vars | push_enabled true after H5's one-off device-reset step; all vars set |
| Staging cron.job | ops-check, ops-retention, habits-cleanup, habits-dispatch, photos-sweep | same |

`verify_production.sql` expects exactly the production set for the chosen track (habits-dispatch only when
push_enabled is true).

## Rollback plan

Code rolls back; data never does. Tony decides every rollback; the session prepares the fix forward.

Triggers (any one is enough to roll back the code at once):
- **Trigger 1:** sign-in fails for more than 5 minutes (an uptime alert, a failed Phase 8 check, or Auth errors in Supabase > Logs).
- **Trigger 2:** ops client errors run above 10 times the 7-day hourly baseline (the query is in `docs/ops.md`).
- **Trigger 3:** a data-isolation bug is suspected: anyone reports, or a check shows, one person seeing another person's data.
- **Trigger 4 (Track B only):** reminder sends fail or the dispatch heartbeat goes stale.
- **Trigger 5 (Habits only):** a Habits problem that does not need the rest of the site rolled back.

Actions:
- **Code (Triggers 1, 2, 3):** Vercel > Deployments > the previous production deployment > Instant Rollback. Accounts are off again within a minute. Pass: `curl -sI https://www.bodymath.io/profile/` returns status `307` with `location: /`, the pre-flip gating redirect in vercel.json (`/profile/` on the live hosts, destination `/`, `permanent: false`); any other status or Location means the rollback did not take.
- **Data isolation (Trigger 3), in addition:** `update habit_config set mode = 'off';`, turn off "Allow new users to sign up" (the kill switch in "Sign-up policy (P2)"), keep every row, and tell the session at once.
- **Habits (Trigger 5):** `update habit_config set mode = 'off';` (no deploy). Pass: `select mode from habit_config` reads `off` and /habits/ says it isn't available.
- **Scheduler (Trigger 4):** `select cron.unschedule('habits-dispatch');` and unset `HABITS_DISPATCH_ENABLED` and `HABITS_PUSH_ENABLED` in Vercel Production. The ops jobs are stopped with `supabase/ops/ops_cron_disable.sql` only if they misbehave themselves.
- **Photos:** unsetting `PHOTOS_LIVE` in Vercel Production stops every server Storage call; the client side goes with the code rollback.
- **Database:** stays as it is. The migrations are additive; never drop a table that holds user data. Fix forward with a new migration. Restoring the Phase 3 dump is only for corruption, and only with Tony.
- The ruleset and the monitors stay as they are during a rollback.

## CSP promotion

The site-wide policy ships as `Content-Security-Policy-Report-Only` and reports to `/api/monitor/csp`. It becomes
enforced only in L17, as a separate approval, after **14 consecutive days** with zero reports from origins outside the
allowlist. Exception (D47-A): `/progress-photos/` is enforced from launch by its own header rule, recorded as an L17
exception; its reports still flow to the same monitor.

The check, run daily for the 14 days and recorded in `docs/ops.md`:

```
select message, count from ops.client_errors where kind='csp' and last_seen > now() - interval '14 days';
```

The allowlist is the policy's own sources: `'self'` (www.bodymath.io), every host written in the
`Content-Security-Policy-Report-Only` value in vercel.json (the two Supabase projects, accounts.google.com
and the other hosts `tests/headers.test.js` holds it to; the photo silhouette's library, WebAssembly and model are served
from bodymath.io itself, assets/vendor/mediapipe, so no CDN host is allowed for them), and the `blob:`,
`data:` and `mediastream:` schemes where the policy lists them. Reports whose blocked URI is a browser-extension scheme
(`chrome-extension:`, `moz-extension:`, `safari-web-extension:`) come from visitors' extensions, not the site, and are
ignored. Any other blocked origin is non-allowlisted.

Inline scripts: while `script-src` contains `'unsafe-inline'`, the browser allows every inline script and reports none,
so **the report-only window gives no data on inline scripts**. 14 clean days say nothing about them.

Pass: for 14 days in a row the result shows only allowlisted origins (any new origin restarts the 14 days). Then:

1. In `claude/csp-enforce`, the session replaces `'unsafe-inline'` in `script-src` with the hashes of the inline
   scripts, or records Tony's dated decision to keep `'unsafe-inline'` (in the Go log). The hashes come from a script
   step the session runs and commits with the PR: for every served `*.html` (tracked, not excluded by `.vercelignore`),
   take each `<script>` element without `src` whose type is JavaScript (JSON-LD and other data blocks are not run, so
   they need none), compute `'sha256-' + base64(sha256(exact body text))`, and print the de-duplicated list;
   `tests/headers.test.js` then recomputes the list and fails if `script-src` does not hold exactly those hashes. The
   same step lists inline event-handler attributes (`onclick=` and the like) and `javascript:` URLs, which hashes do
   not cover; each is moved into a script file first. Pass: `script-src` has no `'unsafe-inline'` and the hash test
   is green, or Tony's decision to keep it is in the Go log.
2. The session turns the report-only header into the enforced `Content-Security-Policy` in the same PR, and Tony
   approves it. Pass: `curl -sI https://www.bodymath.io/` shows `Content-Security-Policy` with the same sources.
   Rollback: revert that PR.

## Decisions this runbook assumes

| ID | Answer used | Where it shows up |
|---|---|---|
| D4 | A: Deployment Protection off until launch | no bypass secret; curl checks on preview and staging hosts need no token |
| D6 | A: GitHub Actions bypass actor for Supplement Check | kept in the Phase 7 ruleset switch |
| D8 | A: open sign-up, no invite gate on production (decided 2026-12-19) | "Sign-up policy (P2)"; Phase 8 checks `disable_signup` false |
| D10 | A: Track A, push built but off | no push variables, no habits-dispatch on production |
| D11 | A: no Apple sign-in at launch | Phase 4 step 9 |
| D12 | A: 1,000 emails per hour, 60 s per-address wait | Phase 4 step 3 |
| D13 | A: rate limits first, CAPTCHA off (decided 2026-12-19) | Phase 4 step 4 |
| D14 | A: `max-age=63072000` without includeSubDomains or preload (decided 2026-12-19; revisit only if every subdomain serves HTTPS) | Phase 7 step 6 |
| D15 | No custom Auth domain for now (Tony, 2026-12-21); Phase 4 step 8 records "not used" | Phase 1 step 7, Phase 4 step 8 |
| D27 | A: emailed-deletion process | "Deletion requests by email (P7, D27-A)" |
| D47 | A: enforced CSP on /progress-photos/ from launch | "CSP promotion" |
| Sign-in | Google plus the 6-digit email code (Tony, 2026-12-20) | Phase 4 (Auth settings) |
| S1 | Postmark sends the sign-in codes (Tony, 2026-12-20); account, DPA and DNS are Tony's | Phase 4 step 1 (S3); the privacy draft's SMTP placeholder at publish (Phase 0 step 6) |
| G1, G3 | Tony signs off the privacy, terms and health-data pages himself, no lawyer review (2026-12-20) | Phase 0 step 6 |

## Facts (S15, S12)

| Fact | Production | Staging | Source and date |
|---|---|---|---|
| Region | us-east-2 (East US, Ohio) | us-east-1 (East US, N. Virginia) | Tony, Supabase dashboard, 2026-12-21 |
| Postgres version | 17.12 | 17.12 | `select version();`, Tony, Supabase dashboard, 2026-12-21; CI db matrix covers 17 |
| Backup retention | Daily, kept 7 days (Pro) | Daily, kept 7 days (Pro) | Tony, Supabase dashboard, 2026-12-21 |
| GitHub integration connected (auto-deploy of migrations) | No | No | Project Settings > Integrations, Tony, Supabase dashboard, 2026-12-21 |
| Max rows | 1000 | 1000 | Data API > Settings, Tony, 2026-12-21 |
| Supabase plan | Pro (organisation-wide, upgraded 2026-12-21; Spend Cap on) | Pro (same organisation) | Tony, Supabase dashboard, 2026-12-21 |
| Vercel plan | Pro (team BLOOM) | Pro (same team) | Vercel dashboard screenshot, 2026-12-21 |
| Security Advisor WARN findings noted | | | |

## Local rehearsal (session)

The session's run of the database path on local Postgres 16 (throwaway databases, stub roles, auth and storage from `tests/habits/supabase-stub.sql`); it does not replace Phase 2, and until the S17 dump lands its stand-in fixture is the four pre-launch migrations, dumped with `pg_dump --schema-only --no-owner --schema=public` and normalised.

| # | Check | Date | Who | Result |
|---|---|---|---|---|
| 1 | Normaliser on the stand-in dump: rules print create-schema-public 1, comment-schema-public 1, restrict-lines 2, supabase-roles 0; the output has 0 `CREATE SCHEMA public;`, 0 `\restrict`/`\unrestrict`, 0 `COMMENT ON SCHEMA public` | 2026-12-19 | Claude | PASS |
| 2 | Public-schema-only restore on a fresh stub with `psql -v ON_ERROR_STOP=1 -f`: exit 0; `select count(*) from public.profiles` returns 0 | 2026-12-19 | Claude | PASS |
| 3 | `preflight_production.sql`: exit 0, `transaction_read_only` on, marker `(table absent)` | 2026-12-19 | Claude | PASS |
| 4 | Marker bootstrap (Phase 3 step 5 SQL) before the migrations: `production`, 1 row | 2026-12-19 | Claude | PASS |
| 5 | Repair path: the four existing versions recorded, then each newer file in one transaction with ON_ERROR_STOP and its version recorded; versions equal the README manifest (19); habit_config mode `off` | 2026-12-19 | Claude | PASS |
| 6 | Every migration applied again, each in one transaction: all 19 exit 0, full dump (schema and data) identical | 2026-12-19 | Claude | PASS |
| 7 | `ops_cron_enable.sql`: cron.job lists exactly habits-cleanup, ops-check, ops-retention | 2026-12-19 | Claude | N/A: pg_cron is not installed locally (with the tests' cron stand-in the list is exactly those three) |
| 8 | `setup-all.sql` on the production-marked database stops with STAGING ONLY (psql exit 3); preflight before and after identical (25 tables, same counts) | 2026-12-19 | Claude | PASS |
| 9 | `verify_production.sql` (runbook command), non-platform rows diffed against `verify_production.ci.expected`: no diff (40 rows) | 2026-12-19 | Claude | PASS |
| 9b | Verify straight after the repair path, with the new step (fresh databases: restore, Phase 2 step 5, preflight, marker, repair record, the 15 newer files): non-platform rows equal `verify_production.ci.expected`, no re-run of all 19 | 2026-12-19 | Claude | PASS: anon table grants in public 21 after the restore, 0 after step 5. Without the step, the three anon-access rows and the public grants row read not ok |
| 10 | Upgrade from the old staging shape (`tests/fixtures/staging-993ecb1.sql` plus rows in 21 tables), the staging marker, then `setup-all.sql` (every migration plus the overlay): exit 0, row counts unchanged, verify (staging) 40 non-platform rows ok; also `tests/migrations.test.js` case (7) | 2026-12-19 | Claude | PASS |
| 11 | Suites: migrations 100 passed, 1 pending (case 2 waits on S17); migration-names 11 passed, 1 pending (same); launch-runbook 69 passed | 2026-12-19 | Claude | PASS |

## Rehearsal results

Filled in during Phase 2. Every row must read PASS before Phase 3.

2026-12-30, session, move (B): `tools/rehearse.sh` on local Postgres 17.12 with production's own schema
(`tests/fixtures/prod-schema.sql`, sha256 de277b618ea3): rows S17, 2 to 9, AC and 26 PASS (26 without the extension and
storage rows, which a local server can't have). `tools/launch-db.sh --apply` on a copy with production's exact default
privileges and sample rows: every row PASS, all rows unchanged; stopped partway and run again: PASS, first backup kept.

| # | Check | Date | Who | Result |
|---|---|---|---|---|
| 1 | Project count: third project possible (Pro, or staging paused) | | | |
| 2 | Fixture restore exits 0; `select count(*) from public.profiles` returns 0 | | | |
| 3 | Existing four migration files re-run on the restore, each in one transaction: exit 0; anon table grants in public count 0 | | | |
| 4 | Preflight on rehearsal exits 0, read only, marker absent | | | |
| 5 | Marker bootstrap reads production before the migrations | | | |
| 6 | Migration repair: the four existing versions applied on the remote, newer ones local only | | | |
| 7 | Migration versions equal the README manifest; habit_config mode off | | | |
| 8 | cron.job lists exactly habits-cleanup, ops-check, ops-retention | | | |
| 9 | setup-all.sql refuses with STAGING ONLY; nothing changed | | | |
| 10 | Auth settings: google true, email true | | | n/a: cut 2026-12-22 (Phase 2 steps 12 to 17) |
| 11 | Release-branch preview uses rehearsal; staging host still returns the staging URL | | | n/a: cut 2026-12-22 (Phase 2 steps 12 to 17) |
| 12 | Release-branch preview headers: /habits/ same-origin, / strict-origin-when-cross-origin (paste output) | | | n/a: cut 2026-12-22 (Phase 2 steps 12 to 17) |
| 13 | T7: Google sign-in, desktop | | | n/a: cut 2026-12-22 (Phase 2 steps 12 to 17) |
| 14 | T7: Google sign-in, iPhone | | | n/a: cut 2026-12-22 (Phase 2 steps 12 to 17) |
| 15 | T7: Google sign-in, Android | | | n/a: cut 2026-12-22 (Phase 2 steps 12 to 17) |
| 16 | T7: email-code sign-in, desktop (automated) | | | n/a: cut 2026-12-22 (Phase 2 steps 12 to 17) |
| 17 | T7: email-code sign-in, phone emulation, iPhone 13 and Pixel 7 (automated; in-app browsers covered by T1 on staging) | | | n/a: cut 2026-12-22 (Phase 2 steps 12 to 17) |
| 18 | T7: save a result and see it on the profile | | | n/a: cut 2026-12-22 (Phase 2 steps 12 to 17) |
| 19 | T7: weight log, add, edit, delete | | | n/a: cut 2026-12-22 (Phase 2 steps 12 to 17) |
| 20 | T7: photos upload and compare; measurements | | | n/a: cut 2026-12-22 (Phase 2 steps 12 to 17) |
| 21 | T7: habits tick and Undo | | | n/a: cut 2026-12-22 (Phase 2 steps 12 to 17) |
| 22 | T7: export | | | n/a: cut 2026-12-22 (Phase 2 steps 12 to 17) |
| 23 | T7: delete account; Storage has no folder for that user | | | n/a: cut 2026-12-22 (Phase 2 steps 12 to 17) |
| 24 | 1,500 weigh-ins and 1,200 habit entries show the newest | | | n/a: cut 2026-12-22 (Phase 2 steps 12 to 17) |
| 25 | tools/rls-probe.mjs all PASS, cleaned up | | | n/a: cut 2026-12-22 (Phase 2 steps 12 to 17) |
| AC | Access check (rehearsal_access_check.sql): anon denied; own rows only; habit_config off, push off; rolled back | | | |
| 26 | verify_production.sql every row ok | | | |
| 27 | Track A: no reminder UI; POST /api/habits/device returns 404 | | | n/a: cut 2026-12-22 (needs the Preview); habit_config push off is in AC, and the live check runs at L12 |
| 28 | Project bodymath-rehearsal deleted (no Preview variables were added) | | | |

## Production check log

| When | What | Result (paste or link) |
|---|---|---|
| Phase 3 step 4 | preflight before | |
| Phase 3 step 10 | verify_production.sql | |
| Phase 3 step 10 | preflight after (row counts unchanged) | |
| Phase 8 step 10 | rls-probe on production | |
| Phase 9 step 4 | CSP 14-day query | |

## Auth steps (P1)

Sign-in is Google plus a 6-digit email code (`BMAuth.emailCode` in `assets/js/auth.js` asks Supabase for a code with
`shouldCreateUser` and never sends a link). The two email templates live in `supabase/production/email-templates/`. Do
every Supabase step on **staging first**, then production. Phase 4 is the production tick list; these are the full
steps behind it. Nothing here is done by the session; Tony types every value and never pastes one into the chat.

Order: steps 1 and 2, then 3 and 4 on staging, then 13 (T1), then 3 to 12 on production before the launch merge (L11),
then 14 (T8) within 15 minutes of it.

1. **[S1]** Owner: Tony. Choose the email provider (Postmark or Resend) on a paid plan whose daily quota is above 24 times the D12 hourly rate or the expected daily sign-ups, whichever is smaller, and accept its data processing agreement. Pass: the plan, its daily quota and its monthly cost are sent to the session for `docs/data-inventory.md`.
2. **[S2]** Owner: Tony. Add bodymath.io and the sender `no-reply@bodymath.io` in the provider, then copy its SPF, DKIM and DMARC records into DNS. Pass: the provider shows the domain as verified, and a received code email shows `DMARC: PASS` in Gmail's "Show original".
3. **[S3]** Owner: Tony. Supabase > Authentication > Emails > SMTP Settings, on staging AND production: custom SMTP on, sender `no-reply@bodymath.io`, sender name `Bodymath`, the provider's host, port, user and password. Pass: step 4's email test works on both projects.
4. **[S4]** Owner: Tony. Supabase > Authentication > Emails > Templates, on staging AND production: paste `supabase/production/email-templates/confirm-signup.html` into "Confirm signup" and `supabase/production/email-templates/magic-link.html` into "Magic Link" (the subject is in each file's top comment: "{{ .Token }} is your Bodymath sign-in code" and "{{ .Token }} is your Bodymath sign-up code", so the code shows in the notification banner and iOS can offer it to AutoFill). Both send `{{ .Token }}` only, never `{{ .ConfirmationURL }}`. Then set the email OTP expiry to 600 seconds and the OTP length 6 (6 digits). Pass: a brand-new address AND an existing address each get a 6-digit code with no link, in the inbox (not spam), within 60 seconds, at Gmail, iCloud and Outlook.
5. **[S5, D12]** Owner: Tony. Supabase > Authentication > Rate Limits (production, the same on staging): "Rate limit for sending emails" at the D12 answer (D12-A: 1,000 per hour), keeping the 60-second wait per address; "Rate limit for token verifications" at the default or lower. Pass: the dashboard shows these values (screenshot kept with this runbook's check log).
6. **[S6, D13]** Owner: Tony. Production Auth hardening: "Secure email change" on, JWT expiry 3600 seconds, CAPTCHA per D13 (D13-A: off). The exact rows are in "Hardening (P8)". Pass: each value matches (screenshot).
7. **[S7]** Owner: Tony. Google Cloud Console > APIs & Services: consent screen app name **Bodymath**, the logo, authorized domain bodymath.io, privacy URL https://www.bodymath.io/privacy/ and terms URL https://www.bodymath.io/terms/; publishing status **In production**; the site's OAuth client has redirect URI `https://ibuoklisbfeomrtjedui.supabase.co/auth/v1/callback` and JavaScript origin `https://www.bodymath.io`. Submit brand verification once the early privacy page is live. Pass: after the launch, a Google account NOT on the test-user list signs in on https://www.bodymath.io and the account chooser says "Bodymath", not the supabase.co address.
8. **[S8]** Owner: Tony. Supabase > Authentication > URL Configuration. Production: Site URL `https://www.bodymath.io`; Redirect URLs exactly `https://www.bodymath.io/**` and `https://bodymath.io/**` (remove the vercel.app alias, localhost and preview wildcards). Staging: the preview host pattern. Pass: production lists only those two redirect URLs; staging sign-in works from the preview URL; after the launch, a sign-in started on the bare bodymath.io address of a calculator ends signed in on www with the result saved.
9. **[D11]** Owner: Tony. No Sign in with Apple at launch (D11-A). Pass: Supabase > Authentication > Sign In / Providers shows the Apple provider off.
10. **[S7]** Owner: Tony. Google provider in Supabase (production): enabled with the OAuth client ID and secret from step 7 (typed into Supabase only). Pass: `https://ibuoklisbfeomrtjedui.supabase.co/auth/v1/settings?apikey=<the publishable key in assets/js/auth.js>` shows `"google": true` (checked again in Phase 8).
11. **[S4]** Owner: Tony. Email provider in Supabase (production) enabled, so the code from step 4 can be sent. Pass: the same settings URL shows `"email": true`.
12. **[S3, S4]** Owner: session, after Tony's staging pass. The Habits sign-in moves to the same email codes (`BMAuth.emailCode`) only after steps 3 and 4 pass on staging. Pass: steps 3 and 4 are ticked for staging before that change is made.
13. **[T1]** Owner: Tony. Before the production flip, on a staging preview URL with steps 3 and 4 done on staging: iPhone Safari (Google), Instagram on iOS (email code), Android Chrome (Google), TikTok on Android (email code). Calculate, Save, sign in. Pass: Google is hidden inside Instagram and TikTok; the code arrives within 60 seconds; switching to Mail and back keeps the code screen; the saved result appears on /profile/; all four lines PASS with screenshots sent.
14. **[T8]** Owner: Tony. Right after the flip (part of L12): repeat step 13 on https://www.bodymath.io with one in-app browser and one normal browser. The in-app browser is **Instagram** (not tested on staging; TikTok passed there on 2026-12-22): send the link in an Instagram DM written with `https://` at the front, or Instagram shows plain text instead of a link. Android Google sign-in was not proven on a real device (same code path as the iPhone Google pass, plus Pixel 7 emulation): watch the first Android Google sign-ins in Supabase > Logs (Auth) and the error monitor during Phase 9. Pass: the same checks as step 13 hold on production, and Supabase > Logs (Auth) shows no errors for those sign-ins.

## Sign-up policy (P2)

Launch policy (D8-A): **open sign-up for everyone**. The invite gate (the staging overlay that asks `member_me`) is
staging only: production has no invite list and the live site never calls it. Abuse is handled first by the Auth rate
limits ("Auth steps (P1)" step 5), then by the kill switch below. The Rollback plan points here.

1. **[D8]** Owner: Tony. Confirm the launch policy. Pass: the decision log in "Turning it on for the public (P10)" reads D8-A, and after the flip `https://ibuoklisbfeomrtjedui.supabase.co/auth/v1/settings?apikey=<publishable key>` shows `"disable_signup": false`.
2. **[D8]** Owner: Tony. The kill switch, used only when sign-up abuse appears: Supabase production > Authentication > Sign In / Providers > **"Allow new users to sign up" OFF**. Existing accounts keep signing in and keep their data. A brand-new person sees "New sign-ups are paused right now. The calculators are still free, and your result is kept on this device." (the copy in `assets/js/auth.js`, for both Google and the email code). Pass: the settings URL shows `"disable_signup": true`, a new email address gets the paused copy instead of a code, and an existing account still signs in.
3. **[D8]** Owner: Tony. Turning sign-up back on: the same toggle ON. Pass: the settings URL shows `"disable_signup": false` and a new email address receives a code.
4. **[S11]** Owner: Tony. Practise steps 2 and 3 on staging once before the launch. Pass: with the toggle off, a brand-new Google account and a new email address both show the paused copy and an existing account still signs in; with it back on, sign-up works again. The date is recorded in the Go log.

## Deletion requests by email (P7, D27-A)

For people who ask by email to have their account and data deleted (for example because they can no longer sign in).
The in-app "Delete account" in Settings stays the first choice; this process covers everyone else. P7 may extend it.

1. **[D27]** Owner: Tony. A request arrives at the privacy contact address shown on the privacy page. Tony logs the date received in his own private tracker (never in this public repo, never with the person's email address in a commit or issue). Pass: the received date is in the private tracker.
2. **[D27]** Owner: Tony. Check it is the account holder: act only on a request sent from, or confirmed by a reply from, the email address the account signs in with (the email shown for it in Authentication > Users). If the person can still sign in, reply with the in-app route (Profile > Settings > Delete account) instead. Pass: the sender matches the account's email in Authentication > Users, or a reply from that address confirmed it.
3. **[D27]** Owner: Tony. Find the account: Supabase production > Authentication > Users, search by that email address. No account: reply that no account uses that address, and stop. Pass: exactly one account is found, or the no-account reply was sent.
4. **[D27]** Owner: Tony. Note its user id (the ID column), then delete it: Authentication > Users > the account > Delete user. Every row that belongs to it is deleted with it (cascade; on staging a trigger also removes its invitation). Its progress photos are removed from Storage by the daily photo sweep within 24 hours, or at once: Storage > progress-photos > the folder named with the user id > select all > Delete. Pass: the account is no longer listed in Authentication > Users.
5. **[D27]** Owner: Tony. Check, in the SQL Editor (read only), with the user id in place of `<uid>`. Pass: every `rows_left` is 0.
   ```
   select c.table_name, (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I where user_id = %L', c.table_name, '<uid>'), false, true, '')))[1]::text as rows_left
   from information_schema.columns c where c.table_schema = 'public' and c.column_name = 'user_id' order by 1;
   ```
   The next day: `select count(*) from storage.objects where bucket_id = 'progress-photos' and (storage.foldername(name))[1] = '<uid>';` Pass: 0.
6. **[D27]** Owner: Tony. Analytics: under D23-A the pseudonymous analytics data is kept, as the privacy page says; nothing to do. Pass: nothing was sent to the analytics provider.
7. **[D27]** Owner: Tony. Reply to the person that the account and its data are deleted, within the deadline the privacy page states: at most 30 days (GDPR) and 45 days (US state health-data laws), so aim for 30. Pass: the reply is sent within 30 days of the received date.
8. **[D27]** Owner: Tony. Record the completion as one dated line with no personal data (for example "2027-01-05 emailed deletion request completed"), in the private tracker, never with the email address or user id. Pass: the line exists and holds only the date and the outcome.

## Hardening (P8)

The database and Auth hardening checks for the profile area. Supabase Dashboard, **production** project (apply the
same Auth values on staging). Tick each line and keep a screenshot. The member-path header rules are checked by
`tests/headers.test.js` in CI and live by Phase 7 step 6.

1. **[S4]** Owner: Tony. Authentication > Emails: email OTP expiry **600** seconds and OTP length **6**. Pass: the dashboard shows 600 and 6.
2. **[S5, D12]** Owner: Tony. Authentication > Rate Limits: "Rate limit for sending emails" **1,000 per hour** (D12-A) with the **60-second** wait per address kept; "Rate limit for token verifications" at the default or lower. Pass: the dashboard shows 1,000 per hour and 60 seconds, and the verification limit is at or below the default.
3. **[S6]** Owner: Tony. Authentication > Emails (or Sign In / Providers > Email): "Secure email change" **on**. Pass: the toggle is on.
4. **[S6]** Owner: Tony. Authentication > Sessions (JWT settings): JWT expiry **3600** seconds (the default). Pass: the dashboard shows 3600.
5. **[S6, D13]** Owner: Tony. Authentication > Attack Protection: CAPTCHA **off** (D13-A). Turn it on only if abuse appears after the rate limits; Turnstile would first need a privacy policy update. Pass: the toggle is off, or on with the privacy update recorded in the Go log.
6. **[L7.7]** Owner: Tony, session compares. `supabase/ops/verify_production.sql` after the migrations (Phase 3 step 10). Its rows include RLS and own-rows policies on every member table, no `anon` access to them, `delete_my_account` callable by `authenticated` only, the saved-results cap trigger, pinned `search_path` on every function, and "authenticated can call only the client_functions list". Pass: every row reads ok = true, pasted into the Production check log.
7. **[L7.7]** Owner: Tony. Database > Advisors > Security Advisor (Phase 3 step 11). Pass: no ERROR findings and no `function_search_path_mutable` for the new functions; any WARN finding is fixed or noted in the Facts table.

## Turning it on for the public (P10)

The profile area's part of the public launch. The phases above are the order of work; this section adds the
profile checks to them and does not repeat their steps. Accounts launch without Photos, measurements and Habits on
(Habits stays `off` in the database until the "Habits rollout" section opens it).

1. **[D1]** Owner: Tony. The pre-launch validation approach (D1-A): no URL override on the live site (the old accounts URL parameter does nothing there), member testing on the staging preview, and Claude's live smoke right after the flip with the rollback ready. Pass: D1 is recorded in the decision log below before the main hotfix is opened.
2. **[L6]** Owner: session prepares, Tony confirms. Phase 0's gates, plus: the profile parts (sign-in, sign-up policy, profile page, editing, saving results, settings and sign-out, account deletion, database security, privacy and legal) are graded A on staging. Pass: the re-grade report linked in the Go log lists each of them as A, or "A pending Tony" with a step of L7 or later.
3. **[T1]** Owner: Tony. "Auth steps (P1)" step 13 has passed on staging. Pass: all four T1 lines PASS with screenshots, recorded before Phase 3.
4. **[L7]** Owner: Tony. Phase 3's `supabase db push` applies the profile migrations with the rest, including `supabase/migrations/20261218000000_limits.sql` (the saved-results cap and text limits), `20261219000000_weight_log_guards.sql` and `20261220001000_delete_my_account_v3.sql`. Pass: `select version from supabase_migrations.schema_migrations where version in ('20261218000000','20261219000000','20261220001000')` returns three rows, and "Hardening (P8)" steps 6 and 7 pass.
5. **[L8.1]** Owner: Tony. Phase 4 with "Auth steps (P1)" steps 3 to 11 and "Sign-up policy (P2)" step 1 done on production. Pass: every one of those steps is ticked.
6. **[L11]** Owner: session prepares, Tony approves. The launch PR (Phase 7 step 2) holds, for the profile area: `ACCOUNTS_LIVE = true` in `assets/js/layout.js`; the bodymath.io redirects for `/profile` and `/trending-weight-tracker` deleted from `vercel.json` (all of them, on the live hosts; the alias 308 to www stays first); PRODUCT.md and README moved from "held behind the launch switch" to live (A15, with the diff sent to Tony first). Pass: `node tests/launch-switch.test.mjs` is green on the launch PR head (it fails on a half-flipped switch), and so is the `browser (launch)` job, which runs the accounts-only production-mode case for both sign-in methods.
7. **[L12]** Owner: session. Within 15 minutes of the merge: `node tests/live-smoke.browser.js` (Phase 8 step 1). In post-launch mode it also checks that /profile/ answers 200 with the sign-in panel, the account menu shows Google and "Continue with email", /privacy/, /consumer-health-data/ and /terms/ answer 200 and are linked from the signed-out footer on the home page and on a calculator, the console shows no errors, and the old accounts URL parameter changes nothing. Pass: it exits 0 and its first line says `post-launch mode`.
8. **[L12]** Owner: Tony (or the session if Supabase is reachable from its environment, A14). The auth-settings check: open `https://ibuoklisbfeomrtjedui.supabase.co/auth/v1/settings?apikey=<the publishable key in assets/js/auth.js>` in a browser (Phase 8 step 3). Pass: the JSON shows `"google": true`, `"email": true` and `"disable_signup": false` (D8-A); the values are recorded in the Production check log.
9. **[T8]** Owner: Tony. "Auth steps (P1)" step 14 and Phase 8 step 2 on real phones. Pass: every T8 line works and Supabase > Logs (Auth) shows no errors.
10. **[L13]** Owner: Tony. Delete a throwaway production account from Settings (Phase 8 step 11). Pass: it lands on the home page with "Your account and all your data were deleted.", the account is gone from Authentication > Users, and the leftover-rows query in "Deletion requests by email (P7, D27-A)" returns 0 for every table.

Rollback: the "Rollback plan" above (Instant Rollback brings back the `/profile/` 307), plus the sign-up kill switch in
"Sign-up policy (P2)" when the problem is new accounts rather than the code.

Decision log (Tony answered every one "default" on 2026-12-18):

| ID | Answer used | Where it shows up |
|---|---|---|
| D1 | A: no accounts URL override; staging preview testing and the live smoke after the flip | step 1; `tests/production-mode.browser.js`, `tests/live-smoke.browser.js` |
| D2 | A: trainbloom-calculators.vercel.app 308s to https://www.bodymath.io (the first redirect in vercel.json) | `tests/launch-switch.test.mjs` |
| D8 | A: open sign-up; invite gate staging only; kill switch | "Sign-up policy (P2)" |
| D16 | A: sign out on this device only | Settings and the account menu |
| D25 | A: one server endpoint, `POST /api/account/delete` | step 10 |
| D26 | JSON export ("Download my data"); the photo zip when Photos is on | Settings > Privacy & support |
| D27 | A: emailed deletion requests handled by hand | "Deletion requests by email (P7, D27-A)" |
| D28 | A: in-site unsaved-changes sheet and draft restore | Profile editing |
| D29 | A: 1,000 saved results per account | `20261218000000_limits.sql` |

## Habits rollout

Who may use Habits is decided by the database, `habit_config.mode`: `off` (nobody), `testers` (the accounts in
`habit_testers`), `members`, `everyone`. Signed-out visitors learn only the mode, through `habit_status()`. The server
switch `HABITS_MODE` (Vercel env: `off`, `staging`, `live`) only says the server side is configured; it never opens
Habits on its own. Decided defaults: testers for about a week, then everyone (D9-A); push reminders built but off on
production (D10-A, Track A: never set `HABITS_PUSH_ENABLED`, VAPID or dispatch variables on Production; without
`HABITS_PUSH_ENABLED=1` the device and test endpoints answer 404 whatever `HABITS_MODE` says, and Preview staging sets
it to `1` for testers); the app is named
"Bodymath Habits" / "Habits" and stays noindex (D44).

Run the steps in this order. Each one has a pass check; stop at the first one that fails.

1. **X2 merge.** The X2 branch (fonts and shared fixes) is merged into the working branch.
   Pass: the working branch contains the X2 merge commit and CI is green.

2. **Staging marker and setup (S9).** In the staging SQL editor, run the S9 marker SQL, then the regenerated
   `supabase/staging/setup-all.sql`.
   Pass: `select name from bm_private.environment` returns `staging` and `select mode from habit_config` returns
   `testers`. Until this step has run, the staging health check (`GET` on staging's `api/health`) answers 503
   (`habit_ops_status()` is missing, so the Habits part reports `unreachable`); that is expected, not a failure, and
   clears after `setup-all.sql`.

3. **Enable pg_cron on production.** Supabase dashboard, production project, Database, Extensions: turn on `pg_cron`.
   Pass: `select extname from pg_extension where extname = 'pg_cron'` returns one row.

4. **Production marker, migrations, ops jobs (L7), in Phase 3's order.** Follow Phase 3 of this runbook: the
   marker bootstrap FIRST (Phase 3 step 5, **[L7.6]**: it creates `bm_private.environment` and marks it
   `production` before any migration), then `supabase db push` (Phase 3 step 8, **[L7.5]**; the Habits files are
   20261220000500_habits_access.sql through 20261220000900_habits_ops.sql, then 20261220001100_habits_me_has_data.sql,
   and start Habits with the database mode `off`), then `supabase/ops/ops_cron_enable.sql` (Phase 3 step 9, **[L7.6b]**). Do not insert the marker again
   after the migrations.
   Pass: `select count(*) from pg_tables where tablename like 'habit%'` is at least 12; `select mode from habit_config`
   returns `off`; `select name from bm_private.environment` returns `production`;
   `select to_regprocedure('public.is_member_id(uuid)') is not null` is true;
   `select has_function_privilege('authenticated','public.habit_access_ok_id(uuid)','execute')` is false.

5. **Vercel Production environment (L8).** Set `HABITS_MODE=live`, the production project's `SUPABASE_URL`
   (https://ibuoklisbfeomrtjedui.supabase.co), `SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY` (the shared names;
   never set the legacy `HABITS_SUPABASE_*` names on Production), and `OPS_HEALTH_SECRET`. Keep `HABITS_MODE=staging`
   on Preview.
   Pass: the Production environment lists exactly these values and no `HABITS_PUSH_ENABLED`.

6. **Launch deploy, with the database mode still `off`.** The deploy that removes the six `/habits` redirects from
   `vercel.json` (in the same deploy PR: flip `LAUNCHED` to `true` in `tests/habits/vercel-config.test.js`, and change
   `tests/merge-guard.test.js`'s expected `/habits` redirect rules from two per production host to none, keeping only
   the two `/habits/demo` rules), keeps the
   `/habits/demo` redirects and the `/habits` no-store and noindex headers, and sets `window.BM_XP_ON = true`. Needs
   deploy approval.
   Pass, checked BOTH signed out (a private window) AND signed in as a member:
   - https://www.bodymath.io/habits/ returns 200 and shows "Habits isn’t available right now." (signed out: no sign-in
     form);
   - https://www.bodymath.io/habits/demo/ redirects to /habits/;
   - the signed-in member sees no Habits tab.

7. **Production API checks (L12).** `GET https://www.bodymath.io/api/habits/env` returns `enabled:true, live:true` and no
   project URL or key. The health check from Phase 8 step 5 (`read -rs OPS_HEALTH_SECRET`, then `curl` with that variable as the bearer, never typed inline)
   returns `habits.projectRef` `ibuoklisbfeomrtjedui`, `habits.environment` `production` and `habits.mode` `off`; then
   run the ops-watch simulate alert test (`/api/health?simulate=fail` answers 503).
   Pass: all three answers match.

8. **Testers (L10).** Enroll two testers and open the testers stage (a database change, no deploy):
   `select public.habit_enroll_tester('<email A>'), public.habit_enroll_tester('<email B>');` then
   `update habit_config set mode='testers';`.
   Pass, checked signed out AND signed in:
   - signed out (a private window), /habits/ shows "Habits is open to a small group of testers right now. Sign in if
     you’re one of them.";
   - signed in as a non-tester, /habits/ shows "Habits isn’t on for this account yet. It’s open to a small group of
     testers right now." and there is no Habits tab;
   - the real-phone smoke test with a tester account on bodymath.io: sign in, create "Take creatine", tick, Undo,
     check Progress; no "Test" text anywhere; /habits/demo/ redirects to /habits/;
   - the RLS probe (`node tools/habits-rls-probe.mjs` with two tester tokens) ends with `ALL DENIED`;
   - the 1,500-row staging check passes;
   - `select count(*) from habit_testers` returns 2.

9. **Privacy and legal sign-off.** The Habits privacy text is approved (H10/X6). If the approved text isn't live
   yet, deploy it first (deploy approval).
   Pass: the sign-off is recorded in `docs/legal-signoff.md` and the live privacy page has the Habits paragraph.

10. **Everyone (L14).** `update habit_config set mode='everyone';` This is a database change only: no deploy.
    Pass: `select mode from habit_config` returns `everyone`; a private window shows "Sign in to track your habits.
    It’s free."; a member who is not a tester sees the Habits tab within 5 minutes.

### Kill switch

`update habit_config set mode='off';` No deploy. Any page load more than 5 minutes later, or in a new tab, shows no
Habits tab (the client remembers a yes for at most 5 minutes and never remembers a no), and /habits/ says "Habits isn’t
available right now." on its next load, signed in or out. To take the server side down as well, set `HABITS_MODE=off`
on Production and redeploy: every /api/habits/* answer is then 404.

## Go log

| Date | Step (checklist ID) | Tony's go | Notes |
|---|---|---|---|
| | | | |

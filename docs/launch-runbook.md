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
6. **[L6]** Owner: session. CI is green on the launch PR head and the branch is not behind `main`. Pass: every job (`static-unit`, `db (15)`, `db (17)`, the five `browser (...)` shards, `behind-main`, `main-checks`) is green on the same commit.
7. **[L6]** Owner: Tony. Tony approves the launch itself. Pass: a dated "go" for the launch in the Go log.

## Phase 1: Plans, facts and backup tools

1. **[S13]** Owner: Tony. Production Supabase on **Pro** (daily backups, no pausing) with the Spend Cap on. Pass: Settings > Billing shows Pro, and Database > Backups lists daily backups; plan name and quotas written into `docs/ops.md`.
2. **[S14]** Owner: Tony. Usage and spend alerts, weekly project email, storage and egress quotas checked for photos. Pass: Billing > Usage shows alerts to Tony's email (screenshot).
3. **[S19]** Owner: Tony. Vercel plan allows commercial use (Pro if commercial); deployment-failure notifications on; spend alerts on if Pro. Pass: notification and billing pages show these (screenshots); the plan is recorded in `docs/ops.md`.
4. **[S15]** Owner: Tony, session records. Region and Postgres version of each project, backup retention, and whether a GitHub integration is connected (Project Settings > Integrations). Pass: each value is in the Facts table below and in `docs/data-inventory.md`, and the CI `db` matrix includes production's Postgres major version.
5. **[S12]** Owner: Tony. Max rows on both projects (Project Settings > Data API > Max rows). Pass: both read 1000, recorded in the Facts table.
6. **[L7.1]** Owner: Tony. Backup tool prerequisite, checked now so Phase 3 does not stall: **either** Docker Desktop is running (the Supabase CLI runs pg_dump in a container) **or** a local `pg_dump` of the same major version as production is installed. `[terminal]` Pass: `docker info` prints a "Server:" section and `supabase --version` prints a version, **or** `pg_dump --version` prints the same major version as production (Facts table). Without a terminal: Phase 3 step 3 uses the Pro plan's daily backup instead.
7. **[D15]** Owner: Tony. Custom sign-in domain (such as auth.bodymath.io). Decided 2026-12-19: not at launch. Pass: the decision is recorded in the Decisions table; if yes, it is set up in Phase 4 step 8.

## Phase 2: Rehearsal on a throwaway project

The rehearsal runs the whole production path on a NEW project named `bodymath-rehearsal` (never staging), with the
launch PR's code on a Preview environment scoped to the release branch. Record every result in the Rehearsal results
table below.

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
15. **[T7]** Owner: Tony. Device checks on the rehearsal Preview URL: Google sign-in on desktop, iPhone and Android; email code from the Instagram and TikTok in-app browsers; every journey by hand (save a result, profile, weight, photos, measurements, habits tick and Undo, export, delete account). Pass: every T7 row in the Rehearsal results table reads PASS.
16. **[L5]** Owner: Tony with the session. Seed a 1,500-row weight log and 1,200 habit entries for one rehearsal test account. Pass: the Weight tab and Habits show the newest entries.
17. **[L5]** Owner: Tony. `[terminal]` `node tools/rls-probe.mjs` against the rehearsal project (publishable key and two throwaway accounts). Pass: every line PASS and the last line says both accounts are cleaned up.
18. **[L5]** Owner: Tony. `[terminal]` `supabase/ops/verify_production.sql` on the rehearsal project, plus the Track A checks: no reminder UI appears, and `POST <rehearsal preview>/api/habits/device` returns 404. Pass: the command below prints nothing and exits 0 (every row ok = true; habits-dispatch absent while `push_enabled` is false), and both Track A checks hold.
   ```
   psql "$REHEARSAL_DB_URL" -X -q -A -t -F '|' -v ON_ERROR_STOP=1 -f supabase/ops/verify_production.sql | cut -d'|' -f1-3 | diff - supabase/ops/verify_production.platform.expected
   ```
19. **[L5]** Owner: Tony. Clean up: remove the release-branch Preview variables, delete `bodymath-rehearsal`, unpause staging if step 1 paused it. Pass: the project is gone from the organization's list and the staging host's `/api/habits/env` still returns the staging URL.

## Phase 3: Production database

The production database gets the whole migration set once, here. Paste each output to the session; it contains no
secrets.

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
8. **[D15]** Owner: Tony, then the session. Only if D15 = yes: Tony sets up the custom Auth domain, with the Google redirect URI updated to it; the session then adds `https://<custom domain>` and `wss://<custom domain>` to the site CSP in vercel.json (`connect-src` and `img-src`) and switches the client's Supabase URL to the custom domain, both in the launch PR. Pass: `node tests/headers.test.js` is green on the launch PR; `curl -sI <release-branch preview URL>/` (and after the flip `curl -sI https://www.bodymath.io/`) shows the custom domain in `Content-Security-Policy-Report-Only`; the Google account chooser names bodymath.io (checked in Phase 8). With D15 = no: "not used" is recorded.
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
3. **[S26]** Owner: Tony. Uptime monitors on `https://www.bodymath.io/` and `https://ibuoklisbfeomrtjedui.supabase.co/auth/v1/health?apikey=<publishable key>` (see `docs/ops.md`). Pass: both show Up with HTTP 200 for 24 hours (screenshots); a paused-monitor test notification arrives; ops-watch "Run workflow" with `simulate = true` opens an incident issue within 10 minutes and a `simulate = false` run closes it with "recovered".
4. **[S31]** Owner: Tony. The staging alarm drill (X4), as written in `docs/ops.md`. Pass: an "incident" issue labelled `staging` opens within 30 minutes, and closes within 30 minutes after the real value is restored; both run links are recorded in `docs/ops.md`.
5. **[L7.6b]** Owner: Tony. The production ops jobs from Phase 3 are running. Pass: 10 minutes after Phase 3 step 9, `select count(*) from ops.heartbeats` is above 0 and `select d.status from cron.job_run_details d join cron.job j using (jobid) where j.jobname = 'ops-check' order by d.start_time desc limit 1` returns `succeeded`.

## Phase 7: The flip

1. **[L11]** Owner: Tony, session prepares. The session's draft PR "Members launch (do not merge)" holds the launch changes (accounts and photos switched on, live-host redirects removed except /habits/demo/, tracker indexable and in sitemap.xml, beta and test wording removed, Habits app name per D44, footer legal links, PRODUCT.md and README updates). Tony marks it "Ready for review". Pass: every CI job is green on its head commit.
2. **[L11]** Owner: Tony. **Immediately before merging**, set `PHOTOS_LIVE=1` in Vercel Production (the server switch; the PR flips the matching client constant). Pass: `PHOTOS_LIVE` is listed in the Production scope, and the time it was set is in the Go log.
3. **[L11]** Owner: Tony. Merge the launch PR with "Create a merge commit"; Vercel deploys it. Habits stays `off` in the database. Pass: `curl -sI https://www.bodymath.io/progress-photos/` and `curl -sI https://www.bodymath.io/trending-weight-tracker/` return 200 (not 307); https://www.bodymath.io/habits/ returns 200 and shows "Habits isn't available right now." signed out and signed in; https://www.bodymath.io/habits/demo/ redirects to /habits/.
4. **[S21]** Owner: Tony. Ruleset switch, right after the merge: "main protection" required checks become `static-unit`, `db (15)`, `db (17)`, `browser (members)`, `browser (flows)`, `browser (tools)`, `browser (habits)`, `browser (launch)` and `main-checks`, keeping the D6-A bypass. Pass: a test PR into main lists all nine as Required and they report; the next Supplement Check run still lands its commit.
5. **[L11]** Owner: session. Live headers. Pass: `curl -sI https://www.bodymath.io/` shows `Strict-Transport-Security: max-age=63072000` (D14-A: no includeSubDomains or preload unless Tony confirmed), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `X-Frame-Options: DENY`, `Reporting-Endpoints: csp="/api/monitor/csp"` and `Content-Security-Policy-Report-Only`; `/habits/` shows `Referrer-Policy: same-origin`; `/progress-photos/` shows an enforced `Content-Security-Policy` (D47-A).

## Phase 8: Live checks within 15 minutes, then Habits testers

1. **[L12]** Owner: session, then Tony sets the variable. `node tests/live-smoke.browser.js` against the live site. It reads the launch mode from the site itself (`GET /profile/` answering 200, or `BM_ACCOUNTS_ON` true), so its first line must say `post-launch mode`; the ops-watch smoke run started by the launch merge checks the same way. Then, and not before the launch deployment is Ready, Tony sets the repository variable `OPS_PRODUCTION_LIVE` to `true` (GitHub > Settings > Secrets and variables > Actions > Variables; see `docs/ops.md`). Pass: it exits 0 in post-launch mode, and `OPS_PRODUCTION_LIVE` is listed as `true`.
2. **[T8]** Owner: Tony. The live device smoke test on iPhone and Android (save, weigh-in, photo, export, delete a throwaway account; tracker landing in a private window; /habits/ says it isn't available). Pass: every T8 line works and Supabase > Logs (Auth) shows no errors.
3. **[L12]** Owner: Tony. `https://ibuoklisbfeomrtjedui.supabase.co/auth/v1/settings?apikey=<publishable key>`. Pass: `"google": true`, `"email": true` and `disable_signup` false (D8-A open sign-up).
4. **[L12]** Owner: session or Tony. `GET https://www.bodymath.io/api/habits/env`. Pass: `enabled: true, live: true`.
5. **[L12]** Owner: Tony. `[terminal]` The health check, with the secret read from the keyboard into a shell variable (nothing is echoed, and only the variable name reaches the shell history), never typed into the command itself: the block below. Without a terminal: the first production ops-watch run after the flip, read by the session. Pass: `habits.projectRef` is `ibuoklisbfeomrtjedui`, `habits.environment` is `production`, `habits.mode` is `off`, and no `cleanup_not_scheduled` reason.
   ```
   read -rs OPS_HEALTH_SECRET
   curl -sS -H "Authorization: Bearer $OPS_HEALTH_SECRET" https://www.bodymath.io/api/health
   unset OPS_HEALTH_SECRET
   ```
6. **[L12]** Owner: Tony. Vercel > Settings > Cron Jobs lists `/api/photos/sweep`. Pass: listed now, and within 24 hours its log shows a run with status 200.
7. **[S20]** Owner: session. Track A: `POST https://www.bodymath.io/api/habits/device` returns 404. Pass: 404.
8. **[L9]** Owner: Tony. Track B only (D10-B): the one-off device reset, Vault secrets, `supabase/ops/scheduler_enable.sql`, `HABITS_DISPATCH_ENABLED=1` and `HABITS_PUSH_ENABLED=1`, then `update habit_config set push_enabled = true;`. With D10-A (the default) this step is skipped. Pass: with D10-A, "not applicable (Track A)" recorded; with D10-B, both habits jobs active, the latest `net._http_response` status 200 and the dispatch heartbeat fresh within 2 minutes.
9. **[L10]** Owner: Tony. Habits in "testers" mode, following the "Habits rollout" section. Pass: the L10 checks in that section all pass.
10. **[L10]** Owner: Tony. `[terminal]` `node tools/rls-probe.mjs` against production (publishable key, two throwaway accounts). Pass: every line PASS and both accounts cleaned up; the output is pasted into the Production check log.
11. **[L13]** Owner: Tony. Delete a throwaway production account that has a saved result and a weigh-in. Pass: it is gone from Authentication > Users and the leftover-rows query in "Deletion requests by email" returns 0 for every table.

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
| D14 | A: `max-age=63072000` without includeSubDomains or preload (decided 2026-12-19; revisit only if every subdomain serves HTTPS) | Phase 7 step 5 |
| D15 | No custom Auth domain at launch (decided 2026-12-19); Phase 4 step 8 records "not used" | Phase 1 step 7, Phase 4 step 8 |
| D27 | A: emailed-deletion process | "Deletion requests by email (P7, D27-A)" |
| D47 | A: enforced CSP on /progress-photos/ from launch | "CSP promotion" |

## Facts (S15, S12)

| Fact | Production | Staging | Source and date |
|---|---|---|---|
| Region | | | |
| Postgres version | | | |
| Backup retention | | | |
| GitHub integration connected (auto-deploy of migrations) | | | |
| Max rows | | | |
| Supabase plan | | | |
| Vercel plan | | | |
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
| 10 | Auth settings: google true, email true | | | |
| 11 | Release-branch preview uses rehearsal; staging host still returns the staging URL | | | |
| 12 | Release-branch preview headers: /habits/ same-origin, / strict-origin-when-cross-origin (paste output) | | | |
| 13 | T7: Google sign-in, desktop | | | |
| 14 | T7: Google sign-in, iPhone | | | |
| 15 | T7: Google sign-in, Android | | | |
| 16 | T7: email code, Instagram in-app browser | | | |
| 17 | T7: email code, TikTok in-app browser | | | |
| 18 | T7: save a result and see it on the profile | | | |
| 19 | T7: weight log, add, edit, delete | | | |
| 20 | T7: photos upload and compare; measurements | | | |
| 21 | T7: habits tick and Undo | | | |
| 22 | T7: export | | | |
| 23 | T7: delete account; Storage has no folder for that user | | | |
| 24 | 1,500 weigh-ins and 1,200 habit entries show the newest | | | |
| 25 | tools/rls-probe.mjs all PASS, cleaned up | | | |
| 26 | verify_production.sql every row ok | | | |
| 27 | Track A: no reminder UI; POST /api/habits/device returns 404 | | | |
| 28 | Rehearsal variables removed, project deleted, staging unpaused if paused | | | |

## Production check log

| When | What | Result (paste or link) |
|---|---|---|
| Phase 3 step 4 | preflight before | |
| Phase 3 step 10 | verify_production.sql | |
| Phase 3 step 10 | preflight after (row counts unchanged) | |
| Phase 8 step 10 | rls-probe on production | |
| Phase 9 step 4 | CSP 14-day query | |

## Auth steps (P1)

Reserved for P1 (sign-in): the production Auth configuration in full (providers, templates, OTP settings, the email
provider and its DNS records), with the checklist IDs S1 to S8. Phase 4 is the tick list that points here.

## Sign-up policy (P2)

Reserved for P2. Launch policy (D8-A): open sign-up for everyone; abuse is handled by the Auth rate limits (Phase 4
step 3) and the kill switch, Supabase > Authentication > "Allow new users to sign up". The kill switch keeps existing
accounts signing in; P2 adds the exact steps and the "sign-ups paused" check.

## Deletion requests by email (P7, D27-A)

For people who ask by email to have their account and data deleted (for example because they can no longer sign in).
The in-app "Delete account" in Settings stays the first choice; this process covers everyone else. P7 may extend it.

1. A request arrives at the privacy contact address shown on the privacy page. Tony logs the date received in his own
   private tracker (never in this public repo, never with the person's email address in a commit or issue).
2. Check it is the account holder: act only on a request sent from, or confirmed by a reply from, the email address the
   account signs in with. If the person can still sign in, reply with the in-app route (Profile > Settings > Delete
   account) instead.
3. Find the account: Supabase production > Authentication > Users, search by that email address. No account: reply
   that no account uses that address, and stop.
4. Note its user id (the ID column), then delete it: Authentication > Users > the account > Delete user. Every row
   that belongs to it is deleted with it (cascade). Its progress photos are removed from Storage by the daily photo
   sweep within 24 hours.
5. Check, in the SQL Editor (read only), with the user id in place of `<uid>`. Pass: every `rows_left` is 0.
   ```
   select c.table_name, (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I where user_id = %L', c.table_name, '<uid>'), false, true, '')))[1]::text as rows_left
   from information_schema.columns c where c.table_schema = 'public' and c.column_name = 'user_id' order by 1;
   ```
   The next day: `select count(*) from storage.objects where bucket_id = 'progress-photos' and (storage.foldername(name))[1] = '<uid>';` Pass: 0.
6. Analytics: under D23-A the pseudonymous analytics data is kept, as the privacy page says; nothing to do.
7. Reply to the person that the account and its data are deleted, within the deadline the privacy page states, and
   record the completion date in the private tracker.

## Hardening (P8)

Reserved for P8: the database and Auth hardening checks (Security Advisor, the client function allowlist in
`verify_production.sql`, Auth settings in S6) and the member-path header rules, with their pass checks.

## Turning it on for the public (P10)

Reserved for P10: the public-launch checks that belong to P10 (the live smoke cases, sitemap and noindex choices, and
the post-flip journeys), each tagged with its checklist ID.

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

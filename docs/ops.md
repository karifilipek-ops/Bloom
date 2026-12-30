# Bodymath ops: monitoring, alerts and first steps

This is the one ops document (X4). It covers error reports, health checks, scheduled jobs, the alerts they raise, and what to do about each one. The launch runbook (`docs/launch-runbook.md`) links here and doesn't repeat it. `docs/` is never deployed (`.vercelignore`), and the live smoke test checks that https://www.bodymath.io/docs/ops.md returns 404.

## 1. The monitoring decision (D7)

- **Choice: A**, recorded 2026-12-18 (DECISIONS-AND-APPROVALS D7). Self-hosted, with no new vendor and no cost. Browser error reports and CSP reports go to Vercel functions, which store them in a Supabase `ops` schema. pg_cron runs stale checks, `/api/health` reports status, and a GitHub Actions watch (`.github/workflows/ops-watch.yml`) opens and closes `incident` issues. GitHub emails those issues to Tony.
- **Uptime monitor: yes.** A free UptimeRobot or Better Stack account checks every 5 minutes and emails Tony. The URLs are in section 9.
- Related decisions: **D10 = A** (Track A: Habits launches on production without push, so production has no `habits-dispatch` job and no dispatch heartbeat). **D21 = A** (PostHog never loads on the health pages). **D22 = A** (PostHog is cookieless). Errors never go to PostHog: there is no `$exception` capture, and the PostHog alerts in S27 are an optional extra on non-health pages.

## 2. How it fits together

| Piece | What it does |
|---|---|
| `assets/js/monitor.js` | The first script in every page's `<head>`, and not affected by `?notrack`. It reports uncaught errors, unhandled rejections and CSP violations seen in the page, plus `window.BMReport(kind, detail)` calls from known failure points, to `POST /api/monitor/report`. Reports are scrubbed in the browser: the message is cut to 200 characters, emails become `[email]`, digit runs longer than 6 become `[n]`, and paths lose their query and hash. No user id, input values or habit names are sent. It sends at most 5 reports per page load. |
| `POST /api/monitor/report` | Checks the origin, size and type, adds `release` (the short commit) and `env` (`VERCEL_ENV`), and calls `public.ops_report`. Always answers 204. |
| `POST /api/monitor/csp` | Takes browser CSP reports (`application/csp-report` or `application/reports+json`) and stores them as `kind = 'csp'`, with the directive and the blocked origin only. Always answers 204. |
| `ops.client_errors` | One row per fingerprint, with `count`, `first_seen` and `last_seen`. Rows are kept for 30 days. |
| `ops.heartbeats` | `dispatch` is written by `/api/habits/dispatch` after its secret check (ok, skipped or fail). A failed run's `detail.reason` is `claim failed` (the claim call failed) or `send_failures` (reminders were claimed but every send failed and none went out); a run that keeps failing leaves `last_ok_at` behind, so `dispatch_stale` opens. Unauthenticated calls only count into `ops.unauth_hits`, so they can't fake or hide an alert. |
| `ops.ops_check()` | pg_cron job `ops-check`, every 5 minutes. It opens and closes rows in `ops.alerts` (section 4). |
| `ops.ops_retention()` | pg_cron job `ops-retention`, at 03:41 UTC daily. It deletes client errors older than 30 days, unauth hits older than 7 days and closed alerts older than 90 days. |
| `GET /api/health` | The only health endpoint. Without a secret it returns `{ok}` only (200 or 503). With `Authorization: Bearer <OPS_HEALTH_SECRET>` it returns the `public.ops_health()` detail plus `projectRef`. `?simulate=fail` returns 503 and changes nothing. There is no `/api/habits/health` and no `HABITS_HEALTH_SECRET`. |
| `ops-watch.yml` | Runs the checks on a 15-minute schedule for `production` and `staging` (best-effort: see the cadence note below the table), posts the digest daily at 14:37 UTC (only when there is health detail to report), and runs the live smoke test after each push to `main` once Vercel reports that deployment ready (section 6). |

**Platform function note:** Supabase can add `public.rls_auto_enable()` (its "enable RLS on new tables" event-trigger function) with the default EXECUTE grant, and `verify_production.sql` then fails its anon and authenticated function-list rows. Migration `20261222000000_rls_auto_enable_revoke.sql` revokes it. If a platform update grants it again, verify flags it again, and the fix is the same revoke: `revoke execute on function public.rls_auto_enable() from public, anon, authenticated;` (never an allowlist exception).

**Cadence note (X4 finding, fixed):** ops-watch scheduled runs are best-effort; GitHub often runs them 1–3 h apart (seen 2026-12-21: 18:03, 22:11, 00:29, then none before 04:47). The 5-minute UptimeRobot monitors (home, Supabase auth, `/api/health`: section 9) are the fast path; ops-watch gives the detailed checks and the incident issues.

The four HTTP entry points (`public.ops_report`, `ops_heartbeat`, `ops_unauth_hit`, `ops_health`) are security definer functions with `search_path ''` that only `service_role` can execute. The `ops` schema is never exposed through the Data API (exposed schemas: `public` only).

## 3. Who gets emails (S24)

- **Incident issues:** each incident issue and its `recovered` comment mention `@trainbloom`, Tony's own GitHub account (its email is anthony@trainbloom.com). A mention emails whatever the Watch settings are; the repo-owner account's notification email is a shared inbox, so it isn't relied on (S31 finding, 2026-12-22). The handle is `ALERT_CC` in `ops-watch.yml`. Scheduled runs use `main`'s copy of the workflow, so the mention reaches scheduled incidents from launch (L7+); before that, a dispatch with `ref` set to the working branch uses it.
- **Incident and digest issues (watchers):** everyone watching the repo with Watch > Custom > **Issues** (or All activity). That means Tony. GitHub emails each new `incident` issue, each comment on it (posted only when the set of failing checks changes) and the `recovered` comment. The S31 drill (or the S26 `simulate` run) is how we check the email arrives.
- **Uptime monitor:** whoever the UptimeRobot or Better Stack account emails (Tony).
- **Supabase:** organisation billing and usage emails, with the Spend Cap on (Tony turns these on).
- **Vercel:** Spend Management alerts at 50, 80 and 100%, if the account is on Pro (Tony).
- **Vercel plan (S19):** `<plan name, whether it allows commercial use, and the date checked>`. Deployment-failure notifications on: `<yes/no and date>`.

## 4. Alert keys (`ops.alerts`, opened and closed by `ops.ops_check()`)

An open alert makes `/api/health` answer `ok: false`, so ops-watch opens an incident for that target. The alert closes by itself on the next `ops-check` run after the condition clears, and the issue closes on the next ops-watch run after that (allow up to about 20 minutes).

| Key | Opened when | Meaning | First steps |
|---|---|---|---|
| `dispatch_stale` | The `dispatch` heartbeat is more than 5 minutes old **while a `habits-dispatch` cron job is active**. It is skipped where there is no such job: production on Track A. | Reminders aren't being sent. The scheduler isn't calling `/api/habits/dispatch`, or every call fails before the heartbeat. | 1) `select jobname, active from cron.job;` 2) `select status_code, created from net._http_response order by created desc limit 10;` (401: the `habits_dispatch_secret` Vault secret and `HABITS_DISPATCH_SECRET` differ; 404 or 0: the `habits_dispatch_url` Vault secret is wrong; 401 from Vercel: the bypass secret). 3) `select * from ops.heartbeats;` 4) If it can't be fixed quickly, stop reminders (section 5). |
| `backlog` | More than 50 dispatch rows are pending and over 10 minutes overdue. | The sender can't keep up, or claims are failing. | Check the dispatch heartbeat `detail` (counts and reason) and the Vercel function logs for `/api/habits/dispatch`. If sends are failing, see `failed_sends`. |
| `failed_sends` | More than 20 failed sends in the last hour. | The push service is rejecting sends: expired subscriptions, wrong VAPID keys, or a push service outage. | Look at the heartbeat `detail` and the Vercel logs. If the VAPID keys changed, devices must re-subscribe. If the cause is unclear, stop reminders (section 5). |
| `error_spike` | At least `c_spike_floor` (20) client errors in the last hour **and** more than 10 times the 7-day hourly median. | Something in the site is breaking for visitors, often right after a deploy. It can also be caused by forged reports: `/api/monitor/report` is public, so anyone can send fake ones. Neither the floor nor the rate limits stop that (see the floor below). | **Look at the fingerprints before rolling back.** Read `ops.client_errors` (section 7): real breakage shows a few messages from real pages, spread over browsers, with the `release` of the latest deploy. Many distinct or nonsense messages, one browser family, or paths that don't exist point to forged reports: don't roll back for those. If the new fingerprints are real and started with the latest deploy, use Vercel Instant Rollback (section 5), then fix forward. |

### The `error_spike` floor (`c_spike_floor`)

- **What it is:** `c_spike_floor constant integer := 20;`, declared at the top of `ops.ops_signals()` in `supabase/migrations/20261220000100_ops.sql` (`ops.ops_check()` reads its signals from that function). `error_spike` needs at least `c_spike_floor` (20) errors in the last hour **and** more than 10 times the 7-day hourly median, so with a busier baseline the 10x rule is what decides (a median of 20 needs 201).
- **Why 20:** it is noise control for when the 7-day median is 0, as it usually is on a small site. `monitor.js` sends at most 5 reports per page load, so 20 in an hour means at least four separate broken page loads. That is a real break, even at night.
- **It is not a defence against forged reports.** Anyone can post to `/api/monitor/report`, and forged reports can pass any floor. Check the fingerprints before acting (the `error_spike` row above).
- **How to change it:** before launch (the migration is not applied anywhere yet), edit the constant in the migration, then run `node tools/build-staging-setup.mjs` and `node tools/build-staging-setup.mjs --check`, and update the `(d)` cases in `tests/ops/db.test.sql` and this section (`tests/ops/config.test.js` checks that this page names the migration's value). After launch, never edit an applied migration: add a follow-up migration that runs `create or replace function ops.ops_signals()` with the whole function copied from the latest version and the new value, and update this section in the same PR.

## 5. First steps that apply to many alerts

- **Roll back the site (Vercel Instant Rollback).** Vercel > the project > Deployments > the previous Production deployment that was healthy > the three-dot menu > **Instant Rollback**. It takes effect within a minute and needs no build. Accounts go back to the earlier state with it. Afterwards, fix forward on a branch. Database migrations stay: they only add things, and we never drop tables that hold user data.
- **Stop Habits reminders.** In the SQL editor of the affected project, run `select cron.unschedule('habits-dispatch');`. Then, in Vercel > Settings > Environment Variables, remove `HABITS_DISPATCH_ENABLED` (Production, or Preview for staging) and redeploy, because env changes apply only to new deployments. The variable is named `HABITS_DISPATCH_ENABLED`; there is no `DISPATCH_ENABLED`. To restart reminders, run `supabase/ops/scheduler_enable.sql` (staging always; production only with D10 = B) and set the variable back to `1`.
- **Stop the ops jobs** (only if they misbehave themselves): `supabase/ops/ops_cron_disable.sql`. See section 8.
- **Triggers for a rollback** (from the runbook): sign-in fails for more than 5 minutes, client errors pass 10 times the 7-day hourly baseline (`error_spike`, at least `c_spike_floor` = 20 in an hour, after checking the fingerprints are real), or a data-isolation bug is suspected.

## 6. Health reasons and ops-watch checks

### `/api/health` reasons

`ok` is false whenever `reasons` is not empty. The detail view (with the bearer) lists them.

| Reason | Meaning | First steps |
|---|---|---|
| `environment_unmarked` | `bm_private.environment` has no row, so the database doesn't say whether it is production or staging. | Production: run the Phase 3 marker step from the runbook. Staging: run the S9a marker SQL. Never mark a database you aren't sure about. |
| `config` | The function's project settings are missing or inconsistent: the project URL doesn't parse (`projectRef` is null), or two env names for the same value differ (for example `SUPABASE_URL` and `HABITS_SUPABASE_URL`). | Check the Vercel env vars for that environment against the C13 list in the runbook, then redeploy. |
| `database` | `/api/health` could not read `public.ops_health()`: the database call failed (project down, wrong secret key, or the ops migration is missing). | Open the Supabase dashboard for that project and check its status. Then check `SUPABASE_SECRET_KEY` in Vercel for that environment, and that `select public.ops_health();` runs in the SQL editor. |
| `habits_unavailable` | Habits' health module (`api/_lib/habits-health.mjs`) is installed but its check threw, so the `habits` section of the detail is `{"error": true}`. `public.ops_health()` itself is ops only and never reads Habits. | Read the Vercel function logs for `/api/health`, then run `select public.habit_ops_status();` in the SQL editor. Usually a Habits migration was applied only in part: re-run the missing one. |
| `simulated` | The call used `?simulate=fail`. Nothing is wrong: this tests the alert path. | None. Run ops-watch again with `simulate = false`. |
| an alert key | An open `ops.alerts` row (section 4). | See section 4. |
| `backlog` (Habits) | H11's Habits status: too many overdue pending reminders while push is on. | As for the `backlog` alert. |
| `failures` (Habits) | H11: too many failed sends recently. | As for `failed_sends`. |
| `dispatch` (Habits) | H11: push is on but the dispatcher hasn't run recently. | As for `dispatch_stale`. |
| `cleanup` (Habits) | H11: `habit_cleanup()` last ran more than 26 hours ago. | `select * from cron.job_run_details where jobid = (select jobid from cron.job where jobname = 'habits-cleanup') order by start_time desc limit 5;` If it errored, read the message. If the job is missing, re-run `ops_cron_enable.sql`. |
| `cleanup_not_scheduled` (Habits) | There is no `habits-cleanup` cron job. | Run `supabase/ops/ops_cron_enable.sql` (after the Habits migrations, so `habit_cleanup()` exists). |
| `receipts` (Habits) | H11's check on reminder send records failed. | Read the `habits` section of the detail JSON for the counts, then the dispatch logs. |

### ops-watch checks (one incident issue per target)

Issues are labelled `incident` plus `production`, `staging` or `smoke`, and titled `Bodymath <target> incident: <checks>`.

| Check | What failed | First steps |
|---|---|---|
| `home` | `https://<host>/` didn't answer 200 with "bodymath" in the page. | Check the Vercel status page and the latest deployment. Roll back if the latest deploy broke it. |
| `calculator` | `/protein-calculator-1/` didn't answer 200. | As above. |
| `health` | `/api/health` wasn't 200 with `ok: true`, or its `environment` didn't match the target. The issue lists the reasons. | Sections 4 and 6. |
| `supabase` | The Supabase auth health URL (with `?apikey=`) didn't answer 200, or staging's `/api/habits/env` didn't give the URL and key. | Check status.supabase.com and the project's dashboard (paused? over quota?). |
| live smoke (`smoke` label) | `node tests/live-smoke.browser.js` failed after a push to `main` (once the commit's `Vercel` status was success) or a manual run. The run log names each failing assertion. | Usually the deploy itself: roll back, then fix forward. |

How the smoke run is started: Vercel creates no GitHub Deployments, so ops-watch runs on every push to `main` and first polls the commit's `Vercel` status every 20 seconds for up to 15 minutes. If Vercel reports `failure` or `error`, or the deployment is not ready in time, the smoke is skipped with a note in the run summary and no incident opens (Vercel's own deployment-failure email covers a failed build). A push to `main` runs only the smoke job, never the checks or the digest.

The digest: the daily 14:37 UTC run posts a comment only when at least one target returned health detail beyond `{ok}`, so nothing is posted before launch. A manual `digest = true` run always posts, and says why when there is no detail. A target that answers only `{ok}` is reported as "only {ok} returned: the bearer was not accepted (or the health secret is not set)": check that the GitHub secret matches `OPS_HEALTH_SECRET` (or `OPS_STAGING_HEALTH_SECRET`) in that Vercel environment. The 15-minute probe notes the same in its run summary.

Settings it reads:

- **Secrets:** `OPS_HEALTH_SECRET` (production) and `OPS_STAGING_HEALTH_SECRET` (staging), two different values; `OPS_STAGING_URL` (the staging host); and `VERCEL_BYPASS_SECRET` only if Deployment Protection is on. With `OPS_STAGING_URL` unset, the staging job is skipped cleanly and never opens an incident.
- **Repository variable `OPS_PRODUCTION_LIVE`:** before launch, a failing production `/api/health` is shown in the run summary but is **not an incident**, because the production env doesn't exist yet. Set it to `true` (Settings > Secrets and variables > Actions > Variables) in runbook Phase 8 step 1: after the launch deployment is Ready and the live smoke test has passed in post-launch mode, never before the launch merge (the 15-minute checks would then open a false `health` incident against the pre-launch site). Any value other than `true` counts as not set.
- **Live smoke launch mode:** the live smoke test reads pre- or post-launch mode from the live site itself: post-launch when `GET /profile/` answers 200 (the launch removes the pre-launch redirect to `/`) or a plain visit to the home page has `BM_ACCOUNTS_ON` true. So the smoke run started by the launch merge checks the launched site whether or not `OPS_PRODUCTION_LIVE` is set yet, and no ordering of the launch steps can make it open a false incident. Once `OPS_PRODUCTION_LIVE` is `true`, ops-watch passes `LIVE_LAUNCHED=1`, which forces post-launch mode (so a site that slipped back to pre-launch fails instead of passing as pre-launch). By hand: `LIVE_LAUNCHED=1` or `LIVE_LAUNCHED=0` forces a mode.
- **Repository variable `LIVE_EXPECT_HEADERS`:** set it to `1` once the X5 security headers are live on production. The live smoke test then also asserts X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy and the CSP-Report-Only header. Before that, it checks HSTS only, which is all today's live site sends.
- **Repository variable `LIVE_EXPECT_HOTFIX`:** set it to `1` once the X1 accounts-switch hotfix (`claude/hotfix-accounts-switch`) is deployed to production. Before launch, the live smoke test then also checks that the old accounts test switch (in the address, or left in the browser's storage) keeps accounts off on bodymath.io and the vercel.app alias. Before that, it checks a plain visit only.
- **Manual inputs** (Actions > ops-watch > Run workflow): `digest` (post the digest now, even with no detail), `simulate` (production `/api/health?simulate=fail`, which always counts, even before launch), and `smoke` (run the live smoke test now, without waiting for a Vercel status).

## 7. Reading `ops.client_errors`

In the Supabase SQL editor of the project (staging or production):

```sql
-- what is happening now (last hour), newest first
select kind, message, source, line, path, area, release, env, ua_family, count, first_seen, last_seen
from ops.client_errors
where last_seen > now() - interval '1 hour'
order by last_seen desc
limit 50;

-- top fingerprints in the last 24 hours, and which release brought them
select fingerprint, kind, left(message, 120) as message, path, release, count, first_seen
from ops.client_errors
where last_seen > now() - interval '24 hours'
order by count desc
limit 20;

-- errors that first appeared with a given release (short commit sha)
select kind, message, path, count from ops.client_errors where release = '<sha7>' order by count desc;

-- open alerts
select id, key, opened_at, detail from ops.alerts where closed_at is null order by opened_at;
```

`count` adds up repeats of one fingerprint (kind + message + source + line). `area` is the first path segment, and `signed_in` is only ever a yes/no. Rows never hold a user id, an email address or anything a visitor typed.

### Script loads and how their failures are reported

`monitor.js` reports a same-site `<script>` that fails to load only when nothing handles the failure. A script element with its own `onerror` is ignored, so every **required** load with its own handler must call `window.BMReport && window.BMReport('<name>', { stage: 'load' })` in it. `tests/monitor.browser.js` (8b) checks `auth_library` and the silent optional `/api/habits/env`.

| Script | Loaded by | Own `onerror` | Required? | How a failure is reported |
|---|---|---|---|---|
| Supabase SDK (`/assets/js/vendor/supabase-js-*.js`) | `auth.js:134` `client()` | yes | required (sign-in, every save) | `auth_library` report |
| `supplement-research-index/sx.js` | its page's own `<script>` tag | yes | required (everything on the page that can be tapped; the text stays readable without it) | `supplement_index` report (`tests/supplement-index.browser.js`, part `very`) |
| `photo-silhouette.js`, `photo-camera.js` | `photos.js` `loadScript`, called from `openCamera()` (camera) | yes | required (the camera) | `photos_library` report, `{ stage: 'load', code: 'photo-silhouette' \| 'photo-camera' }` (`tests/photos-loaders.browser.js`, through the real monitor.js); `photo-silhouette.js` also reports `{ stage: 'load', code: 'segmenter' }` when the segmenter library or its model fails to load (once per page) |
| `signin.js` with `signin.css` (the sign-in component: Google and the email-code form, the save sheet, the sign-out confirm) | `auth.js` `signinMod()`, the first time a surface mounts the component (the menu, a save sheet, a sign-in panel) | yes | required (sign-in) | `signin` report, stage `load`, once per page (`tests/signin.browser.js` §15); the component's place shows the network line under 'Continue with email', and opening it again retries |
| `auth-member.js` (the signed-in part of `auth.js`: saves the database held back for the cap or consent, signing out and what it clears) | `auth.js` `member()`, once a session exists (a sign-in, or a stored session on page load), or first by `BMAuth.signOut` / `unblockQueue` / a refused save | yes | required for those (signed-in only; signed-out visitors never load it) | `auth_member` report, stage `load`, once per page (`tests/members-saves.browser.js` §9); nothing is lost: the queue stays on the device, and sign-out still removes the session (`endSession` in `auth.js`); a later call retries |
| `body-data.js`, `measure-panel.js` | `profile.js` `loadScript`, called from `openMeasure()` (measurements, test site) | yes | required (measurements) | `measure_library` report (`tests/monitor.browser.js` 8c) |
| `/api/habits/env` | `layout.js:143` | yes (`env.onerror = authReady`) | optional (no staging database on this host) | none |
| `members.js` (with `members.css`) on home and the calculators | `layout.js:104-138`, only where accounts can be on (`data-members` on the page's layout.js tag) | no (`load`/`error` listeners: sign-in starts either way) | required for the members beta (member chrome, Save card) | `monitor.js`: "script failed to load" |
| `auth.js` (accounts can be on) or `auth-off.js` (accounts switch off: the public hosts while `ACCOUNTS_LIVE` is false), `analytics.js`, `seo-faq.js` | `layout.js` `loadAuth()` (one of the two, by `BM_ACCOUNTS_ON`) | no | — | `monitor.js`: "script failed to load" |
| PostHog (`/ingest/static/array.js`) | `analytics.js` | no | optional (analytics) | `monitor.js`: "script failed to load" (also when a content blocker stops it) |
| Static `<script src>` tags (`legal.js` on the legal pages, `/api/habits/env` on `/habits/`, page scripts; the Habits app has no loader of its own) | the HTML | no | — | `monitor.js`: "script failed to load" |

The MediaPipe library in `photo-silhouette.js` is a dynamic `import()`, not a script element: a failure shows in the camera's own message, and is reported once per page as `photos_library` with `{ stage: 'load', code: 'segmenter' }`. `tests/photos-loaders.browser.js` checks both photos reports through the real `monitor.js`.

## 8. The ops cron jobs (`supabase/ops/`)

No migration schedules anything. Jobs are created only by these scripts, which you run in the SQL editor:

- `supabase/ops/ops_cron_enable.sql`: runs only on a database marked `production` or `staging`, and needs pg_cron only (no Vault, no push). It schedules `ops-check` (`*/5 * * * *`), `ops-retention` (`41 3 * * *`) and, once `habit_cleanup()` exists, `habits-cleanup` (`17 4 * * *`). Before that it prints a notice: re-run it after the Habits migrations. Without pg_cron it stops with "pg_cron is required: enable it in Database -> Extensions, then re-run" and changes nothing. Running it again is safe.
- `supabase/ops/ops_cron_disable.sql`: unschedules all three.
- `supabase/ops/scheduler_enable.sql` / `scheduler_disable.sql`: `habits-dispatch` only (`* * * * *`; needs pg_cron, pg_net and the three Vault secrets). Run on staging always, and on production only with D10 = B.

Expected `select jobname from cron.job order by 1;` (C7):

| Environment | Track A (D10 = A, chosen) | Track B (D10 = B) |
|---|---|---|
| Production | habits-cleanup, ops-check, ops-retention | habits-cleanup, habits-dispatch, ops-check, ops-retention |
| Staging | habits-cleanup, habits-dispatch, ops-check, ops-retention, photos-sweep | the same |

Recorded output (filled in when each is run):

- Staging (S9c): `<paste the jobname list and the date here>`
- Production (runbook Phase 6): `<paste the jobname list and the date here>`

## 9. Uptime monitor (S26)

Free UptimeRobot or Better Stack, checking every 5 minutes and emailing Tony:

1. `https://www.bodymath.io/`
2. `https://ibuoklisbfeomrtjedui.supabase.co/auth/v1/health?apikey=sb_publishable_vQnkT9sdxx17pyusUjBbCw_k59_JtcD`. The key is the publishable key that is already public in `assets/js/auth.js` (`SUPABASE_KEY`); if that file's key ever changes, update this monitor. Without `?apikey=` the gateway answers 401 and the monitor always reads Down. The query form needs no custom header, which free plans can't send.
3. Launch day, right after the L11 merge (production doesn't serve `/api/health` until then; runbook Phase 8 step 12): a **keyword** monitor on `https://www.bodymath.io/api/health`, keyword `"ok":true`, alert when the keyword is missing, every 5 minutes. No header needed: the public body is only `{"ok":true}` or `{"ok":false}` (200 or 503), with no reasons. This is the fast path for the health detail (cleanup, dispatch, open alerts), which otherwise only ops-watch sees.

The authenticated health check (with the secret) is run by ops-watch, not by the free monitor.

Alert test: point monitor 3 at `https://www.bodymath.io/api/health?simulate=fail` for one check. An alert email should arrive within 10 minutes; then switch it back. Also, even with no uptime monitor: Actions > ops-watch > Run workflow with `simulate = true` should email an `incident` issue within 10 minutes, and a second run with `simulate = false` closes it with "recovered".

Pass (S26): monitors 1 and 2 (and 3 from launch day) show Up with HTTP 200 continuously for 24 hours (screenshots), a paused-monitor test notification reaches Tony, and the simulate test above works.

## 10. Silencing a known issue

There is no mute switch: a real failure keeps its issue open until it recovers. To keep the noise down:

- **Leave the incident issue open while you work on it.** ops-watch comments only when the set of failing checks changes, so a known, ongoing incident doesn't email every 15 minutes. If you close it by hand while the check still fails, the next run opens a new issue.
- **Mute one issue's emails:** on the issue, click Unsubscribe. New incidents still email.
- **Pause the whole watch** (for example, during planned maintenance): Actions > ops-watch > the three-dot menu > **Disable workflow**. Enable it again afterwards. While it is disabled, nothing is watched.
- **Pause only the database checks:** `select cron.alter_job(jobid, active := false) from cron.job where jobname = 'ops-check';` (use `active := true` to resume). Retention and Habits cleanup keep running. An alert that is already open stays open until `ops-check` runs again.
- **A known noisy client error** (for example, a browser extension's error): its fingerprint only affects `error_spike` through the hourly count. Fix the cause or filter it in `monitor.js` in a normal PR. Don't delete rows to hide a spike: the evidence is what the rollback rule relies on.

## 11. CSP promotion query (14 days, X5 / L17)

The site-wide CSP stays Report-Only until 14 clean days have passed. A day is clean when no unexpected CSP report arrived on production. Run this on production:

```sql
select message as directive_and_blocked_origin, sum(count) as reports, min(first_seen) as first_seen, max(last_seen) as last_seen
from ops.client_errors
where kind = 'csp' and env = 'production' and last_seen > now() - interval '14 days'
group by 1
order by reports desc;
```

The policy may be promoted to enforced (the `claude/csp-enforce` PR, L17) only when this returns no rows, or only rows you have checked and recorded as browser-extension noise (with the reason) in the PR. Any other row means the policy is missing a source: add the source to the Report-Only policy, deploy, and start the 14 days again.

## 12. Staging alarm drill (S31: a Tony step)

Run this after S9c (staging set up, including `ops_cron_enable.sql`), S23 (secrets), S24 (watching Issues) and L4 (ops-watch on main).

1. In the **staging** Supabase project: Project Settings > Vault > the secret `habits_dispatch_url`. Copy its current value into a private note, then edit it to an invalid address (add `-broken` to the end) and save.
2. Wait. Within 5 minutes the scheduler's calls fail, so the `dispatch` heartbeat goes stale. Within 10 minutes `ops-check` opens `dispatch_stale`, and staging `/api/health` answers 503.
3. **Pass 1:** within 30 minutes, GitHub opens an issue titled `Bodymath staging incident: health`, labelled `incident` and `staging`, and its email reaches you. Fail: no issue after 30 minutes. In that case, send the session the latest ops-watch run link for staging.
4. Put the real value back in `habits_dispatch_url` (from your note) and save.
5. **Pass 2:** within 30 minutes the issue gets a `recovered` comment and is closed. Fail: still open after 30 minutes.
6. Send the session both run links (the one that opened the issue and the one that closed it), so they can be recorded here:
   - Run that opened the incident: `<run link>`
   - Run that closed it: `<run link>`

**Result (2026-12-21/22, counted as S31 by the lead once Tony confirms the email):** the drill wasn't run by hand. A real staging incident during setup did the same job. Issue #14 (`Bodymath staging incident: home,health,supabase`) was opened by the scheduled run https://github.com/karifilipek-ops/Bloom/actions/runs/50864754503 (2026-12-21 18:03 UTC). Run https://github.com/karifilipek-ops/Bloom/actions/runs/50907142686 updated it to `health: 503, reasons: cleanup, dispatch`. After the cause cleared (the 04:17 UTC `habits-cleanup` run), it was closed with `recovered` by https://github.com/karifilipek-ops/Bloom/actions/runs/50975041802 (manual dispatch, 2026-12-22 04:47 UTC), because GitHub had skipped the scheduled runs in between (see the cadence note in section 2). Email arrival: no. The repo-owner account's notification email is a shared inbox, not Tony's. Fix (2026-12-22): incident issues and `recovered` comments mention `@trainbloom`, Tony's own account (section 3). Re-test, dispatched from the area branch: https://github.com/karifilipek-ops/Bloom/actions/runs/51083715091 opened #20 (simulate=true) and https://github.com/karifilipek-ops/Bloom/actions/runs/51083952264 closed it `recovered` (simulate=false). Tony confirmed both emails reached anthony@trainbloom.com. **S31 passed (2026-12-22).**

## 13. Evidence (filled in as each is done)

- Staging error capture (A criterion): an error thrown on a staging page appears in staging `ops.client_errors` within 60 seconds, scrubbed, with `release` and `env` set. Screenshot of the SQL result from section 7: `<screenshot link>`
- Digest from a scheduled 14:37 UTC run (A criterion): `<link to the digest comment on the pinned 'Ops digest' issue>`
- Cron job lists: section 8.
- Drill run links: section 12.

## 14. Privacy page sentence (owned by X6)

The privacy page belongs to X6 (C34). X4 supplies this sentence for X6 to place on `/privacy/`, and nothing here changes that page:

> If something breaks, your browser sends us a short technical report: the page path, the error message (with email addresses, long numbers and web addresses stripped out), the script and line, your browser type, and whether you were signed in (yes or no). It never includes your account, your email or anything you typed. We keep these for 30 days.

The sentence is in the draft `docs/drafts/privacy.html` (paragraph `data-inv="error-reports"`), awaiting Tony's sign-off, and `docs/data-inventory.md` has the matching "Error reports" row. The live `/privacy/` page does not have it yet.

**Runbook gate:** `assets/js/monitor.js` (and the `<script src="/assets/js/monitor.js">` tag on every page) must not reach production until the privacy page with this sentence is signed off by Tony and live on www.bodymath.io. Until then monitor.js runs only on preview and staging deployments. The steps are in `docs/launch-runbook.md`: Phase 0 step 6 (G3) publishes the signed-off draft as `privacy/index.html` in the launch PR, and Phase 7 step 1 (G3) checks it on the launch PR's Preview before any L11 step and on www.bodymath.io right after the merge: `curl -s https://www.bodymath.io/privacy/ | grep -c "short technical report"` must print 1 or more, and so must the same count for `id="photos"`. In CI, `tests/launch-switch.test.mjs` (section 7) fails while `ACCOUNTS_LIVE = true` in `assets/js/layout.js` and `privacy/index.html` lacks `data-inv="error-reports"` or `id="photos"`.

## 15. Habits operations (H11)

- Production follows Track A (D10 = A): Habits runs without push, so there is no `habits-dispatch` job, no dispatch heartbeat and no `dispatch_stale` check. `habits-cleanup` still runs daily, scheduled by `ops_cron_enable.sql`.
- Staging push is off since 2026-12-21 (`habit_config.push_enabled = false`, so no `habits-dispatch` job), like production on Track A. So there is no dispatch heartbeat on staging either, and the S9c heartbeat row reads 0: **n/a under Track A; it becomes a required check before push is turned on** (runbook L9). Before that change, staging ran push for testers with `habits-dispatch` every minute. Until Tony re-runs `supabase/staging/setup-all.sql` on staging (S9a), staging `GET /api/health` answers 503 because `public.habit_ops_status()` is missing there (Habits reason `unreachable`); that 503 is expected, not a failure, and clears once setup-all.sql has run (done 2026-12-21). Preview still sets `HABITS_PUSH_ENABLED=1` for that; never set it on Production while Track A holds. Without it (exactly `1`), `/api/habits/device` and `/api/habits/test` answer 404 in every `HABITS_MODE`, before reading the request or the session.
- The `habits` section of the `/api/health` detail comes from Habits' own module, `api/_lib/habits-health.mjs` (`habitsHealth(cfg)` returns `{reasons, habits}`), which `api/health.mjs` loads when it exists; its reasons join the top-level `reasons`, and `habits.projectRef` is set by that module (the top-level `projectRef` is always computed by `api/health.mjs`). Without the module there is no `habits` key. `public.ops_health()` is ops only. Habits documents its own reasons in this section.
- Switching on push for production later (D10 = B) is a runbook step: H5's device reset, Vault secrets, `scheduler_enable.sql`, `HABITS_DISPATCH_ENABLED=1` and `HABITS_PUSH_ENABLED=1`. After that, the dispatch heartbeat should be fresh within 2 minutes.

### What is watched

- **One health endpoint:** `GET /api/health` (`api/health.mjs`, sections 2 and 6). Habits has no endpoint or
  handler of its own: there is no `/api/habits/health` and no Habits-only secret. The bearer, `?simulate=fail`, the
  rate limit and the caching are all `api/health.mjs`'s, as section 2 describes.
  - `api/health.mjs` calls `habitsHealth(cfg)` from `api/_lib/habits-health.mjs`. Its reasons join the top-level
    `reasons` (so any of them makes the endpoint answer 503, `{"ok":false}` without the bearer), and its block goes
    under `habits` in the authenticated detail (`Authorization: Bearer <OPS_HEALTH_SECRET>`):
    `projectRef`, `environment`, `mode`, `push_enabled`, `reasons`, `accounts_with_habits`, `check_ins_24h`,
    `table_rows`, `cleanup` and (only when push is on) `push`. Counts and times only: no emails, push endpoints,
    habit names, keys or full URLs.
- **Where the numbers come from:** `public.habit_ops_status()` (migration `20261220000900_habits_ops.sql`, service
  role only), called with the service key at the configured Supabase URL.
  - `habits.projectRef` is the first part of the configured Supabase host (`https://<ref>.supabase.co`): which
    project this server reads. Only a real project host (20 lowercase letters or digits, then `.supabase.co`, over
    https) gives a ref; any other URL reports `null` and reason `config`.
  - `habits.environment` is `bm_private.environment` inside that database: which database answered.
- **One alert path:** X4's `.github/workflows/ops-watch.yml` calls `/api/health` and opens a GitHub issue labelled
  `incident` (GitHub emails Tony) when it fails, then closes it with "recovered" when it passes again.

### What production must read

With the bearer, on `https://www.bodymath.io/api/health`:

| field | production value |
|---|---|
| `habits.projectRef` | `ibuoklisbfeomrtjedui` |
| `habits.environment` | `production` |
| `habits.mode` | `off` until Tony opens Habits, then the mode he chose |
| `habits.push_enabled` | `false` (Track A: push built but off, D10) |

Anything else means the server points at the wrong project or the database is not marked: stop and check the
Vercel Production environment variables (`SUPABASE_URL`, `SUPABASE_SECRET_KEY`) and the marker
(`select name from bm_private.environment`).

### Alert thresholds

Every reason makes `/api/health` answer 503. The thresholds are in `habit_ops_status()` and
`api/_lib/habits-health.mjs`; this table must match them.

| reason | meaning | threshold |
|---|---|---|
| `config` | the server's Supabase settings are missing, unreadable or conflicting (two names, two values) | any |
| `unreachable` | the status call failed: network error, timeout (5 s) or a non-2xx answer | any |
| `environment_unmarked` | `bm_private.environment` is missing or empty | any |
| `environment_mismatch` | the production project (`ibuoklisbfeomrtjedui`) answered with an environment other than `production` | any |
| `cleanup_not_scheduled` | no `habits-cleanup` job in `cron.job` | any |
| `cleanup` | no successful `habits-cleanup` run | in the last 26 hours |
| `receipts` | `habit_receipts` has grown too large | more than 1,000,000 rows |
| `backlog` (push on only) | reminders due more than 2 minutes ago and not sent | more than 200 |
| `failures` (push on only) | failed sends among sent + failed in the last 24 hours | more than 5% |
| `dispatch` (push on only) | no dispatch run | in the last 10 minutes |

### Cleanup (runs with or without push)

`public.habit_cleanup()` deletes dispatch rows older than 30 days, receipts older than 3 days and rate-limit hits
older than 2 days. It is scheduled daily at 04:17 UTC as the `habits-cleanup` job by
`supabase/ops/ops_cron_enable.sql` (no migration schedules anything). Run that file once in the production SQL
editor after the migrations; pg_cron must be enabled first (Database -> Extensions). Check:
`select active from cron.job where jobname = 'habits-cleanup'` returns one row with `true`.

### Cost model

Habits is a static page plus Supabase. Costs grow with active members, not page views.

- **Supabase database size:** about 200 bytes per check-in row (`habit_entries`) before indexes. One member with
  5 habits checked daily adds about 5 x 365 = 1,825 rows a year (well under 1 MB). Dispatch, receipts and rate-limit
  rows are pruned daily by the cleanup.
- **Supabase egress:** each cold open of the Habits page reads the member's habits and up to about 400 days of
  check-ins, plus a few small requests.
  - Budget: at most **260 KB** of uncompressed JSON on a cold open for 5 habits x 400 days, and a second open within
    60 seconds adds no `habit_entries` request.
  - Measured: **166 KB** (169,517 bytes, of which habit_entries 166,004) on a cold open with 5 habits x 400 days in
    the member browser test (tests/habits/member.browser.js, section 13g), with no `habit_entries` request on a
    second open within 60 seconds.
- **Vercel invocations:** with push off (Track A) Habits calls only `GET /api/habits/env` once per page load plus the
  health checks. With push on (Track B) add one `POST /api/habits/dispatch` per scheduler run (every minute while
  enabled) and one call per device registration or test.

### Plan facts (Tony fills in)

| fact | value | where to check |
|---|---|---|
| Supabase production plan and quotas | Pro (organisation bodymath.io, upgraded 2026-12-21), Spend Cap on, daily backups kept 7 days, log retention 7 days; quotas as listed under Billing -> Usage | Supabase -> Settings -> Billing |
| Does the production project auto-pause? | No (Pro, "No project pausing", 2026-12-21) | Supabase -> Settings -> Billing |
| Vercel plan (commercial use allowed, invocation quota) | Pro (team BLOOM, seen 2026-12-21; Pro allows commercial use); invocation quota _Tony: from Billing_ | Vercel -> Settings -> Billing |

### Runbook

All SQL below runs in the production Supabase SQL editor (Database -> SQL editor) unless it says otherwise.

1. **Read the status:** `select public.habit_ops_status();` (or the bearer call to `/api/health` above). `reasons`
   empty means healthy.
2. **Pause push** (stops reminders at once; check-ins keep working):
   `update public.habit_config set push_enabled = false;`
3. **Switch Habits off** (members see Habits as unavailable; data is kept):
   `update public.habit_config set mode = 'off';`
4. **Cleanup missing or failing** (`cleanup_not_scheduled` or `cleanup`): make sure pg_cron is enabled, then run
   `supabase/ops/ops_cron_enable.sql` again (safe to repeat) and check the `habits-cleanup` row as above. Look at
   `select status, start_time from cron.job_run_details where jobid = (select jobid from cron.job where jobname = 'habits-cleanup') order by start_time desc limit 5;`
   for the error.
5. **Test the alert** (one test for the whole site): GitHub -> Actions -> ops-watch -> Run workflow with
   `simulate = true`. That calls `/api/health?simulate=fail`. Pass: an `incident` issue for production opens and
   its email arrives within 10 minutes. Then run it again with `simulate = false`. Pass: the issue closes with
   "recovered".
6. **Before push is ever enabled on production** (H5, one-off, Track B only): run these two statements BEFORE
   `update public.habit_config set push_enabled = true;` (both do nothing anywhere but production):

   ```sql
   update public.habit_devices set enabled = false, disabled_reason = 'push_off'
     where enabled and (select name from bm_private.environment) = 'production';
   update public.habits set reminder_enabled = false
     where reminder_enabled and (select name from bm_private.environment) = 'production';
   ```

   Pass: `select count(*) from public.habit_devices where enabled` returns 0 before the flag flips.

### Monthly check

On the first working day of each month:

- [ ] Bearer call to `/api/health`: `ok` true, `habits.projectRef` `ibuoklisbfeomrtjedui`, `habits.environment`
      `production`, `habits.reasons` empty.
- [ ] `habits.cleanup.last_success` is within the last day.
- [ ] `habits.table_rows`: `habit_receipts` and `habit_dispatch` are not growing month on month (cleanup works).
- [ ] Supabase -> Reports: database size and egress are within the plan quotas recorded above.
- [ ] Vercel -> Usage: function invocations are within the plan.
- [ ] No open `incident` issue older than a day in GitHub.

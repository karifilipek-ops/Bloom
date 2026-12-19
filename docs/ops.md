# Bodymath ops

Internal notes for running bodymath.io: what is monitored, what it costs, and what to do when something breaks.
This file lives in `docs/`, which `.vercelignore` keeps out of every deploy (`tests/deploy-ignore.test.js` checks
it). The step-by-step launch is in `docs/launch-runbook.md`; this file is for day-to-day running.

The site-wide parts (the ops schema, `GET /api/health`, the ops-watch workflow, the browser beacon) are X4's and get
their own sections here when they land. The Habits section below covers what Habits adds to them.

## Habits

### What is watched

- **One health endpoint:** `GET /api/health`. Habits adds a block to it (`api/_lib/habits-health.mjs`, mounted by
  `api/health.mjs`). There is no `/api/habits/health` and no Habits-only secret.
  - Without a bearer it returns only `{"ok":true}` (200) or `{"ok":false}` (503).
  - With `Authorization: Bearer <OPS_HEALTH_SECRET>` it adds `reasons` and a `habits` block:
    `projectRef`, `environment`, `mode`, `push_enabled`, `reasons`, `accounts_with_habits`, `check_ins_24h`,
    `table_rows`, `cleanup` and (only when push is on) `push`. Counts and times only: no emails, push endpoints,
    habit names, keys or full URLs.
  - `?simulate=fail` returns 503 `{"ok":false,"reasons":["simulated"]}` with or without the bearer, so a monitor that
    sends no headers can test its alert. It never touches the database.
  - At most 60 unauthenticated requests a minute per server instance; beyond that 429. Requests with the bearer have
    their own limit, so unauthenticated traffic can't lock the monitor out.
  - Without the bearer the answer comes from the last database check, at most 30 seconds old (one status call per
    instance per 30 seconds, however many requests arrive). With the bearer it always asks the database.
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
| Supabase production plan and quotas | _Tony: plan name, database size and egress quotas_ | Supabase -> Settings -> Billing |
| Does the production project auto-pause? | _Tony: yes / no_ (recommended: Pro before launch, which does not pause) | Supabase -> Settings -> Billing |
| Vercel plan (commercial use allowed, invocation quota) | _Tony: plan name and quota_ | Vercel -> Settings -> Billing |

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

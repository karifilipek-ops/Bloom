# Bodymath Habits: private test setup

Habits is a **private test**. It runs on a separate **staging** Supabase project, and on a Vercel preview, never on
bodymath.io. Public launch needs Tony's separate approval.

Nothing below sends anything to the production project. Never run these SQL files on `ibuoklisbfeomrtjedui` (production).

## What keeps it private

| Layer | How |
|---|---|
| Database | `habit_testers` allowlist keyed by verified auth user id. **Empty = nobody.** RLS: clients read only their own rows *and* only while listed. All writes go through functions that re-check the session user, the allowlist and ownership. Devices, outbox and allowlist are invisible to clients. Users can't add themselves. |
| Server (`/api/habits/*`) | User from the verified session token (never a body field), allowlist re-checked in the database functions, origin checked, rate limited. Only answers on hosts in `HABITS_ALLOWED_HOSTS`; always 404 on bodymath.io. Push endpoints must belong to a real push service. |
| Sender | Re-checks tester, habit, schedule, today's progress and device right before each send. Removing a tester cancels queued sends and stops future ones. Off unless `HABITS_DISPATCH_ENABLED=1`. |
| Site | `/habits` redirects to `/` on bodymath.io (vercel.json). Not in the menu, home page or sitemap; noindex; `no-store` caching; no analytics on these pages; own service worker scope `/habits/` and its own name/icon, "Bodymath Test". |
| Vercel | Keep Deployment Protection on for previews. The scheduler gets through with Vercel's automation-bypass secret (stored in Supabase Vault), not by turning protection off. |

## One-time setup (about 20–30 minutes)

You type every secret into the Supabase or Vercel dashboards yourself. Don't paste them into chat or commit them.

### 1. Create the staging Supabase project
1. supabase.com → New project → name it e.g. `bodymath-habits-staging` (free plan is fine for testing).
2. **SQL Editor** → paste and run `001_habits.sql`, then `005_xp.sql` (XP and levels). For the other XP rewards, also
   run the main site's account tables (`supabase/migrations/*.sql`, in order) on this staging project, then
   `006_xp_rewards.sql`. All are safe to run again after updates; if you re-run `001`, run `005` and `006` after it
   again (005 adds an XP lock to one of 001's functions, 006 replaces one of 005's).
3. **Authentication → URL Configuration**
   - Site URL: your stable staging URL (see "Stable URL" in step 3), `https://<staging host>`.
   - Redirect URLs: `https://<staging host>/**` (the whole test site signs in here now, not only Habits) and
     `http://localhost:8790/**`.
4. **Authentication → Emails → Magic Link** template: make sure the body includes `{{ .Token }}` (the 6-digit code). The Home Screen app signs in with that code, because a Google redirect can't return into an installed web app.
5. Optional, Google sign-in in Safari: **Authentication → Providers → Google**, using the same Google OAuth client as production. In Google Cloud Console, add `https://<staging-ref>.supabase.co/auth/v1/callback` to that client's authorized redirect URIs.
6. **Project Settings → API Keys**: note the URL, the publishable key and a secret key (for Vercel, below).

### 2. Make the push keys and the scheduler secret (on your computer)
```bash
npx web-push generate-vapid-keys
```
```bash
openssl rand -hex 32
```

### 3. Vercel environment variables (Preview only)
Vercel → project → Settings → Environment Variables. For each one, tick **Preview** only, limited to the branch
`claude/gallant-sagan-rn0rsd`. **Don't tick Production.**

| Name | Value |
|---|---|
| `HABITS_ALLOWED_HOSTS` | the stable staging host, no `https://` (the branch URL from Vercel, copied exactly) |
| `HABITS_SUPABASE_URL` | staging project URL |
| `HABITS_SUPABASE_PUBLISHABLE_KEY` | staging publishable key |
| `HABITS_SUPABASE_SECRET_KEY` | staging **secret** key (server only) |
| `HABITS_VAPID_PUBLIC_KEY` | VAPID public key |
| `HABITS_VAPID_PRIVATE_KEY` | VAPID private key (server only) |
| `HABITS_VAPID_SUBJECT` | `mailto:` + an address you read |
| `HABITS_DISPATCH_SECRET` | the `openssl` value |
| `HABITS_DISPATCH_ENABLED` | leave **unset** until step 6 |

Then redeploy the branch (Deployments → latest → Redeploy).

**Stable URL.** Use the branch URL: Vercel → Deployments → open a deployment of `claude/gallant-sagan-rn0rsd` → Domains → the one containing `-git-`. Copy it exactly (Vercel shortens long branch names and adds a hash, so it can't be guessed). It stays the same across commits, unlike the per-commit URLs. The iPhone app, the Supabase redirect URLs and the scheduler all point at it.

### 4. Enroll your account
1. Open `https://<staging host>/habits/`, sign in once (email code or Google). You'll see "No access", which is correct.
2. Supabase (staging) → SQL Editor:
```sql
select habit_enroll_tester('your-sign-in-email@example.com');
```
3. Reload the page. Remove someone with `select habit_remove_tester('their@email');` (their queued reminders are cancelled).

### 5. Test on your iPhone (iOS 16.4 or newer)
1. In **Safari**, open the staging URL (sign in to Vercel first if it asks; that's the preview protection).
2. Share → Add to Home Screen → keep "Open as Web App" on → Add.
3. Open **Bodymath Test** from the Home Screen. Sign in there with the **email code** (the app has its own storage).
4. Reminders → Enable reminders → **Allow**.
5. Send test notification. The app says "Test sent — did it arrive?"; only you can confirm it showed up.

### 6. Turn on scheduled reminders
1. Supabase (staging) → SQL Editor, with your real values:
```sql
select vault.create_secret('https://<staging host>/api/habits/dispatch', 'habits_dispatch_url');
select vault.create_secret('<HABITS_DISPATCH_SECRET>', 'habits_dispatch_secret');
select vault.create_secret('<Vercel Protection Bypass for Automation secret, or empty>', 'habits_vercel_bypass');
```
   The bypass secret is in Vercel → Settings → Deployment Protection → Protection Bypass for Automation. It lets this one scheduler through; protection stays on for everyone else.
2. Run `002_scheduler_enable.sql`.
3. Vercel: set `HABITS_DISPATCH_ENABLED` = `1` (Preview, this branch) and redeploy.
4. Make a habit with a reminder 3–4 minutes ahead and wait with the phone locked.
5. Check with `004_check.sql`. Turn it off any time with `003_scheduler_disable.sql`.

Usage: one call a minute is about 43,000 a month on each side (Supabase Cron + pg_net, Vercel functions).
Check this against both projects' usage pages. Free Supabase projects pause after a period of inactivity, and
the scheduler may stop with them.

## Things to know before testing

- **Home Screen app and preview protection.** iOS 17.2+ copies Safari's cookies into the app when you add it,
  including Vercel's login cookie. When that expires, the app shows Vercel's login page, and logging in there works.
  On iOS 16.4–17.1 you may have to log in to Vercel inside the app. Not verified on a real phone yet.
- **Testers other than you** must be able to pass Vercel's preview protection (e.g. as members of the Vercel team) as
  well as being on the allowlist.
- **Delivery.** "Test sent" means Apple's push service accepted it, nothing more. Focus modes, Low Power and
  connectivity can delay or hide notifications. Reminders that would be more than 30 minutes late aren't sent.

## XP (005_xp.sql)

- **The database decides XP**, never the page. Each check-in recalculates that day and week in the same transaction:
  35 XP per completed habit (scheduled and at its target), at most 3 different habits per local date (105), and 45
  once per Monday–Sunday week for the weekly XP goal (outside the daily cap). A perfect week is 780.
- **Undo corrects it**: a day's rewards follow what is completed (4 done, 1 undone, still 105); a week that drops below
  its target loses its 45 until it qualifies again. The goal and target are snapshotted when the week's first session
  is logged, so switching or editing goals can't pay a week twice.
- **Cutover**: XP was never stored before 005 (the page only showed an estimate from history). Accounts that exist when
  005 first runs start earning on their local date that day: their earlier history is not paid out, and the
  completions they already logged that day are credited once, within the cap. Their level therefore starts from what
  they earn from then on (most testers start at level 1). Accounts created later earn from their first check-in.
  Running 005 again changes nothing.
- Amounts live in the `habit_xp_policy` row (version 1). Every reward records the policy it was given under. Level
  titles and thresholds are display only and live in `assets/js/habits/logic.js` (`LEVELS`).

## The whole test site on this database

On a host listed in `HABITS_ALLOWED_HOSTS` (the stable staging host), every page signs in to this staging project, not
only `/habits/`: the weight tracker, profile, calculator saves and the body measurements page all use it, so XP is
earned from them. `layout.js` asks `/api/habits/env` first on non-live hosts; bodymath.io never asks and always uses
the production project. Other preview URLs (one per deployment) aren't listed, so they keep using the production
project as before; use the stable staging host.

What this project needs for that: the main site's tables (`supabase/migrations/*.sql`, in order), then `005_xp.sql`
and `006_xp_rewards.sql`, and the redirect URL above. Accounts are separate from production: sign in again on the
test site, and earlier test data from the production project doesn't come along.

## More XP rewards (006_xp_rewards.sql)

- **+10** logging your weight (once per date of the entry), **+20** a body measurement (once per calendar month, all
  types together), **+20** creating a profile and **+20** the first saved calculator result (once each). All on top
  of the daily habit cap. Habits stay 35 each, 3 a day; the weekly goal stays 45; the level table is unchanged.
- Decided by triggers on `weight_log`, `body_measurements` (new), `profiles` and `saved_results` in this project. The
  page then shows "+10 XP · Weight logged" etc. (it reads the total from `habit_xp_state`, which only approved testers
  can read; others still earn, they just don't see the message).
- One row per (account, kind, period): repeat saves, edits, refreshes, deleting and re-creating can't pay twice.
  Weight and measurements count only for entries dated in the last 7 days, so an import (CSV, Apple Health) doesn't
  pay out its history.
- Linked habits ("Log my weight", "Take body measurements") are checked off by the entry; only the larger reward
  counts (35 instead of 35 + 10). If the habit can't earn that day (cap reached), the 10 or 20 stays.
- **Cutover**: accounts that exist when 006 first runs get the profile and first-result rewards once if they already
  have them; their weight and measurement history is not paid out.

## Local testing (no phone)

```bash
node tools/habits-dev-server.mjs --demo
```
Open http://localhost:8790/habits/. Demo data lives in that browser only, with no account, keys or push.

For the real staging project locally, put the same variables in `.env.habits.local` (git-ignored), then:
```bash
node tools/habits-dev-server.mjs
```
Push works in desktop Chrome, Edge and Firefox on localhost.

## Tests

```bash
npm run test:habits
```
That runs the logic tests, the database tests (local Postgres) and the API tests (local Postgres + real Web Push
encryption, fake push service). The browser tests also need `python3 -m http.server 8765` running, then:
```bash
node tests/habits/browser.test.js
```

## Files

- `supabase/staging/habits/*.sql`: schema, policies and functions; scheduler on/off; checks (staging only)
- `api/habits/{env,device,test,dispatch}.mjs`, `api/_lib/habits.mjs`: server
- `habits/index.html`, `habits/sw.js`, `habits/manifest.webmanifest`, `habits/icon-*.png`: the page and app identity
- `assets/js/habits/{logic,data,push,app}.js`, `assets/css/habits.css`: the app
- `assets/js/auth.js`, `assets/js/layout.js`: changed only for `/habits/` (staging sign-in, no analytics, own header)
- `tests/habits/*`, `tools/habits-dev-server.mjs`: tests and local server (not deployed)

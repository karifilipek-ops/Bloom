# Trainbloom

[Bodymath.io](https://www.bodymath.io): free fitness calculators. Plain HTML, CSS and JavaScript: no build step, no dependencies.

## Structure

```
index.html                              Home (calculator grid)
calorie-calculator-tdee/index.html      TDEE / calorie calculator
protein-calculator-1/index.html         Protein calculator
vo2-max-calculator/index.html           VO2 max calculator
1-rep-max-calculator/index.html         One-rep max calculator
strength-standards-calculator/index.html
muscle-gain-potential-calculator/index.html
creatine-calculator/index.html
how-long-should-i-diet-calculator/index.html
fiber-calculator/                       Fiber calculator (see "Fiber Calculator" below)
workout-tracker/index.html              Workout tracker (mobile-first, saves on device)
habits/                                 Bodymath Habits, the members' habit tracker (see "Habits" below)
supplement-check/                       Supplement Check: has a supplement been independently tested? (see below)
assets/css/site.css                     All styles (colors at the top in :root)
assets/js/layout.js                     Shared header nav + footer (edit the nav list here)
assets/js/calc.js                       Helpers shared by the calculators
assets/js/lift.js, assets/css/lift.css  Workout tracker app (data model documented at the top of lift.js)
assets/js/habits/                       Habits app: screens (app.js), rules (logic.js), server calls (data.js)
assets/img, assets/fonts                Images and the pixel font from the Wix site
```

URLs match the old Wix site, so existing links keep working.

## Run locally

Pages use root-relative paths (`/assets/...`), so serve the folder rather than opening files directly:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

Under this server most pages log one expected 404 for `/api/habits/env`, in the browser console and the server log. Off the public hosts, `assets/js/layout.js` (and `/habits/` itself) asks the host for its staging database settings before sign-in starts. A plain static server has none, so accounts turn off ("accounts are off on this host") and the calculators work without Save, as on the live site. The request isn't skipped on localhost on purpose: the browser suites answer it with Playwright routes (`tests/members-harness.js` and others) and `node tools/habits-dev-server.mjs` serves it, and a page that never asked would never get their answer.

Accounts are off on the live site, the production alias and main preview links. Member features are tested on the members branch staging host.

## Running the tests

Test dependencies are pinned in the root `package.json` (exact versions, `package-lock.json` committed). Install them once:

```bash
npm ci
```

- `npm test`: the Node unit tests (no database, no browser). CI runs them in three time zones (UTC, America/Los_Angeles, Pacific/Auckland).
- `npm run test:db`: the suites that need a real local Postgres (`psql` and `createdb` on the PATH, or the local `postgres` user when run as root; the usual `PGHOST`, `PGUSER`, `PGPASSWORD` apply). Each suite creates and drops its own throwaway database. Without Postgres they skip, unless `CI`, `REQUIRE_PG` or `REQUIRE_DB` is set: then they fail with "FAIL: Postgres required". static-unit checks that every suite `test:db` runs keeps that guard, and that every SKIP exit under `tests/` comes right after it.
- `node tests/run-browser.js <shard>`: the Playwright suites of one shard (`members`, `flows`, `tools`, `habits`, `launch`), or `all`. It serves the repo with `python3 -m http.server` on `PORT` (default 8765) and passes `BASE=http://localhost:$PORT` to each suite. `node tests/run-browser.js --list` prints the shards. A single suite can also be run by hand against a server you started: `npm run serve`, then `BASE=http://localhost:8765 node tests/<suite>.browser.js`. No suite hard-codes a port or starts its own server (static-unit checks this), so parallel runs on different ports don't collide.
- Member pages read `/api/habits/env`, which a plain static server does not have. The browser suites answer it themselves (Playwright routes). To open member pages by hand, serve the repo with `node tools/habits-dev-server.mjs`, which also runs `/api/habits/*` (staging keys from `.env.habits.local`, or `--demo` for the Habits pages with made-up data).
- The CI job scripts run the same steps locally: `bash tests/ci/static.sh`, `bash tests/ci/db.sh`, `bash tests/ci/browser.sh <shard>`.
- Logs go to `test-output/` (git-ignored), one file per suite.
- `node tests/run-browser.js <shard>` runs npm ci itself when node_modules is missing; never run playwright install.

### Habits suites

| Where it runs | Suites (under `tests/habits/`) |
|---|---|
| `habits` shard (`node tests/run-browser.js habits`) | `browser.test.js` (classic/demo layout), `paging.browser.js` (the real data layer against the 1,000-row cap), `member.browser.js` (the members layout real users see, on the `tests/members-harness.js` stand-in; starts with the stand-in's self-checks), `a11y.browser.js` (axe-core, with the contrast axe leaves undecided measured on screen, and 48 px targets on every Habits view and the page header at 360, 390 and 1280; keyboard focus, reduced motion, screen-reader names; visual fixes waiting for approval are listed in its KNOWN_GAPS). |
| `npm test` (no database) | `logic.test.js`, `errors.test.js`, `branding.test.js`, `vercel-config.test.js`, `launch-doc.test.js`, `rls-probe.test.mjs`, `health.test.mjs` |
| `npm run test:db` (Postgres) | `db.test.js` (runs `db.test.sql`, `access.test.sql`, `ops.test.sql`, `delete.test.sql`, `rules.test.sql`, `photos.test.sql`, `xp.test.sql` and `xp2.test.sql` on throwaway databases), `api.test.mjs` (`/api/habits/*` against Postgres, with Web Push faked) |

One suite on its own: `node tests/habits/logic.test.js` (any Node suite), `node tests/habits/db.test.js` (needs Postgres, or it skips), or `npm run serve` and then `BASE=http://localhost:8765 node tests/habits/member.browser.js`. `npm run test:habits` runs logic, db and api together.

CI (`.github/workflows/ci.yml`) is the gate. It runs on pull requests (also when a label is added, so labelling a pull request `launch` starts a run) and on pushes to `main` and `claude/**`: static-unit, db on Postgres 15 and 17, the five browser shards and, on pull requests into `main` or labelled `launch`, behind-main. Its last job fails if any of them failed or was cancelled. Only a pull request run into `main` reports that job as `main-checks`, the check the `main` ruleset requires; other runs report it as `main-checks (push)`, `main-checks (workflow_dispatch)` or `main-checks (into <branch>)`, so a green push run can never stand in for a red pull request run on the same commit.

Every test file must be run by CI, or static-unit fails naming it (`tests/ci/list-tests.js`). A `tests/**/*.test.js`, `*.test.mjs` or `*.browser.js` file counts as run only when a CI command starts it with `node`: the `test` script (static-unit), the `test:db` script (db), `tests/ci/static.sh` or `tests/ci/db.sh` themselves, or a shard in `tests/run-browser.js` that ci.yml's browser matrix runs. Other scripts (`test:habits`, `test:photos`, `test:live`) and comments don't count, so add a new test file to `test`, `test:db` or one shard in the same change. The one exception is `tests/live-smoke.browser.js`, which checks the live site: `.github/workflows/ops-watch.yml` runs it, and the guard checks that it does. `node tests/ci/guards.test.js` (also in static-unit) proves each CI guard goes red when the thing it guards is broken.

static-unit also runs `node --check` on every tracked `.js`, `.mjs` and `.cjs` file outside `vendor/` folders (`tests/ci/node-check.sh`), scans every tracked file outside `vendor/` folders, `tests/` included, for private keys and VAPID private keys (`tests/ci/secrets.sh`: a deliberate fake key may only live in a `tests/fixtures/` file listed in `tests/ci/secret-allow.txt`), and fails a workflow that has no top-level `permissions` block, asks for `write-all` or asks for a write scope it is not allowed (`tests/ci/workflow-permissions.sh`).

## Deploy

Any static host works (Netlify, Vercel, Cloudflare Pages, GitHub Pages). Point it at the repo root with no build command, The live domain is www.bodymath.io (bodymath.io redirects to it).

## Workout tracker

`/workout-tracker/` is a single-page app (hash routes) that saves every tap to `localStorage` (`bloom.lift.v1`), works offline via `workout-tracker/sw.js`, and can export/import a JSON backup from Settings.

First run walks through a short setup (basics, gym & equipment, goals) stored in `db.profile`; it drives the exercise picker's equipment filter, default rep ranges, weekly set targets on the Levels tab, and the calendar's days-per-week goal. Sets can carry an optional RIR rating.

Programs and user routines share one template shape and open in the same logger. Lift history is keyed by exercise, not by routine or program, so it survives switching programs. To ship a real Trainbloom program later, add it to `PROGRAMS` in `assets/js/lift.js` (or fetch that list from a server in the same shape).

## Supplement Check

`/supplement-check/` (private preview: unlinked and not indexed until launch, see `supplement-check/docs/launch.md`) searches supplements, brands, ingredients and barcodes and shows what independent testing
evidence exists for each product, who tested it and what for. It is still static: the search index is prebuilt
JSON in `supplement-check/data/`, generated from the NIH Dietary Supplement Label Database by the pipeline in
`supplement-check/pipeline/` (Node 22, no dependencies; see its README). Page code: `assets/js/sc/`,
`assets/css/supplement-check.css`. Methodology page: `/supplement-check/methodology/`.

- `api/supplement-check/submit.mjs`: optional Vercel Function for "Can't find your supplement?"; needs two env vars.
- `.github/workflows/supplement-check.yml`: tests on every change, plus a weekly NIH sync that commits refreshed data.
- `supplement-check/docs/`: source availability report and data-access outreach drafts.
- `vercel.json`: cache headers for the search data.

## Fiber Calculator

`/fiber-calculator/` gives a daily fiber target from calories (typed in, or estimated with Mifflin-St Jeor and one
activity level) and a ranked list of 40 high-fiber foods. It is built on the Protein page's shell and reuses the
site's components (sections, segmented buttons, weight stepper and unit tab, result hero, gauge, FAQ).

| File | What it does |
|---|---|
| `fiber-calculator/index.html` | The page: form, results, High Fiber Foods block, FAQ, head tags |
| `fiber-calculator/foods.csv` | The only copy of the food data (40 foods), exactly as supplied in Bodymath-Fiber-v2 |
| `assets/js/fiber-math.js` | Pure math, no DOM: targets, maintenance, unit conversion (`window.BloomFiber`, or `require` in Node) |
| `assets/js/fiber.js` | The form and results |
| `assets/js/fiber-foods.js` | The food list (loads `foods.csv` once; CSV parsing and ranking are exported for the tests) |
| `assets/js/tiny-trail.js`, `assets/css/tiny-trail.css` | Tiny's Trail, the activity picker in Estimate mode |
| `assets/css/fiber.css`, `assets/css/fiber-foods.css` | Page styles, every rule scoped to `body.fiber` |
| `assets/icons/fiber.png`, `assets/img/og/fiber-calculator.png` | Apple tile/header icon and share image |
| `tests/fiber.test.js` | Every check from the handoff's verifier, plus the food list against the real `foods.csv` |

Also touched: the home tile (`index.html`, Nutrition, after the diet tile), the `CALCULATORS` nav list and the Tiny
V4 footer gate in `layout.js` (Fiber reuses the approved protein scene, passed as `{ key: "protein" }`; the runtime
is unchanged), `sitemap.xml` and `tools/spacing-check.js`.

- **Math.** Target = round(max(25, kcal x rate / 1000)) for 12, 14 and 16 g per 1,000 calories (halves round up).
  Estimate = (10 kg + 6.25 cm - 5 age + 5 or -161) x 1.2 / 1.375 / 1.55 / 1.725, rounded half up.
- **Privacy.** Inputs stay in page memory: no storage, no URL changes, never sent anywhere. The page is in `analytics.js`'s
  calculator list as `fiber`, so it sends `calculator_used` and `calculator_error` with the calculator's name only,
  never what was entered or the result.
- **Updating the food data.** Edit `fiber-calculator/foods.csv` only (columns `food, serving_size, calories,
  fiber_g, fiber_g_per_100_cal`). The page shows the values as written and never recalculates them; it only drops
  trailing zeros (`15.0` shows as 15) and shows 1/2, 1/4 and 1 1/2 as fraction glyphs in the serving line.
  "Per serving" ranks by `fiber_g`, "Per 100 cal" by `fiber_g_per_100_cal`, most first, with ties in file order;
  bars are each value over the largest. If you add or remove foods, update the "40" in the panel title, the
  page's meta descriptions and the expected first/last foods in `tests/fiber.test.js`, then run `npm test`.
- **Food list motion ("01 Glide", Bodymath-Glide v1.0).** Switching Per serving / Per 100 cal slides the selected
  fill (a knob behind the two buttons), glides rows under 205 px to their new rank, cross-fades longer jumps, tweens
  the bars and settles the values, all on `cubic-bezier(.22,.72,.2,1)` with the Web Animations API. It lives in
  `glide()` in `fiber-foods.js` plus the "01 Glide" block in `fiber-foods.css`; settled states are pixel-identical to
  the static list. Reduced motion or no Web Animations support: the list just re-sorts. To revert, revert its commit.
- **Tiny's Trail (activity picker).** Ported from Tony's approved handoff (`component/tiny-trail.mjs` and
  `.css`, Fiber Calculator v2) as a classic script, with the pixel art, scene, timing and easing unchanged. Every
  site-specific change is marked `Bodymath:` in the file: it starts on Light (position 1), the title is the form's label, and the site's own VT323 Native face is used. `fiber.js` mounts it
  and maps positions 0-3 to `sedentary`, `light`, `moderate`, `very`; the multipliers stay in `fiber-math.js`.
  To tune motion, change the numbers in `travel()` (trip lengths), `step()` (74 ms stride) or `ease()`; to tune
  the look, edit `tiny-trail.css`. To revert, remove the two `tiny-trail` includes from
  `fiber-calculator/index.html`, put back the old `#activity` buttons and the `picker("activity")` line in
  `fiber.js`, and restore the `#activity` rules in `fiber.css` (all in the commit that added the trail).
- **Test.** `npm test` (no installs). To preview: `python3 -m http.server 8765`, open
  http://localhost:8765/fiber-calculator/, then press Calculate in each mode (the steppers start filled in; Estimate needs sex, weight and activity).

## Habits

`/habits/` is Bodymath Habits ("Habits" in the member tabs): a habit tracker for signed-in members. Daily habits on
chosen weekdays (done/not done, or an amount toward a daily target), weekly goals with "Pause this week", skipped
days, XP and levels, badges and lifetime stats on Progress, archiving, and a CSV download of the account's habit data.
"Today" follows the account's time zone, and it can be added to the Home Screen.

- **Built; who gets it is set by the database's mode.** `habit_config.mode` is `off`, `testers`, `members` or
  `everyone`; the member tab and the directory link show only to accounts the mode lets in. Production is installed
  with mode `off`, and until the launch deploy www.bodymath.io sends `/habits/` to `/` (vercel.json). On the public
  hosts the API follows `HABITS_MODE` (`api/_lib/habits.mjs`): with `HABITS_MODE=off` every `/api/habits/*` request
  answers 404; with it unset (which means `staging`), `/api/habits/env` answers 200 with
  `{enabled: false, reason: "host"}` and `/api/habits/device`, `/api/habits/test` and `/api/habits/dispatch` answer
  404; only `HABITS_MODE=live` serves Habits there (on bodymath.io and www.bodymath.io). The rollout, in order, is the
  "Habits rollout" section of `docs/launch-runbook.md`; the staging (test) project's setup is
  `supabase/staging/habits/README.md`.
- **Home page.** Habits' member-directory card is the "My tools" card on the home page (D44). A future home-page grid
  tile for Habits must use the shared Option A trip in `assets/js/handoff.js`, following the Supplement Research Index
  (SRI) pattern, which needs an `/habits/` arrival design approved by Tony.
- **Private.** Habit names and check-ins never go to analytics: `layout.js` doesn't load analytics on `/habits/` (or
  the other member pages). The pages are noindex and `no-store`.

### Push reminders: built but off

Push reminders are built but off: on production nothing can register a device or send a reminder. Track A (the
default, D10-A) launches Habits this way. Turning them on is Track B (D10-B) and needs all of these, in this order:

1. The Track B steps: the one-off device reset, the Vault secrets and `supabase/ops/scheduler_enable.sql` (the
   `habits-dispatch` job), as listed in `docs/launch-runbook.md`, Phase 8 step **[L9]**.
2. Vercel Production: `HABITS_PUSH_ENABLED=1`, with `HABITS_VAPID_PUBLIC_KEY`, `HABITS_VAPID_PRIVATE_KEY`,
   `HABITS_VAPID_SUBJECT`, `HABITS_DISPATCH_SECRET` and `HABITS_DISPATCH_ENABLED=1`. Unless `HABITS_PUSH_ENABLED` is
   exactly `1`, `/api/habits/device` and `/api/habits/test` answer 404.
3. SQL, on the production database: `update habit_config set push_enabled = true;` (`habit_config.push_enabled=true`).
   While it is false the database refuses device registration and test sends and queues no reminder.

Pass: both of these. `GET /api/habits/env` on bodymath.io returns `pushReady: true` (it reads only the Vercel
variables), and on the production database `select habit_ops_status()->'push_enabled';` returns `true` (the database
switch from step 3; on staging, `supabase/staging/habits/admin.sql` shows "reminders on"). Turning them off again is
the runbook's Rollback plan (Trigger 4).

## Tiny (character artwork & animation)

`tools/tiny/` holds the Tiny Animation Lab (single self-contained HTML with the embedded artwork, rig and gait),
its rules (`tools/tiny/README.md`) and the master reference sheet. All Tiny art and motion comes from there; never
redraw him. `tools/` isn't deployed (`.vercelignore`).

## Analytics (PostHog)

`assets/js/analytics.js` is loaded on every page by `layout.js`. It sends page views, clicks and these custom events to PostHog (US):

| Event | When |
|---|---|
| `calculator_used` | Calculate pressed and a result shown; properties `calculator` plus every input as `in_<name>` |
| `calculator_error` | Calculate pressed but the form asked for a fix; includes the message |
| `outbound_click` | A link that leaves the site (Instagram, TikTok, email...) |
| `bodyfat_guide_opened` | The body fat picture guide opened |

- Requests go through `/ingest` on this domain (rewrites in `vercel.json`) so ad blockers don't hide visitors.
- No cookies: the anonymous visitor id lives in local storage. See `/privacy/`.
- `/lab/` and `/tools/` pages aren't tracked, and nothing is sent from localhost.
- The member pages (`/profile/`, `/progress-photos/`, `/body-measurements/` and `/habits/`) load no analytics at all, so habit names and check-ins never go to analytics.
- Exclude your own browser: open any page with `?notrack=1` once (`?track=1` undoes it).

## SEO

- Canonical URLs, `sitemap.xml`, `robots.txt` and share tags all use `https://www.bodymath.io`. The old `trainbloom-calculators.vercel.app` address permanently redirects (308) to the same page on `https://www.bodymath.io` (the first entry in vercel.json's `redirects`), so it never competes with the real domain.
- Each calculator has its own title, description, share image (`assets/img/og/<page>.png`, 1200x630) and WebApplication + breadcrumb structured data in `<head>`.
- Pages with an FAQ section (`section.faq`) get FAQPage structured data built from the visible questions by `assets/js/seo-faq.js`, so it always matches the page.
- Every calculator's results end with a "Next up" card linking to a related calculator.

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
workout-tracker/index.html              Workout tracker (mobile-first, saves on device)
supplement-check/                       Supplement Check: has a supplement been independently tested? (see below)
assets/css/site.css                     All styles (colors at the top in :root)
assets/js/layout.js                     Shared header nav + footer (edit the nav list here)
assets/js/calc.js                       Helpers shared by the calculators
assets/js/lift.js, assets/css/lift.css  Workout tracker app (data model documented at the top of lift.js)
assets/img, assets/fonts                Images and the pixel font from the Wix site
```

URLs match the old Wix site, so existing links keep working.

## Run locally

Pages use root-relative paths (`/assets/...`), so serve the folder rather than opening files directly:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

Accounts are off on the live site, the production alias and main preview links. Member features are tested on the members branch staging host.

## Running the tests

Test dependencies are pinned in the root `package.json` (exact versions, `package-lock.json` committed). Install them once:

```bash
npm ci
```

- `npm test`: the Node unit tests (no database, no browser). CI runs them in three time zones (UTC, America/Los_Angeles, Pacific/Auckland).
- `npm run test:db`: the suites that need a real local Postgres (`psql` and `createdb` on the PATH, or the local `postgres` user when run as root; the usual `PGHOST`, `PGUSER`, `PGPASSWORD` apply). Each suite creates and drops its own throwaway database. Without Postgres they skip, unless `CI`, `REQUIRE_PG` or `REQUIRE_DB` is set: then they fail with "FAIL: Postgres required".
- `node tests/run-browser.js <shard>`: the Playwright suites of one shard (`members`, `flows`, `tools`, `habits`, `launch`), or `all`. It serves the repo with `python3 -m http.server` on `PORT` (default 8765) and passes `BASE=http://localhost:$PORT` to each suite. `node tests/run-browser.js --list` prints the shards. A single suite can also be run by hand against a server you started: `npm run serve`, then `BASE=http://localhost:8765 node tests/<suite>.browser.js`.
- Member pages read `/api/habits/env`, which a plain static server does not have. The browser suites answer it themselves (Playwright routes). To open member pages by hand, serve the repo with `node tools/habits-dev-server.mjs`, which also runs `/api/habits/*` (staging keys from `.env.habits.local`, or `--demo` for the Habits pages with made-up data).
- The CI job scripts run the same steps locally: `bash tests/ci/static.sh`, `bash tests/ci/db.sh`, `bash tests/ci/browser.sh <shard>`.
- Logs go to `test-output/` (git-ignored), one file per suite.

CI (`.github/workflows/ci.yml`) is the gate: it runs static-unit, db on Postgres 15 and 17, the five browser shards and behind-main, and the `main-checks` job fails if any of them failed. A new test file must be added to `npm test`, `test:db` or one browser shard in the same change, or static-unit fails naming it.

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
- Exclude your own browser: open any page with `?notrack=1` once (`?track=1` undoes it).

## SEO

- Canonical URLs, `sitemap.xml`, `robots.txt` and share tags all use `https://www.bodymath.io`. The `trainbloom-calculators.vercel.app` address is marked noindex (vercel.json) so it never competes with the real domain.
- Each calculator has its own title, description, share image (`assets/img/og/<page>.png`, 1200x630) and WebApplication + breadcrumb structured data in `<head>`.
- Pages with an FAQ section (`section.faq`) get FAQPage structured data built from the visible questions by `assets/js/seo-faq.js`, so it always matches the page.
- Every calculator's results end with a "Next up" card linking to a related calculator.

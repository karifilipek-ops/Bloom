# Trainbloom

[Bodymath.io](https://www.bodymath.io): free fitness calculators. Plain HTML, CSS and JavaScript: no build step, no dependencies.

## Structure

```
index.html                              Home (calculator grid)
calorie-calculator-tdee/index.html      Calorie Calculator (TDEE)
protein-calculator-1/index.html         Protein calculator
vo2-max-calculator/index.html           VO2 max calculator
1-rep-max-calculator/index.html         One-rep max, then your strength level (was its own page until Dec 2026)
muscle-gain-potential-calculator/index.html
how-long-should-i-diet-calculator/index.html
fiber-calculator/                       Fiber calculator (see "Fiber Calculator" below)
where-do-you-rank/                      Percentile rank on 13 tests (see "Where Do You Rank?" below)
workout-tracker/index.html              Workout tracker (mobile-first, saves on device)
supplement-research-index/              Supplement Research Index: 99 supplements graded on human research (see below)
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

Under this server most pages log one expected 404 for `/api/habits/env`, in the browser console and the server log. Off the public hosts, `assets/js/layout.js` (and `/habits/` itself) asks the host for its staging database settings before sign-in starts. A plain static server has none, so accounts turn off ("accounts are off on this host") and the calculators work without Save. The request isn't skipped on localhost on purpose: the browser suites answer it with Playwright routes (`tests/members-harness.js` and others) and `node tools/habits-dev-server.mjs` serves it, and a page that never asked would never get their answer.

Accounts, the profile and the Trending Weight Tracker are on for the live site (`ACCOUNTS_LIVE` in `assets/js/layout.js`); progress photos, body measurements and Habits are not. Main preview links have no accounts. Member features are tested on the members branch staging host.

## Running the tests

Test dependencies are pinned in the root `package.json` (exact versions, `package-lock.json` committed). Install them once:

```bash
npm ci
```

- `npm test`: the Node unit tests (no database, no browser). CI runs them in three time zones (UTC, America/Los_Angeles, Pacific/Auckland).
- `npm run test:db`: the suites that need a real local Postgres (`psql` and `createdb` on the PATH, or the local `postgres` user when run as root; the usual `PGHOST`, `PGUSER`, `PGPASSWORD` apply). Each suite creates and drops its own throwaway database. Without Postgres they skip, unless `CI`, `REQUIRE_PG` or `REQUIRE_DB` is set: then they fail with "FAIL: Postgres required". static-unit checks that every suite `test:db` runs keeps that guard, and that every SKIP exit under `tests/` comes right after it.
- `node tests/run-browser.js <shard>`: the Playwright suites of one shard (`members`, `weight`, `flows`, `tools`, `site`, `photos`, `habits`, `pages`, `launch`), or `all`. It serves the repo with `python3 -m http.server` on `PORT` (default 8765) and passes `BASE=http://localhost:$PORT` to each suite. `node tests/run-browser.js --list` prints the shards. A single suite can also be run by hand against a server you started: `npm run serve`, then `BASE=http://localhost:8765 node tests/<suite>.browser.js`. No suite hard-codes a port or starts its own server (static-unit checks this), so parallel runs on different ports don't collide.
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

CI (`.github/workflows/ci.yml`) is the gate. It runs on pull requests (also when a label is added, so labelling a pull request `launch` starts a run) and on pushes to `main` and `claude/**`: static-unit, db on Postgres 15 and 17, the nine browser shards and, on pull requests into `main` or labelled `launch`, behind-main. Its last job fails if any of them failed or was cancelled. Only a pull request run into `main` reports that job as `main-checks`, the check the `main` ruleset requires; other runs report it as `main-checks (push)`, `main-checks (workflow_dispatch)` or `main-checks (into <branch>)`, so a green push run can never stand in for a red pull request run on the same commit.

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

## Supplement Research Index

`/supplement-research-index/` compares 99 supplements on what human research shows: an index with a graph, a search and a table by goal, and
one screen per supplement (`#creatine`). Built from Tony's approved design 04 (Dec 2026) with the page trips and motion of Where Do You Rank.

| File | What it does |
|---|---|
| `supplement-research-index/index.html` | The page. The part between the `sx-home` marks is generated, so the first screen is there before any script |
| `supplement-research-index/sx-view.js` | Draws every screen as HTML, in the browser and in Node: `SXView(data)` |
| `supplement-research-index/sx.js`, `sx.css` | What happens when things are pressed, history, sheets and motion; every rule is scoped to `body.sx` |
| `supplement-research-index/data/` | `index.js` (the list and the table of grades) and one file per supplement. Generated: never edit by hand |
| `tools/supplement-index/` | The research itself (`data/`, `claims.json`, `RUBRIC.md`), PubMed totals (`counts.json`), and `site-copy.json`: each supplement's summary, other names, abbreviation and its tint |
| `tools/supplement-index/build-site.js` | Writes the page's data and first screen. Run it after changing the research, the copy or `sx-view.js` |
| `tools/supplement-index/site-demo/` | The design's 32 screens with its sample data, for comparing with the design. Never deployed |
| `tests/supplement-index.test.js`, `tests/supplement-index.browser.js` | The page's data against the research; every way around the tool on a phone and a computer |

"Human studies" on the index is one PubMed count per supplement, never a sum of its outcomes. A "+" means that search found fewer studies than
a single outcome's review pooled, so the larger number is shown as a minimum. "Supported outcomes" are benefits graded A or B; safety questions aren't counted.
The graph shows 18 well-known supplements (`AROUND` in `build-site.js`). Height is the strength of a supplement's three best benefits (grade times effect
size, without blood markers), so one big, well-proven benefit counts for more than many small ones.

## Where Do You Rank?

`/where-do-you-rank/` estimates how one result ranks against every adult of your sex on Earth. Pick one of 13 tests, enter a result, see
how many people you beat on a bell curve, then try a What If. Built from Tony's approved mockups (home, entry sheet, result, share cards: 23 Dec 2026).

| File | What it does |
|---|---|
| `where-do-you-rank/index.html` | The page: the tool's home, the result, and the sheets over them (entry, share, Data & method) |
| `where-do-you-rank/data/*.json` | One file per test, generated. Never edit by hand |
| `assets/js/rank-engine.js` | The scoring: a result in, the share of people below, level and above out (`window.BodymathRank`, or `require` in Node) |
| `assets/js/rank-tests.js` | The 13 tests: which group each answer is compared with, units, limits, formats and all the wording |
| `assets/js/rank-chart.js` | The curve and its labels, as SVG for the page and on a canvas for the share cards. Its colours are at the top (`C`, `LEFT`, `RIGHT`); the home's graph is the same drawing, with `landing()` as its example and `yours()` as their own. Both graphs keep one height, whatever the scroll |
| `assets/js/rank-share.js` | The two share cards: story 1080 × 1920, sticker 1080 × 1080 with see-through corners. Every position is in `LOOK` |
| `assets/js/weigh-ruler.js` | The ruler a weigh-in is logged on (members.js `weightRuler`): the look of `dial.js`, in steps of 0.1, with the form's own text field over its number. How it feels is `FEEL`, at the top. It is a file of its own so that neither can change the other |
| `assets/js/dial.js` | The ruler for choosing a number, with or without the rep stepper: the rank tool's lifts, 1-Rep Max, and Muscle Gain Potential's height, wrist, ankle, target body fat and years, and 1-Rep Max's bodyweight and age. How it feels (drag, flick, snap, hold, roll) is `FEEL`, at the top. Its look is `assets/css/dial.css` |
| `assets/js/dial-fields.js` | Which ruler each calculator question gets: range, marks, suggestion, wording. The page's own boxes stay in the form, hidden, and hold the answer. After changing either file run `node tools/dial/draw.js`, which draws the rulers into the pages' HTML (`npm test` checks) |
| `assets/js/orm-result.mjs`, `assets/css/orm-result.css` | 1-Rep Max's graph at the top of "Your results": plays it once for each new result (after the page has glided to it) and lets a visitor pick a rep |
| `assets/js/rep-chart.mjs` | The graph itself: Tony's approved renderer, as delivered (Dec 2026). Never edit its look, geometry or timing |
| `assets/js/haptics.js` | The ticks in the hand as a ruler's number changes. Android: every mark. iPhone: the - and +, and the marks while a finger drags slowly. Its comments say why |
| `assets/js/rank.js`, `assets/css/rank.css` | The page itself; every rule is scoped to `body.rank`. The picker is section 1 of the CSS and `drawPicker()` |
| `assets/icons/rank/`, `assets/icons/where-do-you-rank.svg`, `assets/img/og/where-do-you-rank.png` | Icons and share image |
| `tools/rank/world-params.json` | Every number the ranks come from, with its sources: change ranks here |
| `tools/rank/world-model.mjs`, `tools/rank/build-data.mjs` | Add the world up from those numbers, and write the data files |
| `tools/rank/make-golden.py` | The same sums written a second time in Python, as a check on the first |
| `tests/rank-engine.test.js`, `tests/rank-tests.test.js`, `tests/dial.test.js` | In `npm test`: the data against the Python version, common sense (a 315 squat beats nearly everyone), every group, limit and format, and the ruler's arithmetic |
| `tests/page-trips.browser.js` | Home into every tool and back, piece by piece, with slow scripts too. `tools/motion/film.js` makes frame sheets of the same movements |
| `tests/steppers.browser.js` | The "- value +" buttons on every calculator: a tap is one step, holding keeps going, and scrolling with a thumb on one changes nothing |
| `tests/dial.browser.js` | The rulers on 1-Rep Max and Muscle Gain Potential, worked by hand: drag, keys, typing, units, errors, Back, and a thumb that only meant to scroll |
| `tests/orm-result.browser.js` | 1-Rep Max's graph: its words, one playback per result, every rep by touch, mouse and keys, sizes, and Save |
| `tests/answers.browser.js` | Every calculator: switching units converts what's typed, a changed answer clears the old result, Back brings answers and result back (`calc.js` keeps them in the tab; not on Fiber, and 1-Rep Max keeps its own), nothing is wider than a phone. Plus the 1-Rep Max page's strength levels against their own table, its errors and its Back button, no TDEE target below BMR, and a TDEE that adds up (BMR + steps + workouts, with digesting food as 10% of the total). Add a new calculator to its list |
| `tests/fiber-save.browser.js` | Fiber's Save to profile: each mode from a signed-out result through a simulated sign-in, with the answers, the saved record and Profile's Saved results checked |
| `tests/account-button.browser.js` | The "sign in" button on the live site: there from the first frame and through a page change, the same before and after `auth.js` takes it over, and an early tap still opens it |
| `tests/where-do-you-rank.browser.js` | The whole visit in a browser, with a fake Supabase: `node tests/where-do-you-rank.browser.js` |

Also touched: the home tile, the nav list in `layout.js`, `analytics.js`, `sitemap.xml`, `tools/spacing-check.js`,
`handoff.js` (the trip uses the first panel that is showing), `auth.js` and `profile.js` (below).

- **Who people are ranked against: every adult on Earth of their sex** (Tony, Dec 2026), including people who never train, older
  people and people who can't do the test. The first version ranked against each study's own people, so a 315 squat "beat 9%":
  9% of competitive powerlifters. Never go back to ranking against a study's sample.
- **The first tab: "Vs lifters" or "Vs runners"**, before "Vs gen pop" (Tony's names and order, Dec 2026). Below, Everyone means the "Vs gen pop" tab. Next to everyone on Earth a 315 and a 405 squat are both "99%", so
  tests with an obvious crowd (`crowd` in `rank-tests.js`) also rank against people who do it: the lifts, push-ups, pull-ups and Muscle Mass
  against lifters, the mile and 5K against runners. Every new result opens on that crowd.
  Height, waist, arm, pulse and VO2 max have no tabs: only Everyone. For the barbell lifts, lifters are the trained part of the same world
  model, so the two tabs can't contradict each other; the others have a `"crowd"` block in `world-params.json`. Where lifters sit was set
  between gym members who were tested and people who log lifts online, then checked against the strength levels on the 1-Rep Max page:
  its intermediate lifter beats roughly 8 in 10 lifters their size (68% to 88%, by lift and sex; held by `tests/rank-tests.test.js`). These are estimates too.
  At every age no more people of a crowd reach a mark than on Everyone, and it is never the easier crowd; the test holds both.
- **The ranks are estimates, not measurements.** Nobody has tested the whole world. For each test the model starts from published
  studies of real people, corrects for who took part, splits people by age (and into untrained, trained and advanced for strength),
  allows for people who can't do it, and adds everyone up with the UN's count of adults by single year of age (2025).
  Height, waist, arm, pulse and FFMI rest on large surveys. The barbell lifts, push-ups, pull-ups and the runs rest on
  smaller studies plus judgement: how many people train, how strong they are, and how many can't do it at all.
- **How it was checked.** The research was done with AI agents: a second set went back to the sources and corrected the inputs. Then 88 scores
  were each estimated by three more agents that could not see the model. They agreed with the model on most. Where they did not (the heavy end of
  the lifts, light squats, push-ups, pull-ups and women's 5K), the inputs were moved
  to between the two. The rarest scores can still be off by two or three times, which is why the card stops at 99.9.
  No outside expert has reviewed the model.
- **Changing a rank.** Edit `world-params.json`, then `python3 tools/rank/make-golden.py && node tools/rank/build-data.mjs` and `npm test`.
- **Data rights.** The files hold the model's own numbers, not copies of anyone's dataset. The studies are cited in "Data & method"
  for facts and summary figures. The first version's restricted tables (Chinese student fitness, the race and mile times, the VO2 lab
  tables, women's push-ups) are gone. This is not legal advice. The UN's population figures are CC BY 3.0 IGO and need the credit they have.
  The resting pulse survey is a preprint, not yet peer reviewed; its entry says so.
- **Lean body mass was dropped** (Dec 2026): it overlapped with FFMI, which is the fairer comparison.
- **"Muscle Mass" is an FFMI.** Tony picked the name; the number and the method text still say FFMI, because the score is lean mass for height, not pounds of muscle. It is worked out from weight, height and body fat, with the same slider and example pictures as the Protein Calculator
  (`bodyFat()` in `calc.js`). It is labelled "Est FFMI", because the people it is compared with had a DXA scan. The slider starts at 20% for men and 28% for women, but like the height it is only a suggestion: grey, and nobody is ranked on it until they move it, tap it or pick a picture.
- **Muscle Mass asks for everything still missing in one note** (`missing()`, `askFor()` in `rank.js`): weight, height and body fat, all marked red. As they are answered the note shortens to what is left, without scrolling. The other tests ask for one thing at a time.
- **The body fat pictures open into view** (`follow()` in `rank.js`): the form scrolls with them as they unfold, down from their own button, so their percentages are never under "See my rank". They are loaded when the form opens.
- **The test icons are Tony's own sheet** (Dec 2026), traced from its pixels to SVG in the site's icon colour. Don't redraw them.
- **The form never asks who to compare with.** "How you stack up" under the result ranks the same score
  inside each age band (`stack()` in `rank-tests.js`). Never by body weight: a lift is ranked against all men or all women (Tony, Dec 2026).
  It repeats the "Vs lifters" and "Vs gen pop" tabs. They are one switch in two places, so the result and the table always agree.
- **How to do a test is shown once its form is open**, never on the picker (Tony, Dec 2026).
- **Tests taken out.** Overhead press, plank, grip strength, 10K and marathon went on 23 Dec 2026, to leave fewer choices (Tony). Their data, icons and
  inputs are in git history just before that. The form still supports what only they used: an hours box (`hours`) and two ways of measuring (`variant`).
- **Two screens, one picker** (Tony, 23 Dec 2026). The tool's home is an example card over the tests; a result has the same tabs and buttons above it, smaller. Which tests, their order and category: `TESTS` in `rank-tests.js`.
  A tap on a test opens its form in a sheet (`#rk-entry`) over whichever screen they're on. On one with a result, it shows that result at once. Browsing the categories never changes the result on screen.
- **Each test keeps its own result for the visit** (`done` in `rank.js`): the inputs, the comparison tab and the What If. A refresh, Back from another page and a tab the phone put away bring them all back, on the screen they were on (`putAway` and `bringBack`): kept in this tab only, gone when it closes, and a link starts fresh, the same as the calculators. The graph on the tool's home is an example until they have a result; then it is the last one they looked at (`yours` in `rank-chart.js`). The What If never changes the real score.
  "Change my details" opens on the answers behind that result, even if another test was told something else since. Going to another test and back keeps the comparison and the What If; "See my rank" always opens on lifters or runners, with the What If on YOU (Tony, Dec 2026).
  Closing the form (X, Escape, a tap outside, a pull down, or Back) puts back what was there before.
- **Browser Back** walks through results and closes sheets (`push()`, `over()`, `drop()`). "Back to all tests" goes back to the tool's home in one step, with every result kept.
- **The card on the home is an example**, said so to screen readers: always "Top 11%", never saved or shared.
- **Share** (`rank-share.js` draws, `rank.js` sends) opens a sheet with two pictures, Story (first) and Sticker. Only the picture is sent, because Instagram isn't offered for a picture with text. Without a share sheet, Share copies the picture. On an iPhone "Save image" opens the phone's own sheet, because a download goes to Files and not Photos.
- **The curve is a drawing.** `bell()` in `rank-engine.js` fits one smooth bell to each group, so walkers and lifters don't leave lumps.
  Where many people score zero the hill peaks at zero with a short foot below it, because the real shape is a wall. Where more
  than half do (pull-ups, women's push-ups) it is `spike()`: narrow over zero with a long low tail, so one pull-up from a woman,
  top 2%, stands out on the tail and not beside the peak. Percentiles never use the drawing. The scale runs until the bell is down on both sides, and on to `REACH`.
- **How far the What If goes, and the most the form takes** (`REACH` in `rank-tests.js`, `limits()`): to the human record, as of December 2026, for men and women, in both units, on both
  tabs. Endless-set stunts (10,507 push-ups) are left out, so push-ups and pull-ups stop at a great single effort.
  A few have no real record and are estimates. Sources and which are which: `tools/rank/README.md`. A bigger typed result still stretches the scale.
- **The chart's scale is not even all the way** (`axis()`): on an even scale a 785 lb bench would squash everyone else into a spike. The hill keeps
  about 70% of the width on an even scale, and past its foot the scale tightens smoothly to the record. `at()` and `value()` convert both ways, and the
  marks, the slider and the numbers under the chart all use them, so nothing is drawn where it isn't. `ticks()` only picks numbers that can't touch.
- **Better is to the right** where the test has a better: a faster run, and a lower resting pulse (`lowRight` in `rank-tests.js`; on the left, 48 bpm filled a sliver and looked like last place). The slider goes the same way as its chart.
- **The curve is split at YOU** (Tony, 23 Dec 2026): Mist to its left, dim lavender to its right, on every test. Only YOU and the share under the curve are cyan (1 Jan 2027). The split stays on the real result when the slider moves.
- **Nobody gets a rank for a height they didn't set** (Height and Muscle Mass). The bar starts at the average for the sex picked, in the placeholder grey, and only counts once it is moved or tapped (`keepHeight()` in `rank.js`). Pressing the button before that asks for it.
- **The line under the chart is plain on purpose** (`phrase()` in `rank-tests.js`): "Better than 65% of women worldwide" on every test ("of women who lift" or "of men who run" on that tab:
  `whom()`), with no study's name, no asterisk and nothing above the graph (Tony, Dec 2026). It always names the sex, because a result is only ever ranked against the same one. The rest of who they are is in "Data & method" only.
  It is always one line: `fitCap()` sizes it to the card.
- **One movement between screens** (`swap()` in `rank.js`): fade out, change, rise in. The wordmark is held still, and so is the picker from one result to the next. The home's tests are written out in the HTML because
  the trip from the site's home page measures them before the scripts have run; a test compares them with what the script draws.
- **YOU is a round point, and its word is in the scale's row** (Tony, 1 Jan 2027): the line runs from the point down, never above it. A number on the scale that YOU would touch is left out (`seen` in `plan()`), fading only while YOU slides. The share cards have no word YOU, so they keep every number. Every number has a short mark on the line (`notches()`), the one YOU replaces too.
- **The What If marker is moved, not redrawn** (`ghost()` in `rank-chart.js`): the diamond stands exactly where the slider is, its label to its upper right (upper left on the way up the hill: `lean()`), with no line between them (Tony, 1 Jan 2027), always on the side of YOU its number belongs on. Passing YOU, it fades out with the number it had there and in on the other side with the new one.
- **The What If starts on YOU** (Tony, Dec 2026): the slider opens on their own result, and from the start their own number stands beside YOU's point.
  The diamond appears once the slider moves away. Editing the result takes an untouched What If along. The slider can always come back to the result, even a 253 between two steps (`snap()`).
- **The line under the slider says what the line under the chart says** (`thenLine()` in `rank-tests.js`, which calls the same `phrase()`): "Faster than 96% of men who run", and nothing else. Tony took "2:40 faster" out.
  Never "percentile". The one other way a rank is given is the upper right corner (`best()`): "Top 19%", from Tony's mockup, 100 minus the line under the chart, on the test's own word (Fastest, Tallest, Lowest). Below the middle it is the line's own number, "Ahead of 12%": "Top 88%" read as a great score. `node tools/rank/words.js` prints every line of words on every test, to be read side by side.
- **Typing over the result** waits 0.3 s before re-ranking, so "315" never flashes the rank of 3 or 31.
- **The reveal** is Tony's "Rise + Glide with rolling digits" (Dec 2026): 1.4 seconds on one clock. The timing is in `rank-chart.js` (`frame()` for the
  chart, `roll()` for the digits), copied from his motion reference; `reveal()` in `rank.js` runs it. The curve rises, YOU glides along it at an even
  pace with the bright side attached, each digit of their own result rolls on its own path (a colon or an inch mark stands still), and its lb or kg fades in over the last 0.4 s without moving.
  In the reference the digits were a percentile at the top right. Now both numbers roll on the same clock: the result at the left and "Top 19%" at the right. "Top" counts down from 99 and "Ahead of" counts up, so the number only ever gets better on the way.
  It plays when the form is submitted, and never on an edit, the slider, the second tab, Back or a resize. The field holds the finished number from the first
  frame and is see-through while the figures roll over it (drawn from `data-n`, hidden from screen readers). Tapping it mid-roll ends the reveal. With reduced motion the finished card shows at once.
- **Lifts are entered as weight × reps**, like the 1-Rep Max calculator, with the same formula (Brzycki) and whole-number rounding.
  More than one rep is labelled "Est 1RM"; a true single is "1RM".
- **The weight ruler and rep stepper** (`dial.js`, Tony's approved "01D, option C", laid out as he drew it on 29 Dec 2026) is how they are entered. The ruler moves in 5 lb or 2.5 kg marks, from 10 lb / 2.5 kg to the record
  the What If stops at (`loads()` in `rank-tests.js`); reps are 1 to 12. `#value` and `#reps` are still in the form, hidden, as its record, so checking, converting, saving and ranking don't know the ruler exists.
  It opens on a suggestion, drawn dim, that doesn't count until it is moved or tapped, the way Height does. Setting the weight takes the reps shown beside it too; setting the reps doesn't take the weight. Tapping the big number types an exact weight, and a weight between two marks stays exactly as it was
  until the weight itself is moved. A thumb that scrolls the page from on top of it changes nothing. Closing the form without an answer forgets the set, or goes back to the one behind the result.
  Pressing the button too soon asks for everything missing in one note, sex included, which shortens as it is answered.
- **Saving.** The Save button presses the site's own save card (`BMAuth.saveResult()`). The page hands over its own
  result through `window.BMSaveSource`; rows are saved as `rank`, and the profile shows the latest under "Where you
  rank". It appears only while accounts are on; until then Share fills the row.
- **Privacy.** Entries stay in page memory. They are never in the address, title or analytics (which gets the calculator
  name `rank` only), and leave the browser only if the visitor saves or shares.
- **Rolling back.** Revert the commits that added it. Nothing else depends on it, and there are no database changes.

## Fiber Calculator

`/fiber-calculator/` gives a daily fiber target from calories (typed in, or estimated with Mifflin-St Jeor and one
activity level) and a ranked list of 40 high-fiber foods. It is built on the Protein page's shell and reuses the
site's components (sections, segmented buttons, weight stepper and unit tab, result hero, gauge, FAQ).

| File | What it does |
|---|---|
| `fiber-calculator/index.html` | The page: form, results, High Fiber Foods block, FAQ, head tags |
| `fiber-calculator/foods.csv` | The only copy of the food data (40 foods), with the USDA record or label behind each row |
| `assets/js/fiber-math.js` | Pure math, no DOM: targets, maintenance, unit conversion (`window.BloomFiber`, or `require` in Node) |
| `assets/js/fiber.js` | The form and results |
| `assets/js/fiber-foods.js` | The food list (loads `foods.csv` once; CSV parsing and ranking are exported for the tests) |
| `assets/js/tiny-trail.js`, `assets/css/tiny-trail.css` | Tiny's Trail, the activity picker in Estimate mode |
| `assets/css/fiber.css`, `assets/css/fiber-foods.css` | Page styles, every rule scoped to `body.fiber` |
| `assets/icons/fiber.svg`, `assets/img/og/fiber-calculator.png` | Apple tile/header icon and share image |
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
  fiber_g, fiber_g_per_100_cal, source, grams`). `source` is the food's FDC ID in USDA FoodData Central (SR Legacy) and
  `grams` the weight of the serving; four rows come from package labels instead. Calories are rounded to 1 and fiber to
  0.5 from the unrounded USDA values. Portions match so foods compare fairly: beans, peas and lentils 1/2 cup cooked,
  other vegetables 1 cup, nuts and seeds 1 oz, fruit 1 cup or 1 medium piece. The page shows the values as written and never recalculates them; it only drops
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
  with mode `off`, and until the Habits launch deploy www.bodymath.io sends `/habits/` to `/` (vercel.json). On the public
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

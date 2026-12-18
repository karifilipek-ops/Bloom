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

Browser tests use the pinned playwright devDependency: npm ci, then node tests/<suite>.browser.js.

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

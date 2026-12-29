# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

Phones are the main device. Most visits arrive from Instagram/TikTok or a Google search on a phone.

## Users

Two audiences that matter equally. Don't design for one at the other's expense:

- **Followers of @trainbloom.** They come from Tony's Instagram and TikTok reels, on a phone. They already trust him a bit and want their number fast.
- **Searchers.** They come from Google ("TDEE calculator", "how much protein do I need"), have never heard of Tony, and have to trust the site from scratch.

Both are trying to improve their body composition, health or progress. They come to get a number they can trust (calories, protein, 1RM, VO2 max and so on), understand what it means and know what to do next.

## Product Purpose

To be the most genuinely helpful and useful free set of tools for anyone trying to improve their body composition, health or progress.

The calculators are always free, and no sign-up is needed. Accounts are optional and only add saving and tracking.

## Positioning

Four things together that a generic calculator site (calculator.net, Legion and the like) can't truthfully copy:

1. **Built by Tony.** A real creator's site, written in his own first-person voice ("my calculator", "Built by Tony"). It is tied to reels that explain the science behind the numbers.
2. **Plain-English science.** Every number is explained simply and accurately, the way the reels explain it: what it is, why it matters, what to do next.
3. **Pixel-game world.** Tiny, the other pixel characters and the observatory profile room make the site feel like a game rather than a form.
4. **Better math.** Where a more accurate method exists, the site uses it: lean-mass-aware BMR when body fat is known, workout-hour tiles plus daily steps instead of vague activity labels, and named equations with citations.

## Operating Context

- Visitors usually arrive one-handed on a phone, from a reel, a link-in-bio or a search result. They want an answer within seconds.
- Every calculator page goes: inputs → result (answer first) → what the result means → "Next up" card to a related calculator → FAQ. The FAQ answers also feed search structured data, so the visible FAQ is what Google reads.
- Signed-in users can save results to their profile, see their character and track weight trends over time. Members who have Habits can also track their daily habits.
- Tony's reels are where people learn the ideas; the site is where they apply them to their own numbers.

## Capabilities and Constraints

**Live calculators (8):** Calorie (TDEE), Protein, Fiber, VO2 Max, One-Rep Max (with your strength level), Muscle Gain Potential, How Long to Diet, Where Do You Rank?. Their URLs match the old Wix site and must keep working. The Creatine calculator was retired on 2026-12-21: its URL redirects to the home page and the page is kept in `archive/creatine-calculator/`. The Strength Standards calculator joined the One-Rep Max page on 2026-12-23: its URL redirects there and the old page is kept in `archive/strength-standards-calculator/`.

**Optional account** (`ACCOUNTS_LIVE` in `assets/js/layout.js`). No calculator needs one:
- Sign in with Google or an email code, and saved results
- The profile, with a chosen character in the observatory room
- The Trending Weight Tracker, which also works without an account (weigh-ins then stay on the device)

**Built but held behind their own switch** (`PHOTOS_LIVE`): progress photos and body measurements.

**Built, rolled out by its mode: Habits** (`/habits/`; the app is named "Bodymath Habits", the member tab "Habits"). A habit tracker for signed-in members:
- Daily habits on chosen weekdays, either done/not done or an amount toward a daily target, and weekly goals (sessions per week, with "Pause this week"). A day can be skipped.
- XP and levels for habits done on their day, badges and lifetime stats on Progress, archiving a habit, and a CSV download of your habit data.
- "Today" is the account's own day, from its time zone. It can be added to the Home Screen.
- Who may use it is set in the database (`habit_config.mode`: off, testers, members or everyone). Production is installed with mode off, and until the Habits launch deploy www.bodymath.io sends `/habits/` to the home page. The steps are the "Habits rollout" section of `docs/launch-runbook.md`. It stays noindex.
- Push reminders are built but off (Track A). How to turn them on is in the README.

**Private preview:** Supplement Check (`/supplement-check/`). It shows what independent testing evidence exists for a supplement. It is unlinked and noindex until launch (`supplement-check/docs/launch.md`). Its wording is deliberately hedged: being tested doesn't mean safe, and having no listing doesn't mean untested. It says it isn't affiliated with any certifier. Keep that hedging.

**Unlinked:** the Workout tracker (`/workout-tracker/`), which saves on the device. Whether it is part of the public product is undecided.

**Stack:**
- Plain HTML, CSS and JS with no build step, on Vercel. The functions in `/api` are the only server code.
- Supabase stores accounts, saved results and Habits data.
- PostHog analytics goes through `/ingest`.
- `/lab/` holds test versions of the home page. `tools/` isn't deployed.

**Privacy commitments** (stated on `/privacy/`; must stay true):
- No cookies.
- Analytics never receives the numbers people enter or their results.
- Habit names and check-ins never go to analytics (analytics isn't loaded on `/habits/` or the other member pages).
- Data is never sold.
- Using a calculator never requires an account.

**Health:** the numbers are educational estimates, not medical advice. Existing safety notes stay, such as the warning about intakes below 1,200 calories, and no calorie target goes below BMR (Tony, Dec 23) and the advice to consult a registered dietitian or clinician.

**Terminology:**
- Calories: TDEE, BMR, NEAT, TEF, EAT, LBM (lean body mass).
- Page parts: "Next up:" (related-calculator card: that label and one button, nothing else), "Built by Tony" (footer credit).
- Habits: "Bodymath Habits" (the app's name), "Habits" (the member tab), Today, Progress, check-in, XP and levels, weekly goal.
- Supplement Check result levels: "Independently certified", "Independent lab report verified", "Previously certified", "Manufacturer claims testing", "No verified testing found", "Verification unavailable".

## Brand Commitments

**Names:**
- **Bodymath.io** is the product, live at www.bodymath.io.
- **Trainbloom** (@trainbloom on Instagram and TikTok) is Tony's creator brand behind it.
- **Bloom Training LLC** is only the legal entity.

**Tagline:** "the math your body runs on."

**Voice:** Tony, in the first person. Casual, direct and plain English, a little playful ("Pretty cool, huh?"), and accurate. Hedge claims honestly rather than overselling.

**Characters:**
- Tiny is the pixel mascot. All Tiny art and motion comes from the Tiny Animation Lab v1.1 in `tools/tiny/`; never redraw or reinterpret him.
- The existing per-calculator footer scenes (pixel Tony on the treadmill, the donuts, the deadlift and so on) stay as they are. Tiny is for new work.
- Oobi and the other profile characters live in `assets/room/` and `assets/js/characters.js`.

## Evidence on Hand

**Cited research is already on the pages**, in the FAQs and method explanations:
- Named equations: Katch-McArdle, Brzycki, the Rockport walk test, age-based max heart rate.
- Studies, for example Morton et al. 2018, a protein meta-analysis of 49 studies.

**Supplement Check sources:** the methodology page at `/supplement-check/methodology/` lists them (the NIH Dietary Supplement Label Database and the certifiers).

**Credentials, audience size and testimonials** all exist (confirmed by Tony), but the exact wording, numbers and quotes are not in the repo yet. Until Tony supplies them, don't write any credential, follower count, view count or testimonial. Never estimate or paraphrase them.

**Assets:**
- Share images: `assets/img/og/`
- Pixel art: `assets/img/*-me.png`, `assets/room/`, `tools/tiny/`
- Calculator icons: `assets/icons/`

## Product Principles

1. **Useful first.** The number, what it means and what to do next, quickly, on a phone. Nothing (sign-up, pop-ups, upsells) ever stands between a visitor and their result.
2. **Earn trust twice.** Write every page so that a follower and a cold Google visitor both trust it. Use real proof (sources, Tony's real credentials when supplied), never invented proof.
3. **Honest math.** Use the better method when it exists, name it and cite it. Say plainly where an estimate stops being reliable.
4. **Explain it like the reels.** Plain English in Tony's voice, without losing accuracy. Depth goes in expandable detail, not in the first read.
5. **Fun is part of the product.** The pixel world rewards using the tools, but it never slows down getting the answer.

## Accessibility & Inclusion

The target is WCAG 2.2 AA on every page. Patterns already in place that must keep working:
- Animations have reduced-motion fallbacks (typing, footer scenes, loader).
- Tap targets are 48px on phones for calculator controls. The few current exceptions are listed in DESIGN.md's Accessibility section.
- Tabs, toggles and results use labelled ARIA state and live regions.
- Explanations use plain language for a broad, non-specialist audience.

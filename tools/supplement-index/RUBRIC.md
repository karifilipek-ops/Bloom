# Supplement Research Index: grading rules (v1.4)

Status: method approved by Tony on 2026-12-23. Used for the 62 launch supplements, then for the 38 added in Dec 2026 (99 in `order.json`, since Protein Powder became three). Internal; `tools/` never deploys.
Replaces v0.2, which split "does it help" from "how sure are we" and confused readers.

## What a visitor sees
One row per claim: **claim name | grade | effect | studies**. Nothing else on the row except, when needed, who it applies to.
One scale, one color per grade. No "helps / doesn't help / studies disagree" groups.

| Grade | Plain meaning | Color |
|---|---|---|
| A | Many studies agree, and the effect is at least moderate | green |
| B | Good support, but the effect is smaller or less consistent | light green |
| C | Early, small or conflicting results | yellow |
| D | Barely studied, or studied and it doesn't work (the effect column says which) | grey |
| F | Makes this outcome worse | red |
| Safe / Likely Safe / Unclear / Caution / Harm | Safety rows only | green / light green / grey / orange / red |

Barely tested claims stay a D, not a question mark (Tony, 2026-12-23). The effect column says "Too little research".
The grade answers "how well does research support this claim?" It is about the claim, never the whole supplement.

## Claim names (hard rule, checked by validate.py)
- Names come from `claims.json`, spelled exactly. Need a new one? Propose it in `proposed_claims`; don't use it.
- The plain name of the outcome, 1 to 3 words, title case: "Blood Pressure", "Cognition", "Cancer Mortality".
- Never a direction ("Lower", "Better", "Fewer", "Preventing"), a group ("in older adults"), a dose, a bracket, "(lab)", or two things
  joined with "and", "&" or "/".
- One row per claim. Different results in different groups go inside the row, in `groups`.
- Same thing = same name on every supplement.

## How the grade is worked out
Record five inputs; `validate.py` works out the letter from them.
1. `effect`: `large` / `moderate` / `small` / `trivial` / `mixed` / `none` / `too_little_research`
   - Judge size by real-life meaning first (kg, mmHg, points on a scale against the smallest change that matters), then SMD
     (about 0.2 small, 0.5 moderate, 0.8 large). Use the main pooled result for the row's group.
   - `trivial`: real in the statistics but too small to matter to a person, in either direction (HDL up 1 or 2 mg/dL, LDL up 3).
   - `none`: studied (4+ trials, or one very large one) and it doesn't move. Also use `none` when about two thirds or more of the trials
     found nothing and there is no clear pooled benefit. The same goes when every pooled result shows
     no clear effect and at least half of the trials found nothing. If the main pooled number is clear but under the trivial line, the effect is
     `trivial` even when single trials disagree (same rule on every supplement). `mixed` is for a real split: good trials or reviews point different ways.
   - `too_little_research`: 0 to 3 trials with no clear answer (one very large trial is the exception).
   **Same cut-off on every supplement.** This table decides `small` against `trivial`. An average is `trivial` below the last column,
   `small` from there up to the middle column, and `moderate` once it clearly passes it. These are our house rules, taken from the reviews we cite
   where one states a value. Add a line here before grading a new shared outcome.
   | Outcome | Clearly noticeable | Trivial below |
   |---|---|---|
   | Muscle Soreness (0 to 10) | 1.4 (Lv 2020) | 0.7 |
   | Depression Symptoms (17-item scale) | 3 points (Eckert 2025, Appleton 2021) | 1.5 |
   | Fasting glucose, LDL, HDL (mg/dL) | house rule | 5 |
   | Triglycerides (mg/dL) | 30, house rule | 10 |
   | Inflammation, CRP (mg/L) | 0.65, what statins do (Xie 2024, PMID 38373008) | 0.3 |
   | Cold Duration (days, on a cold of about a week) | 1.5, house rule | 0.5 |
   | Bone Density (% better than placebo) | 3, house rule | 1 |
   | Homocysteine (µmol/L) | 3, house rule | 1 |
   | Uric Acid (mg/dL) | 1, house rule | 0.3 |
   | Heart Rate (beats a minute) | 10, house rule | 3 |
   | Blood Pressure, top number (mmHg) | 5, house rule | 2 |
   | Body Weight, Body Fat (kg) | 2, house rule | 1 |
   | Insulin Sensitivity (HOMA-IR score) | 1, house rule | 0.3 |
   | Muscle Mass (kg lean mass, alongside the standardized effect) | 1.5, house rule | 0.3 |
   | Endurance, time trials (%) | 2, house rule | 1 |
   | Erectile Function (points on the 25 to 30-point erection score) | 5, what men with moderate problems need to notice | 2, what men with mild problems need |
   | Anxiety, Hamilton scale (0 to 56) | 3, house rule, matched to the depression line | 1.5 |
   | Anxiety, sliding scale (0 to 100) | 10, house rule, matched to the pain line | 5 |
   | Sleep Duration (minutes a night) | 30, house rule | 15 |
   | Falling Asleep (minutes) | 10, house rule | 5 |
   | Sleep Quality (PSQI, 0 to 21) | 3, house rule | 1.5 |
   | Pain (0 to 100) | 10, house rule | 5 |
   | Testosterone (ng/dL, men) | 100, house rule | 50 |
   | Urinary Symptoms (prostate score, IPSS 0 to 35) | 3, the usual smallest change men notice | 1.5 |
   | Parkinson's Symptoms (MDS-UPDRS parts I to III, 0 to 236) | 6.7 points better or 5.2 worse, the clinically important changes used by the largest trial (NOPARK, PMID 42848371) | the same values |
   | Abdominal Pain, Bloating, Nausea when scored 0 to 100 | 10, same as Pain | 5 |
   | Nausea, Goiter, Low Blood Sugar when counted as people who had it | the "happen or don't" line below | |
   | Physical Function, WOMAC function (0 to 100) | 10, same as Pain; walking speed 0.1 m/s | 5; 0.05 m/s |
   | Metabolic Rate (extra calories a day) | 150, house rule | 50 |
   | Things that happen or don't (deaths, cancer, heart attacks, cataracts, broken bones, small babies) | 20% fewer, house rule | 5% fewer |
   | Anything reported only as a standardized effect | house rule, 0.5 | 0.2 |

   For things that happen or don't, use the relative change, only when its range is clear of no effect (otherwise it's `none`). Always give the visitor the
   real numbers too: how many per 1,000 people, over how many years.

   **Endurance has two kinds of test.** Lasting longer at a set pace (time to exhaustion) and finishing faster (time trials, races). Finishing faster is what a
   buyer cares about. If only time to exhaustion improves, the row is `mixed` with `low` consistency, on every supplement. Give both numbers.

2. `direction`: `improves` / `worsens` / `neutral`
3. `studies`: how many separate human randomized trials tested this exact claim. Always a number, never null, never the whole review's
   total. Take it from the newest good meta-analysis for this outcome; if none, count the trials yourself. Say which in `studies_basis`.
   For any hand count, list every counted trial in `counted_trials` ([{"pmid","who":"first author year","result":"benefit|none|worse|split"}]).
   A trial is a "benefit" only if the supplement group beat the comparison group. A before-to-after gain inside the supplement group alone is "none"
   (or "split" if another matching test did beat placebo). Trials with no placebo or control group aren't counted.
   A trial you can't open still counts if a review you did open gives its result against the comparison group. Mark it "(from a review)" in
   `counted_trials`. If the review only says it was "positive", or names it without a between-group result, leave it out and say so in `studies_basis`.
   A conference abstract counts the same way, if it gives that result. Use this for good news and bad news alike.
   If the count is a floor (worked out from comparisons, or only the trials we could confirm), set `studies_min: true`; the page then shows "57+".
   Count trials, not comparisons or treatment arms, and count each trial once. Count only trials of the supplement itself: mineral water
   isn't a magnesium pill, leucine isn't BCAAs.
   Exception, `pre-workout`: the product is the blend, so count multi-ingredient trials against placebo, and always report separately how the blend did
   against the same dose of caffeine alone. That comparison is the question buyers have.
4. `consistency`: `high` (nearly all point the same way, pooled interval clear of zero) / `moderate` (interval clear of zero, but trials
   vary a lot or a decent review disagrees) / `low`
   If one good pool lands over the trivial line and another lands under it, or it clears the line only in a subgroup, the effect can stay `small` but
   consistency is `low` (green tea, curcumin and L-carnitine on LDL).
5. `quality`: `good` / `some_concerns` / `serious_concerns` (use the authors' GRADE or risk-of-bias rating: high = good, moderate or
   low = some, very low = serious)

Letter:
- worsens -> F
- none, too_little_research, a trivial worsening, or a trivial benefit from fewer than 4 studies -> D (checked first)
- a trivial benefit from 4 or more studies -> C. The main pooled 95% range has to be clear of no effect; if it isn't, the effect is `none`, not `trivial`.
  (v1.4, 2026-12-29. Until then every trivial benefit was a D, the same letter as "does nothing". Tony caught it, and it made up most of the
  two-letter gaps with Examine.)
- mixed, or low consistency, or serious_concerns, or fewer than 4 studies -> C
- 10+ studies, high consistency, moderate or large effect -> A
- everything else -> B
You may move one letter with `grade_override` = a specific reason. Expect to use it rarely.

## The small line under a claim (`applies_to`): almost always null
Use it only when the claim makes no sense without a condition ("People with depression", "Women with PMS", "Pregnant people"), to say who a Safe
grade covers ("Healthy adults at usual doses"), or to stop a blood-test row reading as a health benefit. Never for who happened to be studied
("Mostly women past menopause", "Mostly tested in ..."): that goes inside the row, in `plain_english` or `groups`.

## Who the row is for
Grade the typical buyer: a generally healthy adult. If a claim only makes sense in a group (joint pain in rheumatoid arthritis, migraines),
name it in `applies_to`. If only a subgroup benefits, grade the general result and put the subgroup in `groups` with its own numbers.
When a benefit only holds in a special situation or group that isn't why people buy it, hold the claim at a C (Tony, 2026-12). Tony has since moved the two it was written for, melatonin for anxiety and zinc for diarrhea, to a B in the grade review.
The same rule holds zinc and probiotics at a C for blood glucose: it only works in people with high blood sugar, who don't buy them for that (berberine and psyllium are bought for it, and keep a B).
Not when a benefit has simply only been tested in one place: zinc for period pain stays a B (Tony, 2026-12-29), and the page says the trials were done where low zinc is more common.
Never let a result in deficient or ill people read as a result for everyone.
Blood Glucose, same rule on every supplement: when 4 or more trials pooled in people with diabetes or high blood sugar show a clear drop and people with
normal blood sugar see little or nothing, set `applies_to` to "People with high blood sugar", grade that group's result and count that group's
trials. The first two sentences must say people with normal blood sugar shouldn't expect a change, and that it doesn't replace medicine.

## Tony's corrections to creatine (2026-12-29)
Sent twice. A correction from Tony is applied, or Tony is told plainly that it wasn't and why. It is never answered with an explanation alone.
- Body Fat: C, small decrease (was D). Tony was right on the studies: five reviews show a small drop in body fat percentage, and the row had been graded on fat mass alone. Body fat percentage counts for this claim.
- Muscle Endurance: B, small increase (was C). The combined result is clear of zero and the trials vary, which is `moderate` consistency under the rules above.
- Power Output: A, large increase (was B, small). Tony's calls on 2026-12-29 and 2026-12-30, matched to Examine. Our own reviews put it nearer moderate (standardized 0.33 for jumps, 0.62 to 0.74 for bike power). Don't move it back in a later check.
- Depression Symptoms: A, moderate improvement (was C, small). Tony's call on 2026-12-30, matched to Examine's row (7 studies, 307 people), after hearing that our rules give a C. The study count stays our own 11, and the row says where the grade comes from and what the largest review found.
- Caffeine, 2026-12-30: Endurance and Alertness are an A, moderate (were B, small), matched to what search shows of Examine's aerobic exercise and attention rows. The size is Tony's call (our own reviews measure it as small), and the A follows from it. Don't move either back in a later check.
- Sixty-five more, 2026-12-30 ("Change all 50", then "Match those 10" and five more on the first five supplements): every known difference where both sites grade the same outcome now carries Examine's grade, and its effect where search showed one. `examine-matched.json` lists them, and a test holds them. Where `effect_seen` is false the size is ours. Study counts stay ours, and each row says the grade follows Examine's rating. Don't move any back in a later check.
- **The grade review, 2026-12-30.** Tony went through all 310 outcomes where our grade or effect size differed from Examine's (read from their own export, not search previews) and answered each one: 151 changed, 159 kept. `grade-review.json` holds every answer and a test checks all 310, so don't move any of them in a later check, up or down, whatever the letter rules give. It replaces anything above it that says otherwise: creatine Body Fat is now a B, zinc for diarrhea a B, melatonin for anxiety a B with mixed results, and 12 of the sixty-five moved again (that list is updated to match). Tony set four in their own words: ashwagandha Memory B, magnesium Migraines B, creatine Sleep Deprivation A, creatine Cognition C but a small improvement and never "Studies disagree". Study counts stay ours, and where our own studies are weaker the row says so.
- Two that Tony chose not to match, 2026-12-30: BCAAs Endurance stays a D (Examine: B) and Vitamin D Period Pain stays a B (Examine: C).
- When Tony shows or quotes an Examine grade and asks for a match, apply it.
- Sleep Deprivation: a row of its own, at Tony's request, so the Cognition row doesn't hide the sleep-loss trials.

## The 38 added on 2026-12-31 (`expansion-order.json`, brief in `EXPANSION.md`)
- Protein Powder was split into Whey, Casein and Plant-Based Protein. Its research stays in `retired/` and is no longer built; its web address leads to the three.
- The same rules, unchanged. New outcomes got the cut-offs above before any grading.
- Blood markers a product is sold on (NAD+, DHT, folate, iodine or selenium levels) are rows of their own with `applies_to` saying it's a blood test. They never lift another row's grade.
- **The grade review of the 38, 2026-12-31.** Tony answered every outcome where our grade or size differed from Examine's or from the old Protein Powder page, and approved the rest: 124 changed, 69 kept. `grade-review-38.json` holds every answer and a test checks them, so don't move any in a later check, whatever the letter rules give. Study counts stay ours, and where our own studies are weaker the row says so.
- On ten supplements Tony also asked for "Studies disagree" to become a small change in the helpful direction, on every outcome not answered one by one (16 rows, in the same file). It doesn't cover safety rows: acne on whey stays a caution. An outcome answered one by one as "Studies disagree" stays that way.
- Lemon balm Alertness is an F for a small decrease, at big doses. The review page showed it as "small increase" by mistake.
- Casein Body Fat is a B at Tony's choice, from the milk proteins taken together. Casein alone shows almost nothing, and the row says so.

## Safety rows (`type: safety`)
The studies number counts controlled trials that checked for the harm, never case reports, record studies or lab tests. If there are none it is 0, which the page shows as a
dash. Say how many case reports there are in `grade_reason` and `studies_basis`.

Real worries people have or that trials measured (kidneys, heart rhythm, hair loss, stomach). Grades are words:
- `Safe`: 4+ trials at usual doses in healthy people, and no sign of real harm. Effect column: "No harm found". Always add who it covers, and
  what isn't known (long-term, existing disease) in `groups` or `plain_english`. A harmless test quirk (creatinine on creatine) is not harm.
- `Caution`: harm at high doses, in some people, or a signal not yet settled. The effect column says what.
- `Harm`: harm at usual doses in ordinary users.
- A harm carried over from a main ingredient (sleep loss from the caffeine in a pre-workout), when no trial tested the whole product: `Caution`, 0 studies,
  and the row says plainly that the proof comes from that ingredient.
- Anxiety: when a supplement raises it, it's a safety row on every page (caffeine, yohimbine), with the dose in the label. When it's sold to lower it, it's a letter.
- A harm that shows up only above the usual dose is a `Caution` safety row with the dose in the label ("Raises LDL at 6 g a day"), never an F.
  F is for making things worse at the dose people actually take. This applies to blood markers too (betaine and LDL).
- `Likely Safe`: 1 to 3 trials measured it directly and none found harm (hair loss on creatine). Label says what was seen: "No hair loss seen".
  Say inside the row how short or small the research is. Not for a worry with case reports of real harm: that is `Caution`.
- `Unclear`: nobody has measured it directly, or the few results conflict. Never orange: missing research isn't a warning.
- `Caution` is for real concerns only. Mild nuisances (upset stomach, fishy taste, loose stools) go in `safety.side_effects`, not a row.

## Not rows
Body Weight is a row only when people take the supplement to lose weight. Weight gained as muscle or water goes inside Muscle Mass.
Lab mechanisms nobody buys a supplement for (muscle protein synthesis) go inside the related claim. Medical uses in serious illness
(BCAAs in liver disease) are left out, unless a buyer needs a warning: that goes in `safety.talk_to_clinician_first`.
Lean mass and muscle size are one row, "Muscle Mass"; explain water weight inside when it matters, and grade the row as a whole.

## Evidence rules
1. Only cite sources you opened in this run through a tool. Record `read`: `abstract` or `full_text`. Never cite from memory.
2. Copy PMID, DOI, title, year and numbers from the tool result. `finding_quote` is verbatim, 40 words or fewer, and about THIS claim.
3. Prefer the newest good meta-analysis of randomized trials, plus the strongest evidence against your grade. Search for it on purpose.
4. Check cited DOIs with Scite `verify_papers`. Never use retracted papers; note corrections.
5. Note industry funding where stated. Null means not seen, never "none".
6. A number belongs to the group and comparison it came from. Don't attach a whole-review number to one claim.
7. Don't know = say so. Invented precision is the worst failure.
8. Don't look at Examine.com while researching. Comparison is the fresh-eyes reviewer's job, so the two stay independent.

## Coverage
Do every claim listed for the supplement in `claims.json` (`supplements`), then add any other claim from the vocabulary with real trial
data that a buyer would look for. If a listed claim truly has no trials, keep the row as D / too_little_research with `studies: 0`.
If a claim has no trials and few buyers would look for it, propose dropping it in your report instead of padding the page.

## Writing
`plain_english`: 2 to 4 short sentences to a smart friend. Casual, direct, hedged honestly. No em dashes, no hype, no jargon without
a plain gloss. Say what the number means in real life. Education, not medical advice; no disease-treatment promises.

## What the page shows
The rows, then Forms, Myths, Dose and safety. No "Reel fuel", "Medical uses" or "Still unsure" sections (Tony, 2026-12-23). `unsure` stays in the data
file as our own to-do list before anything goes public, so keep it honest.

## Review order (every supplement, no exceptions)
1. A researcher writes the file. 2. A separate reviewer who has not worked on it re-opens the studies, grades it blind, reads the page as a visitor,
compares it with what search shows of Examine's public results, and writes `reviews/<slug>.json`. 3. The researcher fixes each finding or disputes it with
evidence. 4. The lead settles disputes and runs `compare.py`, which lines up the same claim across supplements. Only then is it done.
A new gap with Examine is first checked against the studies, then listed for Tony, who decides whether to match it (2026-12-30). Never leave one unmentioned.

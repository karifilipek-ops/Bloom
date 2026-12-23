# Supplement Research Index: grading rules (pilot v0.2)

Status: PILOT, not approved by Tony. Internal research. Nothing here is published (`tools/` never deploys).

## The core idea: two separate answers
Each benefit gets a **verdict** (what the research shows) and an **evidence grade** (how sure we can be).
They are independent. "BCAAs don't add muscle if you already eat enough protein" can have a high grade:
the grade means "we know", never "it works".

### Verdict (one per outcome)
- `works`: consistent benefit people would notice or care about
- `probably_helps`: leans positive, with real limits (small effect, narrower group, weaker trials)
- `mixed`: good-faith trials disagree, or the effect vanishes in the better ones
- `probably_no_effect`: leans null
- `no_effect`: consistent, adequately sized null results
- `possible_harm`: evidence leans toward harm
- `unknown`: too little human research to lean either way

Safety questions (`kind: safety`) use their own verdicts, so good news never reads as a failure:
`no_harm_seen` / `possible_harm` / `harm` / `unclear`. "No harm seen" is not "proven safe".

### Kind (what sort of result this is)
- `felt`: something a person could notice or that matters to their life (strength, soreness, fractures, living longer)
- `lab_marker`: a number from a test (muscle protein synthesis, blood level, triglycerides, blood pressure). It can be
  certain and still not mean a felt benefit. Say so in `plain_english`. Lab markers never headline a supplement.
- `safety`: a harm question

### Evidence grade (certainty only)
- **A**: a systematic review/meta-analysis (or very large trials) with roughly 10+ RCTs or 1,000+ people, broadly
  consistent, and no serious bias problem that could flip the answer. Consistent with GRADE high/moderate.
- **B**: meta-analysis of several RCTs (about 4+) or 2+ solid independent RCTs, mostly consistent, with a real
  limitation (small trials, heterogeneity, narrow population, some bias).
- **C**: a few small or short RCTs, or a larger set that conflicts or is badly biased. The answer could change.
- **D**: one small trial, or only observational, animal or mechanistic evidence.
Tie-breakers (added in v0.2):
- **The authors' own GRADE rating is the starting point when reported:** high = A, moderate = B, low = C, very low = C or D.
  Going one step higher needs a stated reason; never go two.
- **Count the trials behind this exact claim,** not the whole review, and remember that overlapping meta-analyses reuse
  the same trials. Ten reviews of the same 15 small trials are 15 small trials.
- **The grade covers the claim exactly as worded.** If part of it is solid and part is shaky, split it.
- **Lean mass is not muscle.** Whole-body lean/fat-free mass and directly measured muscle size are separate outcomes.
- **Null subgroup or wide interval = not enough data,** not proof of no effect. C at best.
- **When good meta-analyses conflict,** verdict `mixed`, grade C, unless a clear quality difference settles it.
- **Trials of a different ingredient** (leucine alone for BCAAs) are supporting context. They can't set the grade.
- **Suspicious positives** (inconsistent numbers, no dropouts, undeclared sponsor) go in `counter_evidence`, with the reason.
- **One very large, well-run trial** can earn a B on its own.
Guides, not a calculator: when a grade departs from the counts, say why in `grade_reason`. If the paper's own GRADE
rating is reported, quote it; do not grade more than one level above it without a stated reason.
Observational links never earn above D for "taking it causes X" (rare exception: explain).

### Effect size (benefit actually seen, in the named group)
`none` / `small` / `moderate` / `large` / `unclear`. Use the pooled number (SMD about 0.2 / 0.5 / 0.8, or absolute
units: kg, %, mmHg, minutes) and always record the number with its confidence interval. Judge practical size over the
SMD when they disagree, and say so. Real-world units (kg, points on a scale, minutes) always win over the SMD. Relative-risk claims need the absolute difference too where reported.

### Who it's for
Every outcome names its population: healthy, trained, untrained, older, deficient/low intake, or a named condition.
Every outcome also names its comparator (`placebo`, `no supplement`, `more protein`...).
Never let a result in deficient or ill people read as a result for everyone. Split the outcome if they differ.

## Evidence rules
1. Every outcome needs 1 to 4 key sources you actually opened in this run through a tool (abstract at minimum; full
   text when free and it matters). Record `read`: `abstract` or `full_text`. Never cite from memory.
2. Copy PMID, DOI, title, year and numbers from the tool result. `finding_quote` is verbatim, under 40 words.
3. Prefer the newest good meta-analysis, plus the strongest evidence AGAINST your verdict. Look for it on purpose
   (search "no effect", null trials, critiques). Record it in `counter_evidence`, or say none was found.
4. Check every cited DOI with Scite `verify_papers`. Never use retracted papers; note corrections and concerns.
5. Note industry funding / conflicts where the abstract or text states them. Don't guess.
6. Don't know = say so. Null, "unclear" and "not reported" are good answers. Invented precision is the worst failure.

## Outcomes to cover
6 to 14 per supplement (split by population before merging): the reasons people actually buy it (including popular claims that turn out weak), gym,
body composition and health. Include at least one popular claim that the evidence does not support, if one exists.

## Myths
Each myth gets an evidence grade too: how sure we are of the `reality` line.

## Safety
Each major safety worry that has trial data is a graded outcome (`kind: safety`), not only a note.
Upper limit (with authority), common side effects, medication interactions, who should talk to a clinician first.
Sourced like everything else. Education, not medical advice. No disease-treatment claims in reader copy.

## Writing
`plain_english` is for a smart friend with no science background: short, casual, direct, accurate, hedged honestly.
No em dashes. No hype. Say what the number means in real life.

# Recount (for the first 13 pages, which were counted before the "must beat the comparison group" rule)
Read `RUBRIC.md` (the counting rules under "studies", and the letter rules) and `SCHEMA.md` first. You are new to this page: don't assume the counts are right.

For every hand-counted letter or safety row on your page:
1. List every counted trial in `counted_trials` as {"pmid","who":"First author year","result":"benefit|none|worse|split"}.
   Open each one (PubMed abstract at least, full text when free), or a review you opened that gives its result against the comparison group.
   Mark those "(from a review)" in `who`.
2. A "benefit" needs the supplement group to beat the comparison group. A before-to-after gain in the supplement group alone is "none", or "split" if another
   matching test did beat placebo. Drop trials with no placebo or control group, trials of mixes, and retracted papers. Count each trial once.
3. If the count comes from a review's own trial table and the table gives each trial's result, use that. If it doesn't, keep the review's count, open the trials
   you can, and say plainly in `studies_basis` which part you confirmed. Never guess a result.
4. If the list is a floor, set `studies_min: true`.
5. Search PubMed once per row for trials the page missed, good news and bad news alike.
6. Re-apply the rubric: effect, consistency, quality, letter. Let the letter fall where the rules put it. Say so if you think the rule gives a wrong answer.
7. Fix every sentence the new numbers touch: `plain_english`, `real_life`, `grade_reason`, `effect_number`, `studies_basis`, `groups`, myths, `one_liner`, `unsure`,
   and the matching item in `reviews/<slug>.json` under `examine`, which shows on the page (`our_grade` must match the data).
Write the way the page is written: short, plain sentences for someone who isn't a scientist. No new claims, no new rows, no renamed rows.
Then run `python3 us_spelling.py <slug>`, `python3 validate.py <slug>` (must print OK) and `python3 visitor.py <slug>`, and read the page once as a visitor.
Never fetch or search inside examine.com. Don't run any git commands. Put scratch files in your own new subfolder of the scratchpad. Don't edit other pages.
Scite's daily limit is used up until 2026-12-24 UTC; use OpenAlex `resolve_references` to check for retractions.
Report in under 200 words: each row's old and new count and tally, letters that moved and why, trials added or dropped, and anything you couldn't open.

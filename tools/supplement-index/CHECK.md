# Pre-launch research check (one supplement at a time)
The research is written and reviewed. This is the last look before the public sees it. The job is to find what is **wrong or would change**, not to rewrite.
Read first: `RUBRIC.md` (the grading rules; they win every argument), `SCHEMA.md`, `data/<slug>.json`, and this supplement's lines in `TODO.md`.

## Checker (step 1). You change nothing in `data/`; you write `checks/<slug>.json`
1. **Retracted trials inside the reviews.** Run `python3 -I retractions.py <rw.csv> <slug>`. Keep only human trials of this supplement for an outcome on our page.
   Then ask PubMed too, because that file misses some notices (it missed a zinc trial): `<supplement>[tiab] AND (hasretractionin OR hasexpressionofconcernin) AND humans[mh]`.
   Our own sources have already been compared with both (2026-12-29): the only warned one is a probiotics safety trial, PMID 18279948.
   For each, find out whether a review (or a hand count, see `counted_trials`) behind one of our rows includes it. If it does: does the number, count or grade
   still hold without it (a sensitivity analysis, a small share of the weight, a newer review without it)? Papers under an expression of concern count too.
2. **The study that decides each grade, read in full.** For each row find the one or two sources its effect, number and count rest on. If they were read
   only as an abstract, try to open the full paper, hardest for A, B and Caution rows and any row an `unsure` or `TODO.md` line calls close. Check: the number and
   its range, how many trials, who was in them, against what comparison, and the authors' own certainty rating. For a D or a C that the full paper
   couldn't plausibly move, say so in a few words and move on.
3. **Every `unsure` line and every `TODO.md` line for this supplement.** Settle it if you can. Then sort it: `settled` (say how), `accept` (a judgement call or a limit that
   can't be removed, and the page is honest without it), or `matters` (still open and could change a grade, a number or a warning a visitor sees).
   Lines saying a Scite check is pending are `settled`: every source was compared with the whole Retraction Watch database on 2026-12-29.
4. **Newer evidence, one quick look.** One or two PubMed searches for a 2026 meta-analysis or large trial on the A and B rows only. Report it if it would change something.

**Where to open papers, in this order:** PubMed tools (`convert_article_ids`, then `get_full_text_article` for anything in PMC); OpenAlex `get_work` for a free copy's link, then WebFetch;
Scite `read_fulltext`. Don't use Consensus (its monthly allowance is nearly half gone) and don't use Scite `verify_papers`. If a site refuses, don't retry it: list the page under `blocked`. Never cite from memory.
Work from what a tool showed you, and copy a verbatim quote of 40 words or fewer for anything you want changed.

`checks/<slug>.json`:
{"slug","checked":"2026-12-29",
 "retracted":[{"pmid","who","in":"which review or count, or 'none of ours'","effect_on_us":"..."}],
 "opened":[{"pmid","doi","how":"full_text|abstract","for":"claim","confirms":true|false,"note":"short"}],
 "changes":[{"id":"c1","where":"rows/<id>/<field> (or safety/upper_limit, myths/2/reality ...)","now":"what it says","should_be":"exact new value or text","why":"...","kind":"grade|number|count|warning|wording|source","evidence":[{"pmid","doi","quote"}]}],
 "unsure":[{"line":"first 80 characters","verdict":"settled|accept|matters","note":"how, or what would settle it"}],
 "blocked":[{"url","would_settle":"...","matters":true|false}],
 "grades":"one line per grade you think is wrong, from and to, or 'all hold'"}
Propose a change only when a visitor would be told something wrong, unsafe or unsupported without it. No style edits. If all is well, `changes` is [] and that is a good result.

## Second reader (step 2). You didn't do step 1, and you don't take its word
1. For every proposed change, open the evidence yourself through a tool. Decide `confirmed`, `partly` or `refused`, going by the study and `RUBRIC.md`. Default to `refused` when the
   evidence doesn't clearly show it.
2. Apply what holds to `data/<slug>.json`, and only that. If a grade, number or count moves, work the letter out from the rubric again and make every sentence that mentions it agree: `plain_english`,
   `grade_reason`, `real_life`, `studies_basis`, `groups`, myths, `one_liner`. Follow the Writing rules. Tony's own overrides (`grade_override` naming Tony) and his page preferences stay.
   Look at the same claim on other supplements (`python3 compare.py "<Claim>"`) so the same result gets the same grade.
3. In `unsure`, take out lines that are settled and keep the rest. Add the sources you opened. Set `updated` to 2026-12-29.
4. Add to the check file `"decisions":[{"id","verdict","why","evidence_pmids"}]`. `python3 validate.py <slug>` must say OK, and `python3 visitor.py <slug>` must read cleanly.
Touch only this supplement's two files. No git, no other supplement, nothing outside this folder.

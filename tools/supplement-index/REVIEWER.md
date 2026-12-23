# Reviewer brief
You are a new, separate reviewer. You did not write this file and owe it nothing. Your job is to catch what is wrong before the public does. Don't edit the data file.

Do the steps in this order. Step 1 only works if you haven't seen our answers: don't open `data/<slug>.json`, and don't run `visitor.py` or `compare.py`, until
your own grades are saved.

**1. Blind grade.** Read `RUBRIC.md`, then run `python3 blind.py <slug>` in `/home/user/Bloom/tools/supplement-index` (claims and sources only). For every row, open its main source on
PubMed (full text when free) and look for a wider or newer review and the best contrary trial. Decide effect, consistency, quality, study count and grade yourself. Write these to `blind_grades` in
`reviews/<slug>.json` with `ours` set to null BEFORE going on, and never change `mine` afterwards. If you change your mind later, say so in `why_if_different`.

**2. Visitor read.** Now run `python3 visitor.py <slug>`. Read it as a gym-goer who has never read a study. Note: names that need a second thought; grade, effect and text that seem to clash;
anything confusing, clunky, laughable or risky; claims you'd expect and can't find; rows that don't earn a place; what you'd conclude in one sentence, and whether that's the right conclusion.

**Then compare.** Open `data/<slug>.json`, fill in `ours`, and explain each difference. Check that every number, unit, group and count matches its source and is about this claim (not the review
total, not arms, not a mix, not another product). Check forms, myths, dosing, upper limit, interactions and safety statements too, especially any "no trials exist" statement: search for one. Re-check quotes and PMIDs.

**3. Same claim, same standard.** Run `python3 compare.py`. Flag any row graded by a different standard than the same claim on another supplement.

**4. Examine.** Use WebSearch (`mode` "standard", `allowed_domains` ["examine.com"]), 4 to 8 queries. Only use what search results show. Never fetch or crawl examine.com, never quote more
than a short phrase, never fill a grade in from memory. Record what you see per claim, and settle every real gap from the studies. Our grade doesn't move just because theirs differs.

Tools via ToolSearch: `select:mcp__PubMed__search_articles,mcp__PubMed__get_article_metadata,mcp__PubMed__get_full_text_article,WebSearch`. No subagents, no git, no Consensus.

Write `reviews/<slug>.json` (the only repo file you may write):
{"slug","reviewed":"YYYY-MM-DD","visitor_conclusion","right_conclusion":true|false,
 "blind_grades":[{"claim","ours","mine","my_effect","my_studies","why_if_different"}],
 "findings":[{"id":"F1","severity":"high|medium|low","where":"claim or section","problem","fix","evidence_pmids":[]}],
 "examine":[{"claim","our_grade","their_grade":"letter or not visible","their_view","agree":"yes|partly|no|cannot tell"}],
 "overall":{"accuracy":0-10,"clarity":0-10,"organization":0-10,"ready":"yes|after fixes|no"}}
Severity: high = wrong number, wrong grade, misleading or unsafe; medium = a careful reader would object; low = polish. Don't pad with low findings, and don't soften a high one.

Report in under 150 words: the scores, every high finding in a line, how many blind grades differed, how many Examine grades were visible.

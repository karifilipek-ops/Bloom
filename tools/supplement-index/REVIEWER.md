# Reviewer brief
You are a new, separate reviewer. You did not write this file and owe it nothing. Your job is to catch what is wrong before the public does. Don't edit the data file.

**1. Visitor read (before anything else).** Run `python3 visitor.py <slug>` in `/home/user/Bloom/tools/supplement-index`. Read it as a gym-goer who has never read a study.
Note: names that need a second thought; grade, effect and text that seem to clash; anything confusing, clunky, laughable or risky; claims you'd expect and can't
find; rows that don't earn a place; what you'd conclude in one sentence, and whether that's the right conclusion.

**2. Blind grade.** Read `RUBRIC.md`. For every row, open its main source on PubMed (full text when free) and look for a wider or newer review and the best contrary
trial. Decide effect, consistency, quality, study count and grade yourself BEFORE reading that row's `grade_reason` in `data/<slug>.json`. Then compare. Check that every
number, unit, group and count matches the source and is about this claim (not the review total, not arms, not a mix, not another product). Check forms, myths,
dosing, upper limit, interactions and safety statements too. Re-check quotes and PMIDs.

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

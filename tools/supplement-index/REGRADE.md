# Blind re-grade (only for beetroot, beta-alanine, hmb, citrulline, protein-powder)
Their first reviewers saw our grades before grading. You must not. Don't open `data/`, `reviews/`, or `RESEARCHER.md`, don't run `visitor.py`, `compare.py` or `validate.py`, and don't read git
history, until your grades are saved.
1. Read `RUBRIC.md`. Run `python3 blind.py <slug>` in `/home/user/Bloom/tools/supplement-index`.
2. For every row, open the main sources on PubMed (full text when free), look once for a wider or newer review and the best contrary trial, and decide effect, direction, consistency, quality,
   study count and grade.
3. Save `reviews/<slug>.blind.json`: {"slug","grades":[{"claim","effect","direction","consistency","quality","studies","grade","why","pmids":[]}]}. It's final once saved.
4. Only then open `data/<slug>.json` and add to the same file "differences":[{"claim","ours","mine","who_is_right":"ours|mine|unsure","why","pmids":[]}] for every differing letter, and every
   study count that differs by more than about a fifth.
Tools via ToolSearch: `select:mcp__PubMed__search_articles,mcp__PubMed__get_article_metadata,mcp__PubMed__get_full_text_article`. No subagents, no git, no Consensus, no Examine. Write no other repo file.
Report in under 120 words: how many letters differed, and each difference with who you think is right and why.

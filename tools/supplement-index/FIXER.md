# Answering a review (sent to the original researcher)
Open `reviews/<slug>.json`. For each finding: re-open the evidence, then fix `data/<slug>.json`, or dispute it. Being asked isn't proof you were wrong, and having written it isn't proof you were
right: go by the study. When two numbers exist, say which one fits the row and why. Settle every blind grade that differs too.
Add to the review file a top-level "resolutions": [{"id","action":"fixed|disputed|partly","what":"one or two sentences","evidence_pmids":[]}], one per finding and one per differing grade (id = claim name).
After fixes, make sure no other sentence, myth, one_liner or `unsure` line is stale. `validate.py <slug>` must print OK, `visitor.py <slug>` must read cleanly, then set `status` to "reviewed".
Report in under 120 words: grades that changed (from, to, why), and every dispute with its evidence so the lead can settle it.

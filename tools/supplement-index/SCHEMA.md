# data/<slug>.json (valid JSON, UTF-8)
{
 "slug","name","updated":"2026-12-23","status":"pilot",
 "one_liner": "one sentence answer: who it's worth it for and why",
 "worth_it_for": [..], "skip_it_if": [..],
 "outcomes": [{
   "id","outcome":"short benefit name, e.g. Strength","kind":"felt|lab_marker|safety","population","comparator",
   "verdict","evidence_grade":"A|B|C|D","grade_reason",
   "effect_size","effect_number":"pooled number + CI + units, or null","absolute_meaning":"what that is in real life, or null",
   "trials": int|null, "participants": int|null,   // from the main meta-analysis, null if not reported
   "dose_studied","duration_studied",
   "plain_english",
   "sources":[{"pmid","doi","title","first_author","year","journal","type":"meta-analysis|systematic review|RCT|umbrella review|guideline|observational|other","read","finding_quote","funding_or_coi":null|string}],
   "counter_evidence":"text naming source(s), or 'none found after searching: <queries>'",
   "counter_sources":[same shape as sources]
 }],
 "dosing":{"typical","loading_or_timing","with_food","sources":[..]},
 "forms":[{"form","what_we_know","evidence_grade":"A|B|C|D","sources":[..]}],
 "safety":{"upper_limit","side_effects","interactions","talk_to_clinician_first","sources":[..]},
 "myths":[{"claim","reality","evidence_grade","sources":[..]}],
 "surprises":[{"finding","why_it_is_surprising","hook_angle","sources":[..]}],   // 3 to 5, reel fuel
 "unsure":["things you could not settle or that Tony should judge"],
 "search_log":[{"tool","query","results"}]
}

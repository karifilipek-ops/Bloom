# data/<slug>.json (v1.3, valid JSON, UTF-8, indent 1)
{
 "slug","name","updated":"2026-12-23","rubric":"1.3","status":"draft|reviewed",
 "one_liner":"one plain sentence: who it's worth it for and why",
 "rows":[{
   "id":"kebab-case","claim":"exact name from claims.json","type":"benefit|safety",
   "applies_to":"short group, or null for generally healthy adults",
   "effect":"large|moderate|small|trivial|mixed|none|too_little_research",
   "direction":"improves|worsens|neutral",
   "studies":int,"studies_basis":"which meta-analysis or how counted","counted_trials":[{"pmid","who","result"}] (hand counts only, else omit),"participants":int|null,
   "studies_min":true (optional: the count is a floor, so the page shows "57+"),
   "consistency":"high|moderate|low","quality":"good|some_concerns|serious_concerns",
   "grade":"A|B|C|D|F  (safety rows: Safe|Likely Safe|Unclear|Caution|Harm)","grade_override":null|"reason","grade_reason":"one or two sentences",
   "safety_label": null | "safety rows only, max 30 characters, e.g. 'No harm found', 'Raises risk at high doses'",
   "effect_number":"pooled number + CI + units","real_life":"what that means in real life, or null",
   "groups":[{"group":"e.g. Adults over 60","finding":"one plain sentence with the number"}],
   "dose","duration","plain_english",
   "sources":[{"pmid","doi","title","first_author","year","journal","type":"meta-analysis|systematic review|RCT|umbrella review|guideline|observational|other","read","finding_quote","funding_or_coi":null|string}],
   "counter_evidence":"text, or 'none found after searching: <queries>'","counter_sources":[same shape]
 }],
 "dosing":{"typical","timing","with_food","sources":[..]},
 "forms":[{"form","what_we_know","sources":[..]}],
 "safety":{"upper_limit","side_effects","interactions","talk_to_clinician_first","sources":[..]},
 "myths":[{"claim","reality","sources":[..]}],
 "proposed_claims":[{"name","why"}],
 "unsure":["things you could not settle"],
 "search_log":[{"tool","query","results"}]
}

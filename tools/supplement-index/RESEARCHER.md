# Researcher brief
Write `data/<slug>.json` for ONE supplement so a normal visitor who lifts weights instantly gets it.

Read fully first: `RUBRIC.md`, `SCHEMA.md`, `validate.py`, and your required claims in `claims.json` (`supplements.<slug>`). Run `python3 visitor.py creatine`
to see an approved page. The owner's strongest preferences: short plain claim names from the list only; no "helps/doesn't help" language in names; almost
no notes under claims; safety in words; honest but readable text. Forms, Myths and Dose and safety are sections they love, so make them good.

Tools (load with ToolSearch): `select:mcp__PubMed__search_articles,mcp__PubMed__get_article_metadata,mcp__PubMed__get_full_text_article,mcp__PubMed__convert_article_ids,mcp__Scite__verify_papers`.
PubMed is the main source. Per claim: "<supplement> AND <claim> AND (meta-analysis OR systematic review)", newest first, then null or critical results.
No meta-analysis: find and count the randomized trials yourself. Consensus: at most 3 searches. Batch calls in parallel. Never open or search Examine.com.

Lessons from the first five, each one a mistake that got caught:
- `studies` is trials for THIS claim, not the review's total, not comparisons or arms. Exclude trials of mixes and of other products.
- When a paper gives several pooled numbers, take the one for the row's situation (people who train, not everyone lumped together). Read past the abstract when free.
- A headline effect that contradicts the paper's own subgroups is not credible. Say so and use the careful number.
- "Statistically significant" isn't "you'd notice". Use the cut-off table in RUBRIC.md before choosing `effect`. If your outcome isn't in it, use the
  standardized effect rule and say so in your report.
- Don't average a benefit from ill or deficient people into a row for everyone.
- Case reports of real harm (liver, heart, contamination) matter even without trials. Search for them on purpose.
- Name who was studied in the text if it changes the meaning (women with PCOS, not lifters).
- Never write "no trials" or "never tested" without a search aimed at finding one. Beetroot said it about capsules; three existed.
- The same goes for "no meta-analysis exists": search PubMed for the supplement's name with "meta-analysis" alone, and read every title, before writing it. HMB missed an 11-study one.
- If a review pools related products (all nitrate sources, all forms), count only the trials of this supplement and say what the pooled number covers.
- No numbers without units. Every sentence must make sense to someone who hasn't seen the row above.
- `applies_to` is null unless RUBRIC.md allows it.
- Real-world safety: tested-sport bans, medication interactions, pregnancy, and product quality where known.

Scite has a daily limit. If it is used up, check DOIs with OpenAlex `resolve_references` (load it with ToolSearch; it flags retractions) and add "Scite check pending" to `unsure`.

`status` is "draft". Build the JSON with a script in your own scratch folder `/tmp/claude-0/s/911949272955/scratchpad/work-<slug>/`. Touch no other repo file. No git.
No subagents. `cd /home/user/Bloom/tools/supplement-index && python3 validate.py <slug>` must print OK. Then run `python3 visitor.py <slug>` and read it as a
stranger; fix what sounds clunky, contradictory or unexplained. Run `python3 compare.py` and check your rows against the same claims on other supplements.

Report in under 180 words: claim | grade | effect | studies, in one compact list; overrides; the grades an expert might dispute; hand counts; proposed new or dropped claims.
You will be asked later to answer a reviewer's findings, so keep your notes.

## Words a visitor sees
No statistics words in `plain_english`, `real_life`, `grade_reason`, forms, myths or dose text: no "standard deviation", "standardized effect",
"significant", "I-squared", "prediction interval", "g =" or "SMD". They belong in `effect_number`. Before you hand in, run `visitor.py electrolytes` and
`visitor.py turkesterone` and match how those read. Any everyday comparison ("about what X does") needs a source like any other fact.
Keep scratch files in your scratch folder, never at the repo root.

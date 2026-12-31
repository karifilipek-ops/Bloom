# Unslop audit, December 2026

A second design opinion, made with the optional `unslop` skill. Eleven changes and three bigger ideas.

**Tony's pick, 31 December 2026:** 02B, 04, 05, 07, 08A, 09, 10, 11 and X3, built on the branch `claude/nice-bell-ou6wli`. He said no to 01 ("No, do not use 01") and left 03, 06, X1 and X2. Three were changed from the preview by his notes, so the files in `changes/` are no longer what the site has: 02 shows the study count under the name and one overall grade; 05 leads with BMR, NEAT, TEF and EAT, with plain numbers and one purple; 11 is a bold heading. X3 got more room above "Coming soon".
 This folder is never deployed (`.vercelignore`).

- `ASSESSMENT.md`: the independent assessment, committed before the Impeccable audit in `tools/design/audit/` was opened. Its item 12 (the VO2 "How to do the test" row) was cut as too small.
- `changes/NN-*.mjs`: one proposal each, as exact edits to the site's files. An edit that no longer fits stops with an error. A and B are two versions of the same change: use one.
- `apply.mjs`: `--list` shows them, `--dry` only checks that they fit.
- `serve.mjs`: the site with proposals applied in memory: `node tools/design/unslop/serve.mjs 8790 02A 04`.
- `preview/build.mjs <out.html>`: the before-and-after page. BEFORE is this checkout; AFTER is the same files through `apply.mjs`'s own `patch()`. `items.mjs` holds the words and the views.

**The numbers are not the Impeccable audit's.** Tony's reply reads "Implement **Unslop** changes 02A and 04.", and may carry a note per change (a note can sit on one he did not pick). Then, on the session's branch:

```bash
node tools/design/unslop/apply.mjs 02A 04 --root .
```

Any mix applies, in any order. Don't rewrite them: what was approved is what the preview showed. Then:

1. Update the tests that describe the old design. With all eleven applied these fail for that reason only: `answers` (03A removes the gauge, 05 the old bar and its legend) and `fiber` (06 keeps "89 cal" together with a non-breaking space). `members-2` section 18 tabs forward from the name field, which 09 moves below the character choices.
2. Update `DESIGN.md` where a rule changed (03 range bar, 04 digit lip, 05 sum rows, X2 rulers), then rebuild `.impeccable/design.json`.
3. **02** changes the index list's template as well as its page: run `node tools/supplement-index/build-site.js --check`.
4. **X1** stores the last answer in `localStorage` (`bloom.last`) and adds the line about it to the privacy policy. Both go live together or not at all.
5. Do the "Motion and navigation check" and the "Fresh-eyes test" in CLAUDE.md before asking to launch.
6. Once the picked ones are live, delete this folder.

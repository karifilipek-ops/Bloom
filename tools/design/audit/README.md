# Design audit, December 2026

Fourteen proposed design changes and three optional ones, waiting for Tony's pick. **None of them is on the site.** This folder is never deployed (`.vercelignore`).

- `changes/NN-*.mjs`: one proposal each, as exact edits to the site's files. Every edit names the text it replaces, so one that no longer fits stops with an error instead of landing in the wrong place. A and B are two versions of the same change: use one.
- `apply.mjs`: applies them. `--list` shows them, `--dry` only checks that they still fit.
- `serve.mjs`: serves the site with proposals applied in memory: `node tools/design/audit/serve.mjs 8790 01A 04`.
- `preview/build.mjs <out.html>`: builds the before-and-after page. BEFORE is this checkout; AFTER is the same files through the same `patch()` that `apply.mjs` uses. `items.mjs` holds what it says and which pages it shows.

**When Tony approves some** ("Implement design changes 01A, 02 and 08A"): on the session's branch,

```bash
node tools/design/audit/apply.mjs 01A 02 08A --root .
```

Any mix applies, in any order. Don't rewrite them: what was approved is what the preview showed. Then:
1. Update the tests in the list below that describe the old design, and `DESIGN.md` where a rule changed.
2. Do the "Motion and navigation check" and the "Fresh-eyes test" in CLAUDE.md before asking to launch.
3. Once the picked ones are live, delete this folder.

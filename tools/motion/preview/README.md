# Motion preview, before and after (30 Dec 2026)
Seven proposed motion changes, waiting for Tony's pick. **None of them is on the site.** `items.json` says what each one is, `patches/NN.patch` is its exact code.

- Build the page: `node tools/motion/preview/build.js /tmp/preview.html`. BEFORE is the site at the commit named in `build.js`; AFTER is that commit with the patch applied and nothing else.
- **When Tony says "implement 01, 03":** on the session's branch, in number order, `git apply --3way tools/motion/preview/patches/01.patch`, then 03. All 127 combinations apply. Don't rewrite them: what was approved is what the preview showed. Then follow "Motion and navigation check" and "Fresh-eyes test" in CLAUDE.md.
- `member-page.json` is the Trending Weight page of a made-up member (from `tests/members-harness.js`), for 06.
- Delete this folder once the picked items are live.

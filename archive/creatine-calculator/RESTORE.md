# Creatine calculator (retired 2026-12-21)

Tony took the Creatine calculator off bodymath.io on 2026-12-21: it wasn't useful enough to earn its spot.
Everything it needs is kept here so it can come back. `archive/` is listed in `.vercelignore`, so nothing in
this folder is deployed.

The last commit with the page live is `f805cac` (`git show f805cac:creatine-calculator/index.html`).

## What's in this folder

| File | Where it lived |
|---|---|
| `page/index.html` | `creatine-calculator/index.html` (the whole page: form, maths, FAQ, schema) |
| `assets/icons/creatine.svg` | `assets/icons/creatine.png` (home tile and page icon). Redrawn on 2026-12-21 in the line icon set that replaced the pixel icons; the old PNG is in git history |
| `assets/img/og/creatine-calculator.png` | `assets/img/og/creatine-calculator.png` (social share image) |
| `assets/img/creatine-me.png`, `assets/img/creatine-props.png` | `assets/img/` (the old pre-V4 footer sprite; nothing drew it any more) |
| `removal.patch` | Every edit made to other files when the page came off (see below) |

## What changed elsewhere (all in `removal.patch`)

- Home page tile removed (`index.html`), plus the same tile in the two design labs (`lab/space`, `lab/daylight`).
- Protein calculator's "Next up" card now points to the Fiber calculator instead of Creatine.
- `assets/js/layout.js`: removed from the header menu list and from the Tiny V4 footer route list. The Tiny runtime
  itself was not touched: the approved creatine scene (demon cels) is still in it.
- `assets/js/analytics.js`, `assets/js/auth.js`: page-to-calculator mapping removed (no new saves).
- `assets/js/profile.js`: the "Creatine" estimated row is removed. The `creatine` label is kept so past saves
  (and the body-fat readings they hold) still show correctly. **No saved data was deleted from Supabase.**
- `assets/css/site.css`: the old `.cr` / `.cr-props` footer sprite rules (images archived here).
- `sitemap.xml`, `README.md`, `PRODUCT.md`, `tools/tiny/README.md`, `tests/live-smoke.browser.js`,
  `tools/spacing-check.js`: references removed or updated.
- `vercel.json`: `/creatine-calculator` (with or without the slash, and anything under it) redirects to `/` with a
  temporary 307, so bringing the page back later isn't fighting cached permanent redirects.
  `tests/redirects.test.js` section 5 checks this.

## Bringing it back

From the repo root:

```bash
mkdir -p creatine-calculator
git mv archive/creatine-calculator/page/index.html creatine-calculator/index.html
git mv archive/creatine-calculator/assets/icons/creatine.svg assets/icons/creatine.svg
git mv archive/creatine-calculator/assets/img/og/creatine-calculator.png assets/img/og/creatine-calculator.png
git mv archive/creatine-calculator/assets/img/creatine-me.png assets/img/creatine-me.png
git mv archive/creatine-calculator/assets/img/creatine-props.png assets/img/creatine-props.png
git apply -R archive/creatine-calculator/removal.patch
```

Rehearsed on 2026-12-21: these steps return every site file to exactly what `f805cac` had.
If `git apply -R` refuses because those files changed since, use `git apply -R --3way`, or redo the list above by
hand. Then decide where the protein page's "Next up:" should point, cut the archived page's own "Next up" card down to the
label and button the other calculators use (its heading and text lost their styles on 2026-12-23), run `npm test`, and check the page in Playwright.

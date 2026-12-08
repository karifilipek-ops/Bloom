# Learn / Muscle Map (unpublished preview)

Kept off the live site the same way as accounts and the profile pages:

- `assets/js/layout.js`: `LEARN_LIVE = false`. On bodymath.io, `/learn/` and `/learn/muscle-map/` only say
  "not available yet" (no override). Vercel preview links and local copies show the real pages.
- Both pages have `<meta name="robots" content="noindex, nofollow">`, and `vercel.json` adds an
  `X-Robots-Tag: noindex, nofollow` header for `/learn`.
- Nothing links to them: no menu entry, no tool listing, no sitemap entry.

## Launch checklist (only when Tony approves)

1. `LEARN_LIVE = true` in `assets/js/layout.js`.
2. Remove the robots meta from `learn/index.html` and `learn/muscle-map/index.html`, and the `/learn` headers in `vercel.json`.
3. Add a **Learn** entry to the menu (`CALCULATORS` in layout.js) and a tool card on the home page.
4. Add `/learn/` and `/learn/muscle-map/` to `sitemap.xml`; add canonical/OG tags like the calculators.
5. Have the 3D targets, layers and facts checked by someone qualified in anatomy (every target is
   `anatomicalReview: pending` in the asset map; the female anatomy is a fit of the male anatomy).
6. Replace the placeholder bodies. The supplied GLBs are rejected visuals; the target is the approved ceramic
   reference. Spec, reference and checker: `tools/muscle-map/` (MODEL_SPEC.md, check-model.js).
7. Keep the "Model credits" panel and `Muscle_Map_3D_Licenses_and_Provenance.md`: the combined models are CC BY-SA 4.0.

## Files

- `learn/muscle-map/assets/3d/`: the supplied 3D files, names unchanged (models, viewer bundle + source,
  asset map, viewer CSS, licenses/provenance, source report, handoff). Not edited.
- `assets/js/muscle-map/content.js`: the 50 targets, generated from the asset map by `tools/muscle-map-content.py`
- `assets/js/muscle-map/engine.js`: round rules, scoring, timing (pure; tested in `tests/muscle-map.test.js`)
- `assets/js/muscle-map/store.js`: preferences and Challenge records (`bodymath.muscle-map.v2`)
- `assets/js/muscle-map/app.js`: the screens; drives the 3D viewer (`tests/muscle-map.browser.js`)
- `assets/css/muscle-map.css`: styles, scoped under `.mm`

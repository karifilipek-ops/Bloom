# Home page stat screen (removed 2026-12-29)

The dark box at the top of the home page: one male figure with five example stats that lit up and counted up. Tony took it
out so the tools start straight under the tagline. `archive/` is listed in `.vercelignore`, so nothing here is deployed.

- `figure.svg`: the finished picture on its own, for share images or posts. The VT323 font is inside the file.
- The animated version: `index.html` (the `.hero-box` markup and the "Stat Screen hero" script), `assets/css/day.css`
  (`.hero-box`), `assets/js/handoff.js` (`bm-figs`), `assets/js/sky.js` (`PANE_SEL`) and DESIGN.md ("Stat Screen hero") at
  commit `d68b1e1`. To bring it back, revert the commit that added this folder.

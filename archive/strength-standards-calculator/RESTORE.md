# Strength Standards calculator (joined the 1-Rep Max page, 2026-12-23)

Tony wanted fewer, simpler tools on the home page, so the Strength Standards calculator became the "How strong is that?"
step on `/1-rep-max-calculator/`. `archive/` is listed in `.vercelignore`, so nothing in this folder is deployed.
The last commit with the page live is `4b6e5e3`.

## What moved, and what changed on the way
- The ratios, bodyweight scaling, age factors and the weights they give are the same numbers, now in the 1-Rep Max page's script.
- You reach a level only once your max is at the weight printed for it. The old page rounded your max first, so 223 lb counted as 225.
- You check one lift at a time, for sets of 1 to 10 reps. The old page took up to three lifts at once (1 to 12 reps) and averaged them into an
  "Overall strength level". That average is gone. "See all three lifts" still shows every level for all three.
- Its FAQ: the three "How much should I be able to ..." questions became one; the bodyweight question moved as it was.
- `vercel.json`: `/strength-standards-calculator` (and anything under it) goes to `/1-rep-max-calculator/` with a permanent 308,
  so its search ranking follows. Browsers remember a permanent redirect: bringing the page back under the same address
  would need a new address, or patience.
- Saves: new ones are 1RM saves that also carry `r_level`. Old `strength_standards` saves still show on the profile
  (`assets/js/profile.js`). No saved data was deleted.
- Removed from the home grid, both labs, the nav list, analytics, `sitemap.xml` and the Tiny V4 footer route list. The Tiny
  runtime was not touched: his strength scene is still in it.

## Bringing it back
Move `page/index.html` to `strength-standards-calculator/`, the icon and share image back under `assets/`, and undo the merge's
other edits from git history (`git log -- archive/strength-standards-calculator`).

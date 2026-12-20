# Launching Supplement Check publicly

Supplement Check is live at `/supplement-check/` in **private preview**
(https://www.bodymath.io/supplement-check/; the old trainbloom-calculators.vercel.app address now redirects there). Anyone with the exact address can open it,
but nothing on the site links to it and search engines are told not to index it. To launch:

1. `assets/js/layout.js`: add `["/supplement-check/", "Supplement Check"]` to the `CALCULATORS` menu list.
2. `index.html`: add the home tile back, as the last tile in the `.tiles` nav:
   `<a class="tile wide" data-c="nutrition" href="/supplement-check/">…<img class="ic" src="/assets/icons/supplement-check.svg" alt="">Supplement Check:<br>is it third-party tested?</a>`
   (copy the arrow SVG from any other tile; `.tile.wide` is already styled in `assets/css/day.css`).
3. Remove `<meta name="robots" content="noindex, nofollow">` from `supplement-check/index.html` and
   `supplement-check/methodology/index.html`.
4. `assets/js/sc/app.mjs`: set `const PREVIEW = false;`.
5. `vercel.json`: delete the `X-Robots-Tag` block for `/supplement-check/(.*)`.
6. `sitemap.xml`: add `https://www.trainbloom.com/supplement-check/` and `.../supplement-check/methodology/`.
   `robots.txt`: add `Sitemap: https://www.trainbloom.com/supplement-check/sitemap.xml`.
7. Domain: point your main domain at the Vercel project. If it's not www.trainbloom.com, update the
   `canonical` / `og:url` tags in `supplement-check/index.html` and `methodology/index.html`, `SITE` in
   `assets/js/sc/app.mjs`, and set `SC_SITE_ORIGIN` for the pipeline (it writes the sitemap).

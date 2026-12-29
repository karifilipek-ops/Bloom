// Run: python3 -m http.server 8765 (repo root), then node tests/home-header.browser.js
// The home header's VISIBLE gaps on phones, measured from pixels (first and last row of ink), not from the text boxes:
// the wordmark's box has empty space under its letters, so a margin that looks right in the CSS can look wrong on screen.
// The tagline belongs to the wordmark: always nearer to it than to the curve, clear of the "y", with air around the curve.
const { chromium } = require("playwright");
const BASE = process.env.BASE || "http://localhost:8765";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL", m); } };

(async () => {
  const browser = await chromium.launch();
  await Promise.all([320, 360, 390, 402, 430].map(async (w) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: 800 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, reducedMotion: "reduce" }), p = await ctx.newPage();
    await p.route((u) => u.origin !== new URL(BASE).origin, (r) => r.abort());
    await p.goto(BASE + "/"); await p.waitForTimeout(2000);
    await p.addStyleTag({ content: "#sky{visibility:hidden!important}" });      // no stars in the gaps
    const png = (await p.screenshot({ clip: { x: 0, y: 0, width: w, height: 300 } })).toString("base64");
    const g = await p.evaluate(async (png) => {
      const img = new Image(); img.src = "data:image/png;base64," + png; await img.decode();
      const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
      const x = c.getContext("2d"); x.drawImage(img, 0, 0);
      const at = (q) => document.querySelector(q).getBoundingClientRect();
      const ink = (l, t, r, b) => {      // the first and last row with anything dark in it (the lavender shadow doesn't count)
        const d = x.getImageData(l * 3, t * 3, (r - l) * 3, (b - t) * 3), rows = [];
        for (let i = 0; i < d.data.length; i += 4) if (d.data[i] + d.data[i + 1] + d.data[i + 2] < 630) rows.push(t + Math.floor(i / 4 / d.width) / 3);
        return [rows[0], rows[rows.length - 1]];
      };
      const h = at(".brand h1 > span"), io = at(".brand h1 .io"), t = at(".typed-line"), k = at(".home-crest"), panel = at(".home > .panel");
      const tag = ink(t.left, t.top, t.right, t.bottom), curve = ink(k.left + 40, tag[1] + 2, k.right - 40, k.bottom);
      return { title: tag[0] - ink(io.left, h.top, io.right, h.bottom)[1], y: tag[0] - ink(h.left, h.top, h.right, Math.min(t.top, h.bottom))[1], curve: curve[0] - tag[1], panel: panel.top - curve[1] };
    }, png);
    const all = Object.entries(g).map(([k, v]) => k + " " + v.toFixed(1)).join(", ");
    if (process.env.VERBOSE) console.log(w, all);
    ok(g.title >= 13 && g.title <= 21, `${w}px: the tagline sits just under the wordmark (${all})`);
    ok(g.y >= 6, `${w}px: the tagline is clear of the wordmark's "y" (${all})`);
    ok(g.curve >= g.title + 3, `${w}px: the tagline is nearer the wordmark than the curve (${all})`);
    ok(g.panel >= 14, `${w}px: the curve doesn't sit on the panel (${all})`);
    await ctx.close();
  }));
  await browser.close();
  console.log(`home-header: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();

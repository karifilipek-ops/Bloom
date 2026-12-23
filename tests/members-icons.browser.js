// Profile's row icons are the tool icon family (P12, Tony: "cleaner icons for all icons ... to match the aesthetic of
// the tool icons"). On Profile's Current goals and Your stats, the body-entry keys (Photos, Measure), Settings (Profile
// and Your data rows, Measurements and Progress photos included), Privacy & support (the account and data list), the
// Saved results card, and the shared header's Settings gear:
//   - no pixel glyph is left: no svg drawn with shape-rendering crispEdges, and no 8x8 or 12x12 glyph box;
//   - every row has an icon, and every icon is an assets/icons/*.svg that exists: an <img src="/assets/icons/x.svg">
//     or an inline BMMembers.lic svg (data-ic="x", the 992 box, the art of assets/js/line-icons.js's entry for x);
//   - Current goals comes before Your stats (Tony, P12), and their headings still say so.
// Before P12 the rows drew 8x8 and 12x12 pixel glyphs (profile.js STAT_IC, PEN_IC, GOAL_IC, BOOK_IC, SAVE_IC,
// body-entry.js CAMERA and RULER, members.js ICON.weight, lock and gear) and Your stats came first.
// Synthetic data on the in-memory stand-in (tests/members-harness.js). Needs the site served on BASE.
// Run: node tests/members-icons.browser.js   (shard 'members' in tests/run-browser.js)
"use strict";
const { chromium } = require("playwright");
const { member } = require("./members-harness");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const step = async (fn) => { try { await fn(); } catch (e) { ok(false, "threw: " + String(e && e.message || e).split("\n")[0]); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// [screen, url, { scope selector: what counts as a row there (each must lead with an icon) }]
const SCREENS = [
  ["Profile", "/profile/", { ".pf-goalrow": null, ".pf-statlist": ".mb-row", "#profile .a9a-2": ".mb-btn", ".site-header .mb-gear": ":scope" }],
  ["Settings", "/profile/?view=settings", { "#profile .mb-list": ".mb-row" }],
  ["Privacy & support", "/profile/?view=privacy", { "#profile .mb-list": ".mb-row" }],
  ["Saved results", "/profile/?view=results", { "#profile .mb-card > h2.mb-k": ":scope", "#profile .mb-list": ".mb-row" }],
];

// what the page shows: pixel glyphs left in each scope, and each row's leading icon
function survey(scopes) {
  const out = { scopes: {}, rows: [], map: !!window.BMLineIcons };
  // the map's markup as the browser serialises it inside an svg (self-closed elements come back with end tags)
  const norm = (art) => { const t = document.createElementNS("http://www.w3.org/2000/svg", "svg"); t.innerHTML = art; return t.innerHTML; };
  for (const sel of Object.keys(scopes)) {
    const els = [...document.querySelectorAll(sel)];
    out.scopes[sel] = { n: els.length, pixel: els.reduce((k, el) => k + [...el.querySelectorAll("svg"), ...(el.matches("svg") ? [el] : [])]
      .filter((s) => s.getAttribute("shape-rendering") === "crispEdges" || /^0 0 (8 8|12 12)$/.test(s.getAttribute("viewBox") || "")).length, 0) };
    if (!scopes[sel]) continue;
    els.forEach((el) => (scopes[sel] === ":scope" ? [el] : [...el.querySelectorAll(scopes[sel])]).forEach((row) => {
      const label = (row.textContent || row.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 40) || sel;
      const ic = [...row.children].find((c) => /^(svg|img)$/i.test(c.tagName));
      if (!ic) return out.rows.push({ label, kind: "none" });
      const r = ic.getBoundingClientRect();
      if (ic.tagName.toLowerCase() === "img") return out.rows.push({ label, kind: "img", src: ic.getAttribute("src"), alt: ic.getAttribute("alt"), w: r.width });
      const name = ic.getAttribute("data-ic");
      out.rows.push({ label, kind: "svg", name, cls: ic.getAttribute("class") || "", box: ic.getAttribute("viewBox"), hidden: ic.getAttribute("aria-hidden"), w: r.width,
        same: !!(name && window.BMLineIcons && window.BMLineIcons[name] && ic.innerHTML === norm(window.BMLineIcons[name])) });
    }));
  }
  const g = document.querySelector(".pf-goalrow"), s = document.querySelector(".pf-statlist");
  out.order = g && s ? !!(g.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING) : null;
  out.heads = [...document.querySelectorAll("#profile .mb-sechead .mb-sec")].map((h) => h.textContent.trim());
  return out;
}

(async () => {
  const b = await chromium.launch();
  await step(async () => {
    const m = await member(b, { seed: "established", width: 390, reduced: true }); const p = m.page;
    const files = new Set();
    for (const [screen, url, scopes] of SCREENS) {
      console.log(screen + " (" + url + ")");
      await p.goto(m.BASE + url); await sleep(2600);
      if (url === "/profile/") await p.waitForSelector("#profile .a9a-2", { timeout: 5000 }).catch(() => {});
      const r = await p.evaluate(survey, scopes);
      for (const sel of Object.keys(scopes)) {
        const sc = r.scopes[sel];
        ok(sc.n > 0, screen + ": " + sel + " is on the page");
        ok(sc.n > 0 && sc.pixel === 0, screen + ": no pixel glyph left in " + sel + " (" + sc.pixel + " crispEdges or 8x8/12x12 svg)");
      }
      ok(r.rows.length >= 2 || (screen === "Saved results" && r.rows.length >= 1), screen + ": " + r.rows.length + " rows checked");
      for (const row of r.rows) {
        const tag = screen + " · " + row.label + ": ";
        if (row.kind === "img") {
          const m2 = /^\/assets\/icons\/([a-z0-9-]+)\.svg$/.exec(row.src || "");
          ok(!!m2 && row.alt === "", tag + "an assets/icons image, decorative (" + row.src + ", alt " + JSON.stringify(row.alt) + ")");
          if (m2) files.add(m2[1]);
        } else if (row.kind === "svg") {
          ok(/\bmb-lic\b/.test(row.cls) && !!row.name && row.box === "0 0 992 992" && row.hidden === "true" && row.same,
            tag + "an inline tool icon (data-ic " + row.name + ", viewBox " + row.box + ", class " + row.cls + ", aria-hidden " + row.hidden + ", art matches the map: " + row.same + ")");
          if (row.name) files.add(row.name);
        } else ok(false, tag + "has an icon");
      }
      if (url === "/profile/") {
        ok(r.order === true, "Profile: Current goals comes before Your stats");
        ok(r.heads.join(",") === "Current goals,Your stats", "Profile: the section headings, in order (" + r.heads.join(", ") + ")");
      }
    }
    // every icon named is a file that exists
    for (const n of [...files].sort()) {
      const res = await p.request.get(m.BASE + "/assets/icons/" + n + ".svg");
      const body = res.ok() ? await res.text() : "";
      ok(res.ok() && /viewBox="0 0 992 992"/.test(body), "assets/icons/" + n + ".svg exists and is in the family (" + res.status() + ")");
    }
    ok(files.size >= 8, files.size + " distinct icons in use (" + [...files].sort().join(", ") + ")");
    const errs = m.errors.filter((e) => !/unknown RPC photo_usage/.test(e));
    ok(!errs.length, "no page errors " + errs.join("; "));
    await m.ctx.close();
  });
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();

// Fonts actually rendered (DESIGN.md, Typography): every visible text node on the member pages, the sign-in sheet,
// the installed Habits app and a few public pages must render in an approved family, checked through CDP
// CSS.getPlatformFontsForNode (what the browser drew, not what the CSS asked for). The approved families come from one
// source, DESIGN.md's "### Families" list: VT323 and Jersey 10 everywhere, and Poppins (a [Legacy] family) only
// inside the Google sign-in button, the one place DESIGN.md still lists it on these pages. A system fallback (the font
// never loaded) or any other family fails, naming the page, the element and the font.
// Stand-in projects only (tests/members-harness.js), no network. Run: BASE=http://localhost:8765 node tests/fonts.browser.js
"use strict";
const fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const { member, BASE } = require("./members-harness.js");

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else fail++; console.log((c ? "  ok   " : "  FAIL ") + m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- the approved list, read from DESIGN.md ---
const DESIGN = fs.readFileSync(path.join(__dirname, "..", "DESIGN.md"), "utf8");
const fam = /### Families\n([\s\S]*?)\n### /.exec(DESIGN);
const FAMILIES = fam ? [...fam[1].matchAll(/^- \*\*([^*]+)\*\*.*?\[(Principle|Default|Legacy)\]/gm)].map((m) => ({ name: m[1].trim(), tag: m[2] })) : [];
const APPROVED = FAMILIES.filter((f) => f.tag !== "Legacy").map((f) => f.name);           // VT323, Jersey 10
const LEGACY = FAMILIES.filter((f) => f.tag === "Legacy").map((f) => f.name);             // Poppins
// where a legacy family may still render on these pages (DESIGN.md: "the Google sign-in button")
const LEGACY_OK = [".bm-google"];
// the site's self-hosted files report their own family names ("VT323 Bodymath" for vt323-bm-400.woff2): a rendered
// family is approved when it starts with an approved name
const approved = (f) => APPROVED.some((a) => f.toLowerCase().startsWith(a.toLowerCase()));
const legacy = (f) => LEGACY.some((a) => f.toLowerCase().startsWith(a.toLowerCase()));
// Known glyph gaps (DESIGN.md's pixel fonts have no glyph for these characters, so the browser draws only that
// character from a system font). Listed by character so nothing else can hide behind them: a system-font entry passes
// only when the element's text holds at least that many of these characters. Tracked as a follow-up (replace them
// with pixel marks); remove a character from this list once it no longer appears on these pages.
const GLYPH_GAPS = ["\u25B8", "\u2248"];   // ▸ (&#9656;) and ≈ (&asymp;)
const gapCount = (text) => [...text].filter((ch) => GLYPH_GAPS.includes(ch)).length;

// every element that directly holds visible text gets data-fc=<n>; its text and a short selector come back
async function mark(p) {
  return p.evaluate(() => {
    const out = []; let n = 0;
    const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen = new Set();
    for (let t = tw.nextNode(); t; t = tw.nextNode()) {
      if (!t.nodeValue.trim()) continue;
      const el = t.parentElement;
      if (!el || seen.has(el) || el.closest("script,style,noscript,template,svg,[hidden],[aria-hidden=true]")) continue;
      const cs = getComputedStyle(el), r = el.getBoundingClientRect();
      if (cs.visibility === "hidden" || cs.display === "none" || +cs.opacity === 0 || r.width < 1 || r.height < 1) continue;
      if (el.closest(".sr-only") || (r.width <= 1 && r.height <= 1)) continue;
      seen.add(el); el.setAttribute("data-fc", String(n));
      const sel = el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : "");
      out.push({ n: n++, sel, text: t.nodeValue.trim().slice(0, 40), full: el.textContent, legacyOk: false });
    }
    return out;
  });
}
async function check(p, ctx, where, legacyOkSel) {
  const items = await mark(p);
  if (legacyOkSel.length) {
    const okN = await p.evaluate((sels) => [...document.querySelectorAll("[data-fc]")].filter((e) => sels.some((s) => e.closest(s))).map((e) => e.getAttribute("data-fc")), legacyOkSel);
    items.forEach((i) => { if (okN.includes(String(i.n))) i.legacyOk = true; });
  }
  const cdp = await ctx.newCDPSession(p); await cdp.send("DOM.enable"); await cdp.send("CSS.enable");
  const doc = await cdp.send("DOM.getDocument", { depth: -1 });
  const bad = [];
  for (const it of items) {
    const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: '[data-fc="' + it.n + '"]' });
    if (!nodeId) continue;
    const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
    for (const f of fonts) {
      const gap = !f.isCustomFont && f.glyphCount <= gapCount(it.full || "");
      const okF = gap || (f.isCustomFont && (approved(f.familyName) || (it.legacyOk && legacy(f.familyName))));
      if (!okF) bad.push(`${it.sel} "${it.text}" → ${f.familyName}${f.isCustomFont ? "" : " (system font)"} ×${f.glyphCount}`);
    }
  }
  await cdp.detach();
  ok(items.length > 0 && bad.length === 0, `${where}: ${items.length} text elements, every one in ${APPROVED.join(" / ")}${legacyOkSel.length ? " (" + LEGACY.join("/") + " only in " + legacyOkSel.join(", ") + ")" : ""}` + (bad.length ? "\n         " + bad.slice(0, 12).join("\n         ") + (bad.length > 12 ? `\n         … and ${bad.length - 12} more` : "") : ""));
}
const settle = async (p, url, sel) => {
  await p.goto(url, { waitUntil: "load" });
  if (sel) await p.waitForSelector(sel, { timeout: 15000 }).catch(() => {});
  await p.evaluate(() => document.fonts.ready); await sleep(1200);
};
const standalone = (p) => p.addInitScript(() => {
  const mq = window.matchMedia.bind(window);
  window.matchMedia = (q) => /display-mode:\s*standalone/.test(q)
    ? { matches: true, media: q, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } }
    : mq(q);
});

(async () => {
  ok(APPROVED.includes("VT323") && LEGACY.includes("Poppins"), `DESIGN.md's Families list reads: approved ${JSON.stringify(APPROVED)}, legacy ${JSON.stringify(LEGACY)}`);
  const b = await chromium.launch();
  try {
    console.log("signed in (stand-in member, phone)");
    {
      const m = await member(b, { reduced: true, seed: "established" }); const p = m.page;
      for (const [where, url, sel] of [
        ["profile", "/profile/", ".pf, .bm-acct, main"],
        ["settings", "/profile/?view=settings", "[data-act=delete]"],
        ["weight tracker", "/trending-weight-tracker/", "main"],
        ["logbook", "/trending-weight-tracker/?view=logbook", "main"],
        ["progress photos", "/progress-photos/", "main"],
        ["habits", "/habits/", "#habits"],
      ]) { await settle(p, m.BASE + url, sel); await check(p, m.ctx, where, []); }
      await m.ctx.close();
    }
    console.log("signed out");
    {
      const m = await member(b, { reduced: true, signedIn: false }); const p = m.page;
      await settle(p, m.BASE + "/profile/", ".pf-signin .bm-signin");
      await check(p, m.ctx, "profile sign-in (Google + email)", LEGACY_OK);
      await settle(p, m.BASE + "/protein-calculator-1/", "#form");
      await p.fill("#weight", "180").catch(() => {}); await p.click("#form button[type=submit]").catch(() => {}); await sleep(1200);
      await p.click(".bm-save [data-act=save]").catch(() => {}); await sleep(1200);
      await check(p, m.ctx, "protein calculator + the save sheet", LEGACY_OK);
      await settle(p, m.BASE + "/", null); await check(p, m.ctx, "home", LEGACY_OK);
      await settle(p, m.BASE + "/calorie-calculator-tdee/", "#form"); await check(p, m.ctx, "TDEE calculator", LEGACY_OK);
      await m.ctx.close();
    }
    console.log("the installed Habits app (display-mode standalone)");
    {
      const m = await member(b, { live: true, reduced: true, mode: "everyone", signedIn: false }); await standalone(m.page);
      await settle(m.page, m.BASE + "/habits/", "#habits .hb-gate"); await check(m.page, m.ctx, "installed app, signed out (sign-in)", []);
      await m.ctx.close();
      const s = await member(b, { live: true, reduced: true, mode: "everyone", seed: "established" }); await standalone(s.page);
      await settle(s.page, s.BASE + "/habits/", "#habits"); await check(s.page, s.ctx, "installed app, signed in", []);
      await s.ctx.close();
    }
  } catch (e) { ok(false, "unexpected error: " + (e && e.stack || e)); }
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();

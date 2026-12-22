// The member header on an iPhone with a top safe-area inset (P11): the wordmark, the Settings gear and (on the test
// site) the TEST chip never overlap, at a 0 px and a 47 px top inset (CDP Emulation.setSafeAreaInsetsOverride; 47 px is
// an iPhone with a Dynamic Island in a standalone window), at 390 and 360 wide, on Profile, Weight, Progress photos
// and Habits. The gear follows the wordmark's inset rule (centred on its line, below the inset), keeps a 48 px hit box
// (tests/lib/hitbox.js), and the TEST chip, where it shows, sits below the inset and clear of both.
// Before this fix the gear sat at a fixed 18 px (under the status bar at a 47 px inset) and the chip at
// max(6px, inset), on the wordmark's top-right corner once there was an inset.
// Synthetic data on the in-memory stand-in (tests/members-harness.js). Needs the site served on BASE.
// Run: node tests/members-header.browser.js   (shard 'members' in tests/run-browser.js)
"use strict";
const { chromium } = require("playwright");
const { member } = require("./members-harness");
const { hitbox } = require("./lib/hitbox");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const step = async (fn) => { try { await fn(); } catch (e) { ok(false, "threw: " + String(e && e.message || e).split("\n")[0]); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PAGES = [["Profile", "/profile/"], ["Weight", "/trending-weight-tracker/"], ["Progress photos", "/progress-photos/"], ["Habits", "/habits/"]];
const hit = (a, b) => a && b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
const fmt = (x) => x ? "[" + [x.l, x.t, x.r, x.b].map(Math.round).join(",") + "]" : "none";

(async () => {
  const b = await chromium.launch();
  let chips = 0;
  for (const width of [390, 360]) {
    await step(async () => {
      const m = await member(b, { seed: "established", tester: true, width, reduced: true }); const p = m.page;
      const cdp = await m.ctx.newCDPSession(p);
      for (const inset of [0, 47]) {
        console.log(width + " wide, top inset " + inset + " px");
        for (const [name, url] of PAGES) {
          await p.goto(m.BASE + url);
          await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: inset, bottom: 0, left: 0, right: 0 } });   // per document
          await sleep(2600);
          const r = await p.evaluate(() => {
            const box = (s) => { const e = document.querySelector(s); if (!e || e.hidden || !e.getClientRects().length) return null; const cs = getComputedStyle(e); if (cs.display === "none" || cs.visibility === "hidden" || +cs.opacity === 0) return null;
              const q = e.getBoundingClientRect(); return { l: q.left, t: q.top, r: q.right, b: q.bottom }; };
            return { mark: box(".site-header .brand-mark"), gear: box(".site-header .mb-gear"), chip: box(".site-header .mb-testchip") };
          });
          const tag = width + " " + name + " @" + inset;
          ok(r.mark && r.gear, tag + ": the wordmark and the gear are there (" + fmt(r.mark) + ", " + fmt(r.gear) + ")");
          if (!r.mark || !r.gear) continue;
          ok(!hit(r.mark, r.gear), tag + ": the gear doesn't touch the wordmark");
          ok(r.gear.t >= inset && r.mark.t >= inset, tag + ": the gear and the wordmark are below the " + inset + " px inset (tops " + Math.round(r.gear.t) + ", " + Math.round(r.mark.t) + ")");
          ok(Math.abs((r.gear.t + r.gear.b) / 2 - (r.mark.t + r.mark.b) / 2) <= 2, tag + ": the gear is centred on the wordmark's line");
          const h = await hitbox(p, ".site-header .mb-gear");
          ok(h.w >= 48 && h.h >= 48, tag + ": the gear's hit box is at least 48x48 (" + Math.round(h.w) + "x" + Math.round(h.h) + ")");
          if (r.chip) {
            chips++;
            ok(!hit(r.chip, r.mark) && !hit(r.chip, r.gear) && r.chip.t >= inset, tag + ": the TEST chip " + fmt(r.chip) + " is below the inset and clear of the wordmark " + fmt(r.mark) + " and the gear " + fmt(r.gear));
          }
        }
      }
      // the members stand-in has no Photos usage call (tests/fake-supabase.js does); that answer is not this page's error
      const errs = m.errors.filter((e) => !/unknown RPC photo_usage/.test(e));
      ok(!errs.length, width + ": no page errors " + errs.join("; "));
      await m.ctx.close();
    });
  }
  // the chip shows where this test site draws the shared header itself (Habits); if no page shows it, say so
  console.log("  (the TEST chip was on screen in " + chips + " of the checks)");
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();

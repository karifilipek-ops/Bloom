// Profile accessibility (P3): 48px hit boxes, tab order, headings and titles, focus kept across redraws,
// named dialogs, label-in-name, the units preference, and scoped axe on every profile view and sheet.
// Synthetic data on the in-memory stand-in (tests/members-harness.js). Needs the site served on BASE.
// Run: node tests/a11y-members.browser.js   (shard 'members' in tests/run-browser.js)
"use strict";
const { chromium } = require("playwright");
const { member, SEEDS } = require("./members-harness");
const { hitbox, targets48 } = require("./lib/hitbox");
const { axe } = require("./lib/axe");
const { pendingTracker } = require("./lib/pending");
const BASE = process.env.BASE || "http://localhost:8765";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// controls whose 48px box waits on approval A3b or A3c: listed in tests/lib/pending.js, checked for staleness at the end
const PT = pendingTracker(ok, "a11y-members");
const VIEWS = ["", "goals", "results", "settings", "privacy"];
const TITLE = { "": "Your profile", goals: "Current goals", results: "Saved results", settings: "Settings", privacy: "Privacy & support" };
const url = (v) => "/profile/" + (v ? "?view=" + v : "");
// the member chrome and the page: every control in them (an open dialog makes the rest inert, so it is scanned alone)
// (the tab bar is fixed over the page, so the page and the bar are scanned for overlaps separately)
const PAGE_SCOPE = ":is(#profile, .site-header)";
const AXE_PAGE = ["#profile", ".site-header", ".mb-tabs"];

async function settle(p, ms) { await sleep(ms || 2400); }
async function scan(p, label, scope) {
  if (!scope) await scan(p, label + " (tab bar)", ".mb-tabs");
  const r = PT.note(await targets48(p, scope || PAGE_SCOPE, { pending: PT.list }));
  ok(r.boxes.length > 0 && !r.small.length, label + ": every hit box is at least 48x48 (" + r.boxes.length + " controls" + (r.pendingSmall.length ? "; pending: " + r.pendingSmall.join(" | ") : "") + ")" + (r.small.length ? " small: " + r.small.join(" | ") : ""));
  ok(!r.overlaps.length, label + ": no two hit boxes overlap" + (r.overlaps.length ? " " + r.overlaps.map((x) => x.join(" / ")).join(" | ") : ""));
}
async function axeCheck(p, label, scopes) {
  const v = await axe(p, scopes);
  ok(!v.length, label + ": scoped axe, 0 violations" + (v.length ? " " + v.map((x) => x.id + " @ " + x.targets.slice(0, 3).join(", ")).join(" | ") : ""));
}
async function h1s(p) { return p.evaluate(() => [...document.querySelectorAll("h1")].map((h) => h.textContent.trim())); }

(async () => {
  const b = await chromium.launch();

  console.log("1. hitbox.js self-test");
  {
    const ctx = await b.newContext({ viewport: { width: 400, height: 300 }, deviceScaleFactor: 1 }); const p = await ctx.newPage();
    await p.setContent(`<style>a{position:absolute;top:100px;width:20px;height:20px;display:block;background:#ccc}
      #a{left:20px} #b{left:120px} #c{left:220px} #d{left:320px}
      #a::after,#b::before{content:"";position:absolute;inset:-14px}
      #d::after{content:none;position:absolute;inset:-14px}</style>
      <a id="a" href="#">a</a><a id="b" href="#">b</a><a id="c" href="#">c</a><a id="d" href="#">d</a>`);
    const sz = async (s) => { const x = await hitbox(p, s); return Math.round(x.w) + "x" + Math.round(x.h); };
    ok(await sz("#a") === "48x48", "a 20x20 link with a transparent ::after inset -14px measures 48x48");
    ok(await sz("#b") === "48x48", "the same with ::before measures 48x48");
    ok(await sz("#c") === "20x20", "with neither it measures 20x20");
    ok(await sz("#d") === "20x20", "a pseudo-element with content:none is ignored");
    await ctx.close();
  }

  console.log("2. Hit boxes on every profile view and sheet (390, 360, 1280)");
  for (const width of [390, 360, 1280]) {
    const m = await member(b, { seed: "established", width, reduced: true }); const p = m.page;
    for (const v of VIEWS) {
      await p.goto(m.BASE + url(v)); await settle(p);
      await scan(p, width + " " + (v || "home"));
    }
    // the sheets: history, result, delete, log weight
    await p.goto(m.BASE + "/profile/"); await settle(p);
    await p.click("[data-hist='s:tdee']"); await sleep(400);
    await scan(p, width + " history sheet", "dialog[open]");
    await p.click("#pf-sheet .pf-del"); await sleep(200);
    await scan(p, width + " history sheet, Delete? asked", "dialog[open]");
    await p.keyboard.press("Escape"); await sleep(300);
    await p.click("#mb-wcard [data-act=log]"); await sleep(400);
    await scan(p, width + " log-weight sheet", "dialog[open]");
    await p.keyboard.press("Escape"); await sleep(400);
    await p.goto(m.BASE + "/profile/?view=results"); await settle(p);
    await p.click(".mb-row[data-res]"); await sleep(400);
    await scan(p, width + " result sheet", "dialog[open]");
    await p.keyboard.press("Escape"); await sleep(400);
    await p.goto(m.BASE + "/profile/?view=settings"); await settle(p);
    await p.click("[data-act=delete]"); await sleep(400);
    await scan(p, width + " delete sheet", "dialog[open]");
    await p.keyboard.press("Escape"); await sleep(400);
    // the leave guard on the character editor: 'Discard your changes?'
    await p.goto(m.BASE + "/profile/character/"); await settle(p);
    await p.fill("#pf-name", "Unsaved"); await p.click(".site-header .mb-back"); await p.waitForSelector("dialog.mb-sheet[open] [data-act=leave-keep]", { timeout: 4000 }).catch(() => {}); await sleep(400);
    ok((await p.locator("dialog.mb-sheet[open] h2").textContent().catch(() => "")) === "Discard your changes?", width + " leave sheet: 'Discard your changes?' is open");
    await scan(p, width + " leave sheet", "dialog[open]");
    await p.click("dialog.mb-sheet[open] [data-act=leave-keep]").catch(() => {}); await sleep(400);
    ok(!m.errors.length, width + ": no page errors " + m.errors.join("; "));
    await m.ctx.close();
    // signed out: the sign-in panel
    const s = await member(b, { seed: "established", width, reduced: true, signedIn: false });
    await s.page.goto(s.BASE + "/profile/"); await settle(s.page);
    await scan(s.page, width + " signed-out panel", "#profile");
    await s.ctx.close();
  }
  PT.stale("hit boxes");

  console.log("3. Tab order, live regions");
  {
    const m = await member(b, { seed: "notToday", reduced: true }); const p = m.page;
    // (the focus ring's contrast, width and colour on every view are checked on the -pending-A3a branch, with the ring)
    await p.goto(m.BASE + "/profile/?view=settings"); await settle(p);
    const order = await p.evaluate(() => [...document.querySelectorAll(".site-header a, .site-header button")].filter((e) => !e.hidden && e.getBoundingClientRect().width > 0).map((e) => e.classList.contains("mb-back") ? "Back" : e.classList.contains("mb-gear") ? "Settings" : e.classList.contains("brand-mark") ? "brand" : "other"));
    ok(order.join(",") === "Back,brand,Settings", "Settings: header order is Back, brand, Settings (" + order.join(", ") + ")");
    await p.evaluate(() => { document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0); });
    const tabbed = [];
    for (let i = 0; i < 4; i++) { await p.keyboard.press("Tab"); tabbed.push(await p.evaluate(() => { const e = document.activeElement; return e.classList.contains("mb-back") ? "Back" : e.classList.contains("mb-gear") ? "Settings" : e.classList.contains("brand-mark") ? "brand" : e.tagName; })); }
    ok(tabbed.indexOf("Back") > -1 && tabbed.indexOf("Back") < tabbed.indexOf("brand") && tabbed.indexOf("brand") < tabbed.indexOf("Settings"), "Settings: Tab reaches Back, then the brand, then Settings (" + tabbed.join(", ") + ")");
    await p.goto(m.BASE + "/profile/"); await settle(p);
    ok(!(await p.getAttribute("#profile", "aria-live")) && !(await p.locator("#profile[aria-live], #profile [aria-live] [aria-live]").count()), "#profile has no aria-live (no page-wide live region)");
    ok(!(await p.getAttribute("#profile", "aria-busy")), "#profile is not marked busy once the view is ready");
    await p.click("#mb-wcard [data-act=log]"); await p.waitForSelector("dialog.mb-sheet[open] form"); await sleep(300);
    await p.fill("dialog.mb-sheet[open] input[name=w]", "205.1");
    await p.evaluate(() => { window.__said = []; new MutationObserver((ms) => ms.forEach((x) => { const t = x.target.nodeType === 3 ? x.target.parentElement : x.target; const live = t && t.closest && t.closest("[role=status], [role=alert], [aria-live]:not([aria-live=off])"); if (live && live.textContent.trim()) window.__said.push(live.textContent.trim()); })).observe(document.body, { subtree: true, childList: true, characterData: true }); });
    await p.click("dialog.mb-sheet[open] button[type=submit]"); await sleep(1500);
    const said = [...new Set(await p.evaluate(() => window.__said))];
    ok(said.length === 1 && said[0] === "Weight logged.", "logging a weight: exactly one announcement, 'Weight logged.' (" + said.join(" | ") + ")");
    ok(!m.errors.length, "tab order: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }

  console.log("4. Focus kept across redraws; named dialogs; label in name");
  // the history sheet ignores a backdrop tap right after it opens (the second tap of a double tap), like the shared sheet
  for (const reduced of [true, false]) {
    const m = await member(b, { seed: "established", reduced }); const p = m.page;
    await p.goto(m.BASE + "/profile/"); await settle(p);
    const outside = async () => { const r = await p.$eval("#pf-sheet", (d) => { const b = d.getBoundingClientRect(); return { top: b.top, bottom: b.bottom }; }); return r.top > 30 ? { x: 20, y: Math.round(r.top / 2) } : { x: 20, y: Math.round((r.bottom + 844) / 2) }; };
    await p.click("[data-hist='s:tdee']"); await sleep(100);
    let pt = await outside(); await p.mouse.click(pt.x, pt.y); await sleep(200);
    ok(await p.$eval("#pf-sheet", (d) => d.open), (reduced ? "reduced motion: " : "") + "history sheet: a backdrop tap 100 ms after opening does not close it");
    await sleep(reduced ? 400 : 800); pt = await outside(); await p.mouse.click(pt.x, pt.y); await sleep(400);
    ok(!(await p.$eval("#pf-sheet", (d) => d.open)), (reduced ? "reduced motion: " : "") + "history sheet: a backdrop tap after that closes it");
    await m.ctx.close();
  }
  {
    const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
    const act = () => p.evaluate(() => { const e = document.activeElement; return e === document.body ? "BODY" : e.tagName + JSON.stringify(Object.assign({}, e.dataset)) + (e.id ? "#" + e.id : ""); });
    await p.goto(m.BASE + "/profile/?view=settings"); await settle(p);
    await p.focus("[data-unit=kg]"); await p.keyboard.press("Enter"); await sleep(300);
    let a = await act();
    ok(/"unit":"kg"/.test(a) && (await p.getAttribute("[data-unit=kg]", "aria-pressed")) === "true", "Enter on kg (Settings): focus stays on kg, now pressed (" + a + ")");
    await p.keyboard.press("Shift+Tab"); await p.keyboard.press("Enter"); await sleep(300);
    a = await act(); ok(/"unit":"lb"/.test(a), "Enter on lb: focus stays on lb (" + a + ")");
    await p.goto(m.BASE + "/profile/?view=results"); await settle(p);
    await p.focus("[data-filter=training]"); await p.keyboard.press("Enter"); await sleep(300);
    a = await act(); ok(/"filter":"training"/.test(a), "Enter on Training (results filter): focus stays on it (" + a + ")");
    await p.goto(m.BASE + "/profile/"); await settle(p);
    await p.focus("[data-hist='s:tdee']"); await p.keyboard.press("Enter"); await sleep(400);
    ok(await p.getByRole("dialog", { name: "TDEE" }).count() === 1, "the history sheet is named by its heading (dialog 'TDEE')");
    const first = await p.getAttribute("#pf-sheet .pf-del", "data-id");
    await p.focus("#pf-sheet .pf-del"); await p.keyboard.press("Enter"); await sleep(200);
    a = await act(); ok(/"act":"del-no"/.test(a), "Enter on delete: focus moves to the entry's Cancel (" + a + ")");
    await p.keyboard.press("Enter"); await sleep(200);
    a = await act(); ok(/"act":"del"/.test(a) && a.indexOf(first) > -1, "Enter on Cancel: focus goes back to that entry's delete button (" + a + ")");
    await p.keyboard.press("Enter"); await sleep(200); await p.focus("#pf-sheet [data-act=del-yes]"); await p.keyboard.press("Enter"); await sleep(900);
    a = await act(); const open = await p.locator("#pf-sheet[open]").count();
    ok(a !== "BODY" && (open ? /"act":"del"|pf-sheet-title/.test(a) : /data-hist|H1/.test(a) || /"hist"/.test(a)), "after a delete: focus is on the next entry, the heading or the row, never BODY (" + a + ")");
    ok(!m.db.saved_results.some((r) => r.id === first.slice(2)), "the deleted save is gone from the database");
    if (open) { await p.keyboard.press("Escape"); await sleep(300); }
    const big = (await p.textContent("#mb-wcard .mb-big")).replace(/\s+/g, " ").trim();
    const num = (big.match(/\d+\.\d/) || [""])[0];
    const name = await p.evaluate(() => { const a = document.querySelector(".mb-wtop"); return a.getAttribute("aria-label") || a.textContent.replace(/\s+/g, " ").trim(); });
    ok(num && name.indexOf(num) > -1 && !(await p.getAttribute(".mb-wtop", "aria-label")), "the trend link's name contains its visible number (" + name + ")");
    ok(await p.getByRole("link", { name: new RegExp(num.replace(".", "\\.") + " ?lb") }).count() >= 1, "getByRole finds the trend link by its number " + num);
    ok(!m.errors.length, "focus kept: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }

  console.log("5. One h1 and its own title in every state");
  {
    const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
    for (const v of VIEWS) {
      await p.goto(m.BASE + url(v)); await settle(p);
      const h = await h1s(p), t = await p.title();
      ok(h.length === 1 && t === TITLE[v] + " | Bodymath.io", (v || "home") + ": one h1 (" + h.join(" / ") + ") and title '" + t + "'");
    }
    await p.goto(m.BASE + "/profile/character/"); await settle(p);
    let h = await h1s(p); ok(h.length === 1 && h[0] === "Edit profile" && (await p.title()) === "Edit profile | Bodymath.io", "character: one h1 'Edit profile' and title '" + (await p.title()) + "'");
    await m.ctx.close();
    const s = await member(b, { seed: "established", reduced: true, signedIn: false }); const q = s.page;
    for (const path of ["/profile/", "/profile/character/"]) {
      await q.goto(s.BASE + path); await settle(q);
      h = await h1s(q); ok(h.length === 1 && /Sign in/.test(h[0]), "signed out " + path + ": one h1 (" + h.join(" / ") + ")");
    }
    await s.ctx.close();
    const slow = await member(b, { seed: "established", reduced: true, delay: 4000 });
    await slow.page.goto(slow.BASE + "/profile/?view=goals"); await sleep(1200);
    h = await h1s(slow.page);
    ok(h.length === 1 && (await slow.page.getAttribute("#profile", "aria-busy")) === "true" && (await slow.page.title()) === "Current goals | Bodymath.io", "loading: one h1 (" + h.join(" / ") + "), #profile aria-busy, the view's title");
    await slow.ctx.close();
    // not available: the accounts switch off (the live host)
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.route("https://www.bodymath.io/**", async (route) => { const u = new URL(route.request().url()); if (u.pathname.startsWith("/ingest/")) return route.fulfill({ status: 204, body: "" }); route.fulfill({ response: await route.fetch({ url: BASE + u.pathname + u.search }) }); });
    const n = await ctx.newPage();
    for (const path of ["/profile/", "/profile/character/"]) {
      await n.goto("https://www.bodymath.io" + path); await sleep(1600);
      h = await h1s(n);
      ok(/aren.t available/.test(await n.textContent("#profile")) && h.length === 1, "not available " + path + ": one h1 (" + h.join(" / ") + ")");
    }
    await ctx.close();
  }

  console.log("6. The units preference on Profile");
  {
    const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/profile/?view=settings"); await settle(p);
    await p.click("[data-unit=kg]"); await sleep(600);
    ok(m.db.profiles[0].preferred_unit === "kg", "kg is saved as the preference");
    await p.goto(m.BASE + "/profile/"); await settle(p);
    const big = (await p.textContent("#mb-wcard .mb-big")).replace(/\s+/g, " ");
    const goal = (await p.textContent(".pf-gcol[data-hl='g:weight']")).replace(/\s+/g, " ").trim();
    const logged = (await p.textContent("#mb-wcard .mb-logged").catch(() => "")).replace(/\s+/g, " ");
    ok(/9\d\.\d ?kg/.test(big), "the trend is in kg (" + big.trim() + ")");
    ok(/89\.8/.test(goal) && /kg/.test(goal), "the goal is 89.8 kg (from 198 lb) (" + goal + ")");
    ok(/9\d\.\d kg logged today/.test(logged), "today's weigh-in is shown in kg (" + logged.trim() + ")");
    await p.goto(m.BASE + "/profile/?view=goals"); await settle(p);
    const g = (await p.textContent(".mb-card.mb-main .mb-big")).replace(/\s+/g, " ");
    ok(/89\.8 ?kg/.test(g), "Current goals: 89.8 kg (" + g.trim() + ")");
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    ok(/kg/.test(await p.textContent("#tracker")), "Weight shows kg too");
    ok(!m.errors.length, "units: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }

  console.log("7. Scoped axe on every view and sheet (390, 1280); full page only known gaps");
  for (const width of [390, 1280]) {
    const m = await member(b, { seed: "established", width, reduced: true }); const p = m.page;
    for (const v of VIEWS) {
      await p.goto(m.BASE + url(v)); await settle(p);
      await axeCheck(p, width + " " + (v || "home"), AXE_PAGE);
    }
    await p.goto(m.BASE + "/profile/"); await settle(p);
    const full = await axe(p, ["html"]);
    ok(!full.length, width + " home: the full-page run finds nothing outside tests/a11y-known-gaps.json" + (full.length ? " " + full.map((x) => x.id + " @ " + x.targets.slice(0, 3).join(", ")).join(" | ") : ""));
    await p.click("[data-hist='s:tdee']"); await sleep(400);
    await axeCheck(p, width + " history sheet", ["dialog[open]"]);
    await p.keyboard.press("Escape"); await sleep(300);
    await p.click("#mb-wcard [data-act=log]"); await sleep(400);
    await axeCheck(p, width + " log-weight sheet", ["dialog[open]"]);
    await p.keyboard.press("Escape"); await sleep(400);
    await p.goto(m.BASE + "/profile/?view=results"); await settle(p);
    await p.click(".mb-row[data-res]"); await sleep(400);
    await axeCheck(p, width + " result sheet", ["dialog[open]"]);
    await p.keyboard.press("Escape"); await sleep(400);
    await p.goto(m.BASE + "/profile/?view=settings"); await settle(p);
    await p.click("[data-act=delete]"); await sleep(400);
    await axeCheck(p, width + " delete sheet", ["dialog[open]"]);
    await p.keyboard.press("Escape"); await sleep(400);
    await p.goto(m.BASE + "/profile/character/"); await settle(p);
    await axeCheck(p, width + " character", AXE_PAGE);
    ok(!m.errors.length, width + " axe: no page errors " + m.errors.join("; "));
    await m.ctx.close();
    const s = await member(b, { seed: "established", width, reduced: true, signedIn: false });
    await s.page.goto(s.BASE + "/profile/"); await settle(s.page);
    await axeCheck(s.page, width + " signed-out panel", ["#profile"]);
    await s.ctx.close();
  }

  console.log("8. keepFocus fallback when the same-key control comes back disabled or hidden (C25)");
  {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 }); const p = await ctx.newPage();
    await p.goto(BASE + "/404.html");
    await p.setContent('<main><div id="box"></div><button id="outside">outside</button></main>');
    await p.addScriptTag({ url: BASE + "/assets/js/profile-common.js" });
    const r = await p.evaluate(() => {
      const P = window.BMProfile, box = document.getElementById("box"), out = {};
      // the redraw: the same data-act/data-v button comes back with `attr` (disabled, hidden, ...), plus `extra`
      const draw = (attr, extra) => {
        box.innerHTML = "<h1>View</h1>" + (extra || "") + '<button data-act="pick" data-v="a"' + (attr ? " " + attr : "") + ">A</button><button data-act=\"other\">B</button>";
      };
      const run = (attr, extra) => {
        draw(); box.querySelector('[data-act="pick"]').focus();
        P.keepFocus(box, () => draw(attr, extra));
        const a = document.activeElement;
        return a.hasAttribute("data-focus-fallback") ? "fallback" : a.tagName === "H1" ? "h1" : a.getAttribute("data-act") === "pick" ? "same" : (a.id || a.tagName);
      };
      const FB = '<p data-focus-fallback tabindex="-1">fallback</p>';
      out.control = run("", FB);
      out.disabledFb = run("disabled", FB);
      out.disabledH1 = run("disabled");
      out.h1Tab = box.querySelector("h1").getAttribute("tabindex");
      out.hiddenAttrFb = run("hidden", FB);
      out.hiddenAttrH1 = run("hidden");
      out.displayNoneFb = run('style="display:none"', FB);
      out.displayNoneH1 = run('style="display:none"');
      // a hidden wrapper (display:none on an ancestor) counts as hidden too
      draw(); box.querySelector('[data-act="pick"]').focus();
      P.keepFocus(box, () => { box.innerHTML = '<h1>View</h1>' + FB + '<div style="display:none"><button data-act="pick" data-v="a">A</button></div>'; });
      out.hiddenParentFb = document.activeElement.hasAttribute("data-focus-fallback") ? "fallback" : document.activeElement.tagName;
      // focus outside the container: nothing changes, even when the redraw disables the control
      draw(); document.getElementById("outside").focus();
      P.keepFocus(box, () => draw("disabled", FB));
      out.outside = document.activeElement.id;
      return out;
    });
    ok(r.control === "same", "keepFocus control case: an enabled, visible same-key control gets focus back (" + r.control + ")");
    ok(r.disabledFb === "fallback", "keepFocus: the same-key control comes back disabled -> [data-focus-fallback] gets focus (" + r.disabledFb + ")");
    ok(r.disabledH1 === "h1" && r.h1Tab === "-1", "keepFocus: disabled and no fallback -> the view's h1, made focusable with tabindex=-1 (" + r.disabledH1 + ", tabindex " + r.h1Tab + ")");
    ok(r.hiddenAttrFb === "fallback", "keepFocus: the same-key control comes back with the hidden attribute -> [data-focus-fallback] (" + r.hiddenAttrFb + ")");
    ok(r.hiddenAttrH1 === "h1", "keepFocus: hidden attribute and no fallback -> the view's h1 (" + r.hiddenAttrH1 + ")");
    ok(r.displayNoneFb === "fallback", "keepFocus: the same-key control comes back display:none -> [data-focus-fallback] (" + r.displayNoneFb + ")");
    ok(r.displayNoneH1 === "h1", "keepFocus: display:none and no fallback -> the view's h1 (" + r.displayNoneH1 + ")");
    ok(r.hiddenParentFb === "fallback", "keepFocus: the same-key control inside a display:none wrapper -> [data-focus-fallback] (" + r.hiddenParentFb + ")");
    ok(r.outside === "outside", "keepFocus: focus outside the container stays where it is when the redraw disables the control (" + r.outside + ")");
    await ctx.close();
  }

  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();

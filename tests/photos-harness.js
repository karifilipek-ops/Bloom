// Shared setup for the photo and measurement browser suites (tests/photos-*.browser.js): the seeded fake project
// (tests/fake-supabase.js), a signed-in page on the test site, and small helpers. tests/body.browser.js keeps its own
// copy (it predates this file); new photo suites use this one so they don't all edit body.browser.js.
//   const H = require("./photos-harness.js"); const t = H.counter();
//   const { ctx, p, db } = await H.open(browser, { path: "/progress-photos/", sessions: [[30, "s1"]], photos: [["s1", "front", "exif.jpg"]] });
// Network: only the page origin (BASE) and the fake project host are used; nothing leaves the machine. Requiring this
// file turns on tests/lib/no-network.js for every browser the suite launches (a request to any other host is aborted),
// and counter().done() prints its check, "network: no request left this machine", before the totals.
"use strict";
const { devices, chromium } = require("playwright");
const NN = require("./lib/no-network.js");
NN.guard(chromium);
const fs = require("fs"), path = require("path");
const F = require("./fake-supabase.js");

const BASE = process.env.BASE || "http://localhost:8765";
const STG = "https://stagingtestref.supabase.co";
const UID = "11111111-2222-3333-4444-555555555555";
const FIX = path.join(__dirname, "fixtures/photos");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const iso = (off) => { const d = new Date(); d.setDate(d.getDate() - off); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
// Seeded dates keep clear of the fixtures' own dates (the EXIF day 2026-11-20 and the days beside it).
const FIXED_DAYS = ["2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21"];
const clear = (off) => { while (FIXED_DAYS.includes(iso(off))) off++; return off; };
const D30 = clear(30), D60 = clear(60);
const img = (n) => fs.readFileSync(path.join(FIX, n));

// pass/fail counter printing the "  ok  " / "  FAIL" lines run-browser.js and the coverage check read
function counter() {
  const t = { pass: 0, fail: 0 };
  t.ok = (c, m) => { if (c) { t.pass++; console.log("  ok  ", m); } else { t.fail++; console.log("  FAIL", m); } };
  t.done = () => { NN.report(t.ok); console.log(t.pass + " passed, " + t.fail + " failed"); process.exit(t.fail ? 1 : 0); };
  return t;
}

// o.sessions: [[daysBack, id]], o.photos: [[sessionId, angle, fixtureFile]], o.ms: measurement rows, o.weights: false
// for none; o.dbOpts is passed to F.makeDb (member, consent, ...).
function seed(o = {}) {
  const weights = [];
  if (o.weights !== false) for (let i = 70; i >= 0; i -= 2) weights.push({ id: "w" + i, user_id: UID, logged_on: iso(i), weight: +(190 - (70 - i) * 0.08).toFixed(1), unit: "lb" });
  const ms = (o.ms || []).map((m, i) => Object.assign({ id: "m" + i, user_id: UID, side: null }, m));
  const files = {}, photos = [], sessions = (o.sessions || []).map(([off, id]) => ({ id, user_id: UID, taken_on: iso(off) }));
  (o.photos || []).forEach(([sid, angle, file], i) => {
    const p = UID + "/" + sid + "_" + angle + ".jpg", t = UID + "/" + sid + "_" + angle + "_t.jpg";
    const body = img(file || "exif.jpg");
    files[p] = { type: "image/jpeg", body }; files[t] = { type: "image/jpeg", body };
    photos.push({ id: "ph" + i, user_id: UID, session_id: sid, angle, path: p, thumb_path: t, mask_path: null, width: 450, height: 600, adjust: {}, source: "upload", captured_at: null });
  });
  return F.makeDb(Object.assign({ tables: { weight_log: weights, body_measurements: ms, progress_photo_sessions: sessions, progress_photos: photos, profiles: [{ user_id: UID, display_name: "Tony", character: { id: "kiki" } }] }, files }, o.dbOpts || {}));
}

// A signed-in page. o.desktop: 1280x900 (else iPhone 13); o.viewport overrides; o.path (default /profile/);
// o.wait ms after load (default 2200); o.init: an init script; o.ctxOpts: extra context options; o.before(ctx, db): an
// async hook run before the page opens (routes, ctx.clock.install); o.base: another site origin (default BASE), such as
// tests/serve-vercel.js's VERCEL_BASE.
async function open(b, o = {}) {
  const db = o.db || seed(o);
  const view = o.viewport ? { viewport: o.viewport, deviceScaleFactor: 1, isMobile: false, hasTouch: false } : o.desktop ? { viewport: { width: 1280, height: 900 } } : devices["iPhone 13"];
  const ctx = await b.newContext(Object.assign({}, view, { reducedMotion: "reduce", acceptDownloads: true, permissions: o.noCam ? [] : ["camera"] }, o.ctxOpts || {}));
  await F.install(ctx, STG, db, UID, o.installOpts || {});
  if (o.before) await o.before(ctx, db);          // routes or a clock that must be in place before the page loads
  if (o.init) await ctx.addInitScript(o.init);
  await ctx.route("**/api/habits/env", (r) => r.fulfill({ contentType: "application/javascript", body: o.envOff ? 'window.BM_HABITS_ENV={"enabled":false};' : `window.BM_HABITS_ENV={"enabled":true,"supabaseUrl":"${STG}","supabaseKey":"k"};` }));
  await ctx.route("**/ingest/**", (r) => r.fulfill({ status: 204, body: "" }));
  await ctx.addInitScript(([s, signedOut]) => {
    window.__BM_ANALYTICS_TEST = true;
    if (!signedOut && !sessionStorage.getItem("seeded")) { localStorage.setItem("sb-stagingtestref-auth-token", JSON.stringify(s)); sessionStorage.setItem("seeded", "1"); }
  }, [F.session(UID, "t@example.com"), !!o.signedOut]);
  const p = await ctx.newPage(); const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto((o.base || BASE) + (o.path || "/profile/")); await sleep(o.wait == null ? 2200 : o.wait);
  return { ctx, p, db, errors };
}
// 48px target scan (F11). tests/lib/hitbox.js (C22, the Profile session's) is not on this branch, so this is a small
// equivalent: every visible interactive control inside the scope selectors is measured by its hit box (the element's
// box united with absolutely placed ::before/::after boxes; for a checkbox or radio, its label's box; a hidden file
// input is skipped, its visible label is measured instead). Controls inside an inert subtree are not reachable and are
// skipped. Returns the list of controls under min px, as "description WxH".
// pending (optional): [{ sel, tag }] controls whose 48px change waits on a screenshots-first approval. An under-48
// control matching one is returned in .pending (not .small); every control matching one is listed in .seen with its
// size, so a caller can tell when an entry is stale. With pending given, the result is { small, pending, seen }.
async function targets48(p, scopes, min = 48, pending) {
  return p.evaluate(([scopes, min, pending]) => {
    const vis = (e) => { const cs = getComputedStyle(e); const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none" && !e.closest("[inert], [hidden], .sr-only, [aria-hidden=true]"); };
    const pseudo = (e, r, which) => {
      const cs = getComputedStyle(e, which); if (!cs || cs.content === "none" || cs.content === "normal" || cs.position !== "absolute") return null;
      const w = parseFloat(cs.width), h = parseFloat(cs.height); if (!(w > 0 && h > 0)) return null;
      const l = parseFloat(cs.left), t = parseFloat(cs.top); if (isNaN(l) || isNaN(t)) return null;
      const ml = parseFloat(cs.marginLeft) || 0, mt = parseFloat(cs.marginTop) || 0;
      return { left: r.left + l + ml, top: r.top + t + mt, right: r.left + l + ml + w, bottom: r.top + t + mt + h };
    };
    const hit = (e) => {
      const r = e.getBoundingClientRect(); let b = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      for (const w of ["::before", "::after"]) { const q = pseudo(e, r, w); if (q) b = { left: Math.min(b.left, q.left), top: Math.min(b.top, q.top), right: Math.max(b.right, q.right), bottom: Math.max(b.bottom, q.bottom) }; }
      return { w: b.right - b.left, h: b.bottom - b.top };
    };
    const SEL = "button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=slider], [tabindex]:not([tabindex='-1'])";
    const seen = new Set(), small = [], pend = [], seenP = [];
    for (const sc of scopes) for (const root of document.querySelectorAll(sc)) for (const e of [root, ...root.querySelectorAll(SEL)]) {
      if (!e.matches(SEL) || seen.has(e)) continue; seen.add(e);
      let t = e;
      if (e.matches("input[type=checkbox], input[type=radio]")) t = e.closest("label") || (e.id && document.querySelector('label[for="' + e.id + '"]')) || e;
      else if (e.matches("input[type=file]")) { t = e.closest("label"); if (!t) continue; }
      if (!vis(t)) continue;
      const h = hit(t), under = h.w < min - 0.5 || h.h < min - 0.5;
      const pe = pending && pending.find((x) => t.matches(x.sel) || e.matches(x.sel));
      if (pe) { seenP.push({ sel: pe.sel, under }); if (under) pend.push(pe.tag + " " + pe.sel + ": " + (t.getAttribute("aria-label") || (t.textContent || "").replace(/\s+/g, " ").trim().slice(0, 24) || t.tagName.toLowerCase()) + " " + Math.round(h.w) + "x" + Math.round(h.h)); continue; }
      if (under) small.push((t.getAttribute("aria-label") || (t.textContent || "").replace(/\s+/g, " ").trim().slice(0, 24) || t.tagName.toLowerCase()) + " [" + (typeof t.className === "string" ? t.className : t.tagName) + "] " + Math.round(h.w) + "x" + Math.round(h.h));
    }
    return pending ? { small, pending: pend, seen: seenP } : small;
  }, [[].concat(scopes), min, pending || null]);
}

// axe-core (C18: the pinned devDependency, loaded with require.resolve) with the WCAG 2.2 AA tags. Returns the
// violations as short strings ("rule-id: target, target"). Runs on the whole document unless a context is given.
// o.known: [{ rule, related }]: a node of that rule whose related nodes all match the selector `related` is a known,
// reported gap, returned in .known instead of the violations (the caller prints it).
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];
async function axe(p, context, o = {}) {
  if (!(await p.evaluate(() => !!window.axe))) await p.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
  const r = await p.evaluate(async ([tags, context, known]) => {
    const r = await window.axe.run(context || document, { runOnly: { type: "tag", values: tags }, resultTypes: ["violations"] });
    const isKnown = (v, n) => known.some((k) => {
      if (k.rule !== v.id) return false;
      const rel = [].concat(...[].concat(n.any, n.all, n.none).map((c) => (c.relatedNodes || []).map((x) => x.target.join(" "))));
      return rel.length > 0 && rel.every((sel) => { const e = document.querySelector(sel); return !!e && e.matches(k.related); });
    });
    const out = [], kn = [];
    for (const v of r.violations) {
      const bad = v.nodes.filter((n) => !isKnown(v, n)), ok = v.nodes.filter((n) => isKnown(v, n));
      const fmt = (ns) => v.id + ": " + ns.slice(0, 4).map((n) => n.target.join(" ")).join(", ") + (ns.length > 4 ? " (+" + (ns.length - 4) + ")" : "");
      if (bad.length) out.push(fmt(bad)); if (ok.length) kn.push(fmt(ok));
    }
    return { out, kn };
  }, [AXE_TAGS, context || null, o.known || []]);
  const res = r.out; res.known = r.kn; return res;
}
const text = (p, s) => p.textContent(s).then((t) => (t || "").replace(/\s+/g, " ").trim()).catch(() => "");

module.exports = { F, BASE, STG, UID, FIX, sleep, iso, D30, D60, img, counter, seed, open, text, targets48, axe, AXE_TAGS };

// Habits accessibility (H9), in the members layout on the members stand-in (tests/members-harness.js). Synthetic data only.
//   python3 -m http.server 8765   (in the repo), then   BASE=http://localhost:8765 node tests/habits/a11y.browser.js
// Prints "N passed, M failed"; exits 1 when anything failed. A11Y_REPORT=1 also prints every finding as JSON.
//
// For each view at 360, 390 and 1280 wide: axe-core (WCAG 2.0/2.1 A and AA, 2.2 AA; the color-contrast nodes axe leaves
// undecided are measured on screen) and a 48 px scan of every visible interactive element in #habits, the tab bar, the
// Undo bar and the page header (with the skip link). Then the date line at 360, keyboard-only
// check-off focus, reduced motion, and the names screen readers hear (+amount buttons, the Undo bar, progress bars).
//
// KNOWN_GAPS lists the findings whose fix is visual (colour or size) and so waits for Tony's screenshots-first approval
// on a side branch. The suite asserts that exactly those gaps fail: a finding not on the list fails the run, and so
// does a gap that no longer shows anywhere (take it off the list in the commit that fixes it).
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const { member, SEEDS } = require("../members-harness");
const { hitbox } = require("../lib/hitbox");
const L = require(path.join(__dirname, "..", "..", "assets/js/habits/logic.js"));

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const REPORT = !!process.env.A11Y_REPORT;

// axe-core from the one pinned copy (root package.json devDependencies, CONTRACTS C18)
const AXE = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const WIDTHS = [360, 390, 1280];

// Findings that need a visual change (side branch, screenshots first). check: "axe:<rule id>" or "target48".
// selector: the elements it covers (CSS, matched with Element.matches). fixedOn: the side branch that fixes it.
const KNOWN_GAPS = [
  // (the shared members header's brand, Back and Settings, and the site's account button, reach 48 x 48 through
  // A3b's invisible hit areas in members.css and auth.css: no longer gaps)
];

// Inline text links that only need to be 48 px tall (WCAG 2.5.8's inline exception), reviewed one by one.
const INLINE_OK = [
  ".hb-row .hb-name",          // a habit's name in its row opens it; the row's check/+ button is the 48 x 48 target
  ".hb-card h3 > button",      // a weekly goal's name in its card heading (Log a session is the full-width target)
  ".hb-link",                  // underlined text buttons: Undo, Edit amount, Retry, Skip today, Pause this week, back links
  ".mb-link",                  // 'Choose a different habit'
];

// four daily habits (one an amount), a weekly goal and an archived habit; Steps has 6,000 of 8,000 today
function seedFor(today) {
  return () => {
    const s = SEEDS.notToday(), st = L.addDays(today, -30);
    const H = (id, name, tpl, icon, kind, unit, qa, so, x) => Object.assign({ id, user_id: "U", name, template: tpl, icon, color: "lavender", kind, unit, quick_add: qa, cadence: "daily", start_date: st,
      archived_at: null, archived_on: null, reminder_enabled: false, reminder_time: null, reminder_days: null, reminder_paused: false, sort_order: so, version: 1 }, x || {});
    s.habits = [H("h1", "Take creatine", "creatine", "jar", "binary", null, null, 1), H("h2", "Read", "read", "book", "binary", null, null, 2),
      H("h3", "Steps", "steps", "steps", "amount", "steps", 1000, 3), H("h4", "Journal", "journal", "pen", "binary", null, null, 4),
      H("h5", "Gym", "gym", "dumbbell", "binary", null, null, 5, { cadence: "weekly" }),
      H("h6", "Stretch", "stretch", "check", "binary", null, null, 6, { archived_at: L.addDays(today, -4) + "T09:00:00Z", archived_on: L.addDays(today, -3) }),
      H("h7", "Floss", "check", "check", "binary", null, null, 7, { archived_at: today + "T09:00:00Z", archived_on: L.addDays(today, 1) })];   // archived today (A10: Undo archive)
    s.habit_revisions = s.habits.map((h) => ({ habit_id: h.id, user_id: "U", effective_from: st, target: h.kind === "amount" ? 8000 : h.cadence === "weekly" ? 3 : 1, days: 127 }));
    const E = (h, d, v) => ({ user_id: "U", habit_id: h, local_date: L.addDays(today, -d), value: v, skipped: false, version: 1 });
    s.habit_entries = [E("h3", 0, 6000), E("h1", 1, 1), E("h1", 2, 1), E("h2", 1, 1), E("h3", 1, 8000), E("h5", 8, 1), E("h5", 9, 1), E("h6", 5, 1), E("h6", 6, 1)];
    s.habit_week_pauses = [];
    return s;
  };
}
const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10);
async function open(b, o = {}) {
  const today = o.clockAt != null ? utcDay(o.clockAt) : utcDay(Date.now());
  const m = await member(b, Object.assign({ tester: true, reduced: o.reduced !== false, seed: seedFor(today) }, o));
  if (o.clockAt != null) await m.clock(o.clockAt);
  await m.page.goto(m.BASE + "/habits/" + (o.qs || ""));
  await m.page.waitForSelector(o.wait || ".hb-daypanel", { timeout: 15000 });
  await sleep(600);
  m.today = today;
  return m;
}
const row = (p, name) => p.locator(".hb-row", { hasText: name }).first();
async function tap(p, loc) { await loc.evaluate((e) => e.scrollIntoView({ block: "center" })); const bx = await loc.boundingBox(); await p.mouse.click(bx.x + bx.width / 2, bx.y + bx.height / 2); }

// a PNG screenshot (8-bit RGB or RGBA, not interlaced, as Playwright writes them) as { w, h, px: RGBA bytes }
function decodePng(buf) {
  const zlib = require("zlib");
  let o = 8, w = 0, h = 0, type = 0; const idat = [];
  while (o < buf.length) {
    const len = buf.readUInt32BE(o), t = buf.toString("ascii", o + 4, o + 8), d = buf.subarray(o + 8, o + 8 + len);
    if (t === "IHDR") { w = d.readUInt32BE(0); h = d.readUInt32BE(4); type = d[9]; if (d[8] !== 8 || d[12] !== 0 || (type !== 2 && type !== 6)) throw new Error("unexpected PNG format"); }
    else if (t === "IDAT") idat.push(d); else if (t === "IEND") break;
    o += 12 + len;
  }
  const bpp = type === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * bpp, px = Buffer.alloc(w * h * 4);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let x = 0; x < stride; x++) {
      const A = x >= bpp ? line[x - bpp] : 0, B = prev[x], C = x >= bpp ? prev[x - bpp] : 0;
      const pr = () => { const q = A + B - C, pa = Math.abs(q - A), pb = Math.abs(q - B), pc = Math.abs(q - C); return pa <= pb && pa <= pc ? A : pb <= pc ? B : C; };
      line[x] = (line[x] + (f === 1 ? A : f === 2 ? B : f === 3 ? (A + B) >> 1 : f === 4 ? pr() : 0)) & 255;
    }
    for (let x = 0; x < w; x++) { px[(y * w + x) * 4] = line[x * bpp]; px[(y * w + x) * 4 + 1] = line[x * bpp + 1]; px[(y * w + x) * 4 + 2] = line[x * bpp + 2]; px[(y * w + x) * 4 + 3] = bpp === 4 ? line[x * bpp + 3] : 255; }
    prev = line;
  }
  return { w, h, px };
}
// the WCAG contrast ratio of two colours given as [r, g, b] (0-255) or rgb()/rgba() strings (alpha ignored)
function contrast(fg, bg) {
  const lum = (c) => { const [r, g, b] = (typeof c === "string" ? c.match(/[\d.]+/g) : c).slice(0, 3).map((v) => { v = +v / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const a = lum(fg), b = lum(bg); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

// axe on the whole page; each violating node comes back with the CSS selectors of the known gaps it matches.
// color-contrast nodes axe could not decide ("incomplete": text over another element, a gradient, a pseudo-element,
// a glyph) are measured here from the rendered page: with that text made transparent, a screenshot gives the
// background under the text's own line boxes; the text colour (its alpha and every ancestor's opacity applied) is
// laid over each background pixel, and the contrast that at least 90% of those pixels reach must be AA (4.5:1; 3:1 for
// large text, and for a lone symbol hidden from screen readers, a graphic under 1.4.11). Below that it is a finding,
// matched against KNOWN_GAPS like any axe violation. A node that can't be measured at all is a finding too (unmeasured).
async function axe(p) {
  if (!(await p.evaluate(() => !!window.axe))) await p.addScriptTag({ content: AXE });
  const raw = await p.evaluate(async ({ tags, gaps }) => {
    const r = await window.axe.run(document, { runOnly: { type: "tag", values: tags }, resultTypes: ["violations", "incomplete"] });
    const out = [];
    const gapsFor = (id, el) => gaps.filter((g) => g.check === "axe:" + id && el && el.matches(g.selector)).map((g) => g.selector);
    for (const v of r.violations) for (const n of v.nodes) {
      const el = document.querySelector(n.target[0]);
      out.push({ check: "axe:" + v.id, target: n.target.join(" "), html: n.html.slice(0, 120), summary: (n.failureSummary || "").split("\n").slice(1, 2).join(""), gaps: gapsFor(v.id, el) });
    }
    let k = 0;
    for (const v of r.incomplete.filter((x) => x.id === "color-contrast")) for (const n of v.nodes) {
      const el = document.querySelector(n.target[0]);
      if (!el) continue;
      const cs = getComputedStyle(el), m = (cs.color.match(/[\d.]+/g) || [0, 0, 0]).map(Number);
      let opacity = m.length > 3 ? m[3] : 1;
      for (let e = el; e && e.nodeType === 1; e = e.parentElement) opacity *= +getComputedStyle(e).opacity;
      el.setAttribute("data-a11y-cc", String(k));
      const size = parseFloat(cs.fontSize), bold = (+cs.fontWeight || 400) >= 700;
      // a lone symbol hidden from screen readers (a cell's ✓ × ○ ·, its state read out from the hb-sr text next to it) is a
      // graphic, not text: WCAG 1.4.11's 3:1. Letters and digits stay text.
      const glyph = !!el.closest('[aria-hidden="true"]') && /^[^\p{L}\p{N}]$/u.test(el.textContent.trim());
      out.push({ incomplete: k++, sel: n.target[0], check: "axe:color-contrast", target: n.target.join(" "), html: n.html.slice(0, 120), fg: m.slice(0, 3), alpha: opacity,
        large: size >= 24 || (bold && size >= 18.66), glyph, why: ((n.any[0] || {}).data || {}).messageKey || "", gaps: gapsFor("color-contrast", el) });
    }
    return out;
  }, { tags: TAGS, gaps: KNOWN_GAPS });
  const todo = raw.filter((f) => f.incomplete !== undefined);
  if (todo.length) {
    const hide = await p.addStyleTag({ content: "[data-a11y-cc], [data-a11y-cc] * { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; caret-color: transparent !important; }" });
    const shots = new Map();
    for (const f of todo) {
      // the text's line boxes, in the viewport and not under anything else (the tab bar, a sticky footer), at the middle
      // and 1 px inside each corner, so a box cut by the tab bar's edge doesn't measure the tab bar as its background:
      // scrolled to the middle of the screen first when they aren't; a box still covered there is left out
      // the node is found by its mark, or (when a render replaced it since axe ran) again by axe's own selector for it and
      // marked again (requeried: screenshots taken before that showed its text, so they are taken afresh); when neither
      // finds it, it left the page mid-check: { gone }, reported as a finding below
      const boxes = async (scroll) => p.evaluate(({ i, sel, scroll }) => {
        const mine = document.querySelector('[data-a11y-cc="' + i + '"]'), el = mine || (sel ? document.querySelector(sel) : null);
        if (!el) return { gone: true };
        el.setAttribute("data-a11y-cc", String(i));
        if (scroll) el.scrollIntoView({ block: "center" });
        const out = [], tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let hidden = false;
        for (let t; (t = tw.nextNode());) {
          if (!t.textContent.trim()) continue;
          const rg = document.createRange(); rg.selectNodeContents(t);
          for (const b of rg.getClientRects()) {
            if (!(b.width > 0 && b.height > 0)) continue;
            const on = (x, y) => { const e = document.elementFromPoint(x, y); return !!(e && (e === el || el.contains(e))); };
            const shown = b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight && on((b.left + b.right) / 2, (b.top + b.bottom) / 2) &&
              on(b.left + 1, b.top + 1) && on(b.right - 1, b.top + 1) && on(b.left + 1, b.bottom - 1) && on(b.right - 1, b.bottom - 1);
            if (shown) out.push([b.left, b.top, b.right, b.bottom]); else hidden = true;
          }
        }
        return { out, hidden, requeried: !mine, sy: scrollY, vw: innerWidth };
      }, { i: f.incomplete, sel: f.sel, scroll: !!scroll });
      let b = await boxes(false);
      if (b.hidden) b = await boxes(true);
      if (b.gone) { f.gone = true; continue; }
      if (b.requeried) shots.clear();
      if (!b.out.length) continue;
      if (!shots.has(b.sy)) shots.set(b.sy, decodePng(await p.screenshot({ type: "png", animations: "disabled", caret: "hide" })));
      const img = shots.get(b.sy), dpr = img.w / b.vw, list = [];
      for (const [l, t, r, bt] of b.out) for (let y = Math.max(0, Math.floor(t * dpr)); y < Math.min(img.h, Math.ceil(bt * dpr)); y++)
        for (let x = Math.max(0, Math.floor(l * dpr)); x < Math.min(img.w, Math.ceil(r * dpr)); x++) {
          const q = (y * img.w + x) * 4, bg = [img.px[q], img.px[q + 1], img.px[q + 2]];
          list.push(contrast(f.fg.map((c, j) => c * f.alpha + bg[j] * (1 - f.alpha)), bg));
        }
      if (!list.length) continue;
      list.sort((x, y) => x - y);
      f.cr = list[Math.floor(list.length * 0.1)];
    }
    await hide.evaluate((e) => { e.remove(); document.querySelectorAll("[data-a11y-cc]").forEach((x) => x.removeAttribute("data-a11y-cc")); });
  }
  const out = [];
  for (const f of raw) {
    if (f.incomplete === undefined) { out.push(f); continue; }
    // a node axe left undecided that couldn't be measured either (its text covered everywhere, or no text on screen) is a
    // finding of its own, never on KNOWN_GAPS: the run fails and names it
    // a node that left the page between axe's run and the measuring (removed, or replaced by a render axe's selector no
    // longer matches) is a finding too, never skipped: the view was not held still for its check
    if (f.gone) {
      out.push({ check: "axe:color-contrast-gone", target: f.target, html: f.html, gaps: [],
        summary: "axe left its contrast undecided, and the node was gone from the page before it could be measured (removed or re-rendered mid-check)" });
      continue;
    }
    if (f.cr === undefined) {
      out.push({ check: "axe:color-contrast-unmeasured", target: f.target, html: f.html, gaps: [],
        summary: "axe incomplete (" + (f.why || "undecided") + "), and no uncovered text of it on screen to measure" });
      continue;
    }
    const need = f.large || f.glyph ? 3 : 4.5;
    if (f.cr >= need) continue;
    out.push({ check: f.check, target: f.target, html: f.html, gaps: f.gaps,
      summary: "axe incomplete (" + (f.why || "undecided") + "), measured on screen: " + f.cr.toFixed(2) + ":1 for 90% of the text's area, needs " + need + ":1" });
  }
  return out;
}

// every visible interactive element in #habits, the tab bar, the Undo bar, a visible toast and the page header (the
// shared members header with its brand, Back and Settings, or Habits' own header with its brand and links, and the
// site's account button; the skip link is measured while it has focus, as that is when it shows): its box must be at
// least 48 x 48 (inline text links on INLINE_OK: 48 tall). A control still under 48 here is measured again through
// tests/lib/hitbox.js (CONTRACTS C22, A3b): the element's box united with its ::before and ::after as the browser lays
// them out (transforms and auto offsets included), as every other members suite measures hit areas, again counted
// only where taps at its corners land on the element.
async function targets(p) {
  const out = await p.evaluate(({ gaps, inline }) => {
    const SEL = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=link], [role=switch], [role=tab], [role=checkbox], [role=radio], [tabindex]:not([tabindex="-1"])';
    const scopes = [...document.querySelectorAll("#habits, .mb-tabs, .mb-hbundo, .hb-toast:not([hidden]), .site-header, .hb-top, .bm-acct")];
    const seen = new Set(), out = [];
    const desc = (el) => el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).join(".") : "") +
      (el.dataset.act ? "[data-act=" + el.dataset.act + "]" : "") + ' "' + (el.getAttribute("aria-label") || el.textContent || el.value || "").trim().replace(/\s+/g, " ").slice(0, 30) + '"';
    const measure = (el) => {
      let box = el.getBoundingClientRect(), cs = getComputedStyle(el), at = el;
      if (cs.visibility === "hidden" || !el.getClientRects().length) return;
      // a visually hidden native input is tapped through its label
      if ((el.tagName === "INPUT") && (box.width <= 2 || box.height <= 2 || +cs.opacity === 0)) { const lb = el.closest("label") || (el.id && document.querySelector('label[for="' + el.id + '"]')); if (!lb) return; box = lb.getBoundingClientRect(); at = lb; }
      if (box.width === 0 && box.height === 0) return;
      // the tappable box includes an absolutely placed ::before / ::after (a hit area larger than the drawing), counted
      // only once a tap 2 px inside each corner of that larger box is seen to land on the element (or inside it)
      let wide = box;
      for (const pe of ["::before", "::after"]) {
        const ps = getComputedStyle(el, pe);
        if (ps.content === "none" || ps.position !== "absolute" || ps.pointerEvents === "none") continue;
        const ox = box.left + parseFloat(cs.borderLeftWidth), oy = box.top + parseFloat(cs.borderTopWidth);
        const pw = parseFloat(ps.width), ph = parseFloat(ps.height), l = ox + parseFloat(ps.left), t = oy + parseFloat(ps.top);
        if (!(pw > 0 && ph > 0) || isNaN(l) || isNaN(t)) continue;
        const L0 = Math.min(wide.left, l), T0 = Math.min(wide.top, t), R0 = Math.max(wide.right, l + pw), B0 = Math.max(wide.bottom, t + ph);
        wide = { left: L0, top: T0, right: R0, bottom: B0, width: R0 - L0, height: B0 - T0 };
      }
      if (wide !== box) {
        const sx = scrollX, sy = scrollY, r0 = el.getBoundingClientRect();
        el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
        const r1 = el.getBoundingClientRect(), dx = r1.left - r0.left, dy = r1.top - r0.top, I = 2;
        const hit = (x, y) => { const e = document.elementFromPoint(x + dx, y + dy); return !!(e && (e === el || el.contains(e))); };
        const lands = hit(wide.left + I, wide.top + I) && hit(wide.right - I, wide.top + I) && hit(wide.left + I, wide.bottom - I) && hit(wide.right - I, wide.bottom - I);
        scrollTo({ left: sx, top: sy, behavior: "instant" });
        if (lands) box = wide;
      }
      const w = Math.round(box.width * 10) / 10, h = Math.round(box.height * 10) / 10;
      const isInline = inline.some((s) => el.matches(s));
      const small = isInline ? h < 48 : (h < 48 || w < 48);
      if (!small) return;
      // measured again below through hitbox.js; a hidden input is measured through its label
      at.dataset.a11yHit = String(out.length);
      out.push({ check: "target48", target: desc(el), size: w + "x" + h, inline: isInline, focus: el.matches(".hb-skip"), gaps: gaps.filter((g) => g.check === "target48" && el.matches(g.selector)).map((g) => g.selector) });
    };
    for (const sc of scopes) for (const el of sc.querySelectorAll(SEL)) {
      if (seen.has(el) || el.matches(".hb-skip")) continue; seen.add(el);
      measure(el);
    }
    // the skip link shows only while it has focus: measured then
    for (const el of document.querySelectorAll(".hb-skip")) {
      const prev = document.activeElement;
      el.focus({ preventScroll: true }); measure(el);
      if (prev && prev.focus && prev !== document.body) prev.focus({ preventScroll: true }); else el.blur();
    }
    return out;
  }, { gaps: KNOWN_GAPS, inline: INLINE_OK });
  const kept = [];
  for (let i = 0; i < out.length; i++) {
    const f = out[i], sel = '[data-a11y-hit="' + i + '"]';
    // the skip link has a box only while it has focus
    const prev = f.focus ? await p.evaluateHandle((s) => { const a = document.activeElement; document.querySelector(s).focus({ preventScroll: true }); return a; }, sel) : null;
    let hb = await hitbox(p, sel);
    // as above: the larger box counts only where a tap 2 px inside each of its corners, at the middle of each edge and at
    // its centre lands on the element (or inside it), so a hit area split in two around a gap cannot pass
    const lands = await p.evaluate(([s, b]) => {
      const el = document.querySelector(s), sx = scrollX, sy = scrollY, r0 = el.getBoundingClientRect();
      el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
      const r1 = el.getBoundingClientRect(), dx = r1.left - r0.left, dy = r1.top - r0.top, I = 2;
      const hit = (x, y) => { const e = document.elementFromPoint(x + dx, y + dy); return !!(e && (e === el || el.contains(e))); };
      const xs = [b.x + I, b.x + b.w / 2, b.x + b.w - I], ys = [b.y + I, b.y + b.h / 2, b.y + b.h - I];
      const ok = xs.every((x) => ys.every((y) => hit(x, y)));
      scrollTo({ left: sx, top: sy, behavior: "instant" });
      return ok;
    }, [sel, hb]);
    if (!lands) hb = { w: 0, h: 0 };
    if (prev) await p.evaluate(([s, a]) => { if (a && a.focus && a !== document.body) a.focus({ preventScroll: true }); else document.querySelector(s).blur(); }, [sel, prev]);
    const w = Math.round(hb.w * 10) / 10, h = Math.round(hb.h * 10) / 10;
    if (f.inline ? h < 48 : (h < 48 || w < 48)) kept.push({ check: f.check, target: f.target, size: f.size + (lands && w + "x" + h !== f.size ? " (hit box " + w + "x" + h + ")" : ""), gaps: f.gaps });
  }
  await p.evaluate(() => document.querySelectorAll("[data-a11y-hit]").forEach((e) => { delete e.dataset.a11yHit; }));
  return kept;
}

const observed = new Set();   // known gaps seen failing somewhere ("check|selector")
const unknown = [];
async function audit(p, label) {
  const found = (await axe(p)).concat(await targets(p));
  const bad = found.filter((f) => !f.gaps.length);
  found.forEach((f) => f.gaps.forEach((g) => observed.add(f.check + "|" + g)));
  if (REPORT) console.log("REPORT " + label + " " + JSON.stringify(found));
  bad.forEach((f) => unknown.push(label + ": " + f.check + " " + f.target + (f.size ? " " + f.size : "") + (f.summary ? " (" + f.summary.trim() + ")" : "")));
  ok(!bad.length, label + ": no axe violations or small targets beyond the known gaps" + (bad.length ? " -> " + bad.map((f) => f.check + " " + f.target + (f.size ? " " + f.size : "")).join(" | ") : "") +
    (found.length - bad.length ? " (" + (found.length - bad.length) + " known)" : ""));
}

// the views that exist on this branch: [label, open options, then (page, m) -> reach the state]
const VIEWS = [
  // the bar goes 5 s after the tap, while axe and the contrast measure can take longer: the app's tests-only handle
  // (window.__habits.state) cancels that timer and keeps the bar up, and the check starts once the save has answered and
  // its render has landed (the bar shows the XP that tap earned), so nothing re-renders under the measure
  ["Today with the Undo bar", {}, async (p) => {
    const saved = p.waitForResponse((r) => /habit_set_done/.test(r.url()), { timeout: 5000 });
    await tap(p, row(p, "Read").locator(".hb-check")); await p.waitForSelector(".mb-hbundo", { timeout: 3000 });
    const held = await p.evaluate(() => { const S = window.__habits.state(); if (!S.undo) return false; clearTimeout(S.undoT); S.undo.until = Infinity; return true; });
    if (!held) throw new Error("the Undo bar was gone before it could be held for the check");
    await saved; await p.waitForSelector(".mb-hbundo .mb-hbundo-x", { timeout: 3000 }); await sleep(150);
  }],
  ["Progress", { qs: "?view=progress", wait: ".hb-counters" }],
  ["New: the template picker", { qs: "?view=new", wait: ".mb-tpl" }],
  ["New: the form", { qs: "?view=new", wait: ".mb-tpl" }, async (p) => { await p.click(".mb-hbown"); await p.waitForSelector(".mb-hbform", { timeout: 5000 }); await sleep(300); }],
  ["New: the form from a template", { qs: "?view=new", wait: ".mb-tpl" }, async (p) => { await p.click(".mb-tpl"); await p.waitForSelector(".mb-hbform", { timeout: 5000 }); await sleep(300); }],
  ["Edit a daily habit", { qs: "?view=edit&habit=h2", wait: "form[data-form=habit]" }],
  ["Edit a daily habit, push on (reminder switch)", { pushReady: true, pushEnabled: true, qs: "?view=edit&habit=h2", wait: ".hb-switch" }],
  ["Edit an amount habit", { qs: "?view=edit&habit=h3", wait: "form[data-form=habit]" }],
  ["Edit a weekly habit", { qs: "?view=edit&habit=h5", wait: "form[data-form=habit]" }],
  ["Daily habit detail", { qs: "?view=habit&habit=h1", wait: "[data-act=skip]" }],
  ["Weekly habit detail", { qs: "?view=habit&habit=h5", wait: "[data-act=session]" }],
  ["Archived habit detail", { qs: "?view=habit&habit=h6", wait: ".hb-habitpanel" }],
  ["Today with an error row", {}, async (p, m) => { m.setRpcFail("habit_set_done", 1, 503); await tap(p, row(p, "Journal").locator(".hb-check")); await p.waitForSelector(".hb-err", { timeout: 5000 }); await sleep(300); }],
  ["Sign-in gate", { signedIn: false, mode: "everyone", wait: "#hb-otp-email" }],
  // the A10 controls: Delete, Undo archive / Start again, the time zone row and card, Export
  ["Edit: Delete habit asks first", { qs: "?view=edit&habit=h2", wait: "[data-act=delete]" }, async (p) => { await p.click("[data-act=delete]"); await p.waitForSelector(".hb-delask", { timeout: 5000 }); await sleep(200); }],
  ["Archived habit detail: Start again and Delete", { qs: "?view=habit&habit=h6", wait: "[data-act=restart]" }],
  ["Archived habit detail: Delete asks first", { qs: "?view=habit&habit=h6", wait: "[data-act=delete]" }, async (p) => { await p.click("[data-act=delete]"); await p.waitForSelector(".hb-delask", { timeout: 5000 }); await sleep(200); }],
  ["Archived today: Undo archive", { qs: "?view=habit&habit=h7", wait: "[data-act=unarchive]" }],
  ["Progress: time zone row and Export", { qs: "?view=progress", wait: ".hb-tzrow" }, async (p) => { if (!(await p.locator("[data-act=export]").count())) throw new Error("no Export button"); }],
  ["Progress: choosing a time zone", { qs: "?view=progress", wait: "[data-act=tz-change]" }, async (p) => { await p.click("[data-act=tz-change]"); await p.waitForSelector("#hb-tz", { timeout: 5000 }); await sleep(200); }],
  ["Archive, then the toast's Undo", { qs: "?view=edit&habit=h2", wait: "[data-act=archive]" }, async (p) => { await p.click("[data-act=archive]"); await p.click("[data-act=archive-yes]"); await p.waitForSelector(".hb-toast:not([hidden]) button", { timeout: 5000 }); await sleep(200); }],
  ["Today: the time zone card", { timezoneId: "America/Los_Angeles", wait: ".hb-tzcard" }],
  // H9 (Pixel aura): a past week from the strip's Earlier, and the offline line above the title row
  ["Today: last week (Earlier)", {}, async (p) => { await p.locator('.hb-wk[aria-label="Earlier week"], .hb-weeknav .hb-wprev').locator("visible=true").first().click(); await p.waitForSelector(".hb-banner", { timeout: 5000 }); await sleep(300); }],
  ["Today offline", {}, async (p, m) => { await m.ctx.setOffline(true); await p.waitForSelector(".hb-offline:not([hidden])", { timeout: 5000 }); await sleep(200); }],
];

(async () => {
  const b = await chromium.launch();

  console.log("1. axe and 48 px targets on every view at 360, 390 and 1280");
  for (const [label, o, reach] of VIEWS) for (const width of WIDTHS) {
    const m = await open(b, Object.assign({ width }, o)); const p = m.page;
    try {
      if (reach) await reach(p, m);
      await audit(p, label + " @" + width);
      const sx = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: innerWidth }));
      ok(sx.sw <= sx.w, label + " @" + width + ": no sideways scroll (" + sx.sw + " <= " + sx.w + ")");
      if (/Undo bar/.test(label)) ok(await p.locator(".mb-hbundo").count() === 1, label + " @" + width + ": the Undo bar was still up for the whole check");
    } catch (e) { ok(false, label + " @" + width + ": " + e.message.split("\n")[0]); }
    ok(!m.errors.length, label + " @" + width + ": no page errors" + (m.errors.length ? " (" + m.errors.join(" | ") + ")" : ""));
    await m.ctx.close();
  }
  for (const g of KNOWN_GAPS) ok(observed.has(g.check + "|" + g.selector), "known gap still fails somewhere (else take it off KNOWN_GAPS): " + g.check + " " + g.selector + " -> " + g.fixedOn);

  {
    // the 48 px scan's own check: an element's ::before hit area counts only where a tap really reaches the element.
    // Two 20 x 20 buttons with the same 48 x 48 ::before: on a positioned button it surrounds the button (counted); on
    // a button that isn't positioned it is placed against the wrapper instead, away from the button (not counted).
    const m = await open(b, { width: 390 }); const p = m.page;
    await p.evaluate(() => {
      const css = document.createElement("style");
      css.textContent = ".a11y-fx{position:relative;padding:80px;background:#fff}.a11y-fx button{display:block;width:20px;height:20px;margin:0 0 80px;padding:0;border:0}" +
        ".a11y-fx button::before{content:'';position:absolute;left:-14px;top:-14px;width:48px;height:48px}#a11y-fx-rel{position:relative}";
      const w = document.createElement("div"); w.className = "a11y-fx";
      w.innerHTML = '<button type="button" id="a11y-fx-rel" aria-label="positioned"></button><button type="button" id="a11y-fx-static" aria-label="not positioned"></button>';
      document.head.appendChild(css); document.getElementById("habits").prepend(w);
    });
    const fx = (await targets(p)).filter((f) => /a11y-fx/.test(f.target));
    ok(fx.length === 1 && /#a11y-fx-static/.test(fx[0].target) && fx[0].size === "20x20",
      "48 px scan self-check: a positioned element's ::before hit area counts, a pseudo that isn't around the element does not " + JSON.stringify(fx));
    await m.ctx.close();
  }

  {
    // the reminder switch's 48 px hit area: a tap 1 px outside what is drawn still reaches it
    const m = await open(b, { width: 390, pushReady: true, pushEnabled: true, qs: "?view=edit&habit=h2", wait: ".hb-switch" }); const p = m.page;
    await p.evaluate(() => document.querySelector(".hb-switch").scrollIntoView({ block: "center" }));
    const r = await p.evaluate(() => { const el = document.querySelector(".hb-switch"), b = el.getBoundingClientRect(), cy = b.top + b.height / 2, cx = b.left + b.width / 2;
      const hit = (x, y) => { const e = document.elementFromPoint(x, y); return !!(e && (e === el || el.contains(e))); };
      return { size: b.width + "x" + b.height, above: hit(cx, b.top - 1), below: hit(cx, b.bottom + 1), left: hit(b.left - 1, cy), right: hit(b.right + 1, cy) }; });
    ok(r.size === "68x44" && r.above && r.below && r.left && r.right, "the reminder switch looks 68x44 and a tap just outside it still lands on it " + JSON.stringify(r));
    await m.ctx.close();
  }

  {
    // the contrast check's own check: text axe can't decide and the screen can't show (covered by an opaque box) is
    // reported as unmeasured, not passed over
    const m = await open(b, { width: 390 }); const p = m.page;
    await p.evaluate(() => {
      const w = document.createElement("div"); w.style.cssText = "position:relative;margin:24px 0";
      w.innerHTML = '<p id="a11y-cc-fx" style="margin:0;color:#777">Words under a box</p><div style="position:absolute;inset:-4px;background:#1d1b2e"></div>';
      document.getElementById("habits").prepend(w);
    });
    const un = (await axe(p)).filter((f) => f.check === "axe:color-contrast-unmeasured");
    ok(un.length >= 1 && un.some((f) => /a11y-cc-fx/.test(f.target)) && un.every((f) => !f.gaps.length),
      "contrast self-check: covered text axe leaves undecided is reported as unmeasured (" + un.length + ": " + un.map((f) => f.target).join(", ") + ")");
    await m.ctx.close();
  }

  console.log("2. The date line at 360 on Wednesday, September 30");
  {
    const m = await open(b, { width: 360, clockAt: Date.parse("2026-09-30T15:00:00Z") }); const p = m.page;
    const d = await p.evaluate(() => {
      const el = document.querySelector(".mb-hbdate"), cs = getComputedStyle(el), lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
      const shown = [...el.children].filter((c) => getComputedStyle(c).display !== "none").map((c) => c.textContent).join("");
      return { h: el.getBoundingClientRect().height, lh, lines: el.getClientRects().length, shown, rects: [...el.children].filter((c) => getComputedStyle(c).display !== "none").map((c) => c.getClientRects().length) };
    });
    ok(d.shown === "Wed, Sep 30" || d.shown === "Wednesday, September 30", "the date line shows a form of the date: " + JSON.stringify(d.shown));
    ok(d.h <= d.lh * 1.5 && d.rects.every((n) => n === 1), "the date line is one line at 360 (height " + d.h + ", line-height " + d.lh + ", " + JSON.stringify(d.rects) + " line boxes)");
    await m.ctx.close();
  }

  console.log("2b. The template picker breaks lines only between words (H1)");
  for (const width of [360, 375, 390]) {
    const m = await open(b, { width, qs: "?view=new", wait: ".mb-tpl" }); const p = m.page;
    const r = await p.evaluate(() => [...document.querySelectorAll(".mb-tpl")].map((tile) => {
      const s = tile.querySelector("span:last-child"), broken = [], tb = tile.getBoundingClientRect();
      const tw = document.createTreeWalker(s, NodeFilter.SHOW_TEXT); let n;
      while ((n = tw.nextNode())) { const re = /\S+/g; let mm; while ((mm = re.exec(n.textContent))) {
        const rg = document.createRange(); rg.setStart(n, mm.index); rg.setEnd(n, mm.index + mm[0].length);
        const rs = [...rg.getClientRects()]; if (new Set(rs.map((x) => Math.round(x.top))).size > 1) broken.push(mm[0]);
        if (rs.some((x) => x.right > tb.right - 1 || x.left < tb.left)) broken.push(mm[0] + " (outside its tile)");
      } }
      return { t: s.textContent, broken };
    }));
    const bad = r.filter((x) => x.broken.length);
    ok(r.length >= 10 && !bad.length, width + ": every template name breaks only between words and stays inside its tile (" + r.length + " tiles)" + (bad.length ? " -> " + JSON.stringify(bad) : ""));
    await m.ctx.close();
  }

  console.log("3. Keyboard only: checking a habit off keeps focus on that habit in its new place");
  for (const reduced of [true, false]) {
    const m = await open(b, { width: 390, reduced }); const p = m.page;
    // Tab from the top of the page until the first habit check has focus
    await p.evaluate(() => { document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0); });
    let h = null;
    for (let i = 0; i < 60 && !h; i++) { await p.keyboard.press("Tab"); h = await p.evaluate(() => { const a = document.activeElement; return a && a.classList.contains("hb-check") ? a.dataset.h : null; }); }
    ok(!!h, (reduced ? "reduced motion" : "motion on") + ": Tab reaches a habit check (" + h + ")");
    const before = await p.evaluate(() => { const r = document.activeElement.closest(".hb-row"); return r ? r.getBoundingClientRect().top : null; });
    await p.keyboard.press("Space");
    await sleep(reduced ? 300 : 900);
    const after = await p.evaluate(() => { const a = document.activeElement; return { h: a && a.dataset.h, cls: a && a.className, pressed: a && a.getAttribute("aria-pressed"), top: a && a.closest(".hb-row") ? a.closest(".hb-row").getBoundingClientRect().top : null, inDone: !!(a && [...document.querySelectorAll(".hb-sec")].some((s) => /Done/.test(s.textContent) && s.nextElementSibling && s.nextElementSibling.contains(a))) }; });
    ok(after.h === h && /hb-check/.test(after.cls) && after.pressed === "true", (reduced ? "reduced motion" : "motion on") + ": after Space, focus is on the same habit's check, now pressed " + JSON.stringify(after));
    ok(after.inDone && after.top !== before, (reduced ? "reduced motion" : "motion on") + ": that check is in its new place, under Done (" + before + " -> " + after.top + ")");
    if (reduced) {
      const n = await p.evaluate(() => document.getAnimations().length);
      ok(n === 0, "reduced motion: no animations running after a check-off (" + n + ")");
    }
    await p.keyboard.press("Space"); await sleep(reduced ? 300 : 900);
    const back = await p.evaluate(() => { const a = document.activeElement; return { h: a && a.dataset.h, pressed: a && a.getAttribute("aria-pressed") }; });
    ok(back.h === h && back.pressed === "false", (reduced ? "reduced motion" : "motion on") + ": Space again un-checks it and focus stays on it " + JSON.stringify(back));
    ok(!m.errors.length, "keyboard: no page errors" + (m.errors.length ? " (" + m.errors.join(" | ") + ")" : ""));
    await m.ctx.close();
  }

  console.log("4. What a screen reader hears");
  {
    const m = await open(b, { width: 390 }); const p = m.page;
    const plus = await p.evaluate(() => [...document.querySelectorAll(".hb-plus")].map((e) => ({ text: e.innerText.trim(), name: e.getAttribute("aria-label") || e.innerText.trim() })));
    ok(plus.length > 0 && plus.every((x) => x.name.toLowerCase().startsWith(x.text.toLowerCase())), "+amount buttons: the accessible name starts with the visible text (label in name) " + JSON.stringify(plus));
    ok(plus.some((x) => x.name === "+1,000 steps, add to Steps"), "the Steps button is called '+1,000 steps, add to Steps' " + JSON.stringify(plus.map((x) => x.name)));
    const named = await p.getByRole("button", { name: "+1,000 steps, add to Steps", exact: true }).count();
    ok(named === 1, "and Playwright finds it by that role and name (" + named + ")");
    const bars = await p.evaluate(() => [...document.querySelectorAll(".hb-row [role=progressbar]")].map((e) => ({ label: e.getAttribute("aria-label"), text: e.getAttribute("aria-valuetext") })));
    ok(bars.some((x) => x.label === "Steps progress" && x.text === "6,000 of 8,000 steps"), "the Steps progress bar says '6,000 of 8,000 steps' (aria-valuetext) " + JSON.stringify(bars));
    await tap(p, row(p, "Take creatine").locator(".hb-check"));
    await p.waitForSelector(".mb-hbundo", { timeout: 3000 });
    const u = await p.evaluate(() => {
      const el = document.querySelector(".mb-hbundo");
      // the text a screen reader announces from the live region: what isn't aria-hidden, with button names
      const said = (n) => n.nodeType === 3 ? n.textContent : n.nodeType !== 1 || n.getAttribute("aria-hidden") === "true" ? "" : n.tagName === "BUTTON" ? " " + (n.getAttribute("aria-label") || n.textContent) : [...n.childNodes].map(said).join("");
      return { role: el.getAttribute("role"), said: said(el).replace(/\s+/g, " ").trim(), btn: el.querySelector("button").textContent.trim() };
    });
    ok(u.role === "status" && u.said === "Take creatine done. Undo.", "the Undo bar (role=status) says 'Take creatine done. Undo.' " + JSON.stringify(u));
    ok(u.btn === "Undo", "its button is still called Undo");
    ok(!m.errors.length, "screen reader names: no page errors" + (m.errors.length ? " (" + m.errors.join(" | ") + ")" : ""));
    await m.ctx.close();
  }

  // H9 (Tony's iPhone test on the test site): the header row, the Test marker, the space under the list, the offline
  // line, and every glyph in DESIGN.md's type. Geometry from getBoundingClientRect; the lip (box-shadow) isn't in a box.
  console.log("5. H9 iPhone: the header row, the Test marker and the space under the list at 360, 390 and 1280");
  const box = (p, sel) => p.evaluate((s) => { const e = [...document.querySelectorAll(s)].find((x) => x.getClientRects().length && getComputedStyle(x).visibility !== "hidden");
    if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; }, sel);
  const hits = (a, c, pad) => !!(a && c) && a.x < c.r + (pad || 0) && c.x < a.r + (pad || 0) && a.y < c.b + (pad || 0) && c.y < a.b + (pad || 0);
  const r0 = (o) => o && JSON.stringify(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v)])));
  // what is under the list once the page is scrolled to its end: the free band between the last thing #habits shows
  // and the tab bar (or the window's bottom). Fixed layers (toasts, the Undo bar) aren't content and are left out.
  const tail = (p) => p.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    const main = document.querySelector("#habits .hb-main"); let bottom = 0;
    for (const e of main.querySelectorAll("*")) { if (!e.getClientRects().length || e.closest(".hb-toast, .mb-hbundo")) continue; bottom = Math.max(bottom, e.getBoundingClientRect().bottom); }
    const tabs = document.querySelector(".mb-tabs"), tt = tabs && tabs.getClientRects().length ? tabs.getBoundingClientRect().top : innerHeight;
    const r = { scrolls: document.documentElement.scrollHeight > innerHeight + 1, gap: tt - bottom };
    window.scrollTo(0, 0); return r;
  });
  const EMPTY = () => { const s = SEEDS.notToday(); s.habits = []; s.habit_revisions = []; s.habit_entries = []; s.habit_week_pauses = []; return s; };
  for (const w of WIDTHS) for (const empty of [false, true]) {
    const tag = w + (empty ? " (no habits yet)" : "");
    const m = await open(b, Object.assign({ width: w, dpr: 1 }, empty ? { seed: EMPTY, wait: ".mb-hbtop" } : {})); const p = m.page; await sleep(300);
    const t = await box(p, ".mb-hbtop .mb-title"), add = await box(p, ".mb-hbtop .mb-addbtn"), rowb = await box(p, ".mb-hbtop"), seg = await box(p, ".mb-hbseg");
    const head = await box(p, ".hb-titlegrp") || t;
    ok(t && add && !hits(head, add) && add.x - head.r >= 16, tag + ": the title (with its marker) and + ADD don't overlap and are 16 px apart at least (title " + r0(head) + ", ADD " + r0(add) + ")");
    ok(add && add.w >= 48 && add.h >= 48, tag + ": + ADD is at least 48 x 48 (" + (add && Math.round(add.w) + " x " + Math.round(add.h)) + ")");
    ok(rowb && add && rowb.h >= add.h + 16, tag + ": the header row is the ADD's height plus 8 px above and below at least (" + (rowb && Math.round(rowb.h)) + " px)");
    ok(seg && add && seg.y - add.b >= 16, tag + ": 16 px at least from + ADD (its 4 px lip included) to Today | Progress (" + (seg && add && Math.round(seg.y - add.b)) + " px)");
    // the Test marker (this harness is the test site, so it shows): wherever it is drawn, never on the wordmark
    const markers = await p.evaluate(() => [...document.querySelectorAll(".mb-testchip, .hb-test")].filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden").map((e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, r: r.right, b: r.bottom }; }));
    const brand = await box(p, ".site-header .brand-mark");
    ok(markers.length === 1 && brand && !hits(markers[0], brand, 8) && !hits(markers[0], add),
      tag + ": one Test marker, 8 px clear of the wordmark at least and off + ADD (marker " + r0(markers[0]) + ", wordmark " + r0(brand) + ")");
    // no dead band under the list: the page ends 36 px above the tab bar (members.css keeps 12 px, Habits one 24 px
    // step: DESIGN.md's 36 px section gap). The bound, 48 px, is that plus 12 px for a last element's own margin
    // (before H9 the classic layout's 104 px padding, and 40 px more under the main column on wide screens, left 116).
    // A page shorter than the window doesn't scroll at all: the empty state stays its own size (no stretched box).
    const tl = await tail(p);
    if (tl.scrolls) ok(tl.gap >= 0 && tl.gap <= 48, tag + ": scrolled to the end, " + Math.round(tl.gap) + " px between the last thing on the page and the tab bar (0 to 48)");
    else ok(tl.gap >= 0, tag + ": the page fits the window, and its content ends above the tab bar's top (" + Math.round(tl.gap) + " px clear; below 0 it runs under the bar)");
    if (empty) {
      const e = await p.evaluate(() => { const x = document.querySelector("#habits .hb-empty"); const cs = getComputedStyle(x); let inner = 0; for (const c of x.children) inner += c.getBoundingClientRect().height + parseFloat(getComputedStyle(c).marginTop) + parseFloat(getComputedStyle(c).marginBottom);
        return { h: x.getBoundingClientRect().height, fit: inner + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth) }; });
      ok(Math.abs(e.h - e.fit) <= 2, tag + ": the empty state is sized to its content (" + Math.round(e.h) + " px for " + Math.round(e.fit) + " px of content)");
    }
    ok(!m.errors.length, tag + ": no page errors" + (m.errors.length ? " (" + m.errors.join(" | ") + ")" : ""));
    await m.ctx.close();
  }
  { // the iPhone case: a top safe-area inset (as in the installed app under the status bar) moves the wordmark down
    const m = await member(b, { tester: true, reduced: true, width: 390, dpr: 1, seed: seedFor(utcDay(Date.now())) });
    const cdp = await m.ctx.newCDPSession(m.page); await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 47, bottom: 34 } });
    await m.page.goto(m.BASE + "/habits/"); await m.page.waitForSelector(".hb-daypanel", { timeout: 15000 }); await sleep(600);
    const markers = await m.page.evaluate(() => [...document.querySelectorAll(".mb-testchip, .hb-test")].filter((e) => e.getClientRects().length).map((e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, r: r.right, b: r.bottom }; }));
    const brand = await box(m.page, ".site-header .brand-mark"), add = await box(m.page, ".mb-hbtop .mb-addbtn");
    ok(brand && brand.y >= 47 && markers.length === 1 && !hits(markers[0], brand, 8) && !hits(markers[0], add),
      "390 with a 47 px top inset (iPhone): the Test marker stays 8 px clear of the wordmark (marker " + r0(markers[0]) + ", wordmark " + r0(brand) + ")");
    await m.ctx.close();
  }
  // the inline TEST chip after the title (.hb-titlechip, test site only) at 360 and 390, with no top inset and with the
  // iPhone's 47 px: shown, clear of the wordmark, the gear, the title and + ADD, and below the header band (its top at
  // or under .mb-header's bottom), so it never rides up into the header line whatever the inset.
  for (const inset of [0, 47]) for (const w of [360, 390]) {
    const tag = w + " with a " + inset + " px top inset";
    const m = await member(b, { tester: true, reduced: true, width: w, dpr: 1, seed: seedFor(utcDay(Date.now())) });
    const cdp = await m.ctx.newCDPSession(m.page); await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: inset, bottom: inset ? 34 : 0 } });
    await m.page.goto(m.BASE + "/habits/"); await m.page.waitForSelector(".hb-daypanel", { timeout: 15000 }); await sleep(600);
    const p = m.page;
    const chip = await p.evaluate(() => { const e = document.querySelector(".hb-titlechip"); if (!e) return null; const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
      const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { x: r.left, y: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height, shown: e.getClientRects().length > 0 && r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && +cs.opacity > 0 && r.bottom > 0 && r.top < innerHeight && r.left >= 0 && r.right <= innerWidth, onTop: !!at && (at === e || e.contains(at)), text: e.textContent.trim() }; });
    ok(chip && chip.shown && chip.onTop && /^test$/i.test(chip.text), tag + ": the TEST chip after the title shows, inside the window and on top at its centre (chip " + r0(chip && { x: chip.x, y: chip.y, r: chip.r, b: chip.b }) + ")");
    const brand = await box(p, ".mb-header .brand-mark"), gear = await box(p, ".mb-header .mb-gear"), title = await box(p, ".mb-hbtop h1.mb-title"), add = await box(p, ".mb-hbtop .mb-addbtn"), head = await box(p, ".mb-header");
    const parts = { wordmark: brand, gear, title, "+ ADD": add }, missing = Object.keys(parts).filter((k) => !parts[k]), hit = Object.keys(parts).filter((k) => hits(chip, parts[k]));
    ok(chip && !missing.length && !hit.length, tag + ": the TEST chip overlaps none of the wordmark, the gear, the title and + ADD" + (missing.length ? " (not found: " + missing.join(", ") + ")" : "") + (hit.length ? " (overlaps: " + hit.join(", ") + ")" : "") +
      " (chip " + r0(chip && { x: chip.x, y: chip.y, r: chip.r, b: chip.b }) + ", wordmark " + r0(brand) + ", gear " + r0(gear) + ", title " + r0(title) + ", ADD " + r0(add) + ")");
    ok(chip && head && chip.y >= head.b - 0.5, tag + ": the TEST chip sits below the header band (chip top " + (chip && Math.round(chip.y)) + " >= header bottom " + (head && Math.round(head.b)) + ")");
    ok(!m.errors.length, tag + ": TEST chip check, no page errors" + (m.errors.length ? " (" + m.errors.join(" | ") + ")" : ""));
    await m.ctx.close();
  }

  console.log("6. H9 offline: the offline line takes its own space above the page and never covers the title or + ADD");
  for (const w of WIDTHS) {
    const m = await open(b, { width: w, dpr: 1 }); const p = m.page;
    const t0 = await box(p, ".mb-hbtop .mb-title"), a0 = await box(p, ".mb-hbtop .mb-addbtn");
    await m.ctx.setOffline(true);
    await p.waitForSelector(".hb-offline:not([hidden])", { timeout: 5000 }).catch(() => {}); await sleep(300);
    const bar = await box(p, ".hb-offline"), t = await box(p, ".mb-hbtop .mb-title"), add = await box(p, ".mb-hbtop .mb-addbtn");
    ok(!!bar, w + " offline: the line shows (" + r0(bar) + ")");
    ok(bar && t && add && !hits(bar, t) && !hits(bar, add), w + " offline: it doesn't cover the title or + ADD (line " + r0(bar) + ", title " + r0(t) + ", ADD " + r0(add) + ")");
    const atAdd = (p) => p.evaluate(() => { const a = document.querySelector(".mb-hbtop .mb-addbtn"), r = a.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e && (e === a || a.contains(e)); });
    ok(await atAdd(p), w + " offline: + ADD is what a tap at its centre reaches (elementFromPoint)");
    const retry = await box(p, ".hb-offline [data-act=retry-online]");
    ok(retry && retry.h >= 48 && retry.w >= 48, w + " offline: Retry is 48 x 48 at least (" + (retry && Math.round(retry.w) + " x " + Math.round(retry.h)) + ")");
    await m.ctx.setOffline(false);
    await p.waitForSelector(".hb-offline", { state: "hidden", timeout: 5000 }).catch(() => {}); await sleep(300);
    const gone = await p.evaluate(() => document.querySelector(".hb-offline").hidden), t1 = await box(p, ".mb-hbtop .mb-title"), a1 = await box(p, ".mb-hbtop .mb-addbtn");
    ok(gone && t1 && a1 && Math.abs(t1.y - t0.y) <= 1 && Math.abs(a1.y - a0.y) <= 1 && !hits(t1, a1) && await atAdd(p),
      w + " back online: the line goes and the title and + ADD are back where they were (title y " + Math.round(t0.y) + " -> " + (t1 && Math.round(t1.y)) + "), ADD reachable");
    ok(!m.errors.length, w + " offline: no page errors" + (m.errors.length ? " (" + m.errors.join(" | ") + ")" : ""));
    await m.ctx.close();
  }

  console.log("7. H9 fonts: every glyph on the Habits screens is VT323 (DESIGN.md), in the installed app and in a tab");
  // CDP CSS.getPlatformFontsForNode on the element holding each visible text node, header included. The approved
  // families as the platform names them: VT323 and its Bodymath cut (fonts.css), and Jersey 10. Letters, digits and
  // punctuation (the curly apostrophe too) are all in VT323, so another family on them means a control fell off the
  // page's type (Tony's rule: no system sans, no Poppins). No allowances: Progress's done and pending day cells, the
  // marks VT323 has no glyph for (✓, ○), are drawn as line icons (H9), so every text glyph on Progress is checked too.
  const APPROVED = /^(VT323|VT323 Bodymath|Jersey 10)$/;
  const STANDALONE = () => { const mq = window.matchMedia.bind(window); window.matchMedia = (q) => /display-mode:\s*standalone/.test(q)
    ? { matches: true, media: q, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } } : mq(q); };
  async function fontsOn(p) {
    const cdp = await p.context().newCDPSession(p); await cdp.send("DOM.enable"); await cdp.send("CSS.enable");
    const els = await p.evaluate(() => { let i = 0; const out = []; const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (tw.nextNode()) { const n = tw.currentNode, e = n.parentElement; if (!n.textContent.trim() || !e || e.closest("script, style, noscript, [hidden]") || !e.getClientRects().length) continue;
        const cs = getComputedStyle(e); if (cs.visibility === "hidden" || cs.display === "none") continue;
        if (!e.dataset.h9f) { e.dataset.h9f = String(++i); out.push({ id: i, text: e.textContent, what: e.tagName.toLowerCase() + (typeof e.className === "string" && e.className ? "." + e.className.trim().split(/\s+/)[0] : "") + " '" + e.textContent.trim().replace(/\s+/g, " ").slice(0, 24) + "'" }); } }
      return out; });
    const { root } = await cdp.send("DOM.getDocument", { depth: -1 }); const res = [];
    for (const x of els) { const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: "[data-h9f='" + x.id + "']" });
      const f = await cdp.send("CSS.getPlatformFontsForNode", { nodeId }); res.push({ what: x.what, text: x.text, fams: f.fonts.map((y) => y.familyName) }); }
    await cdp.detach(); return res;
  }
  for (const [standalone, signedIn, view] of [[true, false], [true, true], [false, false], [false, true], [false, true, "progress"]]) {
    const tag = (standalone ? "installed app (display-mode standalone)" : "browser tab") + ", " + (signedIn ? "signed in: " + (view ? "Progress" : "Today") : "signed out: the sign-in gate") + ", 390";
    const m = await member(b, { tester: true, reduced: true, width: 390, dpr: 1, signedIn, seed: seedFor(utcDay(Date.now())) });
    if (standalone) await m.page.addInitScript(STANDALONE);
    await m.page.goto(m.BASE + "/habits/" + (view ? "?view=" + view : "")); await m.page.waitForSelector(view ? "#hb-quest .hb-grid" : signedIn ? ".hb-daypanel" : "#habits .hb-gate", { timeout: 15000 }); await sleep(800);
    const isSa = await m.page.evaluate(() => matchMedia("(display-mode: standalone)").matches);
    const res = await fontsOn(m.page), off = res.filter((x) => !x.fams.length || x.fams.some((f) => !APPROVED.test(f)));
    const acct = res.find((x) => /bm-acct-btn/.test(x.what));
    ok(isSa === standalone && res.length >= (signedIn ? 20 : 8) && !off.length, tag + ": " + res.length + " text elements, all VT323" + (off.length ? "; NOT: " + off.map((x) => x.what + " -> " + x.fams.join("+")).join(" | ") : ""));
    if (view) { const g = await m.page.evaluate(() => ({ svg: document.querySelectorAll("#hb-quest .hb-cell svg").length, glyph: [...document.querySelectorAll(".hb-cell")].filter((c) => /[\u2713\u25cb]/.test(c.textContent)).length }));
      ok(g.svg > 0 && g.glyph === 0, tag + ": the day cells' done and pending marks are drawn icons, no ✓ / ○ text left (" + JSON.stringify(g) + ")"); }
    if (!signedIn) ok(!!acct && acct.fams.every((f) => APPROVED.test(f)), tag + ": the header's sign-in button is VT323 (" + (acct ? acct.fams.join("+") : "not found") + ")");
    await m.ctx.close();
  }

  console.log("8. H9 polish (Tony's review): the aura card's hero and grid, the rows' type and controls, the picker's labels");
  // Tiny is 48 x 88 art (assets/js/characters.js). The hero shows him at least 88 px tall (his art's own size; Tony,
  // 2026-12-23: 176 was too big) at a whole number of screen
  // pixels per art pixel; the card's blocks stack top to bottom without touching; its padding is the same on each side
  // (within 1 px) and top and bottom; a row's name is the big text and its status the smaller; the check and + stay
  // 48 x 48 to a tap while drawn smaller, and a done row's Undo sits on the row's line beside its check, also 48 tall.
  const TINY_MIN = 88;
  const tinyOn = (p) => p.evaluate(() => { const c = document.querySelector("#hb-char canvas.bm-char"); if (!c) return null; const r = c.getBoundingClientRect();
    return { w: r.width, h: r.height, nw: c.width, nh: c.height, k: r.height * devicePixelRatio / c.height, kw: r.width * devicePixelRatio / c.width, dpr: devicePixelRatio }; });
  const wholeTiny = (t) => !!t && t.nh === 88 && t.nw === 48 && t.h >= TINY_MIN && Math.abs(t.k - Math.round(t.k)) < 0.01 && Math.abs(t.kw - t.k) < 0.01;
  for (const width of WIDTHS) {
    const m = await open(b, { width }); const p = m.page;
    const t = await tinyOn(p);
    ok(wholeTiny(t), width + " Today: Tiny is at least " + TINY_MIN + " px tall, at a whole-pixel scale of his 48 x 88 art " + JSON.stringify(t));
    // the card's grid: the date line (and on phones the week controls) over the stage's top corners, clear of Tiny;
    // then Tiny's stage, the level, the XP bar, the XP line, today's line (n / m done beside Daily XP), the bar, the week
    // strip and, where it shows, Earlier / Later; each block below the one before, none overlapping
    const card = await p.evaluate(() => {
      const panel = document.querySelector(".hb-daypanel"), pr = panel.getBoundingClientRect(), cs = getComputedStyle(panel);
      const rect = (e) => { if (!e || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
      const seq = [".hb-ministage", ".hb-dayhero .hb-lv", ".hb-dayhero .hb-xp", ".hb-dayhero .hb-xptext", "today", ":scope > .hb-bar", ".hb-week", ".hb-weeknav"].map((sel) => {
        if (sel !== "today") return { sel, r: rect(panel.querySelector(sel)), optional: sel === ".hb-weeknav" };
        const a = rect(panel.querySelector(".hb-sum")), d = rect(panel.querySelector(".hb-dxp"));
        return { sel: "n / m done + Daily XP", r: a && d && { top: Math.min(a.top, d.top), bottom: Math.max(a.bottom, d.bottom), left: a.left, right: d.right }, side: !!(a && d && a.right <= d.left + 0.5 && Math.abs((a.top + a.bottom) / 2 - (d.top + d.bottom) / 2) <= 2) };
      });
      const tiny = rect(panel.querySelector("#hb-char canvas")), date = rect(panel.querySelector(".mb-hbdate")), wk = [...panel.querySelectorAll(".hb-wk")].map(rect).filter(Boolean), stage = rect(panel.querySelector(".hb-ministage"));
      const hit = (x, y) => x && y && Math.min(x.right, y.right) - Math.max(x.left, y.left) > 0.5 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 0.5;
      const bw = parseFloat(cs.borderLeftWidth), inL = pr.left + bw, inR = pr.right - bw, inT = pr.top + bw, inB = pr.bottom - bw;
      const shown = seq.filter((x) => x.r), xp = seq[2].r, last = shown[shown.length - 1].r, firstTop = Math.min(stage ? stage.top : 1e9, date ? date.top : 1e9);
      return { seq: seq.map((x) => ({ sel: x.sel, missing: !x.r && !x.optional, top: x.r && x.r.top, bottom: x.r && x.r.bottom, side: x.side })),
        overTop: !!date && !!stage && date.top >= stage.top - 0.5 - 24 && date.bottom <= stage.top + 40 && !hit(date, tiny) && wk.every((w) => !hit(w, tiny) && !hit(w, date)),
        pad: [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft].map(parseFloat),
        sides: xp ? { left: xp.left - inL, right: inR - xp.right } : null, ends: { top: firstTop - inT, bottom: inB - last.bottom } };
    });
    const missing = card.seq.filter((x) => x.missing).map((x) => x.sel), clash = [], shownSeq = card.seq.filter((x) => x.top != null);
    for (let i = 1; i < shownSeq.length; i++) if (shownSeq[i].top < shownSeq[i - 1].bottom - 0.5) clash.push(shownSeq[i - 1].sel + " / " + shownSeq[i].sel);
    const today = card.seq.find((x) => /Daily XP/.test(x.sel));
    ok(!missing.length && !clash.length && today.side && card.overTop, width + " Today: the card's blocks run top to bottom (Tiny, level, XP bar, XP, today's line, bar, week" + (width > 480 ? ", Earlier / Later" : "") + ") without overlapping; n / m done sits beside Daily XP; the date line is over the stage, clear of Tiny" +
      (missing.length ? " (missing " + missing.join(", ") + ")" : "") + (clash.length ? " (overlap: " + clash.join("; ") + ")" : "") + (today.side ? "" : " (today's line isn't one row)") + (card.overTop ? "" : " (the date line isn't over the stage, or it touches Tiny)"));
    const [pt, prr, pb, pl] = card.pad;
    ok(card.sides && Math.abs(pl - prr) <= 1 && Math.abs(pt - pb) <= 1 && Math.abs(card.sides.left - card.sides.right) <= 1 && Math.abs(card.ends.top - card.ends.bottom) <= 1,
      width + " Today: the card's padding is the same left and right, top and bottom, within 1 px (padding " + card.pad.join("/") + ", content inset " + JSON.stringify(card.sides && { l: Math.round(card.sides.left * 10) / 10, r: Math.round(card.sides.right * 10) / 10, t: Math.round(card.ends.top * 10) / 10, b: Math.round(card.ends.bottom * 10) / 10 }) + ")");
    // a done row and a row still to do: the name reads first, the controls are drawn smaller than their 48 x 48 hit area
    await tap(p, row(p, "Take creatine").locator(".hb-check")); await p.waitForSelector('.hb-row.done [data-act=undo]', { timeout: 5000 }); await sleep(400);
    const rows = await p.evaluate(() => [...document.querySelectorAll(".hb-list .hb-row")].map((r) => {
      const n = r.querySelector(".hb-name"), mt = r.querySelector(".hb-meta"), c = r.querySelector(".hb-check, .hb-plus"), u = r.querySelector("[data-act=undo]");
      const box = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height, cy: b.top + b.height / 2 }; };
      return { name: n.textContent, done: r.classList.contains("done"), nameFs: parseFloat(getComputedStyle(n).fontSize), metaFs: parseFloat(getComputedStyle(mt).fontSize), h: r.getBoundingClientRect().height, ctrl: box(c), undo: box(u), ctrlSel: c ? (c.matches(".hb-check") ? ".hb-check" : ".hb-plus") : null };
    }));
    const typeBad = rows.filter((r) => !(r.nameFs >= 24 && r.nameFs >= r.metaFs * 1.2));
    ok(rows.length >= 4 && !typeBad.length, width + " Today rows: the name is the big text (at least 24 px, at least 1.2 times the status) " + JSON.stringify(rows.map((r) => r.nameFs + "/" + r.metaFs)));
    const bin = rows.filter((r) => r.ctrlSel === ".hb-check"), cre = rows.find((r) => r.name === "Take creatine");
    ok(bin.length >= 3 && bin.every((r) => r.ctrl.w <= 40.5 && r.ctrl.h <= 40.5), width + " Today rows: the check is drawn at 40 px or less, in proportion to the words " + JSON.stringify(bin.map((r) => Math.round(r.ctrl.w) + "x" + Math.round(r.ctrl.h))));
    ok(!!cre && cre.done && !!cre.undo && Math.abs(cre.undo.cy - cre.ctrl.cy) <= 1 && cre.undo.x + cre.undo.w <= cre.ctrl.x && cre.h <= 80,
      width + " Today: a done row is one line, its Undo beside its check (centres " + (cre && cre.undo && Math.round(cre.undo.cy) + " / " + Math.round(cre.ctrl.cy)) + ", row " + (cre && Math.round(cre.h)) + " px tall)");
    const hits = [];
    for (const sel of ['.hb-row:has-text("Take creatine") .hb-check', '.hb-row:has-text("Take creatine") [data-act=undo]', '.hb-row:has-text("Read") .hb-check', ".hb-row .hb-plus"]) {
      const el = await p.$(sel); const hb = el ? await hitbox(p, el) : null; hits.push({ sel, w: hb && Math.round(hb.w), h: hb && Math.round(hb.h) });
    }
    ok(hits.every((x) => x.h >= 48 && x.w >= 48), width + " Today rows: the check, + and Undo keep 48 x 48 hit areas " + JSON.stringify(hits));
    await p.goto(m.BASE + "/habits/?view=progress"); await p.waitForSelector(".hb-counters", { timeout: 15000 }); await sleep(400);
    const tp = await tinyOn(p);
    ok(wholeTiny(tp), width + " Progress: Tiny is at least " + TINY_MIN + " px tall, at a whole-pixel scale of his art " + JSON.stringify(tp));
    ok(!m.errors.length, width + " polish checks: no page errors" + (m.errors.length ? " (" + m.errors.join(" | ") + ")" : ""));
    await m.ctx.close();
  }
  // the picker: a label that wraps sets 20 px lines, balanced; the tiles in a row share one height
  for (const width of [360, 375, 390, 1280]) {
    const m = await open(b, { width, qs: "?view=new", wait: ".mb-tpl" }); const p = m.page;
    const r = await p.evaluate(() => {
      const tiles = [...document.querySelectorAll(".mb-tpl")].map((t) => { const s = t.querySelector("span:last-child"), b = t.getBoundingClientRect(), cs = getComputedStyle(s);
        const rg = document.createRange(); rg.selectNodeContents(s); const lines = new Set([...rg.getClientRects()].map((x) => Math.round(x.top))).size;
        return { t: s.textContent, top: Math.round(b.top), h: b.height, lines, lh: cs.lineHeight, sh: s.getBoundingClientRect().height, wrap: cs.textWrapStyle || cs.textWrap }; });
      const rowsBy = {}; tiles.forEach((x) => (rowsBy[x.top] = rowsBy[x.top] || []).push(x.h));
      return { tiles, uneven: Object.entries(rowsBy).filter(([, hs]) => Math.max(...hs) - Math.min(...hs) > 0.5) };
    });
    const wrapped = r.tiles.filter((x) => x.lines > 1), badLh = wrapped.filter((x) => x.lh !== "20px" || Math.abs(x.sh - x.lines * 20) > 1 || !/balance/.test(x.wrap || ""));
    ok(r.tiles.length >= 10 && !r.uneven.length, width + ": the template tiles in each row share one height" + (r.uneven.length ? " " + JSON.stringify(r.uneven) : ""));
    ok((width >= 1280 || wrapped.length >= 2) && !badLh.length, width + ": a wrapped template name sets balanced 20 px lines (" + wrapped.length + " wrapped)" + (badLh.length ? " -> " + JSON.stringify(badLh.slice(0, 3)) : ""));
    await m.ctx.close();
  }

  // the fold (H9): on a 390 x 844 phone at least 24 px of the first habit row shows above the tab bar; on a 360 x 780
  // phone the row may start just under it, so the "Up next" cue sits on the card's bottom edge, whole and above the bar
  {
    const fold = (p) => p.evaluate(() => { const r = document.querySelector(".hb-list .hb-row").getBoundingClientRect(), t = document.querySelector(".mb-tabs").getBoundingClientRect();
      const c = document.querySelector(".hb-peek"), cr = c && c.getClientRects().length ? c.getBoundingClientRect() : null;
      const at = cr && document.elementFromPoint(cr.left + cr.width / 2, cr.top + cr.height / 2);
      return { row: Math.round(r.top), tabs: Math.round(t.top), vh: innerHeight, scrollY, cue: cr && { top: Math.round(cr.top), bottom: Math.round(cr.bottom), onTop: !!(at && c.contains(at)), text: c.textContent.trim(), icon: !!c.querySelector("svg") } }; });
    const m1 = await open(b, { width: 390, height: 844 }); const f1 = await fold(m1.page);
    ok(f1.scrollY === 0 && f1.tabs < f1.vh && f1.row + 24 <= f1.tabs, "390 x 844: at least 24 px of the first habit row shows above the tab bar on the first screen (row top " + f1.row + ", tab bar top " + f1.tabs + ")");
    await m1.ctx.close();
    const m2 = await open(b, { width: 360, height: 780 }); const f2 = await fold(m2.page);
    ok(f2.scrollY === 0 && (f2.row + 24 <= f2.tabs || (!!f2.cue && f2.cue.top >= 0 && f2.cue.bottom <= f2.tabs && f2.cue.onTop && /\S/.test(f2.cue.text) && f2.cue.icon)),
      "360 x 780: the first row shows above the tab bar, or the cue on the card's edge is whole, on top and above it (" + JSON.stringify(f2) + ")");
    await m2.ctx.close();
  }
  // week to week on a phone: the date line's controls (48 x 48, named "Earlier week" / "Later week") move a week, the
  // separate Earlier / Later row is gone on today, and a tap on a day in the strip opens that day and marks it current
  {
    const m = await open(b, { width: 390, height: 844 }); const p = m.page;
    const ws = L.weekStart(m.today);
    const st = await p.evaluate(() => ({ row: (() => { const n = document.querySelector(".hb-weeknav"); return n && n.getClientRects().length ? n.textContent.trim() : null; })(),
      btns: [...document.querySelectorAll(".hb-wk")].map((x) => ({ name: x.getAttribute("aria-label"), d: x.dataset.d, svg: !!x.querySelector("svg.mb-lic"), ic: (x.querySelector("svg") || {}).getAttribute && x.querySelector("svg").getAttribute("data-ic"), on: !x.disabled, visible: !!x.getClientRects().length })) }));
    const hits = []; for (const el of await p.$$(".hb-wk")) { const h = await hitbox(p, el); hits.push(Math.round(h.w) + "x" + Math.round(h.h)); }
    ok(st.row === null && st.btns.length === 2 && st.btns[0].name === "Earlier week" && st.btns[1].name === "Later week" && st.btns.every((x) => x.visible && x.svg) && st.btns[0].ic === "back" && st.btns[1].ic === "next" &&
      st.btns[0].d === L.addDays(ws, -7) && st.btns[1].d === L.addDays(ws, 7) && hits.every((x) => /^(4[89]|[5-9]\d)x(4[89]|[5-9]\d)$/.test(x)),
      "390: no Earlier / Later row on today; the date line's Earlier week / Later week line icons go a week either way, 48 x 48 to a tap " + JSON.stringify({ st, hits }));
    await p.click('.hb-wk[aria-label="Earlier week"]'); await p.waitForSelector(".hb-banner", { timeout: 5000 }); await sleep(300);
    const prev = await p.evaluate(() => ({ date: new URL(location.href).searchParams.get("date"), days: [...document.querySelectorAll(".hb-week .hb-day")].map((x) => x.dataset.d), back: !!document.querySelector(".hb-weeknav .hb-wtoday") && !!document.querySelector(".hb-weeknav").getClientRects().length }));
    ok(prev.date === L.addDays(ws, -7) && prev.days[0] === L.addDays(ws, -7) && prev.back, "Earlier week opens last week's Monday, the strip shows that week, and 'Back to today' shows " + JSON.stringify(prev));
    const pick = L.addDays(ws, -5);
    await p.click('.hb-week .hb-day[data-d="' + pick + '"]'); await sleep(500);
    const sel = await p.evaluate(() => { const c = document.querySelector('.hb-week .hb-day[aria-current="date"]'); return { date: new URL(location.href).searchParams.get("date"), cur: c && c.dataset.d, name: c && c.textContent.replace(/\s+/g, " ").trim(), n: document.querySelectorAll('.hb-week [aria-current="date"]').length }; });
    ok(sel.date === pick && sel.cur === pick && sel.n === 1 && /^\d+ /.test(sel.name.replace(/^\D+/, "")) && /(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)/.test(sel.name),
      "a tap on a day in the strip opens it, and it alone is aria-current=date with its date and weekday in its name " + JSON.stringify(sel));
    await p.click(".hb-weeknav .hb-wtoday"); await sleep(500);
    ok(await p.evaluate(() => !new URL(location.href).searchParams.get("date") && !document.querySelector(".hb-weeknav").getClientRects().length), "Back to today returns to today, and the row goes again");
    ok(!m.errors.length, "week navigation: no page errors" + (m.errors.length ? " (" + m.errors.join(" | ") + ")" : ""));
    await m.ctx.close();
  }
  // the Steps row says its amount once ("6,000 / 8,000 steps"): its status line doesn't repeat the target
  for (const width of [360, 1280]) {
    const m = await open(b, { width }); const p = m.page;
    const st = await p.evaluate(() => { const r = [...document.querySelectorAll(".hb-list .hb-row")].find((x) => /Steps/.test(x.querySelector(".hb-name").textContent));
      return { meta: r.querySelector(".hb-meta").textContent, amt: r.querySelector(".hb-amt").textContent.replace(/\s+/g, " ").trim(), n: (r.textContent.match(/8,000 steps/g) || []).length }; });
    ok(st.n === 1 && /6,000 \/ 8,000 steps/.test(st.amt) && !/8,000/.test(st.meta), width + ": the Steps row shows its steps once (" + JSON.stringify(st) + ")");
    await m.ctx.close();
  }
  // every habit badge's icon against its fill, in every category and wherever badges show: 3:1 at least (WCAG 1.4.11)
  {
    const m = await open(b, { width: 390 }); const p = m.page; const all = {};
    const measure = () => p.evaluate(() => {
      const lum = (c) => { const v = c.match(/[\d.]+/g).slice(0, 3).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
      const out = [];
      document.querySelectorAll(".hb-ic, .hb-ab").forEach((e) => { const svg = e.querySelector("svg"); if (!svg || !e.getClientRects().length) return;
        const ink = [...svg.querySelectorAll("*")].map((x) => getComputedStyle(x)).map((cs) => cs.stroke !== "none" ? cs.stroke : cs.fill).find((c) => c && c !== "none" && !/^rgba\(.*, 0\)$/.test(c));
        const bg = getComputedStyle(e).backgroundColor, a = lum(bg), b2 = lum(ink || bg);
        out.push({ cat: (e.className.match(/cat-\w+/) || ["?"])[0] + (e.matches(".hb-ab") ? " stat" : ""), ratio: Math.round((Math.max(a, b2) + 0.05) / (Math.min(a, b2) + 0.05) * 100) / 100, opacity: +getComputedStyle(svg).opacity });
      }); return out; });
    const add = (xs) => xs.forEach((x) => { const k = x.cat; if (!all[k] || all[k].ratio * all[k].opacity > x.ratio * x.opacity) all[k] = x; });
    add(await measure());
    for (const [qs, wait] of [["?view=progress", ".hb-counters"], ["?view=new", ".mb-tpl"], ["?view=habit&habit=h5", ".hb-habitpanel"]]) { await p.goto(m.BASE + "/habits/" + qs); await p.waitForSelector(wait, { timeout: 15000 }); await sleep(300); add(await measure()); }
    const cats = Object.keys(all), low = cats.filter((k) => !(all[k].ratio >= 3 && all[k].opacity === 1));
    ok(["cat-move", "cat-fuel", "cat-focus", "cat-own"].every((c) => cats.includes(c)) && !low.length, "every badge category's icon is at least 3:1 against its fill " + JSON.stringify(all));
    await m.ctx.close();
  }

  if (unknown.length) console.log("\nUnlisted findings:\n  " + unknown.join("\n  "));
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("FAIL", e && e.stack || e); process.exit(1); });

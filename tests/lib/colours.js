// On-system text colours (FIX-PLAN W11, CONTRACTS C22/C37). One helper for every "is this text an allowed colour" scan.
//   const { textColours } = require("./lib/colours");
//   const r = await textColours(page, { roots, exceptions });   // -> { bad, skipped, checked }
// Every visible text node under the roots (default: main, .mb-tabs and any open dialog) is checked by its parent's
// computed colour against the effective background (the first opaque background of the parent or an ancestor):
//   Midnight Ink #1d1b2e and Dusk Ink #4d5170   on any surface
//   Haze #6c7090                                only on #ffffff or #f7f8fd (Paper / Island)
//   #ffffff                                     only on a #1d1b2e fill
//   Flare Red #c42b3c                           only inside an error: .mb-err, [role=alert], .field-invalid
// Text inside SVG (<text>, <tspan>) is checked by its computed fill, which must be #1d1b2e or #4d5170.
// Text under an opacity below 1 fails too: what is painted is then a blend, not the token.
// Text inside a :disabled or [aria-disabled='true'] control is skipped (WCAG 1.4.3 exempts inactive controls) and listed
// in `skipped`, so the caller can print it. exceptions: [{ sel, colours?: ["#rrggbb"], why }]: text inside an element
// matching sel (in any colour, or only those colours) is allowed; each one is a recorded decision, never a default.
// A root selector that matches nothing is ignored; `checked` says how many text nodes were looked at, so a caller can
// assert it isn't zero.
"use strict";
const INK = "#1d1b2e", DUSK = "#4d5170", HAZE = "#6c7090", WHITE = "#ffffff", FLARE = "#c42b3c";
async function textColours(page, o = {}) {
  const roots = o.roots || ["main", ".mb-tabs", "dialog[open]"];
  const exceptions = (o.exceptions || []).map((e) => ({ sel: e.sel, colours: (e.colours || []).map((c) => c.toLowerCase()), why: e.why || "" }));
  return page.evaluate(([rootSels, exc, P]) => {
    const parse = (c) => { const m = String(c).match(/[\d.]+/g); if (!m) return null; return { hex: "#" + m.slice(0, 3).map((x) => Math.round(+x).toString(16).padStart(2, "0")).join(""), a: m.length > 3 ? +m[3] : 1 }; };
    const bgOf = (el) => {
      for (let n = el; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c && c.a > 0) return c.hex; }
      return "#ffffff";
    };
    const opacityOf = (el) => { let o = 1; for (let n = el; n; n = n.parentElement) o *= +getComputedStyle(n).opacity; return o; };
    const name = (el) => {
      const one = (e) => e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (typeof e.className === "string" && e.className.trim() ? "." + e.className.trim().split(/\s+/).join(".") : (e.className && e.className.baseVal ? "." + e.className.baseVal.trim().split(/\s+/).join(".") : ""));
      const up = el.parentElement && el.parentElement.closest("[id], [class]");
      return (up && up !== el ? one(up) + " > " : "") + one(el);
    };
    const all = [];
    for (const s of rootSels) for (const r of document.querySelectorAll(s)) if (!all.some((x) => x.contains(r))) all.push(r);
    const bad = [], skipped = [], seenSkip = new Set();
    let checked = 0;
    for (const root of all) {
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let t = w.nextNode(); t; t = w.nextNode()) {
        const text = t.textContent.replace(/\s+/g, " ").trim();
        if (!text) continue;
        const el = t.parentElement;
        if (!el || el.closest("[hidden], script, style, template, noscript, title, desc")) continue;
        if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
        const range = document.createRange(); range.selectNodeContents(t);
        const rects = [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
        if (!rects.length) continue;                                  // not painted (or a 1px sr-only clip)
        const ctl = el.closest(":disabled, [aria-disabled='true']");
        if (ctl) { const k = name(ctl) + " '" + text.slice(0, 30) + "'"; if (!seenSkip.has(k)) { seenSkip.add(k); skipped.push(k); } continue; }
        checked++;
        const svg = el instanceof SVGElement;
        const cs = getComputedStyle(el), col = parse(svg ? cs.fill : cs.color), bg = svg ? null : bgOf(el), op = opacityOf(el);
        let why = null;
        if (!col) why = "no colour";
        else if (col.a < 1) why = "alpha " + col.a;
        else if (op < 0.999) why = "under opacity " + +op.toFixed(2);
        else if (svg) { if (col.hex !== P.INK && col.hex !== P.DUSK) why = "SVG fill off-system"; }
        else if (col.hex === P.INK || col.hex === P.DUSK) why = null;
        else if (col.hex === P.HAZE) { if (bg !== "#ffffff" && bg !== "#f7f8fd") why = "Haze off Paper/Island"; }
        else if (col.hex === P.WHITE) { if (bg !== P.INK) why = "white off an ink fill"; }
        else if (col.hex === P.FLARE) { if (!el.closest(".mb-err, [role=alert], .field-invalid")) why = "Flare Red outside an error"; }
        else why = "off-system colour";
        if (why && col) { const e = exc.find((x) => el.closest(x.sel) && (!x.colours.length || x.colours.includes(col.hex))); if (e) why = null; }
        if (why) bad.push(name(el) + " '" + text.slice(0, 40) + "' " + (col ? col.hex : "?") + (bg ? " on " + bg : "") + " (" + why + ")");
      }
    }
    return { bad: [...new Set(bad)], skipped, checked };
  }, [roots, exceptions, { INK, DUSK, HAZE, WHITE, FLARE }]);
}
module.exports = { textColours, INK, DUSK, HAZE, FLARE };

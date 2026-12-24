// Hit boxes for the 48px tap-target checks (CONTRACTS C22). One helper for every 48px scan.
//   const { hitbox, targets48, overlaps } = require("./lib/hitbox");
//   await hitbox(page, elementHandleOrSelector) -> { x, y, w, h } in viewport CSS px: the element's border box united
//     with its ::before and ::after boxes (transforms included), measured through the DevTools protocol, so an
//     invisible pseudo-element hit area counts exactly as the browser lays it out. The box is clipped to what can be
//     tapped: the viewport for a control in fixed-position chrome, else the page's scrollable area (a hit area that
//     sticks out above the page's top or past its sides can never be reached, so it doesn't count).
//   await targets48(page, scope, { inlineExpected }) -> { boxes, small, overlaps }: every visible control inside the
//     scope selector (links, buttons, inputs, selects, textareas, [role=button], [tabindex>=0]); `small` lists those
//     under 48x48, `overlaps` every pair whose hit boxes intersect. inlineExpected: selectors that may be smaller
//     (a recorded inline-link exception); none by default. pending: entries { id, sel } from tests/lib/pending.js,
//     controls whose 48px box waits on an approval; a small one goes in `pendingSmall` instead of `small`, and `pendingSeen`
//     says, per entry id, how many controls it matched and how many of them were small (its stale check reads that).
//     Every control whose clipped box fits the viewport is also scrolled to the middle of the screen (as a person would)
//     and tapped at its four corners (1px in; a corner that is the control's own rounded corner just inside its curve),
//     the middle of each edge and its centre, through elementFromPoint; the scroll is put back after. A tap that lands on
//     anything but the control (or its label) puts it in `small` too, with the points that missed, so a hit area
//     covered by something else, split around a gap or cut off by the screen edge cannot pass.
"use strict";
const sessions = new WeakMap();
async function cdpFor(page) {
  let s = sessions.get(page);
  if (!s) { s = await page.context().newCDPSession(page); await s.send("DOM.enable"); sessions.set(page, s); }
  return s;
}
function quadBox(q) {
  const xs = [q[0], q[2], q[4], q[6]], ys = [q[1], q[3], q[5], q[7]];
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
function union(a, b) {
  if (!a) return b; if (!b) return a;
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}
let seq = 0;
async function hitbox(page, target) {
  const h = typeof target === "string" ? await page.$(target) : target;
  if (!h) throw new Error("hitbox: no element for " + target);
  const mark = "hb" + (++seq);
  await h.evaluate((e, m) => { e.dataset.hitbox = m; }, mark);
  const s = await cdpFor(page);
  try {
    const { root } = await s.send("DOM.getDocument", { depth: 0 });
    const { nodeId } = await s.send("DOM.querySelector", { nodeId: root.nodeId, selector: `[data-hitbox="${mark}"]` });
    const { node } = await s.send("DOM.describeNode", { nodeId, depth: 1 });
    const own = await s.send("DOM.getBoxModel", { nodeId });
    let box = quadBox(own.model.border);
    for (const p of node.pseudoElements || []) {
      if (p.pseudoType !== "before" && p.pseudoType !== "after") continue;
      try {
        const pm = await s.send("DOM.getBoxModel", { backendNodeId: p.backendNodeId });
        const pb = quadBox(pm.model.border);
        if (pb.w > 0 && pb.h > 0) box = union(box, pb);
      } catch (e) { /* a pseudo-element without a box adds nothing */ }
    }
    const clip = await h.evaluate((e) => {
      let fixed = false;
      for (let a = e; a && a.nodeType === 1; a = a.parentElement) if (getComputedStyle(a).position === "fixed") { fixed = true; break; }
      const d = document.documentElement, vw = d.clientWidth, vh = d.clientHeight;
      return fixed ? { x0: 0, y0: 0, x1: vw, y1: vh }
        : { x0: -scrollX, y0: -scrollY, x1: Math.max(d.scrollWidth, vw) - scrollX, y1: Math.max(d.scrollHeight, vh) - scrollY };
    });
    const x = Math.max(box.x, clip.x0), y = Math.max(box.y, clip.y0);
    return { x, y, w: Math.max(0, Math.min(box.x + box.w, clip.x1) - x), h: Math.max(0, Math.min(box.y + box.h, clip.y1) - y) };
  } finally {
    await h.evaluate((e) => { delete e.dataset.hitbox; }).catch(() => {});
  }
}
const CONTROLS = 'a[href], button, input:not([type="hidden"]), select, textarea, [role="button"], [tabindex]:not([tabindex="-1"])';
function intersects(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0.5 && h > 0.5;   // sub-pixel rounding is not an overlap
}
function overlaps(boxes) {
  const out = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    if (intersects(boxes[i].box, boxes[j].box)) out.push([boxes[i].name, boxes[j].name]);
  }
  return out;
}
async function targets48(page, scope, o = {}) {
  const inline = o.inlineExpected || [], pending = (o.pending || []).map((x) => ({ id: x.id, sel: x.sel }));
  const handles = await page.$$(`${scope} :is(${CONTROLS})`);
  const boxes = [];
  for (const h of handles) {
    const info = await h.evaluate((e, [inl, pend]) => {
      const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
      const shown = r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && !e.closest("[hidden]");
      const cls = typeof e.className === "string" && e.className.trim() ? "." + e.className.trim().split(/\s+/).join(".") : "";
      const name = e.tagName.toLowerCase() + cls + " '" + (e.innerText || e.value || e.getAttribute("aria-label") || "").trim().slice(0, 30) + "'";
      const pid = (pend.find((x) => { try { return e.matches(x.sel); } catch (err) { return false; } }) || {}).id || null;   // a broken selector matches nothing
      return { shown, name, inline: inl.some((s) => e.matches(s)), pending: pid };
    }, [inline, pending]);
    if (!info.shown) continue;
    const box = await hitbox(page, h);
    const missed = info.inline ? [] : await h.evaluate((e, b) => {
      const d = document.documentElement, vw = d.clientWidth, vh = d.clientHeight;
      if (!(b.w > 2 && b.h > 2 && b.w <= vw && b.h <= vh)) return [];   // never all on screen at once: not tapped here
      const sx = scrollX, sy = scrollY, r0 = e.getBoundingClientRect(), kept = [];
      for (let a = e.parentElement; a; a = a.parentElement) if (a.scrollTop || a.scrollLeft || a.scrollHeight > a.clientHeight || a.scrollWidth > a.clientWidth) kept.push([a, a.scrollLeft, a.scrollTop]);
      e.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });   // as a person would scroll to it
      const r = e.getBoundingClientRect(), dx = r.left - r0.left, dy = r.top - r0.top;
      const x0 = b.x + dx, y0 = b.y + dy, x1 = x0 + b.w, y1 = y0 + b.h;
      let out = [];
      if (x0 >= 0 && y0 >= 0 && x1 <= vw && y1 <= vh) {
        const own = (t) => !!t && (t === e || e.contains(t) || [...(e.labels || [])].some((l) => l.contains(t)));
        // a corner of the box that is a rounded corner is tapped just inside the curve, not outside it: the control's own
        // curve, or a wrapper's whose corner is within 3px (its border) of the box's, as a segmented control rounds its
        // first and last buttons' outer corners
        const curve = (cx, cy, sideX, sideY, prop) => {
          let best = [0, 0];
          for (let a = e, i = 0; a && a.nodeType === 1 && i < 4; a = a.parentElement, i++) {
            const ar = a === e ? r : a.getBoundingClientRect(), ax = sideX ? ar.right : ar.left, ay = sideY ? ar.bottom : ar.top;
            const tol = a === e ? 0.75 : 3; if (Math.abs(ax - cx) > tol || Math.abs(ay - cy) > tol) continue;
            const q = getComputedStyle(a)[prop].split(" "), f = (v, n) => v.endsWith("%") ? parseFloat(v) / 100 * n : parseFloat(v) || 0;
            const rx = Math.min(f(q[0], ar.width), ar.width / 2), ry = Math.min(f(q[1] || q[0], ar.height), ar.height / 2);
            best = [Math.max(best[0], rx * 0.2929 + Math.abs(ax - cx)), Math.max(best[1], ry * 0.2929 + Math.abs(ay - cy))];
          }
          return best;
        };
        const tl = curve(x0, y0, 0, 0, "borderTopLeftRadius"), tr = curve(x1, y0, 1, 0, "borderTopRightRadius");
        const bl = curve(x0, y1, 0, 1, "borderBottomLeftRadius"), br = curve(x1, y1, 1, 1, "borderBottomRightRadius");
        const pts = [["top-left", x0 + 1 + tl[0], y0 + 1 + tl[1]], ["top-middle", (x0 + x1) / 2, y0 + 1], ["top-right", x1 - 1 - tr[0], y0 + 1 + tr[1]],
          ["middle-left", x0 + 1, (y0 + y1) / 2], ["centre", (x0 + x1) / 2, (y0 + y1) / 2], ["middle-right", x1 - 1, (y0 + y1) / 2],
          ["bottom-left", x0 + 1 + bl[0], y1 - 1 - bl[1]], ["bottom-middle", (x0 + x1) / 2, y1 - 1], ["bottom-right", x1 - 1 - br[0], y1 - 1 - br[1]]];
        const name = (t) => t ? t.tagName.toLowerCase() + (typeof t.className === "string" && t.className.trim() ? "." + t.className.trim().split(/\s+/).join(".") : "") : "nothing";
        out = pts.map(([n, x, y]) => [n, document.elementFromPoint(x, y)]).filter(([, t]) => !own(t)).map(([n, t]) => n + " -> " + name(t));
      }
      kept.forEach(([a, l, t]) => a.scrollTo({ left: l, top: t, behavior: "instant" }));
      scrollTo({ left: sx, top: sy, behavior: "instant" });
      return out;
    }, box);
    boxes.push({ name: info.name, box, inline: info.inline, pending: info.pending, missed });
  }
  const tiny = (b) => b.box.w < 47.5 || b.box.h < 47.5, label = (b) => `${b.name} ${b.box.w.toFixed(1)}x${b.box.h.toFixed(1)}`;
  const small = boxes.filter((b) => !b.inline && !b.pending && tiny(b)).map(label)
    .concat(boxes.filter((b) => b.missed.length && !(!b.pending && tiny(b))).map((b) => `${label(b)} (a tap misses it at: ${b.missed.join(", ")})`));
  const pendingSmall = boxes.filter((b) => !b.inline && b.pending && tiny(b)).map((b) => `[${b.pending}] ${label(b)}`);
  const pendingSeen = {};                                // every entry passed in, with how many controls it matched here
  for (const x of pending) pendingSeen[x.id] = pendingSeen[x.id] || { matched: 0, small: 0 };
  for (const b of boxes) if (b.pending && !b.inline) { const e = pendingSeen[b.pending] = pendingSeen[b.pending] || { matched: 0, small: 0 }; e.matched++; if (tiny(b)) e.small++; }
  return { boxes, small, overlaps: overlaps(boxes), pendingSmall, pendingSeen };
}
module.exports = { hitbox, targets48, overlaps, intersects };

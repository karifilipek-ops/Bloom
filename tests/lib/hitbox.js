// Hit boxes for the 48px tap-target checks (CONTRACTS C22). One helper for every 48px scan.
//   const { hitbox, targets48, overlaps } = require("./lib/hitbox");
//   await hitbox(page, elementHandleOrSelector) -> { x, y, w, h } in viewport CSS px: the element's border box united
//     with its ::before and ::after boxes (transforms included), measured through the DevTools protocol, so an
//     invisible pseudo-element hit area counts exactly as the browser lays it out.
//   await targets48(page, scope, { inlineExpected }) -> { boxes, small, overlaps }: every visible control inside the
//     scope selector (links, buttons, inputs, selects, textareas, [role=button], [tabindex>=0]); `small` lists those
//     under 48x48, `overlaps` every pair whose hit boxes intersect. inlineExpected: selectors that may be smaller
//     (a recorded inline-link exception); none by default.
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
    return box;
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
  const inline = o.inlineExpected || [];
  const handles = await page.$$(`${scope} :is(${CONTROLS})`);
  const boxes = [];
  for (const h of handles) {
    const info = await h.evaluate((e, inl) => {
      const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
      const shown = r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && !e.closest("[hidden]");
      const cls = typeof e.className === "string" && e.className.trim() ? "." + e.className.trim().split(/\s+/).join(".") : "";
      const name = e.tagName.toLowerCase() + cls + " '" + (e.innerText || e.value || e.getAttribute("aria-label") || "").trim().slice(0, 30) + "'";
      return { shown, name, inline: inl.some((s) => e.matches(s)) };
    }, inline);
    if (!info.shown) continue;
    boxes.push({ name: info.name, box: await hitbox(page, h), inline: info.inline });
  }
  const small = boxes.filter((b) => !b.inline && (b.box.w < 47.5 || b.box.h < 47.5)).map((b) => `${b.name} ${b.box.w.toFixed(1)}x${b.box.h.toFixed(1)}`);
  return { boxes, small, overlaps: overlaps(boxes) };
}
module.exports = { hitbox, targets48, overlaps, intersects };

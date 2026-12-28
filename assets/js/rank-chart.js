// The curve on "Where Do You Rank?" (/where-do-you-rank/). plan() works out where everything goes; svg() draws it on
// the page and paint() draws the same plan on a canvas (the share cards), so the two can't disagree.
// The curve is the group's bell() in rank-engine.js, and both markers sit on it. It is split at YOU: cyan to the left,
// lavender to the right, whatever the test, and the What If never moves the split (Tony's "Cyan split", Dec 2026).
// landing() is the example on the tool's home screen: the same drawing and the same reveal, with numbers of its own.
// yours() takes its place there once they have a result: their own curve, in the same box.
(function (root) {
  "use strict";

  var C = { card: "#1d1b2e", guide: "#403e59", curve: "#83e5f6", rest: "#bcb2f6", you: "#83e5f6", demo: "#ff9385", what: "#ffffff", tick: "#d9d5ee" };
  // How strong each side is: its line, its fill at the top and at the base, its dots.
  var LEFT = { line: 1, top: 0.6, base: 0.07, dots: 0.27 }, RIGHT = { line: 0.62, top: 0.1, base: 0.03, dots: 0.13 };
  var TOP = 37.7, FLOOR = 109.7, EDGE = 19;                   // px, from the approved Category Tabs design at 390 wide
  var CHAR = 5.85;                                            // width of one character of the What If label (14.5px VT323)

  var STEM = 23;                                              // where YOU's line starts, under the word

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  // m: { ref, ax, unitToStored(v), you, what, whatText, from, part }   what may be null (the shared image shows the real
  // result only). from: another plan the curve is on its way from, and part (0 to 1) how far it has come.
  // grow: px of extra height for the hill (it gets taller as the page scrolls: stretch() in rank.js).
  // frame: { base, inset } for a picture with its own proportions (the share cards).
  function plan(m, width, frame) {
    var INSET = frame ? frame.inset : EDGE, BASE = frame ? frame.base : FLOOR + (m.grow || 0), HEIGHT = BASE + 23.3, L = INSET, R = width - INSET, W = R - L, ax = m.ax, bell = m.ref.bell(), n = 420;      
    function at(v) {                 // on the way from another plan the scale itself slides, so every mark keeps its order
      var f = ax.at(v), x = L + (ax.reversed ? 1 - f : f) * W;
      return m.from ? m.from.at(v) * (1 - m.part) + x * m.part : x;
    }
    function across(f) { return L + (ax.reversed ? 1 - f : f) * W; }
    function y(h) { return BASE - h * (BASE - TOP); }
    var line = [];
    for (var i = 0; i <= n; i++) { var f = (ax.reversed ? n - i : i) / n; line.push([across(f), y(bell.height(m.unitToStored(ax.value(f))))]); }
    var peak = bell.mode / m.unitToStored(1), top = across(ax.at(peak)), seat = line.findIndex(function (p) { return p[0] > top; });
    if (peak > ax.lo && peak < ax.hi && seat > 0) line.splice(seat, 0, [top, TOP]);       // a joke entry can stretch the axis until the whole peak falls between two points
    if (m.from) line = between(m.from.line, line, m.part, BASE, TOP, m.from.base);
    var d = line.map(function (p, i) { return (i ? "L" : "M") + p[0].toFixed(2) + " " + p[1].toFixed(2); }).join("");
    var first = line[0], last = line[line.length - 1];
    var out = { width: width, height: HEIGHT, top: TOP, base: BASE, L: L, R: R, line: line, curve: d, area: "M" + first[0].toFixed(2) + " " + BASE + line.map(function (p) { return "L" + p[0].toFixed(2) + " " + p[1].toFixed(2); }).join("") + "L" + last[0].toFixed(2) + " " + BASE + "Z" };
    out.guides = [0, 1, 2, 3].map(function (i) { return TOP + i * (BASE - TOP) / 3; });
    // On the way from another plan, numbers on both scales just slide. The old scale's others fade first, then the new one's.
    var before = m.from ? m.from.ticks : [], late = m.from ? clamp((m.part - 0.35) / 0.65, 0, 1) : 1;
    function same(list, t) { return list.filter(function (o) { return o.label === t.label; })[0]; }
    // A long number at the very end ("1:00:00") stops short of the card's edge. The share cards see to their own.
    function under(t) { var half = t.label.length * 6.3 / 2 + 8; return frame ? at(t.value) : clamp(at(t.value), half, width - half); }
    out.ticks = ax.ticks.map(function (t) { var o = same(before, t); return { x: under(t), value: t.value, label: t.label, seen: o ? o.seen + (1 - o.seen) * m.part : late }; });
    before.forEach(function (t) { var o = t.seen * (1 - m.part / 0.35); if (o > 0 && !same(ax.ticks, t)) out.ticks.push({ x: under(t), value: t.value, label: t.label, seen: o }); });
    function mark(v) { var x = at(v); return { x: x, y: m.from ? heightAt(line, x) : y(bell.height(m.unitToStored(v))) }; }
    out.at = at;

    var you = mark(m.you);
    you.label = clamp(you.x, 15, width - 15);
    out.you = you;
    if (m.what != null) { out.what = ghost(out, at(m.what), m.whatText); }
    return out;
  }

  // The What If: a diamond on the curve with its label above it, both moving in one continuous line as the slider does.
  // `x` is where on the chart it stands. The label sits straight above the diamond, clear of the curve below it, and steps
  // aside for YOU: it waits beside YOU's line until the diamond has passed, and only then changes `side` (rank.js fades
  // it out and in). `was` is the side it is on now: within a few pixels of YOU it stays there, so a finger resting on the
  // spot doesn't send it back and forth.
  function ghost(p, x, text, was) {
    var y = heightAt(p.line, x), len = text.length * CHAR, half = len / 2, you = p.you, clear = half + 20;
    // Two scores a few pixels apart would draw one mark on top of the other. Neither may move, so the diamond shrinks as
    // it nears YOU's square and is gone when it is inside it: the label still says where the What If is.
    var near = Math.max(Math.abs(x - you.x), Math.abs(y - you.y)), r = near < 7.6 ? 0 : Math.min(5, near - 7.2);
    var lo = half + 5, hi = p.width - half - 5, side = was || (x >= you.x ? 1 : -1);
    if (side > 0 ? you.x + clear > hi : you.x - clear < lo) {
      // Little room between YOU and the edge of the card: low on the curve the label fits beside the line itself, under the
      // word YOU. Otherwise it goes to the other side.
      var snug = half + 6, at = you.x + side * snug, fits = side > 0 ? at <= hi : at >= lo;
      if (fits && settle({ x: x, y: y, r: r, c: at, len: len }, p).box.t > 22) clear = snug; else side = -side;
    }
    var c = clamp(x, lo, hi); c = clamp(side > 0 ? Math.max(c, you.x + clear) : Math.min(c, you.x - clear), lo, hi);
    return settle({ x: x, y: y, r: r, side: side, c: c, text: text, len: len }, p);
  }
  // Fills in what follows from where the label is across the card (w.c).
  function settle(w, p) {
    // Clear of the curve under the label, and of the diamond. Next to a steep hill it starts to climb early, so a dragged
    // label rises over it at a steady pace instead of hopping.
    var half = w.len / 2, y = w.y - 25;
    p.line.forEach(function (q) { y = Math.min(y, q[1] - 13 + 2.6 * Math.max(0, Math.abs(q[0] - w.c) - half - 3), q[1] - 25 + 2.6 * Math.abs(q[0] - w.x)); });
    w.ly = Math.max(10, y);
    w.base = p.base;
    w.box = { a: w.c - half, b: w.c + half, t: w.ly - 7.5, u: w.ly + 6 }; w.textX = w.box.a; w.textY = w.ly + 4.4;
    var foot = clamp(w.x, w.c - Math.max(0, half - 8), w.c + Math.max(0, half - 8));
    // It starts at the diamond's tip, or at the edge of YOU's square while the What If is inside it.
    var from = [w.x, w.y - w.r - 1.5], to = [foot, w.ly + 8.5], n = 0, inside = function (q) { return Math.abs(q[0] - p.you.x) < 8 && Math.abs(q[1] - p.you.y) < 8; }, at = from;
    while (n < 40 && inside(at)) { n++; at = [from[0] + (to[0] - from[0]) * n / 40, from[1] + (to[1] - from[1]) * n / 40]; }
    w.leader = [at, to];
    // Sliding from one side of YOU to the other near the top of the card, the label passes the word YOU: it fades there so the two are never read as one.
    w.seen = w.box.t > 22 ? 1 : clamp(1 + Math.max(w.box.a - p.you.label - 10.5, p.you.label - 10.5 - w.box.b) / 10, 0, 1);
    w.drop = clamp((p.base - w.y - 13) / 12, 0, 1) * (w.r / 5);                          // the dashes down to the scale fade as the curve comes down
    return w;
  }
  function ghostParts(w) {
    return {
      ".rk-drop": { d: "M" + w.x.toFixed(2) + " " + (w.y + 9).toFixed(2) + "V" + Math.max(w.y + 9, w.base).toFixed(2), "stroke-opacity": w.drop.toFixed(3) },
      ".rk-lead": { d: "M" + w.leader.map(function (q) { return q[0].toFixed(2) + " " + q[1].toFixed(2); }).join("L"), "stroke-opacity": (w.lead === 0 ? 0 : w.seen).toFixed(3) },
      ".rk-dia": { d: "M" + w.x.toFixed(2) + " " + (w.y - w.r).toFixed(2) + "l" + w.r + " " + w.r + "l" + -w.r + " " + w.r + "l" + -w.r + " " + -w.r + "Z", "stroke-opacity": w.r > 0.4 ? 1 : 0 },
      ".rk-whatl": { x: w.textX.toFixed(2), y: w.textY.toFixed(2), opacity: w.seen.toFixed(3) }      // the whole label, with its dark outline: that would cut into the word YOU
    };
  }
  function attrs(o) { return Object.keys(o).map(function (k) { return " " + k + '="' + o[k] + '"'; }).join(""); }
  // Moves the drawn What If without redrawing the chart.
  function moveGhost(el, w) {
    var all = ghostParts(w);
    Object.keys(all).forEach(function (sel) { var n = el.querySelector(sel); if (n) for (var k in all[sel]) n.setAttribute(k, all[sel][k]); });
    var t = el.querySelector(".rk-whatl"); if (t && t.textContent !== w.text) t.textContent = w.text;
  }

  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  // The hill: its fill and dots, then its line, each drawn once per side of YOU and cut there. `id` keeps two charts on one page apart.
  function hill(p, id, sides) {
    var tall = p.base - p.top, s = "<defs>";
    sides.forEach(function (k, i) {
      s += '<linearGradient id="' + id + "-g" + i + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + k.color + '" stop-opacity="' + k.look.top + '"/><stop offset="1" stop-color="' + k.color + '" stop-opacity="' + k.look.base + '"/></linearGradient>' +
        '<pattern id="' + id + "-d" + i + '" width="4.1" height="4.1" patternUnits="userSpaceOnUse" x="' + p.L + '" y="' + (p.base - 4.7) + '"><rect width="1.35" height="1.35" fill="' + k.color + '" fill-opacity="' + k.look.dots + '"/></pattern>' +
        '<clipPath id="' + id + "-c" + i + '"><rect class="rk-side' + i + '" x="' + k.x.toFixed(2) + '" y="0" width="' + k.w.toFixed(2) + '" height="' + p.height + '"/></clipPath>';
    });
    s += '<clipPath id="' + id + '-area"><path class="rk-area" d="' + p.area + '"/></clipPath></defs>';
    p.guides.forEach(function (g) { s += '<path d="M' + p.L + " " + g.toFixed(2) + "H" + p.R + '" stroke="' + C.guide + '" stroke-width="1"/>'; });
    s += '<g clip-path="url(#' + id + '-area)"><g class="rk-shade">';
    sides.forEach(function (k, i) {
      s += '<g clip-path="url(#' + id + "-c" + i + ')"><rect class="rk-tone" x="0" y="' + p.top + '" width="' + p.width + '" height="' + tall + '" fill="url(#' + id + "-g" + i + ')"/>' +
        '<rect x="0" y="' + p.top + '" width="' + p.width + '" height="' + tall + '" fill="url(#' + id + "-d" + i + ')"/></g>';
    });
    s += "</g></g>";
    sides.forEach(function (k, i) { s += '<g clip-path="url(#' + id + "-c" + i + ')"><path class="rk-line" d="' + p.curve + '" fill="none" stroke="' + k.color + '" stroke-opacity="' + k.look.line + '" stroke-width="2.4" stroke-linejoin="round"/></g>'; });
    return s;
  }
  function open(p) { return '<svg width="' + p.width + '" height="' + p.height + '" viewBox="0 0 ' + p.width + " " + p.height + '" aria-hidden="true" focusable="false">'; }

  function svg(p) {
    var s = open(p) + hill(p, "rk", [{ color: C.curve, look: LEFT, x: 0, w: p.you.x }, { color: C.rest, look: RIGHT, x: p.you.x, w: p.width - p.you.x }]);
    p.ticks.forEach(function (t) { s += '<text class="rk-tick" x="' + t.x + '" y="' + (p.base + 18.6) + '" text-anchor="middle"' + (t.seen < 1 ? ' fill-opacity="' + t.seen.toFixed(3) + '"' : "") + ">" + esc(t.label) + "</text>"; });
    s += '<g class="rk-marks">';
    var w = p.what, g = w && ghostParts(w), gg = '<g class="rk-ghost">';
    if (w) s += gg + '<path class="rk-drop"' + attrs(g[".rk-drop"]) + ' stroke="' + C.what + '" stroke-width="1.7" stroke-dasharray="4 3"/></g>';
    s += '<path class="rk-stem" d="M' + p.you.x + " " + STEM + "V" + p.base + '" stroke="' + C.you + '" stroke-width="2"/>' +
      '<rect x="' + (p.you.x - 5) + '" y="' + (p.you.y - 5) + '" width="10" height="10" fill="' + C.you + '" stroke="' + C.card + '" stroke-width="2" paint-order="stroke" class="rk-sq"/>' +
      '<text class="rk-youl" x="' + p.you.label + '" y="17.2" text-anchor="middle">YOU</text>';
    if (w) s += gg + '<path class="rk-lead"' + attrs(g[".rk-lead"]) + ' fill="none" stroke="' + C.what + '" stroke-width="1.5" stroke-dasharray="4 2.6"/>' +
      '<path class="rk-dia"' + attrs(g[".rk-dia"]) + ' fill="' + C.card + '" stroke="' + C.what + '" stroke-width="1.9"/>' +
      '<text class="rk-whatl"' + attrs(g[".rk-whatl"]) + ">" + esc(w.text) + "</text></g>";
    return s + "</g></svg>";
  }

  // ---------- the example on the tool's home screen ----------
  // A plain bell with one mark on its way down, and "TOP 11%": where that spot is on such a bell. Nobody's result.
  // Its measurements are from the approved home screen, 362px wide; on a wider card only the hill gets wider.
  function landing(width, grow) {
    var L = 16.8, R = width - 16.8, top = 32.4, base = 111.8 + (grow || 0), line = [], n = 240;
    function x(f) { return L + f * (R - L); }
    function y(f) { return base - Math.exp(-Math.pow((f - 0.438) / 0.1675, 2) / 2) * (base - top); }
    for (var i = 0; i <= n; i++) line.push([x(i / n), y(i / n)]);
    var d = line.map(function (p, i) { return (i ? "L" : "M") + p[0].toFixed(2) + " " + p[1].toFixed(2); }).join(""), you = { x: x(0.647), y: y(0.647) };
    you.label = you.x;
    var out = { width: width, height: base + 12.2, top: top, base: base, L: L, R: R, line: line, curve: d, area: d + "L" + R + " " + base + "L" + L + " " + base + "Z", you: you, stem: 21 };
    out.guides = [];      // rank.css draws them, so the card has them before the scripts have run
    out.what = { leader: [[you.x + 7, you.y - 5.2], [you.x + 35, you.y - 26.6]], seen: 1 };
    return out;
  }
  function landingSvg(p) {
    var w = p.what.leader, label = ' class="rk-demo-l"';
    return open(p) + hill(p, "rk0", [{ color: C.curve, look: LEFT, x: 0, w: p.width }]) + '<g class="rk-marks"><g class="rk-ghost"><path class="rk-lead" d="M' + w[0][0].toFixed(2) + " " + w[0][1].toFixed(2) + "L" + w[1][0].toFixed(2) + " " + w[1][1].toFixed(2) + '" fill="none" stroke="' + C.what + '" stroke-width="1.8" stroke-dasharray="1.8 3"/></g>' +
      '<path class="rk-stem" d="M' + p.you.x.toFixed(2) + " " + p.stem + "V" + p.base + '" stroke="' + C.demo + '" stroke-width="1.6" stroke-dasharray="4 3"/>' +
      '<circle class="rk-sq" cx="' + p.you.x.toFixed(2) + '" cy="' + p.you.y.toFixed(2) + '" r="5" fill="' + C.demo + '" stroke="' + C.card + '" stroke-width="3" paint-order="stroke"/>' +
      '<g class="rk-youl"><text' + label + ' x="' + p.you.x.toFixed(2) + '" y="14.6" text-anchor="middle" fill="' + C.demo + '">YOU</text></g>' +
      '<g class="rk-whatl"><text' + label + ' x="' + (w[1][0] + 8.5).toFixed(2) + '" y="' + (p.you.y - 24.2).toFixed(2) + '" fill="' + C.what + '">TOP 11%</text></g></g></svg>';
  }

  // Their own result in the example's place: `p` is its plan, fitted to the same box, and `text` its corner words ("TOP 26%").
  // The words sit up and to the right of YOU like the example's, or to the left, wherever they clear the curve and the card's
  // edge. At the ends of the scale neither does, and they go beside the word YOU, above the hill.
  // grow: px taller as the page scrolls. The words keep the side they had at the usual size, so they never jump across.
  function yours(p, text, grow) {
    var rest = grow ? yours(p, text) : null, L = 16.8, R = p.width - 16.8, top = 32.4, base = 111.8 + (grow || 0), wide = text.length * 8.8;
    function fit(q) { return [L + (q[0] - p.L) / (p.R - p.L) * (R - L), base - (p.base - q[1]) / (p.base - p.top) * (base - top)]; }
    var line = p.line.map(fit), at = fit([p.you.x, p.you.y]), x = at[0], y = at[1], label = clamp(x, L + 13, R - 13), ty = Math.max(14.6, y - 24.2), words = null, leader = null;
    (rest ? [rest.side] : [1, -1]).forEach(function (side) {
      if (!side) return;
      var a = side > 0 ? x + 43.5 : x - 43.5 - wide, b = a + wide, from = [x + side * 7, Math.max(y - 5.2, 24)], to = [x + side * 35, ty - 2.4];
      if (words || a < L || b > R + 4) return;
      if (rest) { words = { x: a, y: ty, side: side }; leader = [from, to]; return; }
      var clear = line.every(function (q) {
        var on = (q[0] - from[0]) / (to[0] - from[0]);
        return (q[0] < a - 4 || q[0] > b + 4 || q[1] > ty + 6) && (on < 0 || on > 1 || q[1] > from[1] + (to[1] - from[1]) * on + 2);
      });
      if (clear) { words = { x: a, y: ty, side: side }; leader = [from, to]; }
    });
    if (!words) words = { x: label + 24 + wide <= R + 4 ? label + 24 : label - 24 - wide, y: 14.6 };
    var d = line.map(function (q, i) { return (i ? "L" : "M") + q[0].toFixed(2) + " " + q[1].toFixed(2); }).join("");
    return { width: p.width, height: base + 12.2, side: words.side || 0, top: top, base: base, L: L, R: R, line: line, curve: d, area: d + "L" + line[line.length - 1][0].toFixed(2) + " " + base + "L" + line[0][0].toFixed(2) + " " + base + "Z", guides: [], you: { x: x, y: y, label: label }, words: words, leader: leader, text: text };
  }
  function yoursSvg(p) {
    var x = p.you.x, y = p.you.y, w = p.leader;
    return open(p) + hill(p, "rk0", [{ color: C.curve, look: LEFT, x: 0, w: x }, { color: C.rest, look: RIGHT, x: x, w: p.width - x }]) + '<g class="rk-marks">' +
      (w ? '<path class="rk-lead" d="M' + w[0][0].toFixed(2) + " " + w[0][1].toFixed(2) + "L" + w[1][0].toFixed(2) + " " + w[1][1].toFixed(2) + '" fill="none" stroke="' + C.what + '" stroke-width="1.8" stroke-dasharray="1.8 3"/>' : "") +
      '<path class="rk-stem" d="M' + x.toFixed(2) + " 21V" + p.base + '" stroke="' + C.you + '" stroke-width="2"/>' +
      '<rect class="rk-sq" x="' + (x - 5).toFixed(2) + '" y="' + (y - 5).toFixed(2) + '" width="10" height="10" fill="' + C.you + '" stroke="' + C.card + '" stroke-width="2" paint-order="stroke"/>' +
      '<text class="rk-demo-l" x="' + p.you.label.toFixed(2) + '" y="14.6" text-anchor="middle" fill="' + C.you + '">YOU</text>' +
      '<text class="rk-demo-l" x="' + p.words.x.toFixed(2) + '" y="' + p.words.y.toFixed(2) + '" fill="' + C.what + '">' + esc(p.text) + "</text></g></svg>";
  }

  // ---------- the reveal: "Rise + Glide" with rolling digits, 1.4 seconds, from Tony's motion reference (Dec 2026) ----------
  // One clock drives all of it:
  //      0-600   the curve rises from its baseline
  //   180-1300   YOU glides along the curve, with the bright side attached to it
  //   120-1208   the first digit of their result rolls; the last starts 92 ms after it
  //   1000-1400  the unit beside it (lb or kg) fades in where it stands
  //   1125-1400  YOU's line, its label, the line under the curve and the What If settle
  var LONG = 1400;
  function smooth(n) { return n * n * (3 - 2 * n); }
  function part(ms, a, b) { return clamp((ms - a) / (b - a), 0, 1); }
  function ease(ms, a, b) { return smooth(part(ms, a, b)); }
  // speeds up over the first 26%, slows over the last 42%, steady between
  function glide(u) {
    var a = 0.26, b = 0.42, norm = 1 - (a + b) / 2;
    function ramp(x, d) { return (x - d / Math.PI * Math.sin(Math.PI * x / d)) / 2; }
    return u < a ? ramp(u, a) / norm : u > 1 - b ? 1 - ramp(1 - u, b) / norm : (u - a / 2) / norm;
  }
  function heightAt(line, x) {
    var i = 1; while (i < line.length - 1 && line[i][0] < x) i++;
    var p = line[i - 1], q = line[i];
    return q[0] > p[0] ? p[1] + (q[1] - p[1]) * clamp((x - p[0]) / (q[0] - p[0]), 0, 1) : p[1];
  }
  // How far across YOU is after a fraction of the walk. Measured along the curve, so the steep parts don't rush.
  function walk(p, fraction) {
    if (fraction <= 0 || fraction >= 1) return clamp(fraction, 0, 1);
    var n = 400, i;
    if (!p.walked) {
      p.walked = [0];
      for (i = 1; i <= n; i++) p.walked[i] = p.walked[i - 1] + Math.hypot((p.you.x - p.L) / n, heightAt(p.line, p.L + (p.you.x - p.L) * i / n) - heightAt(p.line, p.L + (p.you.x - p.L) * (i - 1) / n));
    }
    var want = fraction * p.walked[n];
    for (i = 1; i < n && p.walked[i] < want;) i++;
    return (i - 1 + (want - p.walked[i - 1]) / (p.walked[i] - p.walked[i - 1] || 1)) / n;
  }
  // The curve `part` of the way from one hill to another. Each height moves sideways from where the old hill has it to where
  // the new one does, so it is a single hill all the way. Mixing the two heights at each spot gives a wide hill turning into a
  // narrow one a shoulder.
  var LEVELS = [];
  for (var v = 0; v <= 60; v++) LEVELS.push(0.5 * Math.pow(0.001, 1 - v / 60));       // the foot and tail, 0.0005 to 0.5 of the peak
  for (v = 1; v <= 60; v++) LEVELS.push(1 - 0.5 * Math.pow(1 - v / 60, 2));            // and up to the peak itself
  function sides(line, base, top) {      // where each height is on the way up and on the way down, the ends of the line below it
    var peak = 0, up = [], down = [], i, j;
    line.forEach(function (p, n) { if (p[1] < line[peak][1]) peak = n; });
    function cross(p, q, y) { return p[1] === q[1] ? q[0] : p[0] + (q[0] - p[0]) * clamp((y - p[1]) / (q[1] - p[1]), 0, 1); }
    i = 0; j = line.length - 1;
    LEVELS.forEach(function (h) {
      var y = base - h * (base - top);
      while (i < peak && line[i][1] > y) i++;
      while (j > peak && line[j][1] > y) j--;
      up.push(i ? cross(line[i - 1], line[i], y) : line[0][0]);
      down.push(j < line.length - 1 ? cross(line[j + 1], line[j], y) : line[j][0]);
    });
    return { up: up, down: down };
  }
  function between(a, b, part, base, top, was) {      // was: where the old curve stands, if the chart has grown since
    var from = sides(a, was || base, top), to = sides(b, base, top);
    function mix(side) { return LEVELS.map(function (h, i) { return [from[side][i] * (1 - part) + to[side][i] * part, base - h * (base - top)]; }); }
    var line = mix("up").concat(mix("down").reverse());
    while (line[0][0] === line[1][0]) line.shift();      // below where either hill starts, the ends would be a tiny wall
    while (line[line.length - 1][0] === line[line.length - 2][0]) line.pop();
    // Past the lowest height the line still runs to both edges of the chart, or its end would hang short and snap there.
    function edge(p, q, near) { return [p[0], Math.max(near[1], p[1] * (1 - part) + q[1] * part)]; }
    if (line[0][0] > b[0][0]) line.unshift(edge(a[0], b[0], line[0]));
    if (line[line.length - 1][0] < b[b.length - 1][0]) line.push(edge(a[a.length - 1], b[b.length - 1], line[line.length - 1]));
    return line;
  }
  function path(p, lift) { return "M" + p.line.map(function (q) { return q[0].toFixed(2) + " " + (p.base - (p.base - q[1]) * lift).toFixed(2); }).join("L"); }

  // Sets the chart that svg() drew to `ms` into the reveal, and says how visible the text outside it should be.
  function frame(el, p, ms) {
    function set(sel, attrs) { el.querySelectorAll(sel).forEach(function (n) { for (var k in attrs) n.setAttribute(k, attrs[k]); }); }
    var lift = 0.006 + 0.994 * (1 - Math.pow(1 - ease(ms, 0, 600), 1.45)), d = path(p, lift), tall = (p.base - p.top) * lift, shade = ease(ms, 60, 580);
    var x = p.L + (p.you.x - p.L) * walk(p, glide(part(ms, 180, LONG - 100))), y = p.base - (p.base - (x === p.you.x ? p.you.y : heightAt(p.line, x))) * lift, stem = p.stem || STEM;
    var mark = ease(ms, LONG - 275, LONG - 55), you = ease(ms, LONG - 190, LONG - 35);
    set(".rk-line", { d: d, opacity: 0.32 + 0.68 * ease(ms, 0, 340) });
    set(".rk-area", { d: d + "L" + p.line[p.line.length - 1][0].toFixed(2) + " " + p.base + "L" + p.line[0][0].toFixed(2) + " " + p.base + "Z" });
    set(".rk-shade", { opacity: shade });
    set(".rk-tone", { y: p.base - tall, height: tall });
    if (el.querySelector(".rk-side1")) { set(".rk-side0", { width: x }); set(".rk-side1", { x: x, width: p.width - x }); }      // the split travels with YOU
    set(".rk-stem", { d: "M" + x + " " + (y + (stem - y) * mark) + "V" + p.base, opacity: ease(ms, 200, 440) });
    set("rect.rk-sq", { x: x - 5, y: y - 5 }); set("circle.rk-sq", { cx: x, cy: y }); set(".rk-sq", { opacity: ease(ms, 140, 290) });
    // The What If comes off YOU's mark last: its line grows out of the square, then its number is there.
    set(".rk-ghost", { opacity: ease(ms, LONG - 190, LONG - 90) });
    if (p.what) {
      var a = p.what.leader[0], b = p.what.leader[1], out = ease(ms, LONG - 190, LONG - 20);
      set(".rk-lead", { d: "M" + a[0].toFixed(2) + " " + a[1].toFixed(2) + "L" + (a[0] + (b[0] - a[0]) * out).toFixed(2) + " " + (a[1] + (b[1] - a[1]) * out).toFixed(2) });
      set(".rk-whatl", { opacity: ease(ms, LONG - 110, LONG) * p.what.seen });
    }
    set(".rk-youl", { opacity: you, transform: "translate(0 " + (-3 * (1 - you)).toFixed(2) + ")" });
    return { cap: ease(ms, LONG - 200, LONG), unit: ease(ms, 1000, LONG), landed: ms >= LONG - 65 };
  }
  // The column for digit `value`, number `i` of `count`: which two figures show, and where. d is in rows, 0 is the resting place.
  function roll(ms, value, i, count, down) {      // down: from 9 to the digit, instead of up to it from 0
    if (down) value = 9 - value;
    var late = i * 92 / Math.max(1, count - 1), raw = glide(part(ms, 120 + late, LONG - 192 + late)) * value;
    var at = Math.max(0, raw - 0.24 * Math.sin(raw * 2 * Math.PI) / (2 * Math.PI)), k = Math.min(value, Math.floor(at + 1e-9)), show = [];
    for (var n = k; n <= Math.min(value, k + 1); n++) { var off = n - at, far = Math.min(1, Math.abs(off)); show.push({ n: down ? 9 - n : n, d: down ? -off : off, squash: 1 - 0.18 * far, opacity: 1 - 0.7 * smooth(far) }); }
    return { show: show, opacity: 0.48 + 0.52 * ease(ms, 100, 450), shadow: ease(ms, LONG - 390 + late, LONG - 192 + late) };
  }

  // The same plan on a canvas, at (0, 0) in the plan's own px: the hill, YOU's line from `stem` down, and its square.
  // The caller scales and moves the context, and writes the words.
  function paint(g, p, stem, half) {
    function stroke(d, color, w, seen) { g.save(); g.globalAlpha = seen; g.strokeStyle = color; g.lineWidth = w; g.lineJoin = "round"; g.stroke(new Path2D(d)); g.restore(); }
    p.guides.forEach(function (y) { stroke("M" + p.L + " " + y + "H" + p.R, "#cfc8f5", 0.75, 0.16); });
    [[LEFT, C.curve, 0, p.you.x], [RIGHT, C.rest, p.you.x, p.width - p.you.x]].forEach(function (k) {
      var f = g.createLinearGradient(0, p.top, 0, p.base), tint = "rgba(" + [1, 3, 5].map(function (i) { return parseInt(k[1].substr(i, 2), 16); }).join() + ",";
      f.addColorStop(0, tint + k[0].top + ")"); f.addColorStop(1, tint + k[0].base + ")");
      g.save(); g.beginPath(); g.rect(k[2], 0, k[3], p.height); g.clip();
      g.save(); g.clip(new Path2D(p.area)); g.fillStyle = f; g.fillRect(k[2], p.top, k[3], p.base - p.top);
      g.fillStyle = tint + k[0].dots + ")";
      for (var y = p.base - 4.7; y > p.top; y -= 4.1) for (var x = p.L; x < p.R; x += 4.1) g.fillRect(x, y, 1.45, 1.45);
      g.restore(); stroke(p.curve, k[1], 2.5, k[0].line); g.restore();
    });
    stroke("M" + p.you.x + " " + stem + "V" + p.base, C.you, 2.1, 1);
    g.fillStyle = C.card; g.fillRect(p.you.x - half - 2.1, p.you.y - half - 2.1, 2 * half + 4.2, 2 * half + 4.2);
    g.fillStyle = C.you; g.fillRect(p.you.x - half, p.you.y - half, 2 * half, 2 * half);
  }

  root.RankChart = { plan: plan, svg: svg, landing: landing, landingSvg: landingSvg, yours: yours, yoursSvg: yoursSvg, ghost: ghost, moveGhost: moveGhost, frame: frame, roll: roll, LONG: LONG, paint: paint, COLORS: C };
})(window);

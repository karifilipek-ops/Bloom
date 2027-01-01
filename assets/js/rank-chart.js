// The curve on "Where Do You Rank?" (/where-do-you-rank/). plan() works out where everything goes; svg() draws it on
// the page and paint() draws the same plan on a canvas (the share cards), so the two can't disagree.
// The curve is the group's bell() in rank-engine.js, and both markers sit on it. It is split at YOU: bright Mist to the
// left, dim lavender to the right, whatever the test, and the What If never moves the split. Only YOU is cyan (Tony, 1 Jan 2027).
// landing() is the example on the tool's home screen, and home() draws their own result there once they have one. Both are
// this same plan, so the home and a result are one drawing (Tony, 29 Dec 2026; a real bench press since 1 Jan 2027).
(function (root) {
  "use strict";

  var C = { card: "#1d1b2e", guide: "#403e59", curve: "#e0d3ff", rest: "#bcb2f6", you: "#64f2ff", what: "#ffffff", scale: "#6a6790" };
  // How strong each side is: its line, its fill at the top and at the base, its dots.
  var LEFT = { line: 1, top: 0.45, base: 0.0525, dots: 0.27 }, RIGHT = { line: 0.62, top: 0.1, base: 0.03, dots: 0.13 };
  var TOP = 37.7, FLOOR = 149.7, EDGE = 19;                   // px, from the approved Category Tabs design at 390 wide, with the hill 40px taller (Tony, 28 Dec 2026)
  var CHAR = 6.25;                                            // width of one character of the What If label (15.5px VT323, the size of YOU)

  // YOU is a small round point on the curve, with its line down to the scale and the word in the scale's own row. All of it is
  // as thin as Krillion's (Tony, 1 Jan 2027). NEAR: a What If this close to YOU is inside its point.
  var DOT = 3, LINE = 1.6, STEM = 1.3, NEAR = 6;

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  // m: { ref, ax, unitToStored(v), you, what, whatText, from, part }   what may be null (the shared image shows the real
  // result only). from: another plan the curve is on its way from, and part (0 to 1) how far it has come. slide: the same
  // for YOU on its way to a new place, with or without another curve.
  // frame: { base, inset } for a picture with its own proportions (the share cards; card: it stands in a card on the page).
  function plan(m, width, frame) {
    var INSET = frame ? frame.inset : EDGE, BASE = frame ? frame.base : FLOOR, HEIGHT = BASE + 23.3, L = INSET, R = width - INSET, W = R - L, ax = m.ax, bell = m.ref.bell(), n = 420;      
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
    if (m.from) line = between(m.from.line, line, m.part, BASE, TOP);
    var d = line.map(function (p, i) { return (i ? "L" : "M") + p[0].toFixed(2) + " " + p[1].toFixed(2); }).join("");
    var first = line[0], last = line[line.length - 1];
    var out = { width: width, height: HEIGHT, top: TOP, base: BASE, L: L, R: R, line: line, curve: d, area: "M" + first[0].toFixed(2) + " " + BASE + line.map(function (p) { return "L" + p[0].toFixed(2) + " " + p[1].toFixed(2); }).join("") + "L" + last[0].toFixed(2) + " " + BASE + "Z" };
    out.guides = [0, 1, 2, 3].map(function (i) { return TOP + i * (BASE - TOP) / 3; });
    // On the way from another plan, numbers on both scales just slide. The old scale's others fade first, then the new one's.
    var before = m.from ? m.from.ticks : [], late = m.from ? clamp((m.part - 0.35) / 0.65, 0, 1) : 1;
    function same(list, t) { return list.filter(function (o) { return o.label === t.label; })[0]; }
    // A long number at the very end ("1:00:00") stops short of the card's edge. The share cards see to their own.
    function under(t) { var half = t.label.length * 6.3 / 2 + 8; return frame && !frame.card ? at(t.value) : clamp(at(t.value), half, width - half); }
    out.ticks = ax.ticks.map(function (t) { var o = same(before, t); return { x: under(t), mark: at(t.value), value: t.value, label: t.label, seen: o ? o.seen + (1 - o.seen) * m.part : late }; });
    before.forEach(function (t) { var o = t.seen * (1 - m.part / 0.35); if (o > 0 && !same(ax.ticks, t)) out.ticks.push({ x: under(t), mark: at(t.value), value: t.value, label: t.label, seen: o }); });
    out.ticks.forEach(function (t) { t.marked = t.seen; });      // its mark on the line stays, even where YOU takes the place of its number
    function mark(v) { var x = at(v); return { x: x, y: m.from ? heightAt(line, x) : y(bell.height(m.unitToStored(v))) }; }
    out.at = at;

    var you = mark(m.you);
    you.label = clamp(you.x, 15, width - 15);
    out.you = you;
    // YOU stands among the scale's numbers, and one it would touch gives way to it. At rest a number is there or not; while
    // YOU slides, one fades as the word comes past, so nothing blinks. The share cards have no word YOU and keep every number.
    var soft = m.slide == null ? 0 : 32 * m.slide * (1 - m.slide);
    out.ticks.forEach(function (t) { var gap = Math.abs(t.x - you.label) - t.label.length * 6.3 / 2 - 11 - 8; t.seen *= soft > 0.5 ? clamp(0.5 + gap / soft, 0, 1) : gap >= 0 ? 1 : 0; });
    if (m.what != null) out.what = ghost(out, at(m.what), m.whatText, m.side != null ? m.side : m.what === m.you ? rest(out) : at(m.what) > you.x ? 1 : -1);
    return out;
  }

  // The What If: a diamond on the curve with its label right beside it, no line between them (Tony, 1 Jan 2027). `x` is where
  // on the chart it stands. The label is to the upper right of its point. On the way up the hill that spot is inside the
  // hill, so there it is to the upper left. `side` is the side of YOU it is on, because a number is never written on the side
  // it doesn't belong on: 1 right, -1 left (rank.js fades it from one to the other), and in between while YOU slides.
  function ghost(p, x, text, side) {
    var y = heightAt(p.line, x), len = text.length * CHAR, half = len / 2, far = half + 7, you = p.you, edge = 5;
    // Two scores a few pixels apart would draw one mark on top of the other. Neither may move, so the diamond shrinks as
    // it nears YOU's point and is gone when it is inside it: the label still says where the What If is.
    var near = Math.hypot(x - you.x, y - you.y), r = near < NEAR ? 0 : Math.min(4, near - NEAR + 0.4);
    // As close to its point as its side of YOU allows: 8px past YOU, or all the way clear of it where a label on YOU stands.
    var want = x + lean(p, x) * far, left = Math.min(want, you.x - 8), right = Math.max(want, you.x + 8 + (far - 8) * clamp(4 * lean(p, you.x), 0, 1));
    var c = clamp(left + (right - left) * (side + 1) / 2, half + edge, p.width - half - edge);
    // Clear of the curve under it, of its own point and of YOU's. Next to a steep hill it starts to climb early, so a
    // dragged label rises over it at a steady pace instead of hopping.
    function off(at, room) { return 2.6 * Math.max(0, Math.abs(at - c) - half - room); }
    var foot = Math.min(y - 6, y - 11 + off(x, 4), you.y - 9 + off(you.x, 5));
    p.line.forEach(function (q) { foot = Math.min(foot, q[1] - 6 + off(q[0], 2)); });
    foot = Math.max(14.4, foot);
    return { x: x, y: y, r: r, side: side, text: text, base: p.base, textX: c - half, textY: foot, box: { a: c - half, b: c + half, t: foot - 12, u: foot + 1.6 },
      seen: 1,                       // rank.js fades it from one side of YOU to the other
      drop: clamp((p.base - y - 13) / 12, 0, 1) * (r / 4) };      // the dashes down to the scale fade as the curve comes down
  }
  // Which way a label leans from a point at x: 1 right, from the top of the hill on. On the way up it swings over to -1.
  function lean(p, x) {
    var top = p.line.reduce(function (a, q) { return q[1] < a[1] ? q : a; }), low = p.base - 0.6 * (p.base - top[1]), foot = p.line.filter(function (q) { return q[0] <= top[0] && q[1] >= low; }).pop();
    if (x >= top[0] || !foot) return 1;
    return 2 * smooth(clamp((x - foot[0]) / (top[0] - foot[0] || 1), 0, 1)) - 1;
  }
  function rest(p) { return lean(p, p.you.x) > 0 ? 1 : -1; }      // the side of YOU a What If that is on YOU has its label
  function ghostParts(w) {
    return {
      ".rk-drop": { d: "M" + w.x.toFixed(2) + " " + (w.y + 8).toFixed(2) + "V" + Math.max(w.y + 8, w.base).toFixed(2), "stroke-opacity": w.drop.toFixed(3) },
      ".rk-dia": { d: "M" + w.x.toFixed(2) + " " + (w.y - w.r).toFixed(2) + "l" + w.r + " " + w.r + "l" + -w.r + " " + w.r + "l" + -w.r + " " + -w.r + "Z", "stroke-opacity": w.r > 0.4 ? 1 : 0 },
      ".rk-back": { x: w.textX.toFixed(2), y: (w.textY - 9.5).toFixed(2), width: (w.text.length * CHAR).toFixed(2), opacity: w.seen.toFixed(3) },      // no grid line between the number and its unit
      ".rk-whatl": { x: w.textX.toFixed(2), y: w.textY.toFixed(2), opacity: w.seen.toFixed(3) }      // the whole label, with its dark outline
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
    sides.forEach(function (k, i) { s += '<g clip-path="url(#' + id + "-c" + i + ')"><path class="rk-line" d="' + p.curve + '" fill="none" stroke="' + k.color + '" stroke-opacity="' + k.look.line + '" stroke-width="' + LINE + '" stroke-linejoin="round"/></g>'; });
    return s;
  }
  // A short mark under the line at every number on the scale, there or not; on its way in or out it grows or shrinks.
  function notches(p) { return p.ticks.map(function (t) { return t.marked > 0 ? "M" + t.mark.toFixed(2) + " " + (p.base + 0.5) + "v" + (4.5 * t.marked).toFixed(2) : ""; }).join("") || "M0 0"; }
  function open(p) { return '<svg width="' + p.width + '" height="' + p.height + '" viewBox="0 0 ' + p.width + " " + p.height + '" aria-hidden="true" focusable="false">'; }

  function svg(p, id) {      // id: for a second chart on the page
    var s = open(p) + hill(p, id || "rk", [{ color: C.curve, look: LEFT, x: 0, w: p.you.x }, { color: C.rest, look: RIGHT, x: p.you.x, w: p.width - p.you.x }]);
    s += '<path class="rk-notch" d="' + notches(p) + '" stroke="' + C.scale + '" stroke-width="1"/>';
    p.ticks.forEach(function (t) { if (t.seen > 0) s += '<text class="rk-tick" x="' + t.x + '" y="' + (p.base + 18.6) + '" text-anchor="middle"' + (t.seen < 1 ? ' fill-opacity="' + t.seen.toFixed(3) + '"' : "") + ">" + esc(t.label) + "</text>"; });
    s += '<g class="rk-marks">';
    var w = p.what, g = w && ghostParts(w), gg = '<g class="rk-ghost">';
    if (w) s += gg + '<path class="rk-drop"' + attrs(g[".rk-drop"]) + ' stroke="' + C.what + '" stroke-width="' + STEM + '" stroke-dasharray="4 3"/></g>';
    s += '<path class="rk-stem" d="M' + p.you.x + " " + p.you.y + "V" + p.base + '" stroke="' + C.you + '" stroke-width="' + STEM + '"/>' +
      '<circle cx="' + p.you.x + '" cy="' + p.you.y + '" r="' + DOT + '" fill="' + C.you + '" class="rk-dot"/>' +
      '<text class="rk-youl" x="' + p.you.label + '" y="' + (p.base + 18.6) + '" text-anchor="middle">YOU</text>';
    if (w) s += gg + '<path class="rk-dia"' + attrs(g[".rk-dia"]) + ' fill="' + C.card + '" stroke="' + C.what + '" stroke-width="1.5"/>' +
      '<rect class="rk-back"' + attrs(g[".rk-back"]) + ' height="10" fill="#1f1d34"/>' +
      '<text class="rk-whatl"' + attrs(g[".rk-whatl"]) + ">" + esc(w.text) + "</text></g>";
    return s + "</g></svg>";
  }

  // ---------- the graph on the tool's home screen ----------
  // The example: a 225 lb bench press among men who lift, exactly as the tool draws it. Baked in, so it is there before any
  // data has loaded: the hill's height at 41 even steps across the scale, and how far across it each number and the 225 is.
  // tests/rank-tests.test.js checks it against the real thing, and prints the numbers to put here when the data changes.
  var EXAMPLE = { you: 0.3999, mode: 0.2485, ticks: [[0.1253, "100"], [0.345, "200"], [0.5647, "300"], [0.7672, "400"], [0.9278, "600"]],
    hill: [0.02, 0.0572, 0.1264, 0.2315, 0.3678, 0.5222, 0.677, 0.8139, 0.9183, 0.9811, 0.9999, 0.978, 0.9224, 0.8422, 0.7471, 0.6457, 0.545, 0.4502, 0.3647, 0.2902, 0.2271, 0.175, 0.133, 0.0997, 0.0739, 0.0541, 0.0392, 0.0281, 0.02, 0.0137, 0.0086, 0.0049, 0.0025, 0.0011, 0.0004, 0.0001, 0, 0, 0, 0, 0] };
  function smoothly(h, f) {       // a smooth line through the steps (Catmull-Rom)
    var n = h.length - 1, p = clamp(f, 0, 1) * n, i = Math.min(n - 1, Math.floor(p)), t = p - i, a = h[Math.max(0, i - 1)], b = h[i], c = h[i + 1], d = h[Math.min(n, i + 2)];
    return b + t / 2 * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  }
  function asIs(v) { return v; }
  function landing(width) {
    return home({ ref: { bell: function () { return { mode: EXAMPLE.mode, height: function (f) { return smoothly(EXAMPLE.hill, f); } }; } }, unitToStored: asIs, you: EXAMPLE.you, what: null,
      ax: { lo: 0, hi: 1, at: asIs, value: asIs, ticks: EXAMPLE.ticks.map(function (t) { return { value: t[0], label: t[1] }; }) } }, width);
  }
  // Any result in the home card: the result's own drawing with a hill 32px lower on a phone, so the tests under it are not
  // pushed off the screen. Its grid is left to rank.css, so the card has it before the scripts have run.
  function home(m, width) { var p = plan(m, width, { base: width < 500 ? FLOOR - 32 : FLOOR, inset: EDGE, card: true }); p.guides = []; return p; }

  // ---------- the reveal: "Rise + Glide" with rolling digits, 1.4 seconds, from Tony's motion reference (Dec 2026) ----------
  // One clock drives all of it:
  //      0-600   the curve rises from its baseline
  //   180-1300   YOU glides along the curve, with the bright side attached to it
  //   120-1208   the first digit of their result rolls; the last starts 92 ms after it
  //   1000-1400  the unit beside it (lb or kg) fades in where it stands
  //   1125-1400  the word YOU, the line under the curve and the What If settle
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
  function between(a, b, part, base, top) {
    var from = sides(a, base, top), to = sides(b, base, top);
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
    var x = p.L + (p.you.x - p.L) * walk(p, glide(part(ms, 180, LONG - 100))), y = p.base - (p.base - (x === p.you.x ? p.you.y : heightAt(p.line, x))) * lift;
    var you = ease(ms, LONG - 190, LONG - 35);
    set(".rk-line", { d: d, opacity: 0.32 + 0.68 * ease(ms, 0, 340) });
    set(".rk-area", { d: d + "L" + p.line[p.line.length - 1][0].toFixed(2) + " " + p.base + "L" + p.line[0][0].toFixed(2) + " " + p.base + "Z" });
    set(".rk-shade", { opacity: shade });
    set(".rk-tone", { y: p.base - tall, height: tall });
    if (el.querySelector(".rk-side1")) { set(".rk-side0", { width: x }); set(".rk-side1", { x: x, width: p.width - x }); }      // the split travels with YOU
    set(".rk-stem", { d: "M" + x + " " + y + "V" + p.base, opacity: ease(ms, 200, 440) });
    set(".rk-dot", { cx: x, cy: y, opacity: ease(ms, 140, 290) });
    // The What If's number comes last, beside YOU's point.
    set(".rk-ghost", { opacity: ease(ms, LONG - 190, LONG - 90) });
    if (p.what) set(".rk-back, .rk-whatl", { opacity: ease(ms, LONG - 110, LONG) * p.what.seen });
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

  // The same plan on a canvas, at (0, 0) in the plan's own px: the hill, YOU's line from `stem` down, and its point, `dot` in radius.
  // The caller scales and moves the context, and writes the words.
  function paint(g, p, stem, dot) {
    function stroke(d, color, w, seen) { g.save(); g.globalAlpha = seen; g.strokeStyle = color; g.lineWidth = w; g.lineJoin = "round"; g.stroke(new Path2D(d)); g.restore(); }
    p.guides.forEach(function (y) { stroke("M" + p.L + " " + y + "H" + p.R, "#cfc8f5", 0.75, 0.16); });
    [[LEFT, C.curve, 0, p.you.x], [RIGHT, C.rest, p.you.x, p.width - p.you.x]].forEach(function (k) {
      var f = g.createLinearGradient(0, p.top, 0, p.base), tint = "rgba(" + [1, 3, 5].map(function (i) { return parseInt(k[1].substr(i, 2), 16); }).join() + ",";
      f.addColorStop(0, tint + k[0].top + ")"); f.addColorStop(1, tint + k[0].base + ")");
      g.save(); g.beginPath(); g.rect(k[2], 0, k[3], p.height); g.clip();
      g.save(); g.clip(new Path2D(p.area)); g.fillStyle = f; g.fillRect(k[2], p.top, k[3], p.base - p.top);
      g.fillStyle = tint + k[0].dots + ")";
      for (var y = p.base - 4.7; y > p.top; y -= 4.1) for (var x = p.L; x < p.R; x += 4.1) g.fillRect(x, y, 1.45, 1.45);
      g.restore(); stroke(p.curve, k[1], LINE, k[0].line); g.restore();
    });
    stroke("M" + p.you.x + " " + stem + "V" + p.base, C.you, STEM, 1);
    stroke(notches(p), C.scale, 1, 1);
    g.fillStyle = C.you; g.beginPath(); g.arc(p.you.x, p.you.y, dot, 0, 2 * Math.PI); g.fill();
  }

  root.RankChart = { plan: plan, svg: svg, landing: landing, home: home, EXAMPLE: EXAMPLE, smoothly: smoothly, ghost: ghost, rest: rest, NEAR: NEAR, moveGhost: moveGhost, frame: frame, roll: roll, LONG: LONG, paint: paint, COLORS: C };
})(window);

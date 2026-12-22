// The curve on "Where Do You Rank?" (/where-do-you-rank/). plan() works out where everything goes; svg() draws it on
// the page and paint() draws the same plan on a canvas (the shared image), so the two can't disagree.
// The curve is the group's bell() in rank-engine.js, and both markers sit on it.
(function (root) {
  "use strict";

  var C = { card: "#1d1b2e", guide: "#403e59", curve: "#83e5f6", you: "#ff9385", what: "#ccc1ff", tick: "#d9d5ee" };
  var TOP = 37.7, BASE = 123.7, HEIGHT = 147, INSET = 25.3;   // px, from the approved Bench Press design at 390 wide
  var CHAR = 7.05;                                            // width of one 18px VT323 character with its spacing

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  // m: { ref, ax, unitToStored(v), you, what, whatText }   what may be null (the shared image shows the real result only)
  function plan(m, width) {
    var L = INSET, R = width - INSET, W = R - L, ax = m.ax, bell = m.ref.bell(), n = 180;
    function at(v) { var f = clamp((v - ax.lo) / (ax.hi - ax.lo), 0, 1); return L + (ax.reversed ? 1 - f : f) * W; }
    var a = m.unitToStored(ax.lo), b = m.unitToStored(ax.hi);
    function atStored(x) { var f = (x - a) / (b - a); return L + (ax.reversed ? 1 - f : f) * W; }
    function y(h) { return BASE - h * (BASE - TOP); }
    var line = [];
    for (var i = 0; i <= n; i++) { var x = a + (b - a) * (ax.reversed ? n - i : i) / n; line.push([atStored(x), y(bell.height(x))]); }
    var top = atStored(bell.mode), seat = line.findIndex(function (p) { return p[0] > top; });
    if (bell.mode > a && bell.mode < b && seat > 0) line.splice(seat, 0, [top, TOP]);       // a joke entry can stretch the axis until the whole peak falls between two points
    var d = line.map(function (p, i) { return (i ? "L" : "M") + p[0].toFixed(2) + " " + p[1].toFixed(2); }).join("");
    var first = line[0], last = line[line.length - 1];
    var out = { width: width, height: HEIGHT, L: L, R: R, curve: d, area: "M" + first[0].toFixed(2) + " " + BASE + line.map(function (p) { return "L" + p[0].toFixed(2) + " " + p[1].toFixed(2); }).join("") + "L" + last[0].toFixed(2) + " " + BASE + "Z" };
    out.guides = [0, 1, 2, 3].map(function (i) { return TOP + i * (BASE - TOP) / 3; });
    out.ticks = ax.ticks.map(function (t) { return { x: at(t.value), label: t.label }; });
    function mark(v) { return { x: at(v), y: y(bell.height(m.unitToStored(v))) }; }

    var you = mark(m.you);
    you.label = clamp(you.x, 17, width - 17);
    you.beat = m.beat === false ? 0 : 0.6;       // nobody below you: no bright side
    out.you = you;
    if (m.what != null) {
      var w = out.what = placeLabel(mark(m.what), m.whatText, you, line, width), len = w.box.b - w.box.a, x0 = w.box.a;
      // two or three reps from zero there is no room for both on one row: the word YOU steps aside, its line stays
      if (w.textY < 28 && x0 < you.label + 16 && x0 + len > you.label - 16) you.label = clamp(you.x >= w.x ? x0 + len + 18 : x0 - 18, 17, width - 17);
    }
    return out;
  }

  // Where the hypothetical's label goes: beside its diamond, away from YOU, never clipped, never on YOU's mark or
  // label, and off the curve when there is room.
  // Two scores a few pixels apart would draw one mark on top of the other. Neither may move, so the diamond shrinks as it
  // nears YOU's square, and goes when it is inside it: the label and its leader still say where the What If is.
  function placeLabel(w, text, you, line, width) {
    var gap = Math.abs(w.x - you.x), inside = gap < 8, tight = inside || (gap < 13 && Math.abs(w.y - you.y) < 13);
    var len = text.length * CHAR, away = w.x >= you.x ? 1 : -1, best = null, bestCost = Infinity;
    [away, -away].forEach(function (dir, i) {
      [-18.7, -30, -44, -8, -58, 6, -72].forEach(function (dy, j) {
        [21, 30, 44, Math.abs(you.x - w.x) + 12].forEach(function (reach, n) {
          var ly = w.y + dy, x0 = w.x + dir * (reach + 4.5), box = { a: dir > 0 ? x0 : x0 - len, b: dir > 0 ? x0 + len : x0, t: ly - 9, u: ly + 7 };
          var cost = i * (inside ? 30 : 3) + j * 1.2 + n * 1.1;
          if (box.a < 5 || box.b > width - 5) cost += 200;
          if (box.t < 1 || box.u > BASE - 2) cost += 60;
          if (box.a < you.x + 9 && box.b > you.x - 9 && box.u > 22) cost += 100;                               // YOU's line and square
          if (box.a < you.label + 16 && box.b > you.label - 16 && box.t < 23) cost += 100;                     // the word YOU
          if (line.some(function (p) { return p[0] > box.a - 2 && p[0] < box.b + 2 && p[1] > box.t && p[1] < box.u; })) cost += 12;
          else if (line.some(function (p) { return p[0] > box.a && p[0] < box.b && p[1] < box.t; })) cost += 4;   // inside the hill: readable, but outside is better
          var over = !inside && (you.x - w.x) * (you.x - (w.x + dir * reach)) < 0;
          if (over) cost += ly < you.y - 9 ? 40 : 160;
          if (cost < bestCost) { bestCost = cost; best = { dir: dir, y: ly, elbow: over ? w.x : w.x + dir * reach * 0.67, over: over, end: w.x + dir * reach, box: box }; }
        });
      });
    });
    [-24, -32, -42, -54].forEach(function (dy, j) {        // or straight above the diamond, nudged in from the edges
      var ly = w.y + dy, near = ly + 7 < you.y - 7 || ly - 9 > you.y + 7 ? 5 : 9, clear = you.x + away * (len / 2 + 18), c = Math.abs(w.x - you.x) < len / 2 + 18 && !(Math.abs(w.x - you.x) < 8) ? clear : w.x, box;
      c = clamp(c, len / 2 + 5, width - len / 2 - 5); box = { a: c - len / 2, b: c + len / 2, t: ly - 9, u: ly + 7 };
      var cost = 5 + j * 1.5 + (inside ? 50 : 0);
      if (box.t < 1) cost += 60;
      if (box.a < you.x + near && box.b > you.x - near && box.u > 22) cost += 100;      // beside YOU's square it needs more air than beside the thin line
      if (box.a < you.label + 16 && box.b > you.label - 16 && box.t < 23) cost += 100;
      if (line.some(function (p) { return p[0] > box.a - 2 && p[0] < box.b + 2 && p[1] > box.t && p[1] < box.u; })) cost += 12;
      if (cost < bestCost) { bestCost = cost; best = { above: true, y: ly, box: box }; }
    });
    w.text = text;
    w.box = best.box; w.textX = best.box.a; w.textY = best.y + 5.2;
    w.r = inside ? 0 : tight ? Math.min(5, gap - 7.2) : 5;
    if (best.above) { w.leader = [[w.x, w.y - w.r - 1], [w.x, best.y + 9]]; return w; }
    var from = inside ? [you.x + best.dir * 8, you.y + (best.y < you.y ? -7 : 0)] : best.over ? [w.x, w.y - w.r - 1] : tight ? [w.x, w.y - w.r] : [w.x + best.dir * 3.6, w.y + (best.y < w.y ? -4 : 0)];
    // it has to pass YOU's line to reach its label: straight up, then across above the square
    w.leader = [from, [best.elbow, best.y], [best.end, best.y]];
    return w;
  }

  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  function svg(p) {
    var s = '<svg width="' + p.width + '" height="' + p.height + '" viewBox="0 0 ' + p.width + " " + p.height + '" aria-hidden="true" focusable="false"><defs>' +
      '<linearGradient id="rk-l" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + C.curve + '" stop-opacity=".6"/><stop offset="1" stop-color="' + C.curve + '" stop-opacity=".07"/></linearGradient>' +
      '<linearGradient id="rk-r" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + C.curve + '" stop-opacity=".19"/><stop offset="1" stop-color="' + C.curve + '" stop-opacity=".03"/></linearGradient>' +
      '<pattern id="rk-dots" width="4.1" height="4.1" patternUnits="userSpaceOnUse" x="' + p.L + '" y="' + (BASE - 4.7) + '"><rect width="1.35" height="1.35" fill="' + C.curve + '" fill-opacity=".27"/></pattern>' +
      '<clipPath id="rk-area"><path d="' + p.area + '"/></clipPath></defs>';
    p.guides.forEach(function (g) { s += '<path d="M' + p.L + " " + g + "H" + p.R + '" stroke="' + C.guide + '" stroke-width="1"/>'; });
    s += '<g clip-path="url(#rk-area)"><rect class="rk-fill" x="0" y="' + TOP + '" width="' + p.you.x + '" height="' + (BASE - TOP) + '" fill="url(#rk-' + (p.you.beat ? "l" : "r") + ')"/>' +
      '<g class="rk-rest"><rect x="' + p.you.x + '" y="' + TOP + '" width="' + (p.width - p.you.x) + '" height="' + (BASE - TOP) + '" fill="url(#rk-r)"/>' +
      '<rect x="0" y="' + TOP + '" width="' + p.width + '" height="' + (BASE - TOP) + '" fill="url(#rk-dots)"/></g></g>' +
      '<path class="rk-line" pathLength="1" d="' + p.curve + '" fill="none" stroke="' + C.curve + '" stroke-width="2.4" stroke-linejoin="round"/>';
    p.ticks.forEach(function (t) { s += '<text class="rk-tick" x="' + t.x + '" y="143.4" text-anchor="middle">' + esc(t.label) + "</text>"; });
    s += '<g class="rk-marks">';
    if (p.what && p.what.r === 5 && p.what.y + 11 < BASE) s += '<path d="M' + p.what.x + " " + (p.what.y + 9) + "V" + BASE + '" stroke="' + C.what + '" stroke-width="1.7" stroke-dasharray="4 3"/>';
    s += '<path d="M' + p.you.x + " 24.7V" + BASE + '" stroke="' + C.you + '" stroke-width="2"/>' +
      '<rect x="' + (p.you.x - 5) + '" y="' + (p.you.y - 5) + '" width="10" height="10" fill="' + C.you + '" stroke="' + C.card + '" stroke-width="2" paint-order="stroke" class="rk-sq"/>' +
      '<text class="rk-youl" x="' + p.you.label + '" y="17.2" text-anchor="middle">YOU</text>';
    if (p.what) {
      var w = p.what, r = w.r;
      s += '<path d="M' + w.leader.map(function (q) { return q[0].toFixed(1) + " " + q[1].toFixed(1); }).join("L") + '" fill="none" stroke="' + C.what + '" stroke-width="1.5" stroke-dasharray="4 2.6"/>' +
        (r ? '<path class="rk-dia" d="M' + w.x + " " + (w.y - r) + "l" + r + " " + r + "l" + -r + " " + r + "l" + -r + " " + -r + 'Z" fill="' + C.card + '" stroke="' + C.what + '" stroke-width="1.9"/>' : "") +
        '<text class="rk-whatl" x="' + w.textX + '" y="' + w.textY + '">' + esc(w.text) + "</text>";
    }
    return s + "</g></svg>";
  }

  // The reveal, `ms` into it: the curve draws (0-300), the shading runs up to YOU (300-800), then the marks settle
  // (800-1000). Sets one frame on a chart that svg() drew, and returns how far the count and the last step have got.
  var LONG = 1000;
  function frame(el, p, ms) {
    function part(a, b) { return clamp((ms - a) / (b - a), 0, 1); }
    var draw = part(0, 300), run = part(300, 800), end = part(800, LONG);
    draw = draw * draw * (3 - 2 * draw); run = 1 - Math.pow(1 - run, 2); end = 1 - Math.pow(1 - end, 3);
    var line = el.querySelector(".rk-line"), marks = el.querySelector(".rk-marks");
    line.setAttribute("stroke-dasharray", draw < 1 ? draw + " 2" : "none");
    el.querySelector(".rk-fill").setAttribute("width", p.L + (p.you.x - p.L) * run);
    el.querySelector(".rk-rest").setAttribute("opacity", run);
    marks.setAttribute("opacity", end); marks.setAttribute("transform", "translate(0 " + (-6 * (1 - end)).toFixed(2) + ")");
    return { count: run, seen: part(300, 400), end: end };
  }

  // The same plan on a canvas, at (0, 0) in the plan's own px. The caller scales and moves the context. font(px) gives the font string.
  function paint(g, p, font) {
    function stroke(d, color, w, dash) { g.save(); g.strokeStyle = color; g.lineWidth = w; g.lineJoin = "round"; g.setLineDash(dash || []); g.stroke(new Path2D(d)); g.restore(); }
    function shade(x, w, top, bottom) {
      var f = g.createLinearGradient(0, TOP, 0, BASE);
      f.addColorStop(0, "rgba(131,229,246," + top + ")"); f.addColorStop(1, "rgba(131,229,246," + bottom + ")");
      g.fillStyle = f; g.fillRect(x, TOP, w, BASE - TOP);
    }
    p.guides.forEach(function (y) { stroke("M" + p.L + " " + y + "H" + p.R, C.guide, 1); });
    g.save(); g.clip(new Path2D(p.area));
    shade(0, p.you.x, p.you.beat || 0.19, p.you.beat ? 0.07 : 0.03); shade(p.you.x, p.width - p.you.x, 0.19, 0.03);
    g.fillStyle = "rgba(131,229,246,.27)";
    for (var y = BASE - 4.7; y > TOP; y -= 4.1) for (var x = p.L; x < p.R; x += 4.1) g.fillRect(x, y, 1.35, 1.35);
    g.restore();
    stroke(p.curve, C.curve, 2.4);
    g.textAlign = "center"; g.font = font(17.5); g.fillStyle = C.tick;
    p.ticks.forEach(function (t) { g.fillText(t.label, t.x, 143.4); });
    stroke("M" + p.you.x + " 24.7V" + BASE, C.you, 2);
    g.fillStyle = C.card; g.fillRect(p.you.x - 6, p.you.y - 6, 12, 12);
    g.fillStyle = C.you; g.fillRect(p.you.x - 5, p.you.y - 5, 10, 10);
    g.font = font(20); g.fillText("YOU", p.you.label, 17.2);
  }

  root.RankChart = { plan: plan, svg: svg, frame: frame, LONG: LONG, paint: paint, COLORS: C, HEIGHT: HEIGHT };
})(window);

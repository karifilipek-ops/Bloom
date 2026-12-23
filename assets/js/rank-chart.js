// The curve on "Where Do You Rank?" (/where-do-you-rank/). plan() works out where everything goes; svg() draws it on
// the page and paint() draws the same plan on a canvas (the shared image), so the two can't disagree.
// The curve is the group's bell() in rank-engine.js, and both markers sit on it.
(function (root) {
  "use strict";

  var C = { card: "#1d1b2e", guide: "#403e59", curve: "#83e5f6", you: "#ff9385", what: "#ffffff", tick: "#d9d5ee" };
  var TOP = 37.7, BASE = 123.7, HEIGHT = 147, INSET = 25.3;   // px, from the approved Bench Press design at 390 wide
  var CHAR = 7.05;                                            // width of one 18px VT323 character with its spacing

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  // m: { ref, ax, unitToStored(v), you, what, whatText, from, part }   what may be null (the shared image shows the real
  // result only). from: another plan the curve is on its way from, and part (0 to 1) how far it has come.
  function plan(m, width) {
    var L = INSET, R = width - INSET, W = R - L, ax = m.ax, bell = m.ref.bell(), n = 420;      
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
    if (m.from) line.forEach(function (p) { p[1] = heightAt(m.from.line, p[0]) * (1 - m.part) + p[1] * m.part; });
    var d = line.map(function (p, i) { return (i ? "L" : "M") + p[0].toFixed(2) + " " + p[1].toFixed(2); }).join("");
    var first = line[0], last = line[line.length - 1];
    var out = { width: width, height: HEIGHT, L: L, R: R, line: line, curve: d, area: "M" + first[0].toFixed(2) + " " + BASE + line.map(function (p) { return "L" + p[0].toFixed(2) + " " + p[1].toFixed(2); }).join("") + "L" + last[0].toFixed(2) + " " + BASE + "Z" };
    out.guides = [0, 1, 2, 3].map(function (i) { return TOP + i * (BASE - TOP) / 3; });
    // On the way from another plan, numbers on both scales just slide. The old scale's others fade first, then the new one's.
    var before = m.from ? m.from.ticks : [], late = m.from ? clamp((m.part - 0.35) / 0.65, 0, 1) : 1;
    function same(list, t) { return list.filter(function (o) { return o.label === t.label; })[0]; }
    out.ticks = ax.ticks.map(function (t) { var o = same(before, t); return { x: at(t.value), value: t.value, label: t.label, seen: o ? o.seen + (1 - o.seen) * m.part : late }; });
    before.forEach(function (t) { var o = t.seen * (1 - m.part / 0.35); if (o > 0 && !same(ax.ticks, t)) out.ticks.push({ x: at(t.value), value: t.value, label: t.label, seen: o }); });
    function mark(v) { var x = at(v); return { x: x, y: m.from ? heightAt(line, x) : y(bell.height(m.unitToStored(v))) }; }
    out.at = at;

    var you = mark(m.you);
    you.label = clamp(you.x, 17, width - 17);
    you.left = m.bright === "left"; you.right = m.bright === "right";       // which side of YOU is the people you beat; neither when it is nobody
    out.you = you;
    if (m.what != null) { out.what = ghost(out, at(m.what), m.whatText); }
    return out;
  }

  // The What If: a diamond on the curve with its label above it, both moving in one continuous line as the slider does.
  // `x` is where on the chart it stands. The label sits straight above the diamond, clear of the curve below it, and steps
  // aside for YOU: it waits beside YOU's line until the diamond has passed, and only then changes `side` (rank.js slides
  // it across). `was` is the side it is on now: within a few pixels of YOU it stays there, so a finger resting on the
  // spot doesn't send it back and forth.
  function ghost(p, x, text, was) {
    var y = heightAt(p.line, x), len = text.length * CHAR, half = len / 2, you = p.you, clear = half + 17;
    // Two scores a few pixels apart would draw one mark on top of the other. Neither may move, so the diamond shrinks as
    // it nears YOU's square and is gone when it is inside it: the label still says where the What If is.
    var near = Math.max(Math.abs(x - you.x), Math.abs(y - you.y)), r = near < 7.6 ? 0 : Math.min(5, near - 7.2);
    var lo = half + 5, hi = p.width - half - 5, side = was || (x >= you.x ? 1 : -1);
    if (side > 0 ? you.x + clear > hi : you.x - clear < lo) {
      // Little room between YOU and the edge of the card: low on the curve the label fits beside the line itself, under the
      // word YOU. Otherwise it goes to the other side.
      var snug = half + 6, at = you.x + side * snug, fits = side > 0 ? at <= hi : at >= lo;
      if (fits && settle({ x: x, y: y, r: r, c: at, len: len }, p).box.t > 24) clear = snug; else side = -side;
    }
    var c = clamp(x, lo, hi); c = clamp(side > 0 ? Math.max(c, you.x + clear) : Math.min(c, you.x - clear), lo, hi);
    return settle({ x: x, y: y, r: r, side: side, c: c, text: text, len: len }, p);
  }
  // Fills in what follows from where the label is across the card (w.c), including while it slides past YOU.
  function settle(w, p) {
    // Clear of the curve under the label, and of the diamond. Next to a steep hill it starts to climb early, so a dragged
    // label rises over it at a steady pace instead of hopping.
    var half = w.len / 2, y = w.y - 25;
    p.line.forEach(function (q) { y = Math.min(y, q[1] - 13 + 2.6 * Math.max(0, Math.abs(q[0] - w.c) - half - 3), q[1] - 25 + 2.6 * Math.abs(q[0] - w.x)); });
    w.ly = Math.max(10, y);
    w.box = { a: w.c - half, b: w.c + half, t: w.ly - 9, u: w.ly + 7 }; w.textX = w.box.a; w.textY = w.ly + 5.2;
    var foot = clamp(w.x, w.c - Math.max(0, half - 8), w.c + Math.max(0, half - 8));
    w.leader = [[w.x, w.y - w.r - 1.5], [foot, w.ly + 9.5]];
    // Sliding from one side of YOU to the other near the top of the card, the label passes the word YOU: it fades there so the two are never read as one.
    w.seen = w.box.t > 24 ? 1 : clamp(1 + Math.max(w.box.a - p.you.label - 13, p.you.label - 13 - w.box.b) / 12, 0, 1);
    w.drop = clamp((BASE - w.y - 13) / 12, 0, 1) * (w.r / 5);                          // the dashes down to the scale fade as the curve comes down
    return w;
  }
  function ghostParts(w) {
    return {
      ".rk-drop": { d: "M" + w.x.toFixed(2) + " " + (w.y + 9).toFixed(2) + "V" + Math.max(w.y + 9, BASE).toFixed(2), "stroke-opacity": w.drop.toFixed(3) },
      ".rk-lead": { d: "M" + w.leader.map(function (q) { return q[0].toFixed(2) + " " + q[1].toFixed(2); }).join("L"), "stroke-opacity": w.seen.toFixed(3) },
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

  function svg(p) {
    var s = '<svg width="' + p.width + '" height="' + p.height + '" viewBox="0 0 ' + p.width + " " + p.height + '" aria-hidden="true" focusable="false"><defs>' +
      '<linearGradient id="rk-l" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + C.curve + '" stop-opacity=".6"/><stop offset="1" stop-color="' + C.curve + '" stop-opacity=".07"/></linearGradient>' +
      '<linearGradient id="rk-r" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + C.curve + '" stop-opacity=".19"/><stop offset="1" stop-color="' + C.curve + '" stop-opacity=".03"/></linearGradient>' +
      '<pattern id="rk-dots" width="4.1" height="4.1" patternUnits="userSpaceOnUse" x="' + p.L + '" y="' + (BASE - 4.7) + '"><rect width="1.35" height="1.35" fill="' + C.curve + '" fill-opacity=".27"/></pattern>' +
      '<clipPath id="rk-area"><path d="' + p.area + '"/></clipPath></defs>';
    p.guides.forEach(function (g) { s += '<path d="M' + p.L + " " + g + "H" + p.R + '" stroke="' + C.guide + '" stroke-width="1"/>'; });
    s += '<g clip-path="url(#rk-area)"><g class="rk-shade"><rect class="rk-fill" x="0" y="' + TOP + '" width="' + p.you.x + '" height="' + (BASE - TOP) + '" fill="url(#rk-' + (p.you.left ? "l" : "r") + ')"/>' +
      '<rect class="rk-rest" x="' + p.you.x + '" y="' + TOP + '" width="' + (p.width - p.you.x) + '" height="' + (BASE - TOP) + '" fill="url(#rk-' + (p.you.right ? "l" : "r") + ')"/>' +
      '<rect x="0" y="' + TOP + '" width="' + p.width + '" height="' + (BASE - TOP) + '" fill="url(#rk-dots)"/></g></g>' +
      '<path class="rk-line" d="' + p.curve + '" fill="none" stroke="' + C.curve + '" stroke-width="2.4" stroke-linejoin="round"/>';
    p.ticks.forEach(function (t) { s += '<text class="rk-tick" x="' + t.x + '" y="143.4" text-anchor="middle"' + (t.seen < 1 ? ' fill-opacity="' + t.seen.toFixed(3) + '"' : "") + ">" + esc(t.label) + "</text>"; });
    s += '<g class="rk-marks">';
    var w = p.what, g = w && ghostParts(w), gg = '<g class="rk-ghost">';
    if (w) s += gg + '<path class="rk-drop"' + attrs(g[".rk-drop"]) + ' stroke="' + C.what + '" stroke-width="1.7" stroke-dasharray="4 3"/></g>';
    s += '<path class="rk-stem" d="M' + p.you.x + " 24.7V" + BASE + '" stroke="' + C.you + '" stroke-width="2"/>' +
      '<rect x="' + (p.you.x - 5) + '" y="' + (p.you.y - 5) + '" width="10" height="10" fill="' + C.you + '" stroke="' + C.card + '" stroke-width="2" paint-order="stroke" class="rk-sq"/>' +
      '<text class="rk-youl" x="' + p.you.label + '" y="17.2" text-anchor="middle">YOU</text>';
    if (w) s += gg + '<path class="rk-lead"' + attrs(g[".rk-lead"]) + ' fill="none" stroke="' + C.what + '" stroke-width="1.5" stroke-dasharray="4 2.6"/>' +
      '<path class="rk-dia"' + attrs(g[".rk-dia"]) + ' fill="' + C.card + '" stroke="' + C.what + '" stroke-width="1.9"/>' +
      '<text class="rk-whatl"' + attrs(g[".rk-whatl"]) + ">" + esc(w.text) + "</text></g>";
    return s + "</g></svg>";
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
  function path(p, lift) { return "M" + p.line.map(function (q) { return q[0].toFixed(2) + " " + (BASE - (BASE - q[1]) * lift).toFixed(2); }).join("L"); }

  // Sets the chart that svg() drew to `ms` into the reveal, and says how visible the text outside it should be.
  function frame(el, p, ms) {
    function set(sel, attrs) { el.querySelectorAll(sel).forEach(function (n) { for (var k in attrs) n.setAttribute(k, attrs[k]); }); }
    var lift = 0.006 + 0.994 * (1 - Math.pow(1 - ease(ms, 0, 600), 1.45)), d = path(p, lift), tall = (BASE - TOP) * lift, shade = ease(ms, 60, 580);
    var x = p.L + (p.you.x - p.L) * walk(p, glide(part(ms, 180, LONG - 100))), y = BASE - (BASE - (x === p.you.x ? p.you.y : heightAt(p.line, x))) * lift;
    var mark = ease(ms, LONG - 275, LONG - 55), you = ease(ms, LONG - 190, LONG - 35);
    set(".rk-line", { d: d, opacity: 0.32 + 0.68 * ease(ms, 0, 340) });
    set("#rk-area path", { d: d + "L" + p.line[p.line.length - 1][0].toFixed(2) + " " + BASE + "L" + p.line[0][0].toFixed(2) + " " + BASE + "Z" });
    set(".rk-shade", { opacity: shade });
    set(".rk-fill", { width: x, y: BASE - tall, height: tall });
    set(".rk-rest", { x: x, width: p.width - x, y: BASE - tall, height: tall });
    set(".rk-stem", { d: "M" + x + " " + (y + (24.7 - y) * mark) + "V" + BASE, opacity: ease(ms, 200, 440) });
    set(".rk-sq", { x: x - 5, y: y - 5, opacity: ease(ms, 140, 290) });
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
    shade(0, p.you.x, p.you.left ? 0.6 : 0.19, p.you.left ? 0.07 : 0.03); shade(p.you.x, p.width - p.you.x, p.you.right ? 0.6 : 0.19, p.you.right ? 0.07 : 0.03);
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

  root.RankChart = { plan: plan, svg: svg, ghost: ghost, settle: settle, moveGhost: moveGhost, frame: frame, roll: roll, LONG: LONG, paint: paint, COLORS: C, HEIGHT: HEIGHT };
})(window);

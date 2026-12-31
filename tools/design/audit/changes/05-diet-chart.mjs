// How Long Should I Diet: the chart. Same data, same maths, same left-to-right reveal.
const PAGE = "how-long-should-i-diet-calculator/index.html";
// what is there today, word for word
const OLD_KEY = `        <div class="legend" style="margin-top:8px"><span><i style="width:20px;height:1.5px;border:0;border-radius:0;align-self:center;background:repeating-linear-gradient(90deg,#242424 0 5px,transparent 5px 9px)"></i>Faster end</span><span><i style="width:20px;height:1.5px;border:0;border-radius:0;align-self:center;background:repeating-linear-gradient(90deg,#6f6496 0 5px,transparent 5px 9px)"></i>Slower end</span><span><i style="background:repeating-linear-gradient(to bottom,rgba(195,143,216,.75) 0 3px,rgba(195,143,216,.3) 3px 6px)"></i>Your window</span></div>
`;
const OLD_CHART = `      function drawChart(w, goalW, fastRate, slowRate, weeks, u) {
        var el = document.getElementById("r-chart"), narrow = window.innerWidth < 560;    // phones get their own proportions
        var W = narrow ? 360 : 600, H = narrow ? 280 : 240, L = narrow ? 40 : 52, R = 16, T = 16, Bm = 34;
        el.setAttribute("viewBox", "0 0 " + W + " " + H);
        var top = w + (w - goalW) * 0.08, bot = goalW - (w - goalW) * 0.15, span = Math.max(1, Math.ceil(weeks));
        var x = function (wk) { return L + (W - L - R) * wk / span; };
        var y = function (v) { return T + (H - T - Bm) * (top - v) / (top - bot); };
        var MONO = ' font-family="VT323, monospace" font-size="15"';
        // the window's fill: diagonal stripes that shift from lavender to pink, over a light tint of the same
        var svg = '<defs>' +
          '<linearGradient id="dl-grad" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#8f7fd1"/><stop offset=".55" stop-color="#c38fd8"/><stop offset="1" stop-color="#f29ac2"/></linearGradient>' +
          '<pattern id="dl-stripe" width="8" height="6" patternUnits="userSpaceOnUse"><rect width="8" height="3" fill="#fff"/></pattern>' +
          '<mask id="dl-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="' + W + '" height="' + H + '"><rect width="' + W + '" height="' + H + '" fill="url(#dl-stripe)"/></mask>' +
          '</defs>';
        for (var k = 0; k <= 4; k++) {
          var v = bot + (top - bot) * k / 4, yy = y(v);
          svg += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + yy + '" y2="' + yy + '" stroke="#e2e2e8"/>';
          svg += '<text x="' + (L - 8) + '" y="' + (yy + 4) + '" text-anchor="end"' + MONO + ' fill="#8a8a93">' + Math.round(v) + "</text>";
        }
        svg += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(goalW) + '" y2="' + y(goalW) + '" stroke="#6f6496" stroke-width="1.5"/>';   // goal line: solid
        svg += '<text x="' + (W - R) + '" y="' + (y(goalW) + 15) + '" text-anchor="end"' + MONO + ' fill="#6f6496">Goal ' + Math.round(goalW) + u + "</text>";
        var fastWk = (w - goalW) / fastRate;
        // the window: from the start, between the fast and slow paths, down to the goal.
        // Everything inside <g clip-path> is revealed left to right when the chart draws.
        svg += '<clipPath id="dl-reveal"><rect id="dl-reveal-r" x="0" y="0" width="' + W + '" height="' + H + '"/></clipPath><g clip-path="url(#dl-reveal)">';
        var tri = x(0) + "," + y(w) + " " + x(fastWk) + "," + y(goalW) + " " + x(weeks) + "," + y(goalW);
        svg += '<polygon fill="url(#dl-grad)" fill-opacity=".3" points="' + tri + '"/>';                   // light tint
        svg += '<polygon fill="url(#dl-grad)" fill-opacity=".6" mask="url(#dl-mask)" points="' + tri + '"/>';   // horizontal stripes
        svg += '<polyline fill="none" stroke="#6f6496" stroke-width="1.5" stroke-linecap="round" stroke-dasharray="5 6" points="' + x(0) + "," + y(w) + " " + x(weeks) + "," + y(goalW) + '"/>';   // slow: dashed, lavender
        svg += '<polyline fill="none" stroke="#242424" stroke-width="1.5" stroke-linecap="round" stroke-dasharray="5 6" points="' + x(0) + "," + y(w) + " " + x(fastWk) + "," + y(goalW) + '"/>';   // fast: dashed
        svg += '</g><circle cx="' + x(0) + '" cy="' + y(w) + '" r="4.5" fill="#242424"/>';
        var ticks = Math.min(narrow ? 4 : 6, span);
        for (var t = 0; t <= ticks; t++) {
          var wk = Math.round(span * t / ticks);
          svg += '<text x="' + x(wk) + '" y="' + (H - 12) + '" text-anchor="middle"' + MONO + ' fill="#8a8a93">wk ' + wk + "</text>";
        }
        document.getElementById("r-chart").innerHTML = svg;
`;
export default {
  id: "05", title: "A diet chart that says the dates",
  variants: { only: [
    { file: PAGE, find: OLD_CHART, put: `      // Straight lines from today's weight to the goal: the fast and slow ends of the range, the space between them filled.
      // Everything is labelled where it is, so there's no key: today's weight, the goal, and when each end gets there.
      function drawChart(w, goalW, fastRate, slowRate, weeks, u, day) {
        var el = document.getElementById("r-chart"), narrow = window.innerWidth < 560;    // phones get their own proportions
        var W = narrow ? 340 : 700, H = narrow ? 300 : 300, L = narrow ? 42 : 50, R = narrow ? 34 : 44, T = 40, Bm = 62;
        el.setAttribute("viewBox", "0 0 " + W + " " + H);
        var drop = w - goalW, fastWk = drop / fastRate, base = H - Bm;
        var x = function (wk) { return L + (W - L - R) * wk / weeks; };
        var y = function (v) { return T + (base - T) * (w - v) / drop; };
        var text = function (tx, ty, s, at, fill) { return '<text x="' + tx + '" y="' + ty + '" text-anchor="' + (at || "start") + '" font-family="VT323, monospace" font-size="21" fill="' + (fill || "#1d1b2e") + '">' + s + "</text>"; };
        var svg = "", steps = [0.5, 1, 2, 5, 10, 20, 50, 100], step = steps.filter(function (s) { return drop / s <= 4; })[0] || 100;
        for (var v = Math.ceil(goalW / step) * step; v < w; v += step) {                       // round weights only, clear of the two ends
          if (y(v) - T < 16 || base - y(v) < 16) continue;
          svg += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="#dfe1f1"/>' + text(L - 8, y(v) + 6, +v.toFixed(1), "end", "#4d5170");
        }
        svg += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + base + '" y2="' + base + '" stroke="#1d1b2e" stroke-width="2"/>' + text(8, base + 28, "Goal: " + Math.round(goalW) + u);
        svg += text(L - 4, 22, "Today: " + (+w.toFixed(1)) + u);
        svg += '<clipPath id="dl-reveal"><rect id="dl-reveal-r" x="0" y="0" width="' + W + '" height="' + H + '"/></clipPath><g clip-path="url(#dl-reveal)">';
        svg += '<polygon fill="#bcb2f6" fill-opacity=".6" points="' + [x(0) + "," + y(w), x(fastWk) + "," + base, x(weeks) + "," + base].join(" ") + '"/>';
        [fastWk, weeks].forEach(function (wk) { svg += '<line x1="' + x(0) + '" y1="' + y(w) + '" x2="' + x(wk) + '" y2="' + base + '" stroke="#7a6cd0" stroke-width="2.5" stroke-linecap="round"/>'; });
        svg += '</g>';
        // each end's dot and dates come in whole, once the line gets there: a wipe would slice the letters
        var end = function (wk, inner) { return '<g class="dl-end" data-at="' + x(wk) + '">' + inner + "</g>"; }, dot = function (wk) { return '<circle cx="' + x(wk) + '" cy="' + base + '" r="6" fill="#fff" stroke="#7a6cd0" stroke-width="3"/>'; };
        var n = [Math.round(fastWk), Math.round(weeks)], plural = function (k) { return k + (k === 1 ? " week" : " weeks"); };
        if (x(weeks) - x(fastWk) > 84) [fastWk, weeks].forEach(function (wk, i) {                // room for a label under each end
          var tx = i ? Math.min(x(wk), W - 38) : x(wk);
          svg += end(wk, dot(wk) + text(tx, base + 28, plural(n[i]), "middle") + text(tx, base + 50, day(wk), "middle", "#4d5170"));
        });
        else svg += end(fastWk, dot(fastWk)) + end(weeks, dot(weeks) + text(W - 6, base + 28, n[0] === n[1] ? plural(n[0]) : n[0] + "\\u2013" + plural(n[1]), "end") + text(W - 6, base + 50, day(fastWk) + " to " + day(weeks), "end", "#4d5170"));
        svg += '<circle cx="' + x(0) + '" cy="' + y(w) + '" r="6" fill="#1d1b2e"/>';
        document.getElementById("r-chart").innerHTML = svg;
` },
    { file: PAGE, find: `drawChart(w, goalW, w * (0.0075 + a), w * (0.005 + a), maxWk, u);`, put: `drawChart(w, goalW, w * (0.0075 + a), w * (0.005 + a), maxWk, u, function (wk) { return date(wk).replace(/, \\d+$/, ""); });` },
    { file: PAGE, find: `        rect.setAttribute("width", x0);
`, put: `        rect.setAttribute("width", x0);
        var ends = document.querySelectorAll("#r-chart .dl-end");
        ends.forEach(function (g) { g.classList.add("is-waiting"); });
` },
    { file: PAGE, find: `          rect.setAttribute("width", x0 + (W - x0) * e);
`, put: `          rect.setAttribute("width", x0 + (W - x0) * e);
          ends.forEach(function (g) { if (x0 + (W - x0) * e >= +g.dataset.at) g.classList.remove("is-waiting"); });
` },
    { file: PAGE, find: OLD_KEY, put: "" },
    { file: "assets/css/day.css", append: `/* the diet chart: a flat white panel (no lip: it isn't a button) */
html body.clean main .results svg.chart#r-chart { box-shadow: none; border: 1px solid var(--tile-edge); border-radius: 14px; background: #fff; }
html body.clean main .results svg.chart#r-chart + .callout { margin-top: 14px; }
#r-chart .dl-end { transition: opacity .2s ease-out; }
#r-chart .dl-end.is-waiting { opacity: 0; }` },
  ] },
};

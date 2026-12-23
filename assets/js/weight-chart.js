// SVG charts for the Trending Weight Tracker. No library: plain SVG built from the trend engine's days.
//   draw(host, opts) -> { destroy }
//   opts.days       engine days (from BMTrend.compute(...).days), already cut to the range to show
//   opts.conv       kg -> display number;  opts.unit "lb" | "kg"
//   opts.swing      normal swing in kg (shaded band around the trend), or null
//   opts.notes      { "YYYY-MM-DD": "note text" } (small markers along the bottom; tap to read)
//   opts.mini       the 14-day mini chart: thin grey line through the weigh-ins, no axes, no interaction
//   opts.showRaw / opts.showTrend   for the demo toggle
//   opts.trendClass extra class on the trend line (direction against the goal)
//   opts.fmtDay     "YYYY-MM-DD" -> label;  opts.fmtW  number -> "182.4 lb";  opts.copy  the words
(function () {
  var NS = "http://www.w3.org/2000/svg";
  function el(tag, attrs, parent) {
    var e = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (parent) parent.appendChild(e);
    return e;
  }
  function niceStep(span, target) {
    var raw = span / target, mag = Math.pow(10, Math.floor(Math.log10(raw))), steps = [1, 2, 2.5, 5, 10];
    for (var i = 0; i < steps.length; i++) if (steps[i] * mag >= raw) return steps[i] * mag;
    return 10 * mag;
  }

  function draw(host, o) {
    host.innerHTML = "";
    host.classList.add("wc");
    var days = o.days || [];
    if (!days.length) return { destroy: function () {} };
    var W = Math.max(260, Math.round(host.clientWidth || 320)), H = o.height || (o.mini ? 110 : 230);
    var padL = o.mini ? 6 : 40, padR = o.mini ? 6 : 10, padT = 10, padB = o.mini ? 8 : 24;
    var conv = o.conv, showRaw = o.showRaw !== false, showTrend = o.showTrend !== false;
    var swing = o.swing ? conv(o.swing) - conv(0) : 0;

    var vals = [];
    days.forEach(function (d) {
      if (d.weighin != null && showRaw) vals.push(conv(d.weighin));
      if (showTrend) { vals.push(conv(d.smoothed) + swing); vals.push(conv(d.smoothed) - swing); }
    });
    if (!vals.length) days.forEach(function (d) { vals.push(conv(d.smoothed)); });
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    if (hi - lo < 2) { var mid = (hi + lo) / 2; lo = mid - 1; hi = mid + 1; }
    var pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
    var n = days.length;
    function X(i) { return n === 1 ? (padL + W - padR) / 2 : padL + (W - padL - padR) * i / (n - 1); }
    function Y(v) { return padT + (H - padT - padB) * (hi - v) / (hi - lo); }

    var svg = el("svg", { viewBox: "0 0 " + W + " " + H, width: "100%", height: H, role: "img",
      "aria-label": o.label || "Weight chart", preserveAspectRatio: "none" }, host);

    if (!o.mini) {                                       // horizontal grid and weight labels
      var step = niceStep(hi - lo, 4);
      for (var t = Math.ceil(lo / step) * step; t <= hi; t += step) {
        el("line", { x1: padL, x2: W - padR, y1: Y(t), y2: Y(t), class: "wc-grid" }, svg);
        el("text", { x: padL - 6, y: Y(t) + 4, class: "wc-label", "text-anchor": "end" }, svg).textContent = +t.toFixed(1);
      }
      var lab = function (i, anchor) { el("text", { x: X(i), y: H - 6, class: "wc-label", "text-anchor": anchor }, svg).textContent = o.fmtDay(days[i].date); };
      lab(0, "start"); if (n > 1) lab(n - 1, "end");
    }

    if (showTrend && swing > 0) {                         // the normal swing, shaded around the trend
      var up = days.map(function (d, i) { return X(i).toFixed(1) + "," + Y(conv(d.smoothed) + swing).toFixed(1); });
      var down = days.map(function (d, i) { return X(i).toFixed(1) + "," + Y(conv(d.smoothed) - swing).toFixed(1); }).reverse();
      el("polygon", { points: up.concat(down).join(" "), class: "wc-band" }, svg);
    }
    var raws = [];
    days.forEach(function (d, i) { if (d.weighin != null) raws.push([X(i), Y(conv(d.weighin))]); });
    if (showRaw && o.mini && raws.length > 1) el("polyline", { points: raws.map(function (p) { return p[0].toFixed(1) + "," + p[1].toFixed(1); }).join(" "), class: "wc-rawline" }, svg);
    if (showRaw) raws.forEach(function (p) { el("circle", { cx: p[0], cy: p[1], r: o.mini ? 2.2 : 2.8, class: "wc-dot" }, svg); });
    if (showTrend) {
      var path = days.map(function (d, i) { return (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(conv(d.smoothed)).toFixed(1); }).join("");
      el("path", { d: path, class: "wc-trend " + (o.trendClass || "") }, svg);
      if (n === 1) el("circle", { cx: X(0), cy: Y(conv(days[0].smoothed)), r: 4, class: "wc-trend-pt" }, svg);
    }
    var noteDays = [];
    if (o.notes) days.forEach(function (d, i) { if (o.notes[d.date]) { noteDays.push(i); el("rect", { x: X(i) - 3, y: H - padB - 7, width: 6, height: 6, class: "wc-note" }, svg); } });

    if (o.mini || !o.interactive) return { destroy: function () {} };

    // tap / hover: the nearest day's values
    var cross = el("line", { y1: padT, y2: H - padB, class: "wc-cross", visibility: "hidden" }, svg);
    var dotW = el("circle", { r: 4.5, class: "wc-hi-dot", visibility: "hidden" }, svg);
    var dotT = el("circle", { r: 4.5, class: "wc-hi-trend", visibility: "hidden" }, svg);
    var tip = document.createElement("div"); tip.className = "wc-tip"; tip.hidden = true; host.appendChild(tip);
    var hit = el("rect", { x: padL, y: 0, width: W - padL - padR, height: H, fill: "transparent", class: "wc-hit" }, svg);
    function show(clientX) {
      var box = svg.getBoundingClientRect(), x = (clientX - box.left) * W / box.width;
      var i = Math.max(0, Math.min(n - 1, Math.round((x - padL) / (W - padL - padR) * (n - 1))));
      var d = days[i];
      cross.setAttribute("x1", X(i)); cross.setAttribute("x2", X(i)); cross.setAttribute("visibility", "visible");
      dotT.setAttribute("cx", X(i)); dotT.setAttribute("cy", Y(conv(d.smoothed))); dotT.setAttribute("visibility", showTrend ? "visible" : "hidden");
      if (d.weighin != null) { dotW.setAttribute("cx", X(i)); dotW.setAttribute("cy", Y(conv(d.weighin))); dotW.setAttribute("visibility", "visible"); }
      else dotW.setAttribute("visibility", "hidden");
      var c = o.copy, html = "<b>" + esc(o.fmtDay(d.date, true)) + "</b>" +
        "<span>" + esc(c.tipWeighin) + ": " + esc(d.weighin != null ? o.fmtW(conv(d.weighin)) : c.tipNoWeighin) + "</span>" +
        "<span>" + esc(c.tipTrend) + ": " + esc(o.fmtW(conv(d.smoothed))) + "</span>" +
        (o.notes && o.notes[d.date] ? '<span class="wc-tip-note">' + esc(o.notes[d.date]) + "</span>" : "");
      tip.innerHTML = html; tip.hidden = false;
      var px = X(i) / W * box.width, tw = tip.offsetWidth;
      tip.style.left = Math.max(0, Math.min(box.width - tw, px - tw / 2)) + "px";
    }
    function hide() { cross.setAttribute("visibility", "hidden"); dotW.setAttribute("visibility", "hidden"); dotT.setAttribute("visibility", "hidden"); tip.hidden = true; }
    hit.addEventListener("pointermove", function (e) { show(e.clientX); });
    hit.addEventListener("pointerdown", function (e) { show(e.clientX); });
    hit.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") hide(); });
    return { destroy: function () { host.innerHTML = ""; } };
  }
  // The main trend chart: the trend line, a thin branch from it to every weigh-in, and the area between the trend
  // and where it started in this range shaded: "good" on the goal's side, "bad" on the other (neutral with no goal).
  //   opts.days, conv, fmtDay, fmtW, copy, notes, height
  //   opts.goodBelow  true (losing), false (gaining), null (no direction: neutral shading)
  var uid = 0;
  // A smooth path through points [x, y] (x increasing), monotone cubic so it never bulges past the data.
  function smoothPath(p) {
    var n = p.length;
    if (n < 3) return p.map(function (q, i) { return (i ? "L" : "M") + q[0].toFixed(1) + " " + q[1].toFixed(1); }).join("");
    var dx = [], m = [], t = [];
    for (var i = 0; i < n - 1; i++) { dx.push(p[i + 1][0] - p[i][0]); m.push((p[i + 1][1] - p[i][1]) / (dx[i] || 1)); }
    t.push(m[0]);
    for (i = 1; i < n - 1; i++) t.push(m[i - 1] * m[i] <= 0 ? 0 : 3 * (dx[i - 1] + dx[i]) / ((2 * dx[i] + dx[i - 1]) / m[i - 1] + (dx[i] + 2 * dx[i - 1]) / m[i]));
    t.push(m[n - 2]);
    var d = "M" + p[0][0].toFixed(1) + " " + p[0][1].toFixed(1);
    for (i = 0; i < n - 1; i++) {
      var h = dx[i] / 3;
      d += "C" + (p[i][0] + h).toFixed(1) + " " + (p[i][1] + t[i] * h).toFixed(1) + " " + (p[i + 1][0] - h).toFixed(1) + " " + (p[i + 1][1] - t[i + 1] * h).toFixed(1) + " " + p[i + 1][0].toFixed(1) + " " + p[i + 1][1].toFixed(1);
    }
    return d;
  }
  // opts.future (optional, the predictions chart): { perDay, horizon, startOffset, marks: [{v, days, goal}], away, todayLabel, endLabel }
  // in display units; the x axis then runs past today and the trend continues as a dashed line. The days end at the
  // last weigh-in, startOffset days before today: the projection starts there, 'Today' sits startOffset days on, and
  // each mark's days (and the horizon) count from today.
  function drawTrend(host, o) {
    host.innerHTML = "";
    host.classList.add("wc");
    var days = o.days || [];
    if (!days.length) return { destroy: function () {} };
    var W = Math.max(260, Math.round(host.clientWidth || 320)), H = o.height || 280;
    var conv = o.conv, n = days.length, id = "wcz" + (++uid), u = o.unitLabel ? " " + o.unitLabel : "";
    var padL = u ? 60 : 42, padR = 6, padT = 14, padB = 30;
    var fu = o.future || null, F = fu ? Math.max(7, Math.round(fu.horizon || 30)) : 0, nowV = conv(days[n - 1].smoothed);
    var so = fu ? Math.max(0, Math.round(fu.startOffset || 0)) : 0, todayI = n - 1 + so;   // the last weigh-in -> today
    if (fu) padR = 12;
    var tl = !fu && o.tail && n > 1 ? o.tail : null, TT = tl ? Math.max(1, (n - 1) * 0.18) : 0;
    var vals = [];
    days.forEach(function (d) { vals.push(conv(d.smoothed)); if (d.weighin != null) vals.push(conv(d.weighin)); });
    if (tl) vals.push(nowV + tl.perDay * TT);
    if (fu) { vals.push(nowV + fu.perDay * (so + F)); (fu.marks || []).forEach(function (m) { if (m.days <= F) vals.push(m.v); }); }
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    if (hi - lo < 2) { var mid = (hi + lo) / 2; lo = mid - 1; hi = mid + 1; }
    var pad = (hi - lo) * (fu ? 0.2 : 0.06); lo -= pad; hi += pad;          // headroom for the labels
    var last = n - 1 + so + F + TT, plotW = W - padL - padR, pastW = fu ? plotW * Math.max(0.32, (n - 1) / Math.max(1, last)) : plotW;
    // With a future the past gets a fixed share of the width and the future the rest (two scales, split at Today),
    // so a far-off goal never squeezes the recent days.
    function X(i) {
      if (last === 0) return (padL + W - padR) / 2;
      if (!fu) return padL + plotW * i / last;
      return i <= n - 1 ? padL + pastW * i / Math.max(1, n - 1) : padL + pastW + (plotW - pastW) * (i - (n - 1)) / (so + F);
    }
    function Y(v) { return padT + (H - padT - padB) * (hi - v) / (hi - lo); }
    var svg = el("svg", { viewBox: "0 0 " + W + " " + H, width: "100%", height: H, role: "img", "aria-label": o.label || "Weight chart", preserveAspectRatio: "none" }, host);
    // opts.expand {min, hold}: the chart starts at min height and grows to H as the page scrolls (see the end of this
    // function). hold: on a page too short to scroll it stays at min instead of showing full size.
    // pin: the element to hold still meanwhile (see hold() below).
    // The plot is drawn once at full height inside .wc-plot and squeezed with a transform; dots and labels are kept
    // outside it and moved, so nothing gets stretched.
    var pl = el("g", { class: "wc-plot" }, svg), k = 1, ylab = [], dotL = [], hmin = [];
    function ys(y) { return padT + k * (y - padT); }

    // a few quiet horizontal lines with weights, and three dates (start, middle, end) with faint verticals
    var step = niceStep(hi - lo, o.expand ? Math.max(5, Math.round((H - padT - padB) / 40)) : 5), stepPx = (H - padT - padB) * step / (hi - lo);
    if (o.fineGrid && o.quiet) {                         // members beta: the plot's tint and the labelled lines only
      el("rect", { x: padL, y: padT, width: W - padR - padL, height: H - padB - padT, class: "wc-plotbg" }, pl);
    } else if (o.fineGrid) {
      var x0 = padL, x1 = W - padR, yT = padT, yB = H - padB;
      el("rect", { x: x0, y: yT, width: x1 - x0, height: yB - yT, class: "wc-plotbg" }, pl);
      var ppd = plotW / Math.max(1, last), every = ppd >= 7 ? 1 : ppd * 7 >= 7 ? 7 : 30;
      var p0 = days[0].date.split("-"), base0 = Date.UTC(+p0[0], +p0[1] - 1, +p0[2]), runStart = null, runOn = false;
      var clampX = function (i) { return Math.max(x0, Math.min(x1, X(i))); };
      var endI = Math.ceil(last) + 1;
      for (var di = 0; di <= endI; di++) {
        var dt = new Date(base0 + di * 864e5), dn = Math.floor((base0 + di * 864e5) / 864e5);
        var weekStart = dt.getUTCDay() === 1, monthStart = dt.getUTCDate() === 1;
        // bands: alternate weeks when there's a line per day, else alternate months
        var on = every === 1 ? Math.floor((dn + 3) / 7) % 2 === 0 : (dt.getUTCFullYear() * 12 + dt.getUTCMonth()) % 2 === 0;
        if (di === 0) { runStart = 0; runOn = on; }
        else if (on !== runOn || di === endI) {
          if (runOn && clampX(di) > clampX(runStart)) el("rect", { x: clampX(runStart), y: yT, width: clampX(di) - clampX(runStart), height: yB - yT, class: "wc-band" }, pl);
          runStart = di; runOn = on;
        }
        if (di > 0 && di <= last && (every === 1 || (every === 7 ? weekStart : monthStart)))
          el("line", { x1: X(di), x2: X(di), y1: yT, y2: yB, class: "wc-fine" }, pl);
      }
      var ppv = (yB - yT) / (hi - lo), minor = step / 5 * ppv >= 7 ? step / 5 : step / 2 * ppv >= 7 ? step / 2 : 0;
      if (minor) for (var mv = Math.ceil(lo / minor) * minor; mv <= hi; mv += minor)
        hmin.push(el("line", { x1: x0, x2: x1, y1: Y(mv), y2: Y(mv), class: "wc-fine wc-hmin" }, pl));
      var minorPx = minor * ppv;
    }
    for (var t = Math.ceil(lo / step) * step; t <= hi; t += step) {
      var gl = el("line", { x1: padL, x2: W - padR, y1: Y(t), y2: Y(t), class: "wc-grid" }, pl);
      var yl = el("text", { x: padL - 8, y: Y(t) + 5, class: "wc-label", "text-anchor": "end" }, svg);
      yl.textContent = (+t.toFixed(1)).toFixed(step % 1 ? 1 : 0) + u;
      ylab.push([yl, Y(t), Math.round(t / step) % 2 !== 0, gl]);
    }
    var ticks = fu ? [0, todayI, last] : n > 2 ? [0, Math.round((n - 1) / 2), n - 1] : n === 2 ? [0, 1] : [0];
    var tickLabel = function (i) { return fu && i === todayI ? fu.todayLabel : fu && i === last ? fu.endLabel : o.fmtDay(days[i].date); };
    if (fu) el("rect", { x: X(todayI), y: padT, width: X(last) - X(todayI), height: H - padT - padB, class: "wc-future" }, pl);
    var gx = el("g", {}, svg);
    ticks.forEach(function (i, k) {
      el("line", { x1: X(i), x2: X(i), y1: padT, y2: H - padB, class: "wc-grid wc-vgrid" }, pl);
      var a = ticks.length === 1 ? "middle" : k === 0 ? "start" : k === ticks.length - 1 ? "end" : "middle";
      el("text", { x: X(i), y: H - 8, class: "wc-label", "text-anchor": a }, gx).textContent = tickLabel(i);
    });

    // shading between the trend and where it started: the goal's side in purple, the other side in soft coral
    var start = conv(days[0].smoothed), end = conv(days[n - 1].smoothed), y0 = Y(start);
    var defs = el("defs", {}, pl);
    var cUp = el("clipPath", { id: id + "u" }, defs); el("rect", { x: 0, y: 0, width: W, height: Math.max(0, y0) }, cUp);
    var cDn = el("clipPath", { id: id + "d" }, defs); el("rect", { x: 0, y: y0, width: W, height: Math.max(0, H - y0) }, cDn);
    var curve = smoothPath(days.map(function (d, i) { return [X(i), Y(conv(d.smoothed))]; }));
    var poly = curve + "L" + X(n - 1).toFixed(1) + " " + y0.toFixed(1) + "L" + X(0).toFixed(1) + " " + y0.toFixed(1) + "Z";
    var goodBelow = o.goodBelow == null ? end <= start : o.goodBelow;   // no goal: the side it moved to
    if (n > 1 && o.area === "under") {                   // members beta (mockups 8, 22): a soft area under the trend, no start line
      el("path", { d: curve + "L" + X(n - 1).toFixed(1) + " " + (H - padB) + "L" + X(0).toFixed(1) + " " + (H - padB) + "Z", class: "wc-under" }, pl);   // stops above the dates
    } else if (n > 1) {
      el("path", { d: poly, class: "wc-fill " + (goodBelow ? "wc-fill-bad" : "wc-fill-good"), "clip-path": "url(#" + id + "u)" }, pl);
      el("path", { d: poly, class: "wc-fill " + (goodBelow ? "wc-fill-good" : "wc-fill-bad"), "clip-path": "url(#" + id + "d)" }, pl);
      el("line", { x1: padL, x2: fu ? X(n - 1) : W - padR, y1: y0, y2: y0, class: "wc-base" }, pl);
    }
    // branches: the trend to each day's weigh-in, with a small dot
    var dense = n > 120, dg = el("g", {}, svg);              // dots: outside the squeezed group, moved instead
    days.forEach(function (d, i) {
      if (d.weighin == null) return;
      var yt = Y(conv(d.smoothed)), yw = Y(conv(d.weighin));
      el("line", { x1: X(i), x2: X(i), y1: yt, y2: yw, class: "wc-branch" + (dense ? " thin" : "") }, pl);
      if (!dense) dotL.push([el("circle", { cx: X(i), cy: yw, r: o.softDots ? (n > 45 ? 1.6 : 2.3) : n > 45 ? 2 : 3, class: "wc-tip-dot" }, dg), yw]);
    });
    if (tl) {                                            // the trend carried on a little at the current pace, fading out
      var tg = el("linearGradient", { id: id + "t", gradientUnits: "userSpaceOnUse", x1: X(n - 1), y1: 0, x2: X(last), y2: 0 }, defs);
      el("stop", { offset: 0, class: "wc-tailstop", "stop-opacity": 0.95 }, tg);
      el("stop", { offset: 0.35, class: "wc-tailstop", "stop-opacity": 0.75 }, tg);
      el("stop", { offset: 1, class: "wc-tailstop", "stop-opacity": 0 }, tg);
      el("line", { x1: X(n - 1), y1: Y(end), x2: X(last), y2: Y(end + tl.perDay * TT), stroke: "url(#" + id + "t)", class: "wc-tail" }, pl);
    }
    // the trend's points (date, x, y in the chart's own units) and the plot's floor: the Profile <-> Weight motion
    // matches this line point by point (members.js)
    el("path", { d: curve, class: "wc-trend2", "data-pts": JSON.stringify(days.map(function (d, i) { return [d.date, +X(i).toFixed(1), +Y(conv(d.smoothed)).toFixed(1)]; })), "data-base": H - padB }, pl);
    if (fu) {                                            // the trend carried forward at the current pace
      // data-proj: the line's two ends as [date, value] (display unit, 0.1), so the drawn values can be read back
      var v1 = nowV + fu.perDay * (so + F), r1 = function (v) { return Math.round(v * 10) / 10; };
      el("line", { x1: X(n - 1), y1: Y(nowV), x2: X(last), y2: Y(v1), class: "wc-proj" + (fu.away ? " wc-away" : ""),
        "data-proj": JSON.stringify([[days[n - 1].date, r1(nowV)], [addDays(days[n - 1].date, so + F), r1(v1)]]) }, pl);
      (fu.marks || []).forEach(function (m) {
        if (m.days > F) return;
        var x = X(todayI + m.days), y = Y(m.v);
        if (m.goal) { el("line", { x1: x, x2: x, y1: y, y2: y - 20, class: "wc-pole" }, pl); el("path", { d: "M" + x + " " + (y - 20) + "l11 4.5l-11 4.5z", class: "wc-flag" }, pl); }
        el("circle", { cx: x, cy: y, r: m.goal ? 5 : 4, class: m.goal ? "wc-goal" : "wc-mark" }, pl);
        if (m.label) {                                    // the predicted weight in a small chip on the free side of the line
          var below = fu.perDay <= 0;                     // going down: the space under the line is free
          var g = el("g", { class: "wc-chip" }, pl);
          var t = el("text", { x: 0, y: 0, "text-anchor": "middle" }, g);
          el("tspan", { class: "wc-chipday" }, t).textContent = m.days + "d ";
          el("tspan", { class: "wc-chipw" }, t).textContent = m.label;
          // put it where the line isn't: the nearer point beside it, ahead of the line on the outer side; the far
          // point behind it, on the inner side (going down: 7d above-right, 30d below-left)
          var bb = t.getBBox(), cw = bb.width + 14, ch = bb.height + 6, far = m.days >= F;
          var cx = far ? x - 8 - cw / 2 : x + 8 + cw / 2;
          var cy = (below !== far) ? y - 10 - ch / 2 : y + 10 + ch / 2;
          cx = Math.max(padL + cw / 2, Math.min(W - 2 - cw / 2, cx));
          cy = Math.max(padT + ch / 2, Math.min(H - padB - ch / 2, cy));
          t.setAttribute("x", cx); t.setAttribute("y", cy + bb.height / 2 - 4);
          var r = el("rect", { x: cx - cw / 2, y: cy - ch / 2, width: cw, height: ch, rx: 7, class: "wc-chipbg" });
          g.insertBefore(r, t);
        }
      });
    }
    dotL.push([el("circle", { cx: X(n - 1), cy: Y(end), r: 3.5, class: "wc-end" }, svg), Y(end)]);
    if (n > 1 && o.startLabel) {                         // "Start X" in a small chip on top, on the side the trend isn't
      var sg = el("g", { class: "wc-startchip" }, svg), up = Y(end) >= y0;
      var st = el("text", { x: W - padR - 6, y: 0, class: "wc-label wc-startlbl", "text-anchor": "end" }, sg); st.textContent = o.startLabel;
      var sb = st.getBBox(), sh = sb.height + 4, top = up ? y0 - 6 - sh : y0 + 6;
      top = Math.max(padT, Math.min(H - padB - sh, top));
      st.setAttribute("y", top + sh / 2 + sb.height / 2 - 4);
      sg.insertBefore(el("rect", { x: W - padR - 12 - sb.width, y: top, width: sb.width + 12, height: sh, rx: 6, class: "wc-startbg" }), st);
    }
    // the change, written inside the shaded area when there's room
    if (o.changeLabel && n > 3 && Math.abs(Y(end) - y0) > 46) {
      var xi = Math.round((n - 1) * 0.7), ym = (y0 + Y(conv(days[xi].smoothed))) / 2;
      el("text", { x: X(xi), y: ym + 5, class: "wc-chglbl", "text-anchor": "middle" }, pl).textContent = o.changeLabel;
    }

    // tap / hover
    var cross = el("line", { y1: padT, y2: H - padB, class: "wc-cross", visibility: "hidden" }, pl);
    var dotW = el("circle", { r: 4.5, class: "wc-hi-dot", visibility: "hidden" }, svg);
    var dotT = el("circle", { r: 4.5, class: "wc-hi-trend", visibility: "hidden" }, svg);
    var tip = document.createElement("div"); tip.className = "wc-tip"; tip.hidden = true; host.appendChild(tip);
    var hit = el("rect", { x: padL, y: 0, width: (tl ? W - padR : X(n - 1) + 4) - padL, height: H, fill: "transparent", class: "wc-hit" }, pl);
    var on = null;                                       // the day being read (its dots follow the chart as it grows)
    function seat() { dotT.setAttribute("cy", ys(Y(conv(on.smoothed)))); if (on.weighin != null) dotW.setAttribute("cy", ys(Y(conv(on.weighin)))); }
    function show(clientX) {
      var box = svg.getBoundingClientRect(), x = (clientX - box.left) * W / box.width;
      var i = Math.max(0, Math.min(n - 1, Math.round((x - padL) / pastW * (fu ? n - 1 : last)))), d = on = days[i];
      seat();
      cross.setAttribute("x1", X(i)); cross.setAttribute("x2", X(i)); cross.setAttribute("visibility", "visible");
      dotT.setAttribute("cx", X(i)); dotT.setAttribute("visibility", "visible");
      if (d.weighin != null) { dotW.setAttribute("cx", X(i)); dotW.setAttribute("visibility", "visible"); }
      else dotW.setAttribute("visibility", "hidden");
      var c = o.copy;
      tip.innerHTML = "<b>" + esc(o.fmtDay(d.date, true)) + "</b><span>" + esc(c.tipWeighin) + ": " + esc(d.weighin != null ? o.fmtW(conv(d.weighin)) : c.tipNoWeighin) + "</span>" +
        "<span>" + esc(c.tipTrend) + ": " + esc(o.fmtW(conv(d.smoothed))) + "</span>" + (o.notes && o.notes[d.date] ? '<span class="wc-tip-note">' + esc(o.notes[d.date]) + "</span>" : "");
      tip.hidden = false;
      var px = X(i) / W * box.width, tw = tip.offsetWidth;
      tip.style.left = Math.max(0, Math.min(box.width - tw, px - tw / 2)) + "px";
    }
    function hide() { on = null; cross.setAttribute("visibility", "hidden"); dotW.setAttribute("visibility", "hidden"); dotT.setAttribute("visibility", "hidden"); tip.hidden = true; }
    hit.addEventListener("pointermove", function (e) { show(e.clientX); });
    hit.addEventListener("pointerdown", function (e) { show(e.clientX); });
    hit.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") hide(); });

    // Grow with the scroll: the height follows the page 1:1 (each pixel scrolled adds a pixel of chart), so the
    // chart's bottom edge stays still on screen while it unrolls upward, like Happy Scale. One transform, a few
    // label and dot positions, once per frame. Skipped for reduced motion or when the page can't scroll.
    function setH(h) {
      h = Math.round(h * 2) / 2;
      if (h === setH.cur) return;
      setH.cur = h;
      k = (h - padT - padB) / (H - padT - padB);
      svg.setAttribute("height", h); svg.setAttribute("viewBox", "0 0 " + W + " " + h);
      pl.setAttribute("transform", k === 1 ? "" : "translate(0 " + (padT * (1 - k)).toFixed(2) + ") scale(1 " + k.toFixed(4) + ")");
      for (var q = 0; q < dotL.length; q++) dotL[q][0].setAttribute("cy", ys(dotL[q][1]).toFixed(1));
      if (on) seat();
      var crowd = k * stepPx < 20;
      for (q = 0; q < ylab.length; q++) { ylab[q][0].setAttribute("y", (ys(ylab[q][1]) + 5).toFixed(1)); ylab[q][0].classList.toggle("wc-lblhide", crowd && ylab[q][2]); if (o.quiet) ylab[q][3].classList.toggle("wc-lblhide", crowd && ylab[q][2]); }
      svg.classList.toggle("wc-tight", hmin.length > 0 && k * (minorPx || 0) < 7);
      gx.setAttribute("transform", "translate(0 " + (h - H) + ")");
      if (sg) sg.setAttribute("transform", "translate(0 " + (ys(y0) - y0).toFixed(1) + ")");
    }
    var ex = o.expand, still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (ex && ex.min < H && !still) {
      var D = H - ex.min, ticking = false, vh = window.innerHeight || 800, held = ex.pin ? hold(ex.pin, svg, D) : null;
      var y0c = function (sy) {                               // the chart's top on the page before any growth
        var r = host.getBoundingClientRect();
        return held ? held.top() + r.top - ex.pin.getBoundingClientRect().top : r.top + sy;
      };
      var grow = function () {
        var sy = window.scrollY || window.pageYOffset;
        var s0 = Math.max(0, y0c(sy) - vh * 0.75);             // starts once the chart is in the lower part of the screen
        var g = Math.round(Math.max(0, Math.min(D, sy - s0)) * 2) / 2;
        setH(ex.min + g);
        if (held) held.move(g, s0);
      };
      var onScroll = function () {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(function () {
          ticking = false;
          if (!svg.isConnected) { window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); return; }
          grow();
        });
      };
      var de = document.documentElement;
      svg.classList.add("wc-new");                             // a fresh chart shows its labels as they belong: they fade only while it grows
      requestAnimationFrame(function () { requestAnimationFrame(function () { svg.classList.remove("wc-new"); }); });
      setH(ex.min + (held ? held.g : 0));                      // a redraw: as tall as it was, before anything reads the scroll
      if (!ex.hold && de.scrollHeight - (held ? D : 0) - vh < 24) { setH(H); if (held) held.off(); }    // nothing to scroll: show it full size
      else {
        de.style.overflowAnchor = "none";                                    // the browser mustn't "correct" the scroll as it grows
        grow();
        window.addEventListener("scroll", onScroll, { passive: true });
        window.addEventListener("resize", onScroll);
      }
    }
    return { destroy: function () { host.innerHTML = ""; } };
  }

  // Small projection for the predictions box: the last 30 days of trend (solid), then the trend carried forward at
  // the current pace (dashed) out to the last mark, with a dot at each milestone and a flag at the goal.
  //   opts.past [values], perDay, marks [{v, days, goal}], away (heading the wrong way), horizon (days), today (label)
  function drawProjection(host, o) {
    host.innerHTML = "";
    var past = o.past || [];
    if (past.length < 2) return;
    var W = Math.max(240, Math.round(host.clientWidth || 300)), H = 118, padL = 6, padR = 22, padT = 26, padB = 22;
    var ahead = Math.max(14, Math.min(400, o.horizon || 30)), back = past.length - 1, now = past[past.length - 1];
    var futEnd = now + o.perDay * ahead;
    var vals = past.concat([futEnd]).concat((o.marks || []).map(function (m) { return m.v; }));
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals), pad = (hi - lo) * 0.15 || 1; lo -= pad; hi += pad;
    var span = back + ahead;
    function X(day) { return padL + (W - padL - padR) * (day + back) / span; }       // day 0 = today
    function Y(v) { return padT + (H - padT - padB) * (hi - v) / (hi - lo); }
    var svg = el("svg", { viewBox: "0 0 " + W + " " + H, width: "100%", height: H, preserveAspectRatio: "none" }, host);
    el("rect", { x: X(0), y: padT - 6, width: W - padR - X(0) + 6, height: H - padT - padB + 12, rx: 8, class: "wp-future" }, svg);
    el("line", { x1: X(0), x2: X(0), y1: padT - 6, y2: H - padB + 6, class: "wp-today" }, svg);
    el("text", { x: X(0), y: H - 6, class: "wp-label", "text-anchor": "middle" }, svg).textContent = o.today || "Today";
    el("path", { d: past.map(function (v, i) { return (i ? "L" : "M") + X(i - back).toFixed(1) + " " + Y(v).toFixed(1); }).join(""), class: "wp-past" }, svg);
    el("line", { x1: X(0), y1: Y(now), x2: X(ahead), y2: Y(futEnd), class: "wp-proj" + (o.away ? " wp-away" : "") }, svg);
    (o.marks || []).forEach(function (m) {
      if (m.days > ahead) return;
      var x = X(m.days), y = Y(m.v);
      if (m.goal) {
        el("line", { x1: x, x2: x, y1: y, y2: y - 18, class: "wp-pole" }, svg);
        el("path", { d: "M" + x + " " + (y - 18) + "l10 4l-10 4z", class: "wp-flag" }, svg);
      }
      el("circle", { cx: x, cy: y, r: m.goal ? 5 : 3.5, class: m.goal ? "wp-goal" : "wp-mark" }, svg);
    });
    el("circle", { cx: X(0), cy: Y(now), r: 4.5, class: "wp-now" }, svg);
  }

  function addDays(iso, k) {                              // "YYYY-MM-DD" + k days, on the calendar (no clocks)
    var p = iso.split("-"), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]) + k * 864e5);
    return d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0") + "-" + String(d.getUTCDate()).padStart(2, "0");
  }
  // Holding the page still while a chart grows with the scroll (opts.expand.pin: the element that holds the whole screen,
  // the only child of its parent). A phone paints a scroll before scripts hear about it, so a chart that only got taller
  // to match left everything under it a frame behind: it shivered. Instead the element is sticky for the D px of growth,
  // so the browser keeps it in place, and each frame moves what is above the chart up by g and makes the chart g taller
  // in one paint. A spacer after it holds the D px of scroll; past them the page scrolls on as usual.
  // A redraw keeps the same hold: letting go for a moment would shorten the page and lose the visitor's place near its end.
  function hold(el, svg, D) {
    var h = el._wcHold, st = el.style;
    if (h) { h.svg = svg; h.gap.style.height = D + "px"; h.move(Math.min(h.g, D), h.s0); return h; }
    var box = el.parentElement, cs = getComputedStyle(el), mt = parseFloat(cs.marginTop) || 0, mb = parseFloat(cs.marginBottom) || 0;
    h = el._wcHold = {
      svg: svg, g: 0, s0: 0, gap: document.createElement("div"),
      top: function () { return box.getBoundingClientRect().top + (window.scrollY || window.pageYOffset) + mt; },
      move: function (g, s0) {
        h.g = g;
        if (s0 !== h.s0 || !st.top) { h.s0 = s0; st.position = "sticky"; st.top = (h.top() - s0) + "px"; }
        st.transform = g ? "translateY(" + -g + "px)" : ""; st.marginBottom = (mb - g) + "px";      // its own box keeps its size
      },
      off: function () {
        el._wcHold = null; seen.disconnect(); h.gap.remove();
        st.position = st.top = st.transform = st.marginBottom = "";
      }
    };
    h.gap.setAttribute("aria-hidden", "true"); h.gap.style.height = D + "px";
    box.insertBefore(h.gap, el.nextSibling);
    // another screen drawn in its place (no growing chart): let go before the next paint
    var seen = new MutationObserver(function () { if (!h.svg.isConnected) h.off(); });
    seen.observe(el, { childList: true, subtree: true });
    return h;
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  window.BMWeightChart = { draw: draw, drawTrend: drawTrend, drawProjection: drawProjection };
})();

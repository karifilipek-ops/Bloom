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
    // opts.expand {min, hold, card, foot, below}: the chart starts at min height and grows to H as the page scrolls (see
    // slide() below). hold: on a page too short to scroll it stays at min instead of showing full size. The dates belong
    // to the card's foot, which stays still while the plot above it grows, so there the svg ends at the plot's floor.
    // The plot is drawn once at full height inside .wc-plot and squeezed with a transform; dots and labels are kept
    // outside it and moved, so nothing gets stretched. data-y on each of those: its place in the full-size chart.
    var ex = o.expand && o.expand.min < H && !(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) ? o.expand : null;
    var SH = ex ? H - padB : H;
    var svg = el("svg", { viewBox: "0 0 " + W + " " + SH, width: "100%", height: SH, role: "img", "aria-label": o.label || "Weight chart", preserveAspectRatio: "none" }, ex ? pinFor(host) : host);
    var pl = el("g", { class: "wc-plot" }, svg), hmin = 0, set = null;
    // the plot's layers, back to front: tints and fills, then every gridline, then the data. The lines cross the whole
    // plot over the fill and under the trend, its branches and its dots.
    var back = el("g", {}, pl), grid = el("g", {}, pl), data = el("g", {}, pl);

    // a few quiet horizontal lines with weights, and three dates (start, middle, end) with faint verticals
    var step = niceStep(hi - lo, o.expand ? Math.max(5, Math.round((H - padT - padB) / 40)) : 5), stepPx = (H - padT - padB) * step / (hi - lo);
    if (o.fineGrid && o.quiet) {                         // members beta: the plot's tint and the labelled lines only
      el("rect", { x: padL, y: padT, width: W - padR - padL, height: H - padB - padT, class: "wc-plotbg" }, back);
    } else if (o.fineGrid) {
      var x0 = padL, x1 = W - padR, yT = padT, yB = H - padB;
      el("rect", { x: x0, y: yT, width: x1 - x0, height: yB - yT, class: "wc-plotbg" }, back);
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
          if (runOn && clampX(di) > clampX(runStart)) el("rect", { x: clampX(runStart), y: yT, width: clampX(di) - clampX(runStart), height: yB - yT, class: "wc-band" }, back);
          runStart = di; runOn = on;
        }
        if (di > 0 && di <= last && (every === 1 || (every === 7 ? weekStart : monthStart)))
          el("line", { x1: X(di), x2: X(di), y1: yT, y2: yB, class: "wc-fine" }, grid);
      }
      var ppv = (yB - yT) / (hi - lo), minor = step / 5 * ppv >= 7 ? step / 5 : step / 2 * ppv >= 7 ? step / 2 : 0;
      if (minor) for (var mv = Math.ceil(lo / minor) * minor; mv <= hi; mv += minor)
        hmin = el("line", { x1: x0, x2: x1, y1: Y(mv), y2: Y(mv), class: "wc-fine wc-hmin" }, grid);
      var minorPx = minor * ppv;
    }
    for (var t = Math.ceil(lo / step) * step; t <= hi; t += step) {
      var odd = Math.round(t / step) % 2 !== 0 ? " wc-odd" : "";   // every other one goes when they get crowded
      el("line", { x1: padL, x2: W - padR, y1: Y(t), y2: Y(t), class: "wc-grid" + (o.quiet ? odd : "") }, grid);
      var yl = el("text", { x: padL - 8, y: Y(t) + 5, class: "wc-label" + odd, "text-anchor": "end", "data-y": Y(t).toFixed(2) }, svg);
      yl.textContent = (+t.toFixed(1)).toFixed(step % 1 ? 1 : 0) + u;
    }
    var ticks = fu ? [0, todayI, last] : n > 2 ? [0, Math.round((n - 1) / 2), n - 1] : n === 2 ? [0, 1] : [0];
    var tickLabel = function (i) { return fu && i === todayI ? fu.todayLabel : fu && i === last ? fu.endLabel : o.fmtDay(days[i].date); };
    if (fu) el("rect", { x: X(todayI), y: padT, width: X(last) - X(todayI), height: H - padT - padB, class: "wc-future" }, back);
    var gx = el("g", {}, ex ? el("svg", { viewBox: "0 " + SH + " " + W + " " + padB, width: "100%", height: padB, preserveAspectRatio: "none", class: "wc-dates", "aria-hidden": "true" }) : svg);
    ticks.forEach(function (i, k) {
      el("line", { x1: X(i), x2: X(i), y1: padT, y2: H - padB, class: "wc-grid wc-vgrid" }, grid);
      var a = ticks.length === 1 ? "middle" : k === 0 ? "start" : k === ticks.length - 1 ? "end" : "middle";
      if (fu && !k && X(todayI) - X(0) < tickLabel(0).length * 7 + 26) return;      // a small phone: the first date would run into Today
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
      el("path", { d: curve + "L" + X(n - 1).toFixed(1) + " " + (H - padB) + "L" + X(0).toFixed(1) + " " + (H - padB) + "Z", class: "wc-under" }, back);   // stops above the dates
    } else if (n > 1) {
      el("path", { d: poly, class: "wc-fill " + (goodBelow ? "wc-fill-bad" : "wc-fill-good"), "clip-path": "url(#" + id + "u)" }, back);
      el("path", { d: poly, class: "wc-fill " + (goodBelow ? "wc-fill-good" : "wc-fill-bad"), "clip-path": "url(#" + id + "d)" }, back);
      el("line", { x1: padL, x2: fu ? X(n - 1) : W - padR, y1: y0, y2: y0, class: "wc-base" }, data);
    }
    // branches: the trend to each day's weigh-in, with a small dot
    var dense = n > 120, dg = el("g", {}, svg);              // dots: outside the squeezed group, moved instead
    days.forEach(function (d, i) {
      if (d.weighin == null) return;
      var yt = Y(conv(d.smoothed)), yw = Y(conv(d.weighin));
      el("line", { x1: X(i), x2: X(i), y1: yt, y2: yw, class: "wc-branch" + (dense ? " thin" : "") }, data);
      if (!dense) el("circle", { cx: X(i), cy: yw, r: o.softDots ? (n > 45 ? 1.6 : 2.3) : n > 45 ? 2 : 3, class: "wc-tip-dot", "data-y": yw.toFixed(2) }, dg);
    });
    if (tl) {                                            // the trend carried on a little at the current pace, fading out
      var tg = el("linearGradient", { id: id + "t", gradientUnits: "userSpaceOnUse", x1: X(n - 1), y1: 0, x2: X(last), y2: 0 }, defs);
      el("stop", { offset: 0, class: "wc-tailstop", "stop-opacity": 0.95 }, tg);
      el("stop", { offset: 0.35, class: "wc-tailstop", "stop-opacity": 0.75 }, tg);
      el("stop", { offset: 1, class: "wc-tailstop", "stop-opacity": 0 }, tg);
      el("line", { x1: X(n - 1), y1: Y(end), x2: X(last), y2: Y(end + tl.perDay * TT), stroke: "url(#" + id + "t)", class: "wc-tail" }, data);
    }
    // the trend's points (date, x, y in the chart's own units) and the plot's floor: the Profile <-> Weight motion
    // matches this line point by point (members.js)
    el("path", { d: curve, class: "wc-trend2", "data-pts": JSON.stringify(days.map(function (d, i) { return [d.date, +X(i).toFixed(1), +Y(conv(d.smoothed)).toFixed(1)]; })), "data-base": H - padB }, data);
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
          var cx = far ? x - 12 - cw / 2 : x + 8 + cw / 2;
          var cy = (below !== far) ? y - 10 - ch / 2 : y + 10 + ch / 2;
          cx = Math.max(padL + cw / 2, Math.min(W - padR - 4 - cw / 2, cx));
          cy = Math.max(padT + 5 + ch / 2, Math.min(H - padB - 5 - ch / 2, cy));
          t.setAttribute("x", cx); t.setAttribute("y", cy + bb.height / 2 - 4);
          var r = el("rect", { x: cx - cw / 2, y: cy - ch / 2, width: cw, height: ch, rx: 7, class: "wc-chipbg" });
          g.insertBefore(r, t);
        }
      });
    }
    el("circle", { cx: X(n - 1), cy: Y(end), r: 3.5, class: "wc-end", "data-y": Y(end).toFixed(2) }, svg);
    if (n > 1 && o.startLabel) {                         // "Start X" in a small chip on top, on the side the trend isn't
      var sg = el("g", { class: "wc-startchip", "data-y": y0.toFixed(2) }, svg), up = Y(end) >= y0;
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
    var dotW = el("circle", { r: 4.5, class: "wc-hi-dot", visibility: "hidden", "data-y": 0 }, svg);
    var dotT = el("circle", { r: 4.5, class: "wc-hi-trend", visibility: "hidden", "data-y": 0 }, svg);
    var tip = document.createElement("div"); tip.className = "wc-tip"; tip.hidden = true; host.appendChild(tip);
    var hit = el("rect", { x: padL, y: 0, width: (tl ? W - padR : X(n - 1) + 4) - padL, height: H, fill: "transparent", class: "wc-hit" }, pl);
    function seat(dot, kg) { var y = Y(conv(kg)); dot.setAttribute("data-y", y.toFixed(2)); dot.setAttribute("cy", set ? set.y(y) : y); }
    function show(clientX) {
      var box = svg.getBoundingClientRect(), x = (clientX - box.left) * W / box.width;
      var i = Math.max(0, Math.min(n - 1, Math.round((x - padL) / pastW * (fu ? n - 1 : last)))), d = days[i];
      seat(dotT, d.smoothed); if (d.weighin != null) seat(dotW, d.weighin);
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
    function hide() { cross.setAttribute("visibility", "hidden"); dotW.setAttribute("visibility", "hidden"); dotT.setAttribute("visibility", "hidden"); tip.hidden = true; }
    hit.addEventListener("pointermove", function (e) { show(e.clientX); });
    hit.addEventListener("pointerdown", function (e) { show(e.clientX); });
    hit.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") hide(); });

    if (sliding && (ex || sliding.host === host)) { sliding.off(); sliding = null; }
    if (ex) {
      svg.setAttribute("data-grow", JSON.stringify({ min: ex.min, max: H, padT: padT, padB: padB, step: stepPx, minor: hmin ? minorPx : 0 }));
      ex.foot.querySelectorAll(".wc-dates").forEach(function (e) { e.remove(); });
      ex.foot.insertBefore(gx.parentNode, ex.foot.firstChild);
      svg.classList.add("wc-new");                             // a fresh chart shows its labels as they belong: they fade only while it grows
      requestAnimationFrame(function () { requestAnimationFrame(function () { svg.classList.remove("wc-new"); }); });
      ex.card.style.setProperty("--wt-gut", (padL - 4) + "px");   // the weights beside the plot: the lowest may reach past its floor
      set = grower(svg);
      sliding = slide(host, ex, set);
      if (!ex.hold && !sliding.scrolls()) {                    // nothing to scroll: show it full size
        sliding.off(); sliding = null;
        ex.foot.querySelector(".wc-dates").remove();
        return drawTrend(host, Object.assign({}, o, { expand: null }));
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
  // A chart that grows with the scroll. The movements anyone sees belong to the browser, not to a script, so they land in
  // the same frame as the scroll: the top of the card moves with the finger like any page; everything from the dates down
  // (the card's foot, then the rest of the page) is position: sticky with exactly D px of room, so it stands still while
  // the first D px go by and then scrolls on; and the plot between them stands on the foot (.wc-pin, sticky in the same
  // way) and is stretched upward from there by an animation whose clock is the scroll (.wc-fit, weight-tracker.css).
  // (Moving the page from the scroll event put whatever was under the finger a frame behind it; drawing the plot from the
  // scroll event let it ride up with the page for a frame and then step back.)
  // A stretch alone would thin the lines and squash the numbers, so the script redraws the chart inside it at the height
  // it has now, squeezed by as much as the stretch adds: the two cancel out, and a frame the script is late for shows a
  // line a little too thick, in the right place. Where a scroll can't be a clock the script writes the stretch too: then
  // the plot is a frame late, but as it stands on the foot it can only wait, never step back.
  // Nothing changes size: both places are laid out for the grown chart from the start, so the page's length never moves.
  //   host   the plot's box: its starting height plus the room for .wc-pin to stand still in, which the foot is pulled up over
  //   ex     { card: the box around it all, foot: its lower part, below: the box holding the rest of the page (or null) }
  function pinFor(host) {
    var pin = document.createElement("div"), fit = document.createElement("div");
    pin.className = "wc-pin"; fit.className = "wc-fit"; pin.appendChild(fit); host.appendChild(pin);
    return fit;
  }
  // Draws a chart g px above its starting height: set(g). It works from the markup alone (data-grow, data-y), so it can
  // also set the copy of this screen that is kept for coming back to it (members.js, capture and restore).
  function grower(svg) {
    var m = JSON.parse(svg.getAttribute("data-grow")), pl = svg.querySelector(".wc-plot"), moved = svg.querySelectorAll("[data-y]"), full = m.max - m.padT - m.padB, k = 1, crowd = null, tight = null;
    function y(v) { return m.padT + k * (v - m.padT); }
    function set(g) {
      var floor = m.min + g - m.padB;
      k = (floor - m.padT) / full;
      pl.setAttribute("transform", "translate(0 " + (m.padT * (1 - k)).toFixed(3) + ") scale(1 " + k.toFixed(5) + ")");
      moved.forEach(function (e) {
        var v = +e.getAttribute("data-y");
        if (e.tagName === "g") e.setAttribute("transform", "translate(0 " + (y(v) - v).toFixed(2) + ")");
        else if (e.tagName === "text") e.setAttribute("y", (y(v) + 5).toFixed(2));
        else e.setAttribute("cy", y(v).toFixed(2));
      });
      svg.parentNode.style.transform = "scaleY(" + k + ")";    // the stretch, up from the floor, where no animation does it
      svg.style.transform = "matrix(1,0,0," + 1 / k + ",0," + (m.min - m.padB - floor / k) + ")";   // and out again
      if (crowd !== k * m.step < 20) svg.classList.toggle("wc-crowd", crowd = k * m.step < 20);
      if (tight !== (m.minor > 0 && k * m.minor < 7)) svg.classList.toggle("wc-tight", tight = m.minor > 0 && k * m.minor < 7);
    }
    set.y = y; set.rest = (m.min - m.padT - m.padB) / full;
    return set;
  }
  var sliding = null, seen = null, seenW = 0, seenH = 0;
  function slide(host, ex, set) {
    var m = JSON.parse(host.querySelector("[data-grow]").getAttribute("data-grow")), D = m.max - m.min, plotH = m.min - m.padB, pin = host.querySelector(".wc-pin");
    var card = ex.card, foot = ex.foot, below = ex.below, rest = below && below.firstElementChild, s0 = 0, cur = -1, due = false;
    var cs = getComputedStyle(card), pad = { x: cs.paddingLeft, b: cs.paddingBottom, w: cs.borderTopWidth };
    if (seenW !== window.innerWidth) { seenW = window.innerWidth; seenH = window.innerHeight || 800; }   // a phone's address bar sliding away is no reason to move
    host.style.height = plotH + D + "px"; host.style.marginBottom = -D + "px"; pin.style.height = plotH + "px";
    [card, below].forEach(function (e) { if (e) { e.style.setProperty("--wt-d", D + "px"); e.classList.add("wt-grows"); } });
    card.style.setProperty("--wt-k", set.rest); card.style.setProperty("--wt-px", pad.x); card.style.setProperty("--wt-pb", pad.b); card.style.setProperty("--wt-bw", pad.w);
    function y() { return window.scrollY || window.pageYOffset || 0; }
    // Where an element is laid out on the page. While the page is still moving in (a transform on something around it),
    // its box on screen says otherwise: the whole-pixel layout position serves (a pixel early, so nothing
    // sticks at rest) until two looks in a row agree. A redraw starts from the last look.
    var again = 0;
    function topOf(e, sy, calm) {
      var at = e.getBoundingClientRect().top + sy, laid = 0;
      for (var p = e; p; p = p.offsetParent) laid += p.offsetTop + (p !== e ? p.clientTop : 0);
      return Math.abs(at - laid) < 1 || calm ? at : laid - 1;
    }
    function place() {                                         // where each piece rests; read all, then write
      var sy = y(), now = host.getBoundingClientRect().top + sy, calm = seen !== null && Math.abs(now - seen) < 0.02;
      var top = topOf(host, sy, calm), low = below ? topOf(below, sy, calm) : 0;
      seen = now;
      if (!calm && !again) again = setTimeout(function () { again = 0; settle(); }, 200);
      s0 = Math.max(0, top - seenH * 0.75);                    // starts once the chart is in the lower part of the screen
      card.style.setProperty("--wt-s0", s0 + "px");
      pin.style.top = (top - s0) + "px"; foot.style.top = (top + plotH - s0) + "px";
      if (rest) rest.style.top = (low - s0) + "px";
    }
    function draw() {
      var g = Math.max(0, Math.min(D, y() - s0));
      if (g !== cur) set(cur = g);
    }
    function onScroll() {
      if (due) return;
      due = true; requestAnimationFrame(function () { due = false; if (me && host.isConnected) draw(); else if (me) me.off(); });
    }
    function settle() { if (me && host.isConnected) { place(); draw(); } else if (me) me.off(); }
    var ro = window.ResizeObserver ? new ResizeObserver(settle) : null;   // something above it changed size
    var me = {
      host: host,
      scrolls: function () { return document.documentElement.scrollHeight - D - (window.innerHeight || 800) >= 24; },
      off: function () {
        me = null; clearTimeout(again); if (ro) ro.disconnect();
        window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", settle);
        host.style.height = host.style.marginBottom = foot.style.top = ""; if (rest) rest.style.top = "";
        [card, below].forEach(function (e) { if (e) e.classList.remove("wt-grows"); });
      }
    };
    place(); draw();
    if (ro) { ro.observe(document.body); if (card.parentElement) ro.observe(card.parentElement); }
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", settle);
    return me;
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  // The kept copy of this screen (members.js): stored as it rests at the top of the page, and once it is back on screen it
  // follows the scroll like the chart it stands for, until that one is drawn.
  function rest(copy) { copy.querySelectorAll("svg[data-grow]").forEach(function (s) { grower(s)(0); }); }
  var kept = document.querySelector(".mb-held .wt-grows svg[data-grow]");
  if (kept) {
    var kc = kept.closest(".wt-trend");
    sliding = slide(kept.closest(".wt-chart"), { card: kc, foot: kc.querySelector(".wt-foot"), below: document.querySelector(".mb-held .wt-below") }, grower(kept));
  }

  window.BMWeightChart = { rest: rest, draw: draw, drawTrend: drawTrend, drawProjection: drawProjection };
})();

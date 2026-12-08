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
  function drawTrend(host, o) {
    host.innerHTML = "";
    host.classList.add("wc");
    var days = o.days || [];
    if (!days.length) return { destroy: function () {} };
    var W = Math.max(260, Math.round(host.clientWidth || 320)), H = o.height || 260;
    var padL = 42, padR = 10, padT = 12, padB = 26, conv = o.conv, n = days.length, id = "wcz" + (++uid);
    var vals = [];
    days.forEach(function (d) { vals.push(conv(d.smoothed)); if (d.weighin != null) vals.push(conv(d.weighin)); });
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    if (hi - lo < 2) { var mid = (hi + lo) / 2; lo = mid - 1; hi = mid + 1; }
    var pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
    function X(i) { return n === 1 ? (padL + W - padR) / 2 : padL + (W - padL - padR) * i / (n - 1); }
    function Y(v) { return padT + (H - padT - padB) * (hi - v) / (hi - lo); }
    var svg = el("svg", { viewBox: "0 0 " + W + " " + H, width: "100%", height: H, role: "img", "aria-label": o.label || "Weight chart", preserveAspectRatio: "none" }, host);

    var step = niceStep(hi - lo, 5);
    for (var t = Math.ceil(lo / step) * step; t <= hi; t += step) {
      el("line", { x1: padL, x2: W - padR, y1: Y(t), y2: Y(t), class: "wc-grid" }, svg);
      el("text", { x: padL - 6, y: Y(t) + 4, class: "wc-label", "text-anchor": "end" }, svg).textContent = +t.toFixed(1);
    }
    // x labels: weekdays for a week, month starts for longer ranges, else the first and last day
    var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], WD = ["S", "M", "T", "W", "T", "F", "S"];
    var xl = [];
    if (n <= 8) days.forEach(function (d, i) { xl.push([i, WD[new Date(d.date + "T12:00:00").getDay()]]); });
    else {
      days.forEach(function (d, i) { if (d.date.slice(8) === "01") xl.push([i, MON[+d.date.slice(5, 7) - 1] + (d.date.slice(5, 7) === "01" ? " " + d.date.slice(0, 4) : "")]); });
      if (xl.length > 7) xl = xl.filter(function (x, k) { return k % Math.ceil(xl.length / 6) === 0; });
      if (!xl.length) xl = [[0, o.fmtDay(days[0].date)], [n - 1, o.fmtDay(days[n - 1].date)]];
    }
    xl.forEach(function (x) {
      if (n > 8) el("line", { x1: X(x[0]), x2: X(x[0]), y1: padT, y2: H - padB, class: "wc-grid wc-vgrid" }, svg);
      var a = n > 8 ? "start" : x[0] === 0 ? "start" : x[0] === n - 1 ? "end" : "middle";
      el("text", { x: X(x[0]) + (n > 8 ? 3 : 0), y: H - 7, class: "wc-label", "text-anchor": a }, svg).textContent = x[1];
    });

    // shading between the trend and where it started
    var y0 = Y(conv(days[0].smoothed));
    var defs = el("defs", {}, svg);
    var cUp = el("clipPath", { id: id + "u" }, defs); el("rect", { x: 0, y: 0, width: W, height: Math.max(0, y0) }, cUp);
    var cDn = el("clipPath", { id: id + "d" }, defs); el("rect", { x: 0, y: y0, width: W, height: Math.max(0, H - y0) }, cDn);
    var pts = days.map(function (d, i) { return X(i).toFixed(1) + "," + Y(conv(d.smoothed)).toFixed(1); });
    var poly = pts.concat([X(n - 1).toFixed(1) + "," + y0.toFixed(1), X(0).toFixed(1) + "," + y0.toFixed(1)]).join(" ");
    var lowerCls = o.goodBelow == null ? "wc-fill-n" : o.goodBelow ? "wc-fill-good" : "wc-fill-bad";
    var upperCls = o.goodBelow == null ? "wc-fill-n" : o.goodBelow ? "wc-fill-bad" : "wc-fill-good";
    if (n > 1) {
      el("polygon", { points: poly, class: "wc-fill " + upperCls, "clip-path": "url(#" + id + "u)" }, svg);
      el("polygon", { points: poly, class: "wc-fill " + lowerCls, "clip-path": "url(#" + id + "d)" }, svg);
      el("line", { x1: X(0), x2: X(n - 1), y1: y0, y2: y0, class: "wc-base" }, svg);
    }
    // branches: trend -> each weigh-in
    days.forEach(function (d, i) {
      if (d.weighin == null) return;
      var yt = Y(conv(d.smoothed)), yw = Y(conv(d.weighin));
      el("line", { x1: X(i), x2: X(i), y1: yt, y2: yw, class: "wc-branch" }, svg);
      el("circle", { cx: X(i), cy: yw, r: n > 120 ? 1.8 : 2.8, class: "wc-tip-dot" }, svg);
    });
    el("path", { d: days.map(function (d, i) { return (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(conv(d.smoothed)).toFixed(1); }).join(""), class: "wc-trend2" }, svg);
    if (n === 1) el("circle", { cx: X(0), cy: Y(conv(days[0].smoothed)), r: 4, class: "wc-trend-pt" }, svg);
    var last = days[n - 1];
    el("circle", { cx: X(n - 1), cy: Y(conv(last.smoothed)), r: 4.5, class: "wc-end" }, svg);
    if (o.notes) days.forEach(function (d, i) { if (o.notes[d.date]) el("rect", { x: X(i) - 3, y: H - padB - 7, width: 6, height: 6, class: "wc-note" }, svg); });

    // tap / hover
    var cross = el("line", { y1: padT, y2: H - padB, class: "wc-cross", visibility: "hidden" }, svg);
    var dotW = el("circle", { r: 4.5, class: "wc-hi-dot", visibility: "hidden" }, svg);
    var dotT = el("circle", { r: 4.5, class: "wc-hi-trend", visibility: "hidden" }, svg);
    var tip = document.createElement("div"); tip.className = "wc-tip"; tip.hidden = true; host.appendChild(tip);
    var hit = el("rect", { x: padL, y: 0, width: W - padL - padR, height: H, fill: "transparent", class: "wc-hit" }, svg);
    function show(clientX) {
      var box = svg.getBoundingClientRect(), x = (clientX - box.left) * W / box.width;
      var i = Math.max(0, Math.min(n - 1, Math.round((x - padL) / (W - padL - padR) * (n - 1)))), d = days[i];
      cross.setAttribute("x1", X(i)); cross.setAttribute("x2", X(i)); cross.setAttribute("visibility", "visible");
      dotT.setAttribute("cx", X(i)); dotT.setAttribute("cy", Y(conv(d.smoothed))); dotT.setAttribute("visibility", "visible");
      if (d.weighin != null) { dotW.setAttribute("cx", X(i)); dotW.setAttribute("cy", Y(conv(d.weighin))); dotW.setAttribute("visibility", "visible"); }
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
    return { destroy: function () { host.innerHTML = ""; } };
  }

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  window.BMWeightChart = { draw: draw, drawTrend: drawTrend };
})();

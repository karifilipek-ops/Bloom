// Supplement Research Index (/supplement-research-index/): the index, one screen per supplement, and the sheets over them.
// What everything looks like comes from sx-view.js. The list comes from data/index.js; one supplement's research is a file of
// its own (data/<id>.json), fetched when it is about to be opened. Screens, sheets and the browser's Back button work the way
// they do in rank.js ("Where Do You Rank?"), and the graphs are drawn in on the same clock.
(function () {
  "use strict";
  var root = document.documentElement, body = document.body;
  if (!window.SXView || !window.SX_INDEX) { root.classList.remove("sx-js", "sx-wait"); return; }      // one of the two didn't load: the index stays as its HTML has it
  var V = window.SXView(window.SX_INDEX);
  var $ = function (id) { return document.getElementById(id); };
  var calm = matchMedia("(prefers-reduced-motion: reduce)"), EASE = "cubic-bezier(.22, 1, .36, 1)";      // the site's own curve
  var main = document.querySelector("main"), home = $("sx-home"), prof = $("sx-profile"), box = $("sx-sheet"), DATA = window.SX_DATA || "/supplement-research-index/data/";

  // ---------- what is on screen ----------
  // The index keeps its search, tab, goals and open rows for as long as the page lives; a supplement keeps its tab and outcome.
  var S = { page: "index", q: "", mode: "supplements", more: 0, topic: 0, plot: "creatine", id: "", part: "effects", focus: "", claim: "" };
  var INDEX = ["q", "mode", "more", "topic", "plot"], PROFILE = ["id", "part", "focus", "claim"], at = "";      // at: what was pressed last, to come back to
  function pick(o, keys) { var r = {}; keys.forEach(function (k) { r[k] = o[k]; }); return r; }

  // ---------- the research files ----------
  var files = {};
  function load(id) {
    if (!files[id]) {
      var f = files[id] = { d: null };
      f.wait = fetch(DATA + id + ".json" + (V.X.v ? "?v=" + V.X.v : "")).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) { f.d = d; return d; });
      f.wait.catch(function () { delete files[id]; });     // try again next time
    }
    return files[id].wait;
  }
  function doc(id) { return files[id] && files[id].d; }
  var D = null;                    // the supplement on screen

  // ---------- drawing ----------
  function drawHome() { home.innerHTML = V.home(S); }
  function drawProfile() { prof.innerHTML = V.profile(D, S); }
  function skyMeasure() { if (window.bmSkyMeasure) window.bmSkyMeasure(); }
  function wide() { return main.clientWidth >= 860; }
  function focusOn(n) { if (n) n.focus({ preventScroll: true }); }

  // One tab's contents take another's place: they slide off towards the side they came from while they fade (120 ms), the next
  // slide in from the other side (300 ms), and the box under them grows or shrinks to fit, all as the lavender knob slides over.
  // The clock and curve are those of "40 high-fiber foods" (fiber-foods.js). way: 1 to a tab on the right, -1 to one on the left.
  var turning = null;
  // While a sheet is open the browser leaves the page behind it dead to taps. A part that starts to fade just after the sheet has
  // closed can stay that way (Chromium on a busy phone, Dec 2026); any change to its own style has the browser look again.
  function wake(n) { n.style.setProperty("--woken", String(performance.now())); }
  var GLIDE = "cubic-bezier(.22, .72, .2, 1)";
  function turn(area, change, way) {
    if (turning) turning();
    if (calm.matches || !area.animate) { change(); skyMeasure(); return; }
    var from = area.offsetHeight, out = area.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(" + -14 * way + "px)" }], { duration: 120, easing: "ease-in", fill: "forwards" });
    var timer = setTimeout(arrive, 400);       // the fade says when it is done; this is only for a page too busy to run it
    turning = arrive; out.finished.then(function () { if (turning === arrive) arrive(); }, function () {});
    function arrive() {
      if (turning !== arrive) return;
      turning = null; clearTimeout(timer); change(); out.cancel(); wake(area);
      area.animate([{ opacity: 0, transform: "translateX(" + 12 * way + "px)" }, { opacity: 1, transform: "none" }], { duration: 300, easing: GLIDE });
      grow(area, from, 360);
      skyMeasure();
    }
  }
  function buttons(strip) { return [].slice.call(strip.querySelectorAll("button")); }
  function pressed(strip) { return buttons(strip).findIndex(function (b) { return b.getAttribute("aria-pressed") === "true"; }); }
  // Picks a button in a strip, and returns which way that was from the one before.
  function press(strip, to) {
    var was = pressed(strip); buttons(strip).forEach(function (b, k) { b.setAttribute("aria-pressed", String(k === to)); });
    strip.style.setProperty("--at", to); return to < was ? -1 : 1;
  }
  function grow(area, from, ms) {
    var to = area.offsetHeight, clip = "inset(0 -12px -8px)"; if (calm.matches || !area.animate || Math.abs(to - from) < 2) return null;
    return area.animate([{ height: from + "px", clipPath: clip }, { height: to + "px", clipPath: clip }], { duration: ms || 300, easing: EASE });
  }

  // ---------- the index ----------
  function drawChoices() { $("sx-choices").innerHTML = V.choices(S); $("sx-kinds").hidden = !!S.q.trim(); }
  function setMode(m) {
    if (S.mode === m && !S.q) return;
    S.mode = m; S.q = ""; $("sx-q").value = "";
    turn($("sx-choices"), drawChoices, press($("sx-kinds"), m === "goals" ? 1 : 0));      // the page itself stays where it is
    save();
  }
  function bring(n) { n.scrollIntoView({ block: "nearest", behavior: calm.matches ? "instant" : "smooth" }); }
  // Training, Health, Mind: the movement of "40 high-fiber foods" (glide() in fiber-foods.js). A supplement that is in both groups
  // travels to its new place and its grades settle; the others fade out and in where they stand.
  var gliding = [];
  function stopGlide() {
    gliding.splice(0).forEach(function (a) { a.cancel(); });
    [].forEach.call(document.querySelectorAll(".sx-ghost"), function (n) { n.remove(); });
    var m = $("sx-matrix"); if (m) m.classList.remove("sx-gliding");
  }
  function run1(n, frames, ms, wait, fill) {
    var a = n.animate(frames, { duration: ms, delay: wait || 0, easing: GLIDE, fill: fill || "backwards" }); gliding.push(a);
    function end() { var i = gliding.indexOf(a); if (i >= 0) gliding.splice(i, 1); if (!gliding.length) stopGlide(); }
    a.finished.then(end, end); return a;
  }
  function setTopic(i) {
    if (S.topic === i) return;
    settle(); stopGlide();
    var list = $("sx-matrix"), head = $("sx-mxhead"), panel = list.closest(".sx-compare-panel"), under = head.getBoundingClientRect().bottom, was = {};
    function rows() { return [].slice.call(list.querySelectorAll(".sx-mxrow")); }
    rows().forEach(function (n) { var b = n.getBoundingClientRect(); was[n.dataset.id] = { n: n, y: b.top, on: b.bottom > under && b.top < innerHeight }; });      // where each one is on the screen
    S.topic = i; press($("sx-topics"), i);
    head.innerHTML = V.matrixHead(i); list.innerHTML = V.matrixRows(i);
    var past = panel.getBoundingClientRect().top; if (past < 0) window.scrollBy({ top: past, behavior: "instant" });      // scrolled down the list: back to its top, as there
    if (!calm.matches && list.animate) {
      var lt = list.getBoundingClientRect().top, vh = innerHeight, seen = function (y) { return y + lt < vh + 60 && y > -120; }, settleIn = [{ opacity: .1, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }];
      var now = rows().map(function (n) { return n.getBoundingClientRect().top - lt; });
      list.classList.add("sx-gliding");
      [].forEach.call(head.querySelectorAll(".sx-mhead"), function (n) { run1(n, settleIn, 300, 45); });
      rows().forEach(function (n, k) {
        var y = now[k], old = was[n.dataset.id], dy = old && old.y - lt - y; if (old) old.kept = old.on && Math.abs(dy) < 330;
        if (!seen(y) && !(old && old.kept)) return;
        if (!old || !old.kept) return run1(n, [{ opacity: 0, transform: "translateY(14px)" }, { opacity: 1, transform: "none" }], 320, 70);
        if (dy) { run1(n, [{ zIndex: 2 }, { zIndex: 2 }], 480); run1(n, [{ transform: "translateY(" + dy + "px)" }, { transform: "none" }], 480); }
        [].slice.call(n.children, 1).forEach(function (c) { run1(c, settleIn, 300, 60); });
      });
      Object.keys(was).forEach(function (id) {
        var o = was[id]; if (o.kept || !o.on) return;
        o.n.classList.add("sx-ghost"); o.n.inert = true; o.n.setAttribute("aria-hidden", "true"); o.n.removeAttribute("data-id"); o.n.style.top = o.y - lt + "px"; list.appendChild(o.n);
        run1(o.n, [{ opacity: 1 }, { opacity: 0, transform: "translateY(-8px)" }], 120, 0, "both");
      });
    }
    skyMeasure(); save();
  }
  // Ten more rows open up under the ones that are there; "Show less" folds them away again. The rows and the button that are on the
  // page stay on it: replacing them all sent iPhones back to the top (Tony, Dec 2026).
  var shutting = null;
  function setMore(open, keys) {
    if (turning) turning(); if (shutting) shutting();
    var area = $("sx-choices"), list = area.querySelector(".sx-dirlist"), foot = area.querySelector(".sx-more-rows"), shown = V.X.first + S.more, total = V.X.list.length, from = area.offsetHeight;
    S.more = open ? Math.min(total - V.X.first, S.more + V.BATCH) : 0;
    hush(650);                     // new rows appear where the button was
    function feet() {              // the two buttons under the list, only touched when one has to come or go
      var box = document.createElement("div"); box.innerHTML = V.moreRows(total - V.X.first, S.more); var want = box.firstChild;
      var more = foot.querySelector(".sx-expand-list"), less = foot.querySelector(".sx-shrink-list");
      if (!more !== !want.querySelector(".sx-expand-list")) { if (more) more.remove(); else foot.prepend(want.querySelector(".sx-expand-list")); }
      if (!less !== !want.querySelector(".sx-shrink-list")) { if (less) less.remove(); else foot.append(want.querySelector(".sx-shrink-list")); }
    }
    if (open) {
      foot.insertAdjacentHTML("beforebegin", V.entries(shown, V.X.first + S.more)); feet();
      var fresh = [].slice.call(list.querySelectorAll(".sx-diritem"), shown);
      if (!calm.matches) { grow(area, from, 380); fresh.forEach(function (n, k) { if (n.animate) n.animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 300, delay: 26 * k, easing: GLIDE, fill: "backwards" }); }); }
      if (keys || !foot.querySelector(".sx-expand-list")) focusOn(fresh[0]);      // a finger keeps its place; a keyboard goes on from the first new row
      skyMeasure();
    } else {
      // what goes fades first, like everything else that is replaced here; then the box closes over the space
      var going = [].slice.call(list.querySelectorAll(".sx-diritem"), V.X.first), shut = function () {
        if (shutting !== shut) return;
        shutting = null; going.forEach(function (n) { n.remove(); }); feet(); grow(area, from, 380); skyMeasure();
        focusOn(foot.querySelector(".sx-expand-list")); bring($("sx-dir"));
      };
      shutting = shut;
      if (calm.matches || !area.animate) shut();
      else { going.forEach(function (n) { n.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 100, easing: "ease-in", fill: "forwards" }); }); setTimeout(shut, 100); }
    }
    save();
  }

  // ---------- the graphs: drawn in on the clock of the "Where Do You Rank?" curve (rank-chart.js) ----------
  //      0-600   the dots rise from the axis        60-580   they reach full strength
  //   180-1300   the highlighted one travels out along the scale, its two guides attached to it
  //   120-1208   the totals count up             1125-1400   the names settle
  var LONG = 1400;
  function smooth(n) { return n * n * (3 - 2 * n); }
  function part(ms, a, b) { return Math.max(0, Math.min(1, (ms - a) / (b - a))); }
  function ease(ms, a, b) { return smooth(part(ms, a, b)); }
  function glide(u) {
    var a = 0.26, b = 0.42, norm = 1 - (a + b) / 2;
    function ramp(x, d) { return (x - d / Math.PI * Math.sin(Math.PI * x / d)) / 2; }
    return u < a ? ramp(u, a) / norm : u > 1 - b ? 1 - ramp(1 - u, b) / norm : (u - a / 2) / norm;
  }
  var run = null;                  // the drawing-in under way: call it to finish now
  function graph(which) {          // the parts of a graph that move, and where they belong
    var card = which === "home" ? home.querySelector(".sx-rank-card") : prof.querySelector(".sx-rank-card"), svg = card && card.querySelector(".sx-scatter"); if (!svg) return null;
    var o = which === "home" ? V.homeOrigin : V.detailOrigin, g = { card: card, svg: svg, o: o };
    function place(n) { var m = /translate\(([-\d.]+)[ ,]+([-\d.]+)/.exec(n.getAttribute("transform") || ""); return m ? { n: n, x: +m[1], y: +m[2] } : null; }
    g.dots = [].map.call(svg.querySelectorAll(":scope > .sx-sample:not(.sx-chosen)"), place); g.back = [].map.call(svg.querySelectorAll(".sx-context circle"), function (n) { return { n: n, y: +n.getAttribute("cy") }; });
    g.on = [].map.call(svg.querySelectorAll(":scope > .sx-chosen:not(.sx-focus-name)"), place)[0]; g.name = svg.querySelector(".sx-focus-name"); g.guide = svg.querySelector(".sx-guide-line"); g.grid = svg.querySelector(".sx-gridlines");
    g.tags = svg.querySelectorAll(".sx-tag"); g.titles = svg.querySelectorAll(".sx-axis-title"); g.numbers = card.querySelectorAll(".sx-statistics strong");
    return g;
  }
  function lines(g, x, y) { if (g.guide) g.guide.setAttribute("d", "M" + g.o.x + " " + y.toFixed(2) + "H" + x.toFixed(2) + "V" + g.o.y); }
  function counts(t, f) {          // the totals, a fraction f of the way from t.from to t.to
    if (!$("sx-n-trials")) return;
    var n = function (k) { return Math.round(t.from[k] + (t.to[k] - t.from[k]) * f); };
    $("sx-n-trials").textContent = V.least(n("trials"), f === 1 && t.to.floor); $("sx-n-backed").textContent = n("backed"); $("sx-n-total").textContent = n("total");
  }
  function frame(g, ms, t) {
    var lift = 1 - Math.pow(1 - ease(ms, 0, 600), 1.45), shade = ease(ms, 60, 580), by = glide(part(ms, 180, LONG - 100)), base = g.o.y;
    g.grid.style.opacity = 0.32 + 0.68 * ease(ms, 0, 340);
    g.dots.forEach(function (p) { p.n.setAttribute("transform", "translate(" + p.x + "," + (base + (p.y - base) * lift).toFixed(2) + ")"); p.n.style.opacity = shade; });
    g.back.forEach(function (p) { p.n.setAttribute("cy", (base + (p.y - base) * lift).toFixed(2)); p.n.style.opacity = shade * p.n.getAttribute("opacity"); });
    if (g.on) {
      var x = g.o.x + (g.on.x - g.o.x) * by, y = base + (g.on.y - base) * by;
      g.on.n.setAttribute("transform", "translate(" + x.toFixed(2) + "," + y.toFixed(2) + ")"); g.on.n.style.opacity = ease(ms, 140, 290);
      lines(g, x, y); g.guide.style.opacity = .78 * ease(ms, 200, 440);
    }
    [].forEach.call(g.tags, function (n) { n.style.opacity = ease(ms, LONG - 275, LONG - 35); });
    if (t) { counts(t, ms >= LONG ? 1 : glide(part(ms, 120, LONG - 192))); [].forEach.call(g.numbers, function (n) { n.style.opacity = 0.48 + 0.52 * ease(ms, 100, 450); }); }
  }
  function clean(g) {
    [g.grid, g.guide, g.on && g.on.n].concat([].slice.call(g.tags), [].slice.call(g.numbers), g.dots.map(function (p) { return p.n; }), g.back.map(function (p) { return p.n; })).forEach(function (n) { if (n) n.style.opacity = ""; });
    g.card.classList.remove("sx-before");
  }
  function clock(ms, wait, step, end) {
    if (run) run();
    var start = 0, me = run = function () { if (run !== me) return; run = null; clearTimeout(late); step(ms); end(); };
    var late = setTimeout(me, wait + ms + 1600);      // a hidden tab draws no frames
    step(0);
    requestAnimationFrame(function tick(now) {
      if (run !== me) return;
      start = start || now; var t = Math.max(0, now - start - wait);
      if (t >= ms || calm.matches) return me();
      step(t); requestAnimationFrame(tick);
    });
  }
  function play(which, wait) {
    var g = graph(which); if (!g) return;
    if (calm.matches) return clean(g);
    var t = which === "home" ? { from: { trials: 0, backed: 0, total: V.stats(S.plot).total }, to: V.stats(S.plot) } : null;
    g.svg.style.opacity = ""; if (t) frame(g, 0, t);
    g.card.classList.remove("sx-before");
    clock(LONG, wait, function (ms) { frame(g, ms, t); }, function () { clean(g); });
  }
  // From one point to another: the highlight slides over with its guides and the totals follow. Nothing else is touched.
  function slide(which, from, t) {
    var g = graph(which); if (!g || !g.on || !from || calm.matches) { if (t) counts(t, 1); return; }
    clock(340, 0, function (ms) {
      var f = 1 - Math.pow(1 - ms / 340, 3), x = from.x + (g.on.x - from.x) * f, y = from.y + (g.on.y - from.y) * f, tag = g.name || g.on.n.querySelector(".sx-tag");
      g.on.n.setAttribute("transform", "translate(" + x.toFixed(2) + "," + y.toFixed(2) + ")"); lines(g, x, y);
      if (tag) tag.style.opacity = ease(ms, 120, 340); if (t) counts(t, f);
    }, function () { clean(g); if (g.name) g.name.style.opacity = ""; });
  }
  function pin(id, byKey) {        // the index's graph: another labeled dot
    if (run) run();
    var from = V.homePoint(S.plot), t = { from: V.stats(S.plot), to: V.stats(id) }; S.plot = id;
    home.querySelector(".sx-scatter").outerHTML = V.homeGraph(id);
    slide("home", from, t);
    if (byKey) focusOn(home.querySelector(".sx-chosen"));
    say(V.dict[id].name + ". " + V.least(t.to.trials, t.to.floor) + " human studies. " + t.to.backed + " of " + t.to.total + " supported outcomes.");
    save();
  }
  function mark(id, byKey) {       // a supplement's graph: another outcome
    if (run) run();
    var from = V.dotPoint(D, V.rowOf(D, S.focus)); S.focus = id;
    $("sx-detail-graph").innerHTML = V.detailGraph(D, V.rowOf(D, id));
    prof.querySelectorAll(".sx-data-row").forEach(function (b) { b.classList.toggle("sx-active", b.dataset.do === "outcome:" + id); });
    slide("profile", from);
    if (byKey) focusOn(prof.querySelector(".sx-chosen"));
    save();
  }
  var live = $("sx-live");
  function say(text) { live.textContent = text; }

  // ---------- one supplement ----------
  function setPart(p) {
    if (S.part === p) return;
    var data = $("sx-data"), strip = $("sx-parts"), past = data.getBoundingClientRect().top < 0;
    S.part = p; var way = press(strip, buttons(strip).findIndex(function (b) { return b.dataset.do === "part:" + p; }));
    if ($("sx-panel").contains(document.activeElement)) focusOn(strip.querySelector('[aria-pressed="true"]'));      // pressed inside what is about to go
    turn($("sx-panel"), function () { $("sx-panel").innerHTML = V.panel(D, S); if (past) data.scrollIntoView({ block: "start", behavior: "instant" }); }, way);
    save();
  }
  // An answer opens up under its question, and folds away again.
  document.addEventListener("click", function (e) {
    var s = e.target.closest(".sx-ui summary"); if (!s) return;
    var d = s.parentNode, open = !d.open || d.classList.contains("sx-folding"), from = d.offsetHeight, a;
    if (calm.matches || !d.animate) return;
    e.preventDefault();
    if (d.fold) d.fold.cancel();
    d.classList.toggle("sx-folding", !open); d.open = true;
    var to = open ? d.offsetHeight : s.offsetHeight + parseFloat(getComputedStyle(d).borderTopWidth);
    a = d.fold = d.animate([{ height: from + "px", overflow: "clip" }, { height: to + "px", overflow: "clip" }], { duration: open ? 300 : 240, easing: EASE });
    a.finished.then(function () { d.fold = null; if (!open) d.open = false; d.classList.remove("sx-folding"); skyMeasure(); }, function () {});
  });

  // ---------- the browser's Back button ----------
  // Every screen and every open sheet is a step: Back closes the sheet, or returns to the screen before, as it was left.
  // state: { sx: "index" or "profile", index: {...}, profile: {...}, y, at, sheet, depth, up: how many steps back to the index }
  var leaving = false, dropping = 0, next = null;
  function here() { return history.state || {}; }
  function now(sheet) { return { sx: S.page, index: pick(S, INDEX), profile: S.page === "profile" ? pick(S, PROFILE) : null, y: window.scrollY, at: at, sheet: sheet || null, depth: here().depth || 0, up: here().up == null ? -1 : here().up }; }
  function url(page, id) { return location.pathname + location.search + (page === "profile" ? "#" + id : ""); }
  var due = 0;
  function save() { clearTimeout(due); due = 0; if (!dropping && !leaving && here().sx === S.page) try { history.replaceState(now(here().sheet), ""); } catch (e) {} }
  function saveSoon() { clearTimeout(due); due = setTimeout(save, 300); }
  function push(state, where) { state.depth = (here().depth || 0) + 1; history.pushState(state, "", where); }
  // A sheet closed on the page takes its own step back. That takes a moment, and whatever is asked for meanwhile waits for it.
  // (On a busy phone the step can be reported later than we are willing to wait: it is still ours, not a visitor going back.)
  var ours = -1;
  function drop() { ours = (here().depth || 0) - 1; dropping = setTimeout(dropped, 800); history.back(); }
  function dropped() { clearTimeout(dropping); dropping = 0; var f = next; next = null; if (f) f(); }
  function ready(f) { if (dropping) next = f; else f(); }
  window.addEventListener("popstate", function (e) {
    var own = ours; ours = -1;
    if (dropping) { var then = next; dropped(); if (!then) save(); return; }
    var s = e.state, quick = !leaving && (e.hasUAVisualTransition || matchMedia("(pointer: coarse)").matches);
    // A swipe back on a phone has already slid the page across; playing ours as well would show the change twice.
    if (s && s.sx && !s.sheet && !sheet.on && !leaving && s.depth === own && s.sx === S.page && (s.sx === "index" || s.profile.id === S.id)) return save();
    leaving = false; clearTimeout(due); settle(); wanted++;
    if (!s || !s.sx) return route(quick);      // the address was changed by hand
    if (sheet.on && !s.sheet) sheet.shut(quick);
    go(s, quick);
  });
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";      // each screen puts back its own place
  window.addEventListener("pagehide", save);

  function go(s, quick) {          // to a screen we have been on
    var same = s.sx === S.page && (s.sx === "index" || s.profile.id === S.id);
    if (same) { if (s.sx === "profile" && (s.profile.focus !== S.focus || s.profile.part !== S.part)) { Object.assign(S, s.profile); drawProfile(); } return sheets(); }
    if (s.sx === "index") { Object.assign(S, s.index); swap("index", { y: s.y, at: s.at, quiet: quick }); return sheets(); }
    load(s.profile.id).then(function (d) { if (here().depth !== s.depth) return; if (s.index) Object.assign(S, s.index); Object.assign(S, s.profile); swap("profile", { d: d, y: s.y, at: s.at, quiet: quick }); sheets(); }, function () { if (here().depth === s.depth) failed(s.profile.id); });
    function sheets() { if (s.sheet && !sheet.on) { settle(); show(s.sheet, quick); } }      // Forward, into a sheet
  }
  function named() { try { return decodeURIComponent(location.hash.replace(/^#(index\/)?/, "")).toLowerCase(); } catch (e) { return ""; } }      // the supplement in the address; a damaged one is none
  function route(quick) {          // from the address alone
    var id = named(), d = V.dict[id], me = wanted;
    if (sheet.on) sheet.shut(quick);
    if (!d || !d.r) { history.replaceState(Object.assign(now(), { sx: "index", profile: null, sheet: null, up: 0, y: 0 }), "", url("index")); if (S.page !== "index") swap("index", { y: 0, quiet: quick }); return Promise.resolve(); }
    return load(id).then(function (doc) { if (me !== wanted) return; enter(doc, ""); history.replaceState(Object.assign(now(), { sx: "profile", profile: pick(S, PROFILE), sheet: null, up: -1, y: 0, depth: here().depth || 0 }), "", url("profile", id)); swap("profile", { d: doc, y: 0, quiet: quick }); }, function () {
      if (me !== wanted) return;
      history.replaceState(Object.assign(now(), { up: S.page === "index" ? 0 : -1 }), "", url(S.page, S.id)); failed(id);      // still where we were, and the address says so
    });
  }
  function enter(d, claim) {        // claim: the outcome it is opened for, or "safety"
    S.id = d.id; S.part = claim === "safety" ? "safety" : "effects"; if (claim === "safety") claim = "";
    S.claim = claim || ""; S.focus = V.firstRow(d, claim).id; }
  // Open a supplement, from the index, a graph, a comparison or a search. Its research is nearly always here already: it is
  // fetched as the finger comes down. If it isn't, what was pressed says so until it is.
  var wanted = 0;                  // counts up whenever something else is asked for: what was on its way before that is dropped
  function open(id, claim, from) {
    var me = ++wanted, slow = setTimeout(function () { if (me === wanted && from) from.classList.add("sx-busy"); }, 250);
    function off() { clearTimeout(slow); if (from) from.classList.remove("sx-busy"); }
    load(id).then(function (d) {
      off(); if (me !== wanted) return;
      ready(function () {
        settle();
        if (S.page === "profile" && S.id === id && !claim) { if (sheet.on) sheet.leave(); return; }
        var over = !!here().sheet, keep = over && info.kind === "goal", up = S.page === "index" ? 0 : here().up; if (!over) save();
        enter(d, claim); if (V.X.plot.indexOf(id) >= 0) S.plot = id;
        var state = { sx: "profile", index: pick(S, INDEX), profile: pick(S, PROFILE), y: 0, at: "", sheet: null, up: up < 0 ? -1 : up + 1 };
        // From a sheet, the supplement takes the sheet's own step; a comparison keeps its step, so that Back returns to it.
        if (over && !keep) { state.depth = here().depth; history.replaceState(state, "", url("profile", id)); } else { if (keep && up >= 0) state.up++; push(state, url("profile", id)); }
        if (sheet.on) sheet.shut();
        swap("profile", { d: d, y: 0 }); say(V.dict[id].name + ". " + d.line);
      });
    }, function () { off(); if (me === wanted) failed(id, claim); });
  }
  function failed(id, claim) { show({ kind: "error", id: id, claim: claim }); }
  function toIndex() {
    if (leaving) return;
    ready(function () {
      settle(); wanted++; var up = here().up;
      if (!(up > 0)) { save(); at = ""; history.replaceState(Object.assign(now(), { sx: "index", profile: null, sheet: null, up: 0, y: 0, at: "" }), "", url("index")); return swap("index", { y: 0 }); }
      save(); leaving = true; setTimeout(function () { leaving = false; }, 1000); history.go(-up);      // a double tap must not go back twice
    });
  }

  // ---------- from one screen to the next: one movement, used for all of them (rank.js) ----------
  // What is leaving fades (130 ms), the page changes while nothing is showing, and what is arriving rises into place
  // (340 ms). The wordmark stays where it is.
  var pending = null;
  function settle() { if (pending) pending(); if (turning) turning(); if (shutting) shutting(); }          // something else is about to happen: finish the change now
  // A second tap on the button that was here must not press what took its place.
  var hushT = 0, hushTo = 0;
  function hush(ms) {
    var till = performance.now() + ms; if (till < hushTo) return;
    hushTo = till; clearTimeout(hushT); body.classList.add("sx-hush");
    hushT = setTimeout(function () { body.classList.remove("sx-hush"); }, ms);
  }
  function swap(to, o) {           // o: { d: the supplement, y: where on the screen, at: what to put the focus on, quiet: no movement }
    settle(); if (run) run();
    var head = document.querySelector(".site-header"), brand = head.querySelector(".brand-mark"), foot = document.querySelector(".site-footer"), acct = document.querySelector(".bm-acct");
    var still = o.quiet || calm.matches || !main.animate || document.hidden, seen = head.getBoundingClientRect().bottom > 24;
    var fades = [main, foot, backBtn, findBtn].filter(Boolean), outs = [], y0 = head.getBoundingClientRect().top;
    root.classList.remove("nav-in", "sx-wait");      // the page's own arrival animation has had its turn
    if (!seen) fades.push(brand);                    // scrolled off the top, it fades in with the rest
    if (acct && !seen) fades.push(acct);
    function change() {
      S.page = to; body.dataset.view = to;
      if (o.d) D = o.d;
      home.hidden = to !== "index"; prof.hidden = to !== "profile"; backBtn.hidden = findBtn.hidden = to !== "profile";
      if (to === "profile") drawProfile(); else { drawHome(); prof.textContent = ""; }
      document.title = to === "profile" ? V.dict[S.id].name + " | Supplement Research Index | Bodymath.io" : TITLE;
      window.scrollTo(0, o.y || 0); skyMeasure();
      var back = o.at && (to === "index" ? home : prof).querySelector('[data-do="' + CSS.escape(o.at) + '"]');
      var land = back || $(to === "index" ? "sx-title" : "sx-name");
      if (!box.open) focusOn(land); else if (box.classList.contains("sx-shutting")) after = function () { return land; };      // nothing behind an open sheet can hold the focus
      at = o.at || "";
    }
    if (still) { change(); if (!o.quiet) hush(700); return; }
    main.inert = true;
    fades.forEach(function (n) { if (n.offsetParent) outs.push(n.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 130, easing: "ease-in", fill: "forwards" })); });
    var timer = 0, finish = pending = function () {
      if (pending !== finish) return;
      pending = null; clearTimeout(timer); main.inert = false;
      change(); hush(700);
      outs.forEach(function (a) { a.cancel(); });
      fades.forEach(function (n) { if (n.offsetParent) n.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "ease-out" }); });
      main.animate([{ transform: "translateY(12px)" }, { transform: "none" }], { duration: 340, easing: EASE });
      var by = y0 - head.getBoundingClientRect().top;
      if (seen && Math.abs(by) > 0.4 && Math.abs(by) < innerHeight) head.animate([{ transform: "translateY(" + by + "px)" }, { transform: "none" }], { duration: 340, easing: EASE });
      if (to === "profile" && !o.y) play("profile", 170);
    };
    // Wait for the fade itself, not for 130 ms to pass: a busy phone starts it late.
    timer = setTimeout(finish, 450);
    Promise.all(outs.map(function (a) { return a.finished; })).then(finish, function () {});
  }

  // ---------- the sheet: it slides up over a blurred page, and down again (rank.js) ----------
  var info = null, after = null;   // what it is showing, and what takes the focus once it is gone (what opened it, unless told)
  var sheet = (function () {
    var me = { on: false, open: open, shut: shut, leave: leave }, going = 0, since = 0;
    function open(still) {
      if (going) finish();
      me.on = true; box.classList.toggle("sx-still", !!still || calm.matches); box.style.translate = "";
      if (innerWidth === root.clientWidth) root.classList.add("sx-locked");      // the page behind stays put (a scroll bar that takes room would make it jump)
      fitKeys(); box.showModal(); if (!still) { since = performance.now(); hush(650); }      // nor a second tap on what opened it press what is in it
    }
    function shut(still) {
      if (!me.on) return;
      me.on = false;
      if (still || calm.matches) return finish();
      box.classList.add("sx-shutting"); going = setTimeout(finish, 240);
    }
    function finish() {
      clearTimeout(going); going = 0; if (box.open) box.close(); box.classList.remove("sx-shutting", "sx-still"); box.style.translate = "";
      if (after) { var n = after(); after = null; focusOn(n); }
      root.classList.remove("sx-locked"); hush(350);      // a second tap on the close button must not press what was under it
    }
    function leave() { if (!me.on) return; wanted++; shut(); if (here().sheet) drop(); }
    box.addEventListener("cancel", function (e) { if (e.target !== box) return; e.preventDefault(); leave(); });      // Escape
    box.addEventListener("close", function () { if (me.on && !box.open) { me.on = false; root.classList.remove("sx-locked"); if (here().sheet) drop(); } });      // closed by the browser itself
    var pressed = false;           // a press that began inside the sheet (selecting a number) and ended outside is not a tap outside
    box.addEventListener("pointerdown", function (e) { pressed = e.target === box && outside(e) && e.timeStamp - since > 500; });      // nor is the second half of a double tap, however late a busy phone gets to it
    box.addEventListener("click", function (e) { if (e.target === box && pressed && outside(e)) leave(); });
    function outside(e) { var r = box.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; }
    // pull it down by its top to close it
    var from = null;
    box.addEventListener("pointerdown", function (e) { var top = e.target.closest(".sx-modal-head"); if (top && !e.button && !e.target.closest("button")) { from = { y: e.clientY, t: e.timeStamp }; try { box.setPointerCapture(e.pointerId); } catch (x) {} } });
    box.addEventListener("pointermove", function (e) { if (from) { from.by = Math.max(0, e.clientY - from.y); box.style.translate = "0 " + from.by + "px"; } });
    function up(e) {
      if (!from) return;
      var by = from.by || 0, quick = by > 24 && by / Math.max(1, e.timeStamp - from.t) > 0.5; from = null;
      if (e.type === "pointerup" && (by > 90 || quick)) return leave();
      box.style.translate = ""; if (by && box.animate && !calm.matches) box.animate([{ translate: "0 " + by + "px" }, { translate: "0 0" }], { duration: 220, easing: EASE });
    }
    box.addEventListener("pointerup", up); box.addEventListener("pointercancel", up);
    return me;
  })();
  // With the keyboard up the sheet stands on top of it, no taller than what is left.
  var vv = window.visualViewport;
  function fitKeys() {
    var zoomed = vv && vv.scale > 1.01, tall = vv && !zoomed ? vv.height : innerHeight, keys = vv && !zoomed ? Math.max(0, innerHeight - vv.height - vv.offsetTop) : 0;
    root.style.setProperty("--sx-keys", keys.toFixed(1) + "px"); root.style.setProperty("--sx-tall", tall.toFixed(1) + "px");
  }
  if (vv) { vv.addEventListener("resize", fitKeys); vv.addEventListener("scroll", fitKeys); }
  window.addEventListener("resize", fitKeys);

  function fillSheet(s) {
    var v = V.sheet(s, S, D);
    box.className = "sx-ui sx-" + s.kind + (v.dark ? " sx-dark-surface" : ""); box.innerHTML = V.sheetHTML(v);
  }
  // s: { kind, id, sub, q }. Over an open sheet, the new one takes its place: the same sheet, with other things in it.
  function ask(s) { wanted++; ready(function () { settle(); var over = !!here().sheet; if (!over) { save(); push(now(s)); } else history.replaceState(now(s), ""); show(s); }); }
  function show(s, still) {
    info = s;
    if (sheet.on) {
      var from = box.offsetHeight; fillSheet(s);
      if (!calm.matches && box.animate) {
        var to = box.offsetHeight; if (Math.abs(to - from) > 2) box.animate([{ height: from + "px" }, { height: to + "px" }], { duration: 300, easing: EASE });
        [].forEach.call(box.children, function (n) { n.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: "ease-out" }); });
      }
      focusOn($("sx-sheet-title")); return;
    }
    if (box.open) box.close();
    fillSheet(s); sheet.open(still);
    if (s.kind === "search") $("sx-pq").focus({ preventScroll: true }); else focusOn($("sx-sheet-title"));
  }
  function setSub(i) {             // Summary, Numbers, Sources
    if ((info.sub || 0) === i) return;
    var from = box.offsetHeight, area = $("sx-read"); info = Object.assign({}, info, { sub: i }); if (here().sheet) history.replaceState(Object.assign({}, here(), { sheet: info }), "");
    turn(area, function () {
      area.innerHTML = V.readPart(V.rowOf(D, info.id), i); box.querySelector(".sx-modal-body").scrollTop = 0;
      var to = box.offsetHeight; if (!calm.matches && Math.abs(to - from) > 2) box.animate([{ height: from + "px" }, { height: to + "px" }], { duration: 300, easing: EASE });
    }, press($("sx-subs"), i));
  }

  // ---------- the header's two buttons on a supplement's screen ----------
  var header = document.querySelector(".site-header");
  function slot(html) { var s = document.createElement("span"); s.className = "sx-ui sx-at"; s.innerHTML = html; header.appendChild(s); return s.firstChild; }
  var backBtn = slot('<button type="button" class="sx-backbtn" data-do="index" aria-label="Back to the index" hidden>' + V.icon("back", 19) + "Index</button>");
  var findBtn = slot('<button type="button" class="sx-iconbtn sx-raised" data-do="search" aria-label="Find a supplement or goal" hidden>' + V.icon("search", 21) + "</button>");
  var mark0 = header.querySelector(".brand-mark"); if (mark0) mark0.setAttribute("aria-label", "bodymath.io, all tools");

  // ---------- pressing things ----------
  document.addEventListener("pointerdown", ahead, { passive: true }); document.addEventListener("focusin", ahead);
  document.addEventListener("pointerover", function (e) { if (e.pointerType === "mouse") ahead(e); }, { passive: true });
  function ahead(e) {              // a supplement about to be opened: its research is on its way before the press ends
    var b = e.target.closest && e.target.closest('[data-do^="open:"], [data-do^="pin:"]'); if (!b) return;
    var id = b.dataset.do.split(":")[1]; if (V.dict[id] && V.dict[id].r) load(id).catch(function () {});
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-do]"); if (!b) return;
    var a = b.dataset.do.split(":"), id = a[1], keys = e.detail === 0; if (!box.contains(b)) at = b.dataset.do;
    switch (a[0]) {
      case "index": return toIndex();
      case "open": return open(id, a[2], b);
      case "pin": return pin(id, keys);
      case "goal": return ask({ kind: "goal", id: id });
      case "pending": return ask({ kind: "pending", id: id });
      case "mode": return setMode(id);
      case "topic": return setTopic(+id);
      case "expand": return setMore(true, keys);
      case "collapse": return setMore(false);
      case "part": return setPart(id);
      case "dot": if (V.nearby(D, V.rowOf(D, id)).length > 1) return ask({ kind: "dots", id: id }); return S.focus === id ? ask({ kind: "read", id: id }) : mark(id, keys);
      case "outcome": if (S.focus !== id) mark(id); return ask({ kind: "read", id: id });
      case "read": return ask({ kind: "read", id: id });
      case "pick": after = function () { return prof.querySelector(".sx-chosen"); }; mark(id); return sheet.leave();
      case "sub": return setSub(+id);
      case "close": return sheet.leave();
      default: return ask({ kind: a[0] });      // the guides, search and all goals
    }
  });
  document.addEventListener("keydown", function (e) {
    if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches("g.sx-sample")) { e.preventDefault(); e.target.dispatchEvent(new MouseEvent("click", { bubbles: true })); return; }
    if (e.key === "Enter" && !e.isComposing && e.target.matches && e.target.matches(".sx-find input") && e.target.value.trim()) {      // the first match
      e.preventDefault(); var first = (e.target.id === "sx-q" ? $("sx-choices") : $("sx-popup")).querySelector("button"); if (first) first.click();
    }
    var strip = e.target.closest && e.target.closest(".sx-tabs, .sx-kinds"), all = strip && buttons(strip), i = all ? all.indexOf(e.target) : -1, n = all && all.length;      // Left, Right, Home and End move along a strip of tabs
    var to = i < 0 ? null : { ArrowRight: i + 1, ArrowLeft: i - 1 + n, Home: 0, End: n - 1 }[e.key];
    if (to != null) { e.preventDefault(); var name = all[to % n].dataset.do; all[to % n].focus(); all[to % n].click(); setTimeout(function () { var again = document.querySelector('[data-do="' + name + '"]'); if (again && document.activeElement !== again) focusOn(again); }, 0); }
  });
  document.addEventListener("input", function (e) {
    if (e.target.id === "sx-q") { S.q = e.target.value; if (turning) turning(); drawChoices(); skyMeasure(); saveSoon(); }
    if (e.target.id === "sx-pq") { info = Object.assign({}, info, { q: e.target.value }); $("sx-popup").innerHTML = V.directory(info.q, info.kind === "search" ? "both" : "onlygoals", 0); }
  });

  // ---------- start ----------
  var TITLE = document.title, s0 = history.state, first = Promise.resolve();
  function shown(f) { if (root.classList.contains("loading")) document.addEventListener("bloom:shown", f, { once: true }); else f(); }
  function there() { if (root.classList.contains("sx-wait")) { root.classList.remove("sx-wait"); if (!root.classList.contains("loading") && !calm.matches && main.animate) { main.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "ease-out" }); main.animate([{ transform: "translateY(12px)" }, { transform: "none" }], { duration: 340, easing: EASE }); } } }
  function set(d) {                // the first screen, when it isn't the index as it comes
    D = d || null; S.page = d ? "profile" : "index"; body.dataset.view = S.page;
    home.hidden = !!d; prof.hidden = !d; backBtn.hidden = findBtn.hidden = !d;
    if (d) { drawProfile(); document.title = V.dict[S.id].name + " | Supplement Research Index | Bodymath.io"; } else drawHome();
  }
  var hashed = named(), target = V.dict[hashed] && V.dict[hashed].r ? hashed : "", start = wanted;
  function atIndex() { history.replaceState(Object.assign(now(), { up: 0, depth: 0, y: 0 }), "", url("index")); }
  // A supplement's file that takes longer than the page's own hold (index.html): the index is shown and works meanwhile. When
  // the file comes, the supplement takes its place, unless the visitor has gone somewhere else by then.
  var late = false, hold = target && setTimeout(function () { late = true; atIndex(); there(); play("home", 0); }, Math.max(0, 5900 - performance.now()));
  function arrive(d) {             // is it still wanted, and is the first screen still to be drawn?
    clearTimeout(hold); if (!late) return true;
    if (start === wanted && S.page === "index") { enter(d, ""); history.replaceState(Object.assign(now(), { sx: "profile", profile: pick(S, PROFILE), up: -1, y: 0 }), "", url("profile", target)); swap("profile", { d: d, y: 0 }); }
    return false;
  }
  if (s0 && s0.sx && (s0.sx === "index" ? !target : s0.profile.id === target)) {      // a reload, or Back from another page: as it was
    Object.assign(S, s0.index); at = s0.at || "";
    if (s0.sx === "index") { set(null); there(); window.scrollTo(0, s0.y || 0); if (s0.sheet) show(s0.sheet, true); }
    else first = load(target).then(function (d) { if (!arrive(d)) return; Object.assign(S, s0.profile); set(d); there(); window.scrollTo(0, s0.y || 0); if (s0.sheet) show(s0.sheet, true); });
  } else if (target) {             // opened on one supplement's address
    first = load(target).then(function (d) {
      if (!arrive(d)) return;
      enter(d, ""); if (V.X.plot.indexOf(target) >= 0) S.plot = target;
      set(d); history.replaceState(Object.assign(now(), { up: -1, depth: 0 }), "", url("profile", target));
      var card = prof.querySelector(".sx-rank-card"); if (!calm.matches) card.classList.add("sx-before");
      there(); shown(function () { play("profile", 250); });
    });
  } else {                         // the index: its graph draws itself in once the page is there, or as the card arrives from the home page
    if ($("sx-q").value) { S.q = $("sx-q").value; drawChoices(); }      // typed before this script was here
    atIndex(); there();
    if (root.classList.contains("loading")) shown(function () { play("home", 250); });
    else play("home", root.classList.contains("nav-in") ? 700 : 520);
  }
  first.catch(function () {
    clearTimeout(hold); if (start !== wanted) return;
    if (!late) { S.page = "index"; set(null); atIndex(); there(); }
    if (target) failed(target);
  });
  var idle = window.requestIdleCallback || function (f) { setTimeout(f, 400); };
  idle(function () { V.X.list.slice(0, V.X.first).forEach(function (d) { if (d.r) load(d.id).catch(function () {}); }); });
  window.sxReady = first;
})();

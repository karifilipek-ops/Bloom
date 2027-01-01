// Home <-> calculator page change ("Option A"; loaded in the <head> of the home page and the calculators).
//
// Tapping a tile: the home page's chooser panel becomes one continuous rounded surface that rises and turns into the
// calculator's first panel, the wordmark shrinks and travels up into the calculator's header, the tagline recedes,
// the tile's icon floats free and settles above the title, and the calculator's own controls appear inside the
// rising surface. Back to a tile you can see, the same clock runs the other way. The motion math is BMOptionA below
// (one state function, sampled once into keyframes); everything moves on the browser's own page transition, using the
// boxes the browser measured for both pages, so scroll, toolbars and the float are all accounted for.
//
// The pixel icon on the tile you tap lifts off and becomes the icon above the calculator's title; going back to
// a tile you can see, it returns the same way. It rides the browser's own page transition (day.css, "bm-icon"):
// the page being left names the artwork that is leaving, so the next page knows exactly where it was.
//
// Into a calculator, the header's real icon does the flying: it starts where the tile's artwork was and travels
// to its own place on one clock, with the float it will keep doing forever already mixed into the journey. So
// there is no hand-over between a "flight" and a "float": it is one movement that never stops. Back to a tile,
// the picture of the header icon glides down to the tile (the browser carries it across).
//
// Links, history and the pages themselves are untouched; without a visible pair, browser support or motion
// allowed, nothing here runs and navigation is exactly as before. It lives in the <head> because the arriving
// page has to be ready before its very first frame, and a script further down can load a moment too late.
(function () {
  window.bmHandoff = true;
  var root = document.documentElement, NAME = "bm-icon", KEY = "bmIcon", GROUP = "::view-transition-group(" + NAME + ")";
  var still = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var store = { get: function (k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
                set: function (k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} },
                del: function (k) { try { sessionStorage.removeItem(k); } catch (e) {} } };
  // Option A motion math (Bodymath-A, approved): times are ms from one origin, boxes are {left,top,width,height}.
  var BMOptionA = (function () {
    var duration = 1000, tau = 2 * Math.PI / 3200;
    function clamp(x) { return Math.max(0, Math.min(1, x)); }
    function smooth(x) { x = clamp(x); return x * x * x * (10 + x * (-15 + 6 * x)); }
    function state(ms, back) {
      var t = back ? 1 - clamp(ms / duration) : clamp(ms / duration);
      var e = function (a, b) { return smooth((t - a) / (b - a)); };
      return { surface: e(0, .83), brand: e(.02, .90), flight: e(0, .89), tag: 1 - e(.02, .55), grid: 1 - e(.10, .46), fields: e(.38, .73),
        nav: e(.70, .92), heading: e(.33, .77) * e(.64, .93), wave: e(.56, 1) };
    }
    function mix(a, b, p) { return a + (b - a) * p; }
    function box(a, b, p) { return { left: mix(a.left, b.left, p), top: mix(a.top, b.top, p), width: mix(a.width, b.width, p), height: mix(a.height, b.height, p) }; }
    function pose(tile, header, ms, back, arc) {
      var s = state(ms, back), v = s.flight;
      var bob = back ? 0 : -3 * Math.sin((ms - duration) * tau) * s.wave;   // back starts from the captured float: never add it twice
      var qx = 1 - (1 - v) * (1 - v);                   // sideways early, then a mostly vertical finish (the original path); back runs the same path in reverse
      return { x: mix(tile.left + tile.width / 2, header.left + header.width / 2, qx),
        y: mix(tile.top + tile.height / 2, header.top + header.height / 2, v) + bob, scale: mix(tile.width / header.width, 1, v) };
    }
    function plan(o) {
      var rows = [], back = !!o.back, i;
      for (i = 0; i <= 120; i++) {
        var offset = i / 120, ms = offset * duration, s = state(ms, back), r = s;
        r.offset = offset; r.ms = ms; r.icon = pose(o.tile, o.header, ms, back, o.arc); r.mark = box(o.homeMark, o.calcMark, s.brand); r.panel = box(o.homePanel, o.calcPanel, s.surface);
        rows.push(r);
      }
      if (isFinite(o.titleTop)) {                       // the title shows only once the icon has cleared its letters (same rule both ways)
        var order = back ? rows.slice().reverse() : rows, last = -1;
        order.forEach(function (r, k) { if (r.icon.y + o.header.height * r.icon.scale / 2 > o.titleTop - 1) last = k; });
        if (last >= 119) throw Error("icon never clears the title");
        if (last >= 0) order.forEach(function (r, k) { r.heading *= smooth((k - last) / Math.min(18, 120 - last)); });
      }
      return rows;
    }
    return { duration: duration, smooth: smooth, state: state, pose: pose, plan: plan };
  })();
  var M = BMOptionA;

  // Is this page the far end of an Option A trip? Decided here, in the <head>, before the page's own scripts run, so
  // they can skip what the trip replaces (the subtitle typing on a calculator, the stats intro on the way home).
  var TRIP = null;
  (function () {
    var st = null; try { st = JSON.parse(store.get(KEY) || "null"); } catch (e) {}
    if (!st || still || !st.a || !("onpagereveal" in window) || !document.startViewTransition || Date.now() - st.t > 20000) return;
    var here = norm(location.pathname);
    if (st.dir === "in" && here === st.path) TRIP = "in";
    else if (st.dir === "back" && here === "/") TRIP = "back";
    if (TRIP) { root.classList.add("bm-a", "bm-a-" + TRIP); root.classList.remove("nav-in", "from-home"); }   // the trip replaces the usual step-by-step entrance
    if (TRIP === "back" && st.k) root.classList.add("bm-a-" + st.k);   // back from a Coming soon page (sri) or the Supplement Research Index (sx): their wordmarks are a different size (tile.css)
  })();
  function endTrip() { clearStartMark(); root.classList.remove("bm-a", "bm-a-in", "bm-a-back", "bm-a-sri", "bm-a-sx"); TRIP = null; }

  function home() { return document.querySelector("main.home > .panel"); }
  // "Where Do You Rank?" has a dark card with an example under its title: one more line of its header.
  // On one of its results there is none of that. The What If panel, which stands about where the home page's own panel
  // does, becomes the surface: the panel of tests at the top would have to cross the whole home page to get there.
  // The Supplement Research Index is built the same way: icon, title, line and its graph's card, and the box under it (the
  // directory) is the surface. On one supplement the graph's card is the header piece and the box of results is the surface. While it is still opening an address, there is nothing to carry.
  function sx() { return document.querySelector("body.sx"); }
  function sxOn(sel) { return [].filter.call(document.querySelectorAll("body.sx main " + sel), function (n) { return n.offsetParent; })[0] || null; }
  function head() {
    if (sx()) return root.classList.contains("sx-wait") ? null : sxOn(".sx-titleblock > img") || sxOn(".sx-rank-card");
    var h = document.querySelector("body.clean main.wrap > header.hero.sm > img.px") || document.querySelector("main.wrap > .tracker > .pf-box");
    return h && !h.offsetParent && document.querySelector(".rk-if") || h;
  }
  function drifts(h) { return !h.matches(".rk-if, .pf-box, .sx-rank-card"); }      // an icon floats; a card doesn't
  // The Trending Weight Tracker signed out: its first card is the surface, on the way home from either of its screens (the
  // example, or weigh-ins kept on this device). On the way in only the example is sure to be there: everyone else gets another screen
  // there (a member's Weight tab, weigh-ins kept on this device, an app's browser with its sign-in box first), drawn once
  // sign-in is known, so home must not cut itself into pieces for it. weight-tracker.js asks the same question before it
  // draws the example ahead of sign-in: one rule, here.
  var TRACKER = "/trending-weight-tracker";
  window.BMTrackerExample = function () {
    if (!window.BM_ACCOUNTS_ON || root.classList.contains("mb-on")) return false;
    var ua = navigator.userAgent || "";
    if (/Instagram|FBAN|FBAV|FB_IAB|FBIOS|FB4A|TikTok|musical_ly|Bytedance|trill_|Snapchat|LinkedInApp|Pinterest|Barcelona|; wv\)/i.test(ua) || /\bLine\//.test(ua) ||
      (/iPhone|iPad|iPod/.test(ua) && /AppleWebKit/.test(ua) && !/Safari\//.test(ua))) return false;      // auth.js's IN_APP
    try {
      if (sessionStorage.getItem("bm.wtLocal") === "1" || sessionStorage.getItem("bm.oauth") || sessionStorage.getItem("bm.mbShell")) return false;
      if ((JSON.parse(localStorage.getItem("bm.weighins") || "[]") || []).length) return false;
      for (var i = 0; i < localStorage.length; i++) if (/^sb-.+-auth-token$/.test(localStorage.key(i))) return false;
    } catch (e) { return false; }
    return true;
  };
  // The Coming soon pages (not calculators) take the same trip: their picture is the header art,
  // the headline and paragraph the title and description, and the charts and button ride in on the surface.
  function sriHead() { return document.querySelector("main[data-sri-page] #construction"); }
  // The sky moves with the icon (sky.js): tell it when this page actually appeared, whether or not it has loaded yet.
  function now() { return document.timeline && document.timeline.currentTime != null ? document.timeline.currentTime : performance.now(); }   // the page's animation clock
  function sky(move) { window.bmSkyStart = { move: move, t0: now() }; if (window.bmSkyGo) window.bmSkyGo(move, window.bmSkyStart.t0); }
  function skyGo() { sky(true); }
  function norm(p) { return (p || "").replace(/index\.html$/, "").replace(/\/+$/, "") || "/"; }
  function seen(el) {                                    // is its middle on screen right now?
    var r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    return r.width > 0 && r.height > 0 && x >= 0 && y >= 0 && x <= window.innerWidth && y <= window.innerHeight;
  }
  function tileFor(path) {                               // by address: a calculator's tile or a Coming soon row
    var t = null;
    [].forEach.call(document.querySelectorAll("main.home > .panel a[href]"), function (a) { if (!t && !a.hidden && norm(a.pathname) === path) t = a; });
    return t;
  }
  function unname() { var h = head(); if (h) h.style.viewTransitionName = ""; }

  // A tile can carry more art than the header's icon. Only the listed parts (in the file's own pixels) lift off;
  // the rest leaves with the tile. `ar` is the header artwork's width / height, so the part that flies always has the
  // header's shape and is never stretched. Entry shape: "file.png": { size: [w, h], ar: w / h, head: "header.png",
  // parts: [[x, y, w, h]] }. None today: every tile shows the same icon file as its calculator's header.
  var CROPS = {};
  function cropOf(img) { return CROPS[(img.getAttribute("src") || "").split("/").pop().split("?")[0]]; }
  var prepped = null;                                    // the tile set up for a flight: { img, part }
  function unprep() {
    if (!prepped) return;
    prepped.img.style.viewTransitionName = ""; prepped.img.style.clipPath = "";
    if (prepped.part) prepped.part.remove();
    prepped = null;
  }
  // Names the artwork on a tile that takes part in the flight and returns it: the picture itself, or for a
  // tile listed above a box holding just the parts that fly (those parts are cut out of the picture meanwhile,
  // so nothing is ever on screen twice).
  function prep(tile) {
    unprep();
    var img = tile.querySelector("img.ic");
    if (!img || !img.complete || !img.naturalWidth) return null;
    var crop = cropOf(img);
    prepped = { img: img, part: null };
    if (!crop || crop.size[0] !== img.naturalWidth || crop.size[1] !== img.naturalHeight) { img.style.viewTransitionName = NAME; return img; }
    var iw = img.offsetWidth, ih = img.offsetHeight, kx = iw / crop.size[0], ky = ih / crop.size[1];
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    crop.parts.forEach(function (p) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0] + p[2]); y1 = Math.max(y1, p[1] + p[3]); });
    // a box of the header art's shape over the parts: same area, same centre line, same bottom edge
    var bw = (x1 - x0) * kx, bh = (y1 - y0) * ky, w = Math.sqrt(bw * bh * crop.ar), h = w / crop.ar;
    var left = img.offsetLeft + x0 * kx + bw / 2 - w / 2, top = img.offsetTop + y1 * ky - h;
    var cs = getComputedStyle(img), part = document.createElement("span");
    part.setAttribute("aria-hidden", "true");
    part.style.cssText = "position:absolute;display:block;pointer-events:none;left:" + left + "px;top:" + top + "px;width:" + w + "px;height:" + h + "px;opacity:" + cs.opacity;
    var poly = ["0 0", "100% 0", "100% 100%", "0 100%", "0 0"];
    crop.parts.forEach(function (p) {
      var bit = document.createElement("span");
      bit.style.cssText = "position:absolute;display:block;left:" + (img.offsetLeft + p[0] * kx - left) + "px;top:" + (img.offsetTop + p[1] * ky - top) + "px;width:" + p[2] * kx + "px;height:" + p[3] * ky + "px;" +
        "background:url('" + (img.currentSrc || img.src) + "') " + -p[0] * kx + "px " + -p[1] * ky + "px / " + iw + "px " + ih + "px no-repeat;image-rendering:" + cs.imageRendering;
      part.appendChild(bit);
      // the hole is a touch bigger than the part (1.4 of the file's pixels, less than the gap to anything beside it), so no soft edge of it is left behind
      var a = Math.max(0, (p[0] - 1.4) / crop.size[0] * 100), b = Math.max(0, (p[1] - 1.4) / crop.size[1] * 100), c = Math.min(100, (p[0] + p[2] + 1.4) / crop.size[0] * 100), d = Math.min(100, (p[1] + p[3] + 1.4) / crop.size[1] * 100);
      poly.push(a + "% " + b + "%", c + "% " + b + "%", c + "% " + d + "%", a + "% " + d + "%", a + "% " + b + "%", "0 0");
    });
    img.style.clipPath = "polygon(evenodd, " + poly.join(", ") + ")";
    tile.appendChild(part);
    part.style.viewTransitionName = NAME;
    prepped.part = part;
    return part;
  }
  window.addEventListener("load", function () {          // home: have those two header pictures ready before they are needed
    var h = home();
    if (h) setTimeout(function () { [].forEach.call(h.querySelectorAll("img.ic"), function (img) { var c = cropOf(img); if (c) new Image().src = img.src.replace(/[^/]+$/, c.head); }); }, 600);
  });

  // The tracker's card has its own night colour, edge and lip, not the calculators' panel: the surface turns into it on the way.
  // While its chart grows with the scroll (.wt-grows, weight-tracker.css) the card itself is see-through and two pieces draw
  // it: the body (its ::before) and the foot, which has the lip. `more` is how far the foot has slid out below the card's box.
  function cardLook(h) {
    if (!h.matches(".pf-box")) return null;
    var foot = h.matches(".wt-grows") && h.querySelector(".wt-foot"), ride = h.classList.contains("wt-ride");
    h.classList.remove("wt-ride");                       // (the foot as it is at rest)
    var c = getComputedStyle(h, foot ? "::before" : null), s = getComputedStyle(foot || h).boxShadow.match(/^(rgba?\([^)]*\)) 0px ([\d.]+)px/);
    var look = { bg: c.backgroundColor, edge: c.borderTopColor, w: parseFloat(c.borderTopWidth), r: parseFloat(c.borderTopLeftRadius), lip: s ? s[1] : "transparent", drop: s ? +s[2] : 0,
      more: foot ? Math.max(0, foot.getBoundingClientRect().bottom - h.getBoundingClientRect().bottom) : 0 };
    if (ride) h.classList.add("wt-ride");
    return look;
  }

  // ----- naming the pieces that move (both pages, both directions) -----
  // Each piece gets its own capture: the panel (only its rounded shell: everything inside is captured separately),
  // the panel's contents, the wordmark, the tagline, the calculator's title lines and its first panel's
  // contents. All of them carry the class "bma" so day.css can switch off the browser's own fades for them.
  var named = [];
  function nm(el, name) { if (!el) return; el.style.viewTransitionName = name; el.style.viewTransitionClass = "bma"; named.push(el); }
  function unnameAll() { named.forEach(function (el) { el.style.viewTransitionName = ""; el.style.viewTransitionClass = ""; }); named = [];
    var c = document.querySelector(".wt-ride"); if (c) c.classList.remove("wt-ride", "wt-bare"); }
  // The star and text float inside a stationary h1. Measure their shared offset at capture.
  function homeFloatY() {
    var word = document.querySelector("main.home > .brand > h1 > span");
    if (!word) return 0;
    try {
      var tx = getComputedStyle(word).transform;
      return tx && tx !== "none" ? new DOMMatrixReadOnly(tx).m42 : 0;
    } catch (e) { return 0; }
  }
  // The old cross-document bitmap can have different glyph hinting. Start with
  // the same SVG and text, painted at the outgoing size inside the LIVE mark.
  // This decorative, inert layer never replaces the heading or the home link.
  var startMark = null, markFX = [];
  function clearStartMark() {
    markFX.forEach(function (a) { a.cancel(); });
    markFX.length = 0;
    if (startMark) startMark.remove();
    startMark = null;
  }
  function addStartMark() {
    clearStartMark();
    var mark = document.querySelector(TRIP === "back" ? "main.home > .brand > h1" : ".site-header .brand-mark, main[data-sri-page] .wordmark");
    if (!mark || !mark.animate || mark.children.length !== 2 ||
        !mark.children[0].matches("svg, span.star:has(> svg:only-child)") || !mark.children[1].matches("span") ||
        mark.querySelector("[id]") || !window.CSS || !CSS.supports("scale", "1 1")) return;
    var temp = document.createElement("i");
    temp.className = "bm-source";
    temp.setAttribute("aria-hidden", "true");
    temp.setAttribute("inert", "");
    [].forEach.call(mark.children, function (c) { temp.appendChild(c.cloneNode(true)); });
    startMark = mark.appendChild(temp);
  }
  function homeParts() {
    var p = document.querySelector("main.home > .panel");
    if (!p) return false;
    nm(p, "bm-surface");
    [].forEach.call(p.children, function (c, i) { nm(c, "bm-g" + i); });
    nm(document.querySelector("main.home > .brand > p"), "bm-tag");
    nm(document.querySelector("main.home > .brand > .home-crest"), "bm-crest");
    nm(document.querySelector("main.home > .brand > h1"), "brand");
    return true;
  }
  function sxParts(h, iconName) {
    var sf = sxOn("#sx-dir") || sxOn("#sx-data");
    if (!sf || !h) return false;
    nm(h, iconName); nm(sf, "bm-surface");
    [].filter.call(sf.children, function (c) { return c.offsetParent; }).forEach(function (c, i) { nm(c, "bm-f" + i); });
    if (h.matches("img")) { nm(sxOn(".sx-titleblock > h1"), "bm-title"); nm(sxOn(".sx-titleblock > p"), "bm-lede"); nm(sxOn(".sx-rank-card"), "bm-lede2"); }
    else nm(sxOn(".sx-profile-intro"), "bm-title");
    nm(document.querySelector(".site-header .brand-mark"), "brand");
    return true;
  }
  // how that surface looks at rest, so the moving one ends (or starts) exactly like it
  function shell() {
    var sf = sxOn("#sx-dir") || sxOn("#sx-data"); if (!sf) return null;
    var c = getComputedStyle(sf), b = /^(rgba?\([^)]*\)) \S+ (\S+)/.exec(c.boxShadow) || [0, c.borderTopColor, "0px"];
    return { one: sf.id === "sx-data" ? 1 : 0, r: parseFloat(c.borderTopLeftRadius) || 0, bg: c.backgroundColor, bd: c.borderTopColor, lip: b[1], y: parseFloat(b[2]) || 0 };
  }
  function calcParts(h, iconName) {
    if (sx()) return sxParts(h, iconName);
    if (h && h.matches(".pf-box")) {
      nm(h, "bm-surface"); if (h.matches(".wt-grows")) h.style.setProperty("--wt-more", cardLook(h).more + "px"); h.classList.add("wt-ride"); h.classList.toggle("wt-bare", !h.querySelector(".sky-pane"));      // wt-bare: no stars yet, they fade in after. The surface draws the edge and lip now (weight-tracker.css)
      [].forEach.call(h.children, function (c, i) { if (c.offsetParent) nm(c, "bm-f" + i); });
      nm(document.querySelector(".tracker > .wt-head > img"), "bm-hicon");
      nm(document.querySelector(".tracker > .wt-head > h1"), "bm-title");
      nm(document.querySelector(".tracker > .wt-head > p"), "bm-lede");
      nm(document.querySelector(".tracker > .wt-where"), "bm-lede2");
      nm(document.querySelector(".site-header .brand-mark"), "brand");
      nm(document.querySelector(".site-header .nav"), "navtab");
      return true;
    }
    var sec = [].filter.call(document.querySelectorAll("body.clean main.wrap > form.calc.split > .calc-sec"), function (s) { return s.offsetParent; })[0];
    if (!sec || !h) return false;
    if (h.matches(".rk-if")) sec = h; else nm(h, iconName);
    nm(sec, "bm-surface");
    [].forEach.call(sec.children, function (c, i) { if (c.offsetParent) nm(c, "bm-f" + i); });
    nm(document.querySelector("body.clean main.wrap > .hero.sm > h1"), "bm-title");
    nm(document.querySelector("body.clean main.wrap > .lede"), "bm-lede");
    nm(document.querySelector("body.clean main.wrap > :is(.lede-sub, .rk-eg)"), "bm-lede2");
    nm(document.querySelector(".site-header .brand-mark"), "brand");
    nm(document.querySelector(".site-header .nav"), "navtab");
    return true;
  }
  function sriParts(h) {
    var sf = document.querySelector("main[data-sri-page] .sri-surface");
    if (!sf || !h) return false;
    nm(h, "bm-hicon");
    nm(sf, "bm-surface");
    [].forEach.call(sf.children, function (c, i) { nm(c, "bm-f" + i); });
    nm(document.querySelector("main[data-sri-page] #name"), "bm-title");
    nm(document.querySelector("main[data-sri-page] .pitch"), "bm-lede");
    nm(document.querySelector("main[data-sri-page] .wordmark"), "brand");
    return true;
  }

  // ----- leaving -----
  var lastLink = null;
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]");
    lastLink = a && a.origin === location.origin && a.target !== "_blank" && !a.hasAttribute("download") && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button)
      ? { path: norm(a.pathname), t: Date.now() } : null;
  }, true);
  window.addEventListener("pageswap", function (e) {
    clearStartMark(); unprep(); unname(); unnameAll();
    if (!e.viewTransition || still) return;
    // a second tap can cancel this navigation; that is not an error worth reporting
    try { [e.viewTransition.ready, e.viewTransition.finished].forEach(function (p) { if (p && p.catch) p.catch(function () {}); }); } catch (err) {}
    var to = null;                                       // where this navigation is going (links, Back and Forward alike)
    try { if (e.activation && e.activation.entry && e.activation.entry.url) to = norm(new URL(e.activation.entry.url).pathname); } catch (err) {}
    if (to === null && lastLink && Date.now() - lastLink.t < 30000) to = lastLink.path;
    var el = null, h = head(), r, rec;
    if (home()) {
      var tile = to && !(to === TRACKER && !window.BMTrackerExample()) && tileFor(to);
      if (tile && seen(tile.querySelector("img.ic") || tile)) el = tile.querySelector("img.ic") || tile;   // the tile's icon stays on its tile, leaving with the grid
      if (el) {
        r = el.getBoundingClientRect();
        rec = { dir: "in", path: to, t: Date.now(), floatY: homeFloatY(), r: [r.left, r.top, r.width, r.height], a: homeParts() ? 1 : 0 };
        store.set(KEY, JSON.stringify(rec));
        store.set("bmHomeTrip", JSON.stringify({ path: to, y: window.scrollY || 0, t: Date.now() }));   // for the way back
      }
    } else if (h && (to === null || to === "/") && seen(h)) {
      r = h.getBoundingClientRect();
      var ht = null; try { ht = JSON.parse(store.get("bmHomeTrip") || "null"); } catch (err) {}
      var here = norm(location.pathname), okTrip = ht && ht.path === here && Date.now() - ht.t < 6 * 3600 * 1000;
      var a = calcParts(h, "bm-hicon");
      store.set(KEY, JSON.stringify({ dir: "back", path: here, k: sx() ? "sx" : undefined, s: sx() ? shell() : undefined, t: Date.now(), r: [r.left, r.top, r.width, r.height], a: a ? 1 : 0,
        y: okTrip ? ht.y : null, card: cardLook(h) }));
    } else if (!h && (h = sriHead()) && (to === null || to === "/") && seen(h)) {
      r = h.getBoundingClientRect();
      var hs = null; try { hs = JSON.parse(store.get("bmHomeTrip") || "null"); } catch (err) {}
      var sp = norm(location.pathname), okSri = hs && hs.path === sp && Date.now() - hs.t < 6 * 3600 * 1000;
      store.set(KEY, JSON.stringify({ dir: "back", path: sp, k: "sri", t: Date.now(), r: [r.left, r.top, r.width, r.height], a: sriParts(h) ? 1 : 0,
        y: okSri ? hs.y : null }));
    }
  });

  // ----- the two curves -----
  var T = 1050, AMP = 3, PERIOD = 3200;                  // the lift takes 1050ms; the float is 3px either way, every 3.2s
  // Lift: a gentle start, a long glide, a very long slow-down (about 90% of the way at 70% of the time), with
  // speed and acceleration both zero at each end.
  function liftProgress(u) {
    u = Math.max(0, Math.min(1, u));
    var q = u + .28 * u * (1 - u);
    return q * q * q * (10 + q * (-15 + 6 * q));
  }
  // The float: one sine wave on the lift's clock. It is zero and heading up at the moment the lift ends, and its
  // share grows with the lift's progress, so the icon is already floating as it arrives.
  function floatAt(ms, share) { return -AMP * share * Math.sin(2 * Math.PI * (ms - T) / PERIOD); }
  // Back to a tile: S and D are the centre and width of the tile artwork and the header artwork; the path moves
  // inward early and finishes vertically ("Glide"), run from the header end to the tile end.
  function glide(S, D, t) {
    t = Math.max(0, Math.min(1, t));
    var u = t * t * (3 - 2 * t), q = 1 - (1 - u) * (1 - u);
    return { x: S.x + (D.x - S.x) * q, y: S.y + (D.y - S.y) * u, width: S.width + (D.width - S.width) * u };
  }
  function groupBox(name) {                              // where the browser has a piece of the page transition, in its own coordinates
    var cs = getComputedStyle(root, "::view-transition-group(" + name + ")"), m = null, w = parseFloat(cs.width), h = parseFloat(cs.height);
    try { if (cs.transform && cs.transform !== "none") m = new DOMMatrixReadOnly(cs.transform); } catch (e) {}
    return m && w > 0 && h > 0 ? { x: m.e + w / 2, y: m.f + h / 2, width: w, height: h, left: m.e, top: m.f } : null;
  }
  function rectBox(r, dx, dy) { return { x: r[0] + r[2] / 2 + dx, y: r[1] + r[3] / 2 + dy, width: r[2], height: r[3] }; }

  // ----- back to the tile: the browser carries the header icon's picture, on the Glide curve, in 480ms -----
  function flyBack(el, st) {
    // The browser already knows both ends, in its own coordinates: the page being left (the start of its own
    // animation) and this page (what is left once that animation is taken away). Use those, so scroll, the
    // float and phone toolbars are all accounted for.
    var ua = null, from, to;
    try { ua = document.getAnimations().filter(function (a) { return a.effect && a.effect.pseudoElement === GROUP; })[0]; } catch (e) {}
    from = groupBox(NAME);
    if (ua && from) { ua.cancel(); to = groupBox(NAME); }
    else {                                               // no handle on the browser's animation: measure the pages instead
      var r = el.getBoundingClientRect(), old = st.r, dx = 0, dy = 0;
      if (!old) return;
      if (from) { dx = from.x - (old[0] + old[2] / 2); dy = from.y - (old[1] + old[3] / 2); }
      from = rectBox(old, dx, dy); to = rectBox([r.left, r.top, r.width, r.height], dx, dy);
    }
    if (!from || !to) return;
    var S = to, D = from, ar = D.height / D.width, N = 48, frames = [];
    for (var i = 0; i <= N; i++) {
      var f = glide(S, D, 1 - i / N), w = f.width, h = w * ar;   // the same curve, time run from 1 to 0
      frames.push({ transform: "translate(" + (f.x - w / 2).toFixed(2) + "px, " + (f.y - h / 2).toFixed(2) + "px)", width: w.toFixed(2) + "px", height: h.toFixed(2) + "px", easing: "linear" });
    }
    root.animate(frames, { pseudoElement: GROUP, duration: 480, easing: "linear", fill: "both" });
  }

  // ----- the float -----
  // One endless sine wave on the header icon (3px up, 3px down, every 3.2s), paused while it is out of sight.
  // `at` is the moment (on the page's animation clock) the wave passes through zero heading up. With `ramp`, the
  // wave grows in over the 1050ms before that, the same way it does during a lift; a lift mixes that part into
  // its own travel instead.
  var wave = null, watched = false;
  function startFloat(h, at, ramp) {
    if (still || !h || !h.animate || !drifts(h)) return;
    if (wave) { try { wave.cancel(); } catch (e) {} wave = null; }
    var frames = [], k;
    for (k = 0; k <= 64; k++) frames.push({ transform: "translateY(" + (-AMP * Math.sin(2 * Math.PI * k / 64)).toFixed(3) + "px)", easing: "linear" });
    wave = h.animate(frames, { duration: PERIOD, iterations: Infinity, easing: "linear" });
    wave.startTime = at;                                 // before `at` it has no effect at all
    if (ramp) {
      for (frames = [], k = 0; k <= 42; k++) frames.push({ transform: "translateY(" + floatAt(T * k / 42, liftProgress(k / 42)).toFixed(3) + "px)", easing: "linear" });
      h.animate(frames, { duration: T, easing: "linear" }).startTime = at - T;
    }
    root.classList.add("icon-float");
    if (watched) return;
    watched = true;
    // paused and picked up again exactly where it was (play() would jump a wave that has not begun yet to its start)
    var seenNow = true, held = null, rest = function () {
      if (!wave) return;
      var on = seenNow && !document.hidden;
      if (!on && held === null && wave.playState === "running") { held = wave.currentTime; wave.pause(); }
      else if (on && held !== null) { wave.startTime = now() - held; held = null; }
    };
    if (window.IntersectionObserver) new IntersectionObserver(function (es) { seenNow = es[es.length - 1].isIntersecting; rest(); }).observe(h);
    document.addEventListener("visibilitychange", rest);
  }
  function floatSoon() {                                 // no lift: the wave grows in as the icon makes its usual entrance
    var h = head();
    if (!h || still) return;
    if (root.classList.contains("loading")) document.addEventListener("bloom:shown", function () { startFloat(h, now() + T, true); }, { once: true });
    else startFloat(h, now() + (root.classList.contains("nav-in") ? 440 : 0) + T, true);   // (arriving from another page its entrance starts at 440ms: day.css)
  }

  // ----- into a calculator: the header's real icon lifts off from where the tile's artwork was -----
  function startOfLift(st) {
    // The tile artwork's place, in this page's coordinates. The browser holds it in the transition's own
    // coordinates; this page's content layer is known in both, which gives the difference (phone toolbars).
    var g = groupBox(NAME), m = document.querySelector("main"), mg = m && m.style.viewTransitionName ? groupBox(m.style.viewTransitionName) : null;
    if (g && mg) {
      var r = m.getBoundingClientRect(), dx = mg.left - r.left, dy = mg.top - r.top, b = { x: g.x - dx, y: g.y - dy, width: g.width, height: g.height };
      if (Math.abs(dx) < 300 && Math.abs(dy) < 300 && (!st.r || (Math.abs(b.x - (st.r[0] + st.r[2] / 2)) < 160 && Math.abs(b.y - (st.r[1] + st.r[3] / 2)) < 160))) return b;
    }
    return st.r ? rectBox(st.r, 0, 0) : null;            // otherwise where the last page measured it
  }
  function lift(h, st) {
    var S = startOfLift(st), r = h.getBoundingClientRect();   // the icon's own place: nothing is moving it yet
    if (!S || !r.width || !r.height) return false;
    var D = { x: r.left + r.width / 2, y: r.top + r.height / 2, width: r.width }, t0 = now(), N = 84, frames = [], clear = 0;
    // the title sits right under the icon's place: it should not show until the icon has passed above its letters
    var h1 = h.parentNode.querySelector("h1"), titleTop = h1 ? r.top + (h1.offsetTop - h.offsetTop) + 4 : Infinity;
    for (var i = 0; i <= N; i++) {
      var ms = T * i / N, p = liftProgress(i / N), qx = 1 - (1 - p) * (1 - p);   // sideways first, straight up to finish: the same gentle curve as before
      var x = (S.x - D.x) * (1 - qx), y = (S.y - D.y) * (1 - p) + floatAt(ms, p), k = (S.width + (D.width - S.width) * p) / D.width;
      frames.push({ translate: x.toFixed(2) + "px " + y.toFixed(2) + "px", scale: k.toFixed(4), easing: "linear" });
      if (D.y + y + r.height * k / 2 > titleTop) clear = ms;
    }
    root.style.setProperty("--icon-clear", Math.round(Math.max(320, Math.min(900, clear))) + "ms");   // day.css times the title and description from this
    root.classList.add("icon-fly");                      // day.css: above the rest of the page while it travels
    var a = h.animate(frames, { duration: T, easing: "linear" });
    a.startTime = t0;
    startFloat(h, t0 + T, false);                        // the same wave carries on, from the same clock
    var end = function () { root.classList.remove("icon-fly"); };
    a.finished.then(end, end);
    return true;
  }

  // ----- Option A: every piece on one clock -----
  function GP(n) { return "::view-transition-group(" + n + ")"; }
  function kbox(k) {
    var m = new DOMMatrixReadOnly(k.transform && k.transform !== "none" ? k.transform : "matrix(1,0,0,1,0,0)");
    return { left: m.e, top: m.f, width: parseFloat(k.width), height: parseFloat(k.height) };
  }
  function rest(n) { var b = groupBox(n); return b ? { left: b.left, top: b.top, width: b.width, height: b.height } : null; }
  function ends(n) {                                     // a piece on both pages: the browser's own start and end (its morph is then removed; ours replaces it)
    var a = null;
    try { a = document.getAnimations().filter(function (x) { return x.effect && x.effect.pseudoElement === GP(n); })[0]; } catch (e) {}
    if (a) {
      var k = a.effect.getKeyframes();
      if (k.length >= 2 && k[0].width && k[k.length - 1].width) { var f = kbox(k[0]), t = kbox(k[k.length - 1]); a.cancel(); return { from: f, to: t }; }
    }
    var b = rest(n); return b ? { from: b, to: b } : null;
  }
  function pageName(path) { return "page-" + (path.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "home"); }
  function runA(st, h) {
    var back = TRIP === "back", br = ends("brand"), sf = ends("bm-surface"), headB = rest("bm-hicon") || rest("bm-surface");
    if (!br || !sf || !headB) throw Error("a piece is missing");
    var sri = back ? st.k === "sri" : !!sriHead(), card = back ? st.card : cardLook(h), look = back ? st.s : sx() && shell();
    var homeMark = back ? br.to : br.from, calcMark = back ? br.from : br.to, homePanel = back ? sf.to : sf.from, calcPanel = back ? sf.from : sf.to;
    if (card && card.more) calcPanel = { left: calcPanel.left, top: calcPanel.top, width: calcPanel.width, height: calcPanel.height + card.more };
    var rows = M.plan({ tile: headB, header: headB, homeMark: homeMark, calcMark: calcMark, homePanel: homePanel, calcPanel: calcPanel, titleTop: NaN, back: back });
    var t0 = document.timeline.currentTime;
    function px(v) { return v.toFixed(2) + "px"; }
    function tr(x, y) { return "translate(" + px(x) + ", " + px(y) + ")"; }
    function play(n, fn) {
      var frames = rows.map(function (r) { var k = fn(r); k.offset = r.offset; return k; });
      try { var a = root.animate(frames, { pseudoElement: GP(n), duration: M.duration, easing: "linear", fill: "both" }); a.startTime = t0; } catch (e) {}
    }
    // the surface: one rounded shell (its fill and edge are drawn by day.css on the transition layer itself)
    var mix = function (a, b, t) { return "color-mix(in srgb, " + b + " " + (t * 100).toFixed(1) + "%, " + a + ")"; };
    play("bm-surface", function (r) { var k = { transform: tr(r.panel.left, r.panel.top), width: px(r.panel.width), height: px(r.panel.height),
      borderRadius: px(18 - 2 * r.surface), boxShadow: "0 " + px(5 * (1 - r.surface)) + " 0 var(--panel-lip)" };
      if (card) {                                       // dark only as its own contents come: no tiles on grey
        k.backgroundColor = mix("var(--panel)", card.bg, r.fields); k.borderColor = mix("var(--panel-edge)", card.edge, r.fields); k.borderWidth = px(1 + (card.w - 1) * r.surface);
        k.borderRadius = px(18 + (card.r - 18) * r.surface); k.boxShadow = "0 " + px(5 + (card.drop - 5) * r.surface) + " 0 " + mix("var(--panel-lip)", card.lip, r.fields);
      }
      if (look) {
        var q = look.one ? r.fields : r.surface;         // one supplement's box is dark: it has turned light by the time the tiles come, which would look muddy on grey
        k.borderRadius = px(18 + (look.r - 18) * r.surface); k.boxShadow = "0 " + px(5 + (look.y - 5) * r.surface) + " 0 " + mix("var(--panel-lip)", look.lip, q);
        k.backgroundColor = mix("var(--panel)", look.bg, q); k.borderColor = mix("var(--panel-edge)", look.bd, q);
      }
      // a Coming soon page has no card at rest: its end of the surface melts into the sky (t: 0 home, 1 there)
      if (sri) k.opacity = String(1 - M.smooth(((back ? 1 - r.offset : r.offset) - .7) / .28));
      return k; });
    // The two native text sizes differ by fractions of a glyph. Blend only through
    // the middle of the move. At either end the visible art is at its native size.
    var mark = startMark && startMark.parentNode;
    if (!mark || !br.from.width || !br.to.width || !br.from.height || !br.to.height) throw Error("brand unavailable");
    var homeY = back ? homeFloatY() : st.floatY;
    if (!Number.isFinite(homeY)) homeY = 0;
    var B = mark.getBoundingClientRect();
    var parts = [].map.call(mark.children, function (node) {
      var source = node === startMark, child = node.getBoundingClientRect();
      var offset = !source && back ? homeY : 0;
      return { node: node, source: source, base: source ? br.from : br.to, offset: offset,
        origin: (B.left - child.left) + "px " + (B.top - child.top + offset) + "px" };
    });
    // The two marks can have a different star and gap (the Supplement Research Index's header). Then the letters of one would
    // lie beside those of the other while they blend, so both take on the same shape on the way: star and word, each as a
    // share of its mark's width, go from the old page's to the new one's during the blend.
    var S = startMark.getBoundingClientRect(), shape = null;
    var share = function (n, box, end) { var c = n.getBoundingClientRect(); return { l: (c.left - box.left) / end.width, w: c.width / end.width, m: (c.top + c.height / 2 - box.top) / end.height }; };
    if (startMark.children.length === 2 && mark.children.length === 3) {
      shape = [0, 1].map(function (i) { return { a: share(startMark.children[i], S, br.from), b: share(mark.children[i], B, br.to) }; });
      if (!shape.every(function (s) { return s.a.w && s.b.w; }) || shape.every(function (s) { return Math.abs(s.a.l - s.b.l) + Math.abs(s.a.w - s.b.w) < .004; })) shape = null;
    }
    // where a piece whose own share is `own` has to go at p: how much to stretch, and how far to move as a share of the mark (d across, e down)
    function fit(s, own, p) { var l = s.a.l + (s.b.l - s.a.l) * p, w = s.a.w + (s.b.w - s.a.w) * p, k = w / own.w; return { k: k, d: l - k * own.l, e: s.a.m + (s.b.m - s.a.m) * p - own.m }; }
    // Cache the local drawing size. The group transform times the local scale
    // always equals the original path, including during the blend. No resize,
    // layout read, bitmap switch or second easing curve as the wordmark settles.
    rows.forEach(function (r) {
      var p = M.smooth((r.offset - (back ? .43 : .35)) / .22);
      r.ink = { p: p, w: br.from.width + (br.to.width - br.from.width) * p,
        h: br.from.height + (br.to.height - br.from.height) * p };
    });
    play("brand", function (r) {
      var sx = r.mark.width / r.ink.w, sy = r.mark.height / r.ink.h;
      var y = r.mark.top + homeY * (1 - r.brand);
      return { transform: "translate(" + r.mark.left.toFixed(5) + "px," + y.toFixed(5) +
        "px) scale(" + sx.toFixed(7) + "," + sy.toFixed(7) + ")" };
    });
    parts.forEach(function (part, i) {
      var k = rows.map(function (r) {
        var sx = r.ink.w / part.base.width, sy = r.ink.h / part.base.height;
        var f = shape && !part.source ? fit(shape[i], shape[i].b, r.ink.p) : { k: 1, d: 0, e: 0 }, tall = i ? 1 : f.k;      // the star grows both ways, the word only gives way sideways
        return { offset: r.offset, opacity: part.source ? 1 - r.ink.p : r.ink.p,
          transformOrigin: part.origin, scale: (sx * f.k).toFixed(7) + " " + (sy * tall).toFixed(7),
          translate: (f.d * r.ink.w).toFixed(5) + "px " + (-part.offset * sy + (tall === 1 ? 0 : (shape[i].b.m * part.base.height - part.offset) * sy * (1 - tall)) + (i ? 0 : f.e * r.ink.h)).toFixed(5) + "px" };
      });
      if (shape && part.source) [].forEach.call(part.node.children, function (c, j) {
        var x = S.left - c.getBoundingClientRect().left, b = c.animate(rows.map(function (r) {
          var f = fit(shape[j], shape[j].a, r.ink.p);
          return { offset: r.offset, transformOrigin: x + "px 50%", scale: f.k.toFixed(7) + " " + (j ? 1 : f.k).toFixed(7), translate: (f.d * br.from.width).toFixed(5) + "px " + (j ? 0 : f.e * br.from.height).toFixed(5) + "px" };
        }), { duration: M.duration, easing: "linear", fill: "both" });
        markFX.push(b); b.startTime = t0;
      });
      var a = part.node.animate(k, { duration: M.duration, easing: "linear", fill: "both" });
      markFX.push(a);
      a.startTime = t0;
    });
    // Keep the chooser heading inside its panel as the contents change.
    function ride(n, home_, clip, below) {
      var R = rest(n); if (!R) return;
      var base = home_ ? homePanel : calcPanel, bx = base.left + base.width / 2;
      play(n, function (r) {
        var x = R.left + (r.panel.left + r.panel.width / 2 - bx), y = R.top + (r.panel.top - base.top) + (below ? r.panel.height - base.height : 0) + (home_ ? -12 * (1 - r.grid) : 42 * (1 - r.fields));
        var k = { transform: tr(x, y), opacity: String(home_ ? r.grid : r.fields) };
        // The outline does nothing to see. It keeps the browser from running the move and the clip on two clocks, which
        // let the leaving tiles hang out below the panel for a few frames.
        k.outlineOffset = (r.offset * 3).toFixed(3) + "px";
        if (clip) {
          var top = Math.max(0, r.panel.top - y), bot = Math.max(-8, y + R.height - (r.panel.top + r.panel.height));      // -8: the main button's lip hangs below its box
          var lt = Math.max(-40, r.panel.left - x), rt = Math.max(-40, x + R.width - r.panel.left - r.panel.width);      // on a wide screen the panel is still widening: nothing sticks out of its sides
          k.clipPath = "polygon(" + px(lt) + " " + px(top) + ", calc(100% - " + px(rt) + ") " + px(top) + ", calc(100% - " + px(rt) + ") calc(100% - " + px(bot) + "), " + px(lt) + " calc(100% - " + px(bot) + "))";
        }
        return k;
      });
    }
    for (var i = 0; i < 12; i++) { ride("bm-g" + i, true, true); ride("bm-f" + i, false, true); }
    ride(pageName(st.path), false, false, true);         // the rest of the calculator sits under the panel, so it follows the bottom edge: the panel is taller at the home end, and the next section must never show through behind it
    // the tagline and the bell curve recede, keeping their place under the wordmark
    ["bm-tag", "bm-crest"].forEach(function (n) {
      var tg = rest(n); if (!tg) return;
      play(n, function (r) {
        return { transform: tr(tg.left, tg.top + r.mark.top + r.mark.height - homeMark.top - homeMark.height), opacity: String(r.tag) };
      });
    });
    // the calculator's menu
    var nv = rest("navtab");
    if (nv) play("navtab", function (r) {
      var gap = nv.top - (r.mark.top + r.mark.height);
      var menu = r.nav * (look ? 1 : M.smooth((gap - 2) / 4));      // the Index's sits beside the wordmark, which never crosses it
      return { transform: tr(nv.left, nv.top + 4 * (1 - menu)), opacity: String(menu) };
    });
    // the calculator's header (icon, title, description): tucked behind the surface and revealed by its rising top
    // edge, as one group, straight up. The opaque surface is the only mask at that edge.
    var at = function (r) { return back ? 1 - r.offset : r.offset; };   // t: 0 = home, 1 = calculator
    var startRow = rows.reduce(function (a, r) { return Math.abs(at(r) - .24) < Math.abs(at(a) - .24) ? r : a; });
    var dist = Math.max(0, startRow.panel.top - headB.top) + 2;   // the whole header starts behind the edge
    // On a wide screen the Index's graph stands beside the surface, so nothing covers its title, which is about where the
    // home page's tagline is: the title waits until the tagline has gone, or the two would show through each other.
    var beside = look && Math.abs(calcPanel.top - headB.top) < 40;
    ["bm-hicon", "bm-title", "bm-lede", "bm-lede2"].forEach(function (n) {
      var R = rest(n); if (!R) return;
      var wide = (n === "bm-hicon" || n === "bm-lede2") && R.width > calcPanel.width - 40 && Math.abs(R.left + R.width / 2 - calcPanel.left - calcPanel.width / 2) < 40;      // (lede2: the tracker's "Saved on this device" box, the rank tool's example. On a wide screen the Index has its graph beside the surface, not behind it)
      play(n, function (r) {
        var t = at(r), y = R.top + dist * (1 - M.smooth((t - .24) / (.87 - .24)));
        var k = { transform: tr(R.left, y), opacity: String(M.smooth(beside && n === "bm-title" ? (t - .43) / .27 : look && look.one ? (t - .5) / .3 : (t - .25) / (.56 - .25))) }, side = Math.max(0, r.panel.left - R.left, R.left + R.width - r.panel.left - r.panel.width);
        if (wide) k.clipPath = "inset(-20px " + px(side + Math.min(5, side) + Math.max(0, 18 - Math.max(0, r.panel.top - y))) + ")";      // a card as wide as the surface must not stick out of its sides while it is behind it, nor show in its rounded corners
        return k;
      });
    });
    // the sky moves with the surface; the icon floats on from the end of the same clock
    var prog = back ? function (ms) { return 1 - M.state(ms, true).surface; } : function (ms) { return M.state(ms).surface; };
    window.bmSkyStart = { move: true, t0: t0, prog: prog };
    if (window.bmSkyGo) window.bmSkyGo(true, t0, prog);
    if (!back && !sri) startFloat(h, t0 + M.duration, false);   // (the tub floats on its own)
  }
  function navType() { try { return window.navigation && navigation.activation ? navigation.activation.navigationType : ""; } catch (e) { return ""; } }

  // ----- arriving -----
  function land(e) {
    var vt = e && e.viewTransition, st = null, el = null, h = head();
    // "Built by Tony" is no part of any trip (it sits under the layers), so when it is on the screen it would snap in at the end: it fades in instead
    if (vt && !still) vt.ready.then(function () { return vt.finished; }).then(function () {
      var ft = document.querySelector(".site-footer"); if (ft && ft.animate) ft.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: "ease-out" });
    }).catch(function () {});
    // This page's content gets its own layer in the transition (sky.js does the same; this is in time even when
    // that script is not): without it the content sits under the sky until the transition is over.
    var m = document.querySelector("main");
    if (m && !m.style.viewTransitionName) m.style.viewTransitionName = "page-" + (location.pathname.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "home");
    try { st = JSON.parse(store.get(KEY) || "null"); } catch (err) {}
    store.del(KEY);
    unprep(); unname(); unnameAll();
    if (TRIP) {                                          // Option A: both ends are here and visible, or a plain arrival
      if (vt && st) {
        try {
          if (TRIP === "in") {
            // (the tracker's foot was placed before the page had its fonts: weight-chart.js looks again on resize, in time for the pictures)
            if (h && h.matches(".wt-grows")) window.dispatchEvent(new Event("resize"));
            if (h && seen(h) && calcParts(h, "bm-hicon")) el = h;      // (its picture can still be loading: its box is sized in the HTML, and the home page is already cut into pieces)
            else if (!h && (h = sriHead()) && seen(h) && sriParts(h)) el = h;
          }
          else {
            if (st.y != null && navType() !== "traverse") window.scrollTo(0, st.y);   // via the logo or "All calculators": back where you were
            // Its icon comes back with the grid. The tile itself can be below the screen (a tool opened from a shared link): the
            // page being left is already cut into pieces, so the trip has to run either way or the two pages smear together.
            if (homeParts()) el = tileFor(st.path) || home();
          }
        } catch (err) { el = null; }
      }
      if (el) {
        root.classList.remove("loading", "nav-in", "from-home");
        document.dispatchEvent(new Event("bloom:shown"));
        addStartMark();
        var fin = function () { unprep(); unname(); unnameAll(); endTrip(); };
        vt.ready.then(function () { try { runA(st, el); } catch (err) { fin(); try { vt.skipTransition(); } catch (x) {} skyGo(); floatSoon(); } }, function () { fin(); skyGo(); floatSoon(); });
        vt.finished.then(fin, fin);
        return;
      }
      unprep(); unnameAll(); endTrip();                 // not this time: the page is simply there, as usual
    }
    if (vt && st && !still && Date.now() - st.t < 20000) {
      if (st.dir === "in" && h && h.animate && norm(location.pathname) === st.path && seen(h) && h.complete && h.naturalWidth) el = h;   // (its picture must be here to fly)
      else if (st.dir === "back" && home()) { var tile = tileFor(st.path); if (tile && seen(tile.querySelector("img.ic") || tile)) el = prep(tile); }
    }
    if (!el) {                                           // an ordinary arrival
      if (vt && root.classList.contains("loading")) {    // Back or Forward from another page of the site: enter as after a tap, once the old page has cleared (they smeared together)
        root.classList.remove("loading"); root.classList.add("nav-in", "nav-again");
        document.dispatchEvent(new Event("bloom:shown"));
      }
      var start = function () { skyGo(); floatSoon(); };
      if (vt) vt.ready.then(start, start);
      else { sky(root.classList.contains("nav-in")); floatSoon(); }   // opened on its own (address bar, refresh, new tab): the sky is simply there
      return;
    }
    // Back and Forward arrive the "first load" way (held until fonts are in, then a slow fade). Coming from another
    // page of the site the fonts are here already, so show it now and let it enter in step with the flight.
    if (root.classList.contains("loading")) {
      root.classList.remove("loading"); root.classList.add("nav-in");
      if (st.dir === "in") root.classList.add("from-home");
      document.dispatchEvent(new Event("bloom:shown"));
    }
    root.classList.add(st.dir === "in" ? "icon-in" : "icon-back");
    if (st.dir === "in") {
      var plain = function () { skyGo(); floatSoon(); };
      vt.ready.then(function () { skyGo(); var ok = false; try { ok = lift(el, st); } catch (err) {} if (!ok) floatSoon(); }, plain);
    } else {
      vt.ready.then(function () { skyGo(); try { flyBack(el, st); } catch (err) {} }, skyGo);
      var done = function () { unprep(); unname(); };
      vt.finished.then(done, done);
    }
  }
  if ("onpagereveal" in window) window.addEventListener("pagereveal", land);
  else if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { land(null); });   // older browsers: no flight, the usual arrival
  else land(null);
  window.addEventListener("pageshow", function (e) { if (e.persisted) { unprep(); unname(); unnameAll(); } });
})();

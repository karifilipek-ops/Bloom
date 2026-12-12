// Home tile -> calculator header (loaded in the <head> of the home page and the calculators).
//
// The pixel icon on the tile you tap lifts off and becomes the icon above the calculator's title; going back to
// a tile you can see, it returns the same way. It rides the browser's own page transition (day.css, "bm-icon"):
// the page being left names the artwork that is leaving, the next page names where it lands, and the curve
// below replaces the straight line between them. Links, history and the pages themselves are untouched; without
// a visible pair, browser support or motion allowed, nothing here runs and navigation is exactly as before.
//
// It lives in the <head> because the arriving page has to name its artwork before its very first frame, and a
// script further down the page can load a moment too late for that.
(function () {
  window.bmHandoff = true;
  var root = document.documentElement, NAME = "bm-icon", KEY = "bmIcon", GROUP = "::view-transition-group(" + NAME + ")";
  var still = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var store = { get: function (k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
                set: function (k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} },
                del: function (k) { try { sessionStorage.removeItem(k); } catch (e) {} } };
  function home() { return document.querySelector("main.home .tiles"); }
  function head() { return document.querySelector("body.clean main.wrap > header.hero.sm > img.px"); }
  // The sky moves with the icon (sky.js): tell it when this page actually appeared, whether or not it has loaded yet.
  function sky(move, t0) { window.bmSkyStart = { move: move, t0: t0 || performance.now() }; if (window.bmSkyGo) window.bmSkyGo(move, window.bmSkyStart.t0); }
  function skyGo() { sky(true); }
  function norm(p) { return (p || "").replace(/index\.html$/, "").replace(/\/+$/, "") || "/"; }
  function seen(el) {                                    // is its middle on screen right now?
    var r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    return r.width > 0 && r.height > 0 && x >= 0 && y >= 0 && x <= window.innerWidth && y <= window.innerHeight;
  }
  function tileFor(path) {                               // by address, not position: filtering moves tiles around
    var t = null;
    [].forEach.call(document.querySelectorAll("main.home .tiles a.tile[href]"), function (a) { if (!t && !a.hidden && norm(a.pathname) === path) t = a; });
    return t;
  }
  function unname() { var h = head(); if (h) h.style.viewTransitionName = ""; }

  // Two tiles carry more art than the header's icon. Only the listed parts (in the file's own pixels) lift off;
  // the rest (the "1RM" lettering; the arrow, crown and dumbbell) leaves with the tile. `ar` is the header
  // artwork's width / height, so the part that flies always has the header's shape and is never stretched.
  var CROPS = {
    "1rm.png": { size: [113, 91], ar: 113 / 50, head: "1rm-bar.png", parts: [[0, 0, 113, 50]] },
    "strength.png": { size: [79, 110], ar: 13 / 10, head: "strength-bars.png", parts: [[4, 53, 21, 18], [28, 41, 22, 30], [53, 26, 23, 45]] }
  };
  function cropOf(img) { return CROPS[(img.getAttribute("src") || "").split("/").pop().split("?")[0]]; }
  var prepped = null;                                    // the tile set up for a flight: { img, part }
  function unprep() {
    if (!prepped) return;
    prepped.img.style.viewTransitionName = ""; prepped.img.style.clipPath = "";
    if (prepped.part) prepped.part.remove();
    prepped = null;
  }
  // Names the artwork on a tile that takes part in the flight and returns it: the picture itself, or for the
  // two tiles above a box holding just the parts that fly (those parts are cut out of the picture meanwhile, so
  // nothing is ever on screen twice).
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

  // ----- leaving -----
  var lastLink = null;
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]");
    lastLink = a && a.origin === location.origin && a.target !== "_blank" && !a.hasAttribute("download") && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button)
      ? { path: norm(a.pathname), t: Date.now() } : null;
  }, true);
  window.addEventListener("pageswap", function (e) {
    unprep(); unname();
    if (!e.viewTransition || still) return;
    // a second tap can cancel this navigation; that is not an error worth reporting
    try { [e.viewTransition.ready, e.viewTransition.finished].forEach(function (p) { if (p && p.catch) p.catch(function () {}); }); } catch (err) {}
    var to = null;                                       // where this navigation is going (links, Back and Forward alike)
    try { if (e.activation && e.activation.entry && e.activation.entry.url) to = norm(new URL(e.activation.entry.url).pathname); } catch (err) {}
    if (to === null && lastLink && Date.now() - lastLink.t < 30000) to = lastLink.path;
    var el = null, h = head(), r;
    if (home()) {
      var tile = to && tileFor(to);
      if (tile && seen(tile.querySelector("img.ic") || tile)) el = prep(tile);
      if (el) { r = el.getBoundingClientRect(); store.set(KEY, JSON.stringify({ dir: "in", path: to, t: Date.now(), r: [r.left, r.top, r.width, r.height] })); }
    } else if (h && (to === null || to === "/") && seen(h)) {
      h.style.viewTransitionName = NAME;                 // captured as it is right now, mid-float included
      r = h.getBoundingClientRect();
      store.set(KEY, JSON.stringify({ dir: "back", path: norm(location.pathname), t: Date.now(), r: [r.left, r.top, r.width, r.height] }));
    }
  });

  // ----- the curve -----
  // S and D: centre and width of the tile artwork and the header artwork. B ("Glide") moves inward early and
  // finishes vertically; the easing is in here, so it is sampled on a linear clock.
  function iconFrame(S, D, t, path) {
    t = Math.max(0, Math.min(1, t));
    var u = t * t * (3 - 2 * t);
    var q = path === "A" ? u : path === "C" ? u * u : 1 - (1 - u) * (1 - u);
    return { x: S.x + (D.x - S.x) * q, y: S.y + (D.y - S.y) * u, width: S.width + (D.width - S.width) * u, depth: u };
  }
  function box() {                                       // where the browser has the flying picture right now
    var cs = getComputedStyle(root, GROUP), m = null, w = parseFloat(cs.width), h = parseFloat(cs.height);
    try { if (cs.transform && cs.transform !== "none") m = new DOMMatrixReadOnly(cs.transform); } catch (e) {}
    return m && w > 0 && h > 0 ? { x: m.e + w / 2, y: m.f + h / 2, width: w, height: h } : null;
  }
  function rectBox(r, dx, dy) { return { x: r[0] + r[2] / 2 + dx, y: r[1] + r[3] / 2 + dy, width: r[2], height: r[3] }; }
  function fly(dir, el, st) {
    // The browser already knows both ends, in its own coordinates: the page being left (the start of its own
    // animation) and this page (what is left once that animation is taken away). Use those, so scroll, the
    // press on the tile, the float and phone toolbars are all accounted for.
    var ua = null, from, to;
    try { ua = document.getAnimations().filter(function (a) { return a.effect && a.effect.pseudoElement === GROUP; })[0]; } catch (e) {}
    from = box();
    if (ua && from) { ua.cancel(); to = box(); }
    else {                                               // no handle on the browser's animation: measure the pages instead
      var r = el.getBoundingClientRect(), old = st.r, dx = 0, dy = 0;
      if (!old) return;
      if (from) { dx = from.x - (old[0] + old[2] / 2); dy = from.y - (old[1] + old[3] / 2); }
      from = rectBox(old, dx, dy); to = rectBox([r.left, r.top, r.width, r.height], dx, dy);
    }
    if (!from || !to) return;
    var S = dir === "in" ? from : to, D = dir === "in" ? to : from, ar = D.height / D.width, N = 48, frames = [];
    for (var i = 0; i <= N; i++) {
      var t = i / N, f = iconFrame(S, D, dir === "in" ? t : 1 - t, "B"), w = f.width, h = w * ar;   // back: the same curve, time run from 1 to 0
      frames.push({ transform: "translate(" + (f.x - w / 2).toFixed(2) + "px, " + (f.y - h / 2).toFixed(2) + "px)", width: w.toFixed(2) + "px", height: h.toFixed(2) + "px", easing: "linear" });
    }
    root.animate(frames, { pseudoElement: GROUP, duration: dir === "in" ? 600 : 480, easing: "linear", fill: "both" });
  }

  // ----- the float, once the icon is in its place -----
  var floating = false;
  function float() {
    var h = head();
    if (floating || !h || still) return;
    floating = true;
    root.classList.add("icon-float");                    // day.css: up 4px and back, slowly; paused when out of sight
    if (window.IntersectionObserver) new IntersectionObserver(function (es) { root.classList.toggle("icon-rest", !es[es.length - 1].isIntersecting); }).observe(h);
    document.addEventListener("visibilitychange", function () { root.classList.toggle("icon-away", document.hidden); });
  }
  function floatSoon() {                                 // no flight: after the page's usual entrance
    if (root.classList.contains("loading")) document.addEventListener("bloom:shown", function () { setTimeout(float, 600); }, { once: true });
    else setTimeout(float, root.classList.contains("nav-in") ? 1250 : 0);
  }

  // ----- arriving -----
  function land(e) {
    var vt = e && e.viewTransition, st = null, el = null, h = head();
    // This page's content gets its own layer in the transition (sky.js does the same; this is in time even when
    // that script is not): without it the content sits under the sky until the transition is over.
    var m = document.querySelector("main");
    if (m && !m.style.viewTransitionName) m.style.viewTransitionName = "page-" + (location.pathname.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "home");
    try { st = JSON.parse(store.get(KEY) || "null"); } catch (err) {}
    store.del(KEY);
    unprep(); unname();
    if (vt && st && !still && Date.now() - st.t < 20000) {
      if (st.dir === "in" && h && norm(location.pathname) === st.path && seen(h)) { el = h; el.style.viewTransitionName = NAME; }
      else if (st.dir === "back" && home()) { var tile = tileFor(st.path); if (tile && seen(tile.querySelector("img.ic") || tile)) el = prep(tile); }
    }
    if (!el) {                                           // an ordinary arrival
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
    root.classList.toggle("icon-old", st.dir === "in" && !(el.complete && el.naturalWidth));   // header art not loaded yet: the tile's own picture flies
    vt.ready.then(function () { skyGo(); try { fly(st.dir, el, st); } catch (err) {} }, skyGo);
    function done() { unprep(); unname(); float(); }
    vt.finished.then(done, done);
  }
  if ("onpagereveal" in window) window.addEventListener("pagereveal", land);
  else if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { land(null); });   // older browsers: no flight, the usual arrival
  else land(null);
  window.addEventListener("pageshow", function (e) { if (e.persisted) { unprep(); unname(); } });
})();

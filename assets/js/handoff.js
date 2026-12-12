// Home tile -> calculator header (loaded in the <head> of the home page and the calculators).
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
  function home() { return document.querySelector("main.home .tiles"); }
  function head() { return document.querySelector("body.clean main.wrap > header.hero.sm > img.px"); }
  // The sky moves with the icon (sky.js): tell it when this page actually appeared, whether or not it has loaded yet.
  function now() { return document.timeline && document.timeline.currentTime != null ? document.timeline.currentTime : performance.now(); }   // the page's animation clock
  function sky(move) { window.bmSkyStart = { move: move, t0: now() }; if (window.bmSkyGo) window.bmSkyGo(move, window.bmSkyStart.t0); }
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

  // A tile can carry more art than the header's icon (1RM: the barbell plus the "1RM" lettering). Only the
  // listed parts (in the file's own pixels) lift off; the rest leaves with the tile. `ar` is the header artwork's
  // width / height, so the part that flies always has the header's shape and is never stretched.
  var CROPS = {
    "1rm.png": { size: [113, 91], ar: 113 / 50, head: "1rm-bar.png", parts: [[0, 0, 113, 50]] }
  };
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
    if (still || !h || !h.animate) return;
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
      if (st.dir === "in" && h && h.animate && norm(location.pathname) === st.path && seen(h) && h.complete && h.naturalWidth) el = h;   // (its picture must be here to fly)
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
  window.addEventListener("pageshow", function (e) { if (e.persisted) { unprep(); unname(); } });
})();

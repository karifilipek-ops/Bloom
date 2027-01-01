// Daylight sky (shared by the home page and every calculator page).
//
// Pixel starfield. Every star sits on a 2px art grid; stars twinkle by stepping
// between a few fixed brightness levels (no smooth glow), a few "+" sparkles
// grow and shrink their arms, and three depth layers drift at different speeds
// when you scroll, so the sky reads as one continuous place behind the page.
(function () {
  var cv = document.getElementById("sky");
  var cx = cv.getContext("2d", { alpha: false });
  var P = 2;                     // CSS px per art pixel
  var TW = 1100, TH = 900;       // the star field repeats every TW x TH art pixels (2200 x 1800 CSS px)
  var SKY = {"bg":[231,235,248],"grid":null,"bright":[[112,106,214],[146,138,232],[120,150,222],[132,126,206]],"dim":[[178,182,228],[190,184,234],[170,188,230],[196,200,232]],"n":[330,200,100],"spark":[[255,255,255],[255,255,255],[150,144,230]],"sparks":[60,40],"drift":2,"moreTwinkle":0.35,"arcs":{"color":[184,189,226],"gap":5,"comet":[110,102,220],"speed":0.025,"tail":16,"wait":2200,"list":[[-0.02,0.3,0.48,-0.01,0.16,0,0],[-0.02,0.8,1.02,0.38,0.1,0,4300],[0.5,-8,1.02,-46,0.12,1,1500]]},"planet":{"h":26,"depth":60,"rim":"rgb(208,214,248)","band":"rgb(190,198,242)","body":"rgb(180,190,238)"}};
  var BG = SKY.bg;
  var GRID = SKY.grid;
  // The same sky at night, seen through the site's dark boxes (see "night windows" below): same stars, same
  // motion, drawn light on the dark-card colour instead of purple on the pale sky.
  var NIGHT = { bg: [29, 27, 46], bright: [[188, 178, 246], [222, 216, 255], [170, 194, 250], [204, 194, 246]], dim: [[92, 86, 142], [106, 98, 154], [88, 102, 148], [110, 108, 150]],
    spark: [[255, 255, 255], [255, 255, 255], [188, 178, 246]], arc: [70, 66, 110], comet: [206, 196, 255] };
  var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var root = document.documentElement;
  // The home page and the calculators have a quieter sky: the stars and the shooting stars, without the dotted
  // lines they used to run along or the planet at the bottom of the page. Every other page keeps all of it.
  var QUIET = !!document.querySelector("main.home, body.clean main.wrap > header.hero.sm, body.sx");

  // One continuous sky across pages: the clock and the star scroll carry over from the page you came
  // from (sessionStorage), so moving between the home page and a calculator never restarts or jumps it.
  var store = { get: function (k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
                set: function (k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} } };
  var EPOCH = +store.get("bmSkyEpoch");
  if (!EPOCH || EPOCH > Date.now()) { EPOCH = Date.now(); store.set("bmSkyEpoch", EPOCH); }
  var TOTAL = +store.get("bmSkyY") || 0;               // how far the stars had scrolled on the last page
  var CARRY = TOTAL - (window.scrollY || 0);           // ...so this page carries on from there, wherever it opens
  // Depth: entering a calculator the stars ease outward from a point a quarter of the way down the screen, the
  // near layer furthest, like moving a little way into the sky; going back they ease in again. It is a state
  // (0 on the home page, 1 on a calculator) worked out from each star's fixed place, so it can never add up.
  var GAIN = QUIET ? [0.085, 0.4, 0.86] : [.06, .13, .22], FOCUS = [.5, .24];
  var RISE = [5, 25, 68];
  var DEPTH_TO = document.querySelector("body.clean main.wrap > header.hero.sm > img.px, body.sx") ? 1 : 0;
  // 0 ms is a valid timeline timestamp on the first paint. Only null means idle.
  var depth = DEPTH_TO, dAnim = null, dArmed = null;
  function tick() { return document.timeline && document.timeline.currentTime != null ? document.timeline.currentTime : performance.now(); }   // the page's animation clock: the icon's lift runs on it too
  function armDepth() {                                 // arriving from another page: start from that page's depth
    var v = store.get("bmSkyDepth"), from = v === null || v === "" || isNaN(+v) ? DEPTH_TO : Math.max(0, Math.min(1, +v));
    dAnim = null; depth = DEPTH_TO; dArmed = null;
    if (!still && from !== DEPTH_TO) { depth = from; dArmed = tick(); root.classList.add("sky-move"); }
  }
  window.bmSkyGo = function (move, t0, prog) {          // the page is on screen (handoff.js calls this, with the moment it appeared, and on a home <-> calculator trip its own progress curve): go...
    if (dArmed === null) return;
    dArmed = null;
    if (move === false) { depth = DEPTH_TO; dirty = true; root.classList.remove("sky-move"); return; }   // ...or, opened on its own, just be there
    dAnim = { from: depth, to: DEPTH_TO, t0: t0 == null ? tick() : t0, out: DEPTH_TO > depth, dur: prog ? 1000 : DEPTH_TO > depth ? 1050 : 480, prog: prog };
  };
  function stepDepth() {                                // the same eased clock as the icon (handoff.js): its lift going out, its glide coming back
    if (dArmed !== null && tick() - dArmed > 1500) window.bmSkyGo();
    if (!dAnim) return false;
    var t = Math.max(0, Math.min(1, (tick() - dAnim.t0) / dAnim.dur)), q = t + .28 * t * (1 - t);
    depth = dAnim.from + (dAnim.to - dAnim.from) * (dAnim.prog ? dAnim.prog(t * dAnim.dur) : dAnim.out ? q * q * q * (10 + q * (-15 + 6 * q)) : t * t * (3 - 2 * t));
    if (t >= 1) { depth = dAnim.to; dAnim = null; root.classList.remove("sky-move"); }
    return true;
  }
  // Page transitions: name this page's content after its path, so leaving one page and arriving on another
  // are separate exit / entry animations (see day.css) rather than one box morphing between them.
  var main = document.querySelector("main");
  if (main) main.style.viewTransitionName = "page-" + (location.pathname.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "home");
  function clock() { return Date.now() - EPOCH; }
  function handOff() { store.set("bmSkyY", CARRY + (window.scrollY || 0)); store.set("bmSkyDepth", depth); }
  window.addEventListener("pageswap", handOff);          // fires before the next page starts (where supported)
  window.addEventListener("pagehide", handOff);
  // Links within the site: tell the next page it can skip its font-loading fade (fonts are already here),
  // so the page transition shows it straight away.
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]");
    if (a && a.origin === location.origin && !a.hasAttribute("download") && a.target !== "_blank") { store.set("bmNav", location.pathname === "/" ? "home" : "page"); handOff(); }
  }, true);

  var seed = 1127;
  function rnd() {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  }
  function mixTo(bg, c, k) { // blend colour c toward a background, k = 1 full colour
    return "rgb(" + Math.round(bg[0] + (c[0] - bg[0]) * k) + "," + Math.round(bg[1] + (c[1] - bg[1]) * k) + "," + Math.round(bg[2] + (c[2] - bg[2]) * k) + ")";
  }
  function mix(c, k) { return mixTo(BG, c, k); }
  function shades(c) { return [mix(c, 1), mix(c, .62), mix(c, .34), mix(c, .16)]; }
  function nightShades(c) { return [mixTo(NIGHT.bg, c, 1), mixTo(NIGHT.bg, c, .62), mixTo(NIGHT.bg, c, .34), mixTo(NIGHT.bg, c, .16)]; }

  var B = SKY.bright.map(shades), D = SKY.dim.map(shades);
  var BN = NIGHT.bright.map(nightShades), DN = NIGHT.dim.map(nightShades);   // night colours, index for index
  function pickI(w) { var r = rnd() * w.reduce(function (a, b) { return a + b; }), i = 0; while ((r -= w[i]) > 0) i++; return i; }

  // three layers: far (many dim stars, barely move), mid, near (brighter, sparkles)
  var LAYERS = [
    { speed: .08, n: SKY.n[0], bright: .14 },
    { speed: .2,  n: SKY.n[1], bright: .45 },
    { speed: .38, n: SKY.n[2], bright: .8  }
  ];
  LAYERS.forEach(function (L) {
    L.stars = [];
    for (var i = 0; i < L.n; i++) {
      var br = rnd() < L.bright;
      var sx = Math.floor(rnd() * TW), sy0 = Math.floor(rnd() * TH), ci = br ? pickI([5, 2, 2, 3]) : pickI([3, 2, 3, 3]);
      var s = {
        x: sx,
        y: sy0,
        c: (br ? B : D)[ci], n: (br ? BN : DN)[ci],
        tw: rnd() < (br ? .55 : .3) ? 2400 + rnd() * 5200 : 0,
        ph: rnd() * 8000,
        base: br ? 0 : (rnd() < .5 ? 1 : 0)
      };
      if (br && rnd() < .1) { var di = pickI([2, 3, 1, 2]); s.d = B[di]; s.dn = BN[di]; } // a few side-by-side double stars
      if (SKY.drift) {                                   // daylight: each star drifts on its own tiny slow loop
        s.dr = 1 + Math.floor(rnd() * SKY.drift);
        s.dp = 9000 + rnd() * 9000; s.dph = rnd() * 20000;
        if (!s.tw && rnd() < SKY.moreTwinkle) s.tw = 2000 + rnd() * 4000;
      }
      L.stars.push(s);
    }
    L.sparks = [];
  });
  // plus-shaped sparkles live on the mid and near layers
  var SPARK = SKY.spark;
  [1, 2].forEach(function (li) {
    for (var i = 0; i < SKY.sparks[li - 1]; i++) {
      var si = Math.floor(rnd() * SPARK.length), col = SPARK[si];
      LAYERS[li].sparks.push({
        x: 3 + Math.floor(rnd() * (TW - 6)),
        y: 3 + Math.floor(rnd() * (TH - 6)),
        s: shades(col), sn: nightShades(NIGHT.spark[si]),
        per: 3200 + rnd() * 4200,
        ph: rnd() * 7000,
        big: li === 2 && rnd() < .6
      });
    }
  });

  // brightness level for a twinkling star: mostly full, with a short stepped dip
  function level(s, t) {
    if (!s.tw || still) return s.base;
    var u = ((t + s.ph) % s.tw) / s.tw;
    if (u < .05) return Math.min(3, s.base + 1);
    if (u < .11) return Math.min(3, s.base + 2);
    if (u < .16) return Math.min(3, s.base + 1);
    return s.base;
  }
  // arm length + centre shade for a sparkle over its cycle
  var ARM = [1, 2, 2, 2, 1];
  function sparkState(k, t) {
    if (still) return [1, 0];
    var u = ((t + k.ph) % k.per) / k.per;
    if (u < .25) { var a = ARM[Math.floor(u / .05)]; return [k.big ? a : Math.min(a, 1), 0]; }
    return [k.big ? 1 : 0, u > .6 ? 1 : 0];
  }

  var W = 0, H = 0, dpr = 1, cols = 0, rows = 0, cell = 2, gridPat = null;
  function size() {
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    var w = cv.clientWidth, h = cv.clientHeight;
    var nw = Math.round(w * dpr), nh = Math.round(h * dpr);
    if (nw === W && nh === H) return false;
    W = cv.width = nw; H = cv.height = nh;
    cell = P * dpr;
    cols = Math.ceil(w / P) + 1; rows = Math.ceil(h / P) + 1;
    // faint pixel grid like the reference (only where a cell is at least 4 device px)
    gridPat = null;
    var c = Math.round(cell);
    if (GRID && c >= 4 && Math.abs(c - cell) < .01) {
      var g = document.createElement("canvas"); g.width = g.height = c;
      var gx = g.getContext("2d");
      gx.fillStyle = "rgb(" + BG + ")"; gx.fillRect(0, 0, c, c);
      gx.fillStyle = "rgb(" + GRID + ")"; gx.fillRect(c - 1, 0, 1, c); gx.fillRect(0, c - 1, c, 1);
      gridPat = cx.createPattern(g, "repeat");
    }
    return true;
  }
  var T = null;   // where draw() paints: null = the page sky, or a night window { cx, ox, oy, w, h } (device px on screen)
  function px(x, y) { // art pixel -> device rect, snapped so neighbours never gap or overlap
    var c = T ? T.cell : cell, x0 = Math.round(x * c), y0 = Math.round(y * c), w = Math.round((x + 1) * c) - x0, h = Math.round((y + 1) * c) - y0;
    if (!T) { cx.fillRect(x0, y0, w, h); return; }
    x0 -= T.ox; y0 -= T.oy;                                   // the same screen position, inside the window's own canvas
    if (x0 + w <= 0 || y0 + h <= 0 || x0 >= T.w || y0 >= T.h) return;
    T.cx.fillRect(x0, y0, w, h);
  }
  function mod(a, n) { return ((a % n) + n) % n; }

  // keep stars out from behind the title + tagline so none lands on a letter or reads as punctuation
  var clears = [], holes = [], dirty = true;
  // Where an element sits on the page, ignoring any transform: the fade-up when a page first appears moves
  // things for a moment, and measuring mid-animation would leave stars peeking through the text.
  function pageBox(el) {
    var x = 0, y = 0, e = el;
    while (e) { x += e.offsetLeft; y += e.offsetTop; e = e.offsetParent; }
    return [x, y, x + el.offsetWidth, y + el.offsetHeight];
  }
  function measure() {
    clears = [].map.call(document.querySelectorAll("[data-clear], .sx-titleblock h1, .sx-profile-intro > div, .site-footer .by-wrap, .brand-mark, .nav-toggle, .site-header .alltools, .hero.sm img, .hero.sm h1, .lede, .lede-sub"), function (el) {
      if (el.offsetParent !== undefined && !(el instanceof SVGElement)) {
        var pb = pageBox(el);
        if (el.matches(".hero.sm img")) { pb[1] -= 3; pb[3] += 3; }   // the header icon floats 3px either side of its place
        return pb;
      }
      // SVG pieces: their place within the SVG, plus where the SVG sits on the page
      var svg = el.ownerSVGElement, r = el.getBoundingClientRect(), sr = svg.getBoundingClientRect(), b = pageBox(svg);
      return [b[0] + r.left - sr.left, b[1] + r.top - sr.top, b[0] + r.right - sr.left, b[1] + r.bottom - sr.top];
    });
    dirty = true;
  }
  function blocked(x, y) {
    if (T && (x < T.box[0] || y < T.box[1] || x > T.box[2] || y > T.box[3])) return true;      // nowhere near this window
    for (var i = 0; i < holes.length; i++) {
      var h = holes[i];
      if (x >= h[0] && x <= h[2] && y >= h[1] && y <= h[3]) return true;
    }
    return false;
  }

  // A few fixed reference stars in the clear sky around the header.
  // Coordinates on a 414 px phone, depth plane, size and tint.
  var guide = [
    [38, 49, 1, 1, 1], [342, 25, 1, 1, 2], [391, 113, 2, 0, 0],
    [99, 22, 0, 0, 2], [155, 31, 1, 0, 0], [248, 16, 2, 0, 1],
    [291, 33, 0, 0, 2], [380, 74, 0, 0, 0], [26, 100, 2, 0, 2],
    [65, 128, 1, 1, 1], [114, 146, 2, 2, 0], [294, 145, 2, 2, 1],
    [337, 114, 1, 1, 0], [196, 145, 0, 0, 2], [311, 134, 0, 0, 2],
    [86, 104, 2, 0, 0], [72, 145, 1, 0, 2], [40, 137, 0, 0, 2],
    [127, 232, 2, 0, 0], [285, 235, 1, 0, 2], [136, 276, 2, 0, 1],
    [133, 299, 1, 1, 1], [308, 316, 2, 0, 0], [47, 349, 1, 0, 2],
    [320, 351, 0, 0, 1], [189, 351, 2, 0, 2], [396, 271, 2, 0, 1],
    [102, 184, 2, 1, 2], [311, 200, 2, 1, 0], [125, 197, 0, 0, 0],
    [104, 127, 0, 0, 1], [320, 190, 1, 0, 2]
  ];
  var ink = ["#8981d9", "#ffffff", "#9196ce"];

  function drawLandmarks(g, fx, fy, sy, moving) {
    var w = Math.min(cv.clientWidth, 580), off = cv.clientWidth / 2;
    for (var i = 0; i < guide.length; ++i) {
      var s = guide[i], li = s[2], span = s[3], col = s[4];
      var x = Math.round((off + (s[0] - 207) * w / 414) / P);
      var y = Math.round((s[1] - (sy + CARRY) * LAYERS[li].speed) / P);
      var rise = RISE[li] / P;
      var dx = Math.round((x - fx) * GAIN[li]), dy = Math.round((y - fy) * GAIN[li] - rise);
      var X = x + dx * depth, Y = y + dy * depth;
      if (X < -4 || X > cols + 4 || Y < -4 || Y > rows + 4) continue;
      var a = 1;
      // Points hidden behind the home stats emerge with the figures' fade.
      if (i >= 26) a = Math.min(1, depth*2.75);
      if (i===10 || i===11) a *= .80;
      for (var j=0; j<holes.length; ++j) {
        var h = holes[j], gap = Math.max(h[0]-X, X-h[2], h[1]-Y, Y-h[3]) - span;
        if (!isFinite(gap)) continue; // e.g. an inline SVG with no measured bounds yet
        a = Math.min(a, Math.max(0, gap/(span === 2 ? 1 : 4)) + (DEPTH_TO ? 1-depth : depth)*2);
      }
      if (a <= 0) continue;
      g.globalAlpha = a;

      var size = (span===2 ? 1.24 : 1) * (1 + depth * Math.min(GAIN[li]*.60,.50));
      var u = Math.max(1, Math.round(cell*size)), ix=Math.round(X*cell-u*.5), iy=Math.round(Y*cell-u*.5);
      g.fillStyle = ink[col];
      g.globalAlpha = a * (col===1 ? 1 : span ? .92 : .62);
      g.fillRect(ix, iy, u, u);
      for (var k=1; k<=span; k++) {
        g.globalAlpha = a * (k===1 ? .67 : .25);
        g.fillRect(ix-k*u, iy, u, u); g.fillRect(ix+k*u, iy, u, u);
        g.fillRect(ix, iy-k*u, u, u); g.fillRect(ix, iy+k*u, u, u);
      }
      g.globalAlpha = 1;
    }
  }

  function draw(t) {
    var g = T ? T.cx : cx, sy = window.scrollY || 0;
    if (T) {
      if (T.bg) { g.fillStyle = T.bg; g.fillRect(0, 0, T.w, T.h); } else g.clearRect(0, 0, T.w, T.h);
      holes = T.holes;                                        // keep stars off the window's own text
    } else {
      cx.fillStyle = gridPat || "rgb(" + BG + ")";
      cx.fillRect(0, 0, W, H);
      holes = clears.map(function (c) {
        return [Math.floor(c[0] / P) - 2, Math.floor((c[1] - sy) / P) - 1, Math.ceil(c[2] / P) + 1, Math.ceil((c[3] - sy) / P)];
      });
    }
    // depth: every star is pushed away from the focal point, further on the nearer layers; while it is changing
    // stars may sit between art pixels (smooth), at rest they are back on the 2px grid
    var moving = !!dAnim, fx = cv.clientWidth * FOCUS[0] / P, fy = cv.clientHeight * FOCUS[1] / P, X, Y;
    if (QUIET) fy = Math.min(fy, 195 / P);
    for (var li = 0; li < LAYERS.length; li++) {
      var L = LAYERS[li], zs = 1 + depth * GAIN[li];
      var rise = QUIET ? RISE[li] / P : 0;
      var oy = Math.round((sy + CARRY) * L.speed / P);
      var i, s, x, y, k;
      for (i = 0; i < L.stars.length; i++) {
        s = L.stars[i];
        var lv = -1, ddx = 0, ddy = 0;
        if (s.dr && !still) {
          var ang = 2 * Math.PI * ((t + s.dph) % s.dp) / s.dp;
          ddx = Math.round(s.dr * Math.cos(ang)); ddy = Math.round(s.dr * .6 * Math.sin(ang));
        }
        for (x = s.x, k = 0; x < cols; x += TW, k++) {
          y = mod(s.y - oy + k * 377, TH) + ddy;   // copies past 2200px wide shift down so they never line up
          if (y >= rows) continue;
          X = x + ddx; Y = y;
          if (zs !== 1) {
            if (QUIET) {
              // Ease between grid-aligned endpoints. Never round a second time on landing.
              X += depth * Math.round((X - fx) * GAIN[li]);
              Y += depth * Math.round((Y - fy) * GAIN[li] - rise);
            } else {
              X = fx + (X - fx) * zs; Y = fy + (Y - fy) * zs;
              if (!moving) { X = Math.round(X); Y = Math.round(Y); }
            }
            if (X < -2 || Y < -2 || X > cols || Y > rows) continue;
          }
          if (blocked(X, Y)) continue;
          if (lv < 0) lv = level(s, t);
          g.fillStyle = (T ? s.n : s.c)[lv]; px(X, Y);
          if (s.d) { g.fillStyle = (T ? s.dn : s.d)[Math.min(3, lv + 1)]; px(X + 1, Y); }
        }
      }
      for (i = 0; i < L.sparks.length; i++) {
        k = L.sparks[i];
        y = mod(k.y - oy, TH);
        if (y >= rows + 3) continue;
        var st = sparkState(k, t), arm = st[0], ks = T ? k.sn : k.s;
        for (x = k.x; x < cols + 3; x += TW) {
          X = x; Y = y;
          if (zs !== 1) {
            if (QUIET) {
              // Ease between grid-aligned endpoints. Never round a second time on landing.
              X += depth * Math.round((X - fx) * GAIN[li]);
              Y += depth * Math.round((Y - fy) * GAIN[li] - rise);
            } else {
              X = fx + (X - fx) * zs; Y = fy + (Y - fy) * zs;
              if (!moving) { X = Math.round(X); Y = Math.round(Y); }
            }
            if (X < -3 || Y < -3 || X > cols + 3 || Y > rows + 3) continue;
          }
          if (blocked(X - 2, Y) || blocked(X + 2, Y) || blocked(X, Y - 2) || blocked(X, Y + 2)) continue;
          if (arm >= 1) {
            g.fillStyle = ks[arm >= 2 ? 1 : 2];
            px(X - 1, Y); px(X + 1, Y); px(X, Y - 1); px(X, Y + 1);
          }
          if (arm >= 2) {
            g.fillStyle = ks[3];
            px(X - 2, Y); px(X + 2, Y); px(X, Y - 2); px(X, Y + 2);
          }
          g.fillStyle = ks[st[1]]; px(X, Y);
        }
      }
      if (li === 0 && SKY.arcs) drawArcs(t, oy % Math.round(cv.clientHeight * 1.5 / P), sy, zs, fx, fy);   // the lines carry over too (wrapping after a very long way)
    }
    if (QUIET && !T) drawLandmarks(g, fx, fy, sy, moving);
    if (SKY.planet && !T && !QUIET) drawPlanet(sy);
  }

  // Daylight sky: long, gently curved dotted orbit lines whose dots slowly march along them, each with a
  // little shooting star that glides along it now and then (bright head, fading tail), like the reference.
  // Each line is [x0, y0, x1, y1, bend, anchor, delay]: x as fractions of the screen width; y as fractions
  // of the screen height (anchor 0, drifting with the far stars) or art px above the page bottom (anchor 1).
  function drawArcs(t, oy, sy, zs, fx, fy) {
    var vh = cv.clientHeight / P, gap = SKY.arcs.gap, A = SKY.arcs;
    var g = T ? T.cx : cx, bg = T ? NIGHT.bg : BG, lineCol = T ? NIGHT.arc : A.color, cometCol = T ? NIGHT.comet : A.comet;
    var march = still ? 0 : (t / 300) % gap;
    var pageBottom = (document.documentElement.scrollHeight - sy) / P;
    A.list.forEach(function (a) {
      var x0 = a[0] * cols, x1 = a[2] * cols, y0, y1;
      if (a[5]) { y0 = pageBottom + a[1]; y1 = pageBottom + a[3]; } else { y0 = a[1] * vh - oy; y1 = a[3] * vh - oy; }
      if (zs !== 1 && !a[5]) {                             // the lines in the sky move out with the far stars (the one by the planet stays with it)
        x0 = fx + (x0 - fx) * zs; x1 = fx + (x1 - fx) * zs; y0 = fy + (y0 - fy) * zs; y1 = fy + (y1 - fy) * zs;
        if (QUIET) { y0 -= depth * RISE[0] / P; y1 -= depth * RISE[0] / P; }
      }
      if (Math.max(y0, y1) < -20 || Math.min(y0, y1) > rows + 20) return;
      var dx = x1 - x0, dy = y1 - y0, len = Math.sqrt(dx * dx + dy * dy);
      var qx = (x0 + x1) / 2 + dy * a[4], qy = (y0 + y1) / 2 - dx * a[4];   // control point, bowed off the chord
      function at(u) { var v = 1 - u; return [Math.round(v * v * x0 + 2 * v * u * qx + u * u * x1), Math.round(v * v * y0 + 2 * v * u * qy + u * u * y1)]; }
      function put(q) { if (q[0] >= 0 && q[1] >= 0 && q[0] < cols && q[1] < rows && !blocked(q[0], q[1])) px(q[0], q[1]); }
      var L = len * 1.08, n = Math.ceil(L / gap), i;
      if (!QUIET) {                                                      // the dotted line itself (the quiet sky keeps only the shooting star that runs along it)
        g.fillStyle = mixTo(bg, lineCol, 1);
        for (i = 0; i <= n; i++) { var u = (i + march / gap) / n; if (u <= 1) put(at(u)); }
      }
      if (still) return;
      var travel = L / A.speed, cycle = travel + A.wait;                 // glide the whole line, then rest
      var head = ((t + a[6]) % cycle) * A.speed;                         // art px along the line
      for (i = A.tail - 1; i >= 0; i--) {
        var s = head - i;
        if (s < 0 || s > L) continue;
        var k = 1 - i / A.tail;
        g.fillStyle = mixTo(bg, cometCol, .15 + .85 * k * k);
        var q = at(s / L); put(q);
        if (i < 4) { g.fillStyle = mixTo(bg, cometCol, .45 * k); put([q[0], q[1] - 1]); }   // a slightly thicker head
      }
    });
  }
  // Daylight sky: the curve of a big pale planet along the very bottom of the page.
  function drawPlanet(sy) {
    var docH = document.documentElement.scrollHeight, viewH = cv.clientHeight;
    var base = (docH - sy) / P;                                   // page bottom, in art px from the top of the screen
    if (base - SKY.planet.h > rows) return;
    var mid = cols / 2, a = cols * .78, b = SKY.planet.depth;
    for (var x = 0; x < cols; x++) {
      var u = (x - mid) / a;
      if (Math.abs(u) >= 1) continue;
      var top = Math.round(base - SKY.planet.h + b - b * Math.sqrt(1 - u * u));
      for (var y = Math.max(0, top); y < Math.min(rows, base + 1); y++) {
        var d = y - top;
        cx.fillStyle = d < 2 ? SKY.planet.rim : d < 9 ? SKY.planet.band : SKY.planet.body;
        px(x, y);
      }
    }
  }

  // ---------- night windows ----------
  // The site's dark boxes are windows onto the same sky at night: each gets its own canvas, painted with the stars that
  // sit behind it on screen right now. So the stars keep their place while the box scrolls over them, as the page sky does.
  var PANE_SEL = ".goal-target, .results:not(:has(.goal-target)) .big.main, .mb-night:not(.mb-grow *), .mb-grow, .mb-ruler, .pf-statlist, .wt-trend:not(.mb-grow *), .wt-trend:not(.mb-grow *) .wt-foot, .rk-eg, .hb-game, .hb-device, .dial, .orm-night, .lvl-card, .tbl-night, .sx-rank-card, .sx-compare-panel, .sx-data, .sx-dirlist";
  // Longer than a screen: one canvas, a screen high at most, that stays in view as they go by. It holds one dot per CSS pixel:
  // the stars look the same and a phone paints it nine times faster. (.sx-dirlist: a list of dark buttons, sx.css.)
  var TALL = ".tbl-night, .sx-compare-panel, .sx-data, .sx-dirlist";
  var panes = [], scanDue = true, lastHoles = 0, lastThird = 0;
  function scan() {
    scanDue = false;
    var els;
    try { els = document.querySelectorAll(PANE_SEL); } catch (e) { els = document.querySelectorAll(".goal-target, .mb-night, .mb-ruler, .hb-game, .hb-device, .dial, .orm-night, .lvl-card, .tbl-night"); }
    panes = [].map.call(els, function (el) {
      var c = el.__sky, tall = el.matches(TALL), hold = el;
      if (!c || !el.contains(c)) {
        c = el.__sky = document.createElement("canvas");
        c.className = "sky-pane"; c.setAttribute("aria-hidden", "true");
        var cs = getComputedStyle(el), b = parseFloat(cs.borderTopWidth) || 0;
        // over the box's own background and border, under everything in it
        c.style.cssText = "position:absolute;left:" + -b + "px;top:" + -b + "px;width:calc(100% + " + 2 * b + "px);height:calc(100% + " + 2 * b + "px);border-radius:inherit;z-index:-1;pointer-events:none;display:block;visibility:hidden";      // until it is painted: an empty one is black, for a frame, on a box just shown
        if (cs.position === "static") el.style.position = "relative";
        el.style.isolation = "isolate";
        if (tall) {
          hold = document.createElement("div"); hold.className = "sky-tall"; hold.setAttribute("aria-hidden", "true");
          hold.style.cssText = c.style.cssText + ";overflow:clip;visibility:visible";
          c.style.cssText = "position:sticky;top:0;width:100%;height:min(100%,100vh);display:block;image-rendering:pixelated;visibility:hidden";
          el.appendChild(hold);
        }
        hold.appendChild(c);
        var glass = el.matches(".wt-trend, .wt-foot");      // only the stars: on a trip this card's ground is the moving surface (handoff.js)
        c.__cx = c.getContext("2d", { alpha: glass });
        c.__bg = glass ? "" : el.matches(".dial, .mb-ruler, .orm-night, .lvl-card, .tbl-night") ? cs.backgroundColor : "rgb(" + NIGHT.bg + ")";      // the panels of the rulers' own shade keep it
      }
      if (!el.__skyPane || el.__skyPane.c !== c) el.__skyPane = { el: el, c: c, k: tall ? 1 : 0, w: 0, h: 0, x: -1, y: -1, rel: null };
      return el.__skyPane;
    });
    lastHoles = 0;
  }
  // where the box's own text sits, so no star lands on a letter (a wide berth round numbers: a star beside one is a
  // decimal point, or Profile's "+")
  function paneHoles(p, r) {
    var far = p.el.matches(".dial, .mb-ruler, .lvl-card") ? 24 : p.el.matches(".mb-night, .pf-statlist, .wt-trend, .wt-foot") ? 20 : p.el.matches(".tbl-night") ? 14 : 0, tall = far / 4, out = [], w = document.createTreeWalker(p.el, NodeFilter.SHOW_TEXT), n, rg = document.createRange();
    while ((n = w.nextNode())) {
      if (!/\S/.test(n.nodeValue)) continue;
      rg.selectNodeContents(n);
      var qs = rg.getClientRects();
      for (var i = 0; i < qs.length; i++) if (qs[i].width && qs[i].height) out.push([qs[i].left - r.left - far, qs[i].top - r.top - tall, qs[i].right - r.left + far, qs[i].bottom - r.top + tall]);
    }
    [].forEach.call(p.el.querySelectorAll("[data-clear]"), function (e) {      // numbers drawn on a canvas: the page marks where they are
      var q = e.getBoundingClientRect(); if (q.width && q.height) out.push([q.left - r.left, q.top - r.top, q.right - r.left, q.bottom - r.top]);
    });
    [].forEach.call(p.el.querySelectorAll(".sx-ico, .sx-effect-mark, .sx-badge"), function (g) { var q = g.getBoundingClientRect(); if (q.width) out.push([q.left - r.left, q.top - r.top, q.right - r.left, q.bottom - r.top]); });
    p.rel = out;
  }
  function drawPanes(t, all) {
    if (scanDue) scan();
    if (!panes.length) return;
    var vw = window.innerWidth, vh = window.innerHeight, now = Date.now(), fresh = now - lastHoles > 600;
    // a ruler is on the move (dial.js): the windows that stand still take every third step, so the finger gets the rest
    var rushed = performance.now() - (window.bmRulerMoved || -1e4) < 150, third = all && t !== lastThird && t - lastThird >= 120 || t < lastThird;
    if (third) lastThird = t;
    for (var i = 0; i < panes.length; i++) {
      var p = panes[i], r = p.c.getBoundingClientRect(), k = p.k || dpr;
      if (!r.width || !r.height || r.bottom <= 0 || r.top >= vh || r.right <= 0 || r.left >= vw) continue;
      var w = Math.round(r.width * k), h = Math.round(r.height * k), moved = r.left !== p.x || r.top !== p.y;
      if (w !== p.w || h !== p.h) { p.c.width = p.w = w; p.c.height = p.h = h; moved = true; p.rel = null; }
      var b = p.el.getBoundingClientRect();
      if (!p.rel || fresh) paneHoles(p, b);
      if (!moved && (rushed ? !third : !all && !fresh)) continue;
      p.x = r.left; p.y = r.top;
      T = { cx: p.c.__cx, cell: P * k, ox: Math.round(r.left * k), oy: Math.round(r.top * k), w: w, h: h, bg: p.c.__bg,
        box: [r.left / P - 4, r.top / P - 4, r.right / P + 4, r.bottom / P + 4],
        holes: p.rel.filter(function (q) { return b.top + q[3] > 0 && b.top + q[1] < vh; }).map(function (q) { var g = p.k ? 5 : 0;      /* beside a name in a list, a star reads as a full stop */ return [Math.floor((b.left + q[0]) / P) - 1 - g, Math.floor((b.top + q[1]) / P) - 1, Math.ceil((b.left + q[2]) / P) + g, Math.ceil((b.top + q[3]) / P)]; }) };
      try { draw(t); } finally { T = null; }
      if (!p.on) { p.on = true; p.c.style.visibility = ""; }
    }
    if (fresh) lastHoles = now;
  }
  if (window.MutationObserver) new MutationObserver(function (all) {      // (a ruler redraws its picture with every frame of a drag: no new boxes in there)
    if (!scanDue) scanDue = all.some(function (m) { return !m.target.closest || !m.target.closest("svg"); });
  }).observe(document.documentElement, { childList: true, subtree: true });

  var lastStep = -1, lastY = -1;
  function frame() {
    var now = clock();
    var STEP = SKY.arcs ? 40 : 110;                  // twinkles step ~9x a second; shooting stars need ~25 frames a second
    var step = still ? 0 : Math.floor(now / STEP);
    var y = window.scrollY || 0;
    var redraw = stepDepth() || dirty || step !== lastStep || y !== lastY;   // every frame while the depth is changing
    if (redraw) {
      lastStep = step; lastY = y; dirty = false;
      draw(step * STEP);
    }
    drawPanes(step * STEP, redraw);                  // night windows follow every sky frame, and any frame in which they moved
    requestAnimationFrame(frame);
  }
  size();
  measure();
  armDepth();                                          // maybe arriving from another page of the site...
  var ST = window.bmSkyStart;                          // ...handoff.js (home page, calculators) says when the page showed, even if that was before this script ran
  if (ST) window.bmSkyGo(ST.move, ST.t0, ST.prog);
  else if (!window.bmHandoff) window.bmSkyGo(root.classList.contains("nav-in"));   // other pages: move only when coming from a page of the site
  // Once the page is about to show, its real scroll position is known (Back / Forward put it back): carry on from there.
  window.addEventListener("pagereveal", function () { CARRY = TOTAL - (window.scrollY || 0); dirty = true; });
  window.addEventListener("pageshow", function (e) {  // restored as it was left (Back / Forward): pick the sky up from the page just left
    if (!e.persisted) return;
    TOTAL = +store.get("bmSkyY") || 0; CARRY = TOTAL - (window.scrollY || 0);
    armDepth(); dirty = true;
    if (!window.bmHandoff) window.bmSkyGo(true);       // (on the home page and calculators handoff.js gives the go)
  });
  window.bmSkyMeasure = measure;                     // other scripts can ask for a re-measure after moving text
  draw(still ? 0 : Math.floor(clock() / (SKY.arcs ? 40 : 110)) * (SKY.arcs ? 40 : 110));   // paint once right away, before the first frame
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);
  window.addEventListener("load", measure);
  window.addEventListener("resize", function () { size(); measure(); });
  requestAnimationFrame(frame);
})();

// Typing, shared by the home tagline and the calculator subtitles. The line is split into what's typed,
// a cursor cell, and the rest: the full text is always in place (the rest just invisible), so nothing
// reflows, and the cursor is simply the next letter's own cell filled in, so it can't drift (iPhone
// Safari didn't keep a separately positioned cursor in step with the text).
window.bmTyper = function (el) {
  var full = el.textContent;
  el.innerHTML = '<span class="tl-on"></span><span class="tl-cur"></span><span class="tl-off"></span>';
  var on = el.children[0], cur = el.children[1], off = el.children[2];
  el.classList.add("typer");
  function show(n) {
    on.textContent = full.slice(0, n); cur.textContent = full.charAt(n); off.textContent = full.slice(n + 1);
    el.classList.toggle("end", n >= full.length);
  }
  show(0);
  return {
    caret: function (visible, blinking) { el.classList.toggle("caret", !!visible); el.classList.toggle("idle", !!blinking); },
    type: function (delay, done) {
      var n = 0;
      el.classList.add("caret"); el.classList.remove("idle");   // a steady cursor while typing...
      (function next() {
        show(++n);
        if (n >= full.length) { el.classList.add("idle"); if (done) done(); return; }   // ...blinking once it stops
        setTimeout(next, delay(full.charAt(n - 1)));
      })();
    }
  };
};

// Calculator pages: the first time you land on a page (per visit to the site), its subtitle types itself
// out once the page has appeared, then the "(...)" aside under it.
(function () {
  var lines = Array.prototype.filter.call(document.querySelectorAll("main .lede, main .lede-sub"), function (el) { return !el.children.length; });
  if (!lines.length || !window.requestAnimationFrame) return;
  if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  if (document.documentElement.classList.contains("bm-a")) return;   // arriving by the home <-> calculator trip: the description simply fades in, whole
  var key = "bmTyped:" + location.pathname;
  try { if (sessionStorage.getItem(key)) return; } catch (e) {}
  var typers = lines.map(window.bmTyper);
  typers[0].caret(true, true);                        // the cursor waits, blinking, at the start of the first line
  // about twice the home tagline's pace (the home page keeps its own, in hero.js), still pausing a beat after commas and full stops
  function speed(c) { return c === "." || c === "?" ? 140 : c === "," ? 85 : c === " " ? 45 : 26 + Math.random() * 14; }
  function line(i) {
    if (i >= typers.length) {
      try { sessionStorage.setItem(key, "1"); } catch (e) {}
      setTimeout(function () { typers[typers.length - 1].caret(false); }, 1500);
      return;
    }
    if (i) typers[i - 1].caret(false);
    typers[i].type(speed, function () { setTimeout(function () { line(i + 1); }, 320); });
  }
  function go() { line(0); }
  if (document.documentElement.classList.contains("loading")) {
    document.addEventListener("bloom:shown", function () { setTimeout(go, 500); }, { once: true });
  } else setTimeout(go, 1150);                        // arriving from another page: let it rise in first (day.css, nav-in)
})();

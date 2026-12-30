// The profile room: the approved observatory with the person's character hopping around it.
//
// Room-only art. The sprites, masks and manifest in /assets/room/ come straight from the supplied
// Bodymath_Character_Assets.js (writeFiles); observatory.png is the approved room image with the
// supplied floor repair pasted ONLY inside x=538, y=667, 155 x 271 (every other pixel is the original), and its
// flat lavender surround made transparent so the room sits straight on the page; the room's own pixels are unchanged.
// The customize screen keeps its own pixel characters (characters.js); nothing here touches them.
// Both read the same saved setting: profiles.character = { id, options }.
//
// Movement is the approved demo's controller: whole-body hops (0.48 s cycle, 82% in the air,
// lift = sin(PI * min(phase / 0.82, 1)) * 19 room px), 165 room px per second, a 20 px navigation grid
// with the demo's floor outline and furniture blockers, tap-to-go and gentle wandering.
// Everything is simulated in the room image's own 1254 x 1254 pixel space.
(function () {
  "use strict";
  var BASE = "/assets/room/", SIZE = 1254, ROOM_IMG = BASE + "observatory.png?v=2";

  // ---------- the site's characters and options -> the room art's regions and colours ----------
  // Site option ids stay authoritative. The option that matches the source art is drawn as "original"
  // (exact source pixels); the others use the same hex the customize screen uses for that option.
  var MAP = {
    tiny: { art: "tiny", regions: {
      hair: { brunette: "original", blonde: "#f3ecc2", black: "#2a292d" },
      shirt: { black: "original", white: "#f6f6f6", grey: "#8e8e94" } } },
    kiki: { art: "headphones", regions: {             // the headphones character ("04" on the sheets) is Kiki
      hair: { blonde: "original", silver: "#e7e8ef", brunette: "#7a3414", black: "#2c292b" },
      shorts: { blue: "original", black: "#2b2a2e", olive: "#a9b98d", pink: "#e86aa5" } } },
    oobi: { art: "oobi", regions: {
      body: { mint: "original", blue: "#9ed6fd", pink: "#fdbfdd" } }, antenna: ["bulb", "diamond", "star"] }
  };
  function appearanceFor(spec) {
    var C = window.BMCharacters, s = C && C.normalize ? C.normalize(spec || {}) : (spec || { id: "tiny", options: {} });
    var m = MAP[s.id] || MAP.tiny, look = {};
    Object.keys(m.regions).forEach(function (r) { look[r] = m.regions[r][s.options[r]] || "original"; });
    if (m.antenna) look.antenna = m.antenna.indexOf(s.options.antenna) >= 0 ? s.options.antenna : "bulb";
    return { art: m.art, look: look };
  }

  // ---------- images and recoloured atlases (shared by every room on the page) ----------
  var manifestP = null, imgs = {}, atlases = new Map();
  function manifest() {
    if (!manifestP) manifestP = fetch(BASE + "manifest.json").then(function (r) { if (!r.ok) throw Error("manifest"); return r.json(); });
    return manifestP;
  }
  function image(src) {
    if (!imgs[src]) imgs[src] = new Promise(function (res, rej) { var i = new Image(); i.onload = function () { res(i); }; i.onerror = rej; i.src = src; });
    return imgs[src];
  }
  // Mask-aware recolour, as in the supplied createRenderer(): only pixels inside a region mask change,
  // each mapped by its shade relative to the region's source median. Built once per look and cached.
  function atlas(M, art, look) {
    var key = art + JSON.stringify(look);
    if (atlases.has(key)) return Promise.resolve(atlases.get(key));
    var def = M.characters[art], v = (def.variants && def.variants[look.antenna || "bulb"]) || def;
    var names = [v.sprite].concat(Object.keys(v.masks).map(function (c) { return v.masks[c]; }));
    return Promise.all(names.map(function (n) { return image(BASE + n); })).then(function (loaded) {
      var by = {}; names.forEach(function (n, i) { by[n] = loaded[i]; });
      var cv = document.createElement("canvas"); cv.width = M.atlasSize[0]; cv.height = M.atlasSize[1];
      var g = cv.getContext("2d", { willReadFrequently: true }); g.drawImage(by[v.sprite], 0, 0);
      var px = null;
      Object.keys(v.masks).forEach(function (ch) {
        var hex = look[ch];
        if (!hex || hex === "original" || !/^#[0-9a-f]{6}$/i.test(hex)) return;
        if (!px) px = g.getImageData(0, 0, cv.width, cv.height);
        var rgb = [1, 3, 5].map(function (i) { return parseInt(hex.slice(i, i + 2), 16); }), src = def.palettes[ch].sourceMedian;
        var mc = document.createElement("canvas"); mc.width = cv.width; mc.height = cv.height;
        var mg = mc.getContext("2d", { willReadFrequently: true }); mg.drawImage(by[v.masks[ch]], 0, 0);
        var md = mg.getImageData(0, 0, cv.width, cv.height).data, d = px.data;
        for (var i = 0; i < d.length; i += 4) {
          var a = md[i + 3] / 255; if (!a) continue;
          for (var k = 0; k < 3; k++) {
            var t = Math.max(0, Math.min(255, rgb[k] + (d[i + k] - src[k]) * 0.6));
            d[i + k] = Math.round(d[i + k] * (1 - a) + t * a);
          }
        }
      });
      if (px) g.putImageData(px, 0, 0);
      if (atlases.size >= 24) atlases.delete(atlases.keys().next().value);
      atlases.set(key, cv);
      return cv;
    });
  }

  // ---------- the room's floor (from the approved demo) ----------
  var FLOOR = [[287, 601], [913, 601], [1170, 820], [917, 1060], [326, 1060], [81, 820]];
  var SOLIDS = [{ x0: 82, x1: 290, y0: 625, y1: 795 }, { x0: 760, x1: 940, y0: 590, y1: 745 }, { x0: 960, x1: 1170, y0: 620, y1: 772 }];
  function inside(x, y) {
    var hit = false;
    for (var i = 0, j = FLOOR.length - 1; i < FLOOR.length; j = i++) {
      var a = FLOOR[i], b = FLOOR[j];
      if (((a[1] > y) !== (b[1] > y)) && (x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0])) hit = !hit;
    }
    return hit;
  }
  function free(x, y) {
    return [[0, 0], [27, 0], [-27, 0], [0, 15], [0, -15]].every(function (o) { return inside(x + o[0], y + o[1]); }) &&
      !SOLIDS.some(function (o) { return x > o.x0 && x < o.x1 && y > o.y0 && y < o.y1; });
  }
  // screen-space angle -> facing (note: a different order from the atlas)
  var ANGLES = ["right", "frontRight", "front", "frontLeft", "left", "backLeft", "back", "backRight"];
  function facing(dx, dy) { return ANGLES[(Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8]; }

  // ---------- the stars out the window: they sparkle like the site's sky (sky.js) ----------
  // The five "+" stars painted in the window, found in observatory.png: their bounding boxes in room pixels.
  // Like the sky's sparkles it's stepped, not a smooth glow: every few seconds a star's arms grow one
  // 9 px square, hold, and shrink back (1, 2, 2, 2, 1), and between sparkles it briefly dips and comes back.
  var STARS = [[451, 249, 477, 279], [682, 295, 709, 324], [341, 335, 368, 363], [570, 363, 597, 392], [958, 363, 985, 392]].map(function (b, i) {
    return { x0: b[0], y0: b[1], x1: b[2], y1: b[3], cx: Math.round((b[0] + b[2]) / 2), cy: Math.round((b[1] + b[3]) / 2),
      per: 3200 + ((i * 1777) % 4200), ph: (i * 2311) % 7000 };
  });
  var STAR_WHITE = "#f4f2fb", WINDOW = "98, 88, 147", ARM = [1, 2, 2, 2, 1], DIP = [0.3, 0.6, 0.85, 0.6, 0.3], UNIT = 9;
  function drawStars(ctx, t) {
    STARS.forEach(function (k) {
      var u = ((t + k.ph) % k.per) / k.per;
      if (u < 0.25) {                                  // sparkle: arms reach one square further, then back
        var ext = (ARM[Math.floor(u / 0.05)] - 1) * UNIT;
        if (!ext) return;
        ctx.fillStyle = STAR_WHITE;
        ctx.fillRect(k.cx - 4, k.y0 - ext, 8, ext); ctx.fillRect(k.cx - 4, k.y1 + 1, 8, ext);
        ctx.fillRect(k.x0 - ext, k.cy - 4, ext, 8); ctx.fillRect(k.x1 + 1, k.cy - 4, ext, 8);
      } else if (u >= 0.55 && u < 0.7) {               // dip: fades out a few steps and back in
        ctx.fillStyle = "rgba(" + WINDOW + "," + DIP[Math.floor((u - 0.55) / 0.03)] + ")";
        ctx.fillRect(k.x0 - 1, k.y0 - 1, k.x1 - k.x0 + 3, k.y1 - k.y0 + 3);
      }
    });
  }

  function mount(spec) {
    var reduced = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
    // the room is a control (keys move the character), so the focusable wrapper is a named group; the canvas inside is
    // only its picture
    var el = document.createElement("div"); el.className = "pf-room";
    el.setAttribute("role", "group"); el.setAttribute("tabindex", "0");
    el.setAttribute("aria-label", "Your character's room"); el.setAttribute("aria-describedby", "pf-room-help");
    el.innerHTML = '<canvas class="pf-room-cv" width="' + SIZE + '" height="' + SIZE + '" role="img" aria-label="Your character in their room"></canvas>' +
      '<p class="sr-only" id="pf-room-help">Tap the floor to send them there. While the room is selected, arrow keys or W A S D move them.</p>' +
      '<p class="pf-room-msg" role="status" aria-live="polite"></p>';
    var cv = el.querySelector("canvas"), ctx = cv.getContext("2d"), msg = el.querySelector(".pf-room-msg");

    var M = null, room = null, sprite = null, cur = null, token = 0, dead = false, settled = false;   // settled: the character has loaded (or couldn't)
    var me = { x: 620, y: 927, face: "front", hop: 0, moving: false };
    // back on this tab he stands where he was left: the screen arrives as the copy of it (members.js), and he must not
    // jump when the real room takes over. Kept with those copies, so signing out clears it.
    var SPOT = "bm.mbSnap:room";
    try { var at = JSON.parse(sessionStorage.getItem(SPOT) || "null"); if (at && free(at.x, at.y)) { me.x = at.x; me.y = at.y; me.face = at.face; } } catch (e) {}
    function keepSpot() { try { sessionStorage.setItem(SPOT, JSON.stringify({ x: me.x, y: me.y, face: me.face })); } catch (e) {} }
    window.addEventListener("pagehide", keepSpot);
    var path = [], auto = !reduced, wait = 1, marker = null, keys = new Set();
    var raf = 0, last = null, onScreen = true, hopOnce = false, starClock = 0, lastPaint = -1e9;

    var roomFailed = false;
    function say(t) { if (!roomFailed) msg.textContent = t; }   // a missing room stays the message that's shown

    function pathTo(tx, ty) {
      if (!free(tx, ty)) return false;
      var sz = 20, N = 64, key = function (x, y) { return y * N + x; };
      var from = [Math.floor(me.x / sz), Math.floor(me.y / sz)], to = [Math.floor(tx / sz), Math.floor(ty / sz)];
      if (!free((to[0] + 0.5) * sz, (to[1] + 0.5) * sz)) {
        var near = [];
        for (var ax = -1; ax <= 1; ax++) for (var ay = -1; ay <= 1; ay++) { var nx = to[0] + ax, ny = to[1] + ay; if (free((nx + 0.5) * sz, (ny + 0.5) * sz)) near.push([nx, ny]); }
        near.sort(function (a, b) { return Math.hypot((a[0] + 0.5) * sz - tx, (a[1] + 0.5) * sz - ty) - Math.hypot((b[0] + 0.5) * sz - tx, (b[1] + 0.5) * sz - ty); });
        if (!near.length) return false; to = near[0];
      }
      var open = [from], cost = new Map([[key(from[0], from[1]), 0]]), prev = new Map(), closed = new Set(), found = false;
      while (open.length) {
        open.sort(function (a, b) { return (cost.get(key(a[0], a[1])) + Math.hypot(a[0] - to[0], a[1] - to[1])) - (cost.get(key(b[0], b[1])) + Math.hypot(b[0] - to[0], b[1] - to[1])); });
        var a = open.shift(), k = key(a[0], a[1]);
        if (closed.has(k)) continue; closed.add(k);
        if (a[0] === to[0] && a[1] === to[1]) { found = true; break; }
        for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++) {
          if (!dx && !dy) continue;
          var x = a[0] + dx, y = a[1] + dy;
          if (!free((x + 0.5) * sz, (y + 0.5) * sz)) continue;
          if (dx && dy && (!free((x + 0.5) * sz, (a[1] + 0.5) * sz) || !free((a[0] + 0.5) * sz, (y + 0.5) * sz))) continue;
          var nk = key(x, y), nc = cost.get(k) + Math.hypot(dx, dy);
          if (nc < (cost.has(nk) ? cost.get(nk) : Infinity)) { cost.set(nk, nc); prev.set(nk, a); open.push([x, y]); }
        }
      }
      if (!found) return false;
      var c = to, out = [];
      while (key(c[0], c[1]) !== key(from[0], from[1])) { out.push({ x: (c[0] + 0.5) * sz, y: (c[1] + 0.5) * sz }); c = prev.get(key(c[0], c[1])); if (!c) return false; }
      path = out.reverse(); marker = { x: (to[0] + 0.5) * sz, y: (to[1] + 0.5) * sz, t: 0 };
      return true;
    }

    function advance(dt) {
      me.moving = false;
      var dx = 0, dy = 0, speed = 165;
      keys.forEach(function (k) {
        if (k === "ArrowRight" || k === "d") dx++; if (k === "ArrowLeft" || k === "a") dx--;
        if (k === "ArrowUp" || k === "w") dy--; if (k === "ArrowDown" || k === "s") dy++;
      });
      if (dx || dy) {
        var len = Math.hypot(dx, dy), mx = dx / len * dt * speed, my = dy / len * dt * speed;   // diagonals at the same speed
        if (free(me.x + mx, me.y + my)) { me.x += mx; me.y += my; me.moving = true; me.face = facing(dx, dy); }
      } else if (path.length) {
        var t = path[0], ex = t.x - me.x, ey = t.y - me.y, d = Math.hypot(ex, ey), s = dt * speed;
        if (d <= s) { me.x = t.x; me.y = t.y; path.shift(); } else { me.x += ex / d * s; me.y += ey / d * s; me.face = facing(ex, ey); }
        me.moving = true; wait = 1.5;
      } else if (auto) {
        wait -= dt;
        if (wait <= 0) {
          for (var i = 0; i < 60; i++) { var x = 190 + Math.random() * 850, y = 680 + Math.random() * 340; if (Math.hypot(x - me.x, y - me.y) > 180 && pathTo(x, y)) break; }
          wait = 2;
        }
      }
      // hops: keep hopping while moving; on arrival the hop in progress finishes, then they stay grounded
      if (!reduced && (me.moving || me.hop > 0 || hopOnce)) {
        hopOnce = false; me.hop += dt / 0.48;
        if (me.hop >= 1) me.hop = me.moving ? me.hop % 1 : 0;
      } else if (reduced) me.hop = 0;
      if (marker) { marker.t += dt; if (!path.length && marker.t > 3) marker = null; }
    }

    function draw() {
      if (!room || !settled) return;                   // the first picture is the room with its character, never an empty room
      ctx.clearRect(0, 0, SIZE, SIZE);
      ctx.drawImage(room, 0, 0);
      if (!reduced) drawStars(ctx, starClock);
      if (marker && path.length) {
        ctx.strokeStyle = "#a596c1"; ctx.lineWidth = 3; ctx.globalAlpha = 0.55; ctx.beginPath();
        ctx.moveTo(marker.x, marker.y - 9); ctx.lineTo(marker.x + 17, marker.y); ctx.lineTo(marker.x, marker.y + 9); ctx.lineTo(marker.x - 17, marker.y);
        ctx.closePath(); ctx.stroke(); ctx.globalAlpha = 1;
      }
      if (!sprite) return;
      var lift = reduced ? 0 : Math.sin(Math.PI * Math.min(me.hop / 0.82, 1)) * 19;
      ctx.fillStyle = "#827398"; ctx.globalAlpha = 0.21 - lift * 0.003; ctx.beginPath();      // the soft grounded shadow
      ctx.ellipse(Math.round(me.x), Math.round(me.y), 43 - lift * 0.4, 12 - lift * 0.1, 0, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
      var def = M.characters[sprite.art], f = def.frames[me.face], sc = def.displayScale;      // one scale per character, fixed foot anchor
      ctx.save(); ctx.imageSmoothingEnabled = false;
      ctx.drawImage(sprite.atlas, f.rect[0], f.rect[1], f.rect[2], f.rect[3],
        Math.round(me.x - f.anchor[0] * sc), Math.round(me.y - f.anchor[1] * sc - lift), f.rect[2] * sc, f.rect[3] * sc);
      ctx.restore();
    }

    // ---------- the frame loop: only while the tab is visible, the room is on screen, and something is happening ----------
    function moving() { return !!sprite && (keys.size || path.length || me.hop > 0 || hopOnce || marker || (auto && !reduced)); }
    function busy() { return moving() || !reduced; }   // the stars keep sparkling (not with reduced motion)
    function frame(now) {
      raf = 0;
      if (dead || !onScreen || document.hidden) { last = null; return; }
      var dt = last == null ? 0 : Math.min((now - last) / 1000, 0.04);   // no jump after scrolling away or a hidden tab
      last = now; starClock += dt * 1000;
      var go = moving();
      if (sprite) advance(dt);
      // the character redraws every frame; the stars alone only need a new picture every ~110 ms
      if (go || moving() || starClock - lastPaint >= 110) { lastPaint = starClock; draw(); }
      if (busy()) raf = requestAnimationFrame(frame); else last = null;
    }
    function wake() { if (!raf && !dead && onScreen && !document.hidden && room && busy()) raf = requestAnimationFrame(frame); }

    // ---------- input ----------
    function roomPoint(e) { var r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) * SIZE / r.width, y: (e.clientY - r.top) * SIZE / r.height }; }
    var tap = null;                                    // a tap, told apart from a scroll: short, and the finger barely moved
    function onDown(e) { if (e.isPrimary === false || (e.pointerType === "mouse" && e.button !== 0)) return; tap = { x: e.clientX, y: e.clientY, t: Date.now() }; }
    function onMove(e) { if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 10) tap = null; }
    function cancelTap() { tap = null; }
    function onUp(e) {
      if (!tap || !room || !sprite) return;
      var quick = Date.now() - tap.t < 700; tap = null;
      if (!quick) return;
      var p = roomPoint(e);
      if (pathTo(p.x, p.y)) { auto = false; say(""); el.focus({ preventScroll: true }); wake(); }
      else say("Pick an open spot on the floor.");
    }
    var MOVE_KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "w", "a", "s", "d"];
    function onKey(e) {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      var k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (MOVE_KEYS.indexOf(k) < 0) return;
      if (!sprite) return;
      e.preventDefault(); keys.add(k); path = []; auto = false; wake();
    }
    function onKeyUp(e) { keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key); }
    function clearKeys() { keys.clear(); }
    cv.addEventListener("pointerdown", onDown);
    cv.addEventListener("pointermove", onMove);
    cv.addEventListener("pointerup", onUp);
    cv.addEventListener("pointercancel", cancelTap);
    cv.addEventListener("pointerleave", cancelTap);
    el.addEventListener("keydown", onKey);            // only while the room has focus
    el.addEventListener("keyup", onKeyUp);
    el.addEventListener("blur", clearKeys);
    window.addEventListener("blur", clearKeys);
    window.addEventListener("scroll", cancelTap, { passive: true });


    var io = window.IntersectionObserver ? new IntersectionObserver(function (es) { onScreen = es[es.length - 1].isIntersecting; if (onScreen) wake(); }) : null;
    if (io) io.observe(el);
    function onVis() { if (document.hidden) { if (raf) cancelAnimationFrame(raf); raf = 0; last = null; } else wake(); }
    document.addEventListener("visibilitychange", onVis);

    // ---------- loading ----------
    function set(spec) {
      var want = appearanceFor(spec);
      // the same look again (the page redrew while it was still loading): keep the load that's on its way. Counting
      // this call as "newer" made that load look stale, so the character was never drawn on a slow first visit.
      if (cur && cur.art === want.art && JSON.stringify(cur.look) === JSON.stringify(want.look)) return;
      var my = ++token;
      cur = want;
      el.setAttribute("data-character", want.art);
      manifest().then(function (m) { M = m; return atlas(m, want.art, want.look); }).then(function (a) {
        if (my !== token || dead) return;              // a newer choice arrived first: ignore this one
        sprite = { art: want.art, atlas: a }; settled = true; say(""); draw(); wake();
      }).catch(function () {
        if (my !== token || dead) return;
        sprite = null; settled = true; draw(); say("Your character couldn't load. Refresh to try again.");   // never stands in a different character
      });
    }
    image(ROOM_IMG).then(function (i) { if (dead) return; room = i; el.classList.add("is-ready"); draw(); wake(); })
      .catch(function () { if (!dead) { el.classList.add("is-failed"); say("The room couldn't load. Refresh to try again."); roomFailed = true; } });
    set(spec);

    return {
      el: el,
      set: set,
      // a little celebratory hop in place (after saving on the customize screen); data-expression is kept for tests
      happy: function () {
        el.setAttribute("data-expression", "happy"); setTimeout(function () { el.setAttribute("data-expression", "neutral"); }, 2200);
        if (!reduced) { hopOnce = true; wake(); }
      },
      effort: function (on) { el.setAttribute("data-expression", on ? "effort" : "neutral"); },   // room art has no faces; kept so callers and tests work
      destroy: function () {
        dead = true; if (raf) cancelAnimationFrame(raf); raf = 0;
        cv.removeEventListener("pointerdown", onDown); cv.removeEventListener("pointermove", onMove); cv.removeEventListener("pointerup", onUp);
        cv.removeEventListener("pointercancel", cancelTap); cv.removeEventListener("pointerleave", cancelTap);
        el.removeEventListener("keydown", onKey); el.removeEventListener("keyup", onKeyUp); el.removeEventListener("blur", clearKeys);
        window.removeEventListener("blur", clearKeys); window.removeEventListener("scroll", cancelTap);
        document.removeEventListener("visibilitychange", onVis);
        window.removeEventListener("pagehide", keepSpot);
        if (io) io.disconnect();
        if (el.parentNode) el.parentNode.removeChild(el);
      },
      // for tests and checks only
      _state: function () { return { x: me.x, y: me.y, face: me.face, hop: me.hop, auto: auto, path: path.length, running: !!raf, art: sprite && sprite.art }; },
      _place: function (x, y, face) { me.x = x; me.y = y; me.face = face || me.face; me.hop = 0; path = []; auto = false; draw(); },
      _draw: draw
    };
  }

  window.BMRoom = { mount: mount, appearanceFor: appearanceFor, SIZE: SIZE,
    // for tests and checks only: the recoloured atlas for a look, and the room image
    _atlas: function (art, look) { return manifest().then(function (m) { return atlas(m, art, look); }); },
    _roomImage: function () { return image(ROOM_IMG); } };
})();

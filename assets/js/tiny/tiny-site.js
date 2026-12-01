// Tiny on the website: draws him from his own artwork (tiny-data.js) with his own runtime (tiny.js).
// Nothing here redraws or reshapes him; it only places the 96x96 pose tile on a canvas at a whole number of
// device pixels per art pixel (smoothing off), and plays his movements at 12fps like the lab does.
//
//   BloomTiny.ready()                         -> Promise (images decoded, renderer built)
//   var a = BloomTiny.actor(box, footX, footY) // canvas inside `box`, his floor anchor at (footX, footY) CSS px
//   a.play(action, { facing, expression, duration, from, loop, fromFacing, toFacing, fullTurn }) -> Promise
//   a.hold(action, t, opts)                   // one still pose
(function () {
  "use strict";
  var FPS = 12;
  var DPR = window.devicePixelRatio || 1;
  var K = Math.max(1, Math.round(DPR));     // device pixels per art pixel (always whole)
  var CSS = K / DPR;                         // CSS pixels per art pixel
  var renderer = null, readyP = null, actors = [], raf = 0;
  var BUILT_IN_LOOPS = { idle: 1, walk: 1, run: 1 };   // time-driven: their clocks just keep running

  // Website-only motions, made from Tiny's existing parts and the runtime's own pose fields and shaker prop
  // (registerClips format; no new artwork). Hand positions are solved with his rig's shoulder (front view).
  function siteClips() {
    var hand = function (x, y) { return Tiny.ik([25, 29], [x, y], 4, 3, 1); };
    var low = hand(27, 34), high = hand(27, 31);               // low = where his drink starts and ends
    var hold = function (at, expression) { return { at: at, arms: [0, low[0]], elbows: [0, low[1]], prop: "shaker", propAngle: 0, expression: expression }; };
    var shake = [], pumps = 6;
    for (var i = 0; i <= pumps * 2; i++) {
      var h = i % 2 ? high : low;
      shake.push({ at: i / (pumps * 2), arms: [0, h[0]], elbows: [0, h[1]], prop: "shaker", propAngle: 0, expression: "effort" });
    }
    return {
      "shaker-hold": { label: "Hold shaker", description: "Stand with the shaker", duration: 1, facing: "front", loop: false,
        keys: [hold(0, "neutral"), hold(0.9, "neutral"), hold(0.95, "blink"), hold(1, "neutral")] },
      "shaker-shake": { label: "Shake", description: "Shake the shaker", duration: 1.5, facing: "front", loop: false, keys: shake }
    };
  }

  function ready() {
    if (readyP) return readyP;
    readyP = Promise.all(Object.keys(TINY_DATA.images).map(function (key) {
      var im = new Image();
      im.src = TINY_DATA.images[key];
      return (im.decode ? im.decode() : new Promise(function (r) { im.onload = r; })).then(function () { return [key, im]; });
    })).then(function (pairs) {
      var images = {};
      pairs.forEach(function (p) { images[p[0]] = p[1]; });
      renderer = new Tiny.Renderer({ rig: TINY_DATA.rig, images: images, createCanvas: function (w, h) {
        var c = document.createElement("canvas"); c.width = w; c.height = h; return c;
      } });
      Tiny.registerClips(TINY_DATA.customClips || {});
      Tiny.registerClips(siteClips());
      return renderer;
    });
    return readyP;
  }

  function Actor(box, footX, footY) {
    var c = document.createElement("canvas");
    c.width = 96 * K; c.height = 96 * K;
    c.setAttribute("aria-hidden", "true");
    c.style.cssText = "position:absolute;display:block;pointer-events:none;width:" + 96 * CSS + "px;height:" + 96 * CSS + "px";
    this.canvas = c;
    this.ctx = c.getContext("2d");
    this.clip = null;
    this.last = "";
    this.place(footX, footY);
    box.appendChild(c);
    actors.push(this);
  }
  // His floor anchor in the 96x96 tile is (48, 74).
  Actor.prototype.place = function (footX, footY) {
    this.canvas.style.left = footX - 48 * CSS + "px";
    this.canvas.style.top = footY - 74 * CSS + "px";
  };
  Actor.prototype.play = function (action, o) {
    o = o || {};
    var self = this;
    if (this.clip && this.clip.resolve) this.clip.resolve(false);         // interrupted
    return new Promise(function (resolve) {
      var A = Tiny.ACTIONS[action];
      self.clip = { action: action, o: o, duration: o.duration || A.duration, loop: o.loop != null ? o.loop : A.loop,
        start: performance.now() - (o.from || 0) * 1000, fixed: null, resolve: resolve };
      self.draw(true);
      wake();
    });
  };
  Actor.prototype.hold = function (action, t, o) {
    if (this.clip && this.clip.resolve) this.clip.resolve(false);
    o = o || {};
    this.clip = { action: action, o: o, duration: o.duration || Tiny.ACTIONS[action].duration, loop: false, fixed: t, resolve: null };
    this.draw(true);
  };
  Actor.prototype.draw = function (force) {
    var c = this.clip;
    if (!c || !renderer) return;
    var t = c.fixed != null ? c.fixed : Math.floor((performance.now() - c.start) / 1000 * FPS) / FPS, done = false;
    if (c.fixed == null && !c.loop && t >= c.duration) { t = c.duration; done = true; }
    if (c.loop && !BUILT_IN_LOOPS[c.action]) t = t % c.duration;
    var key = c.action + "|" + t;
    if (!force && key === this.last) return;
    this.last = key;
    var p = Tiny.pose(c.action, t, { duration: c.duration, facing: c.o.facing, expression: c.o.expression,
      fromFacing: c.o.fromFacing, toFacing: c.o.toFacing, fullTurn: c.o.fullTurn });
    var tile = renderer.renderPose(p), g = this.ctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.imageSmoothingEnabled = false;
    g.drawImage(tile, 0, 0, 96, 96, 0, 0, 96 * K, 96 * K);
    if (done) { var r = c.resolve; c.fixed = t; c.resolve = null; if (r) r(true); }
  };

  function moving() { return actors.some(function (a) { return a.clip && a.clip.fixed == null; }); }
  function tick() {
    raf = 0;
    actors.forEach(function (a) { if (a.clip && a.clip.fixed == null) a.draw(false); });
    if (moving()) raf = requestAnimationFrame(tick);
  }
  function wake() { if (!raf) raf = requestAnimationFrame(tick); }

  window.BloomTiny = {
    ready: ready,
    actor: function (box, footX, footY) { return new Actor(box, footX, footY); },
    scale: CSS,                                  // CSS px per art pixel
    wait: function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  };
})();

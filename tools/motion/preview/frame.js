// Runs inside every phone, before the site's own code. BEFORE and AFTER get exactly the same copy: it plays the demo, slows
// the clock for 0.5x and keeps the page in its frame. It changes nothing about how the site moves.
(function () {
  var W = window, D = document, V = W.__V, NULL = function () {};

  // ---- each phone is a visitor of its own: nothing saved, nothing loaded from outside, no links followed
  function mem() { var m = {}; return { getItem: function (k) { return k in m ? m[k] : null; }, setItem: function (k, v) { m[k] = String(v); }, removeItem: function (k) { delete m[k]; }, key: function () { return null; }, clear: function () { m = {}; }, length: 0 }; }
  ["localStorage", "sessionStorage"].forEach(function (k) { try { Object.defineProperty(W, k, { value: mem(), configurable: true }); } catch (e) {} });
  Object.defineProperty(HTMLScriptElement.prototype, "src", { set: function () { this.type = "off"; }, get: function () { return ""; } });
  Object.defineProperty(HTMLLinkElement.prototype, "href", { set: function () {}, get: function () { return ""; } });
  var html = Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML");
  Object.defineProperty(Element.prototype, "innerHTML", { configurable: true, get: html.get, set: function (v) { html.set.call(this, typeof v === "string" && v.indexOf("/assets/") > -1 ? V.inline(v) : v); } });
  W.addEventListener("click", function (e) { var a = e.target.closest && e.target.closest("a[href]"); if (a) { e.preventDefault(); e.stopPropagation(); } }, true);
  // A shared preview may not allow forms, and then the browser swallows Calculate: hand the page the same submit event ourselves.
  W.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("button"), f = b && b.type === "submit" && b.form; if (!f || e.defaultPrevented || b.disabled) return;
    e.preventDefault(); f.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: b }));
  });

  // ---- the clock: at 0.5x every timer, frame and animation runs at half speed
  var now0 = performance.now.bind(performance), raf0 = W.requestAnimationFrame.bind(W), st0 = W.setTimeout.bind(W), si0 = W.setInterval.bind(W);
  var rate = 1, rb = now0(), vb = rb;
  function vt(r) { return vb + (r - rb) * rate; }
  performance.now = function () { return vt(now0()); };
  W.requestAnimationFrame = function (f) { return raf0(function (t) { f(vt(t)); }); };
  W.setTimeout = function (f, ms) { var a = [].slice.call(arguments, 2); return st0(function () { typeof f === "function" ? f.apply(W, a) : 0; }, (ms || 0) / rate); };
  W.setInterval = function (f, ms) { return si0(f, (ms || 0) / rate); };
  function pace(a) { if (a.playbackRate !== rate) a.playbackRate = rate; }
  function paceAll() { D.getAnimations().forEach(pace); }
  function setRate(x) { if (x === rate) return; var r = now0(); vb = vt(r); rb = r; rate = x; paceAll(); }
  var animate0 = Element.prototype.animate;
  Element.prototype.animate = function () { var a = animate0.apply(this, arguments); if (rate !== 1) a.playbackRate = rate; return a; };
  (function slow() { raf0(function () { if (rate !== 1) paceAll(); slow(); }); })();

  // ---- scrolling: the browser's own glide at 1x. It can't be slowed, so at 0.5x its measured curve is replayed.
  var CURVE = [0, .001, .003, .013, .034, .071, .136, .249, .398, .525, .62, .69, .746, .79, .828, .858, .884, .905, .924, .939, .953, .964, .973, .98, .986, .991, .995, .998, .999, 1];
  var scroll0 = W.scrollTo.bind(W), gliding = 0;
  function glide(y) {
    var root = D.documentElement; y = Math.max(0, Math.min(y, root.scrollHeight - W.innerHeight));
    if (quiet) return scroll0({ top: y, behavior: "instant" });
    if (rate === 1) return scroll0({ top: y, behavior: "smooth" });
    var from = W.scrollY, t0 = performance.now(), dur = 16.6 * Math.sqrt(Math.abs(y - from)) || 1, me = ++gliding;
    (function f() {
      if (me !== gliding) return;
      var k = Math.min(1, (performance.now() - t0) / dur) * (CURVE.length - 1), i = Math.floor(k), p = CURVE[i] + ((CURVE[i + 1] || 1) - CURVE[i]) * (k - i);
      scroll0({ top: from + (y - from) * p, behavior: "instant" }); if (k < CURVE.length - 1) W.requestAnimationFrame(f);
    })();
  }
  Element.prototype.scrollIntoView = function (o) {      // (the browser's own would scroll this preview page as well)
    o = o || {}; var r = this.getBoundingClientRect(), y = W.scrollY + r.top - (parseFloat(getComputedStyle(this).scrollMarginTop) || 0);
    if (o.block === "center") y = W.scrollY + r.top + r.height / 2 - W.innerHeight / 2;
    o.behavior === "smooth" ? glide(y) : scroll0({ top: y, behavior: "instant" });
  };
  W.scrollBy = function (a, b) { var t = typeof a === "object" ? a.top || 0 : b; a && a.behavior === "smooth" ? glide(W.scrollY + t) : scroll0({ top: W.scrollY + t, behavior: "instant" }); };
  var focus0 = HTMLElement.prototype.focus; HTMLElement.prototype.focus = function () { focus0.call(this, { preventScroll: true }); };

  // ---- going back to the start of a demo happens with motion off, through the site's own reduced-motion paths
  var quiet = false, mm0 = W.matchMedia.bind(W);
  W.matchMedia = function (q) { return quiet && /reduced-motion: reduce/.test(q) ? { matches: true, media: q, addEventListener: NULL, removeEventListener: NULL } : mm0(q); };
  function settle() { D.getAnimations().forEach(function (a) { try { if (isFinite(a.effect.getComputedTiming().endTime)) a.finish(); } catch (e) {} }); }
  function frames(n) { return new Promise(function (r) { (function f() { n-- > 0 ? raf0(f) : r(); })(); }); }

  // ---- the finger: a dot, the site's own pressed look while it is down, then a real click
  var dot, script = 0, playing = false;
  var $ = function (s, i) { return D.querySelectorAll(s)[i || 0]; };
  function copyPressed() {      // every :active rule on the page, also under a class the demo can switch on
    [].forEach.call(D.styleSheets, function (s) { try { walk(s); } catch (e) {} });
    function walk(s) {
      for (var i = s.cssRules.length - 1; i >= 0; i--) {
        var r = s.cssRules[i];
        if (r.selectorText && r.selectorText.indexOf(":active") > -1) s.insertRule(r.selectorText.replace(/:active/g, ".pv-down") + "{" + r.style.cssText + "}", i + 1);
        else if (r.cssRules && r.cssRules.length && !r.selectorText) walk(r);
      }
    }
  }
  function tap(el, hold) {
    var r = el.getBoundingClientRect(), me = script, line = [];
    dot.style.left = Math.min(r.left + r.width / 2, W.innerWidth - 40) + "px"; dot.style.top = r.top + r.height / 2 + "px";
    try { dot.hidePopover(); dot.showPopover(); } catch (e) {} dot.className = "on";
    for (var n = el; n && n.classList; n = n.parentNode) { n.classList.add("pv-down"); line.push(n); }
    W.setTimeout(function () {
      line.forEach(function (n) { n.classList.remove("pv-down"); }); dot.className = "";
      if (me === script) { el.click(); if (D.activeElement && D.activeElement !== D.body && !D.querySelector("dialog[open]")) D.activeElement.blur(); }
    }, hold || 110);
  }

  // ---- the demos. at: where the page is scrolled to. steps: [when, what the finger does]
  var hours = function (i) { return function () { return $("[data-name=hours] button", i); }; };
  var DEMOS = {
    "01": { at: function () { return top_("main .faq") - 40; }, steps: [[500, function () { return $("main .faq summary"); }], [1700, function () { return $("main .faq summary"); }], [2700, function () { return $("main .faq summary", 1); }], [2930, function () { return $("main .faq summary", 1); }]], ms: 3700 },
    "02": { at: function () { return top_("#form [type=submit]") - 540; }, steps: [[600, function () { return $("#form [type=submit]"); }]], ms: 2600 },
    "03": { at: function () { return top_("[data-name=sex]") - 14; }, steps: [[500, function () { return $("[data-name=sex] button", 1); }, 320], [1500, hours(2), 320], [2500, function () { return $("main .info"); }, 320], [3500, function () { return $("main .info"); }, 320]], ms: 4300 },
    "04": { at: function () { return top_("[data-name=sex]") - 14; }, steps: [[500, function () { return $("[data-name=sex] button", 1); }], [1600, function () { return $("[data-name=sex] button", 0); }], [2700, hours(1)], [3500, hours(2)]], ms: 4300 },
    "05": { at: function () { return top_("[data-name=hours]") - 30; }, result: true, steps: [[700, hours(2)]], ms: 2100 },
    "06": { steps: [[500, function () { return $("[data-act=sheet]"); }], [2100, function () { return $("dialog .mb-x"); }]], ms: 3300 },
    "07": { at: function () { return top_("main .info") - 150; }, steps: [[500, function () { return $("main .info"); }], [1700, function () { return $("main .info"); }]], ms: 2400 },
    all: { at: function () { return top_("[data-name=hours]") - 70; }, steps: [[500, hours(2)], [1300, function () { return $("#form [type=submit]"); }], [3500, function () { glide(top_("[data-name=hours]") - 70); }], [4700, hours(1)]], ms: 6000 }
  };
  function top_(s) { return $(s).getBoundingClientRect().top + W.scrollY; }
  var demo = DEMOS[V.item];
  function type(v) { var w = $("#weight"); w.value = v; w.dispatchEvent(new Event("input", { bubbles: true })); }

  async function reset() {
    script++; playing = false; gliding++; quiet = true;
    dot.className = ""; [].forEach.call(D.querySelectorAll(".pv-down"), function (n) { n.classList.remove("pv-down"); });
    settle(); await frames(2); settle(); await frames(1);
    if (V.item === "06") { [].forEach.call(D.querySelectorAll("dialog"), function (d) { d.close(); d.remove(); }); scroll0({ top: 0, behavior: "instant" }); }
    else {
      D.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      [].forEach.call(D.querySelectorAll("main details[open]"), function (d) { d.open = false; });
      if ($("[data-name=sex] button").getAttribute("aria-pressed") !== "true") $("[data-name=sex] button").click();
      if (hours(0)().getAttribute("aria-pressed") !== "true") hours(0)().click();
      type("181"); type("180");      // an answer that changed: no result on screen
      if (demo.result) $("#form [type=submit]").click();
      [].forEach.call(D.querySelectorAll("#results *"), function (n) { delete n.__counted; });      // each replay is a first calculation: numbers count from 0
      settle(); await frames(1); scroll0({ top: Math.max(0, demo.at()), behavior: "instant" });
    }
    settle(); await frames(3); settle(); quiet = false;
  }
  function go() {
    var me = ++script; playing = true;
    demo.steps.forEach(function (s) { W.setTimeout(function () { if (me !== script) return; var el = s[1](); if (el) tap(el, s[2]); }, s[0]); });
    W.setTimeout(function () { if (me === script) { playing = false; say("done"); } }, demo.ms);
  }
  function say(ev) { W.parent.postMessage({ pv: 1, id: V.id, ev: ev }, "*"); }
  // A real tap takes over from the demo.
  W.addEventListener("click", function (e) { if (e.isTrusted && playing) { script++; playing = false; say("done"); } }, true);
  W.addEventListener("message", function (e) {
    var m = e.data; if (!m || !m.pv || e.source !== W.parent) return;
    if (m.cmd === "reset") { setRate(1); reset().then(function () { setRate(m.rate || 1); say("ready"); }); }
    if (m.cmd === "go") raf0(go);
    if (m.cmd === "rate") setRate(m.rate);
  });
  W.addEventListener("load", function () {
    dot = D.createElement("i"); dot.id = "pv-dot"; try { dot.popover = "manual"; } catch (e) {} D.documentElement.appendChild(dot); try { dot.showPopover(); } catch (e) {}
    copyPressed();
    if (W.__member) W.__member();
    (D.fonts ? D.fonts.ready : Promise.resolve()).then(function () { st0(function () { say("loaded"); }, 60); });
  });
  W.bloomShow = function () { D.dispatchEvent(new Event("bloom:shown")); };
  W.__pv = { rate: function () { return rate; } };
})();

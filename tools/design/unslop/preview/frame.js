// Runs inside every frame, before the site's own code. BEFORE and AFTER get exactly the same copy. It stands in for what a preview
// frame doesn't have (an address, storage, a network), carries out the steps that open a view, plays the finger, slows the clock
// for 0.5x, and tells the other side what you did so both stay in step. It changes nothing about how the site looks or moves.
(function () {
  "use strict";
  var W = window, D = document, V = W.__V, quiet = true;
  var say = function (ev, o) { W.parent.postMessage(Object.assign({ pv: 1, id: V.id, ev: ev }, o), "*"); };

  // ---- an address of its own
  var LOC = W.__LOC = (function () {
    var u = new URL(V.path, "https://www.bodymath.io"), o = {};
    ["pathname", "search", "origin", "hostname", "host", "protocol"].forEach(function (k) { Object.defineProperty(o, k, { get: function () { return u[k]; } }); });
    Object.defineProperty(o, "href", { get: function () { return u.href; }, set: go });
    Object.defineProperty(o, "hash", { get: function () { return u.hash; }, set: function (h) { u.hash = h; W.dispatchEvent(new Event("hashchange")); } });
    o.assign = go; o.replace = go; o.reload = function () { go(u.href); }; o.toString = function () { return u.href; };
    o.__set = function (x) { u = new URL(x, u.href); };
    return o;
    function go(x) { var n = new URL(x, u.href); if (n.origin !== u.origin) return; if (n.pathname === u.pathname && n.search === u.search && n.hash) { u = n; return; } say("nav", { path: n.pathname + n.search, ss: dump(ss), ls: dump(ls) }); }
  })();
  var stack = [], state = null;
  history.replaceState = function (s, t, x) { state = s; if (x) LOC.__set(x); };
  history.pushState = function (s, t, x) { stack.push([state, LOC.href]); state = s; if (x) LOC.__set(x); };
  history.back = function () { var p = stack.pop(); if (!p) { say("nav", { path: "/", ss: dump(ss), ls: dump(ls) }); return; } state = p[0]; LOC.__set(p[1]); W.setTimeout(function () { W.dispatchEvent(new PopStateEvent("popstate", { state: state })); }, 0); };
  Object.defineProperty(history, "state", { configurable: true, get: function () { return state; } });
  ["pathname", "origin", "host", "hostname", "search", "hash", "href"].forEach(function (k) {      // links resolve against that address
    var P = HTMLAnchorElement.prototype, d = Object.getOwnPropertyDescriptor(P, k);
    Object.defineProperty(P, k, { configurable: true, set: d.set, get: function () { var h = this.getAttribute("href"); if (h == null) return ""; try { return new URL(h, LOC.href)[k]; } catch (e) { return ""; } } });
  });

  // ---- storage of its own, and nothing kept
  function mem(seed) {
    var m = new Map(Object.entries(seed || {}));
    return { getItem: function (k) { return m.has(String(k)) ? m.get(String(k)) : null; }, setItem: function (k, v) { m.set(String(k), String(v)); }, removeItem: function (k) { m.delete(String(k)); }, clear: function () { m.clear(); }, key: function (i) { return Array.from(m.keys())[i] || null; }, get length() { return m.size; }, __all: function () { return Object.fromEntries(m); } };
  }
  function dump(s) { return s.__all(); }
  var ls = mem(V.ls), ss = mem(V.ss);
  Object.defineProperty(W, "localStorage", { value: ls, configurable: true }); Object.defineProperty(W, "sessionStorage", { value: ss, configurable: true });
  try { Object.defineProperty(navigator, "locks", { configurable: true, value: { request: function (n, o, f) { return Promise.resolve((f || o)({ name: n, mode: "exclusive" })); } } }); } catch (e) {}
  try { Object.defineProperty(D, "cookie", { configurable: true, get: function () { return ""; }, set: function () {} }); } catch (e) {}

  // ---- files: pictures are here already, the rest is asked of the page around this frame
  var asks = {}, seq = 0;
  function ask(p) { return new Promise(function (r) { asks[++seq] = r; say("ask", { n: seq, path: p }); }); }
  var bare = function (u) { return String(u).replace(/^https:\/\/www\.bodymath\.io/, "").replace(/[?#].*$/, ""); };
  var pic = function (u) { return typeof u === "string" && V.pics[bare(u)] || u; };
  var inline = function (s) { return typeof s === "string" && s.indexOf("/assets/") > -1 ? s.replace(/\/assets\/[\w.\/-]+\.(?:svg|png|webp)(\?v=\w+)?/g, function (m) { return V.pics[bare(m)] || m; }) : s; };
  function hook(P, k, f) { var d = Object.getOwnPropertyDescriptor(P, k); Object.defineProperty(P, k, { configurable: true, enumerable: true, get: d.get, set: function (v) { f.call(this, v, d.set); } }); }
  hook(HTMLImageElement.prototype, "src", function (v, set) { set.call(this, pic(v)); });
  hook(Element.prototype, "innerHTML", function (v, set) { set.call(this, inline(v)); });
  hook(Element.prototype, "outerHTML", function (v, set) { set.call(this, inline(v)); });
  var iah = Element.prototype.insertAdjacentHTML; Element.prototype.insertAdjacentHTML = function (w, h) { iah.call(this, w, inline(h)); };
  var sa = Element.prototype.setAttribute; Element.prototype.setAttribute = function (k, v) { if (this instanceof HTMLScriptElement && k === "src") { this.src = v; return; } sa.call(this, k, k === "src" || k === "style" ? inline(String(v)) : v); };
  var sp = CSSStyleDeclaration.prototype.setProperty; CSSStyleDeclaration.prototype.setProperty = function (k, v, i) { sp.call(this, k, inline(v), i || ""); };
  ["backgroundImage", "background", "maskImage", "webkitMaskImage", "cssText"].forEach(function (k) { if (Object.getOwnPropertyDescriptor(CSSStyleDeclaration.prototype, k)) hook(CSSStyleDeclaration.prototype, k, function (v, set) { set.call(this, inline(v)); }); });
  Object.defineProperty(HTMLScriptElement.prototype, "src", { configurable: true, get: function () { return this.__src || ""; }, set: function (v) {
    var s = this; s.__src = String(v); if (s.isConnected) return; s.__type = s.type; s.type = "x-wait";
    ask(bare(v)).then(function (t) {
      (function put() {
        if (!s.isConnected) return st0(put, 4);
        if (t == null) { s.dispatchEvent(new Event("error")); return; }
        var n = D.createElement("script"); n.textContent = t; D.head.appendChild(n); s.dispatchEvent(new Event("load"));
      })();
    });
  } });
  hook(HTMLLinkElement.prototype, "href", function (v) {
    var l = this; l.setAttribute("data-href", v);
    W.queueMicrotask(function () { if (l.rel !== "stylesheet") return; ask(bare(v)).then(function (t) {
      (function put() { if (!l.isConnected) return st0(put, 4); if (t != null) { var n = D.createElement("style"); n.textContent = t; l.after(n); } l.dispatchEvent(new Event(t == null ? "error" : "load")); })();
    }); });
  });
  W.fetch = function (r, o) {
    var u = typeof r === "string" ? r : r.url || String(r); o = o || {};
    if (/^https:\/\/[a-z]+\.supabase\.co\//.test(u)) {
      if (!W.__SB) return Promise.resolve(new Response('{"message":"signed out"}', { status: 401, headers: { "Content-Type": "application/json" } }));
      var h = {}; new Headers(o.headers || (r.headers)).forEach(function (v, k) { h[k] = v; });
      return W.__SB.handle({ method: o.method || r.method || "GET", url: u, headers: h, body: o.body == null ? null : String(o.body) }).then(function (a) { return new Response(a.status === 204 ? null : a.body, { status: a.status || 200, headers: a.headers || { "Content-Type": a.contentType || "application/json" } }); });
    }
    return ask(bare(u)).then(function (t) { return t == null ? new Response("", { status: 404 }) : new Response(t, { status: 200 }); });
  };
  navigator.sendBeacon = function () { return true; };

  // ---- the clock: at 0.5x every timer, frame and animation runs at half speed; while a view is being set up, 30 times faster
  var now0 = performance.now.bind(performance), raf0 = W.requestAnimationFrame.bind(W), st0 = W.setTimeout.bind(W), si0 = W.setInterval.bind(W);
  var rate = V.fast ? 30 : 1, rb = now0(), vb = rb;
  function vt(r) { return vb + (r - rb) * rate; }
  performance.now = function () { return vt(now0()); };
  W.requestAnimationFrame = function (f) { return raf0(function (t) { f(vt(t)); }); };
  W.setTimeout = function (f, ms) { var a = [].slice.call(arguments, 2); return st0(function () { if (typeof f === "function") f.apply(W, a); }, (ms || 0) / rate); };
  W.setInterval = function (f, ms) { return si0(f, (ms || 0) / rate); };
  function pace(a) { try { if (a.playbackRate !== rate) a.playbackRate = rate; } catch (e) {} }
  function paceAll() { D.getAnimations().forEach(pace); }
  function setRate(x) { if (x === rate) return; var r = now0(); vb = vt(r); rb = r; rate = x; paceAll(); }
  var animate0 = Element.prototype.animate; Element.prototype.animate = function () { var a = animate0.apply(this, arguments); if (rate !== 1) pace(a); return a; };
  (function slow() { raf0(function () { if (rate !== 1) paceAll(); slow(); }); })();
  function real(ms) { return new Promise(function (r) { st0(r, ms); }); }
  function settle() { D.getAnimations().forEach(function (a) { try { if (isFinite(a.effect.getComputedTiming().endTime)) a.finish(); } catch (e) {} }); }

  // ---- scrolling stays inside the frame (the browser's own scrollIntoView and focus would move the page around it too)
  var scroll0 = W.scrollTo.bind(W);
  function glide(y, smooth) { scroll0({ top: Math.max(0, y), behavior: smooth && !quiet ? "smooth" : "instant" }); }
  W.scrollTo = W.scroll = function (a, b) { typeof a === "object" ? glide(a.top == null ? W.scrollY : a.top, a.behavior === "smooth") : glide(b); };
  W.scrollBy = function (a, b) { typeof a === "object" ? glide(W.scrollY + (a.top || 0), a.behavior === "smooth") : glide(W.scrollY + b); };
  Element.prototype.scrollIntoView = function (o) {
    if (o === true || o == null) o = {}; else if (o === false) o = { block: "end" };
    for (var p = this.parentElement, box = null; p && p !== D.body && p !== D.documentElement; p = p.parentElement) { var cs = getComputedStyle(p); if (/auto|scroll/.test(cs.overflowY + cs.overflowX) && (p.scrollHeight > p.clientHeight + 1 || p.scrollWidth > p.clientWidth + 1)) { box = p; break; } }
    var r = this.getBoundingClientRect();
    if (box) { var q = box.getBoundingClientRect(); box.scrollTo({ top: box.scrollTop + r.top - q.top - (o.block === "center" ? (q.height - r.height) / 2 : 0), left: box.scrollLeft + r.left - q.left - (q.width - r.width) / 2, behavior: o.behavior || "auto" }); if (getComputedStyle(box).position === "fixed" || box.closest("dialog")) return; r = this.getBoundingClientRect(); }
    var y = W.scrollY + r.top - (parseFloat(getComputedStyle(this).scrollMarginTop) || 0), h = W.innerHeight;
    if (o.block === "center") y = W.scrollY + r.top + r.height / 2 - h / 2;
    if (o.block === "end") y = W.scrollY + r.bottom - h;
    if (o.block === "nearest") { if (r.top >= 0 && r.bottom <= h) return; y = r.top < 0 ? W.scrollY + r.top : W.scrollY + r.bottom - h; }
    glide(y, o.behavior === "smooth");
  };
  var focus0 = HTMLElement.prototype.focus; HTMLElement.prototype.focus = function () { focus0.call(this, { preventScroll: true }); };
  ["setPointerCapture", "releasePointerCapture"].forEach(function (k) { var f = Element.prototype[k]; Element.prototype[k] = function (i) { try { f.call(this, i); } catch (e) {} }; });

  // ---- links go to the page's own address; a form's button works even where the frame may not send forms
  W.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]"); if (!a || e.defaultPrevented) return;
    var h = a.getAttribute("href"); e.preventDefault(); if (e.metaKey || e.ctrlKey) return;
    if (h[0] === "#") { var t = h.length > 1 && D.getElementById(h.slice(1)); if (t) t.scrollIntoView(); return; }
    LOC.href = h;
  });
  W.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("button,input[type=submit]"), f = b && b.type === "submit" && b.form; if (!f || e.defaultPrevented || b.disabled || f.method === "dialog") return;
    e.preventDefault(); f.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: b }));
  });

  // ---- steps: [what, where, value]
  function all(s) { return [].slice.call(D.querySelectorAll(s)); }
  function one(s, i) { var l = all(s); return l[i || 0]; }
  function type(n, v) { var P = n.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(P, "value").set.call(n, v); n.dispatchEvent(new Event("input", { bubbles: true })); n.dispatchEvent(new Event("change", { bubbles: true })); }
  function key(n, k) { ["keydown", "keyup"].forEach(function (t) { n.dispatchEvent(new KeyboardEvent(t, { key: k, bubbles: true, cancelable: true })); }); }
  function calc() {      // proposal 03 starts Protein and Calories with nothing picked: pick what the site picks today, so both sides answer the same thing
    if (one(".seg[data-unset]") && one("#weight") && one("#weight").value) all(".seg[data-unset]").forEach(function (g) { if (!g.dataset.value) g.querySelector("button").click(); });
    one("#form [type=submit]").click();
  }
  var STEP = {
    fill: function (s, v) { type(one(s), v); }, click: function (s, i) { var n = one(s, i); if (n) n.click(); }, pick: function (n, v) { one('[data-name="' + n + '"] [data-value="' + v + '"]').click(); }, press: function (s, k) { key(one(s), k); }, calc: calc,
    set: function (s) { all(s).forEach(function (n) { if (/not set/i.test(n.getAttribute("aria-valuetext") || "")) key(n, "Enter"); }); }, open: function (s, i) { var n = one(s, i); if (n) n.open = true; }
  };
  function topOf(s, pad) { var n = one(s); return n ? n.getBoundingClientRect().top + W.scrollY - (pad || 0) : 0; }
  async function prepare() {
    await real(120);
    for (var i = 0; i < V.steps.length; i++) { var s = V.steps[i]; try { STEP[s[0]].apply(null, s.slice(1)); } catch (e) { console.warn("step", JSON.stringify(s), e.message); } await real(70); settle(); }
    if (V.steps.length) { await real(140); settle(); }
    if (V.at) { var n = [].concat(V.at[0]).map(function (s) { return one(s); }).filter(Boolean)[0]; if (n) glide(n.getBoundingClientRect().top + W.scrollY - (V.at[1] || 0)); }
    if (D.activeElement && D.activeElement !== D.body) D.activeElement.blur();
    await real(60); settle(); await real(30); setRate(1); quiet = false;
  }

  // ---- the finger
  var dot, run = 0;
  function copyPressed() {
    [].forEach.call(D.styleSheets, function (s) { try { walk(s); } catch (e) {} });
    function walk(s) { for (var i = s.cssRules.length - 1; i >= 0; i--) { var r = s.cssRules[i]; if (r.selectorText && r.selectorText.indexOf(":active") > -1) { try { s.insertRule(r.selectorText.replace(/:active/g, ".pv-down") + "{" + r.style.cssText + "}", i + 1); } catch (e) {} } else if (r.cssRules && r.cssRules.length && !r.selectorText) walk(r); } }
  }
  function tap(el, then, me) {
    var r = el.getBoundingClientRect(), line = [];
    dot.style.left = Math.min(r.left + r.width / 2, W.innerWidth - 30) + "px"; dot.style.top = r.top + r.height / 2 + "px"; try { dot.hidePopover(); dot.showPopover(); } catch (e) {} dot.className = "on";
    for (var n = el; n && n.classList; n = n.parentNode) { n.classList.add("pv-down"); line.push(n); }
    W.setTimeout(function () { line.forEach(function (n) { n.classList.remove("pv-down"); }); dot.className = ""; if (me === run) then(); }, 160);
  }
  function play() {
    var me = ++run, end = 0;
    V.play.forEach(function (s) { end = Math.max(end, s[0] + 1600); W.setTimeout(function () { if (me !== run) return; if (s[1] === "to") { if (one(s[2])) glide(topOf(s[2], s[3]), true); return; } var el = s[1] === "calc" ? one("#form [type=submit]") : one(s[2], s[3]); if (el) tap(el, function () { s[1] === "calc" ? calc() : el.click(); }, me); }, s[0]); });
    W.setTimeout(function () { if (me === run) say("done"); }, end);
  }

  // ---- in step with the other side: what you do here, it does too
  var mine = false, following = 0;
  function describe(n) {
    var b = n.closest("button,a,summary,label,input,select,[role=button],[role=slider],[role=tab],[data-value],[data-act],[data-do]") || n;
    if (b.id && one("#" + CSS.escape(b.id)) === b) return { css: "#" + b.id };
    var g = b.closest("[data-name]"); if (g && b.dataset.value != null) return { css: '[data-name="' + g.dataset.name + '"] [data-value="' + b.dataset.value + '"]' };
    var h = b.closest("[id]"), tag = b.tagName.toLowerCase(), part = b.dataset.part ? '[data-part="' + b.dataset.part + '"]' : "", path = (h && h !== D.documentElement ? "#" + CSS.escape(h.id) + " " : "") + tag + part, text = (b.textContent || "").trim().slice(0, 60), same = all(path).filter(function (x) { return (x.textContent || "").trim().slice(0, 60) === text; });
    return { css: path, text: text, i: Math.max(0, same.indexOf(b)), tag: tag };
  }
  function find(d) { var l = all(d.css); if (d.text != null) { l = l.filter(function (x) { return (x.textContent || "").trim().slice(0, 60) === d.text; }); if (!l.length && d.text) l = all(d.tag).filter(function (x) { return (x.textContent || "").trim().slice(0, 60) === d.text; }); } return l[d.i || 0]; }
  ["pointerdown", "wheel", "touchstart", "keydown"].forEach(function (t) { W.addEventListener(t, function (e) { if (e.isTrusted) { mine = true; if (t !== "wheel") { run++; if (dot) dot.className = ""; } say("mine"); } }, { capture: true, passive: true }); });
  var kept = null, slid = false;
  W.addEventListener("pointerdown", function (e) { if (!e.isTrusted) return; kept = describe(e.target); slid = !!e.target.closest("canvas,[role=slider],.dial"); if (slid) finger(e); }, true);
  W.addEventListener("pointermove", function (e) { if (e.isTrusted && slid) finger(e); }, true);
  ["pointerup", "pointercancel"].forEach(function (t) { W.addEventListener(t, function (e) { if (e.isTrusted && slid) { finger(e); slid = false; } }, true); });
  function finger(e) { var n = e.target.closest("canvas,[role=slider],.dial") || e.target, r = n.getBoundingClientRect(); say("act", { a: "finger", d: describe(n), type: e.type, x: (e.clientX - r.left) / (r.width || 1), y: (e.clientY - r.top) / (r.height || 1), b: e.buttons, pt: e.pointerType }); }
  W.addEventListener("click", function (e) { if (e.isTrusted) say("act", { a: "click", d: e.detail && kept || describe(e.target) }); }, true);
  W.addEventListener("input", function (e) { if (e.isTrusted && e.target.value != null && !/password|email/.test(e.target.type)) say("act", { a: "input", d: describe(e.target), v: e.target.value }); }, true);
  W.addEventListener("keydown", function (e) { if (e.isTrusted && /^(Arrow|Home|End|Page|Enter|Escape)/.test(e.key) && (e.key !== "Enter" || e.target.closest("[role=slider]")) ) say("act", { a: "key", d: describe(e.target), k: e.key }); }, true);
  function follow(m) {
    if (m.a === "scroll") { following = now0(); var y = m.y; if (m.t) { var n = find(m.t); if (n) y = n.getBoundingClientRect().top + W.scrollY - m.o; } scroll0({ top: m.end ? 1e6 : y, behavior: "instant" }); return; }
    var el = find(m.d); if (!el) return;
    if (m.a === "click") el.click();
    if (m.a === "input") type(el, m.v);
    if (m.a === "key") key(el, m.k);
    if (m.a === "finger") { var r = el.getBoundingClientRect(); el.dispatchEvent(new PointerEvent(m.type, { bubbles: true, cancelable: true, pointerId: 77, isPrimary: true, pointerType: m.pt, buttons: m.b, button: m.type === "pointermove" ? -1 : 0, clientX: r.left + m.x * r.width, clientY: r.top + m.y * r.height })); }
  }
  // The two pages can differ in length, so scrolling follows the heading or card at the top of the screen, not the distance.
  var due = false;
  W.addEventListener("scroll", function () {
    if (!mine || quiet || due || now0() - following < 120) return; due = true;
    raf0(function () {
      due = false; var y = W.scrollY, max = D.documentElement.scrollHeight - W.innerHeight, best = null, off = 0;
      all("main h1, main h2, main h3, main .card, main section, main .field, main details, main .tile, .bm-foot").forEach(function (n) { var t = n.getBoundingClientRect().top; if (n.offsetParent && t <= 140) { if (!best || t >= off) { best = n; off = t; } } });
      say("act", { a: "scroll", y: y, end: y >= max - 2, t: y > 30 && best ? describeBlock(best) : null, o: off });
    });
  }, { passive: true });
  function describeBlock(n) { if (n.id) return { css: "#" + CSS.escape(n.id) }; var tag = n.tagName.toLowerCase(), t = (n.textContent || "").trim().slice(0, 60), l = all("main " + tag).filter(function (x) { return (x.textContent || "").trim().slice(0, 60) === t; }); return { css: "main " + tag, text: t, i: Math.max(0, l.indexOf(n)), tag: tag }; }

  W.addEventListener("message", function (e) {
    var m = e.data; if (!m || !m.pv || e.source !== W.parent) return;
    if (m.cmd === "file" && asks[m.n]) { asks[m.n](m.text); delete asks[m.n]; }
    if (m.cmd === "go") { setRate(m.rate || 1); raf0(play); }
    if (m.cmd === "rate") setRate(m.rate);
    if (m.cmd === "act") { mine = false; follow(m); }
    if (m.cmd === "theirs") mine = false;
  });
  W.addEventListener("load", function () {
    dot = D.createElement("i"); dot.id = "pv-dot"; try { dot.popover = "manual"; } catch (e) {} D.documentElement.appendChild(dot);
    (D.fonts ? D.fonts.ready : Promise.resolve()).then(async function () { await real(V.settle || 60); if (V.fast) await prepare(); else { quiet = false; } copyPressed(); say("ready", { h: D.documentElement.scrollHeight }); });
  });
  W.addEventListener("error", function (e) { say("err", { m: e.message + " @" + (e.lineno || 0) }); });
  W.addEventListener("unhandledrejection", function (e) { say("err", { m: "rejected: " + (e.reason && e.reason.message || e.reason) }); });
})();

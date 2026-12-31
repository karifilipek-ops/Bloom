(function () {
  "use strict";
  var data = function (id) { return JSON.parse(document.getElementById(id).textContent); };
  var files = data("d-files"), pics = data("d-pics"), changes = data("d-changes"), frame = data("d-frame"), routes = data("d-routes"), items = data("d-items"), extras = data("d-extras"), site = data("d-site"), fonts = data("d-fonts");
  var patch = window.PATCH;      // apply.mjs's own patch(), so what is shown is what gets applied
  var $ = function (s, r) { return (r || document).querySelector(s); }, each = function (l, f) { Array.prototype.forEach.call(l, f); };
  var el = function (t, c, x) { var n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; };
  var small = matchMedia("(max-width: 700px)");

  // ---- the site's files, with and without the proposals
  var sets = {};
  function read(p, sel) {
    var k = sel.join(" "); if (!sets[k]) sets[k] = sel.length ? patch(sel.map(function (i) { return changes[i]; }), function (f) { return f in files ? files[f] : null; }) : {};
    return p in sets[k] ? sets[k][p] : p in files ? files[p] : null;
  }
  var bare = function (u) { return u.replace(/[?#].*$/, ""); };
  var inline = function (s) { return s.replace(/\/assets\/[\w.\/-]+\.(?:svg|png|webp|woff2)(\?v=\w+)?/g, function (m) { return fonts[bare(m)] || pics[bare(m)] || m; }); };
  // The page thinks it is at its own address; it isn't one here, so its address is written in. The same on both sides.
  var at = function (js) { return js.replace(/(^|[^\w$"'.\-\/])((?:window|document|self)\.)?location(?=\.\w)/gm, "$1__LOC").replace(/import\s*\{([^}]+)\}\s*from\s*"([^"]+)";?/g, function (x, n, p) { return "const {" + n.replace(/ as /g, ":") + "} = window.__MOD(" + JSON.stringify(p.replace(/^\.\//, "/assets/js/")) + ");"; }); };
  var close = function (js) { return js.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--"); };
  function code(p, sel) { var t = read(p, sel); return t == null ? null : at(t); }
  function mods(sel) {      // the site's three modules, as plain functions
    return "window.__MOD=(function(c,m){return function(p){if(!m[p])m[p]=c[p]();return m[p]}})({" + ["crest", "rep-chart"].map(function (n) {
      var p = "assets/js/" + n + ".mjs", names = [], t = code(p, sel).replace(/^export\s+(const|let|var|function|async function)\s+([\s\S]*?)(?=[(;]|\n)/gm, function (x, k, r) { if (/function/.test(k)) names.push(r.replace(/\W/g, "")); else r.split(/,(?=\s*\w+\s*=)/).forEach(function (q) { names.push(q.split("=")[0].trim()); }); return k + " " + r; });
      return JSON.stringify("/" + p) + ":function(){" + t + "\nreturn {" + names.join(",") + "}}";
    }).join(",") + "},{});";
  }
  var FRAME_CSS = "#pv-dot{position:fixed;inset:auto;margin:-19px 0 0 -19px;width:38px;height:38px;padding:0;border:2px solid #1d1b2e;border-radius:50%;background:rgba(29,27,46,.28);pointer-events:none;opacity:0;z-index:2147483647}#pv-dot.on{opacity:1}html{scrollbar-width:none}html::-webkit-scrollbar{display:none}";
  var SESSION = data("d-session");

  var light = {}; Object.keys(pics).forEach(function (k) { if (k.indexOf("/assets/room/")) light[k] = pics[k]; });

  function doc(P, side, view, o) {
    var sel = side === "after" ? P.sel() : [], path = view.path, file = routes[bare(path)], html = read(file, sel), seed = view.seed;
    var ls = o.ls || view.ls || (seed ? SESSION.ls : {}), V = { id: P.id + ":" + side + ":" + o.n, path: path, steps: o.fast ? view.steps : [], at: o.fast ? view.at : null, play: view.play || [], fast: o.fast, ls: ls, ss: o.ss || {} };
    var tag = function (js, a) { return "<script" + (a || "") + ">" + close(js) + "<\/script>"; };
    var head = "<style>" + FRAME_CSS + "</style>" + tag("window.__BM_ANALYTICS_TEST=true;window.__V=" + JSON.stringify(V) + ";window.__V.pics=" + JSON.stringify(seed || path.indexOf("/profile") === 0 ? pics : light) + ";") + tag(frame) + (seed ? tag(files["__db.js"]) + tag("window.__SB=window.__DB(" + JSON.stringify(seed) + ");") : "") + tag(mods(sel));
    html = html.replace(/<link\b[^>]*>/g, function (l) {
      var rel = (/rel="([^"]+)"/.exec(l) || [])[1], h = (/href="([^"]+)"/.exec(l) || [])[1];
      if (rel !== "stylesheet") return "";
      var t = read(bare(h).slice(1), sel); return t == null ? "" : "<style" + (/media="[^"]+"/.exec(l) ? " " + /media="[^"]+"/.exec(l)[0] : "") + " data-from=\"" + h + "\">" + inline(t) + "</style>";
    });
    html = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/g, function (x, a, body) {
      if (/ld\+json|speculationrules/.test(a)) return "";
      var s = (/src="([^"]+)"/.exec(a) || [])[1], keep = a.replace(/\s(src|onerror|blocking)="[^"]*"/g, "");
      if (s) { var t = code(bare(s).slice(1), sel); return t == null ? "" : tag(t, keep); }
      return tag(at(body), keep);
    });
    html = html.replace(/<meta http-equiv[^>]*>/g, "");
    var i = html.indexOf(">", html.indexOf("<head")) + 1, b = html.indexOf("<body");
    return html.slice(0, i) + head + html.slice(i, b) + inlineHtml(html.slice(b));
  }
  function inlineHtml(s) { return s.replace(/(<script\b[\s\S]*?<\/script>)|(\/assets\/[\w.\/-]+\.(?:svg|png|webp)(?:\?v=\w+)?)/g, function (m, sc) { return sc || pics[bare(m)] || m; }); }

  // ---- picks
  var picked = {}, KEY = "bm-unslop-picks"; try { picked = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) {}
  var variant = {}; items.concat(extras).forEach(function (it) { if (it.variants) variant[it.id] = picked[it.id] && it.variants[picked[it.id]] ? picked[it.id] : it.pick; });
  // notes: kept in this browser like the picks, and carried across a republish
  var notes = {}, NOTES = "bm-unslop-notes", boxes = {}; try { notes = JSON.parse(localStorage.getItem(NOTES)) || {}; } catch (e) {}
  function noteBox(id, label, hint) {
    var w = el("div", "note"), l = el("label", "", label), t = el("textarea"); t.id = "note-" + id; l.htmlFor = t.id; t.rows = 2; t.placeholder = hint; t.value = notes[id] || ""; boxes[id] = t;
    t.addEventListener("input", function () { if (t.value.trim()) notes[id] = t.value; else delete notes[id]; try { localStorage.setItem(NOTES, JSON.stringify(notes)); } catch (e) {} grow(t); say(); });
    w.appendChild(l); w.appendChild(t); return w;
  }
  function grow(t) { t.style.height = "auto"; t.style.height = t.scrollHeight + 2 + "px"; }
  var full = function (it) { return it.id + (it.variants ? variant[it.id] : ""); };
  function chosen() { return items.concat(extras).filter(function (i) { return picked[i.id]; }).map(full); }

  // ---- controls
  function press(g, v) { each(g.children, function (b) { b.setAttribute("aria-pressed", String(b.dataset.v === v)); }); }
  function tabs(cls, label, list, first, pick) {
    var g = el("div", "tabs " + cls); g.setAttribute("role", "group"); g.setAttribute("aria-label", label);
    list.forEach(function (o) { var b = el("button", "", o[1]); b.type = "button"; b.dataset.v = o[0]; b.addEventListener("click", function () { press(g, o[0]); b.scrollIntoView({ block: "nearest", inline: "nearest" }); pick(o[0]); }); g.appendChild(b); });
    press(g, first); return g;
  }
  var SIZE = { phone: [390, 760], ipad: [820, 1080], laptop: [1280, 860] }, pairs = {};
  function view(v) { var o = v[4] || {}; return { path: v[1], steps: v[2], at: v[3], seed: o.seed, play: o.play, ls: o.ls }; }

  function stage(id, views, opt) {
    var s = el("div", "stage"), P = pairs[id] = { id: id, stage: s, frames: {}, next: {}, rate: 1, n: 0, state: "off", view: view(views[0]), dev: opt.device || "phone", sel: opt.sel };
    s.dataset.dev = P.dev; s.dataset.view = small.matches ? "after" : "both";
    var ctl = el("div", "ctl"), look = null, fullLook;
    function show(v) { s.dataset.view = v; if (look) press(look, v); press(fullLook, v); fit(P); }
    if (views.length > 1) ctl.appendChild(tabs(opt.wrap ? "wrap" : "views", "What to look at", views.map(function (v, i) { return [String(i), v[0]]; }), "0", function (i) { P.view = view(views[+i]); load(P); }));
    if (opt.variants) ctl.appendChild(tabs("vars", "Which version", Object.keys(opt.variants).map(function (k) { return [k, k + ": " + opt.variants[k]]; }), opt.first, opt.onVariant));
    if (opt.extra) ctl.appendChild(opt.extra);
    ctl.appendChild(el("span", "gap"));
    look = tabs("look", "Which side to show", [["before", "Before"], ["after", "After"], ["both", "Side by side"]], s.dataset.view, show); ctl.appendChild(look);
    ctl.appendChild(tabs("dev", "Screen size", [["phone", "Phone"], ["ipad", "iPad"], ["laptop", "Laptop"]], P.dev, function (d) { P.dev = d; s.dataset.dev = d; fit(P); load(P); }));
    if (opt.motion) ctl.appendChild(tabs("speed", "Speed", [["1", "1x"], ["0.5", "0.5x"]], "1", function (v) { P.rate = +v; load(P); }));
    var again = el("button", "white", opt.motion ? "Replay" : "Start over"); again.type = "button"; again.addEventListener("click", function () { load(P); }); ctl.appendChild(again);
    var big = el("button", "white", "Full size"); big.type = "button"; ctl.appendChild(big);
    fullLook = tabs("keep only", "Which side to show", [["before", "Before"], ["after", "After"]], "after", show); ctl.appendChild(fullLook);
    var done = el("button", "white keep only", "Close"); done.type = "button"; ctl.appendChild(done);
    big.addEventListener("click", function () { P.was = s.dataset.view; s.classList.add("full"); document.body.classList.add("locked"); s.setAttribute("role", "dialog"); s.setAttribute("aria-label", "Full size, before and after"); show(P.was === "before" ? "before" : "after"); done.focus({ preventScroll: true }); open = P; });
    done.addEventListener("click", function () { shut(P, show, big); }); P.shut = function () { shut(P, show, big); }; P.show = show;
    var pair = el("div", "pair");
    ["before", "after"].forEach(function (k) { var d = el("div", "side"); d.dataset.side = k; d.appendChild(el("h3", "", k === "before" ? "Before" : "After")); d.appendChild(el("div", "glass")); pair.appendChild(d); });
    s.appendChild(ctl); s.appendChild(pair); if (opt.tip) s.appendChild(el("p", "tip", opt.tip));
    return s;
  }
  var open = null;
  function shut(P, show, big) { P.stage.classList.remove("full"); document.body.classList.remove("locked"); P.stage.removeAttribute("role"); P.stage.removeAttribute("aria-label"); open = null; show(P.was); big.focus({ preventScroll: true }); }
  document.addEventListener("keydown", function (e) { if (!open) return; if (e.key === "Escape") open.shut(); if (e.key === "ArrowLeft") open.show("before"); if (e.key === "ArrowRight") open.show("after"); });

  // ---- two frames, opened on the same steps and started on the same message
  function fit(P) {
    each(P.stage.querySelectorAll(".glass"), function (g) {
      var sz = SIZE[P.dev], w = sz[0], h = sz[1], big = P.stage.classList.contains("full"), W = g.parentNode.clientWidth, H = P.stage.querySelector(".pair").clientHeight, k;
      if (small.matches && !big && P.dev === "phone") h = 660;
      if (big) { if (P.dev === "phone") w = W <= 500 ? W : 390; if (P.dev === "laptop" && W >= 1000) w = W; k = Math.min(1, W / w); h = H / k; g.style.width = w * k + "px"; }
      else { g.style.width = ""; k = W / w; g.style.height = Math.round(h * k) + "px"; }
      each(g.querySelectorAll("iframe"), function (f) { f.style.width = w + "px"; f.style.height = h + "px"; f.style.transform = k === 1 ? "none" : "scale(" + k + ")"; });
    });
  }
  function put(P, side, v, o) {
    var f = document.createElement("iframe"); f.className = "next"; f.title = (P.title || "Page") + ", " + side; o.n = P.n; f.srcdoc = doc(P, side, v, o);
    if (P.next[side]) P.next[side].remove();
    P.stage.querySelector("[data-side=" + side + "] .glass").appendChild(f); P.next[side] = f; return f;
  }
  function load(P) { P.n++; P.state = "loading"; P.ready = {}; P.natural = false; ["before", "after"].forEach(function (k) { put(P, k, P.view, { fast: true }); }); fit(P); }
  function drop(P) { if (P.state === "off") return; [P.frames, P.next].forEach(function (s) { Object.keys(s).forEach(function (k) { s[k].remove(); }); }); P.frames = {}; P.next = {}; P.state = "off"; }
  function swap(P, k) { if (P.frames[k]) P.frames[k].remove(); P.frames[k] = P.next[k]; delete P.next[k]; P.frames[k].classList.remove("next"); }
  function tell(f, m) { m.pv = 1; if (f && f.contentWindow) f.contentWindow.postMessage(m, "*"); }
  function go(P) { P.played = true; if (P.view.play) ["before", "after"].forEach(function (k) { tell(P.frames[k], { cmd: "go", rate: P.rate }); }); else if (P.rate !== 1) ["before", "after"].forEach(function (k) { tell(P.frames[k], { cmd: "rate", rate: P.rate }); }); }
  var log = window.__log = [];
  window.addEventListener("message", function (e) {
    var m = e.data; if (!m || !m.pv || !m.id) return;
    var a = m.id.split(":"), P = pairs[a[0]], k = a[1], other = k === "before" ? "after" : "before"; if (!P) return;
    var isNext = P.next[k] && e.source === P.next[k].contentWindow, isNow = P.frames[k] && e.source === P.frames[k].contentWindow; if (!isNext && !isNow) return;
    if (m.ev === "ask") {
      var p = m.path.replace(/^\//, ""), sel = k === "after" ? P.sel() : [], t = /\.css$/.test(p) ? read(p, sel) : /\.m?js$/.test(p) || p in files && !/\./.test(p) ? code(p, sel) : read(p, sel);
      tell({ contentWindow: e.source }, { cmd: "file", n: m.n, text: t == null ? null : /\.css$/.test(p) ? inline(t) : t }); if (t == null) log.push(m.id + " missing " + p);
    }
    if (m.ev === "err") log.push(m.id + " " + m.m);
    if (m.ev === "ready" && isNext) {
      if (P.natural) { swap(P, k); fit(P); return; }
      P.ready[k] = 1; if (P.ready.before && P.ready.after) { swap(P, "before"); swap(P, "after"); fit(P); P.state = "on"; P.stage.dataset.ready = P.n; if (P.seen || open === P) go(P); }
    }
    if (!isNow) return;
    if (m.ev === "mine") tell(P.frames[other], { cmd: "theirs" });
    if (m.ev === "act" && P.state === "on") { var c = {}; for (var q in m) if (q !== "ev" && q !== "id") c[q] = m[q]; c.cmd = "act"; tell(P.frames[other], c); }
    if (m.ev === "nav") {
      if (!routes[bare(m.path)]) { load(P); return; }
      var v = { path: m.path, steps: [], at: null, seed: P.view.seed }; P.natural = true; P.moved = P.moved || {}; P.moved[k] = 1;
      put(P, k, v, { fast: false, ss: m.ss, ls: m.ls }); fit(P); var turn = P.n;
      clearTimeout(P.late); P.late = setTimeout(function () { if (P.n === turn && P.natural && !P.moved[other]) { put(P, other, v, { fast: false, ls: m.ls }); fit(P); } P.moved = {}; }, 1500);
    }
  });

  // ---- one section per change
  function section(it, optional) {
    var s = el("section", "item"), head = el("div", "head"), name = el("div", "name"), h = el("h2", "", it.title), dl = el("dl", "say"); s.id = "c" + it.id; h.id = "h" + it.id; s.setAttribute("aria-labelledby", h.id);
    name.appendChild(el("div", "num", it.id)); name.appendChild(h);
    var b = el("button", "pickme"); b.type = "button"; b.dataset.pick = it.id; b.addEventListener("click", function () { if (picked[it.id]) delete picked[it.id]; else picked[it.id] = it.variants ? variant[it.id] : 1; draw(); }); name.appendChild(b); name.appendChild(noteBox(it.id, "Your note", "What you'd keep, change or drop"));
    [["Now", it.now], ["Change", it.new], ["Why", it.why], ["My call", it.verdict], ["Impeccable", it.vs]].forEach(function (r) { var d = el("div"); d.appendChild(el("dt", "", r[0])); d.appendChild(el("dd", "", r[1])); dl.appendChild(d); });
    head.appendChild(name); head.appendChild(dl); s.appendChild(head);
    s.appendChild(stage(it.id, it.views, { device: small.matches && it.device === "laptop" ? "laptop" : it.device, motion: it.motion, tip: "Try it: " + it.tip, variants: it.variants, first: variant[it.id], sel: function () { return [full(it)]; },
      onVariant: function (v) { variant[it.id] = v; if (picked[it.id]) picked[it.id] = v; draw(); load(pairs[it.id]); } }));
    pairs[it.id].title = it.id + ", " + it.title; return s;
  }
  var index = $("#index");
  items.forEach(function (it) { $("#items").appendChild(section(it)); });
  extras.forEach(function (it) { $("#extras").appendChild(section(it, true)); });
  items.concat(extras).forEach(function (it) { var a = el("a"); a.href = "#c" + it.id; a.dataset.id = it.id; a.appendChild(el("i", "", it.id)); a.appendChild(el("b", "", it.title)); a.appendChild(el("em", "n", "Note")); a.appendChild(el("em", "p", "Picked")); index.appendChild(a); });
  each(index.children, function (a) { a.addEventListener("click", function (e) { e.preventDefault(); $("#c" + a.dataset.id).scrollIntoView(); }); });

  $("#general").appendChild(noteBox("all", "Anything else", "Notes on the whole site, or anything not covered above"));

  var mode = "all", which = tabs("which", "Which changes", [["all", "All eleven"], ["max", "Plus the three ideas"], ["mine", "My picks"]], "all", function (v) { mode = v; load(pairs.site); });
  $("#site").appendChild(stage("site", site, { wrap: true, extra: which, sel: function () { return mode === "all" ? items.map(full) : mode === "max" ? items.concat(extras).map(full) : chosen(); }, tip: "The links work: go from page to page and both sides go with you." })); pairs.site.title = "The whole site";

  // ---- only what is on screen runs
  var near = new IntersectionObserver(function (es) { es.forEach(function (e) { var P = pairs[e.target.dataset.id]; if (e.isIntersecting) { if (P.state === "off") load(P); } else if (open !== P) { drop(P); P.played = false; } }); }, { rootMargin: "350px 0px" });
  var seen = new IntersectionObserver(function (es) { es.forEach(function (e) { var P = pairs[e.target.dataset.id]; P.seen = e.isIntersecting; if (P.seen && P.state === "on" && !P.played) go(P); }); }, { threshold: .5 });
  Object.keys(pairs).forEach(function (k) { var n = pairs[k].stage.querySelector(".pair"); n.dataset.id = k; fit(pairs[k]); near.observe(n); seen.observe(n); });
  window.addEventListener("resize", function () { Object.keys(pairs).forEach(function (k) { fit(pairs[k]); }); });
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) $("#calm").hidden = false;

  // ---- the reply
  var line = $("#pick"), copy = $("#copy"), back;
  function said() { return items.concat(extras).filter(function (i) { return notes[i.id]; }); }
  function sentence() { var l = chosen(); return l.length ? "Implement Unslop changes " + (l.length > 1 ? l.slice(0, -1).join(", ") + " and " + l[l.length - 1] : l[0]) + "." : ""; }
  function reply() {
    var tidy = function (t) { return t.trim().replace(/\n\s*\n+/g, "\n"); }, list = said().map(function (i) { return (picked[i.id] ? full(i) : i.id + " (not picked)") + ": " + tidy(notes[i.id]); });
    if (notes.all) list.push("General: " + tidy(notes.all));
    return [sentence() || (list.length ? "No Unslop changes picked yet." : ""), list.length ? "Notes:\n" + list.join("\n") : ""].filter(Boolean).join("\n\n");
  }
  function say() {
    var n = said().length + (notes.all ? 1 : 0), count = n ? n + (n > 1 ? " notes" : " note") : "";
    line.textContent = [sentence(), count && (chosen().length ? "With " + count + "." : "No picks yet, " + count + ".")].filter(Boolean).join(" ") || "Pick the ones you want"; copy.disabled = !reply(); copy.textContent = "Copy reply"; clearTimeout(back);
    each(index.children, function (a) { a.dataset.on = picked[a.dataset.id] ? "1" : ""; a.dataset.note = notes[a.dataset.id] ? "1" : ""; });
  }
  function draw() {
    try { localStorage.setItem(KEY, JSON.stringify(picked)); } catch (e) {}
    say();
    each(document.querySelectorAll("[data-pick]"), function (b) { var i = b.dataset.pick, on = !!picked[i], it = items.concat(extras).find(function (x) { return x.id === i; }); b.setAttribute("aria-pressed", String(on)); b.textContent = on ? full(it) + " picked" : "Pick " + full(it); });
    if (mode === "mine" && pairs.site.state !== "off") load(pairs.site);
  }
  copy.addEventListener("click", function () {
    var done = function (t) { copy.textContent = t; clearTimeout(back); back = setTimeout(function () { copy.textContent = "Copy reply"; }, 1800); };
    var byHand = function () { line.textContent = reply(); var r = document.createRange(); r.selectNodeContents(line); var s = getSelection(); s.removeAllRanges(); s.addRange(r); var ok = false; try { ok = document.execCommand("copy"); } catch (e) {} done(ok ? "Copied" : "Select to copy"); };
    navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(reply()).then(function () { done("Copied"); }, byHand) : byHand();
  });
  function growAll() { Object.keys(boxes).forEach(function (k) { grow(boxes[k]); }); }
  draw(); growAll(); if (document.fonts) document.fonts.ready.then(growAll); window.addEventListener("resize", growAll);
  var hot = window.claude && window.claude.hot;      // a new version of this page keeps what was typed and picked
  if (hot && hot.snapshot) hot.snapshot(function () { return { picked: picked, notes: notes }; });
  if (hot && hot.ready) hot.ready(function (d) { if (!d || !d.notes) return; Object.keys(d.notes).forEach(function (k) { if (boxes[k] && !notes[k]) { notes[k] = d.notes[k]; boxes[k].value = notes[k]; } }); if (!Object.keys(picked).length) picked = d.picked || {}; try { localStorage.setItem(NOTES, JSON.stringify(notes)); } catch (e) {} draw(); growAll(); });
  window.__pairs = pairs;
})();

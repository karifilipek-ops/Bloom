// "Where Do You Rank?" (/where-do-you-rank/): choose a test, enter a result in the sheet, see the percentile, try a What If.
// Two screens (the tool's home and a result) share one picker; the entry form and the share picture are sheets over them.
// Scores are ranked by rank-engine.js, words and formats come from rank-tests.js, the curve from rank-chart.js, the
// pictures from rank-share.js.
(function () {
  "use strict";
  var B = window.Bloom, E = window.BodymathRank, T = window.RankTests, Chart = window.RankChart;
  var $ = function (id) { return document.getElementById(id); };
  var calm = matchMedia("(prefers-reduced-motion: reduce)"), EASE = "cubic-bezier(.22, 1, .36, 1)";      // the site's own curve
  var body = document.body, form = $("form"), picker = $("rk-picker"), entry = $("rk-entry"), results = $("results"), hero = $("rk-hero"), root = document.documentElement;

  // ---------- what the visitor has told us ----------
  // Shared details stay put while they switch tests. A quantity keeps the text and unit it was typed in, so
  // flipping lb / kg and back never changes it.
  var A = { units: B.store("seg.units") === "metric" ? "metric" : "imperial", sex: "", height: null, by: {} };
  var picked = "strength";                       // the category whose tests are on the buttons: browsing changes only that
  var test = T.BY_ID.bench_press;                // the test the entry sheet is for
  var done = {};                                 // this session's result for each test, with its own group and What If
  var view = "home", shown = null;               // the result on screen: { test, among, ref, unit, score, estimated, now, what, axis }
  function mine() { return A.by[test.id] || (A.by[test.id] = { variant: test.variant ? test.variant.options[0][0] : "", value: null, reps: "", time: null }); }

  // ---------- reference data: one small file per test, fetched when a test is picked ----------
  var files = {};
  function load(id) {
    if (!files[id]) {
      files[id] = { refs: null };
      files[id].wait = fetch("/where-do-you-rank/data/" + id + ".json").then(function (r) {
        if (!r.ok) throw new Error(r.status);
        return r.json();
      }).then(function (doc) { files[id].doc = doc; files[id].refs = E.load(doc); return files[id]; });
      files[id].wait.catch(function () { delete files[id]; });     // try again next time
    }
    return files[id].wait;
  }

  // ---------- the picker: the same tabs and buttons on the tool's home and above every result ----------
  // The home's are roomy and none is picked. Above a result they are compact, the test on screen is marked, and one
  // that has a result shows it under its name (rank.css does the sizes).
  var tabs = picker.querySelector(".rk-tabs"), grid = $("rk-tests");
  function drawPicker() {
    tabs.querySelectorAll(".rk-tab").forEach(function (b) {
      var on = b.dataset.cat === picked;
      b.setAttribute("aria-selected", on ? "true" : "false"); b.tabIndex = on ? 0 : -1;
    });
    if (turn) return;                        // the last category's buttons are still fading: the new ones come next
    grid.setAttribute("aria-labelledby", "rk-tab-" + picked);
    if (grid.dataset.cat !== picked) {
      grid.dataset.cat = picked;
      grid.innerHTML = '<div class="rk-grid"></div>';
      T.TESTS.forEach(function (t) {
        if (t.cat !== picked) return;
        var b = el("button", "", "rk-test"); b.type = "button"; b.dataset.test = t.id; b.appendChild(el("span", t.name, "rk-tn"));
        grid.firstChild.appendChild(b);
      });
    }
    grid.querySelectorAll(".rk-test").forEach(function (b) {
      var s = done[b.dataset.test], text = s ? T.labelled(s.test, s.score, s.unit) : "", line = b.querySelector(".rk-ts");
      if (text && !line) { b.appendChild(document.createTextNode(" ")); line = b.appendChild(el("span", "", "rk-ts")); }
      if (line && line.textContent !== text) line.textContent = text;
      if (view === "results" && shown && shown.test.id === b.dataset.test) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
    });
  }
  function el(tag, text, cls) { var n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; }
  var turn = 0;                    // a change of category under way: its buttons are fading out
  function pickCategory(cat) {     // only the buttons change: a result on screen stays, with its own name on it
    if (cat === picked) return;
    var move = !calm.matches && grid.animate, fade = function (from, to, ms, ease, fill) { return grid.firstChild.animate([{ opacity: from }, { opacity: to }], { duration: ms, easing: ease, fill: fill }); };
    if (move && !turn) {
      turn = setTimeout(arrive, 400);       // the fade says when it is done; this is only for a page too busy to run it
      fade(1, 0, 100, "ease-in", "forwards").finished.then(function () { if (turn) arrive(); }, function () {});
    }
    picked = cat; drawPicker();
    function arrive() { turnNow(); fade(0, 1, 200, "ease-out", "none"); }
  }
  function turnNow() {             // the new category's buttons, in place of the last one's (every category is two rows)
    if (!turn) return;
    clearTimeout(turn); turn = 0;
    grid.firstChild.getAnimations().forEach(function (a) { a.cancel(); });
    drawPicker();
  }
  // Left, Right, Home and End move along a strip of tabs.
  function arrows(strip, choose) {
    strip.addEventListener("keydown", function (e) {
      var all = [].slice.call(strip.children), i = all.indexOf(document.activeElement), n = all.length, to = { ArrowRight: i + 1, ArrowLeft: i - 1 + n, Home: 0, End: n - 1 }[e.key];
      if (to == null || i < 0) return;
      e.preventDefault(); choose(all[to % n]); all[to % n].focus();
    });
  }
  tabs.addEventListener("click", function (e) { var b = e.target.closest(".rk-tab"); if (b) pickCategory(b.dataset.cat); });
  arrows(tabs, function (b) { pickCategory(b.dataset.cat); });
  // One tap: a test with a result shows it, any other opens its form.
  grid.addEventListener("click", function (e) {
    var b = e.target.closest("button[data-test]"); if (!b || turn || leaving) return;
    var id = b.dataset.test;
    if (view === "results" && shown.test.id === id) return;      // it is the one on screen
    ready(function () {
      settle();
      if (!done[id]) return ask(id);
      push({ rk: "results", rkTest: id }); swap("results", done[id]);
      say(T.BY_ID[id].name + ". " + T.phrase(done[id].test, done[id].now) + ".");
    });
  });

  // ---------- the browser's Back button ----------
  // Every screen and every open sheet is a step: Back closes the sheet, or returns to the screen before.
  // state: { rk: "home" or "results", rkTest: whose result, rkSheet: the sheet over it, rkFor: the test it asks about, rkDepth }
  var leaving = false, dropping = 0, next = null;
  function here() { return history.state || {}; }
  function push(to) { to.rkDepth = (here().rkDepth || 0) + 1; history.pushState(to, ""); }
  function over(name, id) { push({ rk: view, rkTest: view === "results" ? shown.test.id : "", rkSheet: name, rkFor: id || "" }); }
  // A sheet closed on the page takes its own step back. That takes a moment, and whatever is asked for meanwhile waits for it.
  function drop() { dropping = setTimeout(dropped, 800); history.back(); }
  function dropped() { clearTimeout(dropping); dropping = 0; var f = next; next = null; if (f) f(); }
  function ready(f) { if (dropping) next = f; else f(); }
  window.addEventListener("popstate", function (e) {
    if (dropping) { dropped(); return; }
    var s = e.state || {}, r = s.rk === "results" && done[s.rkTest], quick = !leaving && (e.hasUAVisualTransition || matchMedia("(pointer: coarse)").matches);
    // A swipe back on a phone has already slid the page across; playing ours as well would show the change twice.
    leaving = false; settle();
    if ($("rk-full").open) $("rk-full").close();
    Object.keys(sheets).forEach(function (n) { if (n !== s.rkSheet && sheets[n].on) { if (n === "entry") undo(); sheets[n].shut(quick); } });
    if (r ? view !== "results" || shown !== r : view !== "home") swap(r ? "results" : "home", r, null, quick);
    if (s.rkSheet === "entry" && T.BY_ID[s.rkFor] && !sheets.entry.on) showEntry(s.rkFor, quick);      // Forward, into a form
  });
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";      // every screen starts at its top
  // A refresh, Back from another page, or a tab the phone had put away: their results are still here, as on the calculators
  // (calc.js). Only then does the entry in the history still know its screen; a link starts fresh. Kept in this tab only.
  var KEEP = "bm.answers:" + location.pathname, kept = null;
  try {
    if (here().rk && !localStorage.getItem("bm.resume")) kept = JSON.parse(sessionStorage.getItem(KEEP));      // bm.resume: back from signing in, which auth.js handles
    sessionStorage.removeItem(KEEP);
  } catch (e) {}
  function putAway() {
    if (entry.open) keep();
    var a = entry.open && done[test.id] ? before : A;      // changes to a result that were never submitted don't count (undo)
    var all = kept || { units: a.units, sex: a.sex, height: a.height, by: A.by, picked: picked, last: shown && shown.test.id, done: Object.keys(done).map(function (id) {
      var s = done[id]; return { test: id, among: s.among, unit: s.unit, score: s.score, estimated: s.estimated, what: s.what, from: s.from };
    }) };
    try { sessionStorage.setItem(KEEP, JSON.stringify(all)); } catch (e) {}
  }
  window.addEventListener("pagehide", putAway);
  document.addEventListener("visibilitychange", function () { if (document.hidden) putAway(); });      // a phone closes a tab in the background without another word
  function bringBack() {
    var k = kept, over = false; if (!k) return;
    A.units = k.units; A.sex = k.sex; A.height = k.height; A.by = k.by; picked = k.picked;
    function show() {
      if (over) return; over = true; kept = null;
      var s = here().rk === "results" && done[here().rkTest], late = !root.classList.contains("loading");
      if (view === "home" && s) { own(s); fill(s); picked = s.test.cat; draw("results"); window.scrollTo(0, 0); }
      else { if (view === "home" && here().rk === "results") history.replaceState({ rk: "home", rkDepth: here().rkDepth || 0 }, ""); if (!shown && done[k.last]) { own(done[k.last]); drawDemo(); } drawPicker(); }
      body.classList.remove("rk-wait");
      if (late && !calm.matches && form.animate) [hero, picker, results, document.querySelector(".site-header .nav"), document.querySelector(".site-footer")].forEach(function (n) { if (n && n.offsetParent) n.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "ease-out" }); });
    }
    setTimeout(show, 3000);          // no connection: the tool's home, as on a first visit
    Promise.all(k.done.map(function (d) {
      return load(d.test).then(function () { done[d.test] = build(T.BY_ID[d.test], T.pickGroup(T.BY_ID[d.test], files[d.test].refs, { sex: d.from.sex, variant: d.from.entry.variant, among: d.among }), d, d.among, d.what, d.from); if (over) drawPicker(); })
        .catch(function () {});
    })).then(show);
  }
  history.replaceState(kept ? { rk: here().rk, rkTest: here().rkTest, rkDepth: here().rkDepth || 0 } : { rk: "home", rkDepth: 0 }, "");
  $("rk-back").addEventListener("click", function () {
    if (leaving) return;
    ready(function () {
      settle(); var d = here().rkDepth || 0;
      if (!d) return swap("home");
      leaving = true; setTimeout(function () { leaving = false; }, 1000); history.go(-d);      // a double tap must not go back twice
    });
  });

  // ---------- the sheets: they slide up over a blurred page, and down again ----------
  var sheets = {};
  function addSheet(name, box, left) {      // left: what else to do when the visitor closes it
    var me = sheets[name] = { on: false, open: open, shut: shut }, going = 0, since = 0, top = box.querySelector(".rk-bottom-top");
    function open(still) {
      if (going) finish();
      me.on = true; box.classList.toggle("rk-still", !!still || calm.matches); box.style.translate = "";
      if (innerWidth === root.clientWidth) root.classList.add("rk-locked");      // the page behind stays put (a scroll bar that takes room would make it jump)
      fitKeys(); box.showModal(); if (!still) { since = performance.now(); hush(500); }      // nor a second tap on what opened it press what is in it
    }
    var after = null;
    function shut(still, then) {
      if (!me.on) return;
      me.on = false; after = then || null;
      if (still || calm.matches || !box.matches(".rk-bottom")) return finish();
      box.classList.add("rk-shutting"); going = setTimeout(finish, 240);
    }
    function finish() {
      clearTimeout(going); going = 0; box.close(); box.classList.remove("rk-shutting", "rk-still"); box.style.translate = "";
      root.classList.remove("rk-locked"); hush(350);      // a second tap on the close button must not press what was under it
      var f = after; after = null; if (f) f();
    }
    function leave() { if (!me.on) return; if (left) left(); shut(); if (here().rkSheet === name) drop(); }
    box.addEventListener("cancel", function (e) { if (e.target !== box) return; e.preventDefault(); leave(); });      // Escape
    box.addEventListener("close", function () { if (me.on && !box.open) {      // not the end of the last time, arriving after it was opened again (Back, then Forward)
      me.on = false; root.classList.remove("rk-locked"); if (left) left(); if (here().rkSheet === name) drop(); } });      // closed by the browser itself
    box.addEventListener("click", function (e) { if (e.target === box && pressed || e.target.closest(".rk-x")) leave(); });
    var pressed = false;      // a press that began inside the sheet (selecting a number) and ended outside is not a tap outside
    box.addEventListener("pointerdown", function (e) { pressed = e.target === box && e.timeStamp - since > 500; });      // nor is the second half of a double tap, however late a busy phone gets to it
    if (!top) return;
    // pull it down by its top to close it
    var from = null;
    top.addEventListener("pointerdown", function (e) { if (!e.button && !e.target.closest("button")) { from = { y: e.clientY, t: e.timeStamp }; try { top.setPointerCapture(e.pointerId); } catch (x) {} } });
    top.addEventListener("pointermove", function (e) { if (from) { from.by = Math.max(0, e.clientY - from.y); box.style.translate = "0 " + from.by + "px"; } });
    function up(e) {
      if (!from) return;
      var by = from.by || 0, quick = by > 24 && by / Math.max(1, e.timeStamp - from.t) > 0.5; from = null;
      if (e.type === "pointerup" && (by > 90 || quick)) return leave();
      box.style.translate = ""; if (by && box.animate && !calm.matches) box.animate([{ translate: "0 " + by + "px" }, { translate: "0 0" }], { duration: 220, easing: EASE });
    }
    top.addEventListener("pointerup", up); top.addEventListener("pointercancel", up);
  }
  // With the keyboard up a sheet stands on top of it, no taller than what is left, so its button is always in reach.
  var vv = window.visualViewport;
  function fitKeys() {
    var zoomed = vv && vv.scale > 1.01, tall = vv && !zoomed ? vv.height : innerHeight, keys = vv && !zoomed ? Math.max(0, innerHeight - vv.height - vv.offsetTop) : 0;
    root.style.setProperty("--rk-keys", keys.toFixed(1) + "px"); root.style.setProperty("--rk-tall", tall.toFixed(1) + "px");
  }
  if (vv) { vv.addEventListener("resize", fitKeys); vv.addEventListener("scroll", fitKeys); }
  window.addEventListener("resize", fitKeys);
  addSheet("entry", entry, undo); addSheet("share", $("rk-share-sheet")); addSheet("method", $("rk-sheet"));

  // ---------- opening the form, and closing it without an answer ----------
  var before = null;               // what they had told us when it opened
  function ask(id, still) { over("entry", id); showEntry(id, still); }
  function showEntry(id, still) {
    test = T.BY_ID[id]; load(id).catch(function () {});
    before = { units: A.units, sex: A.sex, height: A.height, mine: Object.assign({}, mine()) };
    // A test with a result opens on the answers behind it, whatever has been told to another test since. Any other starts from what is known.
    var from = done[id] && done[id].from;
    if (from) { A.units = from.units; A.sex = from.sex; A.by[id] = Object.assign({}, from.entry); if (test.kind === "height" || test.kind === "ffmi") A.height = from.height; }
    $("rk-icon").src = test.icon; $("sec-entry").textContent = test.name;
    owing = null; foldNow(); freeRoom();
    drawEntry(); sheets.entry.open(still); entry.querySelector(".rk-bottom-body").scrollTop = 0;
  }
  // Closed without "See where I rank": a result keeps the answers it came from. A test without one keeps what was typed so
  // far, except a lift, whose weight and reps go back to what they were (Tony, Dec 2026).
  function undo() {
    stopWaiting(); lift.stop();
    if (!done[test.id]) { if (test.kind === "lift") A.by[test.id] = before.mine; else keep(); return; }
    A.units = before.units; B.store("seg.units", A.units); A.sex = before.sex; A.height = before.height; A.by[test.id] = before.mine;
  }

  // ---------- from one screen to the next: one movement, used for all of them ----------
  // What is leaving fades (130 ms), the page changes while nothing is showing, and what is arriving rises into place
  // (340 ms). The wordmark stays where it is, and so does the picker from one result to the next.
  function draw(to) {
    view = to; body.dataset.view = to;
    hero.hidden = to !== "home"; results.hidden = to !== "results";
    if (to === "results") render(); else drawDemo();      // drawn once they have a width
    drawPicker();
    if (window.bmSkyMeasure) window.bmSkyMeasure();
  }
  var pending = null, instant = false;
  function settle() { if (pending) pending(); }          // something else is about to happen: finish the change now
  // A second tap on the button that was here must not press what took its place.
  var hushT = 0, hushTo = 0;
  function hush(ms) {
    var till = performance.now() + ms; if (till < hushTo) return;
    hushTo = till; clearTimeout(hushT); body.classList.add("rk-hush");
    hushT = setTimeout(function () { body.classList.remove("rk-hush"); }, ms);
  }
  function swap(to, s, after, quiet) {      // s: the result to show
    settle(); turnNow();
    var same = view === to, head = document.querySelector(".site-header"), nav = document.querySelector(".site-header .nav"), acct = document.querySelector(".bm-acct"), foot = document.querySelector(".site-footer");
    var still = quiet || instant || calm.matches || !form.animate || document.hidden, seen = function (n) { return n && n.getBoundingClientRect().bottom > 24; };
    var held = [], fades = same ? [results] : [nav, hero, picker, results, foot].filter(Boolean), outs = [];
    root.classList.remove("nav-in");      // the page's own arrival animation has had its turn
    if (s) { own(s); if (same && !still) pickCategory(s.test.cat); else picked = s.test.cat; }
    function change() {
      if (s) fill(s);
      draw(to); window.scrollTo(0, 0); stretch();
      if (!same || !picker.contains(document.activeElement)) $(to === "home" ? "rk-title" : "rk-result-h").focus({ preventScroll: true });
    }
    if (still) { body.classList.remove("rk-leaving"); change(); if (!quiet && !instant) hush(700); if (after) after(0); return; }
    [head, acct].concat(same ? [picker] : []).forEach(function (n) { if (n) (seen(same ? picker : n) ? held : fades).push(n); });      // scrolled off the top, they fade in; the header and the tests under it always go together
    held = held.map(function (n) { return { n: n, y: n.getBoundingClientRect().top }; });
    var main = form.parentNode; main.inert = true;
    if (to === "results" && !same) { results.hidden = false; body.classList.add("rk-leaving"); }      // auth.js and analytics.js look for a result 40 ms after a submit
    fades.forEach(function (n) { if (n.offsetParent) outs.push(n.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 130, easing: "ease-in", fill: "forwards" })); });
    var timer = 0, finish = pending = function () {
      if (pending !== finish) return;
      pending = null; clearTimeout(timer); main.inert = false; body.classList.remove("rk-leaving");
      change(); hush(700);
      outs.forEach(function (a) { a.cancel(); });
      fades.forEach(function (n) {
        if (!n.offsetParent) return;
        n.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "ease-out" });
        if (n === hero || n === picker || n === results) n.animate([{ transform: "translateY(12px)" }, { transform: "none" }], { duration: 340, easing: EASE });
      });
      held.forEach(function (k) { var by = k.y - k.n.getBoundingClientRect().top; if (Math.abs(by) > 0.4) k.n.animate([{ transform: "translateY(" + by + "px)" }, { transform: "none" }], { duration: 340, easing: EASE }); });
      if (after) after(170);
    };
    // Wait for the fade itself, not for 130 ms to pass: a busy phone starts it late.
    timer = setTimeout(finish, 450);
    Promise.all(outs.map(function (a) { return a.finished; })).then(finish, function () {});
  }

  // ---------- entry ----------
  function seg(name) { return entry.querySelector('.seg[data-name="' + name + '"]'); }
  function press(name, value) {
    var g = seg(name);
    g.dataset.value = value;
    g.querySelectorAll("button").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.value === String(value) ? "true" : "false"); });
  }
  function weightUnit() { return A.units === "metric" ? "kg" : "lb"; }
  function lengthUnit() { return A.units === "metric" ? "cm" : "in"; }
  function inUnit(q, unit) {       // a kept quantity as a number in `unit`
    if (!q || q.text === "") return NaN;
    var v = parseFloat(q.text);
    return q.unit === unit ? v : T.round(E.convert(E.convert(v, q.unit, unit === "lb" || unit === "kg" ? "kg" : "cm"), unit === "lb" || unit === "kg" ? "kg" : "cm", unit), 1);
  }
  function textIn(q, unit) { if (!q) return ""; if (q.unit === unit) return q.text; var v = inUnit(q, unit); return isFinite(v) ? String(v) : ""; }
  function entryUnit() {           // the unit of the main number field; FFMI is worked out from a body weight
    return test.kind === "ffmi" ? weightUnit() : T.unitOf(test, A.units);
  }

  function drawEntry() {
    var m = mine(), lift = test.kind === "lift", work = test.kind === "ffmi", unit = entryUnit();
    var on = {
      variant: !!test.variant, lift: lift, time: test.kind === "time",
      height: test.kind === "height" || work, bf: work, value: !lift && test.kind !== "time" && test.kind !== "height",
      sex: true, units: lift || work || test.kind === "length" || test.kind === "height"
    };
    entry.querySelectorAll("[data-field]").forEach(function (el) { el.hidden = !on[el.dataset.field]; });
    entry.dataset.kind = test.kind;
    if (test.variant) {
      $("variant-l").textContent = test.variant.name;
      if (seg("variant").dataset.test !== test.id) {
        seg("variant").dataset.test = test.id;
        seg("variant").innerHTML = test.variant.options.map(function (o) { return '<button type="button" data-value="' + o[0] + '">' + o[1] + "</button>"; }).join("");
        entry.querySelector('[data-field="variant"]').classList.toggle("half-seg", test.variant.options.length === 2);
      }
      press("variant", m.variant);
    }
    $("reps").value = m.reps; press("sex", A.sex); press("units", A.units);

    // the main number
    $("value-l").textContent = (lift ? "Weight lifted" : work ? "Weight" : test.kind === "reps" ? "Reps in one set" : test.label || "");
    var st = $("value-st"), step = work ? [1, 1] : [T.stepOf(test, T.unitOf(test, "imperial")), T.stepOf(test, T.unitOf(test, "metric"))], her = A.sex === "f", eg = work ? her ? [140, 64] : [180, 82] : her && test.egF || test.eg || [0, 0];
    if (test.variant && m.variant === "both") eg = [eg[0] * 2, eg[1] * 2];
    st.dataset.stepLb = step[0]; st.dataset.stepKg = step[1];
    var v = $("value");
    v.dataset.egLb = eg[0]; v.dataset.egKg = eg[1]; v.placeholder = "e.g. " + eg[A.units === "metric" ? 1 : 0];
    v.inputMode = test.kind === "reps" || test.kind === "bpm" ? "numeric" : "decimal";
    v.value = textIn(m.value && sameKind(m.value.unit, unit) ? m.value : null, unit);
    $("value-u").textContent = { lb: "lb", kg: "kg", "in": "in", cm: "cm", reps: "reps", bpm: "bpm", "ml/kg/min": "", "kg/m2": "" }[unit] || "";
    st.classList.toggle("rk-nounit", !$("value-u").textContent);

    // one switch for the units: lb | kg, in | cm, or both at once where the form asks for a weight and a height
    var length = test.kind === "length", tall = test.kind === "height", tab = seg("units");
    $("units-l").textContent = work ? "Units" : lift ? "Weight unit" : "Unit";
    tab.children[0].textContent = work ? "lb, ft" : tall ? "ft" : length ? "in" : "lb"; tab.children[1].textContent = work ? "kg, cm" : tall || length ? "cm" : "kg";

    // height, time
    drawHeight(); if (work) drawFat(); if (lift) drawLift(eg[A.units === "metric" ? 1 : 0], step[A.units === "metric" ? 1 : 0]);
    $("t-h-wrap").hidden = !test.hours;
    var t = m.time || {}, egs = { one_mile: ["", 8, "00"], run_5k: ["", 28, "00"] }[test.id] || [];
    ["h", "m", "s"].forEach(function (k, i) { $("t-" + k).value = t[k] || ""; $("t-" + k).placeholder = egs[i] === "" ? "0" : egs[i]; });
    if (test.kind === "time") $("time-l").textContent = test.label;
    drawHow();
    clearError();
  }
  function sameKind(a, b) { var w = { lb: 1, kg: 1, "in": 2, cm: 2 }; return a === b || (w[a] && w[a] === w[b]); }

  // ---------- a barbell set: the weight ruler and rep stepper (rank-lift.js) ----------
  // The two hidden boxes, #value and #reps, are still the form's record of it. Like height, both numbers start as a
  // suggestion and don't count until they are the visitor's: moved, or tapped where they stand.
  var HALF = { value: "weight", reps: "reps" };      // the form's name for each half of the set, and the ruler's
  var EASY_REPS = 5, liftAt = "", lift = RankLift.mount($("rk-lift"), { weight: 185, reps: EASY_REPS, unit: "lb", step: 5, min: 10, max: 785 }, function (now, field) {
    if (field === "weight") $("value").value = now.weightSet ? RankLift.format(now.weight) : "";
    mine().reps = $("reps").value = now.repsSet ? now.reps : "";      // a weight brings its reps with it
    if (owing || $("rk-error")) clearError();
  });
  function drawLift(eg, step) {
    var unit = weightUnit(), w = parseFloat($("value").value), r = +$("reps").value, ends = T.loads(test, A.sex, unit), same = liftAt === test.id + unit;
    if (!(r >= 1 && r <= RankLift.MAX_REPS && r === Math.round(r))) { r = 0; mine().reps = $("reps").value = ""; }
    liftAt = test.id + unit;
    lift.set({ weight: w > 0 ? w : eg, weightSet: w > 0, reps: r || EASY_REPS, repsSet: r > 0, unit: unit, step: step, min: ends[0], max: ends[1] }, same && sheets.entry && sheets.entry.on);
  }

  // ---------- height: one "- 5'9" +" bar, an inch (or a centimeter) a step, as on the Fiber Calculator ----------
  // It starts at the average for the sex picked (CDC: men about 5'9", women about 5'4") and follows a change of sex
  // until the visitor moves it. Until they do it is only a suggestion, grey like an example in the other fields, and
  // doesn't count: nobody gets a rank for a height they never entered (every first-time visitor did, Dec 2026). Someone
  // who is exactly that tall taps the number, or presses Enter on it.
  var AVG = { imperial: { m: 69, f: 64, "": 67 }, metric: { m: 175, f: 162, "": 170 } }, TALLEST = { "in": { m: [40, 107], f: [40, 97] }, cm: { m: [102, 272], f: [102, 246] } };      // up to the tallest man and woman on record
  function tallest(u) { return TALLEST[u][A.sex === "f" ? "f" : "m"]; }
  function heightNow() { var u = lengthUnit(); return !A.height ? AVG[A.units][A.sex] : A.height.unit === u ? parseFloat(A.height.text) : Math.round(E.convert(parseFloat(A.height.text), A.height.unit, u)); }
  function drawHeight() {
    var h = $("height"), v = heightNow(), u = lengthUnit(), ft = Math.floor(v / 12), inch = T.round(v - ft * 12, 1);
    h.textContent = u === "cm" ? v + " cm" : T.feet(v);
    h.setAttribute("aria-valuenow", v); h.setAttribute("aria-valuemin", tallest(u)[0]); h.setAttribute("aria-valuemax", tallest(u)[1]);
    h.setAttribute("aria-valuetext", (u === "cm" ? v + " centimeters" : ft + " feet " + inch + (inch === 1 ? " inch" : " inches")) + (A.height ? "" : ", not set yet"));
    h.classList.toggle("is-unset", !A.height);
  }
  function keepHeight() { if (!A.height) { A.height = { text: String(heightNow()), unit: lengthUnit() }; drawHeight(); clearError(); } }      // "yes, that's me"
  $("height").addEventListener("click", keepHeight);
  function stepHeight(dir) {
    var u = lengthUnit(), v = heightNow(), to = dir > 0 ? Math.floor(v + 1e-6) + dir : Math.ceil(v - 1e-6) + dir;
    A.height = { text: String(Math.max(tallest(u)[0], Math.min(tallest(u)[1], to))), unit: u };
    drawHeight(); clearError();
  }
  $("height").addEventListener("keydown", function (e) {
    var d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 3, PageDown: -3 }[e.key];
    if (d) { e.preventDefault(); stepHeight(d); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); keepHeight(); }
  });
  entry.querySelectorAll(".rk-hb").forEach(function (b) { holdable(b, function () { stepHeight(+b.dataset.dir); }, function () { var was = A.height; return function () { A.height = was; drawHeight(); }; }); });
  // A tap is one step, holding keeps going. A finger's first step waits for the tap or the hold: a scroll that starts on
  // the button is neither, and must not set a height nobody chose. A busy phone can report the scroll after the hold has begun: then it is put back.
  // (`held`: the click after this press is already counted. `keep` remembers the value and returns what restores it.)
  function holdable(b, tick, keep) {
    var timer = 0, held = false, undo = null, since = 0;
    function stop() { clearTimeout(timer); clearInterval(timer); timer = 0; }
    b.addEventListener("pointerdown", function (e) {
      if (e.button) return;
      stop(); undo = keep(); since = e.timeStamp; held = e.pointerType !== "touch"; if (held) tick();
      timer = setTimeout(function () { held = true; tick(); timer = setInterval(tick, 90); }, 420);
    });
    ["pointerup", "pointerleave", "pointercancel", "blur"].forEach(function (ev) { b.addEventListener(ev, stop); });
    b.addEventListener("pointercancel", function (e) { if (held && undo && e.timeStamp - since < 1000) undo(); held = false; undo = null; });
    b.addEventListener("click", function (e) { if (held && e.detail) { held = false; return; } tick(); });      // no detail: a key or assistive tech, which had no press to count
    b.addEventListener("contextmenu", function (e) { e.preventDefault(); });
  }

  // ---------- body fat, for FFMI: the slider and example pictures from calc.js, as on the Protein Calculator ----------
  // Like height, it starts somewhere ordinary for the sex picked and follows a change of sex until it is moved, and like
  // height it is grey and doesn't count until it is theirs: moved, tapped where it stands, or picked from the pictures.
  var fat = B.bodyFat(true), fatFor = null, drawing = false;
  function fatOf(v, sex) { return v ? Math.max(sex === "f" ? 10 : 3, +v) : sex === "f" ? 28 : 20; }      // as low as the leanest picture for that sex
  function fatNow() { return fatOf(mine().fat, A.sex); }
  function drawFat() {
    var s = A.sex || "m";
    drawing = true; $("bf").min = fatOf(1, s); $("bf-lo").textContent = $("bf").min + "%"; $("bf").value = fatNow();
    if (fatFor !== A.sex) {      // no pictures until there is a sex: a woman would be shown men (Dec 2026)
      var first = fatFor === ""; fatFor = A.sex; $("bf-sex").hidden = !!A.sex; $("bf-cards").hidden = !A.sex;
      $("bf-hint").textContent = A.sex ? "Tap the one that looks most like you. Close enough is fine." : "Choose male or female to see the pictures.";
      if (A.sex) { fat.render(A.sex); $("bf-cards").querySelectorAll("img").forEach(function (i) { i.loading = "eager"; }); }      // here before they are asked for: they opened as blank cards and popped in
      if (first && A.sex && !calm.matches && $("bf-cards").animate && $("bf-cards").offsetHeight) {      // they open up from where the two buttons were, so what's below slides instead of jumping
        var tall = $("bf-cards").offsetHeight, shut = "inset(0 -8px -6px)";
        $("bf-cards").animate([{ height: "48px", clipPath: shut }, { height: tall + "px", clipPath: shut }], { duration: 300, easing: EASE });
        $("bf-cards").animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "ease-out" });
      }
    }
    $("bf").dispatchEvent(new Event("input", { bubbles: true })); drawing = false;
    drawOurs(); drawLean();
  }
  function drawOurs() {            // not theirs yet: grey, and no picture picked
    var set = !!mine().fat, f = $("bf").closest(".field");
    f.classList.toggle("is-unset", !set);
    $("bf").setAttribute("aria-valuetext", $("bf").value + "%" + (set ? "" : ", not set yet"));
    if (!set) f.querySelectorAll(".bf-card").forEach(function (c) { c.setAttribute("aria-pressed", "false"); });
  }
  function setFat() { if (drawing || test.kind !== "ffmi") return; mine().fat = $("bf").value; drawOurs(); drawLean(); if (hold) hold.moved = true; if (!hold || !hold.wait) clearError(); }
  $("bf").addEventListener("input", function (e) { setFat(); if (hold && hold.wait) e.stopImmediatePropagation(); });      // calc.js would take the note down
  // A tap on it where it stands, or on its label, says "yes, that's me". A scroll that starts on it moves it in passing:
  // it goes back to where it was, and so a note about it stays until the finger lifts.
  var hold = null;
  function thatsMe() { if (!mine().fat) { setFat(); drawFat(); } }      // drawFat: the matching picture is picked too
  $("bf").addEventListener("pointerdown", function (e) { hold = e.button ? null : { fat: mine().fat, wait: e.pointerType !== "mouse" }; });      // a mouse can't be scrolling
  $("bf").addEventListener("pointercancel", function () { if (hold && test.kind === "ffmi") { mine().fat = hold.fat; drawFat(); } hold = null; });
  document.addEventListener("pointerup", function (e) {      // only a press that began on it counts, wherever it ends
    var p = hold; hold = null;
    if (!p || test.kind !== "ffmi") return;
    if (p.moved) clearError(); else if (e.target === $("bf")) thatsMe();
  });
  $("bf").addEventListener("click", thatsMe);      // its label
  $("bf").addEventListener("keydown", function (e) { if ((e.key === "Enter" || e.key === " ") && !mine().fat) { e.preventDefault(); thatsMe(); } });
  $("bf-sex").addEventListener("click", function (e) {      // the same choice as the one at the top of the form
    var b = e.target.closest("button"); if (!b) return;
    seg("sex").querySelector('[data-value="' + b.dataset.value + '"]').click();
    trail(320); hush(700); $("bf-hint").focus({ preventScroll: true });      // the pictures took the buttons' place: neither a second tap nor a held key may pick one
  });
  // The examples open up under their button and the form moves with them, so the pictures and their percentages are on
  // screen: on a phone all but the tops of the first row were under "See where I rank" (Dec 2026). They fold away the same way.
  var guide = entry.querySelector(".bf-guide"), folding = null, trailing = 0;
  function follow() {              // as much of the pictures as fits, from their button down
    var area = entry.querySelector(".rk-bottom-body"), a = area.getBoundingClientRect(), g = guide.getBoundingClientRect(), by = Math.min(g.bottom - a.bottom + 8, g.top - a.top - 6);
    if (by > 0) area.scrollTop += by;
  }
  // step runs every frame for ms, then on until the form has kept its size for a few frames: a slow phone is still laying
  // the pictures out when the time is up. Scrolling by hand ends it.
  function track(ms, step) {
    var area = entry.querySelector(".rk-bottom-body"), till = performance.now() + (calm.matches ? 0 : ms), me = ++trailing, was = "", same = 0;
    (function go() {
      if (me !== trailing || step() === false) return;
      var size = area.clientHeight + "," + area.scrollHeight, now = performance.now();
      same = size === was ? same + 1 : 0; was = size;
      if (now < till || same < 4 && now < till + 3000) requestAnimationFrame(go);
    })();
  }
  ["wheel", "touchmove"].forEach(function (n) { entry.querySelector(".rk-bottom-body").addEventListener(n, function () { trailing++; }, { passive: true }); });
  function trail(ms) {
    track(ms, function () { if (!guide.open) return false; follow(); });
  }
  function foldNow() { if (folding) folding.cancel(); folding = null; trailing++; guide.open = false; guide.classList.remove("rk-folding"); }
  guide.querySelector("summary").addEventListener("click", function (e) {
    e.preventDefault();
    var open = !guide.open || guide.classList.contains("rk-folding"), from = guide.offsetHeight, to, clip = "inset(0 -8px -6px)";
    if (folding) folding.cancel();
    folding = null; trailing++; guide.classList.toggle("rk-folding", !open);
    if (calm.matches || !guide.animate) { guide.classList.remove("rk-folding"); guide.open = open; if (open) { giveRoom(); trail(0); } return; }
    if (open) from += giveRoom();      // the pictures take it, so the form keeps its height as they start
    guide.open = true;             // folding away: open until it is shut
    to = open ? guide.offsetHeight : Math.round(this.getBoundingClientRect().bottom - guide.getBoundingClientRect().top);
    folding = guide.animate([{ height: from + "px", clipPath: clip }, { height: to + "px", clipPath: clip }], { duration: open ? 340 : 240, easing: EASE });
    folding.onfinish = function () { folding = null; if (!open) foldNow(); };
    if (open) trail(360);
  });
  $("bf-cards").addEventListener("click", function (e) { if (e.target.closest(".bf-card")) setFat(); });      // calc.js has moved the slider by now
  // What the weight and body fat come to, so nobody has to know their lean mass.
  function drawLean() {
    var w = parseFloat($("value").value), out = $("rk-lean"), set = !!mine().fat;
    // always one short line, so what's below stays put; and nothing is worked out from a number that isn't theirs
    out.hidden = false;
    out.textContent = !set ? "Slide to set yours." : !(w > 0) ? "Add your weight above." : "About " + Math.round(w * (1 - fatNow() / 100)) + " " + weightUnit() + " of lean mass.";
  }
  $("value").addEventListener("input", function () { if (test.kind === "ffmi") drawLean(); });

  // The one thing to know before answering. "Data & method" has the rest.
  function drawHow() { $("rk-how").textContent = test.hint; $("rk-how").dataset.test = test.id; }

  // Everything typed so far, kept before the form is redrawn or another test is picked.
  function keep() {
    if (!entry.open) return;
    var m = mine(), unit = entryUnit();
    if (test.kind !== "time" && test.kind !== "height") m.value = changed(m.value, $("value").value, unit);
    if (test.kind === "time") m.time = { h: $("t-h").value, m: $("t-m").value, s: $("t-s").value };
    if (test.kind === "lift") m.reps = $("reps").value;
  }
  function changed(q, text, unit) { return text === "" ? null : q && sameKind(q.unit, unit) && textIn(q, unit) === text ? q : { text: text, unit: unit }; }

  entry.addEventListener("click", function (e) {
    var b = e.target.closest(".seg button"); if (!b) return;
    var name = b.closest(".seg").dataset.name, v = b.dataset.value; if (!name) return;      // the pictures' own pair: its listener is above
    keep();
    if (name === "units") { A.units = v; B.store("seg.units", v); }
    else if (name === "sex") A.sex = v;
    else mine()[name] = v;
    drawEntry();
  });
  // Time boxes: pasting or typing 24:30 into one box fills them all, and a full box moves on to the next.
  // `run`: the seconds carry straight on from the minutes, so the digits read as one number: 830 is 8:30, 9000 is 90:00.
  var run = false;
  $("t-s").addEventListener("blur", function () { run = false; });
  $("t-s").addEventListener("pointerdown", function () { run = false; });      // a tap on the seconds means these are seconds: 60 and 0 is an hour
  ["t-h", "t-m", "t-s"].forEach(function (id) {
    $(id).addEventListener("input", function (e) {
      var el = $(id), text = el.value;
      if (e.data && /^[:.\s]$/.test(e.data)) {
        el.value = text.replace(/\D/g, "").slice(0, 3);
        if (id === "t-s") {
          var first = $("t-m").value;
          if (el.value && test.hours && !$("t-h").value) { $("t-h").value = first; $("t-m").value = el.value; el.value = ""; }
          else if (!test.hours && first.length === 2 && el.value.length === 1) { $("t-m").value = first + el.value; el.value = ""; }      // "105:00" is 105 minutes
          else if (!test.hours && el.value && +first > 0 && +first < 4) { $("t-m").value = +first * 60 + +el.value; el.value = ""; }      // "1:05:00" is 65 minutes
        }
        else if (el.value) $(id === "t-h" ? "t-m" : "t-s").focus();
        return;
      }
      if (/[:.\s]/.test(text.trim()) || (id === "t-m" && e.inputType === "insertFromPaste" && /^\d{3,6}$/.test(text.trim()))) {      // "2430" pasted is 24:30
        var s = T.readClock(text);
        if (isFinite(s)) {
          var h = Math.floor(s / 3600);
          $("t-h").value = test.hours ? h : ""; $("t-m").value = test.hours ? Math.floor(s % 3600 / 60) : Math.floor(s / 60); $("t-s").value = ("0" + Math.round(s % 60)).slice(-2);
          $("t-s").focus();
        }
        return;
      }
      el.value = text.replace(/\D/g, "").slice(0, 3);
      if (!e.data) run = false;
      if (id === "t-s" && run && !test.hours) {
        var all = $("t-m").value + el.value, n = all.length;
        if (el.value.length === 1 && test.id === "one_mile" && +$("t-m").value >= 60 || el.value.length === 3) {      // "83" and "0": 8:30, until one more digit makes it 83:00
          if (+all.slice(0, n - 2) > 180) all = all.slice(0, --n);      // no such time: the extra digit is a slip
          $("t-m").value = all.slice(0, n - 2); el.value = all.slice(n - 2);
        }
      }
      if (id === "t-m" && el.value.length === 2 && document.activeElement === el) { $("t-s").focus(); run = !$("t-s").value; }
    });
  });

  function askSet(gaps) {
    var need = gaps.join(), shown = gaps.filter(function (n) { return HALF[n]; }).map(function (n) { return lift.part(HALF[n]).getAttribute("aria-valuetext").split(",")[0].replace(" ", "\u00a0"); }).join(" for ");
    var what = { "value,reps": gaps[0] === "sex" ? "enter the weight you lifted and your reps." : "enter the weight and reps.", value: "enter the weight you lifted.", reps: "enter how many reps you did." }[need.replace(/^sex,?/, "")], e;
    e = new T.Problem(gaps[0], !what ? "Choose male or female." : gaps[0] === "sex" ? "Choose male or female, then " + what
      : what.replace("e", "E") + " If " + shown + " is right, tap " + (gaps.length > 1 ? "the weight." : "it."));
    e.fields = gaps; return e;
  }
  function noHeight() { return new T.Problem("height", "Set your height. If " + $("height").textContent + " is right, tap it."); }
  // Muscle Mass needs three things, and so does a lift. Whatever is still missing is asked for at once, so nobody is told off twice.
  function missing() {
    var out = test.kind === "lift" && !A.sex ? ["sex"] : [];
    if (!(parseFloat($("value").value) > 0)) out.push("value");
    if (test.kind === "lift") return mine().reps ? out : out.concat("reps");
    if (!A.height) out.push("height");
    if (!mine().fat) out.push("bf");
    return out;
  }
  function askFor(gaps) {
    if (test.kind === "lift") return askSet(gaps);
    var weigh = gaps[0] === "value", tall = $("height").textContent, fat = fatNow() + "%", e;
    if (gaps.length === 1) e = weigh ? new T.Problem("value", "Enter your weight.") : gaps[0] === "height" ? noHeight() : new T.Problem("bf", "Set your body fat. If " + fat + " is right, tap it.");
    else if (weigh) e = new T.Problem("value", "Enter your weight, then set your " + (gaps.length === 3 ? "height and body fat." : gaps[1] === "height" ? "height." : "body fat."));
    else e = new T.Problem("height", "Set your height and body fat. If " + tall + " or " + fat + " is right, tap it.");
    e.fields = gaps; return e;
  }
  // The score in its own unit, checked. Throws a T.Problem naming the field to fix.
  function readEntry(ref) {
    var m = mine(), unit = T.unitOf(test, A.units), value = parseFloat($("value").value), field = "value", score, est = false;
    if ($("value").validity.badInput) value = NaN;
    if (test.kind === "time") {
      field = "t-m";
      var h = test.hours ? $("t-h").value : "", min = $("t-m").value, s = $("t-s").value;
      if (h === "" && min === "" && s === "") throw new T.Problem(field, "Enter your time.");
      if (![h, min, s].every(function (x) { return /^\d*$/.test(x); })) throw new T.Problem(field, "Enter your time in numbers.");
      if (+s > 59 && (+h || +min)) throw new T.Problem("t-s", "Seconds go up to 59.");
      if (test.hours && h !== "" && +min > 59) throw new T.Problem(field, "Minutes go up to 59 when you enter hours.");
      score = (+h || 0) * 3600 + (+min || 0) * 60 + (+s || 0);
    } else if (test.kind === "height" || test.kind === "ffmi") {
      var tall = heightNow();
      if (test.kind === "height") { if (!A.height) throw noHeight(); field = "height"; score = tall; }
      else {
        var gaps = missing(); if (gaps.length) throw askFor(gaps);
        var meters = E.convert(tall, lengthUnit(), "cm") / 100;
        score = T.round(E.convert(value * (1 - fatNow() / 100), weightUnit(), "kg") / (meters * meters), 1); est = true;      // to one decimal, as it is shown
        var fits = T.limits(ref, "kg/m2"); if (score < fits[0] || score > fits[1]) throw new T.Problem("value", "That gives an FFMI of " + score + ", which is outside what we can rank. Check your weight, height and body fat.");
      }
    } else score = value;
    if (test.kind === "lift") {
      if (+m.reps !== Math.round(+m.reps)) throw new T.Problem("reps", "Enter whole reps only.");
      if (+m.reps < 1) throw new T.Problem("reps", "Enter at least 1 rep.");
      if (!(+m.reps <= 12)) throw new T.Problem("reps", "Use a set of 1 to 12 reps. The estimate is too rough past that.");
      est = +m.reps > 1;
      if (est) score = Math.round(T.oneRepMax(value, +m.reps));      // whole numbers, like the 1-Rep Max calculator
    }
    try { T.check(test, ref, score, unit); } catch (e) {
      if (!(e instanceof T.Problem)) throw e;
      if (est && test.kind === "lift") e.message = "That\u2019s an estimated 1-rep max of " + Math.round(score).toLocaleString("en-US") + " " + unit + ". We can rank " + T.rangeText(test, ref, unit) + ".";      // they typed a weight that does fit
      e.field = field; throw e;
    }
    return { score: score, unit: unit, estimated: est };
  }

  var edited = null;               // an FFMI changed on the results page, on its way back from signing in
  function submitEntry() {         // -> the result, or null when something has to be fixed first
    var refs = files[test.id].refs, m = mine(), was = edited;
    edited = null; lift.stop(); keep();
    try {
      // checked in the order the form asks. The limits are the same for men and women.
      var gaps = test.kind === "lift" ? missing() : []; if (gaps.length) throw askFor(gaps);
      if (!A.sex) throw new T.Problem("sex", "Choose male or female.");
      // lifters or runners first, then everyone. On the way back from signing in: whichever they were looking at.
      var among = wish && wish.test === test.id && wish.among !== test.crowd ? "" : test.crowd || "";
      var ref = T.pickGroup(test, refs, { sex: A.sex, variant: m.variant, among: among }), got = readEntry(ref);
      if (was && was.test === test.id) got = { score: was.score, unit: got.unit, estimated: false };
      wish = null;
      return make(ref, got, among);
    } catch (e) {
      if (!(e instanceof T.Problem)) throw e;
      problem(e);
      return null;
    }
  }
  function problem(e, quiet) {     // quiet: the note they are already answering, now shorter. Nothing scrolls under their finger
    var id = e.field, half = test.kind === "lift" ? HALF : {}, set = half[id];
    function box(n) { return half[n] ? lift.part(half[n]) : $(n); }
    B.error(entry, e.message, set ? "rk-lift" : id); lift.wrong((e.fields || [id]).map(function (n) { return half[n] || ""; }).join(" ").trim());
    owing = e.fields && (quiet || e.fields.length > 1) ? { test: test.id, note: e.message } : null;
    (e.fields || []).forEach(function (n) { if (n !== id) { var f = box(n); f.closest(".field").classList.add("field-invalid"); f.setAttribute("aria-invalid", "true"); f.setAttribute("aria-describedby", ((f.getAttribute("aria-describedby") || "") + " rk-error").trim()); } });
    var el = box(id);
    if (!el) return;
    if (el.matches(".seg")) el = el.querySelector("button");
    if (el.tagName === "INPUT" || id === "height" || set) el.setAttribute("aria-invalid", "true");
    showError(el, quiet);
  }
  // The message sits by the button, which is always on screen, and the field scrolls into view above it. Focus stays where
  // it is. It is announced (role=alert) and tied to its field.
  var errorAt = 0, owing = null;      // owing: the note that asked for more than one thing. It stays, for what is left, until they are all there
  function showError(el, quiet) {
    var box = entry.querySelector(".form-error:not([hidden])"); if (!box) return;
    box.id = "rk-error"; box.classList.toggle("rk-again", performance.now() - errorAt < 60); errorAt = 0;      // a second press with something still to fix: the message is already open
    if (el) el.setAttribute("aria-describedby", ((el.getAttribute("aria-describedby") || "") + " rk-error").trim());
    if (!el || quiet) return;
    // The note takes its room from the fields as it opens, so they are kept in view until it has: all that it names where they fit, the first one always.
    var named = [].slice.call(entry.querySelectorAll(".field-invalid")).reverse();
    track(260, function () { named.forEach(function (f, i) { (i < named.length - 1 && f.querySelector("[aria-invalid]") || f).scrollIntoView({ block: "nearest" }); }); });
  }
  function clearError() {
    var gaps = owing && owing.test === test.id ? missing() : [], left = gaps.length ? askFor(gaps) : null;
    if (left && left.message === owing.note) return;
    owing = null;
    B.error(entry, ""); lift.wrong("");
    entry.querySelectorAll("[aria-invalid]").forEach(function (n) { n.removeAttribute("aria-invalid"); });
    entry.querySelectorAll('[aria-describedby~="rk-error"]').forEach(function (n) {
      var rest = n.getAttribute("aria-describedby").replace(/\s*\brk-error\b/, "").trim();
      if (rest) n.setAttribute("aria-describedby", rest); else n.removeAttribute("aria-describedby");
    });
    var box = $("rk-error"); if (box) { box.removeAttribute("id"); errorAt = performance.now(); holdRoom(box); }
    if (left) problem(left, true);
  }
  // An answered note leaves its room behind. The sheet stands on the bottom of the screen, so without it the whole form dropped
  // under the finger, and a second tap on "+" landed on Female.
  function holdRoom(box) {
    box.classList.add("rk-held", "rk-again");      // its full height, even while it is still opening
    box.style.minHeight = box.offsetHeight + "px";
  }
  // Room that no note is using any more, given up: how many pixels it was.
  function giveRoom() {
    var box = entry.querySelector(".rk-held"), foot = box && box.closest(".rk-bottom-foot"), was = foot && foot.offsetHeight; if (!box) return 0;
    if (box.hidden) freeRoom(); else box.style.minHeight = "";
    return was - foot.offsetHeight;
  }
  function freeRoom() { var box = entry.querySelector(".rk-held"); if (box) { box.classList.remove("rk-held", "rk-again"); box.style.minHeight = ""; } }
  entry.addEventListener("input", function (e) { if (e.target !== $("bf")) clearError(); });      // the slider: setFat

  var waiting = "";       // the test whose numbers a submit is waiting for
  function stopWaiting() { waiting = ""; $("rk-submit").removeAttribute("aria-busy"); $("rk-submit").textContent = "See where I rank"; }
  form.addEventListener("submit", function (e) {
    e.preventDefault(); settle();
    if (!sheets.entry.on) { e.stopImmediatePropagation(); return; }      // Enter on the What If slider submits the form too
    var f = files[test.id];
    if (!f || !f.refs) {           // the numbers are still on their way: come back when they're here
      if (waiting === test.id) return;
      var id = waiting = test.id; $("rk-submit").setAttribute("aria-busy", "true"); $("rk-submit").textContent = "One second\u2026";
      var still = function () { if (waiting !== id) return false; stopWaiting(); return sheets.entry.on && test.id === id; };
      load(test.id).then(function () { if (still()) form.requestSubmit(); },
        function () { if (still()) { B.error(entry, "The comparison data didn\u2019t load. Check your connection and try again."); showError(); } });
      return;
    }
    var s = submitEntry(); if (!s) return;
    // The form's step in the browser's history becomes the result. A second go at the test on screen has its place there already.
    var again = view === "results" && shown.test === s.test, mineNow = here();
    done[s.test.id] = s;
    if (again) drop(); else history.replaceState({ rk: "results", rkTest: s.test.id, rkDepth: mineNow.rkDepth || 1 }, "");
    sheets.entry.shut(instant, function () { $("rk-result-h").focus({ preventScroll: true }); });
    swap("results", s, reveal);
    instant = false;
  });

  // ---------- results ----------
  function make(ref, got, among) {
    // the What If starts on YOU and moves from there (Tony, Dec 2026). Last, the answers behind this result: the form may be changed again without being submitted
    return build(test, ref, got, among, got.score, { units: A.units, sex: A.sex, height: A.height || { text: String(heightNow()), unit: lengthUnit() }, entry: Object.assign({}, mine()) });
  }
  function build(t, ref, got, among, what, from) {
    var s = { test: t, among: among, ref: ref, unit: got.unit, score: got.score, estimated: got.estimated, what: got.score, from: from };
    s.axis = T.axis(t, ref, got.unit, [got.score]);
    fitAxis(s); s.base = s.axis;      // typing measures the axis from here, so half-typed numbers don't stretch it
    s.what = what; fitAxis(s);
    s.now = T.rank(ref, got.score, got.unit);
    return s;
  }
  // Put a result on the page: a new one, or an earlier one. Each keeps its own save card. The card changes hands at once
  // (auth.js looks for it 40 ms after a submit); the words change when the last result has faded.
  function own(s) {
    var card = results.querySelector(".bm-save");
    clearTimeout(sayT); $("rk-live").textContent = "";
    if (card) { if (shown) shown.card = card; card.remove(); }
    if (s.card) results.querySelector(".rk-actions").insertAdjacentElement("afterend", s.card);
    shown = s;
  }
  function fill(s) {
    var t = s.test;
    $("rk-result-h").textContent = t.name + ": your result";
    $("rk-ask").textContent = t.ask;
    $("rk-what-u").textContent = T.suffix(t, s.unit, s.what);
    [$("rk-score"), $("rk-what")].forEach(function (el) { el.inputMode = s.unit === "s" || t.kind === "reps" || t.kind === "bpm" ? "numeric" : t.kind === "height" && s.unit === "in" ? "text" : "decimal"; });
    $("rk-score").value = T.show(t, s.score, s.unit); $("rk-what").value = T.show(t, s.what, s.unit);
    $("rk-source").textContent = T.SOURCE_LINE;
  }
  // Lifts, runs and the like open on the people who do them, with everyone one tap away: same result, same What If,
  // another group.
  var who = $("rk-who"), wish = null;      // wish: the group a saved result was looking at, on the way back from signing in
  function regroup(s, among) {
    s.among = among;
    s.ref = T.pickGroup(s.test, files[s.test.id].refs, { sex: s.from.sex, variant: s.from.entry.variant, among: among });
    s.axis = T.axis(s.test, s.ref, s.unit, [s.score]); fitAxis(s); s.base = s.axis;
    s.now = T.rank(s.ref, s.score, s.unit);
  }
  function rankAmong(among) {
    var s = shown, curve = chart.clientWidth && !playing ? drawn : null, thumb = +range.value;
    if (s.among === among) return;
    regroup(s, among);
    render();
    if (curve) glideFrom(s.score, curve, thumb);      // the curve reshapes, and the scale, the marks and the slider slide with it
  }
  // The tabs above the chart and the ones in "How you stack up" are the same switch, so the two can't disagree.
  [who, $("rk-stack-who")].forEach(function (strip) { strip.addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (!b || b.dataset.among === shown.among) return;
    rankAmong(b.dataset.among);
    say(T.phrase(shown.test, shown.now) + ".");
    document.dispatchEvent(new CustomEvent("bm:result-changed"));
  }); });
  function drawWho() {
    whoTabs(who, shown.among);
  }
  function whoTabs(strip, among) {
    var b = strip.firstChild, c = shown.test.crowd || "";
    strip.hidden = !c;
    if (b.dataset.among !== c) { b.dataset.among = c; b.textContent = "Vs " + c; }
    strip.querySelectorAll("button").forEach(function (n) { n.setAttribute("aria-pressed", n.dataset.among === among ? "true" : "false"); });
  }
  function called(t) { return t.called || t.name; }
  function fitAxis(s) {            // grows to include a typed score; never shrinks while someone is exploring
    var a = s.axis;
    if (s.score >= a.lo && s.score <= a.hi && s.what >= a.lo && s.what <= a.hi) return;
    s.axis = T.axis(s.test, s.ref, s.unit, [s.score, s.what]);
  }
  // Fields are as wide as their text. The score is 50px, and smaller only when one line can't hold it.
  function fit(el) {
    el.style.setProperty("--n", Math.max(2, el.value.length));
    if (el !== $("rk-score")) return;
    el.style.setProperty("--len", el.value.length || 1);
    var top = document.querySelector(".rk-top"), num = el.closest(".rk-num"), size = 36, room = $("rk-chart").clientWidth - 30;
    if (room <= 0) return;
    for (;; size -= 2) { top.style.setProperty("--size", size + "px"); if (size <= 24 || (num.offsetWidth + 16 + top.lastElementChild.offsetWidth <= room && parseFloat(getComputedStyle(el).fontSize) <= 72)) return; }      // 72: as tall as the field holds, for a phone set to very large text
  }
  // The line under the chart carries the result, so it is as big as it can be on one line.
  function fitCap() {
    oneLine($("rk-cap"), 16.5); oneLine($("rk-then"), thenSize());
    var k = $("rk-stack-k"); k.style.fontSize = ""; oneLine(k, parseFloat(getComputedStyle(k).fontSize), 34);      // 34: the box's sides
  }
  // The What If line keeps one size while the slider moves and on both Who tabs: the one its longest wording needs.
  var longest = {};
  function wide(v) { var u = T.suffix(shown.test, shown.unit, v); return T.show(shown.test, v, shown.unit).length + (u ? u.length + 1.05 : 0); }      // 1.05ch: the .42em before the unit
  function thenSize() {
    var s = shown, t = s.test, room = $("rk-then").parentNode.clientWidth, refs = files[t.id].refs, key = [t.id, s.from.sex, s.from.entry.variant, s.score, s.what > s.axis.hi || s.what < s.axis.lo ? s.what : "", s.unit].join();
    if (longest.key !== key) {
      longest = { key: key, em: 0.4 * T.thenLine(t, s.ref, s.score, s.score, s.unit).length, show: wide(s.score) };       // show: how many characters wide the What If field is at most, so the question around it stands still
      (t.crowd ? [t.crowd, ""] : [""]).forEach(function (among) {
        var ref = among === s.among ? s.ref : T.pickGroup(t, refs, { sex: s.from.sex, variant: s.from.entry.variant, among: among });
        var ax = ref === s.ref ? s.axis : T.axis(t, ref, s.unit, [s.score, s.what]), g = T.limits(ref, s.unit), st = T.stepOf(t, s.unit);
        var lo = Math.max(g[0], ax.lo), hi = Math.min(g[1], ax.hi), by = st * Math.max(1, Math.ceil((hi - lo) / st / 120));
        for (var v = Math.ceil(lo / st) * st; v <= hi; v += by) { longest.show = Math.max(longest.show, wide(T.round(v, 4))); longest.em = Math.max(longest.em, 0.4 * T.thenLine(t, ref, s.score, T.round(v, 4), s.unit).length); }
      });
    }
    return Math.max(11, Math.min(17.5, Math.floor((room - 6) / longest.em * 2) / 2));
  }
  function oneLine(line, size, less) {
    var room = line.parentNode.clientWidth - (less || 0);
    if (room <= 0) return;
    line.style.fontSize = size + "px";
    while (line.offsetWidth > room && size > 11) line.style.fontSize = (size -= 0.5) + "px";
  }
  // "Faster than 96% of men who run", for the score the slider is on
  function drawThen(what) {
    var s = shown, line = $("rk-then"), b = document.createElement(T.onYou(s.score, what) ? "span" : "b");
    b.textContent = T.thenLine(s.test, s.ref, s.score, what, s.unit); line.textContent = ""; line.appendChild(b);
  }
  function drawBest() { var b = T.best(shown.test, shown.now); $("rk-best-k").textContent = b.word; $("rk-pct").textContent = b.share; $("rk-pct").closest(".rk-best").style.visibility = ""; }
  // Pale words, the share in YOU's own cyan.
  function drawCap() {
    var line = $("rk-cap"), bits = sharing(T.caption(shown.test, shown.now)); line.textContent = ""; line.classList.remove("is-note");
    bits.forEach(function (bit, i) { line.appendChild(i === 1 ? el("b", bit) : document.createTextNode(bit)); });
  }
  function sharing(text) { var m = /[\d.]+%/.exec(text); return m ? [text.slice(0, m.index), m[0], text.slice(m.index + m[0].length)] : [text, "", ""]; }      // "Better than ", "78%", " of men who lift"
  // The words on their own, without touching the marks or the slider.
  function lines() {
    var s = shown;
    drawBest(); drawCap(); drawThen(s.what); fitCap();
  }
  function render() {
    stopReveal();
    var s = shown, t = s.test;
    var unit = t.kind === "ffmi" ? "" : T.suffix(t, s.unit, s.score);      // the label over it already says FFMI
    $("rk-unit").textContent = T.cardLabel(t, s.estimated); $("rk-score-u").textContent = unit;
    $("rk-score").setAttribute("aria-label", "My result: " + $("rk-unit").textContent + (unit ? ", " + unit : ""));
    drawCap(); drawBest();
    drawThen(s.what);
    drawPicker(); drawWho(); drawStack(); fit($("rk-score")); fitCap(); $("rk-what").parentNode.style.setProperty("--most", longest.show); fit($("rk-what"));
    // slider: runs the same way as the axis, so a faster time is to the right
    var r = $("rk-range"), f = span().at(s.what);
    r.min = 0; r.max = 1; r.value = f;
    r.parentNode.style.setProperty("--p", f.toFixed(4));
    describe();
    paintChart();
  }
  function describe() {            // the slider and the chart, in words
    var s = shown, t = s.test, then = T.rank(s.ref, s.what, s.unit);
    $("rk-range").setAttribute("aria-valuetext", T.full(t, s.what, s.unit) + ", " + T.thenSaid(t, s.ref, s.score, s.what, s.unit));
    $("rk-chart").setAttribute("aria-label", "Bell curve of " + T.whom(s.ref) + ". You: " + T.full(t, s.score, s.unit) + ", " + T.phrase(t, s.now, true) + "." + (atHome(s) ? "" : " What if: " + T.full(t, s.what, s.unit) + ", " + T.phrase(t, then, true) + "."));
  }
  // ---------- the same score by age, underneath it all ----------
  var stacked = "";
  function drawStack() {
    var s = shown, key = [s.ref.id, s.from.entry.variant, s.score, s.unit].join("|"), box = $("rk-stack");
    if (key === stacked) return;             // the What If doesn't change it
    stacked = key;
    var refs = files[s.test.id].refs, group = { sex: s.from.sex, variant: s.from.entry.variant, among: s.among };
    var all = T.stack(s.test, refs, group, T.pickGroup(s.test, refs, group), s.score, s.unit);
    whoTabs($("rk-stack-who"), s.among);
    var list = $("rk-rows"), rows = all.rows;
    box.hidden = !rows.length;
    $("rk-stack-k").textContent = all.head;
    while (list.children.length > rows.length) list.lastChild.remove();
    while (list.children.length < rows.length) { var li = document.createElement("li"); li.innerHTML = '<span class="rk-rl"></span><span class="rk-bar" aria-hidden="true"><i></i></span><b></b>'; list.appendChild(li); }
    rows.forEach(function (row, i) {
      var li = list.children[i];
      li.children[0].textContent = row.label; li.children[1].firstChild.style.width = row.share + "%"; li.children[2].textContent = row.text;
    });
  }

  // What the slider covers: the chart's scale, minus any part nobody can score (the hill's foot below zero reps).
  // at() and value() go between a score and how far along the slider it is (0 left, 1 right), on the chart's own scale.
  function span() {
    var a = shown.axis, g = T.limits(shown.ref, shown.unit), lo = Math.max(a.lo, g[0]), hi = Math.min(a.hi, g[1]), from = a.at(lo), wide = a.at(hi) - from;
    return {
      lo: lo, hi: hi, reversed: a.reversed,
      at: function (v) { var f = (a.at(v) - from) / wide; return a.reversed ? 1 - f : f; },
      value: function (f) { return a.value(from + (a.reversed ? 1 - f : f) * wide); }
    };
  }
  function model(withWhat) {
    var s = shown;
    return { ref: s.ref, ax: s.axis, unitToStored: function (v) { return E.convert(v, s.unit, s.ref.unit); }, you: s.score, what: withWhat ? s.what : null, whatText: withWhat ? T.full(s.test, s.what, s.unit) : "" };
  }
  var chart = $("rk-chart");
  var grown = 0;                    // px the graph has grown with the scroll: stretch()
  var drawn = null, at = null;      // the plan on screen, and the score its YOU stands on
  // The What If follows the finger: only its marker, its label and its line of words change, so nothing else is redrawn.
  // When its number passes YOU its label fades out where it was, still saying what it said there, and in on the other
  // side: a number is never on the side it doesn't belong on, not even half faded.
  var SLIP = 200, slip = { on: false }, whatAt = 0, lean = {};
  function followWhat(v) {         // v: exactly where the slider is, between the steps the words go by
    if (!drawn || !drawn.what || playing || glide.on) return;
    whatAt = v;
    var was = drawn.what, now = performance.now();
    // Its label stands on the side the number belongs on: 200 is never written to the right of a 208.
    // On a test with few steps the marker can be clear of YOU while its number is still theirs: then where it stands decides.
    var x = drawn.at(v), off = x - drawn.you.x, side = !atHome(shown) ? (shown.what > shown.score) === !shown.axis.reversed ? 1 : -1 : Math.abs(off) > 7.6 ? (off > 0 ? 1 : -1) : was.side;
    var w = Chart.ghost(drawn, x, T.full(shown.test, shown.what, shown.unit), side);
    if (w.side !== was.side && !calm.matches) {
      var f = slip.on ? Math.min(1, (now - slip.from) / SLIP) : 1;      // turned round half-way: carry on from this shade
      slip = { on: true, from: now - SLIP * (1 - f), old: f < 0.5 ? slip.old : was }; requestAnimationFrame(slide);
    }
    placeWhat(w);
  }
  function atHome(s) { return s.what === s.score; }
  function placeWhat(w) {
    var f = Math.min(1, (performance.now() - slip.from) / SLIP), o = slip.old, on = w;
    if (f >= 1) slip.on = false;
    if (slip.on) {      // on the way out the label stays put while the diamond goes on, so its thin line is gone at once
      on = {}; for (var k in w) on[k] = w[k];
      if (f < 0.5) { on.text = o.text; on.textX = o.textX; on.textY = o.textY; on.seen = o.seen * (1 - 2 * f); on.lead = 0; } else on.seen *= 2 * f - 1;
    }
    drawn.what = w; Chart.moveGhost(chart, on);
  }
  function slide() {
    if (!slip.on || !drawn || !drawn.what) return;
    placeWhat(Chart.ghost(drawn, drawn.at(whatAt), drawn.what.text, drawn.what.side));
    if (slip.on) requestAnimationFrame(slide);
  }
  // A step from the keyboard or a typed What If glides there.
  function glideWhat(from, to) {
    var run = lean = {}, s = shown, plan = drawn, start = 0;
    if (calm.matches || playing || from === to) return;
    followWhat(from);
    requestAnimationFrame(function tick(now) {
      if (run !== lean || shown !== s || drawn !== plan) return;
      start = start || now; var f = Math.min(1, (now - start) / 180);
      followWhat(from + (to - from) * (1 - Math.pow(1 - f, 3)));
      if (f < 1) requestAnimationFrame(tick);
    });
  }
  function paintChart(you, from, part) {
    var w = chart.clientWidth, m; if (!w || !shown) return;
    m = model(true); m.grow = grown; if (you != null) { m.you = you; if (atHome(shown)) m.what = you; }      // a What If nobody has moved goes with YOU
    at = m.you; if (from) { m.from = from; m.part = part; }
    slip.on = false; whatAt = shown.what;
    chart.innerHTML = Chart.svg(drawn = Chart.plan(m, w));
    if (playing) showFrame();
  }

  // ---------- the reveal: 1.4 seconds, only when a new result arrives ----------
  // The timing lives in rank-chart.js. Any change during it, or Back, goes straight to the finished picture.
  var playing = null;
  function reveal(wait) {          // wait: ms until the card has all but arrived
    if (calm.matches || !chart.clientWidth) return;
    var run = playing = { ms: 0, from: 0, last: 0, waited: 0, first: 0 };
    startRoll(); showFrame();
    requestAnimationFrame(function tick(at) {
      if (playing !== run) return;
      if (calm.matches) { stopReveal(); return; }
      run.first = run.first || at;
      if (at - run.first < (wait || 0)) { requestAnimationFrame(tick); return; }
      // A slow phone is still laying the page out: hold the first picture until frames come quickly, or half a second at most.
      if (!run.from) {
        if (run.last) run.waited += at - run.last;
        if (run.waited < 500 && !(run.last && at - run.last < 34)) { run.last = at; requestAnimationFrame(tick); return; }
        run.from = at;
      }
      run.ms = at - run.from;
      if (run.ms >= Chart.LONG) { stopReveal(); return; }
      showFrame(); requestAnimationFrame(tick);
    });
    run.late = setTimeout(function () { if (playing === run) stopReveal(); }, 3000);      // a hidden tab draws no frames
  }
  function showFrame() {
    var at = Chart.frame(chart, drawn, playing.ms);
    $("rk-cap").style.opacity = $("rk-then").style.opacity = at.cap; $("rk-cap").style.transform = "translateY(" + (2 * (1 - at.cap)).toFixed(2) + "px)";
    $("rk-score-u").style.opacity = at.unit;
    if (at.landed) stopRoll(); else drawRoll(playing.ms);
  }
  function stopReveal() {
    if (!playing) return;
    clearTimeout(playing.late); playing = null;
    ["rk-cap", "rk-then", "rk-score-u"].forEach(function (id) { $(id).style.opacity = $(id).style.transform = ""; }); stopRoll(); paintChart();
  }

  // Their own result rolls into place, digit by digit. The field holds the real number from the first frame, so its width
  // is reserved and a screen reader only ever finds that. It is see-through while the rolling figures are drawn on top of
  // it (from data-n in rank.css, so they are not text). A colon, a point or the marks in 5'10" stand still.
  // The percent across from it rolls on the same clock. "Top 26%" comes down from 99, so nobody sees Top 1% and then a
  // worse rank (Tony, Dec 2026). "Ahead of 12%" goes up like the result. A single digit comes down from two: the first is gone before it would read 0.
  function startRoll() {
    var down = T.best(shown.test, shown.now).down; stopRoll(); rollOver($("rk-score"), $("rk-score").value); rollOver($("rk-pct"), $("rk-pct").textContent, down);
  }
  function rollOver(f, text, down) {
    var lead = down && !/^\d\d/.test(text) ? 1 : 0; if (lead) text = "0" + text;
    var all = document.createElement("span");
    all.className = "rk-roll"; all.setAttribute("aria-hidden", "true"); all.style.left = f.offsetLeft + "px"; all.style.top = f.offsetTop + "px"; if (down) all.dataset.down = "";
    text.split("").forEach(function (c, i) {
      var col = document.createElement("span"), digit = /\d/.test(c); col.style.left = i - lead + "ch"; if (digit) col.dataset.to = c; if (lead && !i) col.dataset.lead = "";
      ["rk-shadow", "rk-ink"].forEach(function (k) {
        var lay = document.createElement("span"); lay.className = "rk-lay " + k; lay.innerHTML = digit ? "<i></i><i></i>" : "<i></i>";
        if (!digit) lay.firstChild.dataset.n = c;
        col.appendChild(lay);
      });
      all.appendChild(col);
    });
    f.parentNode.appendChild(all); f.parentNode.classList.add("rk-rolling");
  }
  function stopRoll() { document.querySelectorAll(".rk-roll").forEach(function (all) { all.parentNode.classList.remove("rk-rolling"); all.remove(); }); }
  function drawRoll(ms) { document.querySelectorAll(".rk-roll").forEach(function (all) { rollTo(all, ms); }); }
  function rollTo(all, ms) {
    var count = all.querySelectorAll("[data-to]").length, i = 0;
    [].forEach.call(all.children, function (col) {
      var to = col.dataset.to, at = Chart.roll(ms, +(to || 0), Math.min(i, count - 1), count, "down" in all.dataset); if (to) i++;      // the mark after the last digit keeps its pace
      col.style.opacity = at.opacity * ("lead" in col.dataset ? Math.max(0, Math.min(1, 2 * (at.show[0].n - at.show[0].d) - 1)) : 1); col.firstChild.style.opacity = at.shadow;
      if (to) [].forEach.call(col.children, function (lay) {
        [0, 1].forEach(function (k) {
          var el = lay.children[k], f = at.show[k]; el.style.visibility = f ? "" : "hidden"; if (!f) return;
          if (el.dataset.n !== String(f.n)) el.dataset.n = f.n;
          el.style.opacity = f.opacity; el.style.transform = "translateY(" + (f.d * 0.697).toFixed(4) + "em) scaleY(" + f.squash.toFixed(4) + ")";
        });
      });
    });
  }
  // An edited result slides YOU to its new place. The numbers change at once.
  var glide = {};
  function glideFrom(old, curve, thumb) {
    var s = shown, ax = s.axis, to = s.score, run = glide = {}, start = 0;
    if (calm.matches || old < ax.lo || old > ax.hi) return;
    run.on = true;
    var rest = +range.value, slider = range.parentNode;
    function follow(f) { if (curve) { var v = thumb + (rest - thumb) * f; range.value = v; slider.style.setProperty("--p", v.toFixed(4)); } }
    paintChart(old, curve, 0); follow(0);
    requestAnimationFrame(function tick(now) {
      if (run !== glide) return;
      if (shown !== s || s.axis !== ax || s.score !== to) { run.on = false; return; }
      start = start || now;
      var f = Math.min(1, (now - start) / (curve ? 320 : 180)); f = 1 - Math.pow(1 - f, 3);
      follow(f); if (f < 1) { paintChart(old + (to - old) * f, curve, f); requestAnimationFrame(tick); } else { run.on = false; paintChart(); }
    });
  }
  var drawnFor = 0;      // the card growing taller with the scroll is not a resize
  if (window.ResizeObserver) new ResizeObserver(function () { if (drawnFor === chart.clientWidth) return; drawnFor = chart.clientWidth; if (shown) { fit($("rk-score")); fitCap(); } paintChart(); }).observe(chart);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (shown) fitCap(); });

  // screen readers hear the new rank once the changes stop
  var sayT = 0;
  function say(text) { clearTimeout(sayT); sayT = setTimeout(function () { $("rk-live").textContent = text; }, 600); }

  function setScore(v) {
    if (v === shown.score) return;
    var old = glide.on ? at : shown.score, ax = shown.axis, along = atHome(shown);      // from wherever YOU is on screen
    shown.score = v; shown.estimated = false;
    if (along) { shown.what = v; $("rk-what").value = T.show(shown.test, v, shown.unit); $("rk-what-u").textContent = T.suffix(shown.test, shown.unit, v); }      // a What If nobody has moved stays on YOU
    fitAxis(shown); shown.now = T.rank(shown.ref, v, shown.unit); render(); tell(v);
    if (shown.axis === ax) glideFrom(old);
    say(T.phrase(shown.test, shown.now) + ".");
    document.dispatchEvent(new CustomEvent("bm:result-changed"));    // auth.js: a saved result is no longer this one
  }
  // An edited score is their answer now, so "Change my details" shows it instead of the number they started from.
  function tell(v) {
    var s = shown, k = s.test.kind, text = T.show(s.test, v, s.unit);
    if (k === "height") A.height = s.from.height = { text: String(v), unit: s.unit };
    else if (k === "ffmi") return;                          // weight and body fat are facts about them: an edited score doesn't change those
    else [A.by[s.test.id], s.from.entry].forEach(function (m) {
      if (k === "time") { m.time = { h: s.test.hours && v >= 3600 ? String(Math.floor(v / 3600)) : "", m: String(Math.floor((s.test.hours ? v % 3600 : v) / 60)), s: ("0" + Math.round(v % 60)).slice(-2) }; return; }
      if (k === "lift") m.reps = "1";
      m.value = { text: text, unit: s.unit };
    });
  }
  function setWhat(v) {
    if (v === shown.what) return;
    var old = shown.what, ax = shown.axis;
    shown.what = v; fitAxis(shown); render(); if (shown.axis === ax) glideWhat(old, v);
    say(T.full(shown.test, v, shown.unit) + ": " + T.thenSaid(shown.test, shown.ref, shown.score, v, shown.unit) + ".");
  }
  // Both number fields: update while typing, tidy up (or go back to the last good value) on leaving.
  function numberField(el, get, set) {
    function value() {
      var s = shown, v = T.read(s.test, el.value, s.unit), g = T.limits(s.ref, s.unit);
      if ((s.test.kind === "reps" || s.test.kind === "bpm") && v !== Math.round(v)) return NaN;
      return v >= g[0] - 1e-9 && v <= g[1] + 1e-9 ? v : NaN;
    }
    // Half of a number that turns out not to fit ("999" of "9999") was never an answer, so a bad entry goes back to
    // where it started, with everything the score carries.
    var before;
    function start() { var s = shown; before = { v: get(), est: s.estimated, entry: Object.assign({}, A.by[s.test.id]), kept: Object.assign({}, s.from.entry), height: A.height, keptHeight: s.from.height }; }
    // The card waits for a pause in the typing, so "315" doesn't pass through the ranks of 3 and 31 on the way.
    var wait = 0, told = 0;
    function take() {
      clearTimeout(wait); wait = 0;
      var v = value();
      if (isFinite(v) && T.show(shown.test, get(), shown.unit) !== T.show(shown.test, v, shown.unit)) { shown.axis = shown.base; set(v); } else render();
      if (!isFinite(v)) why();
    }
    function tidy() {
      var s = shown;
      if (wait) take();
      if (before && (!isFinite(value()) || get() === before.v)) back();      // or the same number typed again: still the same answer
      var typed = el.value.trim(), wrong = typed && !isFinite(value());
      el.removeAttribute("aria-invalid"); el.value = T.show(s.test, get(), s.unit); render(); start();
      if (wrong) {        // Enter on something that doesn't fit: say so for a moment, or it looks ignored
        why(typed);
        clearTimeout(told); told = setTimeout(function () { if (shown === s && !playing) lines(); }, 3000);
      }
    }
    function back() {
      var s = shown; if (!before) return;
      if (get() !== before.v) { s.axis = s.base; set(before.v); }
      if (get === getScore) { s.estimated = before.est; A.by[s.test.id] = before.entry; s.from.entry = before.kept; A.height = before.height; s.from.height = before.keptHeight; }
      start();
    }
    el.addEventListener("focus", function () { start(); setTimeout(function () { if (document.activeElement === el) el.select(); }, 0); });
    el.addEventListener("input", function () { fit(el); var v = value(), s = shown; el.setAttribute("aria-invalid", isFinite(v) ? "false" : "true");
      clearTimeout(wait); wait = 0; clearTimeout(told);
      if (get !== getScore) take();
      else if (isFinite(v)) wait = setTimeout(function () { if (shown === s) take(); }, 300);
      else { back(); render(); why(); }                   // the card goes back to the result they had
    });
    function why(typed) {          // too big, or not a number: say what fits, in place of the line that no longer applies. typed: it has been put back already
      var s = shown, text = typed || el.value.trim(), n = T.read(s.test, text, s.unit), g = T.limits(s.ref, s.unit);
      if (!text || !typed && n < g[0]) return;                       // probably still typing
      var msg = n >= g[0] && n <= g[1] ? "Whole numbers only" : "Enter " + T.rangeText(s.test, s.ref, s.unit);
      if (get === getScore) { $("rk-cap").textContent = msg.toUpperCase(); $("rk-cap").classList.add("is-note"); fitCap(); if (!typed) $("rk-pct").closest(".rk-best").style.visibility = "hidden"; }      // no share beside a number that has none
      else { $("rk-then").textContent = msg; fitCap(); }
      say(msg + ".");
    }
    el.addEventListener("blur", tidy);
    el.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); if (matchMedia("(pointer: coarse)").matches) el.blur(); else { tidy(); el.select(); } }     // a phone also puts its keyboard away
      else if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); if (wait || !isFinite(value())) tidy(); step(el, get, set, e.key === "ArrowUp" ? 1 : -1); start(); }
    });
    return tidy;
  }
  function step(el, get, set, dir) { set(T.bump(shown.test, shown.ref, get(), shown.unit, dir)); el.value = T.show(shown.test, get(), shown.unit); fit(el); }
  function getScore() { return shown.score; }
  function getWhat() { return shown.what; }
  function setWhatField(v) { setWhat(v); $("rk-what-u").textContent = T.suffix(shown.test, shown.unit, v); }
  $("rk-score").addEventListener("focus", stopReveal);      // tapped while it is still rolling: the real number, now
  numberField($("rk-score"), getScore, setScore);
  numberField($("rk-what"), getWhat, setWhatField);

  // the slider moves in the test's own steps
  var range = $("rk-range");
  function snap(v) {
    var s = shown, st = T.stepOf(s.test, s.unit), a = span(), lo = a.lo, hi = a.hi, far = T.reach(s.ref, s.unit);
    if (v - lo < st / 2 && lo === far[0]) return lo;      // the record itself, wherever the steps fall
    if (hi - v < st / 2 && hi === far[1]) return hi;
    var to = T.round(Math.max(Math.ceil(lo / st - 1e-6) * st, Math.min(Math.floor(hi / st + 1e-6) * st, Math.round(v / st) * st)), 4);
    return Math.abs(v - s.score) < Math.abs(v - to) ? s.score : to;      // an estimated max of 253 sits between two steps: the slider can still come back to it
  }
  function slideTo(v) { setWhatField(snap(v)); $("rk-what").value = T.show(shown.test, shown.what, shown.unit); fit($("rk-what")); }
  // Dragged: the thumb, the bar and the diamond stay under the finger, and the numbers count in the test's own steps.
  range.addEventListener("input", function () {
    var s = shown, a = span(), f = +range.value, raw = a.value(f), v = snap(raw);
    stopReveal(); lean = {};
    if (glide.on) { glide = {}; paintChart(); }      // the curve was still changing groups: the finger takes over
    range.parentNode.style.setProperty("--p", f.toFixed(4));
    if (v !== s.what) {
      s.what = v; $("rk-what").value = T.show(s.test, v, s.unit); fit($("rk-what")); $("rk-what-u").textContent = T.suffix(s.test, s.unit, v);
      drawThen(v); describe();
      say(T.full(s.test, v, s.unit) + ": " + T.thenSaid(s.test, s.ref, s.score, v, s.unit) + ".");
    }
    followWhat(raw);
  });
  range.addEventListener("keydown", function (e) {
    var a = span(), st = T.stepOf(shown.test, shown.unit);
    var by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 5, PageDown: -5 }[e.key];
    if (by) { e.preventDefault(); by *= a.reversed ? -1 : 1; slideTo(Math.max(a.lo, Math.min(a.hi, ((by > 0 ? Math.floor(shown.what / st + 1e-6) : Math.ceil(shown.what / st - 1e-6)) + by) * st))); }
    else if (e.key === "Home" || e.key === "End") { e.preventDefault(); slideTo((e.key === "End") !== !!a.reversed ? a.hi : a.lo); }
  });
  $("rk-change").addEventListener("click", function () { if (!leaving) ready(function () { settle(); stopReveal(); ask(shown.test.id); }); });

  // ---------- Data & method ----------
  var sheet = $("rk-sheet"), sheetBody = sheet.querySelector(".rk-sheet-body");
  function part(title, nodes) { var s = el("section"); s.appendChild(el("h3", title)); nodes.forEach(function (n) { if (n) s.appendChild(typeof n === "string" ? el("p", n) : n); }); sheetBody.appendChild(s); }
  function facts(rows) { var d = el("dl"); rows.forEach(function (r) { if (r[1]) { d.appendChild(el("dt", r[0])); d.appendChild(el("dd", r[1])); } }); return d; }
  function openMethod() {
    var s = shown, d = s.ref.d, doc = files[s.test.id].doc, p = doc.protocols.filter(function (x) { return x.protocol_id === d.protocol_id; })[0], men = d.group.sex === "male", them = (s.among ? "the " : "") + (men ? "men" : "women") + (s.among ? " in this group" : "");
    sheetBody.textContent = "";
    var side = d.direction === "lower_better" ? "slower than you" : s.test.smaller && s.now.percentile < 50 ? "above your number" : d.direction === "neutral" ? "below your number" : "with a lower result than you";
    var canFail = ["lift", "reps", "time"].indexOf(s.test.kind) >= 0;      // a lift, a push-up, a run: not a height or a pulse
    part("Who you\u2019re compared with", [s.among ? T.crowdWho(s.test, s.from.sex) : "Every " + (men ? "man" : "woman") + " in the world aged 18 and up, about 2.9 billion people. That includes people who never train" + (canFail ? ", older people, and people who can\u2019t do this at all." : " and older people.")]);
    part("Where the numbers come from", [
      s.among ? T.crowdHow(s.test) : "Nobody has tested the whole world, so this is our best estimate, not a count. We started with studies of real people, adjusted them for age, body size and where people live, then added everyone up using the United Nations\u2019 count of people at each age.",
      s.among ? "" : T.about(s.test),
      "Near the middle, your rank could be off by " + (canFail ? "10 points or more" : "5 to 10 points") + ". Near the top, the share of people ahead of you could be two or three times bigger or smaller."
    ]);
    part("How to do the test", [s.test.kind === "ffmi" ? "Enter your weight, height and body fat. A body scan is the most accurate way to get your body fat. A scale, calipers or a photo can be several points off." // where the line under the title says the main thing and the note only adds to it, both
      : (["height", "waist_circumference", "arm_circumference"].indexOf(s.test.id) >= 0 ? s.test.hint + " " : "") + p.user_instruction, facts([["Doesn\u2019t count", p.invalid_if]])]);
    part("How your rank is worked out", [
      s.now.worseShare === 0 && s.now.tiedShare > 0 ? "The percentage is the share of " + them + " who got the same result as you. Nobody got a lower one." : "The line under the chart gives the share of " + them + " " + side + (T.best(s.test, s.now).same ? ". The number in the corner is the same share." : ". The number in the corner is the rest: 100 minus that.") + (s.ref.kind === "count" || s.ref.resolution ? " Anyone who tied with you isn\u2019t counted as beaten." : ""),
      s.test.kind === "lift" ? "If you did more than one rep, we estimate your one-rep max with the Brzycki formula: weight \u00d7 36 \u00f7 (37 \u2212 reps). It\u2019s the same one our 1-Rep Max calculator uses." : "",
      s.test.kind === "ffmi" ? "The score is your FFMI (fat-free mass index). We take the fat off your weight to get your lean mass, then divide it by your height squared, in kilograms and meters. This is the plain version, without the extra height correction some calculators add. Being 4 points off on body fat moves it by about 1." : "",
      $("rk-stack").hidden ? "" : "\u201cHow you stack up\u201d ranks the same score within each age, from the same estimate.",
      "The curve is a smooth bell, so its shape is simplified. Your rank comes from the full numbers."
    ]);
    part("Main sources", (s.among && doc.crowd_sources || doc.sources).map(function (src) {
      var box = el("div", "", "rk-source"), a = el("a", src.title);
      a.href = src.url; a.target = "_blank"; a.rel = "noopener";
      box.appendChild(a); box.appendChild(el("p", src.attribution));
      return box;
    }));
    sheetBody.appendChild(el("p", "For information only, not medical advice. Estimate version " + doc.version + ".", "rk-fine"));
    over("method"); sheets.method.open(); sheetBody.scrollTop = 0;
  }
  $("rk-method").addEventListener("click", function () { if (!leaving) ready(openMethod); });

  // ---------- share: a picture of the real result (never the What If), as a story or a sticker ----------
  var kinds = document.querySelector(".rk-kinds"), prev = $("rk-prev"), kind = "story", shots = {};
  function setKind(k) {
    kind = k; kinds.dataset.kind = prev.dataset.kind = k; prev.setAttribute("aria-labelledby", "rk-kind-" + k);
    kinds.querySelectorAll(".rk-tab").forEach(function (b) { var on = b.dataset.kind === k; b.setAttribute("aria-selected", on ? "true" : "false"); b.tabIndex = on ? 0 : -1; });
    prev.querySelectorAll(".rk-shot").forEach(function (n) { n.inert = n.dataset.kind !== k; });
    label($("rk-dl"), k === "story" ? "Save image" : "Save sticker"); label($("rk-send"), "Share");
  }
  var backT = {};
  function label(b, text, after) {         // after: what it says again once they have read this
    clearTimeout(backT[b.id]); b.lastElementChild.textContent = text;
    if (after) { $("rk-share-live").textContent = text + "."; backT[b.id] = setTimeout(function () { label(b, after); }, 2200); }
  }
  kinds.addEventListener("click", function (e) { var b = e.target.closest(".rk-tab"); if (b) setKind(b.dataset.kind); });
  arrows(kinds, function (b) { setKind(b.dataset.kind); });
  function drawShots() {
    var s = shown, b = T.best(s.test, s.now), m = model(false), words = shareText();
    var d = { title: T.shareLabel(s.test, s.estimated), word: b.word, share: b.share, number: T.show(s.test, s.score, s.unit), unit: s.test.kind === "ffmi" ? "" : T.beside(s.test, s.unit, s.score), line: sharing(T.caption(s.test, s.now)), model: m };
    ["story", "sticker"].forEach(function (k) {
      if (shots[k]) URL.revokeObjectURL(shots[k].url);
      var shot = shots[k] = { name: "bodymath-" + s.test.id.replace(/_/g, "-") + "-" + k + ".png" }, img = prev.querySelector('.rk-shot[data-kind="' + k + '"] img');
      img.removeAttribute("src"); img.alt = words;
      // the drawing itself is up at once, so the sheet never rises with an empty card; the picture made from it takes its place
      var c = window.RankShare.draw(k, d), last = img.parentNode.querySelector("canvas"); if (last) last.remove();
      c.setAttribute("aria-hidden", "true"); img.parentNode.insertBefore(c, img);
      shot.take = function (blob) {
        if (!blob || shot.blob || shots[k] !== shot) return;
        shot.blob = blob; shot.url = URL.createObjectURL(blob); img.src = shot.url;
        try { shot.file = new File([blob], shot.name, { type: "image/png" }); } catch (e) {}
      };
      shot.canvas = c; c.toBlob(shot.take, "image/png");
    });
  }
  // The picture is made in the background, about a second on a slow phone. A tap before that makes it on the spot, because
  // an iPhone only opens its share sheet straight from the tap.
  function shotNow() {
    var shot = shots[kind];
    if (!shot.blob) try {
      var bits = atob(shot.canvas.toDataURL("image/png").split(",")[1]), all = new Uint8Array(bits.length);
      for (var i = 0; i < bits.length; i++) all[i] = bits.charCodeAt(i);
      shot.take(new Blob([all], { type: "image/png" }));
    } catch (e) {}
    return shot.blob ? shot : null;
  }
  function shareText() { var s = shown; return "My " + called(s.test) + ": " + T.full(s.test, s.score, s.unit) + (s.test.kind === "lift" ? (s.estimated ? " estimated 1RM" : " 1RM") : s.estimated ? " (estimated)" : "") + ". " + T.phrase(s.test, s.now) + "."; }
  $("rk-share").addEventListener("click", function () {
    if (leaving) return;
    ready(function () { settle(); stopReveal(); setKind("story"); drawShots(); over("share"); sheets.share.open(); });
  });
  function canSend(shot) { try { return !!(shot.file && navigator.share && navigator.canShare && navigator.canShare({ files: [shot.file] })); } catch (e) { return false; } }
  // Only the picture goes, without words or a link: Instagram isn't offered for a picture with text beside it.
  function send(shot, otherwise) { navigator.share({ files: [shot.file] }).catch(function (e) { if (!e || e.name !== "AbortError") otherwise(shot); }); }
  function download(shot) {
    var a = el("a"); a.href = shot.url; a.download = shot.name; $("rk-share-sheet").appendChild(a);      // inside the sheet, which analytics never looks into: the file is named after the test
    a.click(); a.remove();
    label($("rk-dl"), "Saved", kind === "story" ? "Save image" : "Save sticker");
  }
  // An iPhone files a download under Files, not Photos. Its own sheet has "Save Image", which is what they want.
  var apple = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  $("rk-dl").addEventListener("click", function () { var shot = shotNow(); if (!shot) return label($("rk-dl"), "Didn\u2019t work", kind === "story" ? "Save image" : "Save sticker"); if (apple && canSend(shot)) send(shot, download); else download(shot); });
  $("rk-send").addEventListener("click", function () {
    var shot = shotNow(), b = $("rk-send"); if (!shot) return label(b, "Didn\u2019t work", "Share");
    if (canSend(shot)) return send(shot, download);
    // no share sheet on this computer: the picture goes on the clipboard, or is saved
    if (!navigator.clipboard || !window.ClipboardItem) return download(shot);
    navigator.clipboard.write([new ClipboardItem({ "image/png": shot.blob })]).then(function () { label(b, "Copied", "Share"); }, function () { download(shot); });
  });
  var full = $("rk-full");
  $("rk-expand").addEventListener("click", function () { var shot = shotNow(); if (!shot) return; var img = full.querySelector("img"); img.src = shot.url; img.alt = shareText(); full.showModal(); });
  full.addEventListener("click", function (e) { if (e.target.tagName !== "IMG") full.close(); });

  // ---------- save: the site's own save card and sign-in (auth.js) ----------
  // auth.js reads a calculation off the page by id. This page keeps its answers per test, so it hands them over itself.
  window.BMSaveSource = {
    snapshot: function () {
      if (!shown) return null;
      var s = shown, f = s.from, m = f.entry, q = function (v) { return v ? v.text + " " + v.unit : ""; };
      var inputs = { test: s.test.id, units: f.units, sex: f.sex, score: s.score, score_unit: s.unit, estimated: s.estimated };
      if (s.among) inputs.among = s.among;
      var more = { variant: m.variant, reps: s.test.kind === "lift" ? m.reps : "", value: q(m.value), time: m.time ? [m.time.h, m.time.m, m.time.s].join(":") : "",
        height: s.test.kind === "height" || s.test.kind === "ffmi" ? q(f.height) : "", body_fat: s.test.kind === "ffmi" ? String(fatOf(m.fat, f.sex)) : "" };
      Object.keys(more).forEach(function (k) { if (more[k]) inputs[k] = more[k]; });
      return { inputs: inputs, results: { r_test: s.test.name, r_score: (s.test.kind === "ffmi" ? "FFMI " : "") + T.full(s.test, s.score, s.unit) + (s.test.kind === "lift" ? (s.estimated ? " est. 1RM" : " 1RM") : s.estimated ? " est." : ""), r_rank: T.phrase(s.test, s.now), r_source: T.SOURCE_LINE, r_ref: s.ref.id } };
    },
    // Back from signing in: put everything back as it was. auth.js submits the form once this resolves.
    resume: function (i) {
      var q = function (t) { var p = String(t || "").split(" "); return p.length === 2 ? { text: p[0], unit: p[1] } : null; };
      if (!T.BY_ID[i.test]) return Promise.reject(new Error("no test"));
      test = T.BY_ID[i.test];
      A.units = i.units === "metric" ? "metric" : "imperial"; A.sex = i.sex || "";
      if (i.height) A.height = q(i.height);
      var m = mine(), t = String(i.time || "").split(":");
      m.variant = test.variant && i.variant || m.variant; m.reps = i.reps || "1"; m.value = q(i.value); m.fat = i.body_fat || "";
      edited = test.kind === "ffmi" && !i.estimated && +i.score > 0 ? { test: test.id, score: +i.score } : null;
      wish = { test: i.test, among: i.among };
      if (t.length === 3) m.time = { h: t[0], m: t[1], s: t[2] };
      return load(test.id).then(function () { instant = true; ask(i.test, true); });      // auth.js submits it straight away
    }
  };
  var save = $("rk-save");
  var submitted = 0;
  $("form").addEventListener("submit", function () { submitted = Date.now(); });
  save.addEventListener("click", function press() {
    // auth.js makes a fresh card 40 ms after every submit. A press before that would be saved, then shown as unsaved.
    if (Date.now() - submitted < 80) { setTimeout(press, 80); return; }
    var A1 = window.BMAuth;
    if (A1 && A1.saveResult) { var card = A1.saveResult(); if (card) card.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }
    else if (!A1) document.addEventListener("bm:auth-ready", function () { if (window.BMAuth.saveResult) window.BMAuth.saveResult(); }, { once: true });
  });
  new MutationObserver(function () {
    var card = results.querySelector(".bm-save"), st = card ? card.dataset.state : "idle";
    var label = { saving: "Saving\u2026", saved: "Saved", local: "Saved" }[st] || "Save";
    if (save.dataset.state !== st) save.dataset.state = st;      // only on a change: this observer sees its own writes
    if (save.lastChild.textContent !== label) save.lastChild.textContent = label;
  }).observe(results, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-state"] });

  // ---------- what a signed-in visitor already told other calculators ----------
  // Only blanks are filled, and only from their own saved results.
  var asked = false;
  function prefill() {
    var a = window.BMAuth;
    if (asked || !a || !a.enabled || !a.user()) return;
    asked = true;
    a.client().then(function (c) {
      return c.from("saved_results").select("calculator,inputs,calculated_at").order("calculated_at", { ascending: false }).limit(40);
    }).then(function (got) {
      settle();
      if (entry.open) keep();
      var rows = !got.error && got.data || [];
      rows.forEach(function (r) {
        var i = r.inputs || {}, metric = i.units === "metric";
        if (!A.sex && (i.sex === "m" || i.sex === "f")) A.sex = i.sex;
        if (!A.height && r.calculator === "muscle_gain") {
          if (metric && +i["height-cm"] > 0) A.height = { text: String(+i["height-cm"]), unit: "cm" };
          else if (!metric && +i["height-ft"] > 0) A.height = { text: String(+i["height-ft"] * 12 + (+i["height-in"] || 0)), unit: "in" };
        }
      });
      if (entry.open) drawEntry();
    }).catch(function () {});
  }
  document.addEventListener("bm:auth-change", prefill);
  document.addEventListener("bm:auth-ready", prefill);

  // ---------- the example on the tool's home ----------
  // It draws itself the way a result does, once, when the tool opens. It is a picture, not a result: nothing else knows about it.
  // Once they have a result, the last one they looked at is there instead: "YOU, TOP 11%" read as their own (Dec 2026).
  var demo = $("rk-demo"), lede = $("rk-lede"), demoPlan = null, demoRun = null, sample = { line: lede.textContent, said: demo.getAttribute("aria-label") };
  function drawDemo() {
    demoRun = null; if (!demo.clientWidth) return;
    var s = shown;
    if (s) {
      var b = T.best(s.test, s.now), which = s.test.name + (s.test.crowd ? " vs " + (s.among || "gen pop") : "");
      lede.textContent = "Your " + which;
      demo.setAttribute("aria-label", "Your last result, " + which + ": a bell curve with a mark that says you, " + b.word.toLowerCase() + " " + b.share + ".");
      demo.innerHTML = Chart.yoursSvg(demoPlan = Chart.yours(Chart.plan(model(false), demo.clientWidth), (b.word + " " + b.share).toUpperCase(), grown));
      return;
    }
    lede.textContent = sample.line; demo.setAttribute("aria-label", sample.said);
    demo.innerHTML = Chart.landingSvg(demoPlan = Chart.landing(demo.clientWidth, grown));
  }
  function playDemo(wait) {        // the example only: their own result had its reveal when it arrived
    if (calm.matches || !demoPlan || shown || (kept && kept.done.length)) return;
    var run = demoRun = {}, start = 0; Chart.frame(demo, demoPlan, 0);
    requestAnimationFrame(function tick(at) {
      if (run !== demoRun) return;
      start = start || at; var ms = Math.max(0, at - start - wait);
      if (ms >= Chart.LONG || calm.matches) return drawDemo();
      Chart.frame(demo, demoPlan, run.ms = ms); requestAnimationFrame(tick);
    });
    setTimeout(function () { if (run === demoRun) drawDemo(); }, wait + 3000);      // a hidden tab draws no frames
  }
  if (window.ResizeObserver) new ResizeObserver(function () { if (demo.clientWidth && demoPlan && demoPlan.width !== demo.clientWidth) drawDemo(); }).observe(demo);

  // ---------- the graph grows as the page scrolls ----------
  // The same movement as the graph on Trending Weight Tracker (Tony, Dec 2026): it starts at its usual size and gets
  // about 1.3 times as tall, 1px for each px scrolled, while everything under the hill stays where it is on the screen.
  // A phone shows a scroll before scripts hear about it, so a card that only got taller would leave the page under it
  // shivering a frame behind. Instead main is sticky for those px (in .rk-hold, with .rk-gap after it for the scroll), so
  // the browser holds it still, and each frame moves its top up and makes the hill taller by the same amount, in one paint.
  // Not with reduced motion, and not on a page that is all on the screen already.
  var GROW = 40, page = form.parentNode, holder = page.parentNode, queued = false;
  function stretch() {
    var home = view === "home", el = home ? demo : chart, vh = window.innerHeight, y = window.scrollY || 0, by = 0, from = 0, gap = $("rk-gap");
    body.classList.toggle("rk-flat", calm.matches || root.scrollHeight - gap.offsetHeight - vh < 24);
    if (gap.offsetHeight && el.clientWidth) {
      var top = holder.getBoundingClientRect().top + y, at = top + el.getBoundingClientRect().top - page.getBoundingClientRect().top;
      from = Math.max(0, at - vh * 0.75);      // it waits until the graph is well on the screen
      by = Math.round(Math.max(0, Math.min(GROW, y - from)) * 2) / 2;
      page.style.top = (top - from - by) + "px";
    }
    if (by === grown) return;
    grown = by;
    page.style.setProperty("--grow", by + "px");
    if (home) redrawDemo(); else regrow();
  }
  // The result's chart at its new height. A chart on its way somewhere (an edited result gliding) draws itself next frame.
  function regrow() {
    if (!shown || glide.on) return;
    var v = whatAt, side = drawn && drawn.what && drawn.what.side;
    paintChart();
    if (side && !playing && !atHome(shown)) { whatAt = v; placeWhat(Chart.ghost(drawn, drawn.at(v), drawn.what.text, side)); }      // the diamond stays exactly under the finger's last place
  }
  function redrawDemo() {
    var run = demoRun; drawDemo();
    if (run && demoPlan) { demoRun = run; Chart.frame(demo, demoPlan, run.ms || 0); }
  }
  function onScroll() { if (!queued) { queued = true; requestAnimationFrame(function () { queued = false; stretch(); }); } }
  root.style.overflowAnchor = "none";      // the browser mustn't correct the scroll while the card grows
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll);
  if (calm.addEventListener) calm.addEventListener("change", onScroll);
  if (window.ResizeObserver) new ResizeObserver(onScroll).observe(body);      // whatever moves the page, it holds main at the right height

  // ---------- start ----------
  drawPicker(); drawDemo(); bringBack(); stretch();
  // after the page has faded in, or as the card arrives from the home page
  if (root.classList.contains("loading")) { if (!calm.matches && !(kept && kept.done.length)) Chart.frame(demo, demoPlan, 0); document.addEventListener("bloom:shown", function () { playDemo(250); }, { once: true }); }
  else playDemo(root.classList.contains("nav-in") ? 700 : 520);
  var idle = window.requestIdleCallback || function (f) { setTimeout(f, 400); };
  idle(function () { load("bench_press").catch(function () {}); T.TESTS.forEach(function (t) { new Image().src = t.icon; }); });
  document.querySelectorAll('.rk-sr').forEach(function (n) { n.classList.add("ph-no-capture"); });
})();

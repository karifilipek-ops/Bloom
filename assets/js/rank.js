// "Where Do You Rank?" (/where-do-you-rank/): pick a test, enter a result, see the percentile, try a What If.
// Scores are ranked by rank-engine.js, words and formats come from rank-tests.js, the curve from rank-chart.js.
(function () {
  "use strict";
  var B = window.Bloom, E = window.BodymathRank, T = window.RankTests, Chart = window.RankChart;
  var $ = function (id) { return document.getElementById(id); };
  var calm = matchMedia("(prefers-reduced-motion: reduce)"), EASE = "cubic-bezier(.22, 1, .36, 1)";      // the site's own curve
  var body = document.body, form = $("form"), picker = $("rk-picker"), entry = $("rk-entry"), results = $("results");
  var HOME = { title: $("rk-title").textContent, icon: $("rk-icon").getAttribute("src") };

  // ---------- what the visitor has told us ----------
  // Shared details stay put while they switch tests. A quantity keeps the text and unit it was typed in, so
  // flipping lb / kg and back never changes it.
  var A = { units: B.store("seg.units") === "metric" ? "metric" : "imperial", sex: "", height: null, by: {} };
  var picked = { cat: "strength", by: { strength: "bench_press" } }, test = T.BY_ID.bench_press;
  var shown = null;      // the result on screen: { test, among, ref, unit, score, estimated, now, what, axis }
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

  // ---------- picker ----------
  var tabs = picker.querySelector(".rk-tabs"), grid = $("rk-tests");
  function drawPicker() {
    tabs.querySelectorAll(".rk-tab").forEach(function (b) {
      var on = b.dataset.cat === picked.cat;
      b.setAttribute("aria-selected", on ? "true" : "false"); b.tabIndex = on ? 0 : -1;
    });
    if (turn) return;                        // the last category's buttons are still fading: the new ones come next
    grid.setAttribute("aria-labelledby", "rk-tab-" + picked.cat);
    if (grid.dataset.cat !== picked.cat) {
      grid.dataset.cat = picked.cat;
      grid.innerHTML = '<div class="seg multi" role="group" aria-label="Test"></div>';
      T.TESTS.forEach(function (t) {
        if (t.cat !== picked.cat) return;
        var b = document.createElement("button");
        b.type = "button"; b.dataset.test = t.id;
        b.innerHTML = "<span></span>"; b.firstChild.textContent = t.name.replace(/ Time$/, "");
        if (/ Time$/.test(t.name)) b.setAttribute("aria-label", t.name);
        setName(b.firstChild, t.name);
        grid.firstChild.appendChild(b);
      });
    }
    grid.querySelectorAll("button").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.test === test.id ? "true" : "false"); });
    setName($("rk-go"), test.cta);
  }
  function setName(el, text) {
    el.textContent = "";
    String(text).split(/(\w+-\w+)/).forEach(function (bit, n) {        // "push-ups" stays on one line
      if (n % 2) { var w = document.createElement("span"); w.className = "rk-nw"; w.textContent = bit; el.appendChild(w); }
      else if (bit) el.appendChild(document.createTextNode(bit));
    });
  }
  function pick(id) {
    keep();
    test = T.BY_ID[id]; picked.cat = test.cat; picked.by[test.cat] = id;
    drawPicker();
    load(id).catch(function () {});
    new Image().src = test.icon;
  }
  var turn = 0;                    // a change of category under way: its buttons are fading out
  function pickCategory(cat) {     // each tab remembers its last test, and starts on its first
    if (cat === picked.cat) return;
    var move = !calm.matches && grid.animate, fade = function (from, to, ms, ease, fill) { return grid.firstChild.animate([{ opacity: from }, { opacity: to }], { duration: ms, easing: ease, fill: fill }); };
    if (move && !turn) {
      turn = setTimeout(arrive, 400);       // the fade says when it is done; this is only for a page too busy to run it
      fade(1, 0, 100, "ease-in", "forwards").finished.then(function () { if (turn) arrive(); }, function () {});
    }
    picked.cat = cat;
    pick(picked.by[cat] || T.TESTS.filter(function (t) { return t.cat === cat; })[0].id);      // the choice counts at once; only the picture follows
    function arrive() { turnNow(); fade(0, 1, 200, "ease-out", "none"); }
  }
  function turnNow() {             // the new category's buttons, in place of the last one's
    if (!turn) return;
    clearTimeout(turn); turn = 0;
    var was = grid.offsetHeight;
    grid.firstChild.getAnimations().forEach(function (a) { a.cancel(); });
    drawPicker();
    // a category with fewer tests closes the gap instead of snapping shut (the clip leaves room for the buttons' lips)
    var is = grid.offsetHeight, clip = "inset(0 -8px -6px)";
    if (was && was !== is) grid.animate([{ height: was + "px", clipPath: clip }, { height: is + "px", clipPath: clip }], { duration: 260, easing: EASE });
  }
  tabs.addEventListener("click", function (e) { var b = e.target.closest(".rk-tab"); if (b) pickCategory(b.dataset.cat); });
  tabs.addEventListener("keydown", function (e) {
    var cats = T.CATEGORIES.map(function (c) { return c[0]; }), i = cats.indexOf(picked.cat), n = cats.length;
    var to = { ArrowRight: i + 1, ArrowLeft: i - 1 + n, Home: 0, End: n - 1 }[e.key];
    if (to == null) return;
    e.preventDefault(); pickCategory(cats[to % n]); $("rk-tab-" + cats[to % n]).focus();
  });
  grid.addEventListener("click", function (e) { var b = e.target.closest("button[data-test]"); if (b && !turn) pick(b.dataset.test); });
  $("rk-go").addEventListener("click", function () { go("entry"); });

  // ---------- the dropdown at the top of the later steps: every test, under their categories ----------
  // A button and a list of its own, in the site's look, so opening it and changing test is one calm movement.
  var SHUT = "inset(-12px -40px 100%)", OPEN = "inset(-12px -40px -52px)";      // it unrolls and rolls up: a see-through list would mix with the words under it
  var pickBtn = $("rk-pick"), menu = $("rk-menu"), opts = [], spot = 0, typed = "", typedAt = 0;
  function drawSwitch() {
    if (!opts.length) {
      T.CATEGORIES.forEach(function (c) {
        var group = document.createElement("li"), list = document.createElement("ul"); group.className = "rk-group"; group.setAttribute("role", "group"); group.setAttribute("aria-labelledby", "rk-group-" + c[0]);
        group.innerHTML = '<span id="rk-group-' + c[0] + '"></span>'; group.firstChild.textContent = c[1]; list.setAttribute("role", "none"); group.appendChild(list); menu.appendChild(group);
        T.TESTS.forEach(function (t) {
          if (t.cat !== c[0]) return;
          var li = document.createElement("li"); li.id = "rk-to-" + t.id; li.dataset.to = t.id; li.textContent = t.name; li.setAttribute("role", "option");
          list.appendChild(li); opts.push(li);
        });
      });
    }
    opts.forEach(function (li) { li.setAttribute("aria-selected", li.dataset.to === test.id ? "true" : "false"); });
    pickBtn.firstChild.textContent = test.name; pickBtn.setAttribute("aria-label", "Switch test: " + test.name);
  }
  function point(i) {
    var all = opts, n = all.length; spot = Math.max(0, Math.min(n - 1, i));
    all.forEach(function (li, k) { li.classList.toggle("on", k === spot); });
    menu.setAttribute("aria-activedescendant", all[spot].id);
    var li = all[spot]; if (!spot) menu.scrollTop = 0; else if (li.offsetTop < menu.scrollTop) menu.scrollTop = li.offsetTop; else if (li.offsetTop + li.offsetHeight > menu.scrollTop + menu.clientHeight) menu.scrollTop = li.offsetTop + li.offsetHeight - menu.clientHeight;
  }
  // It opens on the current category with the current test in view. Wherever the list goes on, up or down, its edge cuts a
  // row (or a heading) in half: phones hide the scroll bar, so that is what says there is more.
  function fitMenu() {
    var row = opts.filter(function (li) { return li.dataset.to === test.id; })[0], first = row.parentNode.firstChild, room = innerHeight - menu.getBoundingClientRect().top - 14;
    if (room < 300) {              // a phone on its side: the page moves up to make room, and a double tap may not land on the row that slides under it
      var by = Math.min(document.documentElement.scrollHeight - innerHeight - scrollY, pickBtn.getBoundingClientRect().top - 8);
      if (by > 0) { room += by; hush(500); window.scrollBy({ top: by, behavior: calm.matches ? "auto" : "smooth" }); }
    }
    menu.style.maxHeight = Math.max(156, Math.min(530, room)) + "px";
    var frame = menu.offsetHeight - menu.clientHeight, tall = menu.clientHeight, all = menu.scrollHeight, bottom = row.offsetTop + row.offsetHeight;
    var mid = function (n) { return n.offsetTop + n.offsetHeight / 2; }, rows = opts.map(mid), heads = [].map.call(menu.querySelectorAll(".rk-group > span"), mid), cuts = rows.concat(heads).sort(function (a, b) { return a - b; });
    var top = first === opts[0] ? 0 : mid(opts[opts.indexOf(first) - 1]);
    top = Math.min(Math.max(top, bottom + 24 - tall), all - tall);
    if (top > 0) top = cuts.filter(function (y) { return y >= top - 0.5; })[0];
    var fits = function (y) { return y > bottom && y <= top + tall + 0.5; };
    var end = all <= top + tall + 1 ? all : rows.filter(fits).pop() || heads.filter(fits).pop() || top + tall;
    menu.style.maxHeight = end - top + frame + "px"; menu.scrollTop = top;
  }
  function openMenu() {
    if (menuOpen() || leaving) return;
    menu.getAnimations && menu.getAnimations().forEach(function (a) { a.cancel(); });
    menu.hidden = false; pickBtn.setAttribute("aria-expanded", "true"); body.classList.add("rk-menu-open");
    fitMenu(); point(opts.findIndex(function (li) { return li.dataset.to === test.id; }));
    menu.focus({ preventScroll: true });
    if (!calm.matches && menu.animate) menu.animate([{ clipPath: SHUT }, { clipPath: OPEN }], { duration: 240, easing: EASE });
  }
  function menuOpen() { return pickBtn.getAttribute("aria-expanded") === "true"; }
  function closeMenu(refocus) {
    if (!menuOpen()) return;
    pickBtn.setAttribute("aria-expanded", "false");
    if (refocus) pickBtn.focus({ preventScroll: true });
    var gone = function () { if (!menuOpen()) { menu.hidden = true; body.classList.remove("rk-menu-open"); } };      // on top of the form until it is gone
    if (calm.matches || !menu.animate) return gone();
    menu.animate([{ clipPath: OPEN }, { clipPath: SHUT }], { duration: 130, easing: "ease-in", fill: "forwards" }).finished.then(gone, gone);
  }
  function choose(id) {
    closeMenu(true);
    if (!id || id === test.id) return;
    settle();
    var entering = view === "entry";
    pick(id); drawSwitch();                        // the name answers the tap at once; the form follows
    if (entering) { var d = (history.state || {}).rkDepth || 1; formAt[d] = id; history.replaceState({ rk: "entry", rkDepth: d, rkTest: id }, ""); swap("entry", null, true); }
    else go("entry", null, true);
  }
  pickBtn.addEventListener("click", function () { if (menuOpen()) closeMenu(true); else openMenu(); });
  pickBtn.addEventListener("keydown", function (e) { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); openMenu(); } });
  menu.addEventListener("click", function (e) { var li = e.target.closest("[data-to]"); if (li) choose(li.dataset.to); });
  menu.addEventListener("pointermove", function (e) { var li = e.pointerType === "mouse" && e.target.closest("[data-to]"); if (li) point(opts.indexOf(li)); });
  menu.addEventListener("keydown", function (e) {
    var to = { ArrowDown: spot + 1, ArrowUp: spot - 1, Home: 0, End: opts.length - 1 }[e.key];
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (to != null) { e.preventDefault(); point(to); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(opts[spot].dataset.to); }
    else if (e.key === "Escape") { e.preventDefault(); closeMenu(true); }
    else if (e.key === "Tab") closeMenu(true);
    else if (e.key.length === 1) {                 // type the start of a name
      typed = e.timeStamp - typedAt < 700 ? typed + e.key.toLowerCase() : e.key.toLowerCase(); typedAt = e.timeStamp;
      var hit = opts.findIndex(function (li) { return li.textContent.toLowerCase().indexOf(typed) === 0; });
      if (hit >= 0) point(hit);
    }
  });
  menu.addEventListener("focusout", function (e) { if (e.relatedTarget !== pickBtn) closeMenu(false); });
  var widthWas = innerWidth;
  window.addEventListener("resize", function () { if (innerWidth !== widthWas) { widthWas = innerWidth; closeMenu(false); } });      // a phone turned on its side
  document.addEventListener("pointerdown", function (e) { if (menuOpen() && !e.target.closest("#rk-switch")) closeMenu(false); });

  // ---------- views: picker > entry > results, each one a step the browser's Back button understands ----------
  var view = "picker", sub = $("rk-sub"), back = null, leaving = false;
  var formAt = [], kept = {}, visit = Date.now().toString(36) + "-", nth = 0;      // which test's form is at each step; every result still in the browser's history
  function draw(to) {
    closeMenu(false);
    view = to; body.dataset.view = to;
    if (waiting && (to !== "entry" || waiting !== test.id)) stopWaiting();
    picker.hidden = to !== "picker"; entry.hidden = to !== "entry"; results.hidden = to !== "results";
    $("rk-lede").hidden = to !== "picker"; sub.hidden = to !== "entry";
    setName($("rk-title"), to === "picker" ? HOME.title : test.name);
    $("rk-title").classList.toggle("rk-sr", to !== "picker"); $("rk-switch").hidden = to === "picker";      // the dropdown shows the name instead
    if (to !== "picker") drawSwitch();
    var src = to === "picker" ? HOME.icon : test.icon;
    if ($("rk-icon").getAttribute("src") !== src) $("rk-icon").setAttribute("src", src);
    if (to === "entry") { setName(sub.firstChild, test.hint); drawEntry(); }
    if (to === "results") render();      // drawn once it has a width
    if (to === "picker") drawPicker();
    header(to !== "picker");
    if (window.bmSkyMeasure) window.bmSkyMeasure();
  }
  // In the later steps the header's button goes back to the tests instead of home. It is a sibling of the site's own
  // link, not the same element: sky.js and handoff.js act on clicks on that link.
  function header(inside) {
    var nav = document.querySelector(".site-header .nav"), link = nav && nav.querySelector("a.alltools");
    if (!link) return;
    if (!back) {
      back = document.createElement("button");
      back.type = "button"; back.className = "alltools rk-back";
      back.innerHTML = link.innerHTML.replace("Back to all tools", "Back to all tests");
      back.addEventListener("click", function () { if (leaving) return; settle(); var d = (history.state || {}).rkDepth || 0; if (d > 0) leave(d); else swap("picker"); });
      nav.appendChild(back);
    }
    link.hidden = inside; back.hidden = !inside;
  }
  // Going back takes a moment, so a double tap must not go back twice, or land on the "all tools" link that takes
  // the button's place.
  function leave(steps) { leaving = true; setTimeout(function () { leaving = false; }, 1000); history.go(-steps); }
  function go(to, after, stay) {      // stay: the dropdown keeps the focus
    settle();
    var d = ((history.state || {}).rkDepth || 0) + 1;
    formAt[d] = to === "entry" ? test.id : "";
    var state = { rk: to, rkDepth: d, rkTest: test.id };
    if (to === "results") { state.rkShown = visit + (nth += 1); kept[state.rkShown] = shown; }
    history.pushState(state, "");
    swap(to, after, stay);
  }

  // ---------- from one step to the next: one movement, used for all of them ----------
  // What is leaving fades (130 ms), the page changes while nothing is showing, and what is arriving rises into place
  // (340 ms). Whatever both steps share stays where it is: the wordmark and the back button, and between the later steps
  // the icon and the dropdown too. If their places differ by a few pixels they glide there. The words and the icon the new
  // step needs are fetched first, so nothing pops in afterwards.
  var pending = null, instant = false;
  function settle() { if (pending) pending(); }          // something else is about to happen: finish the change now
  // A second tap on the button that was here must not press what took its place. With the keyboard up, "See where I
  // rank" sits right where "Vs gen pop" lands, so results opened on the wrong group (Tony, Dec 2026).
  var hushT = 0;
  function hush(ms) {
    clearTimeout(hushT); body.classList.add("rk-hush");
    hushT = setTimeout(function () { body.classList.remove("rk-hush"); }, ms);
  }
  function land(to) { hush(to === "results" ? 700 : 500); }
  function swap(to, after, stay, quiet) {
    settle(); turnNow();
    var head = document.querySelector(".site-header"), acct = document.querySelector(".bm-acct"), hero = document.querySelector("main > .hero"), foot = document.querySelector(".site-footer");
    var still = quiet || instant || calm.matches || !form.animate || document.hidden, seen = function (n) { return n && n.getBoundingClientRect().bottom > 24; };
    var keepHero = seen(hero) && seen(head) && view !== "picker" && to !== "picker", held = [], fades = [], outs = [];
    document.documentElement.classList.remove("nav-in");      // the page's own arrival animation has had its turn
    function change() {
      draw(to); window.scrollTo(0, 0);
      if (stay) pickBtn.focus({ preventScroll: true }); else { var h = $("rk-title"); h.tabIndex = -1; h.focus({ preventScroll: true }); }
    }
    if (still) { body.classList.remove("rk-leaving"); change(); if (!quiet && !instant) land(to); if (after) after(0); return; }
    [head, acct].forEach(function (n) { if (n) (seen(n) ? held : fades).push(n); });      // scrolled off the top, they fade in; the title then fades too, so it never slides across them
    if (keepHero) { held.push(hero); if ($("rk-icon").getAttribute("src") !== test.icon) fades.push($("rk-icon")); } else fades.push(hero);
    fades.push(sub, $("rk-lede"), form); if (foot) fades.push(foot);
    held = held.map(function (n) { return { n: n, y: n.getBoundingClientRect().top }; });
    var main = form.parentNode; main.inert = true; if (to === "results") { results.hidden = false; body.classList.add("rk-leaving"); }      // auth.js and analytics.js look for a result 40 ms after a submit
    fades.forEach(function (n) { if (n.offsetParent) outs.push(n.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 130, easing: "ease-in", fill: "forwards" })); });
    var timer = 0, finish = pending = function () {
      if (pending !== finish) return;
      pending = null; clearTimeout(timer); main.inert = false; body.classList.remove("rk-leaving");
      change(); land(to);
      outs.forEach(function (a) { a.cancel(); });
      fades.forEach(function (n) {
        if (!n.offsetParent) return;
        n.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "ease-out" });
        if (n === form || n === sub || (n === hero && !keepHero)) n.animate([{ transform: "translateY(12px)" }, { transform: "none" }], { duration: 340, easing: EASE });
      });
      held.forEach(function (k) { var by = k.y - k.n.getBoundingClientRect().top; if (Math.abs(by) > 0.4) k.n.animate([{ transform: "translateY(" + by + "px)" }, { transform: "none" }], { duration: 340, easing: EASE }); });
      if (after) after(120);
    };
    var ready = false, faded = false, both = function () { if (ready && faded) finish(); };
    // Wait for the fade itself, not for 130 ms to pass: a busy phone starts it late. Then a slow connection gets 420 ms more.
    function gone() { if (faded) return; faded = true; clearTimeout(timer); if (pending === finish) { timer = setTimeout(finish, 420); both(); } }
    timer = setTimeout(gone, 450);
    Promise.all(outs.map(function (a) { return a.finished; })).then(gone, function () {});
    var icon = new Image(); icon.src = test.icon;
    Promise.all([to === "picker" ? 0 : load(test.id), icon.decode ? icon.decode() : 0]).catch(function () {}).then(function () { ready = true; both(); });
  }
  window.addEventListener("popstate", function (e) {
    var s = e.state && e.state.rk || "picker", link = document.querySelector(".site-header a.alltools:not(.rk-back)");
    if (leaving && link) { link.style.pointerEvents = "none"; setTimeout(function () { link.style.pointerEvents = ""; }, 500); }
    // A swipe back on a phone has already slid the page across; playing ours as well would show the change twice.
    var quiet = e.hasUAVisualTransition || (!leaving && matchMedia("(pointer: coarse)").matches);
    leaving = false; settle();
    if ($("rk-sheet").open) $("rk-sheet").close();
    if (view === "entry") keep();
    if (s === "results" && !kept[e.state.rkShown]) s = "picker";
    if (s === "results") { if (kept[e.state.rkShown] !== shown) putOn(kept[e.state.rkShown]); test = shown.test; lead(shown); }      // not a change of theirs: a saved copy stays as they saved it
    else if (s === "entry" && T.BY_ID[e.state.rkTest]) test = T.BY_ID[e.state.rkTest];
    if (s !== "picker") { picked.cat = test.cat; picked.by[test.cat] = test.id; }
    swap(s, null, false, quiet);
  });
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";      // every step starts at its top
  if (history.state && history.state.rk && history.state.rk !== "picker") {      // a reload in a later step: same test, first step
    var last = T.BY_ID[history.state.rkTest];
    if (last) { test = last; picked.cat = last.cat; picked.by[last.cat] = last.id; }
  }
  history.replaceState({ rk: "picker", rkDepth: 0, rkTest: test.id }, "");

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
      variant: !!test.variant, reps: lift, time: test.kind === "time",
      height: test.kind === "height" || work, bf: work, value: test.kind !== "time" && test.kind !== "height",
      sex: true
    };
    entry.querySelectorAll("[data-field]").forEach(function (el) { el.hidden = !on[el.dataset.field]; });
    $("sec-entry").textContent = lift ? "Your lift" : test.kind === "reps" ? "Your reps" : test.kind === "time" ? "Your time" : work ? "Your body" : "Your result";
    if (test.variant) {
      $("variant-l").textContent = test.variant.name;
      if (seg("variant").dataset.test !== test.id) {
        seg("variant").dataset.test = test.id;
        seg("variant").innerHTML = test.variant.options.map(function (o) { return '<button type="button" data-value="' + o[0] + '">' + o[1] + "</button>"; }).join("");
        entry.querySelector('[data-field="variant"]').classList.toggle("half-seg", test.variant.options.length === 2);
      }
      press("variant", m.variant);
    }
    $("reps").value = m.reps; $("reps").placeholder = "e.g. " + $("reps").dataset.egLb; press("sex", A.sex); press("units", A.units);

    // the main number
    setName($("value-l"), lift ? "Weight lifted" : work ? "Weight" : test.kind === "reps" ? "Reps in one set" : test.label || "");
    var st = $("value-st"), step = work ? [1, 1] : [T.stepOf(test, T.unitOf(test, "imperial")), T.stepOf(test, T.unitOf(test, "metric"))], her = A.sex === "f", eg = work ? her ? [140, 64] : [180, 82] : her && test.egF || test.eg || [0, 0];
    if (test.variant && m.variant === "both") eg = [eg[0] * 2, eg[1] * 2];
    st.dataset.stepLb = step[0]; st.dataset.stepKg = step[1];
    var v = $("value");
    v.dataset.egLb = eg[0]; v.dataset.egKg = eg[1]; v.placeholder = "e.g. " + eg[A.units === "metric" ? 1 : 0];
    v.inputMode = test.kind === "reps" || test.kind === "bpm" ? "numeric" : "decimal";
    v.value = textIn(m.value && sameKind(m.value.unit, unit) ? m.value : null, unit);
    $("value-u").textContent = { lb: "lb", kg: "kg", "in": "in", cm: "cm", reps: "reps", bpm: "bpm", "ml/kg/min": "", "kg/m2": "" }[unit] || "";
    st.classList.toggle("rk-nounit", !$("value-u").textContent);

    // one lb | kg (or in | cm) tab, beside whichever field needs it
    var tab = seg("units"), length = test.kind === "length" || test.kind === "height", needs = lift || length || test.kind === "weight" || work;
    tab.hidden = !needs;
    var row = entry.querySelector('[data-field="' + (test.kind === "height" ? "height" : "value") + '"] .unit-row');
    if (tab.parentNode !== row) row.appendChild(tab);      // moving it would drop keyboard focus
    tab.children[0].textContent = length ? (test.kind === "height" ? "ft" : "in") : "lb"; tab.children[1].textContent = length ? "cm" : "kg";

    // height, time
    drawHeight(); if (work) drawFat();
    $("t-h-wrap").hidden = !test.hours;
    var t = m.time || {}, egs = { one_mile: ["", 8, "00"], run_5k: ["", 28, "00"] }[test.id] || [];
    ["h", "m", "s"].forEach(function (k, i) { $("t-" + k).value = t[k] || ""; $("t-" + k).placeholder = egs[i] === "" ? "0" : egs[i]; });
    if (test.kind === "time") $("time-l").textContent = test.label;
    drawHow();
    clearError();
  }
  function sameKind(a, b) { var w = { lb: 1, kg: 1, "in": 2, cm: 2 }; return a === b || (w[a] && w[a] === w[b]); }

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
  entry.querySelectorAll(".rk-hb").forEach(function (b) { holdable(b, function () { stepHeight(+b.dataset.dir); }); });
  // A tap is one step, holding keeps going. A finger's first step waits for the tap or the hold: a scroll that starts on
  // the button is neither, and must not set a height nobody chose. (`held`: the click after this press is already counted.)
  function holdable(b, tick) {
    var timer = 0, held = false;
    function stop() { clearTimeout(timer); clearInterval(timer); timer = 0; }
    b.addEventListener("pointerdown", function (e) {
      if (e.button) return;
      stop(); held = e.pointerType !== "touch"; if (held) tick();
      timer = setTimeout(function () { held = true; tick(); timer = setInterval(tick, 90); }, 420);
    });
    ["pointerup", "pointerleave", "pointercancel", "blur"].forEach(function (ev) { b.addEventListener(ev, stop); });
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
      if (A.sex) fat.render(A.sex);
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
    hush(700); $("bf-hint").focus({ preventScroll: true });      // the pictures took the buttons' place: neither a second tap nor a held key may pick one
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

  // How to do the test so the comparison is fair.
  function drawHow() {
    var f = files[test.id], how = $("rk-how");
    how.textContent = ""; how.hidden = true;
    if (!f || !f.doc) { var id = test.id; load(id).then(function () { if (test.id === id && view === "entry") { keep(); drawEntry(); } }, function () {}); return; }
    var ref = null;
    ref = T.pickGroup(test, f.refs, { sex: A.sex || "m", variant: mine().variant });
    var p = f.doc.protocols.filter(function (x) { return x.protocol_id === ref.d.protocol_id; })[0];
    if (!p) return;
    how.textContent = howText(p); how.dataset.test = test.id;
    how.hidden = !how.textContent || how.textContent === test.hint;      // already said under the title
  }
  function howText(p) {
    if (test.kind === "lift" && +mine().reps > 1) return "Use a set taken close to failure. We\u2019ll estimate your 1-rep max from it.";
    if (test.kind === "ffmi") return "";      // the slider and its examples say it all; "Data & method" has the rest
    return p.user_instruction;
  }

  // Everything typed so far, kept before the form is redrawn or another test is picked.
  function keep() {
    if (view !== "entry") return;
    var m = mine(), unit = entryUnit();
    if (test.kind !== "time" && test.kind !== "height") m.value = changed(m.value, $("value").value, unit);
    if (test.kind === "time") m.time = { h: $("t-h").value, m: $("t-m").value, s: $("t-s").value };
    if (test.kind === "lift") m.reps = $("reps").value;
  }
  function changed(q, text, unit) { return text === "" ? null : q && sameKind(q.unit, unit) && textIn(q, unit) === text ? q : { text: text, unit: unit }; }

  entry.addEventListener("click", function (e) {
    var b = e.target.closest(".seg button"); if (!b) return;
    var name = b.closest(".seg").dataset.name, v = b.dataset.value;
    keep();
    if (name === "units") { A.units = v; B.store("seg.units", v); }
    else if (name === "sex") A.sex = v;
    else mine()[name] = v;
    drawEntry();
  });
  $("reps").addEventListener("input", function () { mine().reps = $("reps").value; drawHow(); });      // the advice differs for a true max
  // Time boxes: pasting or typing 24:30 into one box fills them all, and a full box moves on to the next.
  // `run`: the seconds carry straight on from the minutes, so the digits read as one number: 830 is 8:30, 9000 is 90:00.
  var run = false;
  $("t-s").addEventListener("blur", function () { run = false; });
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

  function noHeight() { return new T.Problem("height", "Set your height. If " + $("height").textContent + " is right, tap it."); }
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
        if (!(value > 0)) throw new T.Problem("value", "Enter your weight.");
        if (!A.height) throw noHeight();
        if (!m.fat) throw new T.Problem("bf", "Set your body fat. If " + fatNow() + "% is right, tap it.");
        var meters = E.convert(tall, lengthUnit(), "cm") / 100;
        score = T.round(E.convert(value * (1 - fatNow() / 100), weightUnit(), "kg") / (meters * meters), 1); est = true;      // to one decimal, as it is shown
        var fits = T.limits(ref, "kg/m2"); if (score < fits[0] || score > fits[1]) throw new T.Problem("value", "That gives an FFMI of " + score + ", which is outside what we can rank. Check your weight, height and body fat.");
      }
    } else score = value;
    if (test.kind === "lift") {
      if (!(value > 0)) throw new T.Problem("value", "Enter the weight you lifted.");
      if (m.reps === "" || $("reps").validity.badInput) throw new T.Problem("reps", "Enter how many reps you did.");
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
  function submitEntry() {         // -> true when there is a result to show
    var refs = files[test.id].refs, m = mine(), was = edited;
    edited = null; keep();
    try {
      // checked in the order the form asks. The limits are the same for men and women.
      if (!A.sex) throw new T.Problem("sex", "Choose male or female.");
      // lifters or runners first, then everyone. On the way back from signing in: whichever they were looking at.
      var among = wish && wish.test === test.id && wish.among !== test.crowd ? "" : test.crowd || "";
      var ref = T.pickGroup(test, refs, { sex: A.sex, variant: m.variant, among: among }), got = readEntry(ref);
      if (was && was.test === test.id) got = { score: was.score, unit: got.unit, estimated: false };
      show(ref, got, among);
      wish = null;
      return true;
    } catch (e) {
      if (!(e instanceof T.Problem)) throw e;
      problem(e);
      return false;
    }
  }
  function problem(e) {
    var id = e.field;
    B.error(entry, e.message, id);
    var el = $(id);
    if (!el) return;
    if (el.matches(".seg")) el = el.querySelector("button");
    if (el.tagName === "INPUT" || id === "height") el.setAttribute("aria-invalid", "true");
    showError(el);
  }
  // The message sits under the button. Like the Fiber form, focus stays where it is: jumping to the field would
  // scroll the reason off a phone's screen. It is announced (role=alert) and tied to its field.
  function showError(el) {
    var box = entry.querySelector(".form-error:not([hidden])"); if (!box) return;
    box.id = "rk-error";
    if (el) el.setAttribute("aria-describedby", ((el.getAttribute("aria-describedby") || "") + " rk-error").trim());
    box.scrollIntoView({ block: "nearest" });
  }
  function clearError() {
    B.error(entry, "");
    entry.querySelectorAll("[aria-invalid]").forEach(function (n) { n.removeAttribute("aria-invalid"); });
    entry.querySelectorAll('[aria-describedby~="rk-error"]').forEach(function (n) {
      var rest = n.getAttribute("aria-describedby").replace(/\s*\brk-error\b/, "").trim();
      if (rest) n.setAttribute("aria-describedby", rest); else n.removeAttribute("aria-describedby");
    });
    var box = $("rk-error"); if (box) box.removeAttribute("id");
  }
  entry.addEventListener("input", function (e) { if (e.target !== $("bf")) clearError(); });      // the slider: setFat

  var waiting = "";       // the test whose numbers a submit is waiting for
  function stopWaiting() { waiting = ""; $("rk-submit").removeAttribute("aria-busy"); $("rk-submit").textContent = "See where I rank"; }
  form.addEventListener("submit", function (e) {
    e.preventDefault(); settle();
    if (view !== "entry") { e.stopImmediatePropagation(); return; }      // Enter on the What If slider submits the form too
    var f = files[test.id];
    if (!f || !f.refs) {           // the numbers are still on their way: come back when they're here
      if (waiting === test.id) return;
      var id = waiting = test.id; $("rk-submit").setAttribute("aria-busy", "true"); $("rk-submit").textContent = "One second\u2026";
      var done = function () { if (waiting !== id) return false; stopWaiting(); return view === "entry" && test.id === id; };
      load(test.id).then(function () { if (done()) form.requestSubmit(); },
        function () { if (done()) { B.error(entry, "The comparison data didn\u2019t load. Check your connection and try again."); showError(); } });
      return;
    }
    if (submitEntry()) { go("results", reveal); instant = false; }
  });

  // ---------- results ----------
  function show(ref, got, among) {
    var score = got.score, est = got.estimated;
    var s = { test: test, among: among, ref: ref, unit: got.unit, score: score, estimated: est };
    s.axis = T.axis(test, ref, got.unit, [score]);
    s.what = score;                   // the What If starts on YOU and moves from there (Tony, Dec 2026)
    fitAxis(s); s.base = s.axis;      // typing measures the axis from here, so half-typed numbers don't stretch it
    // the answers behind this result: the form may be changed again without being submitted
    s.from = { units: A.units, sex: A.sex, height: A.height || { text: String(heightNow()), unit: lengthUnit() }, entry: Object.assign({}, mine()) };
    s.now = T.rank(ref, score, got.unit);
    putOn(s);
    render();
  }
  // Put a result on the page: a new one, or an earlier one the browser's Back button returns to. Each keeps its own save card.
  function putOn(s) {
    var t = s.test, card = results.querySelector(".bm-save");
    clearTimeout(sayT); $("rk-live").textContent = "";
    if (card) { if (shown) shown.card = card; card.remove(); }
    if (s.card) results.querySelector(".rk-actions").insertAdjacentElement("afterend", s.card);
    shown = s;
    setName($("rk-ask"), t.ask);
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
  // Every result opens on the people who do it, an earlier one from the browser's history too (Tony, Dec 2026).
  function lead(s) { var c = s.test.crowd || ""; if (s.among !== c) regroup(s, c); }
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
    var top = document.querySelector(".rk-top"), num = el.closest(".rk-num"), size = 50, room = $("rk-chart").clientWidth - 34;
    if (room <= 0) return;
    for (;; size -= 2) { top.style.setProperty("--size", size + "px"); if (size <= 24 || (num.offsetWidth + 16 + top.lastElementChild.offsetWidth <= room && parseFloat(getComputedStyle(el).fontSize) <= 72)) return; }      // 72: as tall as the field holds, for a phone set to very large text
  }
  // The line under the chart carries the result, so it is as big as it can be on one line.
  function fitCap() {
    oneLine($("rk-cap"), 20); oneLine($("rk-then"), thenSize());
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
    return Math.max(11, Math.min(20.5, Math.floor((room - 6) / longest.em * 2) / 2));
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
  // The words on their own, without touching the marks or the slider.
  function lines() {
    var s = shown;
    drawBest(); $("rk-cap").textContent = T.caption(s.test, s.now); $("rk-cap").classList.remove("is-note"); drawThen(s.what); fitCap();
  }
  function render() {
    stopReveal();
    var s = shown, t = s.test;
    $("rk-unit").textContent = T.unitLabel(t, s.unit, s.estimated, s.from.entry.variant); $("rk-score-u").textContent = T.besideScore(t, s.unit);
    $("rk-score").setAttribute("aria-label", "My " + called(t) + " score, " + $("rk-unit").textContent + " " + $("rk-score-u").textContent);
    $("rk-cap").textContent = T.caption(t, s.now); $("rk-cap").classList.remove("is-note"); drawBest();
    drawThen(s.what);
    drawWho(); drawStack(); fit($("rk-score")); fitCap(); $("rk-what").parentNode.style.setProperty("--most", longest.show); fit($("rk-what"));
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
    return { ref: s.ref, ax: s.axis, unitToStored: function (v) { return E.convert(v, s.unit, s.ref.unit); }, you: s.score, bright: T.beaten(s.test, s.now), what: withWhat ? s.what : null, whatText: withWhat ? T.full(s.test, s.what, s.unit) : "" };
  }
  var chart = $("rk-chart");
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
    m = model(true); if (you != null) { m.you = you; if (atHome(shown)) m.what = you; }      // a What If nobody has moved goes with YOU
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
  if (window.ResizeObserver) new ResizeObserver(function () { if (shown) { fit($("rk-score")); fitCap(); } paintChart(); }).observe(chart);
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
  $("rk-change").addEventListener("click", function () { if (leaving) return; if (formAt[((history.state || {}).rkDepth || 0) - 1] === shown.test.id) leave(1); else go("entry"); });      // back to this test's form, or a new step if the one behind is another test's

  // ---------- Data & method ----------
  var sheet = $("rk-sheet"), sheetBody = sheet.querySelector(".rk-sheet-body");
  function el(tag, text, cls) { var n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; }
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
    sheet.showModal(); sheetBody.scrollTop = 0;
  }
  $("rk-method").addEventListener("click", function () { $("rk-sheet-h").textContent = "Data & method"; openMethod(); });
  sheet.addEventListener("click", function (e) { if (e.target === sheet || e.target.closest(".rk-x")) sheet.close(); });

  // ---------- share: an image of the real result (never the What If) ----------
  function shareCanvas() {
    var s = shown, W = 1080, H = 1350, c = document.createElement("canvas"), g = c.getContext("2d");
    var font = function (px) { return px + 'px "VT323 Native", "VT323", monospace'; };
    c.width = W; c.height = H;
    g.fillStyle = "#e7ebf8"; g.fillRect(0, 0, W, H);
    var seed = 7;                                             // the same quiet pixel sky every time
    for (var i = 0; i < 90; i++) {
      seed = seed * 16807 % 2147483647; var x = seed % W; seed = seed * 16807 % 2147483647; var y = seed % H, k = 4 + seed % 3 * 2;
      g.fillStyle = ["#ffffff", "#c9c4ec", "#a9a3d6"][seed % 3]; g.globalAlpha = 0.75; g.fillRect(x, y, k, k);
    }
    g.globalAlpha = 1;
    function text(t, x, y, px, color, align, shadow, gap) {
      g.font = font(px); g.textAlign = align || "center"; if ("letterSpacing" in g) g.letterSpacing = (gap || 0) + "px";
      if (shadow) { g.fillStyle = shadow; g.fillText(t, x + px * 0.06, y + px * 0.06); }
      g.fillStyle = color; g.fillText(t, x, y);
    }
    function box(x, y, w, h, r, fill) { g.fillStyle = fill; g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); g.fill(); }
    g.font = font(92); var half = g.measureText("bodymath.io").width / 2;
    text("bodymath", W / 2 - half, 146, 92, "#1d1b2e", "left", "#bcb2f6"); text(".io", W / 2 + half, 146, 92, "#6f7090", "right", "#bcb2f6");
    text(s.test.name, W / 2, 284, 104, "#1d1b2e", "center", "#bcb2f6", 3);
    var cx = 48, cy = 372, cw = W - 96, ch = 800;
    box(cx, cy + 16, cw, ch, 42, "#8c80dc"); box(cx, cy, cw, ch, 42, "#1d1b2e");
    text(T.unitLabel(s.test, s.unit, s.estimated, s.from.entry.variant).toUpperCase(), cx + 50, cy + 88, 50, "#d9d5ee", "left", "", 3);
    var mine = T.show(s.test, s.score, s.unit);
    text(mine, cx + 50, cy + 222, 156, "#ffffff", "left", "#8077c4");
    if (T.besideScore(s.test, s.unit)) text(s.unit, cx + 50 + g.measureText(mine).width + 26, cy + 222, 78, "#d9d5ee", "left");
    if ("letterSpacing" in g) g.letterSpacing = "0px";
    var b = T.best(s.test, s.now), right = cx + cw - 50;
    text(b.word.toUpperCase(), right + 3, cy + 88, 50, "#d9d5ee", "right", "", 3); text(b.share, right, cy + 222, 156, "#ffffff", "right", "#8077c4");
    if ("letterSpacing" in g) g.letterSpacing = "0px";
    var zoom = 2.75;
    g.save(); g.translate(cx, cy + 248); g.scale(zoom, zoom); Chart.paint(g, Chart.plan(model(false), cw / zoom), font); g.restore();
    var line = T.caption(s.test, s.now), size = 56;
    if ("letterSpacing" in g) g.letterSpacing = "1.5px";
    g.font = font(size); while (g.measureText(line).width > cw - 25.3 * zoom - 36 && size > 28) g.font = font(--size);      // always one line
    text(line, cx + 25.3 * zoom, cy + 732, size, "#83e5f6", "left", "", 1.5);
    line = T.SOURCE_LINE; size = 44;
    if ("letterSpacing" in g) g.letterSpacing = "0px";
    g.font = font(size); while (g.measureText(line).width > 610 && size > 28) g.font = font(--size);      // clear of the words on the right
    text(line, cx + 10, 1290, size, "#4d5170", "left");
    text("Where do you rank?", W - 58, 1290, 44, "#51428c", "right");
    return c;
  }
  function shareText() { var s = shown; return "My " + called(s.test) + ": " + T.full(s.test, s.score, s.unit) + (s.test.kind === "lift" ? (s.estimated ? " estimated 1RM" : " 1RM") : s.estimated ? " (estimated)" : "") + ". " + T.phrase(s.test, s.now) + "."; }
  function shareImage() {
    return new Promise(function (ok, no) { shareCanvas().toBlob(function (b) { if (b) ok(b); else no(new Error("no image")); }, "image/png"); });
  }
  var shareUrl = "";
  function offerDownload(blob, name) {     // no share sheet here: show the picture with a Download button (or press and hold)
    if (shareUrl) URL.revokeObjectURL(shareUrl);
    shareUrl = URL.createObjectURL(blob);
    $("rk-sheet-h").textContent = "Share result"; sheetBody.textContent = "";
    var img = el("img", "", "rk-shot"), a = el("a", "Download image", "btn rk-dl");
    img.src = shareUrl; img.alt = shareText(); a.href = shareUrl; a.download = name;
    sheetBody.appendChild(img); sheetBody.appendChild(a);
    sheetBody.appendChild(el("p", "On a phone, you can also press and hold the picture to save it.", "rk-fine"));
    sheet.showModal(); a.focus();
  }
  $("rk-share").addEventListener("click", function () {
    var b = $("rk-share"), name = "bodymath-" + shown.test.id.replace(/_/g, "-") + ".png";
    if (b.getAttribute("aria-busy")) return;
    b.setAttribute("aria-busy", "true");
    var free = function () { b.removeAttribute("aria-busy"); };
    shareImage().then(function (blob) {
      var file = null;
      try { file = new File([blob], name, { type: "image/png" }); } catch (e) {}
      if (!file || !navigator.canShare || !navigator.share || !navigator.canShare({ files: [file] })) { offerDownload(blob, name); return; }
      return navigator.share({ files: [file], title: "Where Do You Rank?", text: shareText() + " bodymath.io/where-do-you-rank" })
        .catch(function (e) { if (!e || e.name !== "AbortError") offerDownload(blob, name); });      // closing the share sheet is not an error
    }).catch(function () { $("rk-live").textContent = "Couldn\u2019t make the image. Try again."; }).then(free);
  });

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
      test = T.BY_ID[i.test]; picked.cat = test.cat; picked.by[test.cat] = test.id;
      A.units = i.units === "metric" ? "metric" : "imperial"; A.sex = i.sex || "";
      if (i.height) A.height = q(i.height);
      var m = mine(), t = String(i.time || "").split(":");
      m.variant = test.variant && i.variant || m.variant; m.reps = i.reps || "1"; m.value = q(i.value); m.fat = i.body_fat || "";
      edited = test.kind === "ffmi" && !i.estimated && +i.score > 0 ? { test: test.id, score: +i.score } : null;
      wish = { test: i.test, among: i.among };
      if (t.length === 3) m.time = { h: t[0], m: t[1], s: t[2] };
      return load(test.id).then(function () { instant = true; go("entry"); });      // auth.js submits it straight away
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
      if (view === "entry") keep();
      var rows = !got.error && got.data || [];
      rows.forEach(function (r) {
        var i = r.inputs || {}, metric = i.units === "metric";
        if (!A.sex && (i.sex === "m" || i.sex === "f")) A.sex = i.sex;
        if (!A.height && r.calculator === "muscle_gain") {
          if (metric && +i["height-cm"] > 0) A.height = { text: String(+i["height-cm"]), unit: "cm" };
          else if (!metric && +i["height-ft"] > 0) A.height = { text: String(+i["height-ft"] * 12 + (+i["height-in"] || 0)), unit: "in" };
        }
      });
      if (view === "entry") drawEntry();
    }).catch(function () {});
  }
  document.addEventListener("bm:auth-change", prefill);
  document.addEventListener("bm:auth-ready", prefill);

  // ---------- start ----------
  drawPicker();
  var idle = window.requestIdleCallback || function (f) { setTimeout(f, 400); };
  idle(function () { load(test.id).catch(function () {}); });
  document.querySelectorAll('.rk-sr, #rk-sub').forEach(function (n) { n.classList.add("ph-no-capture"); });
})();

// "Where Do You Rank?" (/where-do-you-rank/): pick a test, enter a result, see the percentile, try a What If.
// Scores are ranked by rank-engine.js, words and formats come from rank-tests.js, the curve from rank-chart.js.
(function () {
  "use strict";
  var B = window.Bloom, E = window.BodymathRank, T = window.RankTests, Chart = window.RankChart;
  var $ = function (id) { return document.getElementById(id); };
  var body = document.body, form = $("form"), picker = $("rk-picker"), entry = $("rk-entry"), results = $("results");
  var HOME = { title: $("rk-title").textContent, icon: $("rk-icon").getAttribute("src") };

  // ---------- what the visitor has told us ----------
  // Shared details stay put while they switch tests. A quantity keeps the text and unit it was typed in, so
  // flipping lb / kg and back never changes it.
  var A = { units: B.store("seg.units") === "metric" ? "metric" : "imperial", sex: "", compare: "all", age: "", bodyweight: null, height: null, by: {} };
  var picked = { cat: "strength", by: { strength: "bench_press" } }, test = T.BY_ID.bench_press;
  var shown = null;      // the result on screen: { test, ref, unit, score, estimated, now, what, axis }
  function mine() { return A.by[test.id] || (A.by[test.id] = { variant: test.variant ? test.variant.options[0][0] : "", mode: "max", value: null, reps: "", time: null }); }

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
  T.CATEGORIES.forEach(function (c) {
    var b = document.createElement("button");
    b.type = "button"; b.className = "rk-tab"; b.id = "rk-tab-" + c[0]; b.dataset.cat = c[0]; b.textContent = c[1];
    b.setAttribute("role", "tab"); b.setAttribute("aria-controls", "rk-tests");
    tabs.appendChild(b);
  });
  function drawPicker() {
    tabs.querySelectorAll(".rk-tab").forEach(function (b) {
      var on = b.dataset.cat === picked.cat;
      b.setAttribute("aria-selected", on ? "true" : "false"); b.tabIndex = on ? 0 : -1;
    });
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
    setName($("rk-hint").firstChild, test.hint);
    setName($("rk-go"), test.cta);
  }
  // VT323 has no subscript two, so VO₂ is set with a small, lowered 2. Everything else is plain text.
  function setName(el, text) {
    el.textContent = "";
    String(text).split("\u2082").forEach(function (part, i) {
      if (i) { var s = document.createElement("sub"); s.className = "rk-two"; s.textContent = "2"; el.appendChild(s); }
      part.split(/(\w+-\w+)/).forEach(function (bit, n) {        // "push-ups" stays on one line
        if (n % 2) { var w = document.createElement("span"); w.className = "rk-nw"; w.textContent = bit; el.appendChild(w); }
        else if (bit) el.appendChild(document.createTextNode(bit));
      });
    });
  }
  function pick(id) {
    keep();
    test = T.BY_ID[id]; picked.cat = test.cat; picked.by[test.cat] = id;
    drawPicker();
    load(id).catch(function () {});
    new Image().src = test.icon;
  }
  function pickCategory(cat) {     // each tab remembers its last test, and starts on its first
    picked.cat = cat;
    pick(picked.by[cat] || T.TESTS.filter(function (t) { return t.cat === cat; })[0].id);
  }
  tabs.addEventListener("click", function (e) { var b = e.target.closest(".rk-tab"); if (b) pickCategory(b.dataset.cat); });
  tabs.addEventListener("keydown", function (e) {
    var cats = T.CATEGORIES.map(function (c) { return c[0]; }), i = cats.indexOf(picked.cat), n = cats.length;
    var to = { ArrowRight: i + 1, ArrowLeft: i - 1 + n, Home: 0, End: n - 1 }[e.key];
    if (to == null) return;
    e.preventDefault(); pickCategory(cats[to % n]); $("rk-tab-" + cats[to % n]).focus();
  });
  grid.addEventListener("click", function (e) { var b = e.target.closest("button[data-test]"); if (b) pick(b.dataset.test); });
  $("rk-go").addEventListener("click", function () { go("entry"); });

  // ---------- views: picker > entry > results, each one a step the browser's Back button understands ----------
  var view = "picker", sub = $("rk-sub"), back = null, leaving = false;
  function draw(to) {
    view = to; body.dataset.view = to;
    if (waiting && (to !== "entry" || waiting !== test.id)) stopWaiting();
    picker.hidden = to !== "picker"; entry.hidden = to !== "entry"; results.hidden = to !== "results";
    $("rk-lede").hidden = to !== "picker"; sub.hidden = to === "picker";
    setName($("rk-title"), to === "picker" ? HOME.title : test.name);
    var src = to === "picker" ? HOME.icon : test.icon;
    if ($("rk-icon").getAttribute("src") !== src) $("rk-icon").setAttribute("src", src);
    if (to === "entry") { setName(sub.firstChild, test.hint); drawEntry(); }
    if (to === "results") { setGroup(T.groupLine(shown.ref)); render(); }      // drawn once it has a width
    if (to === "picker") drawPicker();
    header(to !== "picker");
    if (window.bmSkyMeasure) window.bmSkyMeasure();
  }
  function setGroup(line) {        // wraps between its parts, never inside "17\u201325"
    var box = sub.firstChild; box.textContent = "";
    line.split(" \u00b7 ").forEach(function (part, i, all) {
      var n = document.createElement("span"); n.className = "rk-nw"; n.textContent = part + (i < all.length - 1 ? " \u00b7" : "");
      if (i) box.appendChild(document.createTextNode(" "));
      box.appendChild(n);
    });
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
      back.addEventListener("click", function () { if (leaving) return; var d = (history.state || {}).rkDepth || 0; if (d > 0) leave(d); else { draw("picker"); arrive(); } });
      nav.appendChild(back);
    }
    link.hidden = inside; back.hidden = !inside;
  }
  // Going back takes a moment, so a double tap must not go back twice, or land on the "all tools" link that takes
  // the button's place.
  function leave(steps) { leaving = true; setTimeout(function () { leaving = false; }, 1000); history.go(-steps); }
  function go(to) {
    var d = ((history.state || {}).rkDepth || 0) + 1;
    document.documentElement.classList.remove("nav-in");      // the page's own arrival animation has had its turn
    history.pushState({ rk: to, rkDepth: d, rkTest: test.id }, "");
    draw(to); arrive();
  }
  function arrive() {
    window.scrollTo(0, 0);
    body.classList.remove("rk-in"); void body.offsetWidth; body.classList.add("rk-in");
    var h = $("rk-title"); h.tabIndex = -1; h.focus({ preventScroll: true });
  }
  window.addEventListener("popstate", function (e) {
    var s = e.state && e.state.rk || "picker", link = document.querySelector(".site-header a.alltools:not(.rk-back)");
    if (leaving && link) { link.style.pointerEvents = "none"; setTimeout(function () { link.style.pointerEvents = ""; }, 500); }
    leaving = false;
    if ($("rk-sheet").open) $("rk-sheet").close();
    if (view === "entry") keep();
    if (s === "results" && !shown) s = "picker";
    if (s === "results") test = shown.test;
    else if (s === "entry" && T.BY_ID[e.state.rkTest]) test = T.BY_ID[e.state.rkTest];
    if (s !== "picker") { picked.cat = test.cat; picked.by[test.cat] = test.id; }
    draw(s); arrive();
  });
  if ("scrollRestoration" in history) history.scrollRestoration = "auto";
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
  function entryUnit() {           // the unit of the main number field; "work it out" FFMI takes a weight
    return test.kind === "ffmi" && mine().variant === "work" ? weightUnit() : T.unitOf(test, A.units);
  }

  function drawEntry() {
    var m = mine(), lift = test.kind === "lift", work = test.kind === "ffmi" && m.variant === "work", unit = entryUnit();
    var f = files[test.id], refs = f && f.refs, compare = test.needAge ? "age" : test.compare.indexOf(A.compare) >= 0 ? A.compare : "all";
    var on = {
      variant: !!test.variant, mode: lift, reps: lift && m.mode === "set", time: test.kind === "time",
      height: test.kind === "height" || work, value: test.kind !== "time" && test.kind !== "height",
      sex: true, compare: test.compare.length > 0, age: compare === "age", bodyweight: compare === "class"
    };
    entry.querySelectorAll("[data-field]").forEach(function (el) { el.hidden = !on[el.dataset.field]; });
    $("sec-entry").textContent = lift ? "Your lift" : test.kind === "reps" ? "Your reps" : test.kind === "time" ? "Your time" : "Your result";
    if (test.variant) {
      $("variant-l").textContent = test.variant.name;
      if (seg("variant").dataset.test !== test.id) {
        seg("variant").dataset.test = test.id;
        seg("variant").innerHTML = test.variant.options.map(function (o) { return '<button type="button" data-value="' + o[0] + '">' + o[1] + "</button>"; }).join("");
        entry.querySelector('[data-field="variant"]').classList.toggle("half-seg", test.variant.options.length === 2);
      }
      press("variant", m.variant);
    }
    press("mode", m.mode); press("reps", m.reps); press("sex", A.sex); press("compare", compare); press("units", A.units);
    seg("compare").querySelectorAll("button").forEach(function (b) { b.hidden = b.dataset.value !== "all" && test.compare.indexOf(b.dataset.value) < 0; });
    var widest = null;
    if (refs) try { widest = T.pickGroup(test, refs, { sex: A.sex || "m", compare: "all", variant: m.variant }); } catch (e) {}
    seg("compare").firstElementChild.textContent = T.allLabel(test, widest);
    entry.querySelector('[data-field="compare"]').classList.toggle("half-seg", test.compare.length === 1);
    seg("compare").classList.toggle("rk-stack", test.compare.length > 1);
    seg("variant").classList.toggle("rk-stack", !!test.variant && test.variant.options.length > 2);

    // the main number
    setName($("value-l"), lift ? (m.mode === "set" ? "Weight in that set" : "Your one-rep max") : work ? "Fat-free mass" : test.kind === "reps" ? "Reps in one set" : test.label || "");
    var st = $("value-st"), step = work ? [1, 0.5] : [T.stepOf(test, T.unitOf(test, "imperial")), T.stepOf(test, T.unitOf(test, "metric"))], eg = work ? [135, 61] : test.eg || [0, 0];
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

    // height, time, age, body weight
    entry.querySelectorAll("[data-sys]").forEach(function (el) { el.hidden = el.dataset.sys !== A.units; });
    var inches = inUnit(A.height, "in"), cm = textIn(A.height, "cm");
    $("height-ft").value = isFinite(inches) ? Math.floor(T.round(inches, 1) / 12) : ""; $("height-in").value = isFinite(inches) ? T.round(inches - Math.floor(T.round(inches, 1) / 12) * 12, 1) : ""; $("height-cm").value = cm;
    $("t-h-wrap").hidden = !test.hours;
    var t = m.time || {}, egs = { plank: ["", 2, "00"], one_mile: ["", 8, "30"], run_5k: ["", 28, "00"], run_10k: ["", 58, "00"], marathon: [4, 15, "00"] }[test.id] || [];
    ["h", "m", "s"].forEach(function (k, i) { $("t-" + k).value = t[k] || ""; $("t-" + k).placeholder = egs[i] === "" ? "0" : egs[i]; });
    if (test.kind === "time") $("time-l").textContent = test.label;
    $("age").value = A.age; $("bodyweight").value = textIn(A.bodyweight, weightUnit()); $("bodyweight-u").textContent = weightUnit();
    $("bodyweight-l").textContent = "Body weight (" + weightUnit() + ")"; $("bodyweight").placeholder = "e.g. " + $("bodyweight").dataset[A.units === "metric" ? "egKg" : "egLb"];
    drawHow();
    clearError();
  }
  function sameKind(a, b) { var w = { lb: 1, kg: 1, "in": 2, cm: 2 }; return a === b || (w[a] && w[a] === w[b]); }

  // How to do the test so the comparison is fair, in the research package's own words for that group's protocol.
  function drawHow() {
    var f = files[test.id], how = $("rk-how");
    how.textContent = ""; how.hidden = true;
    if (!f || !f.doc) { var id = test.id; load(id).then(function () { if (test.id === id && view === "entry") { keep(); drawEntry(); } }, function () {}); return; }
    var ref = null;
    try { ref = T.pickGroup(test, f.refs, { sex: A.sex || "m", compare: "all", variant: mine().variant, age: 30 }); } catch (e) {}
    var p = ref && f.doc.protocols.filter(function (x) { return x.protocol_id === ref.d.protocol_id; })[0];
    if (!p) return;
    how.textContent = howText(p);
    how.hidden = false;
  }
  var STEP_TEST = "An estimate from a step test. Watch numbers are a different measurement.";
  function howText(p) {
    if (test.kind === "lift" && mine().mode === "set") return "Use a set taken close to failure. We\u2019ll estimate your one-rep max from it.";
    if (test.kind === "ffmi" && mine().variant === "work") return "From a DXA scan, use lean mass plus bone (BMC). Scales, calipers and photos can be several points off.";
    if (test.id === "vo2_max" && mine().variant === "step") return STEP_TEST;
    if (test.id === "one_mile" && mine().variant === "mixed") return "Time a measured mile from a standing start. Walking part of it is fine.";
    return p.user_instruction;
  }

  // Everything typed so far, kept before the form is redrawn or another test is picked.
  function keep() {
    if (view !== "entry") return;
    var m = mine(), unit = entryUnit();
    if (test.kind !== "time" && test.kind !== "height") m.value = changed(m.value, $("value").value, unit);
    if (test.kind === "time") m.time = { h: $("t-h").value, m: $("t-m").value, s: $("t-s").value };
    if (!entry.querySelector('[data-field="height"]').hidden) {
      if (A.units === "metric") A.height = changed(A.height, $("height-cm").value, "cm");
      else {
        var ft = $("height-ft").value, inch = $("height-in").value, total = ft === "" && inch === "" ? "" : String(T.round((+ft || 0) * 12 + (+inch || 0), 2));
        if (total === "" || !A.height || Math.abs(inUnit(A.height, "in") - total) > 0.051) A.height = total === "" ? null : { text: total, unit: "in" };
      }
    }
    A.age = $("age").value;
    A.bodyweight = changed(A.bodyweight, $("bodyweight").value, weightUnit());
  }
  function changed(q, text, unit) { return text === "" ? null : q && sameKind(q.unit, unit) && textIn(q, unit) === text ? q : { text: text, unit: unit }; }

  entry.addEventListener("click", function (e) {
    var b = e.target.closest(".seg button"); if (!b) return;
    var name = b.closest(".seg").dataset.name, v = b.dataset.value;
    keep();
    if (name === "units") { A.units = v; B.store("seg.units", v); }
    else if (name === "sex" || name === "compare") A[name] = v;
    else mine()[name] = v;
    drawEntry();
  });
  // Time boxes: pasting or typing 24:30 into one box fills them all, and a full box moves on to the next.
  ["t-h", "t-m", "t-s"].forEach(function (id) {
    $(id).addEventListener("input", function (e) {
      var el = $(id), text = el.value;
      if (e.data && /^[:.\s]$/.test(e.data)) {
        el.value = text.replace(/\D/g, "").slice(0, 3);
        if (id === "t-s") { if (el.value && test.hours && !$("t-h").value) { $("t-h").value = $("t-m").value; $("t-m").value = el.value; el.value = ""; } }
        else if (el.value) $(id === "t-h" ? "t-m" : "t-s").focus();
        return;
      }
      if (/[:.\s]/.test(text.trim())) {
        var s = T.readClock(text);
        if (isFinite(s)) {
          var h = Math.floor(s / 3600);
          $("t-h").value = test.hours ? h : ""; $("t-m").value = test.hours ? Math.floor(s % 3600 / 60) : Math.floor(s / 60); $("t-s").value = ("0" + Math.round(s % 60)).slice(-2);
          $("t-s").focus();
        }
        return;
      }
      el.value = text.replace(/\D/g, "").slice(0, 3);
      if (id === "t-m" && el.value.length === 2 && document.activeElement === el) $("t-s").focus();
    });
  });

  // The score in its own unit, checked. Throws a T.Problem naming the field to fix.
  function readEntry(ref) {
    var m = mine(), unit = T.unitOf(test, A.units), value = parseFloat($("value").value), field = "value", score, est = false;
    if ($("value").validity.badInput) value = NaN;
    if (test.kind === "time") {
      field = "t-m";
      var h = test.hours ? $("t-h").value : "", min = $("t-m").value, s = $("t-s").value;
      if (h === "" && min === "" && s === "") throw new T.Problem(field, "Enter your time.");
      if (![h, min, s].every(function (x) { return /^\d*$/.test(x); })) throw new T.Problem(field, "Enter your time in numbers.");
      if (+s > 59) throw new T.Problem("t-s", "Seconds go up to 59.");
      if (test.hours && h !== "" && +min > 59) throw new T.Problem(field, "Minutes go up to 59 when you enter hours.");
      score = (+h || 0) * 3600 + (+min || 0) * 60 + (+s || 0);
    } else if (test.kind === "height" || (test.kind === "ffmi" && m.variant === "work")) {
      var hu = lengthUnit(), hf = hu === "cm" ? "height-cm" : "height-ft", tall;
      if (hu === "cm") tall = parseFloat($("height-cm").value);
      else {
        if (+$("height-in").value >= 12) throw new T.Problem("height-in", "Inches go up to 11.9. Put the rest in feet.");
        tall = $("height-ft").value === "" ? NaN : +$("height-ft").value * 12 + (+$("height-in").value || 0);
      }
      if (test.kind === "height") { field = hf; score = tall; }
      else {
        if (!(value > 0)) throw new T.Problem("value", "Enter your fat-free mass.");
        var meters = E.convert(tall, hu, "cm") / 100;
        if (!(meters >= 1 && meters <= 2.75)) throw new T.Problem(hf, isFinite(tall) ? "Check your height." : "Enter your height.");
        score = E.convert(value, weightUnit(), "kg") / (meters * meters);
        if (score < ref.d.valid_range[0] || score > ref.d.valid_range[1]) throw new T.Problem("value", "That gives an FFMI of " + T.round(score, 1) + ". Check your fat-free mass and height.");
      }
    } else score = value;
    if (test.kind === "lift" && m.mode === "set") {
      if (!(value > 0)) throw new T.Problem("value", "Enter the weight you lifted.");
      if (!m.reps) throw new T.Problem("rk-reps", "Choose how many reps you did.");
      score = T.oneRepMax(value, +m.reps); est = +m.reps > 1;
    }
    try { T.check(test, ref, score, unit); } catch (e) { if (e instanceof T.Problem) e.field = field; throw e; }
    return { score: score, unit: unit, estimated: est };
  }

  function submitEntry() {         // -> true when there is a result to show
    var refs = files[test.id].refs, m = mine();
    keep();
    try {
      // the result first, then the details, in the order the form asks. The limits are the same for every group of a test.
      readEntry(T.pickGroup(test, refs, { sex: A.sex || "m", compare: "all", variant: m.variant, age: 30 }));
      if (!A.sex) throw new T.Problem("sex", "Choose male or female.");
      if (test.needAge || (test.compare.indexOf("age") >= 0 && A.compare === "age")) {
        var age = A.age === "" ? NaN : +A.age;
        if (!isFinite(age)) throw new T.Problem("age", "Enter your age.");
        if (age !== Math.floor(age)) throw new T.Problem("age", "Enter your age in whole years.");
        if (age < 18) throw new T.Problem("age", "These comparisons are for adults 18 and over.");
        if (age > 120) throw new T.Problem("age", "Enter an age from 18 to 120.");
      }
      var kg = A.bodyweight ? E.convert(parseFloat(A.bodyweight.text), A.bodyweight.unit, "kg") : NaN;
      if (test.compare.indexOf("class") >= 0 && A.compare === "class" && isFinite(kg) && !(kg >= 25 && kg <= 350)) throw new T.Problem("bodyweight", "Check your body weight.");
      var ref = T.pickGroup(test, refs, { sex: A.sex, compare: A.compare, variant: m.variant, age: A.age === "" ? NaN : +A.age, bodyweightKg: kg });
      show(ref, readEntry(ref));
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
    if (el.tagName === "INPUT") el.setAttribute("aria-invalid", "true");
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
  seg("reps").id = "rk-reps";
  entry.addEventListener("input", clearError);

  var waiting = "";       // the test whose numbers a submit is waiting for
  function stopWaiting() { waiting = ""; $("rk-submit").removeAttribute("aria-busy"); $("rk-submit").textContent = "See where I rank"; }
  form.addEventListener("submit", function (e) {
    e.preventDefault();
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
    if (submitEntry()) go("results");
  });

  // ---------- results ----------
  function show(ref, got) {
    var score = got.score, est = got.estimated;
    clearTimeout(sayT); $("rk-live").textContent = "";
    shown = { test: test, ref: ref, unit: got.unit, score: score, estimated: est };
    shown.axis = T.axis(test, ref, got.unit, [score]);
    shown.what = T.firstWhatIf(test, ref, shown.axis, score, got.unit);
    fitAxis(); shown.base = shown.axis;      // typing measures the axis from here, so half-typed numbers don't stretch it
    // the answers behind this result: the form may be changed again without being submitted
    shown.from = { units: A.units, sex: A.sex, compare: A.compare, age: A.age, bodyweight: A.bodyweight, height: A.height, entry: Object.assign({}, mine()) };
    shown.now = T.rank(ref, score, got.unit);
    setName($("rk-ask"), test.ask);
    $("rk-what-u").textContent = T.suffix(test, got.unit, shown.what);
    [$("rk-score"), $("rk-what")].forEach(function (el) { el.inputMode = got.unit === "s" || test.kind === "reps" || test.kind === "bpm" ? "numeric" : test.kind === "height" && got.unit === "in" ? "text" : "decimal"; });
    $("rk-score").value = T.show(test, score, got.unit); $("rk-what").value = T.show(test, shown.what, got.unit);
    $("rk-source").textContent = T.sourceLine(ref);
    render();
  }
  function fitAxis() {             // grows to include a typed score; never shrinks while someone is exploring
    var s = shown, a = s.axis;
    if (s.score >= a.lo && s.score <= a.hi && s.what >= a.lo && s.what <= a.hi) return;
    s.axis = T.axis(s.test, s.ref, s.unit, [s.score, s.what]);
  }
  // Fields are as wide as their text. On the card, the score and percentile share one line at any width: both start at
  // the design's 50px and shrink together only when "4:05:00" and "99.9th" wouldn't fit.
  function fit(el) {
    el.style.setProperty("--n", Math.max(2, el.value.length));
    if (el !== $("rk-score")) return;
    var top = $("rk-chart").clientWidth - 34, a = Math.max(2, el.value.length), b = $("rk-rank").textContent.length, gap = 13, size = 50;
    var keys = 2 * results.querySelector(".rk-b").offsetWidth, word = results.querySelector(".rk-pct .rk-k").scrollWidth + 1;
    if (top <= 0) return;
    var wide = function () { return keys + 2 * gap + a * 0.4 * size + 8 + 8 + Math.max(word, b * 0.4 * size); };
    if (wide() > top) gap = 7;
    while (wide() > top && size > 24) size--;
    top = $("rk-score").closest(".rk-top");
    top.style.setProperty("--size", size + "px"); top.style.setProperty("--gap", gap + "px");
  }
  function render() {
    var s = shown, t = s.test, then = T.rank(s.ref, s.what, s.unit), words = T.whatIf(s.ref, s.now, then), pct = T.percentileText(s.now);
    $("rk-unit").textContent = T.unitLabel(t, s.unit) + (s.estimated ? " \u00b7 est. max" : "");
    $("rk-score").setAttribute("aria-label", "My " + t.name.replace("\u2082", "2") + " score, " + $("rk-unit").textContent);
    $("rk-rank").textContent = pct;
    $("rk-cap").innerHTML = (T.caption(t, s.now, s.ref) + (s.now.estimated ? "*" : "")).replace("LAB-TESTED", '<span class="rk-nw">LAB-TESTED</span>');      // our own words only, never what was typed
    $("rk-then").children[0].textContent = words[0]; $("rk-then").children[1].textContent = words[1];
    var est = $("rk-est");
    est.hidden = !s.now.estimated && !s.estimated;
    est.textContent = (s.estimated ? "Max estimated from your set. " : "") + (s.now.estimated ? "* Estimated for this group. See Data & method." : "");
    fit($("rk-score")); fit($("rk-what"));
    // slider: runs the same way as the axis, so a faster time is to the right
    var r = $("rk-range"), a = span(), f = (s.what - a.lo) / (a.hi - a.lo);
    if (a.reversed) f = 1 - f;
    r.min = 0; r.max = 1; r.value = f;
    r.parentNode.style.setProperty("--p", f.toFixed(4));
    r.setAttribute("aria-valuetext", T.full(t, s.what, s.unit) + ", " + words[1]);
    $("rk-chart").setAttribute("aria-label", "Bell curve of " + T.people(t, s.ref) + ". You: " + T.full(t, s.score, s.unit) + ", " + pct + " percentile. What if: " + T.full(t, s.what, s.unit) + ", " + words[1] + ".");
    paintChart();
  }
  // What the slider covers: the chart's scale, minus any part nobody can score (the hill's foot below zero reps).
  function span() { var a = shown.axis, g = T.limits(shown.ref, shown.unit); return { lo: Math.max(a.lo, g[0]), hi: Math.min(a.hi, g[1]), reversed: a.reversed }; }
  function model(withWhat) {
    var s = shown;
    return { ref: s.ref, ax: s.axis, unitToStored: function (v) { return E.convert(v, s.unit, s.ref.unit); }, you: s.score, beat: s.now.worseShare > 0, what: withWhat ? s.what : null, whatText: withWhat ? T.full(s.test, s.what, s.unit) : "" };
  }
  var chart = $("rk-chart");
  function paintChart() { var w = chart.clientWidth; if (w && shown) chart.innerHTML = Chart.svg(Chart.plan(model(true), w)); }
  if (window.ResizeObserver) new ResizeObserver(function () { if (shown) fit($("rk-score")); paintChart(); }).observe(chart);

  // screen readers hear the new rank once the changes stop
  var sayT = 0;
  function say(text) { clearTimeout(sayT); sayT = setTimeout(function () { $("rk-live").textContent = text; }, 600); }

  function setScore(v) {
    if (v === shown.score) return;
    shown.score = v; shown.estimated = false;
    fitAxis(); shown.now = T.rank(shown.ref, v, shown.unit); render(); tell(v);
    say(T.percentileText(shown.now) + " percentile. " + T.caption(shown.test, shown.now, shown.ref).toLowerCase());
    document.dispatchEvent(new CustomEvent("bm:result-changed"));    // auth.js: a saved result is no longer this one
  }
  // An edited score is their answer now, so "Change my details" shows it instead of the number they started from.
  function tell(v) {
    var s = shown, k = s.test.kind, text = T.show(s.test, v, s.unit);
    if (k === "height") A.height = s.from.height = { text: String(v), unit: s.unit };
    else [A.by[s.test.id], s.from.entry].forEach(function (m) {
      if (k === "time") { m.time = { h: s.test.hours && v >= 3600 ? String(Math.floor(v / 3600)) : "", m: String(Math.floor((s.test.hours ? v % 3600 : v) / 60)), s: ("0" + Math.round(v % 60)).slice(-2) }; return; }
      if (k === "lift") m.mode = "max";
      if (k === "ffmi") m.variant = "known";
      m.value = { text: text, unit: s.unit };
    });
  }
  function setWhat(v) {
    if (v === shown.what) return;
    shown.what = v; fitAxis(); render();
    var w = T.whatIf(shown.ref, shown.now, T.rank(shown.ref, v, shown.unit)); say(T.full(shown.test, v, shown.unit) + ": " + w.join("") + ".");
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
    function start() { var s = shown; before = { v: get(), est: s.estimated, entry: Object.assign({}, A.by[s.test.id]), kept: Object.assign({}, s.from.entry), height: A.height }; }
    function tidy() {
      var s = shown;
      if (!isFinite(value()) && before && get() !== before.v) {
        s.axis = s.base; set(before.v);
        if (get === getScore) { s.estimated = before.est; A.by[s.test.id] = before.entry; s.from.entry = before.kept; A.height = s.from.height = before.height; }
      }
      el.removeAttribute("aria-invalid"); el.value = T.show(s.test, get(), s.unit); render(); start();
    }
    el.addEventListener("focus", function () { start(); setTimeout(function () { if (document.activeElement === el) el.select(); }, 0); });
    el.addEventListener("input", function () { fit(el); var v = value(); el.setAttribute("aria-invalid", isFinite(v) ? "false" : "true"); if (isFinite(v) && T.show(shown.test, get(), shown.unit) !== T.show(shown.test, v, shown.unit)) { shown.axis = shown.base; set(v); } else render(); if (!isFinite(v)) why(); });
    function why() {               // too big, or not a number: say what fits, in place of the line that no longer applies
      var s = shown, text = el.value.trim(), n = T.read(s.test, text, s.unit), g = T.limits(s.ref, s.unit);
      if (!text || n < g[0]) return;                       // probably still typing
      var msg = n >= g[0] && n <= g[1] ? "Whole numbers only" : "Enter " + T.rangeText(s.test, s.ref, s.unit);
      if (get === getScore) $("rk-cap").textContent = msg.toUpperCase();
      else { $("rk-then").children[0].textContent = msg; $("rk-then").children[1].textContent = ""; }
      say(msg + ".");
    }
    el.addEventListener("blur", tidy);
    el.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); if (matchMedia("(pointer: coarse)").matches) el.blur(); else { tidy(); el.select(); } }     // a phone also puts its keyboard away
      else if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); step(el, get, set, e.key === "ArrowUp" ? 1 : -1); start(); }
    });
  }
  function step(el, get, set, dir) { set(T.bump(shown.test, shown.ref, get(), shown.unit, dir)); el.value = T.show(shown.test, get(), shown.unit); fit(el); }
  function getScore() { return shown.score; }
  function getWhat() { return shown.what; }
  function setWhatField(v) { setWhat(v); $("rk-what-u").textContent = T.suffix(shown.test, shown.unit, v); }
  numberField($("rk-score"), getScore, setScore);
  numberField($("rk-what"), getWhat, setWhatField);

  // - and + beside the score: a tap is one step, holding keeps going
  results.querySelectorAll(".rk-b").forEach(function (b) {
    var dir = +b.dataset.dir, timer = 0, held = false;
    function tick() { step($("rk-score"), getScore, setScore, dir); }
    function stop() { clearTimeout(timer); clearInterval(timer); timer = 0; }
    b.addEventListener("pointerdown", function (e) { if (e.button) return; held = true; tick(); stop(); timer = setTimeout(function () { timer = setInterval(tick, 90); }, 420); });
    ["pointerup", "pointerleave", "pointercancel", "blur"].forEach(function (ev) { b.addEventListener(ev, stop); });
    b.addEventListener("click", function () { if (held) { held = false; return; } tick(); });      // keyboard and assistive tech
    b.addEventListener("contextmenu", function (e) { e.preventDefault(); });
  });

  // the slider moves in the test's own steps
  var range = $("rk-range");
  function snap(v) {
    var s = shown, st = T.stepOf(s.test, s.unit), g = T.limits(s.ref, s.unit), lo = Math.max(g[0], s.axis.lo), hi = Math.min(g[1], s.axis.hi);
    return T.round(Math.max(Math.ceil(lo / st - 1e-6) * st, Math.min(Math.floor(hi / st + 1e-6) * st, Math.round(v / st) * st)), 4);
  }
  function slideTo(v) { setWhatField(snap(v)); $("rk-what").value = T.show(shown.test, shown.what, shown.unit); fit($("rk-what")); render(); }
  range.addEventListener("input", function () { var a = span(), f = +range.value; slideTo(a.lo + (a.reversed ? 1 - f : f) * (a.hi - a.lo)); });
  range.addEventListener("keydown", function (e) {
    var a = span(), st = T.stepOf(shown.test, shown.unit) * (a.reversed ? -1 : 1);
    var by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 5, PageDown: -5 }[e.key];
    if (by) { e.preventDefault(); slideTo(Math.max(a.lo, Math.min(a.hi, shown.what + by * st))); }
    else if (e.key === "Home" || e.key === "End") { e.preventDefault(); slideTo((e.key === "End") !== !!a.reversed ? a.hi : a.lo); }
  });
  $("rk-change").addEventListener("click", function () { if (leaving) return; if ((history.state || {}).rkDepth > 1) leave(1); else go("entry"); });

  // ---------- Data & method ----------
  var sheet = $("rk-sheet"), sheetBody = sheet.querySelector(".rk-sheet-body");
  function el(tag, text, cls) { var n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; }
  function part(title, nodes) { var s = el("section"); s.appendChild(el("h3", title)); nodes.forEach(function (n) { if (n) s.appendChild(typeof n === "string" ? el("p", n) : n); }); sheetBody.appendChild(s); }
  function facts(rows) { var d = el("dl"); rows.forEach(function (r) { if (r[1] && !/^(Not relevant|Not stated by the source|None|Cannot be checked|As combined grip)\.$/.test(r[1])) { d.appendChild(el("dt", r[0])); d.appendChild(el("dd", r[1])); } }); return d; }
  function openMethod() {
    var s = shown, d = s.ref.d, doc = files[s.test.id].doc, p = doc.protocols.filter(function (x) { return x.protocol_id === d.protocol_id; })[0];
    sheetBody.textContent = "";
    var better = d.direction === "lower_better" ? "slower than you" : d.direction === "neutral" ? "below your number" : "with a lower result than you";
    var how = [
      "Your percentile is the share of this group " + better + ". " + (s.ref.kind === "count" || s.ref.resolution ? "People who tied with you are not counted as beaten." : /^oplusa_/.test(d.cohort_id) ? "Many lifters share the same round weights, so half of the people tied with you count as beaten." : ""),
      { direct: "At your score, it\u2019s read straight from the group\u2019s results.", interpolated: "At your score, it\u2019s read between the percentiles the source published.",
        tail_model_within_data: "Your score is near the edge of the group, where there are few results. A smooth tail fitted to the group\u2019s own results fills the gaps.",
        extrapolated: "Your score is past what the source reported, so the rank is an estimate from a fitted tail." }[s.now.method] || "The rank is an estimate from a curve fitted to the published numbers.",
      s.now.proxy ? "* " + d.proxy_reason : s.now.estimated ? "* " + String(d.footnote || "").replace(/^\*\s*/, "") : "",
      s.test.kind === "lift" ? "If you enter a set, we estimate your one-rep max with the Brzycki formula: weight \u00d7 36 \u00f7 (37 \u2212 reps). It\u2019s the same one our 1-Rep Max calculator uses." : "",
      s.test.kind === "ffmi" ? "FFMI is fat-free mass in kilograms divided by height in meters squared. It isn\u2019t adjusted for height." : "",
      "The curve is a smooth bell fitted to the same group, so its shape is simplified. Your rank always comes from the real numbers."
    ];
    part("Who you\u2019re compared with", [d.group_label + ".", facts([["People", d.n ? d.n.toLocaleString("en-US") : "Not stated by the source"], [/report$/.test(d.years) ? "Published" : "Years", T.years(s.ref).replace(/^undated$/, "Undated")], ["Country", d.country === "mixed" ? "Mixed" : d.country], ["Good to know", T.about(s.ref)]])]);
    part("How to do the test", [p.protocol_id === "mcaft_step_test_estimate" ? STEP_TEST : p.user_instruction, facts([["Setup", p.setup], ["Movement", p.range_of_motion], ["Equipment", p.equipment], ["Doesn\u2019t count", p.invalid_if]])]);
    part("How your rank is worked out", how);
    part(d.source_ids.length > 1 ? "Sources" : "Source", d.source_ids.map(function (id) {
      var src = doc.sources.filter(function (x) { return x.source_id === id; })[0], box = el("div", "", "rk-source"), url = /^https:\/\/[^\s]+/.exec(src.url_or_doi || "");
      // one package record covers both grip and body scans, and links to the grip file
      if ((s.test.kind === "ffmi" || s.test.id === "lean_body_mass") && /^NHANES/.test(id)) url = ["https://wwwn.cdc.gov/nchs/nhanes/"];
      var a = el(url ? "a" : "strong", src.title);
      if (url) { a.href = url[0]; a.target = "_blank"; a.rel = "noopener"; }
      box.appendChild(a);
      if (src.attribution) box.appendChild(el("p", src.attribution));
      return box;
    }));
    sheetBody.appendChild(el("p", "For information only, not medical advice. Reference data " + doc.version + ".", "rk-fine"));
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
    text("bodymath", W / 2 - half, 128, 92, "#1d1b2e", "left", "#bcb2f6"); text(".io", W / 2 + half, 128, 92, "#6f7090", "right", "#bcb2f6");
    text(s.test.name.replace("\u2082", "2"), W / 2, 262, 104, "#1d1b2e", "center", "#bcb2f6", 3);
    var line = T.groupLine(s.ref), size = 52;
    g.font = font(size); while (g.measureText(line).width > W - 90 && size > 34) g.font = font(--size);
    text(line, W / 2, 330, size, "#4d5170");
    var cx = 48, cy = 388, cw = W - 96, ch = 800;
    box(cx, cy + 16, cw, ch, 42, "#8c80dc"); box(cx, cy, cw, ch, 42, "#1d1b2e");
    text((T.unitLabel(s.test, s.unit) + (s.estimated ? " \u00b7 est. max" : "")).toUpperCase(), cx + 50, cy + 88, 50, "#d9d5ee", "left", "", 3);
    text("PERCENTILE", cx + cw - 50, cy + 88, 50, "#d9d5ee", "right", "", 3);
    text(T.show(s.test, s.score, s.unit), cx + 50, cy + 222, 156, "#ffffff", "left", "#8077c4");
    text(T.percentileText(s.now), cx + cw - 56, cy + 222, 156, "#83e5f6", "right", "#59598a");
    if ("letterSpacing" in g) g.letterSpacing = "0px";
    var zoom = 2.75;
    g.save(); g.translate(cx, cy + 248); g.scale(zoom, zoom); Chart.paint(g, Chart.plan(model(false), cw / zoom), font); g.restore();
    line = T.caption(s.test, s.now, s.ref, true) + (s.now.estimated ? "*" : ""); size = 46;
    if ("letterSpacing" in g) g.letterSpacing = "1.5px";
    var room = cw - 2 * 25.3 * zoom, rows = [line]; g.font = font(size);
    while (g.measureText(line).width > room && size > 40) g.font = font(--size);
    if (g.measureText(line).width > room) {        // two even rows read better than one tiny one
      var words = line.split(" "), wide = function (n) { return Math.max(g.measureText(words.slice(0, n).join(" ")).width, g.measureText(words.slice(n).join(" ")).width); }, cut = 1;
      size = 44; g.font = font(size);
      for (var n = 2; n < words.length; n++) if (wide(n) < wide(cut)) cut = n;
      rows = [words.slice(0, cut).join(" "), words.slice(cut).join(" ")];
    }
    rows.forEach(function (row, i) { text(row, cx + 25.3 * zoom, cy + 730 + (i - (rows.length - 1) / 2) * 44, size, "#83e5f6", "left", "", 1.5); });
    line = T.sourceLine(s.ref) + (s.now.estimated ? " \u00b7 * estimated" : ""); size = 44;
    if ("letterSpacing" in g) g.letterSpacing = "0px";
    g.font = font(size); while (g.measureText(line).width > 610 && size > 28) g.font = font(--size);      // clear of the words on the right
    text(line, cx + 10, 1290, size, "#4d5170", "left");
    text("Where do you rank?", W - 58, 1290, 44, "#51428c", "right");
    return c;
  }
  function shareText() { var s = shown; return "My " + s.test.name.replace("\u2082", "2") + ": " + T.full(s.test, s.score, s.unit) + (s.estimated ? " (estimated max)" : "") + ", " + T.percentileText(s.now) + " percentile. " + T.groupLine(s.ref) + "."; }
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
      var inputs = { test: s.test.id, units: f.units, sex: f.sex, compare: f.compare, score: s.score, score_unit: s.unit, estimated: s.estimated };
      var more = { variant: m.variant, mode: s.test.kind === "lift" ? m.mode : "", reps: s.test.kind === "lift" && m.mode === "set" ? m.reps : "", value: q(m.value), time: m.time ? [m.time.h, m.time.m, m.time.s].join(":") : "",
        age: s.ref.d.group.age_min !== null && (s.test.needAge || f.compare === "age") ? f.age : "", body_weight: s.ref.d.group.bodyweight_class ? q(f.bodyweight) : "", height: s.test.kind === "height" || m.variant === "work" ? q(f.height) : "" };
      Object.keys(more).forEach(function (k) { if (more[k]) inputs[k] = more[k]; });
      return { inputs: inputs, results: { r_test: s.test.name, r_score: T.full(s.test, s.score, s.unit) + (s.estimated ? " (est. max)" : ""), r_percentile: T.percentileText(s.now), r_group: T.groupLine(s.ref), r_source: T.sourceLine(s.ref), r_ref: s.ref.id } };
    },
    // Back from signing in: put everything back as it was. auth.js submits the form once this resolves.
    resume: function (i) {
      var q = function (t) { var p = String(t || "").split(" "); return p.length === 2 ? { text: p[0], unit: p[1] } : null; };
      if (!T.BY_ID[i.test]) return Promise.reject(new Error("no test"));
      test = T.BY_ID[i.test]; picked.cat = test.cat; picked.by[test.cat] = test.id;
      A.units = i.units === "metric" ? "metric" : "imperial"; A.sex = i.sex || ""; A.compare = i.compare || "all"; A.age = i.age || "";
      if (i.body_weight) A.bodyweight = q(i.body_weight);
      if (i.height) A.height = q(i.height);
      var m = mine(), t = String(i.time || "").split(":");
      m.variant = i.variant || m.variant; m.mode = i.mode || "max"; m.reps = i.reps || ""; m.value = q(i.value);
      if (t.length === 3) m.time = { h: t[0], m: t[1], s: t[2] };
      return load(test.id).then(function () { go("entry"); });
    }
  };
  var save = $("rk-save");
  save.addEventListener("click", function () {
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
  // Only blanks are filled, and only from their own saved results and weigh-ins.
  var asked = false;
  function prefill() {
    var a = window.BMAuth;
    if (asked || !a || !a.enabled || !a.user()) return;
    asked = true;
    a.client().then(function (c) {
      return Promise.all([
        c.from("saved_results").select("calculator,inputs,calculated_at").order("calculated_at", { ascending: false }).limit(40),
        c.from("weight_log").select("weight,unit,logged_on").order("logged_on", { ascending: false }).limit(1)
      ]);
    }).then(function (got) {
      if (view === "entry") keep();
      var log = !got[1].error && got[1].data && got[1].data[0], rows = !got[0].error && got[0].data || [];
      if (!A.bodyweight && log && log.weight > 0) A.bodyweight = { text: String(+log.weight), unit: log.unit === "kg" ? "kg" : "lb" };
      rows.forEach(function (r) {
        var i = r.inputs || {}, metric = i.units === "metric";
        if (!A.sex && (i.sex === "m" || i.sex === "f")) A.sex = i.sex;
        // `age` is years only in these two; elsewhere it is a scoring factor
        if (A.age === "" && (r.calculator === "vo2_max" || r.calculator === "rank") && +i.age >= 18 && +i.age <= 120) A.age = String(Math.floor(+i.age));
        var bw = r.calculator === "one_rep_max" || r.calculator === "rank" ? 0 : +(i.bw || i.weight);
        if (!A.bodyweight && bw > 0) A.bodyweight = { text: String(bw), unit: metric ? "kg" : "lb" };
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

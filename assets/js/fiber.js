// Fiber Calculator page (/fiber-calculator/): the form, the results and the mode switch.
// The math lives in fiber-math.js (window.BloomFiber) and the High Fiber Foods list in fiber-foods.js.
//
// Privacy: everything typed here stays in this page's memory, and nothing is saved or sent anywhere unless the
// visitor taps Save on a result (auth.js, through window.BMSaveSource below). analytics.js never sees the inputs: #form and #results are kept
// out of autocapture and this page isn't in its calculator list, so no calculator events are sent.
(function () {
  var B = window.Bloom, F = window.BloomFiber;
  if (!B || !F) return;
  var $ = function (id) { return document.getElementById(id); };
  var form = $("form"), results = $("results");
  // Nothing typed is kept, so Back and Forward open a fresh form: start at it. Left to itself the browser jumps to
  // where the page was scrolled, which is the middle of the food list, a moment after the page has slid in.
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";

  // ---- small helpers ----
  function text(id) { var el = $(id); return el ? el.value.trim() : ""; }
  function parse(s) { return s === "" ? NaN : Number(s); }                       // "" -> NaN; "2500.4" -> 2500.4
  function trim1(v) { return String(Math.round(v * 10) / 10); }                    // 81.646 -> "81.6", 180.0 -> "180"

  // Anything that changes an input makes the last answer stale: hide it and any error.
  function stale() {
    if (!results.hidden) results.hidden = true;
    B.error(form, "");
    B.$$("[aria-invalid]", form).forEach(function (el) { el.removeAttribute("aria-invalid"); });
    // A hidden error box still names the field in aria-describedby, and screen readers would read it: unlink it.
    B.$$("[aria-describedby~=fb-error]", form).forEach(function (el) {
      var d = el.getAttribute("aria-describedby").replace(/\s*\bfb-error\b/, "").trim();
      if (d) el.setAttribute("aria-describedby", d); else el.removeAttribute("aria-describedby");
    });
  }
  form.addEventListener("input", stale);
  form.addEventListener("change", stale);

  // ---- choice groups with nothing picked to start (sex, activity) ----
  // The site's seg() always starts with a choice made; these must be picked on purpose, so they get their own.
  function picker(id) {
    var group = $(id), buttons = B.$$("button", group);
    function set(v) {
      buttons.forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.value === v ? "true" : "false"); });
      group.dataset.value = v || "";
    }
    buttons.forEach(function (b) { b.addEventListener("click", function () { set(b.dataset.value); stale(); }); });
    set("");
    return { get: function () { return group.dataset.value || ""; }, set: set };
  }
  var sex = picker("sex");

  // ---- activity: Tiny's Trail (tiny-trail.js) ----
  // Four levels in order; the trail only reports a position (0-3), and the multiplier still comes from
  // BloomFiber.ACTIVITY. Tiny starts on Light, so a level is always chosen.
  var LEVELS = ["sedentary", "light", "moderate", "very"], act = "light";
  var activity = { get: function () { return act; } };
  if (window.BloomTinyTrail) window.BloomTinyTrail.mount($("activity-trail"), {
    index: 1, labelId: "act-l", groupId: "activity",
    onChange: function (i) { act = LEVELS[i]; stale(); }
  });

  // ---- mode: Enter calories / Estimate ----
  var mode = B.seg("mode", function (m) {
    B.$$("[data-mode]").forEach(function (el) { el.hidden = el.dataset.mode !== m; });
    stale();
  });

  // ---- height: one "- 5'9" +" stepper, 1 in (or 1 cm) a step ----
  // It starts at the average adult height for the sex picked (CDC: men about 5'9", women about 5'4") and follows
  // a change of sex until the user moves it. Height is always a whole number of inches or centimeters.
  var AVG = { imperial: { male: 69, female: 64, "": 67 }, metric: { male: 175, female: 162, "": 170 } };
  var LIMIT = { imperial: [32, 108], metric: [80, 275] };          // about 2'8" to 9'0": the same bounds in both
  var hEl = $("height"), hu = "imperial", hv = AVG.imperial[""], hTouched = false;
  function showH() {
    var t;
    if (hu === "metric") { hEl.textContent = hv + " cm"; t = hv + " centimeters"; }
    else {
      var ft = Math.floor(hv / 12), inch = hv % 12;
      hEl.textContent = ft + "'" + inch + '"';
      t = ft + (ft === 1 ? " foot " : " feet ") + inch + (inch === 1 ? " inch" : " inches");
    }
    hEl.setAttribute("aria-valuenow", hv);
    hEl.setAttribute("aria-valuetext", t);
    hEl.setAttribute("aria-valuemin", LIMIT[hu][0]);
    hEl.setAttribute("aria-valuemax", LIMIT[hu][1]);
  }
  function stepH(dir) {
    var v = Math.min(LIMIT[hu][1], Math.max(LIMIT[hu][0], hv + dir));
    hTouched = true;
    if (v !== hv) { hv = v; showH(); stale(); }
  }
  function heightCm() { return hu === "metric" ? hv : F.ftInToCm(0, hv); }
  // the buttons work like the site's steppers (calc.js): a tap moves one step, holding keeps going, scrolling does nothing
  B.$$(".fb-hb").forEach(function (b) {
    var dir = +b.dataset.dir, timer = null, held = false;
    function stop() { clearTimeout(timer); clearInterval(timer); timer = null; }
    b.addEventListener("pointerdown", function (e) {
      if (e.button) return;
      stop(); held = e.pointerType !== "touch"; if (held) stepH(dir);
      timer = setTimeout(function () { held = true; stepH(dir); timer = setInterval(function () { stepH(dir); }, 90); }, 420);
    });
    ["pointerup", "pointerleave", "pointercancel", "blur"].forEach(function (ev) { b.addEventListener(ev, stop); });
    b.addEventListener("click", function (e) { if (held && e.detail) { held = false; return; } stepH(dir); });   // no detail: a key or assistive tech, which had no press to count
    b.addEventListener("contextmenu", function (e) { e.preventDefault(); });                      // a long press isn't a menu
  });
  hEl.addEventListener("keydown", function (e) {
    var d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 3, PageDown: -3 }[e.key];
    if (!d) return;
    e.preventDefault(); stepH(d);
  });
  // picking a sex moves an untouched height to that sex's average
  B.$$("button", $("sex")).forEach(function (b) {
    b.addEventListener("click", function () { if (!hTouched) { hv = AVG[hu][sex.get()]; showH(); } });
  });
  showH();

  // ---- units (Imperial / Metric): weight converted at full precision, height to the nearest inch or cm ----
  // Weight remembers its exact metric value and the text last shown for it, so switching back and forth reuses
  // the exact value (180 lb -> 81.6 kg -> 180 lb); once the shown text is edited, the edit wins.
  var weightIn = $("weight"), w = null, curUnits = null;    // w: {kg, shown, u}: u is the units shown
  function weightKg(u) {
    var s = weightIn.value.trim();
    if (s === "") return NaN;
    if (w && w.u === u && s === w.shown) return w.kg;
    var v = parse(s);
    return u === "metric" ? v : F.lbToKg(v);
  }
  function showWeight(kg, u) {
    if (!isFinite(kg)) { w = null; return; }
    var shown = trim1(u === "metric" ? kg : F.kgToLb(kg));
    weightIn.value = shown; w = { kg: kg, shown: shown, u: u };
  }
  var units = B.unitSystem(function (u) {
    if (curUnits && curUnits !== u) {
      var kg = weightKg(curUnits);
      if (weightIn.value.trim() !== "" && isFinite(kg)) showWeight(kg, u);   // anything half-typed is left to fix
      var cm = heightCm();
      hu = u;
      hv = hTouched ? Math.round(u === "metric" ? cm : cm / 2.54) : AVG[u][sex.get()];
      hv = Math.min(LIMIT[u][1], Math.max(LIMIT[u][0], hv));
      showH();
    }
    curUnits = u;
    stale();
  });

  // ---- validation (only the mode in use) ----
  // Each check returns [message, id of the field to mark] or null. These are input checks, not health cutoffs.
  function checkCalories() {
    var s = text("kcal"), v = parse(s);
    if (s === "" || !isFinite(v)) return ["Please enter your average daily calories.", "kcal"];
    if (!F.isKcal(v)) return ["Enter a whole number of calories from 1 to 99,999.", "kcal"];
    return { kcal: v };
  }
  function checkEstimate() {
    var u = units(), metric = u === "metric";
    if (!sex.get()) return ["Choose your sex.", "sex"];
    var a = parse(text("age"));
    if (!isFinite(a)) return ["Please enter your age.", "age"];
    if (!Number.isInteger(a)) return ["Enter your age in whole years.", "age"];
    if (a < 19 || a > 120) return ["Enter an age from 19 to 120. This calculator is for adults.", "age"];
    var kg = weightKg(u);
    if (!isFinite(kg)) return ["Please enter your weight.", "weight"];
    if (kg < 20 || kg > 500) return [metric ? "Enter a weight from 20 to 500 kg." : "Enter a weight from 44.1 to 1,102.3 lb.", "weight"];
    var cm = heightCm();                                     // always set, and always within the bounds above
    var act = activity.get();
    if (!act) return ["Choose your activity level.", "activity"];
    var kcal;
    try { kcal = F.maintenance({ sex: sex.get(), age: a, kg: kg, cm: cm, factor: F.ACTIVITY[act] }); }
    catch (e) { return ["Please check your measurements.", "weight"]; }
    if (!F.isKcal(kcal)) return ["Please check your measurements.", "weight"];
    return { kcal: kcal, act: act };
  }

  function fail(msg, id) {
    B.error(form, msg, id);
    var el = $(id), box = form.querySelector(".form-error.at-button");
    if (box && !box.id) box.id = "fb-error";
    if (el) {
      el.setAttribute("aria-invalid", "true");
      if (box) el.setAttribute("aria-describedby", ((el.getAttribute("aria-describedby") || "").replace(/\s*fb-error/, "") + " fb-error").trim());
      // Focus stays where it is (on Calculate), as on Protein and TDEE: the message sits by the button and is
      // announced (role=alert), and the field is marked invalid. Moving focus could land on a field off-screen.
    }
  }

  // ---- results ----
  var ACT_NAME = { sedentary: "sedentary", light: "lightly active", moderate: "moderately active", very: "very active" };
  function render(kcal, est) {
    var p = F.fiberPlan(kcal);
    var g = function (n) { return B.fmt(n); };          // 1,400 at the very top of the range, like the calories
    var cal = function (n) { return B.fmt(n) + (n === 1 ? "\u00a0calorie" : "\u00a0calories"); };
    $("r-target").textContent = g(p.target);
    // The line under the target says where it comes from: 14 g per 1,000 calories, or the 25 g adult minimum when
    // that is higher. (Non-breaking spaces keep each number with its unit.) At the minimum there is no range to show:
    // what is left of it above 25 g is 1 to 3 g wide, which nobody can eat to.
    var min = p.targetFloored;
    $("r-target-s").textContent = min ? "At least " + g(p.low) + "\u00a0g/day" : "14\u00a0g per 1,000\u00a0calories";
    $("r-range-stat").hidden = min;
    // "30–40": a <wbr> after the dash lets a very long range ("1,200–1,600") wrap on a narrow phone without adding
    // an invisible character to copied text. The count-up animates each text node on its own.
    var range = $("r-range");
    range.textContent = g(p.low) + "\u2013";
    range.appendChild(document.createElement("wbr"));
    range.appendChild(document.createTextNode(g(p.high)));

    // Optimal range graphic: the range fills the middle 60% of the track, so both ends and a marker sitting
    // exactly on either end stay clear of the panel's edges. The marker sits at (target - low) / (high - low).
    var gauge = $("gauge");
    gauge.hidden = min;
    if (!min) {
      var PAD = 20, at = function (f) { return PAD + f * (100 - 2 * PAD); };
      $("g-pin").style.left = at(p.position) + "%";
      $("g-pin-t").textContent = g(p.target) + "g";
      $("g-min").style.left = at(0) + "%"; $("g-min").textContent = g(p.low) + "g";
      $("g-max").style.left = at(1) + "%"; $("g-max").textContent = g(p.high) + "g";
    }

    var floor = $("r-floor"), high = $("r-high");
    floor.hidden = !p.floored;
    if (p.floored) floor.textContent = min
      ? "At " + cal(kcal) + ", 14\u00a0g per 1,000\u00a0calories comes to less than 25\u00a0g. Adults should get at least 25\u00a0g of fiber a day from foods (WHO), so your target is that minimum."
      : "At " + cal(kcal) + ", 12\u00a0g per 1,000\u00a0calories comes to less than 25\u00a0g, so the low end of your range is raised to 25\u00a0g: the adult minimum for fiber from foods (WHO).";
    high.hidden = !p.aboveEvidence;
    if (p.aboveEvidence) high.textContent = "Your target is above 40\u00a0g a day. There\u2019s less research on intakes this high, so treat it as a planning number, not a proven best amount.";
    var basis = $("r-basis");
    if (est) {                                             // the equation's name never splits at its dash
      basis.textContent = "Based on an estimated current intake of " + B.fmt(kcal) + "\u00a0calories a day (";
      var name = document.createElement("span");
      name.className = "fb-nw"; name.textContent = "Mifflin\u2013St\u00a0Jeor";
      basis.appendChild(name);
      basis.appendChild(document.createTextNode(", " + ACT_NAME[est] + "). If you think you\u2019re eating more or less than this, switch to Enter calories and put in your own number."));
    } else basis.textContent = "Based on " + cal(kcal) + " a day.";
    B.show(results);
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    B.error(form, "");
    var r = mode() === "estimate" ? checkEstimate() : checkCalories();
    if (Array.isArray(r)) { results.hidden = true; fail(r[0], r[1]); return; }
    render(r.kcal, r.act || null);
    last = taken(r);
  });

  // ---- Save to profile (auth.js draws the card under the result) ----
  // This page's sex, height and activity aren't plain form fields, so it hands over its own calculation, fixed when the
  // result is drawn, and refills itself after a sign-in that left the page.
  var last = null;
  function taken(r) {
    var p = F.fiberPlan(r.kcal), i = { mode: mode(), kcal: r.kcal }, o = { r_target: B.fmt(p.target) };
    if (r.act) { i.sex = sex.get(); i.age = parse(text("age")); i.units = units(); i.weight = parse(text("weight")); i.height = hv; i.activity = r.act; }
    if (!p.targetFloored) o.r_range = B.fmt(p.low) + "\u2013" + B.fmt(p.high);
    return { inputs: i, results: o };
  }
  window.BMSaveSource = {
    snapshot: function () { return { inputs: Object.assign({}, last && last.inputs), results: Object.assign({}, last && last.results) }; },
    resume: function (i) {
      function press(group, v) { var b = B.$$("button", group).filter(function (x) { return x.dataset.value === String(v); })[0]; if (b) b.click(); }
      press(form.querySelector('[data-name="mode"]'), i.mode);
      if (i.mode !== "estimate") $("kcal").value = i.kcal;
      else {
        press(form.querySelector('[data-name="units"]'), i.units);
        press($("sex"), i.sex);
        $("age").value = i.age; $("weight").value = i.weight; w = null;
        if (isFinite(i.height)) { hv = Math.min(LIMIT[hu][1], Math.max(LIMIT[hu][0], Math.round(i.height))); hTouched = true; showH(); }
        var step = $("activity") && $("activity").querySelectorAll("button")[LEVELS.indexOf(i.activity)];
        if (step) step.click();
      }
      return Promise.resolve();
    }
  };

  // ---- "How I work this out": open that FAQ answer and go to it, without touching the URL ----
  var reduceMotion = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  function openMethod() { var d = $("faq-how"); if (d) d.open = true; return d; }
  $("r-method").addEventListener("click", function (e) {
    var d = openMethod();
    if (!d) return;
    e.preventDefault();
    var q = d.querySelector("summary");
    q.focus({ preventScroll: true });
    q.scrollIntoView({ block: "start", behavior: reduceMotion ? "auto" : "smooth" });
  });
  if (location.hash === "#faq-how") openMethod();      // a shared link to the answer still opens it
})();

// Fiber Calculator page (/fiber-calculator/): the form, the results and the mode switch.
// The math lives in fiber-math.js (window.BloomFiber) and the food table in fiber-foods.js.
//
// Privacy: everything typed here stays in this page's memory. Nothing is saved (no localStorage, cookies or
// URL changes) and nothing is sent anywhere. analytics.js never sees the inputs: #form and #results are kept
// out of autocapture and this page isn't in its calculator list, so no calculator events are sent.
(function () {
  var B = window.Bloom, F = window.BloomFiber;
  if (!B || !F) return;
  var $ = function (id) { return document.getElementById(id); };
  var form = $("form"), results = $("results");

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
  var sex = picker("sex"), activity = picker("activity");

  // ---- mode: Enter calories / Estimate ----
  var mode = B.seg("mode", function (m) {
    B.$$("[data-mode]").forEach(function (el) { el.hidden = el.dataset.mode !== m; });
    stale();
  });

  // ---- units, with measurements converted at full precision ----
  // Each measurement remembers its exact metric value and the text last shown for it. Switching units back and
  // forth reuses the exact value (180 lb -> 81.6 kg -> 180 lb), but once the shown text is edited, the edit wins.
  var weightIn = $("weight"), ftIn = $("height-ft"), inIn = $("height-in"), cmIn = $("height-cm");
  var w = null, h = null, curUnits = null;      // w: {kg, shown, u}; h: {cm, ft, inch, cmShown, u}: u is the units shown
  function weightKg(u) {
    var s = weightIn.value.trim();
    if (s === "") return NaN;
    if (w && w.u === u && s === w.shown) return w.kg;
    var v = parse(s);
    return u === "metric" ? v : F.lbToKg(v);
  }
  function heightCm(u) {
    if (u === "metric") {
      var c = cmIn.value.trim();
      if (c === "") return NaN;
      return h && h.u === u && c === h.cmShown ? h.cm : parse(c);
    }
    var ft = ftIn.value.trim(), inch = inIn.value.trim();
    if (ft === "") return NaN;
    if (h && h.u === u && ft === h.ft && inch === h.inch) return h.cm;
    return F.ftInToCm(parse(ft), inch === "" ? 0 : parse(inch));
  }
  function showWeight(kg, u) {
    if (!isFinite(kg)) { w = null; return; }
    var shown = trim1(u === "metric" ? kg : F.kgToLb(kg));
    weightIn.value = shown; w = { kg: kg, shown: shown, u: u };
  }
  function showHeight(cm, u) {
    if (!isFinite(cm)) { h = null; return; }
    var t = F.cmToFtIn(cm), ft = t.ft, inch = Math.round(t.inches * 10) / 10;
    if (inch >= 12) { ft += 1; inch = 0; }
    h = { cm: cm, ft: String(ft), inch: trim1(inch), cmShown: trim1(cm), u: u };
    if (u === "metric") cmIn.value = h.cmShown; else { ftIn.value = h.ft; inIn.value = h.inch; }
  }
  var units = B.unitSystem(function (u) {
    if (curUnits && curUnits !== u) {
      var kg = weightKg(curUnits), cm = heightCm(curUnits);
      // Only convert what parses; anything half-typed is left for the user to fix.
      if (weightIn.value.trim() !== "" && isFinite(kg)) showWeight(kg, u);
      if (isFinite(cm)) {
        showHeight(cm, u);
        if (u === "metric") { ftIn.value = ""; inIn.value = ""; } else cmIn.value = "";
      }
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
    var cm;
    if (metric) {
      cm = heightCm(u);
      if (!isFinite(cm)) return ["Please enter your height.", "height-cm"];
    } else {
      var ft = parse(text("height-ft")), inS = text("height-in"), inch = inS === "" ? 0 : parse(inS);
      if (text("height-ft") === "" || !isFinite(ft)) return ["Please enter your height in feet and inches.", "height-ft"];
      if (!Number.isInteger(ft) || ft < 0) return ["Enter whole feet, then the rest in inches.", "height-ft"];
      if (!isFinite(inch) || inch < 0 || inch >= 12) return ["Inches should be at least 0 and under 12.", "height-in"];
      cm = heightCm(u);
    }
    if (!(cm >= 80 && cm <= 275)) return [metric ? "Enter a height from 80 to 275 cm." : "Enter a height from 2 ft 7.5 in to 9 ft 0.2 in.", metric ? "height-cm" : "height-ft"];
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
    // that is higher. (Non-breaking spaces keep each number with its unit.)
    $("r-target-s").textContent = p.collapsed ? "At least " + g(p.low) + "\u00a0g/day"
      : p.targetFloored ? "The adult minimum (WHO)" : "14\u00a0g per 1,000\u00a0calories";
    $("r-range-stat").hidden = p.collapsed;
    // "30–40": a <wbr> after the dash lets a very long range ("1,200–1,600") wrap on a narrow phone without adding
    // an invisible character to copied text. The count-up animates each text node on its own.
    var range = $("r-range");
    range.textContent = g(p.low) + "\u2013";
    range.appendChild(document.createElement("wbr"));
    range.appendChild(document.createTextNode(g(p.high)));
    $("r-cal").textContent = B.fmt(kcal);
    $("r-cal-k").textContent = est ? "Maintenance" : "Calories used";
    $("r-cal-s").textContent = est ? "An estimate, not a target" : "Your average day";

    // Planning range graphic: the range fills the middle 60% of the track, so both ends and a marker sitting
    // exactly on either end stay clear of the panel's edges. The marker sits at (target - low) / (high - low).
    var gauge = $("gauge");
    gauge.hidden = p.collapsed;
    if (!p.collapsed) {
      var PAD = 20, at = function (f) { return PAD + f * (100 - 2 * PAD); };
      $("g-pin").style.left = at(p.position) + "%";
      $("g-pin-t").textContent = g(p.target) + "g";
      $("g-min").style.left = at(0) + "%"; $("g-min").textContent = g(p.low) + "g";
      $("g-max").style.left = at(1) + "%"; $("g-max").textContent = g(p.high) + "g";
    }

    var floor = $("r-floor"), high = $("r-high");
    floor.hidden = !p.floored;
    if (p.floored) floor.textContent = p.collapsed
      ? "At " + cal(kcal) + ", 12\u201316\u00a0g per 1,000\u00a0calories comes to 25\u00a0g or less. Adults should get at least 25\u00a0g of fiber a day from foods (WHO), so your target is that minimum."
      : p.targetFloored
        ? "At " + cal(kcal) + ", 12\u201314\u00a0g per 1,000\u00a0calories comes to less than 25\u00a0g, so your target and the low end of your range are raised to 25\u00a0g: the adult minimum for fiber from foods (WHO)."
        : "At " + cal(kcal) + ", 12\u00a0g per 1,000\u00a0calories comes to less than 25\u00a0g, so the low end of your range is raised to 25\u00a0g: the adult minimum for fiber from foods (WHO).";
    high.hidden = !p.aboveEvidence;
    if (p.aboveEvidence) high.textContent = "Your target is above 40\u00a0g a day. There\u2019s less research on intakes this high, so treat it as a planning number, not a proven best amount.";
    var basis = $("r-basis");
    if (est) {                                             // the equation's name never splits at its dash
      basis.textContent = "Based on an estimated maintenance of " + B.fmt(kcal) + "\u00a0calories a day (";
      var name = document.createElement("span");
      name.className = "fb-nw"; name.textContent = "Mifflin\u2013St\u00a0Jeor";
      basis.appendChild(name);
      basis.appendChild(document.createTextNode(", " + ACT_NAME[est] + "). If you\u2019re cutting or bulking, enter the calories you actually eat instead."));
    } else basis.textContent = "Based on " + cal(kcal) + " a day.";
    B.show(results);
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    B.error(form, "");
    var r = mode() === "estimate" ? checkEstimate() : checkCalories();
    if (Array.isArray(r)) { results.hidden = true; fail(r[0], r[1]); return; }
    render(r.kcal, r.act || null);
  });

  // ---- Try example / Clear ----
  var EXAMPLES = {
    imperial: { sex: "male", age: "30", weight: "180", ft: "5", inch: "10", act: "moderate" },
    metric: { sex: "female", age: "35", weight: "65", cm: "165", act: "moderate" }
  };
  $("fb-example").addEventListener("click", function () {
    if (mode() === "estimate") {
      var u = units(), ex = EXAMPLES[u];
      sex.set(ex.sex); activity.set(ex.act);
      $("age").value = ex.age; weightIn.value = ex.weight; w = null; h = null;
      if (u === "metric") cmIn.value = ex.cm; else { ftIn.value = ex.ft; inIn.value = ex.inch; }
    } else $("kcal").value = "2500";
    stale();
    form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event("submit", { cancelable: true }));
  });
  $("fb-clear").addEventListener("click", function () {
    sex.set(""); activity.set("");
    [$("age"), weightIn, ftIn, inIn, cmIn].forEach(function (el) { el.value = ""; });
    w = null; h = null;
    stale();
    $("sex").querySelector("button").focus();
  });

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

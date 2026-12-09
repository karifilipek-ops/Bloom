// Protein-per-calorie demo. Results update live; no submit.
// Protein target mirrors /protein-calculator-1/ on main; calorie target mirrors /calorie-calculator-tdee/ on main.
(function () {
  var B = Bloom, $ = function (id) { return document.getElementById(id); };
  var FOODS = window.PPC_FOODS, DAVID = window.PPC_DAVID;

  // Q&A. Swap COLUMN_LINKS for specific articles later.
  var COLUMN = "https://davidprotein.com/blogs/the-column";
  var COLUMN_LINKS = { density: COLUMN, percentage: COLUMN, line: COLUMN, need: COLUMN };
  var QA = [
    { key: "density", q: "What’s protein density?",
      a: "The share of a food’s calories that come from protein. A David bar is 75% protein by calories. Peanut butter is about 15%. It’s miles per gallon, but for protein." },
    { key: "percentage", q: "Why does my percentage matter more than my protein goal?",
      a: "Because grams alone don’t tell you how hard your goal is. 160g of protein is easy on 3,000 calories and a real challenge on 1,900. Your percentage is the difficulty setting." },
    { key: "line", q: "Do I have to eat only foods above my line?",
      a: "No. Your day is an average. Foods above your line buy room for the ones below it, like the peanut butter you’re not giving up." },
    { key: "need", q: "How much protein do I actually need?",
      a: "For people who lift, research shows the muscle-building benefit mostly levels off around 1.6g per kg of bodyweight (about 0.7g per lb), with 2.2g/kg (about 1g per lb) a reasonable upper target. When you’re dieting, aim toward the higher end to help hold onto muscle." }
  ];

  var ready = false;
  function update() { if (ready) render(); }

  // ---------- Inputs ----------
  var units = B.unitSystem(update);
  var sex = B.seg("sex", update), age = B.seg("age", update), hoursSeg = B.seg("hours", update);
  var plant = B.seg("plant", update);
  var goal = B.seg("goal", function () { if (ready) { buildPace(); render(); } });
  var bf = $("bf"), stepsEl = $("steps");

  // Pace choices per goal, as on the live TDEE calculator. Maintain = TDEE.
  var PACES = {
    lose: [["Slow", 0.5, "0.5%/wk"], ["Moderate", 0.75, "0.75%/wk"], ["Fast", 1, "1%/wk"]],   // % of body weight per week
    gain: [["Lean", 1.08, "+8%"], ["Standard", 1.15, "+15%"], ["Dirty", 1.3, "+30%"]],        // multiple of TDEE
    maintain: []
  };
  var pace = { lose: 0.5, gain: 1.08 };
  function buildPace() {
    var g = goal(), list = PACES[g], box = $("pace");
    box.hidden = !list.length;
    box.innerHTML = list.map(function (p) {
      return '<button type="button" data-v="' + p[1] + '" aria-pressed="' + (pace[g] === p[1]) + '">' + p[0] + " <small>" + p[2] + "</small></button>";
    }).join("");
  }
  $("pace").addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    pace[goal()] = +b.dataset.v; buildPace(); render();
  });

  $("known").addEventListener("change", function () {
    $("calc-mode").hidden = this.checked; $("known-mode").hidden = !this.checked;
    if (this.checked && !$("k-protein").value && last.protein) { $("k-protein").value = last.protein; $("k-cal").value = last.cal; }
    render();
  });
  $("skip").addEventListener("click", function () { $("y-protein").value = ""; $("y-cal").value = ""; render(); });
  $("form").addEventListener("input", function (e) {
    if (e.target === bf) $("bf-out").textContent = bf.value;
    if (e.target === stepsEl) $("steps-out").textContent = B.fmt(+stepsEl.value) + (+stepsEl.value >= 20000 ? "+" : "");
    render();
  });
  $("form").addEventListener("submit", function (e) { e.preventDefault(); });

  var metric = "pct";
  $("metric").addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    metric = b.dataset.m;
    B.$$("button", $("metric")).forEach(function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
    render();
  });

  // Mock lead form: sends nothing, stores nothing.
  $("mock").addEventListener("submit", function (e) { e.preventDefault(); $("mock-msg").hidden = false; });

  // ---------- Targets ----------
  // Protein: /protein-calculator-1/ (main).
  function proteinTarget(u, w, pct) {
    var GENDER = { m: 1, f: 0.9 }, GOAL = { lose: 1.2, maintain: 1, gain: 1 };
    var HOURS = { "0.5": 1, "3": 1.2, "5.5": 1.3, "7.5": 1.4 };
    var factor = (GENDER[sex()] + parseFloat(age()) + HOURS[hoursSeg()] + parseFloat(plant()) + GOAL[goal()]) / 5;
    var lbm = w - w * pct * 0.01;
    return u === "metric" ? lbm * 2.2 * factor : lbm * factor;
  }
  // Calories: /calorie-calculator-tdee/ (main), including its goal adjustment.
  function calorieTarget(u, w, pct) {
    var lbm = w - w * pct * 0.01;
    var bmr = 370 + (u === "metric" ? 21.61 : 9.82) * lbm;
    var lbs = u === "metric" ? w * B.LB_PER_KG : w, kgs = lbs / B.LB_PER_KG;
    var tdee = bmr * (1 + 0.0625 * +hoursSeg()) + +stepsEl.value * 0.0005 * kgs;
    var g = goal();
    if (g === "lose") return tdee - lbs * pace.lose / 100 * 3500 / 7;
    if (g === "gain") return tdee * pace.gain;
    return tdee;
  }

  // ---------- Math helpers ----------
  function pctOf(protein, cal) { return protein * 4 / cal * 100; }
  function foodPct(f) { return pctOf(f.protein, f.cal); }          // raw, for sorting
  function showPct(v) { return Math.min(100, Math.round(v)); }      // display: capped at 100
  function cpg(f) { return f.cal / f.protein; }
  function fmt1(n) { var r = Math.round(n * 10) / 10; return r % 1 ? r.toFixed(1) : String(r); }
  function amountText(f, grams) {
    var a = f.amount, q = grams / f.protein * a.per;
    var v = a.dp ? fmt1(q) : B.fmt(q);
    return v + (a.one === "g" ? " g" : " " + (v === "1" ? a.one : a.many));
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  // Fewest David bars + shakes (max 3 items) covering the gap. Tie-break: a mix of both, then smallest overshoot.
  function davidFix(gap) {
    var best = null;
    for (var b = 0; b <= 3; b++) for (var s = 0; b + s <= 3; s++) {
      if (!b && !s) continue;
      var p = b * DAVID.bar.protein + s * DAVID.shake.protein;
      if (p < gap) continue;
      var c = { b: b, s: s, n: b + s, mix: b && s ? 0 : 1, over: p - gap, protein: p, cal: b * DAVID.bar.cal + s * DAVID.shake.cal };
      if (!best || c.n < best.n || (c.n === best.n && (c.mix < best.mix || (c.mix === best.mix && c.over < best.over)))) best = c;
    }
    return best;
  }

  // ---------- Render ----------
  var last = {};
  function render() {
    var known = $("known").checked, P, C;
    if (known) { P = B.num("k-protein"); C = B.num("k-cal"); }
    else {
      var u = units(), w = B.num("weight"), pct = +bf.value;
      if (w > 0) { P = proteinTarget(u, w, pct); C = calorieTarget(u, w, pct); }
    }
    var ok = P > 0 && C > 0;
    document.body.classList.toggle("empty", !ok);
    if (!ok) {
      $("targets").textContent = known ? "Enter both targets to see your line." : "Enter your weight to see your line.";
      $("line-h").textContent = "Your day needs to be —% protein.";
      $("line-sub").textContent = ""; $("dock").textContent = "";
      return;
    }
    P = Math.round(P); C = Math.round(C);
    last = { protein: P, cal: C };
    var line = pctOf(P, C), lineR = Math.round(line);
    if (!known) $("targets").innerHTML = "Protein target <b>" + B.fmt(P) + "g</b> &middot; Calorie target <b>" + B.fmt(C) + "</b>";
    else $("targets").textContent = "";

    // 1. Your number
    $("line-h").innerHTML = "Your day needs to be <span>" + lineR + "%</span> protein.";
    $("line-sub").textContent = "That’s " + B.fmt(P) + "g of protein inside " + B.fmt(C) +
      " calories. Think of it as miles per gallon for protein: every food gets either better mileage than your line or worse.";
    var flag = $("line-flag");
    flag.hidden = !(line > 50 || line < 15);
    flag.textContent = line > 50 ? "That’s an aggressive line. Only a handful of foods clear it. Double-check your targets."
      : "Almost everything clears your line. Protein density isn’t your bottleneck.";
    var lineX = Math.min(100, line);
    $("meter-fill").style.width = lineX + "%";
    var ml = $("mark-line"); ml.style.left = lineX + "%"; ml.firstChild.textContent = "Your line " + lineR + "%";

    // 2. Yesterday
    var yp = B.num("y-protein"), yc = B.num("y-cal"), hasY = yp >= 0 && $("y-protein").value !== "";
    var yPct = hasY && yc > 0 ? pctOf(yp, yc) : null;
    var gap = hasY ? Math.round(P - yp) : null;
    $("out-yday").hidden = !hasY;
    var my = $("mark-y");
    my.hidden = yPct == null;
    if (yPct != null) { my.style.left = Math.min(100, yPct) + "%"; my.firstChild.textContent = "Yesterday " + Math.round(yPct) + "%"; }
    if (hasY) {
      if (gap <= 0) {
        $("yday-h").textContent = "You hit your number yesterday. The real question is how many calories it took.";
        $("yday-sub").textContent = yPct != null ? "You were at " + Math.round(yPct) + "% protein against your line of " + lineR + "%." : "Add yesterday’s calories to see your % against your line.";
      } else {
        $("yday-h").textContent = (yPct != null ? "Yesterday you were at " + Math.round(yPct) + "%. " : "") + "You’re " + gap + "g short.";
        $("yday-sub").textContent = yPct != null ? "Your line is " + lineR + "%." : "Add yesterday’s calories to see your % next to your line.";
      }
    }
    // Overlapping labels on the meter: push yesterday's label below.
    my.classList.toggle("below", true);

    // 3. Food chart
    var rows, lineVal, max;
    if (metric === "pct") {
      rows = FOODS.slice().sort(function (a, b) { return foodPct(b) - foodPct(a); });
      lineVal = line; max = 100;
      $("chart-note").textContent = "Share of each food’s calories that come from protein.";
    } else {
      rows = FOODS.slice().sort(function (a, b) { return cpg(a) - cpg(b); });
      lineVal = C / P; max = Math.max.apply(null, FOODS.map(cpg)) * 1.05;
      $("chart-note").textContent = "Calories per gram of protein (lower = leaner).";
    }
    var lineLabel = metric === "pct" ? "Your line: " + lineR + "%" : "Your line: " + fmt1(lineVal) + " cal/g";
    var linePos = Math.min(100, lineVal / max * 100);
    $("fchart").style.setProperty("--line", linePos + "%");
    $("fchart").innerHTML =
      '<div class="fc-head"><span></span><span><span class="fc-linelabel" style="left:' + linePos + '%;transform:translateX(' + (linePos > 80 ? -100 : linePos < 20 ? 0 : -50) + '%)">' + lineLabel + "</span></span><span></span></div>" +
      rows.map(function (f) {
        var v = metric === "pct" ? foodPct(f) : cpg(f);
        var clears = metric === "pct" ? v >= line : v <= lineVal;
        var w = Math.min(100, v / max * 100);
        var val = metric === "pct" ? showPct(v) + "%" : fmt1(v);
        return '<div class="fc-row' + (f.david ? " david" : "") + (clears ? "" : " below") + '">' +
          '<span class="fc-name">' + esc(f.name) + (f.david ? ' <i class="tag">David</i>' : "") + '<small>' + esc(f.serving) + "</small></span>" +
          '<span class="fc-bar"><b style="width:' + w + '%"></b></span>' +
          '<span class="fc-val">' + val + "</span></div>";
      }).join("");
    var bar = FOODS.filter(function (f) { return f.id === "david-bar"; })[0], chick = FOODS.filter(function (f) { return f.id === "chicken"; })[0];
    $("chicken").hidden = !(bar && chick && Math.abs(showPct(foodPct(bar)) - showPct(foodPct(chick))) <= 2);
    if (bar && chick) $("chicken").textContent = "Same protein density as chicken breast: David bar " + showPct(foodPct(bar)) + "%, chicken " + showPct(foodPct(chick)) + "%.";

    // 4. Cost to close the gap
    var g4 = hasY && gap > 0 ? gap : 30;
    $("cost-h").textContent = hasY && gap > 0 ? "What it costs to close your " + gap + "g gap" : "What 30g of protein costs you";
    $("cost-note").textContent = "Calories it takes to get " + g4 + "g of protein from each food, and how much of your " + B.fmt(C) + "-calorie day that eats up.";
    var costs = FOODS.map(function (f) { return { f: f, cost: g4 * cpg(f) }; }).sort(function (a, b) { return a.cost - b.cost; });
    var cmax = costs[costs.length - 1].cost;
    $("cchart").innerHTML = costs.map(function (c) {
      var pctDay = Math.round(c.cost / C * 100);
      return '<div class="cc-row' + (c.f.david ? " david" : "") + '">' +
        '<span class="cc-name">' + esc(c.f.name) + (c.f.david ? ' <i class="tag">David</i>' : "") +
        "<small>≈ " + amountText(c.f, g4) + " &middot; " + pctDay + "% of your day</small></span>" +
        '<span class="cc-bar"><b style="width:' + (c.cost / cmax * 100) + '%"></b></span>' +
        '<span class="cc-val">' + B.fmt(c.cost) + " <small>cal</small></span></div>";
    }).join("");

    // 5. David fix
    var fixGap = hasY ? gap : 30, fx = $("fix");
    if (hasY && gap <= 0) {
      fx.innerHTML = "<h3>You hit your number yesterday.</h3><p class=\"note\">The real question is how many calories it took." +
        (yPct != null ? " You were at " + Math.round(yPct) + "% against your " + lineR + "% line." : "") + "</p>";
    } else if (fixGap > 90) {
      fx.innerHTML = "<h3>A gap this big is a meals problem, not a snack problem.</h3><p class=\"note\">Start by building each meal around something above your line.</p>";
    } else {
      var d = davidFix(fixGap), parts = [];
      if (d.b) parts.push(d.b + (d.b === 1 ? " bar" : " bars"));
      if (d.s) parts.push(d.s + (d.s === 1 ? " shake" : " shakes"));
      var month = d.b * 365 / 12, cartons = Math.round(month / DAVID.BARS_PER_CARTON * 2) / 2;
      var per = [];
      if (d.b) per.push("That’s " + d.b * 7 + " bars a week: about " + Math.round(month) + " a month, or about " + fmt1(cartons) + (cartons === 1 ? " carton." : " cartons."));
      if (d.s) per.push((d.b ? "Plus " : "That’s ") + d.s * 7 + " shakes a week.");
      fx.innerHTML = "<h3>" + parts.join(" + ") + (hasY ? " a day" : "") + "</h3>" +
        '<div class="fix-stats"><div><b>' + d.protein + 'g</b><span>protein</span></div><div><b>' + d.cal + '</b><span>calories</span></div><div><b>' +
        Math.round(d.cal / C * 100) + '%</b><span>of your day</span></div></div>' +
        '<p class="note">' + (hasY ? "Covers your " + fixGap + "g gap. " : "Covers 30g of protein. ") + per.join(" ") + "</p>";
    }

    // Phone dock: keep the result in view while editing.
    $("dock").innerHTML = "Your line <b>" + lineR + "%</b>" + (hasY && gap > 0 ? " &middot; <b>" + gap + "g</b> short" : "");
  }

  // ---------- Q&A + FAQPage JSON-LD ----------
  $("qa-list").innerHTML = QA.map(function (x) {
    return '<details class="qa-item"><summary>' + esc(x.q) + "</summary><p>" + esc(x.a) +
      ' <a href="' + esc(COLUMN_LINKS[x.key]) + '" target="_blank" rel="noopener">Read more on The Column &rarr;</a></p></details>';
  }).join("");
  var ld = document.createElement("script");
  ld.type = "application/ld+json";
  ld.textContent = JSON.stringify({
    "@context": "https://schema.org", "@type": "FAQPage",
    mainEntity: QA.map(function (x) { return { "@type": "Question", name: x.q, acceptedAnswer: { "@type": "Answer", text: x.a } }; })
  });
  document.head.appendChild(ld);

  // #example loads the worked example from the brief.
  if (location.hash === "#example") {
    $("known").checked = true; $("calc-mode").hidden = true; $("known-mode").hidden = false;
    $("k-protein").value = 160; $("k-cal").value = 1900; $("y-protein").value = 108; $("y-cal").value = 2300;
  }

  buildPace();
  ready = true;
  render();
})();

// The profile page (/profile/): the person's character, their current goals, and their stats, in that order.
// Behind the ACCOUNTS_LIVE switch in auth.js. Data: saved_results (calculator saves), weight_log, profiles.
//
// Stats are labelled "entered" (a number the person typed: weight, body fat) or "estimated" (calculated: TDEE,
// 1RM, strength level, VO2 max). Tapping a stat or goal shows its history. Entered stats show the change from the
// previous entry (neutral, no colours); estimated ones list what each value was based on instead.
(function () {
  var root = document.getElementById("profile");
  if (!root) return;
  var P = window.BMProfile, esc = P.esc, A = null;

  // ---------- what each calculator save holds ----------
  var CALC = {
    tdee: { name: "TDEE calculator", url: "/calorie-calculator-tdee/" },
    protein: { name: "Protein calculator", url: "/protein-calculator-1/" },
    vo2_max: { name: "VO2 max calculator", url: "/vo2-max-calculator/" },
    one_rep_max: { name: "1RM calculator", url: "/1-rep-max-calculator/" },
    strength_standards: { name: "Strength standards", url: "/strength-standards-calculator/" },
    muscle_gain: { name: "Muscle gain calculator", url: "/muscle-gain-potential-calculator/" },
    creatine: { name: "Creatine calculator", url: "/creatine-calculator/" },
    diet_length: { name: "Diet length calculator", url: "/how-long-should-i-diet-calculator/" }
  };
  var LIFT = { squat: "squat", bench: "bench", deadlift: "deadlift" };
  var GOAL = { cut: "Lose weight", bulk: "Bulk", recomp: "Recomp" };
  function unitOf(i) { return i && i.units === "metric" ? "kg" : "lb"; }
  function num(t) { var m = String(t == null ? "" : t).replace(/,/g, "").match(/-?\d+(?:\.\d+)?/); return m ? parseFloat(m[0]) : null; }
  function decimals(v) { return Math.abs(v - Math.round(v)) < 1e-9 ? 0 : 1; }
  function calcDate(r) { return new Date(r.calculated_at); }
  function logDate(w) { return new Date(w.logged_on + "T12:00:00"); }   // a calendar day, shown as that day
  function inputsLine(r) {
    var i = r.inputs || {}, u = unitOf(i), parts = [];
    if (i.weight != null && r.calculator !== "one_rep_max") parts.push(P.fmtNum(i.weight, decimals(i.weight)) + " " + u);
    if (i.bw != null) parts.push("bodyweight " + i.bw + " " + u);
    if (i.bf != null) parts.push(i.bf + "% body fat");
    if (i.steps != null) parts.push(P.fmtNum(i.steps) + " steps");
    if (r.calculator === "one_rep_max" && i.weight != null) parts.push(i.weight + " " + u + " × " + (i.reps || 1) + (+i.reps === 1 ? " rep" : " reps"));
    if (i.age != null && r.calculator === "vo2_max") parts.push("age " + i.age);
    return parts.join(" · ");
  }

  // ---------- the six stats ----------
  // Each returns its entries, newest first: { date, value (number or null), text, unit, src, kind, row | log }
  var STATS = [
    { key: "weight", label: "Weight", kind: "entered", url: null, unitful: true,
      entries: function (d) {
        // weigh-ins only: weights typed into calculators are not weigh-ins
        return d.weights.map(function (w) {
          return { date: logDate(w), value: +w.weight, unit: w.unit, src: "Logged", log: w };
        });
      } },
    { key: "bodyfat", label: "Body fat", kind: "entered", url: "/calorie-calculator-tdee/",
      entries: function (d) {
        return d.rows.filter(function (r) { return r.inputs && r.inputs.bf != null && CALC[r.calculator]; }).map(function (r) {
          return { date: calcDate(r), value: +r.inputs.bf, unit: "%", src: CALC[r.calculator].name, row: r };
        });
      } },
    { key: "tdee", label: "TDEE", kind: "estimated", url: "/calorie-calculator-tdee/",
      entries: function (d) {
        return d.rows.filter(function (r) { return r.calculator === "tdee" && r.results && r.results.r_tdee; }).map(function (r) {
          return { date: calcDate(r), text: r.results.r_tdee, unit: "cal", based: inputsLine(r), row: r };
        });
      } },
    { key: "onerm", label: "1RM", kind: "estimated", url: "/1-rep-max-calculator/",
      entries: function (d) {
        return d.rows.filter(function (r) { return r.calculator === "one_rep_max" && r.results && r.results.r_1rm; }).map(function (r) {
          var lift = LIFT[(r.inputs || {}).lift];
          return { date: calcDate(r), text: r.results.r_1rm, unit: unitOf(r.inputs), lift: lift, based: inputsLine(r), row: r };
        });
      } },
    { key: "strength", label: "Strength", kind: "estimated", url: "/strength-standards-calculator/",
      entries: function (d) {
        return d.rows.filter(function (r) { return r.calculator === "strength_standards" && r.results && r.results.r_overall; }).map(function (r) {
          return { date: calcDate(r), text: r.results.r_overall, unit: "", based: inputsLine(r), row: r };
        });
      } },
    { key: "vo2", label: "VO2 max", kind: "estimated", url: "/vo2-max-calculator/",
      entries: function (d) {
        return d.rows.filter(function (r) { return r.calculator === "vo2_max" && r.results && r.results.r_vo2; }).map(function (r) {
          return { date: calcDate(r), text: r.results.r_vo2, unit: "", based: [r.results.r_rating, inputsLine(r)].filter(Boolean).join(" · "), row: r };
        });
      } }
  ];
  var GOALS = [
    { key: "calories", label: "Calorie goal", unit: "cal / day", url: "/calorie-calculator-tdee/",
      entries: function (d) {
        return d.rows.filter(function (r) { return r.calculator === "tdee" && r.results && (r.results.g_cal || r.results.r_tdee); }).map(function (r) {
          return { date: calcDate(r), text: r.results.g_cal || r.results.r_tdee, unit: "cal / day", based: inputsLine(r), row: r };
        });
      } },
    { key: "protein", label: "Protein goal", unit: "g / day", url: "/protein-calculator-1/",
      entries: function (d) {
        return d.rows.filter(function (r) { return r.calculator === "protein" && r.results && r.results.r_opt; }).map(function (r) {
          var i = r.results; return { date: calcDate(r), text: i.r_opt, unit: "g / day", based: [i.r_min && i.r_max ? "range " + i.r_min + "–" + i.r_max + " g" : "", inputsLine(r)].filter(Boolean).join(" · "), row: r };
        });
      } }
  ];
  // Smaller "Estimated" rows: shown only once that calculator has been saved; tap for history.
  var EXTRAS = [
    { key: "creatine", place: "goals", label: "Creatine", url: "/creatine-calculator/",
      entries: function (d) {
        return d.rows.filter(function (r) { return r.calculator === "creatine" && r.results && r.results.r_dose; }).map(function (r) {
          return { date: calcDate(r), text: r.results.r_dose, unit: "g / day", based: [r.results.r_scoop, inputsLine(r)].filter(Boolean).join(" · "), row: r };
        });
      } },
    { key: "diet", place: "goals", label: "Diet length", url: "/how-long-should-i-diet-calculator/",
      entries: function (d) {
        return d.rows.filter(function (r) { return r.calculator === "diet_length" && r.results && r.results.r_weeks; }).map(function (r) {
          var i = r.inputs || {};
          return { date: calcDate(r), text: r.results.r_weeks, unit: "weeks", based: [r.results.r_fat_s, i.weight != null ? i.weight + " " + unitOf(i) : ""].filter(Boolean).join(" · "), row: r };
        });
      } },
    { key: "muscle", place: "stats", label: "Muscle gain potential", url: "/muscle-gain-potential-calculator/",
      entries: function (d) {
        return d.rows.filter(function (r) { return r.calculator === "muscle_gain" && r.results && r.results.r_pct; }).map(function (r) {
          return { date: calcDate(r), text: r.results.r_pct + "%", unit: "of your potential", based: [r.results.r_left, inputsLine(r)].filter(Boolean).join(" · "), row: r };
        });
      } }
  ];
  function extraRows(place) {
    return EXTRAS.filter(function (x) { return x.place === place; }).map(function (x) {
      var e = sorted(x.entries(data))[0];
      if (!e) return "";
      return '<button type="button" class="pf-extra" data-hist="x:' + x.key + '"><span class="pf-extra-l">' + esc(x.label) +
        '<i>Estimated</i></span><b>' + esc(e.text + " " + e.unit) + "</b></button>";
    }).join("");
  }
  var TREND_MIN = 3;                                    // weigh-ins before the Weight tile shows the trend
  function trendNow() {
    if (!window.BMTrend || data.weights.length < TREND_MIN) return null;
    var LB = BMTrend.KG_PER_LB;
    var r = BMTrend.compute(data.weights.map(function (w) { return { date: w.logged_on, kg: w.unit === "kg" ? +w.weight : w.weight * LB }; }), { today: P.todayISO() });
    var last = data.weights.slice().sort(function (a, b) { return a.logged_on < b.logged_on ? 1 : -1; })[0], u = last.unit;
    var conv = function (kg) { return u === "kg" ? kg : kg / LB; };
    return { value: conv(r.trend), unit: u, date: logDate(last),
      perWeek: r.rateReady ? conv(r.weeklyRate) : null,
      series: r.days.slice(-30).map(function (d) { return conv(d.filtered); }) };   // the day-by-day trend, as on the tracker
  }
  // A small picture of the last 30 days of trend for the Weight tile: a soft area and a line, with a dot on today.
  function spark(vals) {
    if (!vals || vals.length < 2) return "";
    var W = 200, H = 60, pad = 6, lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    if (hi - lo < 1) { var mid = (hi + lo) / 2; lo = mid - 0.5; hi = mid + 0.5; }
    var n = vals.length, pts = vals.map(function (v, i) { return [W * i / (n - 1), pad + (H - 2 * pad) * (hi - v) / (hi - lo)]; });
    // monotone curve through the points (no overshoot), like the tracker's chart
    var dx = [], m = [], t = [], i;
    for (i = 0; i < n - 1; i++) { dx.push(pts[i + 1][0] - pts[i][0]); m.push((pts[i + 1][1] - pts[i][1]) / dx[i]); }
    t.push(m[0]);
    for (i = 1; i < n - 1; i++) t.push(m[i - 1] * m[i] <= 0 ? 0 : 3 * (dx[i - 1] + dx[i]) / ((2 * dx[i] + dx[i - 1]) / m[i - 1] + (dx[i] + 2 * dx[i - 1]) / m[i]));
    t.push(m[n - 2]);
    var f = function (x) { return x.toFixed(1); }, d = "M" + f(pts[0][0]) + " " + f(pts[0][1]);
    for (i = 0; i < n - 1; i++) {
      var h = dx[i] / 3;
      d += "C" + f(pts[i][0] + h) + " " + f(pts[i][1] + t[i] * h) + " " + f(pts[i + 1][0] - h) + " " + f(pts[i + 1][1] - t[i + 1] * h) + " " + f(pts[i + 1][0]) + " " + f(pts[i + 1][1]);
    }
    var end = pts[n - 1];
    return '<svg class="pf-spark" viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none" aria-hidden="true">' +
      '<path class="pf-spark-fill" d="' + d + "L" + W + " " + H + "L0 " + H + 'Z"/><path class="pf-spark-line" d="' + d + '"/>' +
      '<path class="pf-spark-dot" d="M' + f(end[0]) + " " + f(end[1]) + 'h0"/></svg>';
  }
  function sorted(list) { return list.sort(function (a, b) { return b.date - a.date; }); }
  function statLabel(s, latest) { return s.key === "onerm" && latest && latest.lift ? "1RM " + latest.lift : s.label; }
  function shown(e) {                                     // a value as displayed
    if (e.text != null) return e.text + (e.unit ? " " + e.unit : "");
    return P.fmtNum(e.value, decimals(e.value)) + (e.unit === "%" ? "%" : " " + e.unit);
  }
  function change(e, prev) {                              // neutral: up or down isn't good or bad
    if (!prev || e.value == null || prev.value == null || e.unit !== prev.unit) return "";
    var d = Math.round((e.value - prev.value) * 10) / 10;
    if (Math.abs(d) < 0.05) return "same";
    return (d > 0 ? "▲ " : "▼ ") + P.fmtNum(Math.abs(d), decimals(Math.abs(d))) + (e.unit === "%" ? " pts" : " " + e.unit);
  }

  // ---------- state ----------
  var data = { rows: [], weights: [] }, prof = null, av = null, state = "loading", ui = { editingGoal: false };

  function load() {
    return A.client().then(function (c) {
      return Promise.all([
        c.from("saved_results").select("id, calculator, inputs, results, calculated_at").order("calculated_at", { ascending: false }).limit(1000),
        c.from("weight_log").select("id, logged_on, weight, unit").order("logged_on", { ascending: false }).limit(2000),
        P.loadProfile(A)
      ]);
    }).then(function (res) {
      if (res[0].error) throw res[0].error;
      if (res[1].error) throw res[1].error;
      data = { rows: res[0].data || [], weights: res[1].data || [] };
      prof = res[2];
      state = "ready";
    });
  }

  // The room (assets/js/room.js) is made once and moved into each fresh render, so re-rendering the page
  // (editing a goal, logging a weight) never resets where the character is standing.
  var room = null;
  function dropRoom() { if (room) { room.destroy(); room = null; } av = null; }

  // ---------- rendering ----------
  function render() {
    if (state !== "ready" || !A || !A.enabled || !A.user()) dropRoom();
    if (!A || !A.enabled) return P.notAvailable(root);
    if (!A.known()) return P.loading(root);
    if (!A.user()) return P.signInPanel(root, A, "Sign in to see your profile");
    if (state === "loading") return P.loading(root, "Loading your profile");
    if (state === "error") {
      root.innerHTML = '<div class="pf-box pf-center"><p>Couldn&rsquo;t load your profile.</p><p><button type="button" class="btn pf-btn" data-act="reload">Try again</button></p></div>';
      return;
    }
    var name = (prof.display_name || A.firstName() || "You");
    var filled = 0;
    var stats = STATS.map(function (s) { var es = sorted(s.entries(data)); if (es.length) filled++; return { s: s, es: es }; });
    var goals = GOALS.map(function (g) { return { g: g, es: sorted(g.entries(data)) }; });

    var html = '<section class="pf-hero">' +
      '<div class="pf-room-slot"></div>' +
      '<h1 class="pf-name"></h1>' +
      '<a class="pf-custom" href="/profile/character/">Customize character</a></section>';

    // current goals
    html += '<section class="pf-box"><div class="pf-box-h"><h2>Current goals</h2></div><div class="pf-goals">';
    goals.forEach(function (x) {
      var e = x.es[0];
      html += e
        ? '<button type="button" class="pf-goal" data-hist="g:' + x.g.key + '"><span class="pf-k">' + x.g.label + '</span><span class="pf-big">' + esc(e.text) + '</span><span class="pf-u">' + x.g.unit + "</span></button>"
        : '<a class="pf-goal pf-empty" href="' + x.g.url + '"><span class="pf-k">' + x.g.label + '</span><span class="pf-big">?</span><span class="pf-find">Find out</span></a>';
    });
    html += "</div>" + goalDetails(stats[0].es) + wrapExtras(extraRows("goals")) + "</section>";

    // your stats
    html += '<section class="pf-box"><div class="pf-box-h"><h2>Your stats</h2><span class="pf-count">' + filled + " of 6 filled</span></div><div class=\"pf-stats\">";
    stats.forEach(function (x) {
      var e = x.es[0], s = x.s;
      var tr = s.key === "weight" && trendNow();
      if (tr) {
        var pw = tr.perWeek, pace = pw == null ? "Trend" : (Math.abs(pw) < 0.05 ? "Steady" : (pw < 0 ? "−" : "+") + P.fmtNum(Math.abs(pw), 1) + " " + tr.unit + " / week");
        html += '<a class="pf-stat pf-wtile" href="/trending-weight-tracker/" aria-label="Weight trend ' + esc(P.fmtNum(tr.value, 1) + " " + tr.unit) + ', open the tracker">' +
          '<span class="pf-wtxt"><span class="pf-k">Weight trend</span><span class="pf-v">' + esc(P.fmtNum(tr.value, 1) + " " + tr.unit) + "</span>" +
          '<span class="pf-s">' + esc(pace) + "<br>Last 30 days</span></span>" + spark(tr.series) + '<span class="pf-wgo" aria-hidden="true">Open tracker &#9656;</span></a>';
      } else if (e) {
        html += '<button type="button" class="pf-stat" data-hist="s:' + s.key + '"><span class="pf-k">' + esc(statLabel(s, e)) + '</span><span class="pf-v">' + esc(shown(e)) +
          '</span><span class="pf-s">' + (s.kind === "entered" ? "Entered" : "Estimated") + "<br>" + P.day(e.date) + "</span></button>";
      } else {
        html += s.key === "weight"
          ? '<button type="button" class="pf-stat pf-empty" data-act="log"><span class="pf-k">' + s.label + '</span><span class="pf-v">?</span><span class="pf-find">Log it</span></button>'
          : '<a class="pf-stat pf-empty" href="' + s.url + '"><span class="pf-k">' + s.label + '</span><span class="pf-v">?</span><span class="pf-find">Find out</span></a>';
      }
    });
    html += "</div>" + wrapExtras(extraRows("stats")) + '<p class="pf-note">Tap a stat to see its history. &ldquo;Entered&rdquo; is a number you typed in. &ldquo;Estimated&rdquo; is calculated from it.</p></section>';

    html += '<button type="button" class="btn pf-log" data-act="log">Log today&rsquo;s weight</button>';
    html += '<p class="pf-account"><button type="button" class="pf-link" data-act="out">Sign out</button>' +
      '<button type="button" class="pf-link" data-act="delete">Delete my account</button></p>';
    root.innerHTML = html;
    root.querySelector(".pf-name").textContent = name;
    var spec = window.BMCharacters.normalize(prof.character || {});
    if (!room) { room = window.BMRoom.mount(spec); room.el.id = "pf-avatar"; room.el.setAttribute("data-expression", "neutral"); }
    else room.set(spec);                               // same room: new look, same spot
    root.querySelector(".pf-room-slot").replaceWith(room.el);
    av = room;
    return stats;
  }

  function wrapExtras(h) { return h ? '<div class="pf-extras">' + h + "</div>" : ""; }
  function goalDetails(weightEntries) {
    var tdee = data.rows.filter(function (r) { return r.calculator === "tdee"; })[0];
    var goalLine = "";
    if (tdee) {
      var g = GOAL[(tdee.inputs || {}).goal], pace = (tdee.results || {}).g_sub || "";
      pace = pace.replace(/[−+-]\s*/g, "").replace(/ per week/i, " / week").replace(/^About/, "about");
      goalLine = g ? g + (pace ? ", " + pace : "") : "";
    }
    var h = '<div class="pf-details">';
    h += '<div class="pf-row"><span>Goal</span><b>' + (goalLine ? esc(goalLine) : '<a href="/calorie-calculator-tdee/">Set it in the TDEE calculator</a>') + "</b></div>";
    var wg = prof.weight_goal, wu = prof.weight_goal_unit, tr = trendNow();
    var current = tr ? { value: tr.value, unit: tr.unit, trend: true } : weightEntries[0];
    if (prof.goal_mode === "maintain" && prof.goal_range_low != null && !ui.editingGoal) {
      var lo = +prof.goal_range_low, hi = +prof.goal_range_high, inside = "";
      if (current) {
        var cv = P.toUnit(current.value, current.unit, wu);
        inside = P.fmtNum(cv, 1) + " " + wu + (current.trend ? " trend, " : " now, ") + (cv < lo ? P.fmtNum(lo - cv, 1) + " " + wu + " below your range" : cv > hi ? P.fmtNum(cv - hi, 1) + " " + wu + " above your range" : "inside your range");
      }
      return h + '<div class="pf-row"><span>Weight range</span><b>' + esc(P.fmtNum(lo, decimals(lo)) + "–" + P.fmtNum(hi, decimals(hi)) + " " + wu) +
        ' <a class="pf-edit" href="/trending-weight-tracker/">Edit</a></b></div>' + (inside ? '<p class="pf-sub">' + esc(inside) + "</p>" : "") + "</div>";
    }
    if (ui.editingGoal) {
      var unit = wu || (weightEntries[0] && weightEntries[0].unit) || "lb";
      h += '<form class="pf-goalform" data-form="goal"><label for="pf-goal-in">Weight goal</label><div class="pf-inrow">' +
        '<input id="pf-goal-in" type="number" inputmode="decimal" min="1" max="1499" step="0.1" value="' + (wg != null ? esc(wg) : "") + '" required>' +
        '<select id="pf-goal-unit" aria-label="Unit"><option value="lb"' + (unit === "lb" ? " selected" : "") + '>lb</option><option value="kg"' + (unit === "kg" ? " selected" : "") + ">kg</option></select></div>" +
        '<div class="pf-btns"><button type="submit" class="pf-mini pf-primary">Save</button><button type="button" class="pf-mini" data-act="goal-cancel">Cancel</button>' +
        (wg != null ? '<button type="button" class="pf-mini" data-act="goal-clear">Remove goal</button>' : "") + "</div></form>";
    } else if (wg != null) {
      var cur = current, sub = "";
      if (cur) {
        var now = P.toUnit(cur.value, cur.unit, wu), diff = Math.abs(now - wg);
        sub = P.fmtNum(now, decimals(Math.round(now * 10) / 10)) + " " + wu + (cur.trend ? " trend, " : " now, ") + (diff < 0.05 ? "at your goal" : P.fmtNum(diff, decimals(Math.round(diff * 10) / 10)) + " " + wu + " to go");
      } else sub = "Log your weight to see how far there is to go.";
      h += '<div class="pf-row"><span>Weight goal</span><b>' + esc(P.fmtNum(wg, decimals(+wg)) + " " + wu) + ' <button type="button" class="pf-edit" data-act="goal-edit">Edit</button></b></div>' +
        '<p class="pf-sub">' + esc(sub) + "</p>";
    } else {
      h += '<div class="pf-row"><span>Weight goal</span><b><button type="button" class="pf-edit" data-act="goal-edit">Set a weight goal</button></b></div>';
    }
    return h + "</div>";
  }

  // ---------- history sheet ----------
  var sheet = null, sheetKey = null, confirmId = null;
  function openHistory(key) {
    sheetKey = key; confirmId = null;
    if (!sheet) {
      sheet = document.createElement("dialog"); sheet.className = "pf-sheet ph-no-capture"; sheet.id = "pf-sheet";
      document.body.appendChild(sheet);
      sheet.addEventListener("click", onSheetClick);
      sheet.addEventListener("close", function () { sheetKey = null; });
    }
    drawHistory();
    if (!sheet.open) sheet.showModal();
  }
  function historyFor(key) {
    var kind = key.slice(0, 1), k = key.slice(2);
    var def = (kind === "g" ? GOALS : kind === "x" ? EXTRAS : STATS).filter(function (x) { return x.key === k; })[0];
    return { def: def, kind: kind === "s" ? def.kind : "estimated", es: sorted(def.entries(data)) };
  }
  function drawHistory() {
    if (!sheet || !sheetKey) return;
    var h = historyFor(sheetKey), es = h.es;
    if (!es.length) { sheet.close(); return; }
    var title = sheetKey === "s:onerm" ? statLabel(h.def, es[0]) : h.def.label;
    var html = '<div class="pf-sheet-h"><h2>' + esc(title) + '</h2><button type="button" class="pf-x" data-act="close" aria-label="Close">&times;</button></div>' +
      '<p class="pf-note">' + (h.kind === "entered" ? "Entered: numbers you typed in. The change is from the entry before." : "Estimated: calculated from what you entered, shown under each value.") + "</p><ol class=\"pf-hist\">";
    es.forEach(function (e, i) {
      var id = e.log ? "w:" + e.log.id : "r:" + e.row.id;
      if (confirmId === id) {
        html += '<li class="pf-ask" data-id="' + esc(id) + '"><p>' + esc(confirmText(e)) + '</p><div class="pf-btns">' +
          '<button type="button" class="pf-mini pf-danger" data-act="del-yes">Delete</button><button type="button" class="pf-mini" data-act="del-no">Cancel</button></div></li>';
        return;
      }
      var label = sheetKey === "s:onerm" ? (e.lift ? "1RM " + e.lift : "1RM") + " · " : "";
      html += '<li data-id="' + esc(id) + '"><div class="pf-h1"><span class="pf-d">' + esc(P.day(e.date, true)) + '</span><span class="pf-v">' + esc(shown(e)) + "</span>" +
        (h.kind === "entered" ? '<span class="pf-c">' + esc(change(e, es[i + 1])) + "</span>" : "") +
        '<button type="button" class="pf-del" data-act="del" aria-label="Delete this entry">' + TRASH + "</button></div>" +
        '<div class="pf-h2">' + esc(label + (h.kind === "entered" ? e.src : (e.based || CALC[e.row.calculator].name))) + "</div></li>";
    });
    sheet.innerHTML = html + "</ol>";
  }
  function confirmText(e) {
    if (e.log) return "Delete the weight you logged on " + P.day(e.date, true) + "?";
    var r = e.row, also = STATS.filter(function (s) { return s.entries({ rows: [r], weights: [] }).length; }).map(function (s) { return s.label.toLowerCase(); });
    GOALS.concat(EXTRAS).forEach(function (g) { if (g.entries({ rows: [r], weights: [] }).length) also.push(g.label.toLowerCase()); });
    return "Delete the " + CALC[r.calculator].name + " save from " + P.day(e.date, true) + "?" +
      (also.length > 1 ? " It also removes this save's " + also.join(", ") + "." : "");
  }
  var TRASH = '<svg width="16" height="16" viewBox="0 0 8 8" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M3 0h2v1h-2zM1 1h6v1h-6zM2 2h4v6h-4zM3 3v4h2v-4z"/></svg>';
  function onSheetClick(e) {
    if (e.target === sheet) { sheet.close(); return; }      // tap outside the panel
    var b = e.target.closest && e.target.closest("button"); if (!b) return;
    var li = b.closest("[data-id]"), id = li && li.dataset.id;
    if (b.dataset.act === "close") sheet.close();
    if (b.dataset.act === "del") { confirmId = id; drawHistory(); }
    if (b.dataset.act === "del-no") { confirmId = null; drawHistory(); }
    if (b.dataset.act === "del-yes") {
      b.disabled = true;
      var table = id.slice(0, 1) === "w" ? "weight_log" : "saved_results", rid = id.slice(2);
      A.client().then(function (c) { return c.from(table).delete().eq("id", rid); }).then(function (r) {
        if (r.error) throw r.error;
        if (table === "weight_log") data.weights = data.weights.filter(function (w) { return w.id !== rid; });
        else data.rows = data.rows.filter(function (x) { return x.id !== rid; });
        confirmId = null; render(); drawHistory(); A.toast("Deleted.");
      }).catch(function () { b.disabled = false; A.toast("Couldn't delete that. Try again."); });
    }
  }

  // ---------- log today's weight ----------
  var logDlg = null;
  function openLog() {
    if (!logDlg) {
      logDlg = document.createElement("dialog"); logDlg.className = "pf-sheet ph-no-capture"; document.body.appendChild(logDlg);
      logDlg.addEventListener("click", function (e) {
        if (e.target === logDlg) return logDlg.close();
        var b = e.target.closest && e.target.closest("button");
        if (b && b.dataset.act === "close") logDlg.close();
      });
      logDlg.addEventListener("submit", function (e) { e.preventDefault(); saveWeight(); });
    }
    var last = sorted(STATS[0].entries(data))[0], unit = last ? last.unit : (prof.weight_goal_unit || "lb");
    var today = data.weights.filter(function (w) { return w.logged_on === P.todayISO(); })[0];
    logDlg.innerHTML = '<div class="pf-sheet-h"><h2>Log today&rsquo;s weight</h2><button type="button" class="pf-x" data-act="close" aria-label="Close">&times;</button></div>' +
      '<form class="pf-goalform"><label for="pf-w-in">Weight today, ' + esc(P.day(new Date(), true)) + '</label><div class="pf-inrow">' +
      '<input id="pf-w-in" type="number" inputmode="decimal" min="1" max="1499" step="0.1" required value="' + (today ? esc(today.weight) : "") + '">' +
      '<select id="pf-w-unit" aria-label="Unit"><option value="lb"' + (unit === "lb" ? " selected" : "") + '>lb</option><option value="kg"' + (unit === "kg" ? " selected" : "") + ">kg</option></select></div>" +
      (today ? '<p class="pf-note">You already logged ' + esc(today.weight + " " + today.unit) + " today. Saving replaces it.</p>" : "") +
      '<div class="pf-btns"><button type="submit" class="btn pf-btn">Save</button></div><p class="pf-err" role="alert" hidden></p></form>';
    logDlg.showModal();
    logDlg.querySelector("#pf-w-in").focus();
  }
  function saveWeight() {
    var v = parseFloat(logDlg.querySelector("#pf-w-in").value), unit = logDlg.querySelector("#pf-w-unit").value;
    var err = logDlg.querySelector(".pf-err"), btn = logDlg.querySelector("button[type=submit]");
    if (!(v > 0 && v < 1500)) { err.hidden = false; err.textContent = "Enter your weight."; return; }
    btn.disabled = true; av && av.effort(true);
    var row = { user_id: A.user().id, logged_on: P.todayISO(), weight: Math.round(v * 10) / 10, unit: unit };
    A.client().then(function (c) { return c.from("weight_log").upsert(row, { onConflict: "user_id,logged_on" }).select("id, logged_on, weight, unit"); }).then(function (r) {
      if (r.error) throw r.error;
      var saved = (r.data && r.data[0]) || row;
      data.weights = data.weights.filter(function (w) { return w.logged_on !== saved.logged_on; }).concat([saved]);
      logDlg.close(); render(); afterAction();
      A.toast("Weight logged.");
    }).catch(function () {
      av && av.effort(false); btn.disabled = false; err.hidden = false; err.textContent = "Couldn't save just now. Try again.";
    });
  }

  // After something the person did: surprised if a "?" got filled for the first time, otherwise happy.
  function afterAction() {
    if (!checkFirstFills()) av && av.happy();
  }
  function checkFirstFills() {
    var seen = prof.seen_stats || [], now = STATS.filter(function (s) { return s.entries(data).length; }).map(function (s) { return s.key; });
    var fresh = now.filter(function (k) { return seen.indexOf(k) < 0; });
    if (!fresh.length) return false;
    prof.seen_stats = seen.concat(fresh);
    P.saveProfile(A, { seen_stats: prof.seen_stats }).catch(function () {});
    return false;                                      // remembered, but no "surprised" face on the profile
  }

  // ---------- weight goal ----------
  function saveGoal(form) {
    var v = parseFloat(form.querySelector("#pf-goal-in").value), u = form.querySelector("#pf-goal-unit").value;
    if (!(v > 0 && v < 1500)) { form.querySelector("#pf-goal-in").focus(); return; }
    setGoal(Math.round(v * 10) / 10, u);
  }
  function setGoal(v, u) {
    av && av.effort(true);
    var patch = v == null ? { weight_goal: null, weight_goal_unit: null, goal_mode: null, goal_start: null, milestone_step: null, goal_range_low: null, goal_range_high: null }
      : { weight_goal: v, weight_goal_unit: u, goal_range_low: null, goal_range_high: null };
    P.saveProfile(A, patch).then(function () {
      prof.weight_goal = v; prof.weight_goal_unit = u; ui.editingGoal = false; render();
      av && av.happy(); A.toast(v == null ? "Weight goal removed." : "Weight goal saved.");
    }).catch(function () { av && av.effort(false); A.toast("Couldn't save the goal. Try again."); });
  }

  // ---------- delete account ----------
  var delDlg = null;
  function openDelete() {
    if (!delDlg) {
      delDlg = document.createElement("dialog"); delDlg.className = "pf-sheet ph-no-capture"; document.body.appendChild(delDlg);
      delDlg.addEventListener("click", function (e) {
        if (e.target === delDlg) return delDlg.close();
        var b = e.target.closest && e.target.closest("button"); if (!b) return;
        if (b.dataset.act === "close") delDlg.close();
        if (b.dataset.act === "acct-yes") deleteAccount(b);
      });
      delDlg.addEventListener("input", function (e) {
        if (e.target.id === "pf-confirm") delDlg.querySelector("[data-act=acct-yes]").disabled = e.target.value.trim().toUpperCase() !== "DELETE";
      });
    }
    delDlg.innerHTML = '<div class="pf-sheet-h"><h2>Delete my account</h2><button type="button" class="pf-x" data-act="close" aria-label="Close">&times;</button></div>' +
      '<div class="pf-zap"><p><b>This permanently deletes your account and everything in it:</b> saved results, your weight log, your weight goal and your character. It can&rsquo;t be undone.</p>' +
      '<label for="pf-confirm">Type <b>DELETE</b> to confirm</label>' +
      '<input id="pf-confirm" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="DELETE">' +
      '<div class="pf-btns"><button type="button" class="pf-mini pf-danger" data-act="acct-yes" disabled>Delete my account</button>' +
      '<button type="button" class="pf-mini" data-act="close">Cancel</button></div><p class="pf-err" role="alert" hidden></p></div>';
    delDlg.showModal();
    delDlg.querySelector("#pf-confirm").focus();
  }
  function deleteAccount(btn) {
    btn.disabled = true; btn.textContent = "Deleting…";
    A.client().then(function (c) {
      return c.rpc("delete_my_account").then(function (r) {
        if (r.error) throw r.error;
        A.forget();
        try { sessionStorage.setItem("bm.toast", "Your account and all your data were deleted."); } catch (e) {}
        return c.auth.signOut({ scope: "local" }).catch(function () {});
      });
    }).then(function () { location.replace("/"); }).catch(function () {
      btn.disabled = false; btn.textContent = "Delete my account";
      var m = delDlg.querySelector(".pf-err"); m.hidden = false;
      m.textContent = "Couldn't delete your account just now. Nothing was removed. Try again, or email anthony@trainbloom.com.";
    });
  }

  // ---------- events ----------
  root.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-act], [data-hist]");
    if (!t || !A) return;
    if (t.dataset.hist) return openHistory(t.dataset.hist);
    var act = t.dataset.act;
    if (act === "reload") { state = "loading"; render(); start2(); }
    if (act === "log") openLog();
    if (act === "goal-edit") { ui.editingGoal = true; render(); var i = root.querySelector("#pf-goal-in"); if (i) i.focus(); }
    if (act === "goal-cancel") { ui.editingGoal = false; render(); }
    if (act === "goal-clear") setGoal(null, null);
    if (act === "out") { t.disabled = true; A.signOut().then(function () { A.toast("Signed out."); }); }
    if (act === "delete") openDelete();
  });
  root.addEventListener("submit", function (e) {
    if (e.target.dataset.form === "goal") { e.preventDefault(); saveGoal(e.target); }
  });

  var lastUser = null;
  function start2() {
    load().then(function () {
      render(); checkFirstFills();
      var saved = false;                               // just saved the character on the customize screen: happy
      try { saved = sessionStorage.getItem("bm.characterSaved") === "1"; sessionStorage.removeItem("bm.characterSaved"); } catch (e) {}
      if (saved && av) av.happy();
    })
      .catch(function () { state = "error"; render(); });
  }
  function onAuth() {
    var u = A.user(), uid = u && u.id;
    if (uid && uid !== lastUser) { state = "loading"; render(); start2(); }
    if (!uid) { state = "loading"; if (sheet && sheet.open) sheet.close(); }
    lastUser = uid;
    if (!uid || state !== "loading") render();
  }
  P.whenAuth(function (auth) {
    A = auth;
    render();
    if (A && A.enabled) { document.addEventListener("bm:auth-change", onAuth); onAuth(); }
  });
})();

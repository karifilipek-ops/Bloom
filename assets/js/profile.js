// The profile (/profile/): one page, the same however someone arrives (the Profile tab, "View in your profile" after a
// calculator save, a refresh). The room and the editable name, then the original two sections: Current goals (calorie
// and protein targets, goal weight) and Your stats (the weight trend and the stat tiles; tap one for its history),
// then Log today's weight. A save just made on a calculator only gets a brief highlight on the value it changed; the
// confirmation itself stays on the calculator.
// Inner screens (?view=): goals, results (the full history), settings, privacy. Character editing: /profile/character/.
// Data: saved_results, profiles, and weigh-ins through BMWeightStore (the same store as the Weight tab).
// Behind the accounts switch (auth.js). Progress photos and measurements are reached from the A9a entry (body-entry.js); reminders and Apple Health stay out of this beta.
(function () {
  var root = document.getElementById("profile");
  if (!root) return;
  var P = window.BMProfile, M = window.BMMembers, S = window.BMWeightStore, esc = P.esc, A = null, I = M.ICON;
  var BE = window.BMBodyEntry || { on: function () { return false; }, at: function () { return ""; }, mounted: function () {}, settingsRows: function () { return ""; } };   // A9a: photos and measurements entry (body-entry.js)
  function bodyAt(where) { return BE.at(where, { A: A }); }
  var VIEW = new URLSearchParams(location.search).get("view") || "";
  // each inner screen has its own title (and the h1 that matches it)
  var TITLES = { "": "Your profile", goals: "Current goals", results: "Saved results", settings: "Settings", privacy: "Privacy & support" };
  if (TITLES[VIEW] !== undefined) document.title = TITLES[VIEW] + " | Bodymath.io";

  // ---------- what each saved calculator result shows ----------
  var CALC = {
    tdee: { name: "Calorie goal", url: "/calorie-calculator-tdee/", icon: "tdee", group: "nutrition" },
    protein: { name: "Protein goal", url: "/protein-calculator-1/", icon: "protein", group: "nutrition" },
    fiber: { name: "Fiber target", url: "/fiber-calculator/", icon: "fiber", group: "nutrition" },
    creatine: { name: "Creatine dose", group: "nutrition" },   // retired 2026-12-21 (see archive/creatine-calculator/): no page or icon; kept so past saves keep their label
    diet_length: { name: "Diet length", url: "/how-long-should-i-diet-calculator/", icon: "diet", group: "nutrition" },
    one_rep_max: { name: "1RM", url: "/1-rep-max-calculator/", icon: "1rm", group: "training" },
    vo2_max: { name: "VO2 Max", url: "/vo2-max-calculator/", icon: "vo2", group: "training" },
    strength_standards: { name: "Strength level", icon: "strength", group: "training" },   // joined the 1RM calculator 2026-12-23 (archive/strength-standards-calculator/): no page; kept so past saves keep their label
    muscle_gain: { name: "Muscle potential", url: "/muscle-gain-potential-calculator/", icon: "muscle", group: "training" },
    rank: { name: "Where you rank", url: "/where-do-you-rank/", icon: "where-do-you-rank", group: "training" }
  };
  function unitOf(i) { return i && i.units === "metric" ? "kg" : "lb"; }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function view(r) {                                      // label, value, unit word, and what it was based on
    var R = r.results || {}, i = r.inputs || {}, c = CALC[r.calculator];
    if (!c) return null;
    var v = { key: r.calculator, label: c.name, icon: c.icon, url: c.url, date: new Date(r.calculated_at), row: r, value: "", unit: "", based: "" };
    if (r.calculator === "tdee") { if (!(R.g_cal || R.r_tdee)) return null; v.value = R.g_cal || R.r_tdee; v.unit = "cal"; v.long = "cal / day"; v.based = [R.g_rate, R.g_sub].filter(Boolean).join(" · "); }
    if (r.calculator === "protein") { if (!R.r_opt) return null; v.value = R.r_opt; v.unit = "g"; v.long = "g / day"; v.based = "Your target from the protein calculator"; }
    if (r.calculator === "fiber") { if (!R.r_target) return null; v.value = R.r_target; v.unit = "g"; v.long = "g / day"; v.based = R.r_range ? "Optimal range " + R.r_range + "\u00a0g/day" : "The adult minimum"; }
    if (r.calculator === "one_rep_max") { if (!R.r_1rm) return null; v.label = (i.lift && i.lift !== "other" ? cap(i.lift) + " 1RM" : "1RM"); v.lift = i.lift;
      v.value = R.r_1rm; v.unit = unitOf(i); v.long = unitOf(i); v.based = i.weight != null ? "Estimated 1-rep max from " + i.weight + " " + unitOf(i) + " × " + (i.reps || 1) + (+i.reps === 1 ? " rep" : " reps") : ""; }
    if (r.calculator === "vo2_max") { if (!R.r_vo2) return null; v.value = R.r_vo2; v.based = R.r_rating || ""; }
    if (r.calculator === "strength_standards") { if (!R.r_overall) return null; v.value = R.r_overall; v.based = "Overall level"; }
    if (r.calculator === "muscle_gain") { if (!R.r_pct) return null; v.value = R.r_pct + "%"; v.based = R.r_left || ""; }
    if (r.calculator === "creatine") { if (!R.r_dose) return null; v.value = R.r_dose; v.unit = "g"; v.long = "g / day"; }
    if (r.calculator === "diet_length") { if (!R.r_weeks) return null; v.value = R.r_weeks; v.unit = "wk"; v.long = "weeks"; }
    if (r.calculator === "rank") { if (!R.r_rank) return null; v.label = R.r_test || c.name; v.value = R.r_score || R.r_rank; v.based = R.r_score ? R.r_rank : ""; }
    return v;
  }
  function views() { return data.rows.map(view).filter(Boolean).sort(function (a, b) { return b.date - a.date; }); }
  function latest(key) { return views().filter(function (v) { return v.key === key; })[0] || null; }

  // ---------- the original Current goals and Your stats (as before the members redesign) ----------
  // Stats are "entered" (a number the person typed: weight, body fat) or "estimated" (calculated: TDEE, 1RM, strength,
  // VO2 max). Tapping one shows its history. Weigh-ins come from BMWeightStore, the same store as the Weight tab.
  var SRC = { tdee: "Calorie calculator", protein: "Protein calculator", vo2_max: "VO2 max calculator", one_rep_max: "1RM calculator",
    strength_standards: "Strength standards", muscle_gain: "Muscle gain calculator", creatine: "Creatine calculator", diet_length: "Diet length calculator" };
  var LIFT = { squat: "squat", bench: "bench", deadlift: "deadlift" };
  function decimals(v) { return Math.abs(v - Math.round(v)) < 1e-9 ? 0 : 1; }
  function calcDate(r) { return new Date(r.calculated_at); }
  function logDate(iso) { return new Date(iso + "T12:00:00"); }   // a calendar day, shown as that day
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
  // Each returns its entries, newest first: { date, value (number or null), text, unit, src, row | log }
  var STATS = [
    { key: "weight", label: "Weight", kind: "entered", url: null,
      entries: function (d) {                             // weigh-ins only: weights typed into calculators are not weigh-ins
        return d.weights.map(function (w) { return { date: logDate(w.date), value: +w.weight, unit: w.unit, src: w.note ? "Logged · " + w.note : "Logged", log: w }; });
      } },
    { key: "bodyfat", label: "Body fat", kind: "entered", url: "/calorie-calculator-tdee/",
      entries: function (d) {
        return d.rows.filter(function (r) { return r.inputs && r.inputs.bf != null && SRC[r.calculator]; }).map(function (r) {
          return { date: calcDate(r), value: +r.inputs.bf, unit: "%", src: SRC[r.calculator], row: r };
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
          return { date: calcDate(r), text: r.results.r_1rm, unit: unitOf(r.inputs), lift: LIFT[(r.inputs || {}).lift], based: inputsLine(r), row: r };
        });
      } },
    { key: "strength", label: "Strength", kind: "estimated", url: "/1-rep-max-calculator/",
      entries: function (d) {
        // a level for one lift (1RM calculator), or the overall level the old Strength Standards calculator gave
        return d.rows.filter(function (r) { return r.results && (r.calculator === "one_rep_max" && r.results.r_level || r.calculator === "strength_standards" && r.results.r_overall); }).map(function (r) {
          var lift = r.results.r_level && LIFT[(r.inputs || {}).lift];
          return { date: calcDate(r), text: r.results.r_level || r.results.r_overall, unit: "", based: [lift ? lift.charAt(0).toUpperCase() + lift.slice(1) : "", inputsLine(r)].filter(Boolean).join(" · "), row: r };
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
    { key: "calories", label: "Calorie goal", unit: "cal / day", url: "/calorie-calculator-tdee/", set: "Set calorie goal",
      entries: function (d) {
        return d.rows.filter(function (r) { return r.calculator === "tdee" && r.results && (r.results.g_cal || r.results.r_tdee); }).map(function (r) {
          return { date: calcDate(r), text: r.results.g_cal || r.results.r_tdee, unit: "cal / day", based: inputsLine(r), row: r };
        });
      } },
    { key: "protein", label: "Protein goal", unit: "g / day", url: "/protein-calculator-1/", set: "Set protein goal",
      entries: function (d) {
        return d.rows.filter(function (r) { return r.calculator === "protein" && r.results && r.results.r_opt; }).map(function (r) {
          var i = r.results; return { date: calcDate(r), text: i.r_opt, unit: "g / day", based: [i.r_min && i.r_max ? "range " + i.r_min + "–" + i.r_max + " g" : "", inputsLine(r)].filter(Boolean).join(" · "), row: r };
        });
      } }
  ];
  // a smaller "Estimated" row, shown once that calculator has been saved; tap for history
  var EXTRAS = [
    { key: "muscle", label: "Muscle gain potential",
      entries: function (d) {
        return d.rows.filter(function (r) { return r.calculator === "muscle_gain" && r.results && r.results.r_pct; }).map(function (r) {
          return { date: calcDate(r), text: r.results.r_pct + "%", unit: "of your potential", based: [r.results.r_left, inputsLine(r)].filter(Boolean).join(" · "), row: r };
        });
      } },
    { key: "rank", place: "stats", label: "Where you rank", tag: "Latest", url: "/where-do-you-rank/", icon: "where-do-you-rank",
      entries: function (d) {
        return d.rows.filter(function (r) { return r.calculator === "rank" && r.results && r.results.r_rank; }).map(function (r) {
          return { date: calcDate(r), text: r.results.r_test, unit: r.results.r_rank.charAt(0).toLowerCase() + r.results.r_rank.slice(1), based: r.results.r_score || "", row: r };
        });
      } }
  ];
  function D() { return { rows: data.rows, weights: S.entries }; }
  function sorted(list) { return list.sort(function (a, b) { return b.date - a.date; }); }
  function statLabel(s, e) { return s.key === "onerm" && e && e.lift ? "1RM " + e.lift : s.label; }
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
  // the line icon set (assets/icons/*.svg); a retired calculator (Creatine) has none, so an empty slot keeps the row aligned
  function icon(name) { return name ? '<img src="/assets/icons/' + name + '.svg" alt="">' : '<span aria-hidden="true" style="width:26px;height:26px;flex:none"></span>'; }
  function valTxt(v, long) { return v.value + (v.unit ? " " + (long && v.long ? v.long : v.unit) : ""); }

  // ---------- weight ----------
  // the unit chosen in Settings (or on Weight) wins; then the last weigh-in's unit; then lb. Every weight on Profile
  // (trend, today's weigh-in, goals) is shown in it, converted where it was saved in the other unit.
  function weightUnit() { var l = S.entries[S.entries.length - 1]; return prof.preferred_unit || (l && l.unit) || prof.weight_goal_unit || "lb"; }
  function inUnit(v, from, to) { return Math.round(P.toUnit(+v, from || to, to) * 10) / 10; }
  // Shown once the latest weigh-in is more than 14 days old (BMTrend STALE_DAYS): the trend holds, the pace hides (D30, A8).
  var LAST_WEIGHIN_AGO = function (n) { return "Last weigh-in " + n + " days ago"; };
  function trendNow() {
    if (!window.BMTrend || S.entries.length < 3) return null;
    var LB = BMTrend.KG_PER_LB, u = weightUnit();
    var r = BMTrend.compute(S.entries.map(function (e) { return { date: e.date, kg: e.unit === "kg" ? +e.weight : e.weight * LB }; }), { today: P.todayISO() });
    var conv = function (kg) { return u === "kg" ? kg : kg / LB; };
    // the last 30 real days, so this sparkline and the Weight chart end on the same date (the grow animation matches them)
    var last = r.days.filter(function (d) { return !d.held; }).slice(-30);
    return { value: conv(r.trend), unit: u, perWeek: r.weeklyRate != null ? conv(r.weeklyRate) : null, stale: r.stale, daysSince: r.daysSince,
      series: last.map(function (d) { return conv(d.filtered); }), dates: last.map(function (d) { return d.date; }) };
  }
  function spark(vals, dates) {                           // the 30-day trend as a soft area and a line, a dot on today
    if (!vals || vals.length < 2) return "";
    var W = 200, H = 70, pad = 6, lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    if (hi - lo < 1) { var mid = (hi + lo) / 2; lo = mid - 0.5; hi = mid + 0.5; }
    var n = vals.length, pts = vals.map(function (v, i) { return [W * i / (n - 1), pad + (H - 2 * pad) * (hi - v) / (hi - lo)]; });
    var dx = [], m = [], t = [], i;
    for (i = 0; i < n - 1; i++) { dx.push(pts[i + 1][0] - pts[i][0]); m.push((pts[i + 1][1] - pts[i][1]) / dx[i]); }
    t.push(m[0]);
    for (i = 1; i < n - 1; i++) t.push(m[i - 1] * m[i] <= 0 ? 0 : 3 * (dx[i - 1] + dx[i]) / ((2 * dx[i] + dx[i - 1]) / m[i - 1] + (dx[i] + 2 * dx[i - 1]) / m[i]));
    t.push(m[n - 2]);
    var f = function (x) { return x.toFixed(1); }, d = "M" + f(pts[0][0]) + " " + f(pts[0][1]);
    for (i = 0; i < n - 1; i++) { var h = dx[i] / 3; d += "C" + f(pts[i][0] + h) + " " + f(pts[i][1] + t[i] * h) + " " + f(pts[i + 1][0] - h) + " " + f(pts[i + 1][1] - t[i + 1] * h) + " " + f(pts[i + 1][0]) + " " + f(pts[i + 1][1]); }
    var e = pts[n - 1], VW = W + 6;
    // the points carry their dates so the Profile <-> Weight motion can move each day's point (members.js); the end dot
    // is drawn outside the stretched SVG so it stays round at any card width
    var data = dates ? ' data-pts="' + esc(JSON.stringify(pts.map(function (p, i) { return [dates[i], +p[0].toFixed(1), +p[1].toFixed(1)]; }))) + '" data-base="' + H + '"' : "";
    return '<span class="mb-sparkbox"><svg class="mb-spark" viewBox="0 0 ' + VW + " " + H + '" preserveAspectRatio="none" aria-hidden="true"><path class="f" d="' + d + "L" + W + " " + H + "L0 " + H + 'Z"/>' +
      '<path class="l" d="' + d + '"' + data + '/></svg><i class="mb-sparkdot" style="left:' + (100 * e[0] / VW).toFixed(2) + "%;top:" + (100 * e[1] / H).toFixed(2) + '%"></i></span>';
  }
  function one(v) { return P.fmtNum(v, 1); }

  // ---------- state ----------
  // hl: the tile a calculator save (or a weigh-in) just changed, highlighted briefly in place: { key, at }
  var data = { rows: [] }, prof = null, state = "loading", hl = null;
  // saved_results holds at most 1,000 rows per account (the database's cap), read in one request
  var SAVED_CAP = 1000, SAVED_CAP_NOTE = "Showing your latest 1,000 saved results.";
  // the newest SAVED_CAP saved results; a full window (data.full) means older ones may exist beyond it
  function readSaved(c) { return c.from("saved_results").select("id, calculator, inputs, results, calculated_at").order("calculated_at", { ascending: false }).range(0, SAVED_CAP - 1); }
  function load() {
    var uid = A.user() && A.user().id;
    // members beta: invite-only (the database refuses anyone else's reads and writes; this picks the screen)
    return M.memberAllowed(A).then(function (m) {
      if (!m.member) { var e = new Error("invite"); e.invite = m.error ? "error" : "invite"; throw e; }
      return A.client();
    }).then(function (c) {
      return Promise.all([
        // one page: the database keeps at most SAVED_CAP saved results per account, so this is all of them
        readSaved(c),
        P.loadProfile(A), S.open(A)
      ]);
    }).then(function (res) { return new Promise(function (ok) { M.whenStill(function () { ok(res); }); }); }).then(function (res) {
      if (res[0].error) throw res[0].error;
      if (!A.user() || A.user().id !== uid) { var x = new Error("stale"); x.stale = true; throw x; }   // answered after a sign-out or switch: dropped
      data = { rows: res[0].data || [] }; data.full = data.rows.length >= SAVED_CAP; prof = res[1]; state = "ready";
      if (data.rows.length < SAVED_CAP && A.unblockQueue) A.unblockQueue("limit");   // there is room: saves held back for space go now
      if (!prof.preferred_unit && S.settings && S.settings.preferred_unit) prof.preferred_unit = S.settings.preferred_unit;   // read with the weight store's settings
    });
  }

  var room = null;
  function dropRoom() { if (room) { room.destroy(); room = null; } }
  // Signed out: the same room, with the first character in it, over the sign-in box. It walks about and answers a tap, as a member's does.
  var guest = null;
  function dropGuest() { if (guest) { guest.destroy(); guest = null; } }
  function guestRoom() {
    var box = root.querySelector(":scope > .pf-signin"); if (!box) return;
    if (!guest) { guest = window.BMRoom.mount(window.BMCharacters.normalize({})); guest.el.classList.add("pf-guest"); }
    if (guest.el.nextElementSibling !== box) root.insertBefore(guest.el, box);
  }
  function name() { return prof.display_name || A.firstName() || "You"; }

  // ---------- render ----------
  function render() { return P.keepFocus(root, draw0); }
  function draw0() {
    if (!(M.holding && M.holding(root))) P.setBusy(root, false);   // loading() marks it busy again
    if (state !== "ready" || !A || !A.enabled || !A.user()) dropRoom();
    if (A && (!A.enabled || A.user())) dropGuest();
    if (!A || !A.enabled) { M.unshell(); return P.notAvailable(root); }
    if (!A.known()) return P.loading(root);
    if (!A.user()) { M.unshell(); P.signInPanel(root, A, "Sign in to make it yours"); return guestRoom(); }
    if (state === "invite" || state === "inviteerr") return M.inviteOnly(root, state === "inviteerr", A);
    if (state === "loading") return P.loading(root, "Loading your profile");   // the tabs wait for the membership answer
    M.shell(A, { tab: "profile", back: VIEW === "privacy" ? "/profile/?view=settings" : VIEW ? "/profile/" : null });
    if (state === "error") {
      root.innerHTML = '<div class="mb-page">' + P.srH1(TITLES[VIEW]) + '<div class="mb-card mb-center"><p class="mb-note">Couldn&rsquo;t load your profile.</p><button type="button" class="mb-btn" data-act="reload">Try again</button></div></div>';
      return;
    }
    if (VIEW === "goals") return draw(goalsView());
    if (VIEW === "results") return draw(resultsView());
    if (VIEW === "settings") return draw(settingsView(), function () { mountSettingsAvatar(); checkHealthConsent(); });
    if (VIEW === "privacy") return draw(privacyView());
    drawnDay = P.todayISO();
    draw(homeView(), mountRoom, "pf-page");
    var wc = root.querySelector("#mb-wcard");
    if (wc) { M.growMark("profile", wc, wc.querySelector(".mb-spark")); M.growIn("profile", wc, wc.querySelector(".mb-spark")); }
    BE.mounted(root, { A: A });
    showHighlight();
  }
  // A tab left open overnight: on return, a new day redraws the main view so "Logged today" and "+ Log today's weight"
  // follow the date (the same rule as the tracker, W2). It has no typed fields; it waits while a sheet is open, and the
  // other views (settings has a form) are left alone.
  var drawnDay = null;
  function dayCheck() {
    if (document.visibilityState === "hidden" || state !== "ready" || VIEW || !drawnDay || !A || !A.user()) return;
    if (P.todayISO() !== drawnDay && !document.querySelector("dialog.mb-sheet[open]")) render();
  }
  document.addEventListener("visibilitychange", dayCheck);
  window.addEventListener("pageshow", dayCheck);
  window.addEventListener("focus", dayCheck);
  function draw(html, after, cls) {
    root.classList.toggle("pf-home", cls === "pf-page");  // the main view ends 28px above the tab bar
    root.innerHTML = '<div class="mb-page' + (cls ? " " + cls : "") + '">' + html + "</div>";
    if (after) after();
  }

  // ---------- the main profile: the room and name, then the weight panel, Current goals and Your stats ----------
  // One page whichever way it is reached (a calculator save, a tab, a refresh); a value just saved is ringed briefly.
  function homeView() {
    var d = D();
    var h = '<section class="mb-hero" id="mb-hero"><h1 class="sr-only" tabindex="-1">Your profile</h1><div class="mb-roomslot"></div>' +
      '<a class="mb-name" href="/profile/character/"><span class="pf-nametext">' + esc(name()) + '</span><span class="pf-editchar">' + M.lic("pen", 20, "pf-namepen") + "<span>Edit character</span></span></a></section>";
    h += weightCard();
    h += bodyAt("weight");

    // current goals: weight, calories and protein, one column each; each opens its own editor. Above Your stats (Tony,
    // P12): the targets come first, the measured numbers after them
    var cols = goalCols(d);
    h += '<div class="mb-sechead"><h2 class="mb-sec">Current goals</h2>' + (cols.some(function (c) { return c.on; }) ? '<a class="pf-headlink" href="/profile/?view=goals">Edit &rsaquo;</a>' : "") + "</div>";
    h += '<div class="mb-list pf-goalrow mb-night">' + cols.map(function (c) {
      return '<a class="pf-gcol' + (c.on ? "" : " pf-gset") + '" href="' + c.url + '" data-hl="' + c.hl + '">' + '<span class="pf-gk">' + c.label + "</span>" +
        (c.on ? '<span class="pf-gv' + (c.range ? " pf-grange" : "") + '">' + esc(c.value) + '</span><span class="pf-gu">' + esc(c.unit) + "</span>"
              : '<span class="pf-gv pf-plus" aria-hidden="true">+</span><span class="pf-gu">Set goal</span>') + "</a>";
    }).join("") + "</div>";
    h += bodyAt("goals");
    // your stats: the same five rows from the first visit; a value opens its history, a + opens its calculator
    h += '<div class="mb-sechead"><h2 class="mb-sec">Your stats</h2>' + (data.rows.length ? '<a class="pf-headlink" href="/profile/?view=results"><span data-hl="results">History &rsaquo;</span></a>' : "") + "</div>";
    h += '<div class="mb-list pf-statlist">';
    STATS.forEach(function (s) {
      if (s.key === "weight") return;                     // weight has its own panel above
      var e = sorted(s.entries(d))[0], label = s.key === "onerm" && e && e.lift ? cap(e.lift) + " 1RM" : s.label;
      var lab = '<span class="mb-rl">' + esc(label) + "</span>";
      h += e
        ? '<button type="button" class="mb-row" data-hist="s:' + s.key + '" data-hl="s:' + s.key + '">' + M.lic(STAT_LIC[s.key], 26) + lab + '<span class="mb-rv">' + valHTML(e) + '<span class="sr-only">. Show history</span></span>' + I.chev + "</button>"
        : '<a class="mb-row pf-add" href="' + s.url + '" aria-label="' + esc("Add your " + label) + '">' + M.lic(STAT_LIC[s.key], 26) + lab + '<span class="pf-plus" aria-hidden="true">+</span></a>';
    });
    // the latest of a calculator that has no stat row of its own but a place under Your stats (Where Do You Rank?):
    // shown once one is saved, its history on a tap
    EXTRAS.forEach(function (x) {
      var e = x.place === "stats" && sorted(x.entries(d))[0];
      if (!e) return;
      h += '<button type="button" class="mb-row" data-hist="x:' + x.key + '" data-hl="x:' + x.key + '">' + M.lic(x.icon, 26) + '<span class="mb-rl">' + esc(x.label) +
        "<small>" + esc(e.text + (e.unit ? " " + e.unit : "")) + '</small></span><span class="sr-only">. Show history</span>' + I.chev + "</button>";
    });
    h += "</div>";
    h += bodyAt("stats");

    return h;
  }
  // The weight panel: the trend once the tracker has one (until then the latest weigh-in), and the day's action under it.
  // It is the card that grows into Weight's chart and back (#mb-wcard). A trend and a scale reading are never mixed up:
  // with a trend, today's confirmation names the scale weight.
  function weightCard() {
    var tr = trendNow(), today = S.find(P.todayISO()), n = S.entries.length;
    // its title stands outside the panel, like Current goals' and Your stats' (Tony, 2026-12-31)
    var h = '<div class="mb-sechead"><h2 class="mb-sec">Weight trend</h2>' + (tr ? '<a class="pf-headlink" href="/trending-weight-tracker/" data-grow="1">30 days &rsaquo;</a>'
      : n ? '<a class="pf-headlink" href="/trending-weight-tracker/?view=logbook">Logbook &rsaquo;</a>' : "") + "</div>" +
      '<section class="mb-card mb-wcard mb-night" id="mb-wcard" data-hl="s:weight">';
    if (tr) {
      var pw = tr.perWeek, pace = tr.stale ? "—" : pw == null ? "Pace after a week of weigh-ins" : (Math.abs(pw) < 0.05 ? "Steady" : (pw < 0 ? "-" : "+") + one(Math.abs(pw)) + " " + tr.unit + " / week");
      h +=
        // its name is its visible text (the number, unit and pace), with a few hidden words around it
        '<a class="mb-wtop" href="/trending-weight-tracker/" data-grow="1" style="color:inherit;text-decoration:none"><span class="sr-only">Weight trend </span><div class="mb-wnum"><div class="mb-big">' + one(tr.value) + "<small>" + tr.unit + '</small></div><div class="mb-pace">' + esc(pace) + '</div></div><span class="sr-only">. Open the weight tracker</span>' + spark(tr.series, tr.dates) + "</a>" +
        (tr.stale ? '<p class="mb-note pf-wnote">' + esc(LAST_WEIGHIN_AGO(tr.daysSince)) + "</p>" : "");
    } else if (n) {
      var l = S.entries[n - 1], lu = weightUnit();
      h += '<div class="mb-big pf-wlast">' + one(inUnit(l.weight, l.unit, lu)) + "<small>" + esc(lu) + "</small></div>" +
        '<p class="mb-note pf-wnote">' + (n === 2 ? "Log one more day to see your trend." : "Log a few more days to see your trend.") + "</p>";
    } else {
      h += '<p class="pf-wfirst">Your first weigh-in</p><p class="mb-note pf-wnote">Log a few days to see your trend.</p>';
    }
    if (today) h += '<div class="mb-logged">' + I.tick + "<span>" + (tr ? esc(one(inUnit(today.weight, today.unit, tr.unit)) + " " + tr.unit) + " logged today" : "Logged today") + '</span><button type="button" data-act="log" data-date="' + today.date + '">Edit</button></div>';
    else h += '<button type="button" class="mb-btn" data-act="log"' + (n ? "" : ' data-mode="first"') + ">+ " + (n ? "Log today&rsquo;s weight" : "Log my first weight") + "</button>";
    return h + "</section>";
  }
  function valHTML(e) {                                   // "18%", "2,740 cal", "297 lb", "Intermediate": the unit in small type
    if (e.text == null) return esc(P.fmtNum(e.value, decimals(e.value))) + (e.unit === "%" ? "%" : " <small>" + esc(e.unit) + "</small>");
    return esc(e.text) + (e.unit ? " <small>" + esc(e.unit) + "</small>" : "");
  }
  // Goal weight (or a maintain range) from the tracker, calories and protein from their latest saves.
  function goalCols(d) {
    var wu = weightUnit(), gu = prof.weight_goal_unit || wu, wg = prof.weight_goal, w = { label: "Weight", url: "/trending-weight-tracker/?view=goal", hl: "g:weight", unit: wu };
    if (prof.goal_mode === "maintain" && prof.goal_range_low != null) {
      var lo = inUnit(prof.goal_range_low, gu, wu), hi = inUnit(prof.goal_range_high, gu, wu);
      w.on = true; w.range = true; w.value = P.fmtNum(lo, decimals(lo)) + "–" + P.fmtNum(hi, decimals(hi));
    } else if (wg != null) { var g1 = inUnit(wg, gu, wu); w.on = true; w.value = P.fmtNum(g1, decimals(g1)); }
    var out = [w];
    GOALS.forEach(function (g) {
      var e = sorted(g.entries(d))[0];
      out.push({ label: g.key === "calories" ? "Calories" : "Protein", url: g.url, hl: "g:" + g.key, on: !!e, value: e ? e.text : "", unit: g.unit });
    });
    return out;
  }
  // the five stat rows' pixel glyphs: 12 x 12 art drawn at 24px (two screen pixels per art pixel, like the gear and lock)
  // Your stats row icons: the tool icon family (assets/icons; P12), the calculator's own icon where it has one
  var STAT_LIC = { bodyfat: "bodyfat", tdee: "tdee", onerm: "1rm", strength: "strength", vo2: "vo2" };

  // ---------- the brief highlight on a value just saved (a calculator save, or a weigh-in) ----------
  // Calculators without a row here (fiber, muscle gain, creatine, diet length) point at History (all saved results).
  var HL_FOR = { tdee: "g:calories", protein: "g:protein", one_rep_max: "s:onerm", strength_standards: "s:strength", vo2_max: "s:vo2", rank: "x:rank" }, HL_MS = 2600;
  function showHighlight() {
    if (!hl) return;
    var el = root.querySelector('[data-hl="' + hl.key + '"]');
    if (hl.at == null) {                                  // from "View in your profile": in view first, then the ring
      if (!el) { hl = null; return; }
      if (!hl.revealing) { hl.revealing = true; reveal(el, function () { if (hl) { hl.at = Date.now(); showHighlight(); } }); }
      return;
    }
    var gone = Date.now() - hl.at;
    if (gone >= HL_MS) { hl = null; return; }
    if (!el) return;
    el.classList.add("pf-hl"); el.style.animationDelay = -gone + "ms";   // a redraw mid-way carries on where it was
    setTimeout(function () { el.classList.remove("pf-hl"); el.style.animationDelay = ""; }, HL_MS - gone);   // reduced motion: the ring is still, so it is taken off here
  }

  // The least scroll that shows the whole element above the tab bar (16px clear), smooth unless reduced motion; then go on.
  function reveal(el, then) {
    var tabs = document.querySelector(".mb-tabs"), low = innerHeight - (tabs ? tabs.getBoundingClientRect().height : 0) - 16, high = 16;
    var r = el.getBoundingClientRect(), dy = r.bottom > low ? Math.min(r.bottom - low, r.top - high) : r.top < high ? r.top - high : 0;
    if (Math.abs(dy) < 1) return then();
    var smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches, done = false;
    function fin() { if (done) return; done = true; window.removeEventListener("scrollend", fin); then(); }
    window.addEventListener("scrollend", fin);
    window.scrollBy({ top: dy, behavior: smooth ? "smooth" : "auto" });
    setTimeout(fin, smooth ? 1000 : 50);                  // browsers without scrollend
  }

  // ---------- history sheet: tap a goal or a stat ----------
  var sheet = null, sheetKey = null, confirmId = null;
  // like BMMembers.sheet: a tap outside closes it only when the press also started outside, and not in the first
  // moments after opening (the second tap of a double tap on the row that opened it lands on the backdrop)
  var sheetOpenedAt = 0, sheetDownOut = false;
  function sheetGuardMs() { return window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches ? 300 : 650; }
  function openHistory(key) {
    sheetKey = key; confirmId = null;
    if (!sheet) {
      sheet = document.createElement("dialog"); sheet.className = "pf-sheet ph-no-capture"; sheet.id = "pf-sheet";
      sheet.setAttribute("aria-labelledby", "pf-sheet-title");     // named by its visible heading
      document.body.appendChild(sheet);
      sheet.addEventListener("pointerdown", function (e) { sheetDownOut = e.target === sheet; });
      sheet.addEventListener("click", onSheetClick);
      sheet.addEventListener("close", function () {
        var k = sheetKey; sheetKey = null;
        // its opener was redrawn while it was open (a delete): focus the same row again, or the page's heading
        setTimeout(function () {
          var a = document.activeElement;
          if (a && a !== document.body && document.contains(a)) return;
          var t = (k && root.querySelector('[data-hist="' + k + '"]')) || root.querySelector("h1");
          if (t) { if (t.tagName === "H1" && !t.hasAttribute("tabindex")) t.setAttribute("tabindex", "-1"); t.focus({ preventScroll: true }); }
        }, 0);
      });
    }
    drawHistory();
    if (sheetKey && !sheet.open) { sheet.showModal(); sheetOpenedAt = performance.now(); sheetDownOut = false; }
  }
  function historyFor(key) {
    var kind = key.slice(0, 1), k = key.slice(2);
    var def = (kind === "g" ? GOALS : kind === "x" ? EXTRAS : STATS).filter(function (x) { return x.key === k; })[0];
    return { def: def, kind: kind === "s" ? def.kind : "estimated", es: def ? sorted(def.entries(D())) : [] };
  }
  function drawHistory() {
    if (!sheet || !sheetKey) return;
    var h = historyFor(sheetKey), es = h.es;
    if (!es.length) { if (sheet.open) sheet.close(); sheetKey = null; return; }
    var title = sheetKey === "s:onerm" ? statLabel(h.def, es[0]) : h.def.label;
    var html = '<div class="pf-sheet-h"><h2 id="pf-sheet-title" tabindex="-1">' + esc(title) + '</h2><button type="button" class="pf-x" data-act="close" aria-label="Close">&times;</button></div>' +
      '<p class="pf-note">' + (h.kind === "entered" ? "Entered: numbers you typed in. The change is from the entry before." : "Estimated: calculated from what you entered, shown under each value.") + "</p><ol class=\"pf-hist\">";
    es.forEach(function (e, i) {
      var id = e.log ? "w:" + e.log.date : "r:" + e.row.id;
      if (confirmId === id) {
        html += '<li class="pf-ask" data-id="' + esc(id) + '"><p>' + esc(confirmText(e)) + '</p><div class="pf-btns">' +
          '<button type="button" class="pf-mini pf-danger" data-act="del-yes" data-id="' + esc(id) + '">Delete</button><button type="button" class="pf-mini" data-act="del-no" data-id="' + esc(id) + '">Cancel</button></div></li>';
        return;
      }
      var label = sheetKey === "s:onerm" ? (e.lift ? "1RM " + e.lift : "1RM") + " · " : "";
      html += '<li data-id="' + esc(id) + '"' + (sheetKey === "x:rank" ? ' class="pf-long"' : "") + '><div class="pf-h1"><span class="pf-d">' + esc(P.day(e.date, true)) + '</span><span class="pf-v">' + esc(shown(e)) + "</span>" +
        (h.kind === "entered" ? '<span class="pf-c">' + esc(change(e, es[i + 1])) + "</span>" : "") +
        '<button type="button" class="pf-del" data-act="del" data-id="' + esc(id) + '" aria-label="' + esc("Delete " + P.day(e.date, true) + ", " + shown(e)) + '">' + TRASH + "</button></div>" +
        '<div class="pf-h2">' + esc(label + (h.kind === "entered" ? e.src : (e.based || SRC[e.row.calculator]))) + "</div></li>";
    });
    sheet.innerHTML = html + "</ol>";
  }
  function confirmText(e) {
    if (e.log) return "Delete the weight you logged on " + P.day(e.date, true) + "?";
    var r = e.row, also = STATS.filter(function (s) { return s.entries({ rows: [r], weights: [] }).length; }).map(function (s) { return s.label.toLowerCase(); });
    GOALS.concat(EXTRAS).forEach(function (g) { if (g.entries({ rows: [r], weights: [] }).length) also.push(g.label.toLowerCase()); });
    return "Delete the " + SRC[r.calculator] + " save from " + P.day(e.date, true) + "?" +
      (also.length > 1 ? " It also removes this save's " + also.join(", ") + "." : "");
  }
  function cssq(v) { return String(v).replace(/["\\]/g, "\\$&"); }
  function focusIn(sel) { var t = sheet && sheet.querySelector(sel); if (t) t.focus({ preventScroll: true }); }
  var TRASH = '<svg width="16" height="16" viewBox="0 0 8 8" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M3 0h2v1h-2zM1 1h6v1h-6zM2 2h4v6h-4zM3 3v4h2v-4z"/></svg>';
  function onSheetClick(e) {
    if (e.target === sheet) {                              // tap outside the panel
      var was = sheetDownOut; sheetDownOut = false;
      if (was && performance.now() - sheetOpenedAt > sheetGuardMs()) sheet.close();
      return;
    }
    var b = e.target.closest && e.target.closest("button"); if (!b) return;
    var li = b.closest("[data-id]"), id = li && li.dataset.id;
    if (b.dataset.act === "close") sheet.close();
    // focus stays with the entry: Delete? asks on its Cancel button, Cancel goes back to its delete button
    if (b.dataset.act === "del") { confirmId = id; drawHistory(); focusIn('[data-act="del-no"][data-id="' + cssq(id) + '"]'); }
    if (b.dataset.act === "del-no") { confirmId = null; drawHistory(); focusIn('[data-act="del"][data-id="' + cssq(id) + '"]'); }
    if (b.dataset.act === "del-yes") {
      b.disabled = true;
      var rid = id.slice(2);
      // weigh-ins go through the shared weight store (the Weight tab sees the change too)
      (id.slice(0, 1) === "w" ? S.remove(rid) : A.client().then(function (c) { return c.from("saved_results").delete().eq("id", rid); }).then(function (r) {
        if (r.error) throw r.error;
        data.rows = data.rows.filter(function (x) { return x.id !== rid; });
      })).then(function () {
        var ids = Array.prototype.map.call(sheet.querySelectorAll("li[data-id]"), function (x) { return x.dataset.id; }), at = ids.indexOf(id);
        if (A.unblockQueue) A.unblockQueue("limit");        // space was made: a save held back for it goes now
        confirmId = null; render(); drawHistory(); A.toast("Deleted.");
        if (id.slice(0, 1) === "r" && data.full) refillSaved();   // a full window of saved results: refill it (see refillSaved)
        // after a delete: the next entry's delete button (the last one if it was last), or the heading
        if (!sheet.open) return;
        var dels = sheet.querySelectorAll(".pf-del"), t = dels[Math.min(at, dels.length - 1)] || sheet.querySelector("#pf-sheet-title");
        if (t) t.focus({ preventScroll: true });
      })
        .catch(function () { b.disabled = false; A.toast("Couldn't delete that. Try again."); });
    }
  }

  function mountRoom() {
    var slot = root.querySelector(".mb-roomslot"); if (!slot) return;
    var spec = window.BMCharacters.normalize(prof.character || {});
    if (!room) { room = window.BMRoom.mount(spec); room.el.id = "pf-avatar"; } else room.set(spec);
    slot.appendChild(room.el);
  }

  // ---------- Current goals (40) ----------
  function goalsView() {
    var tr = trendNow(), wu = weightUnit(), gu = prof.weight_goal_unit || wu, wg = prof.weight_goal == null ? null : inUnit(prof.weight_goal, gu, wu), h = '<h1 class="mb-title">Current goals</h1>';
    h += '<section class="mb-card mb-main"><div class="mb-kline"><h2 class="mb-k">Weight goal</h2><a href="/trending-weight-tracker/?view=goal" style="color:var(--mb-ink);text-decoration:underline;text-underline-offset:4px">' + (wg != null || prof.goal_range_low != null ? "Edit" : "Set") + "</a></div>";
    if (prof.goal_mode === "maintain" && prof.goal_range_low != null) {
      h += '<div class="mb-big" style="margin-top:14px">' + one(inUnit(prof.goal_range_low, gu, wu)) + "&ndash;" + one(inUnit(prof.goal_range_high, gu, wu)) + "<small>" + esc(wu) + "</small></div><p class=\"mb-note\">Keep your trend weight inside this range.</p>";
    } else if (wg != null) {
      h += '<div class="mb-big" style="margin-top:14px">' + esc(P.fmtNum(+wg, Math.abs(wg - Math.round(wg)) > 1e-9 ? 1 : 0)) + "<small>" + esc(wu) + "</small></div>";
      if (tr) {
        var gap = P.toUnit(+wg, wu, tr.unit) - tr.value, pw = tr.perWeek, toward = pw != null && Math.abs(pw) >= 0.05 && (gap < 0) === (pw < 0);
        h += '<p class="mb-note">' + one(Math.abs(gap)) + " " + tr.unit + " from your current trend weight.</p>" +
          '<div class="mb-kline" style="border-top:1px solid var(--mb-edge);margin-top:14px;padding-top:12px"><span class="mb-note" style="margin:0;color:var(--mb-ink)">Current pace</span><span class="mb-note" style="margin:0;color:var(--mb-ink)">' +
          (tr.stale ? "—" : pw == null ? "Not yet" : (pw < 0 ? "-" : "+") + one(Math.abs(pw)) + " " + tr.unit + " / week") + "</span></div>";
        if (toward) {
          var weeks = Math.abs(gap / pw), when = new Date(Date.now() + weeks * 7 * 864e5);
          var part = when.getDate() <= 10 ? "Early" : when.getDate() <= 20 ? "Mid" : "Late";
          h += '<div class="mb-kline"><span class="mb-note" style="margin:6px 0 0;color:var(--mb-ink)">Estimated arrival</span><span class="mb-note" style="margin:6px 0 0;color:var(--mb-ink)">' + part + " " + when.toLocaleDateString("en-US", { month: "long" }) + "</span></div>" +
            '<p class="mb-note" style="font-size:17px">If this pace continues. This estimate changes as you log more weigh-ins.</p>';
        } else h += '<p class="mb-note" style="font-size:17px">An arrival estimate appears once your trend is moving toward the goal.</p>';
      } else h += '<p class="mb-note">Log a few weigh-ins to see how far you are from it.</p>';
    } else h += '<p class="mb-note">No weight goal yet. Set one in the weight tracker.</p>';
    h += '<a class="mb-btn" href="/trending-weight-tracker/">Open weight tracker</a></section>';
    var cal = latest("tdee"), pro = latest("protein");
    h += '<h2 class="mb-sec">Daily targets</h2><div class="mb-list">' +
      (cal ? targetRow(cal) : '<a class="mb-row" href="/calorie-calculator-tdee/">' + icon("tdee") + '<span class="mb-rl">Calorie goal<small>Not set yet</small></span><span class="mb-rv">Find it</span>' + I.chev + "</a>") +
      (pro ? targetRow(pro) : '<a class="mb-row" href="/protein-calculator-1/">' + icon("protein") + '<span class="mb-rl">Protein goal<small>Not set yet</small></span><span class="mb-rv">Find it</span>' + I.chev + "</a>") +
      '</div><p class="mb-note">Tap a target to open its calculator. Save a new result to change your goal.</p>' +
      '<p class="mb-note pf-clearnote">' + GOALS_CLEAR_NOTE + "</p>";
    return h;
  }
  var GOALS_CLEAR_NOTE = "To clear a goal, open it in Your stats and delete its saves.";
  function targetRow(v) { return '<a class="mb-row" href="' + v.url + '">' + icon(v.icon) + '<span class="mb-rl">' + esc(v.label) + "<small>" + esc(P.day(v.date)) + '</small></span><span class="mb-rv">' + esc(valTxt(v)) + "</span>" + I.chev + "</a>"; }

  // ---------- Saved results (41) ----------
  var filter = "all";
  function resultsView() {
    var vs = views().filter(function (v) { return filter === "all" || CALC[v.key].group === filter; }), h = '<h1 class="mb-title">Saved results</h1>';
    h += '<div class="mb-seg" role="group" aria-label="Show">' + [["all", "All"], ["nutrition", "Nutrition"], ["training", "Training"]].map(function (f) {
      return '<button type="button" data-filter="' + f[0] + '" aria-pressed="' + (filter === f[0]) + '">' + f[1] + "</button>"; }).join("") + "</div>";
    // while the last read came back full: more may exist beyond it (a delete refills the window, see refillSaved)
    if (data.full) h += '<p class="mb-note pf-capnote" style="margin-top:14px">' + esc(SAVED_CAP_NOTE) + "</p>";
    h += blockedNotes();
    var month = null, open = false;
    vs.forEach(function (v) {
      var m = v.date.toLocaleDateString("en-US", { month: "long", year: v.date.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined });
      if (m !== month) { if (open) h += "</div>"; h += '<h2 class="mb-sec">' + esc(m) + '</h2><div class="mb-list">'; month = m; open = true; }
      h += '<button type="button" class="mb-row" data-res="' + esc(v.row.id) + '">' + icon(v.icon) + '<span class="mb-rl">' + esc(v.label) + "<small>" + esc(P.day(v.date)) + '</small></span><span class="mb-rv">' + esc(valTxt(v)) + "</span>" + I.chev + "</button>";
    });
    if (open) h += "</div>";
    if (!vs.length) h += '<p class="mb-note" style="margin-top:18px">' + (filter === "all" ? "Nothing saved yet." : "No " + filter + " results saved yet.") + "</p>";
    h += '<section class="mb-card" style="margin-top:22px"><h2 class="mb-k" style="text-transform:none;letter-spacing:.05em;display:flex;gap:10px;align-items:center">' + M.lic("save", 22) + 'Keep a result</h2>' +
      '<p class="mb-note">Use Save in any calculator to find that result here later.</p><p style="margin:12px 0 0"><a class="mb-link" href="/" style="text-decoration:none">Browse calculators &rsaquo;</a></p></section>';
    return h;
  }
  // saves this device holds back (the account is at the cap, or no OK to store health info yet): never lost silently
  function blockedNotes() {
    var b = A.blocked ? A.blocked() : { limit: 0, consent: 0 }, h = "";
    var n = function (k) { return k === 1 ? "1 result on this device is" : k + " results on this device are"; };
    if (b.limit) h += '<p class="mb-note pf-blocked" role="status" data-blocked="limit" style="margin-top:14px">' + n(b.limit) + " waiting for space. Delete a saved result to make room.</p>";
    if (b.consent) h += '<div class="pf-blocked" role="status" data-blocked="consent"><p class="mb-note" style="margin-top:14px">' + n(b.consent) + " waiting for your OK to store health info.</p>" +
      (typeof A.healthConsent === "function" ? '<button type="button" class="mb-btn mb-ghost" data-act="consent">Give your OK</button>' : "") + "</div>";
    return h;
  }
  function openResult(id) {
    var r = data.rows.filter(function (x) { return x.id === id; })[0], v = r && view(r); if (!v) return;
    var inputs = [], i = r.inputs || {};
    if (i.weight != null && r.calculator !== "one_rep_max") inputs.push(i.weight + " " + unitOf(i));
    if (i.bf != null) inputs.push(i.bf + "% body fat");
    if (r.calculator === "one_rep_max") { if (i.age_years) inputs.push("age " + i.age_years); }      // its "age" is a share of strength, not years
    else if (i.age != null) inputs.push("age " + i.age);
    if (r.calculator === "fiber" && i.kcal) inputs.push(P.fmtNum(i.kcal) + " cal / day");
    var sh = M.sheet('<div class="mb-big" style="margin-top:18px">' + esc(v.value) + (v.long ? "<small>" + esc(v.long) + "</small>" : "") + "</div>" +
      '<p class="mb-note">Saved ' + esc(P.day(v.date, true)) + (v.based ? " · " + esc(v.based) : "") + "</p>" +
      (inputs.length ? '<p class="mb-note">Based on ' + esc(inputs.join(" · ")) + "</p>" : "") +
      (v.url ? '<a class="mb-btn" href="' + v.url + '">Open the calculator</a>' : "") +
      '<p class="mb-center"><button type="button" class="mb-link mb-danger" data-act="del-res">Delete this result</button></p>', { title: v.label });
    sh.el.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-act='del-res']"); if (!b) return;
      if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "Tap again to delete it"; return; }
      b.disabled = true;
      A.client().then(function (c) { return c.from("saved_results").delete().eq("id", id); }).then(function (res) {
        if (res.error) throw res.error;
        data.rows = data.rows.filter(function (x) { return x.id !== id; }); sh.close(); render(); A.toast("Deleted.");
        if (data.full) refillSaved();   // the window was full: read it again, so older results move up and the note stays only while more exist
        if (A.unblockQueue) A.unblockQueue("limit");
      }).catch(function () { b.disabled = false; b.textContent = "Couldn't delete it. Try again."; });
    });
  }

  // After a delete from a full window: read the newest SAVED_CAP again (the latest answer wins; on failure the list keeps what it had)
  var refillSeq = 0;
  function refillSaved() {
    var uid = A.user() && A.user().id, seq = ++refillSeq;
    A.client().then(readSaved).then(function (res) {
      if (res.error || seq !== refillSeq || !A.user() || A.user().id !== uid) return;
      data.rows = res.data || []; data.full = data.rows.length >= SAVED_CAP; render();
      if (sheet && sheet.open) P.keepFocus(sheet, drawHistory);   // an open History sheet shows the refilled list too
    }).catch(function () {});
  }

  // ---------- Settings (43) and Privacy & support (44) ----------
  function settingsView() {
    var how = (A.provider && A.provider() === "google" ? "Signed in with Google" : "Signed in with email") + (A.email() ? " \u00b7 " + A.email() : ""), wu = weightUnit();
    return '<h1 class="mb-title">Settings</h1><div class="mb-setrow"><div class="mb-setav"></div>' +
      '<div><div style="font-family:var(--vt-native);font-size:24px;letter-spacing:.04em">' + esc(name()) + '</div><div class="mb-note" id="pf-signedin" style="margin:2px 0 0;font-size:18px;overflow-wrap:anywhere">' + esc(how) + "</div></div></div>" +
      '<h2 class="mb-sec">Profile</h2><div class="mb-list">' +
      '<a class="mb-row" href="/profile/character/">' + M.lic("pen", 26) + '<span class="mb-rl">Edit character</span>' + I.chev + "</a>" +
      '<a class="mb-row" href="/profile/?view=goals">' + M.lic("target", 26) + '<span class="mb-rl">Current goals</span>' + I.chev + "</a>" +
      '<div class="mb-row" style="cursor:default">' + M.lic("weight", 26) + '<span class="mb-rl" id="mb-units-l">Weight units</span>' +
      '<div class="mb-seg mb-small" role="group" aria-labelledby="mb-units-l"><button type="button" data-unit="lb" aria-pressed="' + (wu === "lb") + '">lb</button><button type="button" data-unit="kg" aria-pressed="' + (wu === "kg") + '">kg</button></div></div></div>' +
      '<h2 class="mb-sec">Your data</h2><div class="mb-list">' +
      '<a class="mb-row" href="/trending-weight-tracker/?view=logbook">' + M.lic("book", 26) + '<span class="mb-rl">Weight log &amp; export</span>' + I.chev + "</a>" +
      BE.settingsRows({ A: A }) +
      // Photos on: withdraw photo consent (BMPhotos.withdrawConsent when the photo module is on this page, else its page)
      (A.photos && window.BM_UNLAUNCHED !== false ? '<a class="mb-row" href="/progress-photos/" data-act="photo-withdraw">' + M.lic("camera", 26) + '<span class="mb-rl">Withdraw photo consent</span>' + I.chev + "</a>" : "") +
      // health data consent (X6's string, C34): only with X6's BMAuth functions, and only while consent is on
      (hcSupported() && hc.uid === uidNow() && hc.on === true ? '<button type="button" class="mb-row" data-act="hc-withdraw">' + M.lic("heart", 26) + '<span class="mb-rl">Health data consent: On &middot; Withdraw</span>' + I.chev + "</button>" : "") +
      '<a class="mb-row" href="/profile/?view=privacy">' + M.lic("lock", 26) + '<span class="mb-rl">Privacy &amp; support</span>' + I.chev + "</a></div>" +
      '<button type="button" class="mb-btn mb-ghost" data-act="out">Sign out</button>' +
      '<p class="mb-center" style="margin-top:14px"><button type="button" class="mb-link mb-danger" data-act="delete">Delete account</button></p>';
  }
  // Health data consent (X6: BMAuth.hasHealthConsent and BMAuth.withdrawHealthConsent). Without both nothing shows.
  // hasHealthConsent is async (one cached read per page), so Settings draws without the row and redraws once it knows.
  var hc = { uid: null, on: null, busy: false };
  function hcSupported() { return !!A && typeof A.hasHealthConsent === "function" && typeof A.withdrawHealthConsent === "function"; }
  function uidNow() { return A && A.user && A.user() ? A.user().id : null; }
  function checkHealthConsent() {
    if (!hcSupported() || !uidNow()) return;
    var uid = uidNow();
    if (hc.uid === uid && hc.on !== null) return;
    hc = { uid: uid, on: null, busy: false };
    Promise.resolve().then(function () { return A.hasHealthConsent(); }).then(function (on) {
      if (hc.uid !== uid || uidNow() !== uid) return;
      hc.on = on === true;
      if (hc.on && VIEW === "settings") render();
    }, function () {});
  }
  function withdrawHealth(btn) {
    if (hc.busy) return;
    var uid = uidNow();
    hc.busy = true; btn.disabled = true;
    Promise.resolve().then(function () { return A.withdrawHealthConsent(); }).then(function () {
      hc.busy = false;
      if (hc.uid === uid) hc.on = false;
      render();
    }, function () {
      hc.busy = false; btn.disabled = false;
      if (A.toast && A.networkCopy) A.toast(A.networkCopy);   // the consent is still on: say why nothing changed (P1's network line)
      if (window.BMReport) { try { window.BMReport("health_consent_withdraw", { stage: "withdraw", status: 0 }); } catch (e) {} }
    });
  }
  function mountSettingsAvatar() {
    var el = root.querySelector(".mb-setav"); if (!el || !window.BMCharacters) return;
    try { window.BMCharacters.mount(el, window.BMCharacters.normalize(prof.character || {}), { height: 88, expression: "neutral" }); } catch (e) {}   // 88: Tiny's art height, so it is drawn at a whole-pixel scale on every screen (64 gave 88 px on 1x screens, 44 px on 2x)
  }
  // The legal pages, from assets/js/legal.js (the footer leaves its own three out while these are on the screen: members.css). Under the
  // Download my data row; X6 adds the health-data consent row to the same list.
  var LEGAL_ROWS = [["PRIVACY_URL", "Privacy policy"], ["HEALTH_DATA_URL", "Health data policy"], ["TERMS_URL", "Terms"]];
  var LEGAL_DEFAULT = { PRIVACY_URL: "/privacy/", HEALTH_DATA_URL: "/consumer-health-data/", TERMS_URL: "/terms/" };   // if legal.js didn't load
  function legal() { return window.BMLegal || LEGAL_DEFAULT; }
  // What the account keeps, as the code stores it today (interim: X6 rewrites this from docs/data-inventory.md).
  function keptCopy() {
    return "Your account keeps your saved results (the numbers you entered, the result and its date), weigh-ins with their notes and tags, your goals and weight units, and your name and character." +
      (A.photos && window.BM_UNLAUNCHED !== false ? " Measurements and progress photos, if you use them, with their dates." : "") +
      " If you use Habits, it keeps your habits, check-ins and XP.";
  }
  function privacyView() {
    return '<h1 class="mb-title">Privacy &amp; support</h1><section class="mb-card mb-main"><h2 class="mb-k">What gets saved?</h2>' +
      '<p class="mb-note" style="color:var(--mb-ink)">' + keptCopy() + "</p>" +
      '<hr style="border:0;border-top:1px solid var(--mb-edge);margin:18px 0"><h2 class="mb-k">Your choices</h2>' +
      '<p class="mb-note" style="color:var(--mb-ink)">You can use every calculator without an account. In your profile, you can review saved results, export weigh-ins and manage your account.</p>' +
      "</section>" +
      '<div class="mb-list"><a class="mb-row" href="/trending-weight-tracker/?view=logbook">' + M.lic("book", 26) + '<span class="mb-rl">View weight log</span>' + I.chev + "</a>" +
      '<a class="mb-row" href="/profile/?view=results">' + M.lic("save", 26) + '<span class="mb-rl">Review saved results</span>' + I.chev + "</a>" +
      '<a class="mb-row" href="/profile/?view=settings">' + M.lic("gear", 26) + '<span class="mb-rl">Account settings</span>' + I.chev + "</a>" +
      '<button type="button" class="mb-row" data-act="export">' + M.lic("download", 26) + '<span class="mb-rl">' + EXPORT_COPY.row + "</span>" + I.chev + "</button>" +
      (A.photos && window.BM_UNLAUNCHED !== false ? '<a class="mb-row" href="/progress-photos/#pp-zip">' + M.lic("download", 26) + '<span class="mb-rl">Download all photos</span>' + I.chev + '</a>' : '') +
      LEGAL_ROWS.map(function (r) { return '<a class="mb-row" data-legal href="' + esc(legal()[r[0]]) + '">' + M.lic("lock", 26) + '<span class="mb-rl">' + r[1] + "</span>" + I.chev + "</a>"; }).join("") + "</div>" +
      '<p class="mb-foot" id="pf-export-status" role="status"></p><p class="mb-err" id="pf-export-err" role="alert" hidden></p>' +
      '<p class="mb-foot">Need help? <a href="mailto:anthony@trainbloom.com" style="color:inherit">Contact Bodymath</a></p>';
  }

  // ---------- measurements: opened from the A9a entry (body-entry.js) and the old /body-measurements/ link ----------
  var measureLoad = null;
  function openMeasure(view) {
    if (!BE.on(A)) return;
    measureLoad = measureLoad || loadScript("/assets/js/body-data.js", "measure_library").then(function () { return loadScript("/assets/js/measure-panel.js", "measure_library"); });
    measureLoad.then(function () { window.BMMeasurePanel.open(A, view ? { view: view } : undefined); }, function () { measureLoad = null; A.toast("Couldn't open measurements. Check your connection and try again."); });
  }

  // ---------- download my data (Privacy & support): everything in the account, as one JSON file ----------
  // Every table is read in full through BMFetchAll (more than 1,000 rows each is fine). The photo files themselves
  // and the Habits CSV are separate downloads; this file has their details (dates, angles, check-ins).
  var EXPORT_COPY = {
    row: "Download my data",
    preparing: "Preparing your data\u2026",
    ready: "Your data is downloading.",
    inApp: "Open this page in Safari or Chrome to download your data.",
    failed: "Couldn't prepare your data. Check your connection and try again."
  };
  var exporting = false;
  function exportData(btn) {
    if (exporting || !A.user()) return;
    var uid = A.user().id, all = window.BMFetchAll, st = root.querySelector("#pf-export-status"), er = root.querySelector("#pf-export-err");
    exporting = true; if (er) er.hidden = true; if (st) st.textContent = EXPORT_COPY.preparing;
    var c, out = { format: "bodymath-export-1", exported_at: new Date().toISOString() };
    function every(table, keys) { return all(function () { return c.from(table).select("*").eq("user_id", uid); }, keys); }
    function one(table) { return c.from(table).select("*").eq("user_id", uid).then(function (r) { if (r.error) throw Object.assign(r.error, { status: r.status }); return r.data || []; }); }
    // a table this project doesn't have (yet): left out of the file, not an error
    function maybe(p) { return p.catch(function (e) { if (e && (e.status === 404 || e.code === "PGRST205" || e.code === "42P01")) return undefined; throw e; }); }
    var habits = M.habitsAllowed(A);
    A.client().then(function (cl) { c = cl; return Promise.all([c.auth.getSession(), habits]); }).then(function (r) {
      var u = (r[0] && r[0].data && r[0].data.session && r[0].data.session.user) || {}, h = r[1];
      if (u.id && u.id !== uid) throw new Error("account changed");
      out.account = { email: u.email || A.email(), provider: (u.app_metadata && u.app_metadata.provider) || null, created_at: u.created_at || null };
      var jobs = {
        profile: one("profiles").then(function (x) { return x[0] || null; }),
        saved_results: every("saved_results", ["id"]),
        weight_log: every("weight_log", ["logged_on"]),
        health_consents: maybe(one("health_consents")),
        photo_consents: maybe(one("photo_consents")),
        // XP for weigh-ins, measurements and the profile is earned by every account, Habits or not
        habit_xp_rewards: maybe(every("habit_xp_rewards", ["kind", "period"]))
      };
      if (A.photos) {
        jobs.body_measurements = every("body_measurements", ["measured_on", "id"]);
        jobs.progress_photo_sessions = every("progress_photo_sessions", ["taken_on", "id"]);
        jobs.progress_photos = every("progress_photos", ["id"]);
      }
      if (h) {
        jobs.habit_settings = maybe(one("habit_settings").then(function (x) { return x[0] || null; }));
        jobs.habits = every("habits", ["id"]);
        jobs.habit_revisions = every("habit_revisions", ["habit_id", "effective_from"]);
        jobs.habit_entries = every("habit_entries", ["habit_id", "local_date"]);
        jobs.habit_week_pauses = every("habit_week_pauses", ["habit_id", "week_start"]);
        jobs.habit_xp_accounts = maybe(one("habit_xp_accounts"));
        jobs.habit_xp_awards = maybe(every("habit_xp_awards", ["habit_id", "local_date"]));
        jobs.habit_xp_weeks = maybe(every("habit_xp_weeks", ["week_start"]));
      }
      var names = Object.keys(jobs);
      return Promise.all(names.map(function (k) { return jobs[k]; })).then(function (vals) {
        names.forEach(function (k, i) { if (vals[i] !== undefined) out[k] = vals[i]; });
      });
    }).then(function () {
      if (!A.user() || A.user().id !== uid) throw new Error("account changed");
      var name = "bodymath-data-" + P.todayISO() + ".json", text = JSON.stringify(out, null, 2), blob = new Blob([text], { type: "application/json" });
      var file = null; try { file = new File([blob], name, { type: "application/json" }); } catch (e) {}
      if (A.inApp) {
        // in-app browsers (Instagram, TikTok) usually block downloads: share the file, or show it in a new tab
        if (file && navigator.canShare && navigator.share && navigator.canShare({ files: [file] })) return navigator.share({ files: [file], title: name }).catch(function () {}).then(function () { return EXPORT_COPY.inApp; });
        try { window.open(URL.createObjectURL(blob), "_blank"); } catch (e) {}
        return EXPORT_COPY.inApp;
      }
      var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.hidden = true; document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      return EXPORT_COPY.ready;
    }).then(function (msg) { exporting = false; if (st) st.textContent = msg; }, function (e) {
      exporting = false; if (st) st.textContent = "";
      if (window.BMReport) { try { window.BMReport("export", { status: (e && e.status) || 0 }); } catch (x) {} }
      if (er) { er.hidden = false; er.textContent = EXPORT_COPY.failed; }
    });
  }

  // ---------- events ----------
  root.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-act], [data-hist], [data-res], [data-filter], [data-unit]");
    if (!t || !A) return;
    if (t.dataset.hist) return openHistory(t.dataset.hist);
    if (t.dataset.res) return openResult(t.dataset.res);
    if (t.dataset.filter) { filter = t.dataset.filter; render(); return; }
    if (t.dataset.unit) return setUnit(t);
    var act = t.dataset.act;
    if (act === "reload") { state = "loading"; render(); start2(); }
    if (act === "log") {
      M.logWeight({ S: S, A: A, date: t.dataset.date, mode: t.dataset.mode, name: name(), unit: weightUnit(),
        onSaved: function () {
          if (room && room.happy) room.happy();
          hl = { key: "s:weight", at: Date.now() };   // the same page, with the new weight picked out for a moment
          render(); M.announce("Weight logged."); afterLog();
        },
        onDeleted: function () { render(); } });
    }
    if (act === "out") signOut(t);
    if (act === "delete") M.openDelete(A, { settings: true });   // members.js: one deletion flow for every entry
    // an explicit tap: ask again even after "Not now" on this page (healthConsent alone answers false then, P6)
    if (act === "consent" && typeof A.healthConsent === "function") A.healthConsent({ again: true }).then(function (ok) { if (ok && A.unblockQueue) A.unblockQueue("consent"); });
    if (act === "export") { e.preventDefault(); exportData(t); }
    if (act === "hc-withdraw" && hcSupported()) withdrawHealth(t);
    if (act === "photo-withdraw" && window.BMPhotos && typeof window.BMPhotos.withdrawConsent === "function") { e.preventDefault(); window.BMPhotos.withdrawConsent(A); }
    if (act === "measure") openMeasure(t.dataset.view);
  });
  // Sign out (this device only): the message is carried to the home page; nothing changes when a step cancels it
  // (e.g. a save still on its way), and when the session couldn't be removed it says so and the button comes back.
  var leaving = false;
  function signOut(btn) {
    var copy = A.signOutCopy || { done: "Signed out on this device.", failed: "Couldn't sign out. Try again." };
    btn.disabled = true; leaving = true;
    A.signOut().then(function (r) {
      if (r && r.ok) { try { sessionStorage.setItem("bm.toast", copy.done); } catch (e) {} location.href = "/"; return; }
      leaving = false; btn.disabled = false;
      if (!(r && r.cancelled)) A.toast(copy.failed);
    }, function () { leaving = false; btn.disabled = false; A.toast(copy.failed); });
  }
  // Weight units: the switch is changed in place (focus stays on the button pressed), is disabled while saving, and
  // goes back to the old unit when the save fails. (In place, so it needs no focus restore; P.keepFocus, C25, if
  // this view is ever redrawn while saving.)
  var unitSaving = false;
  function unitButtons(u, busy) {
    root.querySelectorAll("[data-unit]").forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.dataset.unit === u));
      if (busy) b.setAttribute("aria-disabled", "true"); else b.removeAttribute("aria-disabled");
    });
  }
  function setUnit(b) {
    var u = b.dataset.unit, was = prof.preferred_unit, shown = was || weightUnit();
    if (unitSaving || u === shown) return;
    unitSaving = true; prof.preferred_unit = u; unitButtons(u, true);
    S.saveSettings({ preferred_unit: u }).then(function () {
      unitSaving = false; unitButtons(u, false); A.toast("Weights will show in " + u + ".");
    }, function (e) {
      if (window.BMReport) { try { window.BMReport("units_save", { status: (e && +e.status) || 0 }); } catch (x) {} }
      unitSaving = false; prof.preferred_unit = was;
      if (S.settings) S.settings.preferred_unit = was;
      unitButtons(shown, false); A.toast("Couldn't change units. Check your connection and try again.");
    });
  }
  function afterLog() {                                   // keep the profile's "seen" list in step (no surprise faces)
    var seen = prof.seen_stats || [];
    if (S.entries.length && seen.indexOf("weight") < 0) { prof.seen_stats = seen.concat(["weight"]); P.saveProfile(A, { seen_stats: prof.seen_stats }).catch(function () {}); }
  }

  // a script loaded on demand; its own onerror means monitor.js stays quiet, so a failure is reported here as `report`
  function loadScript(src, report) { return new Promise(function (res, rej) { var x = document.createElement("script"); x.src = src; x.onload = res; x.onerror = function (e) { if (report) window.BMReport && window.BMReport(report, { stage: "load" }); rej(e); }; document.head.appendChild(x); }); }

  var lastUser = null;
  function start2() {
    load().then(function () {
      var q = new URLSearchParams(location.search);
      try {                                               // one-shot: a result just saved on a calculator gets a brief highlight
        var js = JSON.parse(sessionStorage.getItem("bm.justSaved") || "null"); sessionStorage.removeItem("bm.justSaved");
        if (js && js.calculator && CALC[js.calculator] && !VIEW && (!js.uid || js.uid === A.user().id)) hl = { key: HL_FOR[js.calculator] || "results", at: js.view ? null : Date.now(), reveal: !!js.view };
      } catch (e) {}
      render();
      if (q.get("open") === "measurements") {            // the old /body-measurements/ link (and Habits' 'Log one'): never a silent dead end
        history.replaceState(history.state, "", location.pathname);
        if (BE.on(A)) openMeasure(); else A.toast("Measurements aren't available yet.");
      }
      var saved = false;
      try { saved = sessionStorage.getItem("bm.characterSaved") === "1"; sessionStorage.removeItem("bm.characterSaved"); } catch (e) {}
      if (saved && room && room.happy) room.happy();
    }).catch(function (e) {
      if (e && e.stale) return;
      state = e && e.invite ? (e.invite === "error" ? "inviteerr" : "invite") : "error"; render();
    });
  }
  function onAuth() {
    var u = A.user(), uid = u && u.id;
    if (uid && uid !== lastUser) { state = "loading"; hl = null; render(); start2(); }
    if (!uid && leaving) return;                          // signing out from Settings: the home page is next
    if (!uid) { state = "loading"; if (sheet && sheet.open) sheet.close(); }
    lastUser = uid;
    if (!uid || state !== "loading") render();
  }
  P.whenAuth(function (auth) {
    A = auth;
    render();
    if (A && A.enabled) { document.addEventListener("bm:auth-change", onAuth); onAuth(); }
    // held-back saves changed (History's note), or pending saves reached the account (read them in)
    document.addEventListener("bm:queue-change", function () { if (state === "ready" && VIEW === "results") render(); });
    document.addEventListener("bm:results-uploaded", function () { if (state === "ready") load().then(render, function () {}); });
  });
})();

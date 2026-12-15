// The profile (/profile/), members beta "B · Trace": one adaptive profile. Its layout follows the member's data:
//   new account (nothing yet)      Welcome, a first weigh-in, Choose a calculator           (mockup 15)
//   just saved from a calculator   Welcome, "Calorie goal saved" and the next step          (12, 18, 20)
//   first weigh-in just logged     "Weight logged", Explore calculators                      (14)
//   one saved result, no weights   that result in focus, its related calculator              (19, 21)
//   established                    the room with the daily targets, Weight, recent saves     (5, 25)
// Inner screens (?view=): goals, results, settings, privacy (40, 41, 43, 44). Character editing: /profile/character/.
// Data: saved_results, profiles, and weigh-ins through BMWeightStore (the same store as the Weight tab).
// Behind the accounts switch (auth.js). Measurements, photos, reminders and Apple Health stay out of this beta.
(function () {
  var root = document.getElementById("profile");
  if (!root) return;
  var P = window.BMProfile, M = window.BMMembers, S = window.BMWeightStore, esc = P.esc, A = null, I = M.ICON;
  var VIEW = new URLSearchParams(location.search).get("view") || "";

  // ---------- what each saved calculator result shows ----------
  var CALC = {
    tdee: { name: "Calorie goal", url: "/calorie-calculator-tdee/", icon: "tdee", group: "nutrition" },
    protein: { name: "Protein goal", url: "/protein-calculator-1/", icon: "protein", group: "nutrition" },
    creatine: { name: "Creatine dose", url: "/creatine-calculator/", icon: "creatine", group: "nutrition" },
    diet_length: { name: "Diet length", url: "/how-long-should-i-diet-calculator/", icon: "diet", group: "nutrition" },
    one_rep_max: { name: "1RM", url: "/1-rep-max-calculator/", icon: "1rm-bar", group: "training" },
    vo2_max: { name: "VO2 Max", url: "/vo2-max-calculator/", icon: "vo2", group: "training" },
    strength_standards: { name: "Strength level", url: "/strength-standards-calculator/", icon: "strength", group: "training" },
    muscle_gain: { name: "Muscle potential", url: "/muscle-gain-potential-calculator/", icon: "muscle", group: "training" }
  };
  var RELATED = { tdee: "protein_calc", protein: "tdee_calc", one_rep_max: "strength_calc", vo2_max: "tdee_calc", strength_standards: "one_rep_max_calc",
    muscle_gain: "protein_calc", creatine: "protein_calc", diet_length: "tdee_calc" };
  var CALC_LINK = { protein_calc: ["Protein Calculator", "/protein-calculator-1/", "protein"], tdee_calc: ["TDEE / Calorie Calculator", "/calorie-calculator-tdee/", "tdee"],
    strength_calc: ["Strength Standards", "/strength-standards-calculator/", "strength"], one_rep_max_calc: ["1-Rep Max Calculator", "/1-rep-max-calculator/", "1rm-bar"] };
  function unitOf(i) { return i && i.units === "metric" ? "kg" : "lb"; }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function view(r) {                                      // label, value, unit word, and what it was based on
    var R = r.results || {}, i = r.inputs || {}, c = CALC[r.calculator];
    if (!c) return null;
    var v = { key: r.calculator, label: c.name, icon: c.icon, url: c.url, date: new Date(r.calculated_at), row: r, value: "", unit: "", based: "" };
    if (r.calculator === "tdee") { if (!(R.g_cal || R.r_tdee)) return null; v.value = R.g_cal || R.r_tdee; v.unit = "cal"; v.long = "cal / day"; v.based = [R.g_rate, R.g_sub].filter(Boolean).join(" · "); }
    if (r.calculator === "protein") { if (!R.r_opt) return null; v.value = R.r_opt; v.unit = "g"; v.long = "g / day"; v.based = "Your target from the protein calculator"; }
    if (r.calculator === "one_rep_max") { if (!R.r_1rm) return null; v.label = (i.lift && i.lift !== "other" ? cap(i.lift) + " 1RM" : "1RM"); v.lift = i.lift;
      v.value = R.r_1rm; v.unit = unitOf(i); v.long = unitOf(i); v.based = i.weight != null ? "Estimated 1-rep max from " + i.weight + " " + unitOf(i) + " × " + (i.reps || 1) + (+i.reps === 1 ? " rep" : " reps") : ""; }
    if (r.calculator === "vo2_max") { if (!R.r_vo2) return null; v.value = R.r_vo2; v.based = R.r_rating || ""; }
    if (r.calculator === "strength_standards") { if (!R.r_overall) return null; v.value = R.r_overall; v.based = "Overall level"; }
    if (r.calculator === "muscle_gain") { if (!R.r_pct) return null; v.value = R.r_pct + "%"; v.based = R.r_left || ""; }
    if (r.calculator === "creatine") { if (!R.r_dose) return null; v.value = R.r_dose; v.unit = "g"; v.long = "g / day"; }
    if (r.calculator === "diet_length") { if (!R.r_weeks) return null; v.value = R.r_weeks; v.unit = "wk"; v.long = "weeks"; }
    return v;
  }
  function views() { return data.rows.map(view).filter(Boolean).sort(function (a, b) { return b.date - a.date; }); }
  function latest(key) { return views().filter(function (v) { return v.key === key; })[0] || null; }
  function recent(n) {                                    // the newest save of each kind (each lift its own kind)
    var seen = {}, out = [];
    views().forEach(function (v) { var k = v.key + (v.lift ? ":" + v.lift : ""); if (!seen[k]) { seen[k] = 1; out.push(v); } });
    return out.slice(0, n);
  }
  function icon(name) { return '<img src="/assets/icons/' + name + '.png" alt="">'; }
  function valTxt(v, long) { return v.value + (v.unit ? " " + (long && v.long ? v.long : v.unit) : ""); }

  // ---------- weight ----------
  function weightUnit() { var l = S.entries[S.entries.length - 1]; return (l && l.unit) || prof.preferred_unit || prof.weight_goal_unit || "lb"; }
  function trendNow() {
    if (!window.BMTrend || S.entries.length < 3) return null;
    var LB = BMTrend.KG_PER_LB, u = weightUnit();
    var r = BMTrend.compute(S.entries.map(function (e) { return { date: e.date, kg: e.unit === "kg" ? +e.weight : e.weight * LB }; }), { today: P.todayISO() });
    var conv = function (kg) { return u === "kg" ? kg : kg / LB; };
    var last = r.days.slice(-30);
    return { value: conv(r.trend), unit: u, perWeek: r.rateReady ? conv(r.weeklyRate) : null, series: last.map(function (d) { return conv(d.filtered); }), dates: last.map(function (d) { return d.date; }) };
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
  var data = { rows: [] }, prof = null, state = "loading", flash = null, habitsOk = false, habits = null;
  function load() {
    var uid = A.user() && A.user().id;
    // members beta: invite-only (the database refuses anyone else's reads and writes; this picks the screen)
    return M.memberAllowed(A).then(function (m) {
      if (!m.member) { var e = new Error("invite"); e.invite = m.error ? "error" : "invite"; throw e; }
      return A.client();
    }).then(function (c) {
      return Promise.all([
        c.from("saved_results").select("id, calculator, inputs, results, calculated_at").order("calculated_at", { ascending: false }).limit(1000),
        P.loadProfile(A), S.open(A)
      ]);
    }).then(function (res) {
      if (res[0].error) throw res[0].error;
      if (!A.user() || A.user().id !== uid) { var x = new Error("stale"); x.stale = true; throw x; }   // answered after a sign-out or switch: dropped
      data = { rows: res[0].data || [] }; prof = res[1]; state = "ready";
    });
  }

  var room = null;
  function dropRoom() { if (room) { room.destroy(); room = null; } }
  function name() { return prof.display_name || A.firstName() || "You"; }

  // ---------- render ----------
  function render() {
    if (state !== "ready" || !A || !A.enabled || !A.user()) dropRoom();
    if (!A || !A.enabled) { M.unshell(); return P.notAvailable(root); }
    if (!A.known()) return P.loading(root);
    if (!A.user()) { M.unshell(); return P.signInPanel(root, A, "Sign in to see your profile"); }
    if (state === "invite" || state === "inviteerr") return M.inviteOnly(root, state === "inviteerr");
    if (state === "loading") return P.loading(root, "Loading your profile");   // the tabs wait for the membership answer
    M.shell(A, { tab: "profile", back: VIEW === "privacy" ? "/profile/?view=settings" : VIEW ? "/profile/" : null });
    if (state === "error") {
      root.innerHTML = '<div class="mb-page"><div class="mb-card mb-center"><p class="mb-note">Couldn&rsquo;t load your profile.</p><button type="button" class="mb-btn" data-act="reload">Try again</button></div></div>';
      return;
    }
    if (VIEW === "goals") return draw(goalsView());
    if (VIEW === "results") return draw(resultsView());
    if (VIEW === "settings") return draw(settingsView(), mountSettingsAvatar);
    if (VIEW === "privacy") return draw(privacyView());
    draw(homeView(), mountRoom);
    var wc = root.querySelector("#mb-wcard");
    if (wc) { M.growMark("profile", wc, wc.querySelector(".mb-spark")); M.growIn("profile", wc, wc.querySelector(".mb-spark")); }
  }
  function draw(html, after) {
    root.innerHTML = '<div class="mb-page">' + html + "</div>";
    if (after) after();
  }

  // ---------- the main profile ----------
  function homeView() {
    var vs = views(), n = S.entries.length, cal = latest("tdee"), pro = latest("protein"), h = "";
    var welcome = !!(flash && (flash.kind === "saved" || flash.kind === "first")) || (!n && !vs.length);
    // phones: the room is the picture, at the Welcome size, every time (the two goals are in Saved results and
    // Current goals); wider screens keep the two goals beside the room
    var phone = PHONE.matches;
    var hero = '<section class="mb-hero' + (welcome || phone ? " mb-wide" : "") + (phone && !welcome ? " mb-phone" : "") + '" id="mb-hero"><div class="mb-roomslot"></div>';
    var focus = !welcome && !n && vs.length === 1 ? vs[0] : null;
    if (!welcome && !focus && !phone && (cal || pro)) {
      if (cal) hero += '<a class="mb-cal" href="/profile/?view=goals"><b>Calories</b><span>' + esc(cal.value) + "</span></a>";
      if (pro) hero += '<a class="mb-pro" href="/profile/?view=goals"><b>Protein</b><span>' + esc(pro.value) + "<small>g</small></span></a>";
      hero += '<svg class="mb-lines" aria-hidden="true"></svg>';
    }
    hero += welcome ? '<h1 class="mb-welcome">' + (flash && flash.kind === "first" ? "Your first weigh-in" : "Welcome, " + esc(name())) + "</h1>"
      : '<a class="mb-name" href="/profile/character/" aria-label="Edit profile: ' + esc(name()) + '"><span>' + esc(name()) + "</span>" + I.pencil + "</a>";
    h += hero + "</section>";

    if (flash && flash.kind === "saved") h += savedCard(flash);
    else if (flash && flash.kind === "first") h += firstCard();
    else if (!n && !vs.length) {
      h += '<section class="mb-card mb-main mb-center"><h2 class="mb-k" style="text-transform:none;letter-spacing:.05em;font-size:25px">Start with a weigh-in</h2>' +
        '<p class="mb-note">Log your weight over time to see the trend behind daily changes.</p>' +
        '<button type="button" class="mb-btn" data-act="log" data-mode="first">+ Log my first weight</button></section>' +
        '<a class="mb-list mb-row" style="padding:0 20px" href="/">' + I.calc.replace('width="26" height="26"', 'width="22" height="22"') + '<span class="mb-rl">Choose a calculator</span>' + I.chev + "</a>" +
        '<p class="mb-center"><a class="mb-link" href="/profile/character/">Customize character</a></p>';
      return h;
    } else if (focus) {
      h += focusCard(focus);
    } else {
      h += weightCard();
      if (habitsOk) h += habitsRow();
      var rec = recent(3);
      if (rec.length) {
        h += '<div class="mb-sechead"><h2 class="mb-sec">Saved results</h2><a href="/profile/?view=results">View all &rsaquo;</a></div><div class="mb-list">' +
          rec.map(rowHTML).join("") + "</div>";
      }
      h += '<nav class="mb-plainlist" aria-label="More">' + plain("/profile/?view=goals", "Current goals", GOAL_IC) + "</nav>";
      return h;
    }
    h += '<nav class="mb-plainlist" aria-label="More">' + nextLinks() + "</nav>";
    return h;
  }
  var GOAL_IC = '<svg class="mb-ic" viewBox="0 0 8 8" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="M2 0h4v1h1v1h1v4h-1v1h-1v1h-4v-1h-1v-1h-1v-4h1v-1h1zM2 1v1h-1v4h1v1h4v-1h1v-4h-1v-1zM3 3h2v2h-2z"/></svg>';
  var CALC_IC = '<svg class="mb-ic" viewBox="0 0 8 8" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="M1 0h6v8h-6zM2 1v2h4v-2zM2 4v1h1v-1zM4 4v1h1v-1zM5 4v1h1v-1zM2 6v1h1v-1zM4 6v1h1v-1zM5 6v1h1v-1z"/></svg>';
  var PEN_IC = '<svg class="mb-ic" viewBox="0 0 8 8" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="M5 0h1v1h1v1h1v1h-1v1h-1v1h-1v1h-1v1h-1v1h-3v-3h1v-1h1v-1h1v-1h1v-1h1z"/></svg>';
  var BOOK_IC = '<svg class="mb-ic" viewBox="0 0 8 8" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="M0 1h3v1h1v-1h4v6h-3v1h-2v-1h-3zM1 2v4h2v-4zM5 2v4h2v-4z"/></svg>';
  var SAVE_IC = '<svg class="mb-ic" viewBox="0 0 8 8" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="M1 0h6v8h-1v-1h-1v-1h-2v1h-1v1h-1zM2 1v5h1v-1h2v1h1v-5z"/></svg>';
  function plain(href, label, ic) { return '<a class="mb-plain" href="' + href + '">' + ic + "<span>" + label + "</span>" + I.chev + "</a>"; }
  function nextLinks() {
    var cal = latest("tdee"), pro = latest("protein"), first = flash && flash.kind === "first";
    var a = first ? plain("/profile/?view=goals", "Current goals", GOAL_IC)
      : !pro && cal ? plain("/protein-calculator-1/", "Find my protein target", CALC_IC)
      : plain("/", "All calculators", CALC_IC);
    return a + plain("/profile/character/", "Customize character", PEN_IC);
  }
  function rowHTML(v) {
    return '<button type="button" class="mb-row" data-res="' + esc(v.row.id) + '">' + icon(v.icon) + '<span class="mb-rl">' + esc(v.label) + '</span><span class="mb-rv">' + esc(valTxt(v)) + "</span>" + I.chev + "</button>";
  }
  function weightCard() {
    var tr = trendNow(), today = S.find(P.todayISO()), n = S.entries.length, u = weightUnit();
    var h = '<section class="mb-card mb-main mb-wcard" id="mb-wcard">';
    if (tr) {
      var pw = tr.perWeek, pace = pw == null ? "Pace after a week of weigh-ins" : (Math.abs(pw) < 0.05 ? "Steady" : (pw < 0 ? "-" : "+") + one(Math.abs(pw)) + " " + tr.unit + " / week");
      h += '<div class="mb-kline"><h2 class="mb-k">Weight trend</h2><a href="/trending-weight-tracker/" data-grow="1">30 days &rsaquo;</a></div>' +
        '<a class="mb-wtop" href="/trending-weight-tracker/" data-grow="1" aria-label="Open your weight trend" style="color:inherit;text-decoration:none"><div class="mb-wnum"><div class="mb-big">' + one(tr.value) + "<small>" + tr.unit + '</small></div><div class="mb-pace">' + esc(pace) + "</div></div>" + spark(tr.series, tr.dates) + "</a>";
    } else if (n) {
      var l = S.entries[n - 1];
      h += '<div class="mb-kline"><h2 class="mb-k">Weight</h2><a href="/trending-weight-tracker/">Logbook &rsaquo;</a></div><div class="mb-big" style="margin-top:14px">' + one(+l.weight) + "<small>" + l.unit + "</small></div>" +
        '<p class="mb-note">' + (3 - n === 1 ? "Log one more day to see your weight trend." : "Log a few more days to see your weight trend.") + "</p>";
    } else {
      h += '<div class="mb-kline"><h2 class="mb-k">Weight</h2></div><p class="mb-note">Log your weight over time to see the trend behind daily changes.</p>';
    }
    if (today) h += '<div class="mb-logged">' + I.tick + "<span>" + esc(one(+today.weight) + " " + today.unit) + ' logged today</span><button type="button" data-act="log" data-date="' + today.date + '">Edit</button></div>';
    else h += '<button type="button" class="mb-btn" data-act="log"' + (n ? "" : ' data-mode="first"') + ">+ Log today&rsquo;s weight</button>";
    return h + "</section>";
  }
  function habitsRow() {
    if (!habits) return "";
    var done = habits.done, total = habits.total, sq = "";
    for (var i = 0; i < Math.min(total, 6); i++) sq += '<i class="' + (i < done ? "on" : "") + '">' + (i < done ? '<svg viewBox="0 0 16 16"><path d="M3 8l3.5 3.5L13 5" fill="none" stroke="#fff" stroke-width="2.4"/></svg>' : "") + "</i>";
    return '<a class="mb-card mb-habrow" href="/habits/">Today&rsquo;s habits<span class="mb-sq">' + sq + '</span><span class="mb-of">' + done + "/" + total + "</span>" + I.chev + "</a>";
  }
  function savedCard(f) {
    var v = latest(f.calculator) || f.view, n = S.entries.length;
    if (!v) return "";
    var what = f.calculator === "one_rep_max" ? (v.lift && v.lift !== "other" ? cap(v.lift) + " estimate saved" : "Estimate saved") : v.label + " saved";
    var line = f.calculator === "tdee" ? (n ? "Your calorie goal is in Current goals." : "Want to see how this target works for you? Start with a weigh-in.")
      : f.calculator === "protein" ? "You can find this target in your profile whenever you need it."
      : f.calculator === "one_rep_max" ? "Your set and estimated one-rep max are in Saved results." : "You can find it in Saved results whenever you need it.";
    var cta = f.calculator === "tdee" && !n ? '<button type="button" class="mb-btn" data-act="log" data-mode="first">Log starting weight</button>'
      : '<a class="mb-btn" href="/profile/?view=results">View saved results</a>';
    return '<section class="mb-card mb-main"><p class="mb-ok">' + I.tick.replace("mb-tick", "") + esc(what) + "</p>" +
      '<div class="mb-kline" style="align-items:center;margin-top:10px"><div class="mb-big">' + esc(v.value) + (v.long ? "<small>" + esc(v.long) + "</small>" : "") + "</div>" + icon(v.icon).replace("<img", '<img style="width:34px;height:34px;image-rendering:pixelated"') + "</div>" +
      '<p class="mb-note">' + esc(line) + "</p>" + cta + "</section>";
  }
  function firstCard() {
    var e = S.entries[S.entries.length - 1];
    if (!e) return "";
    return '<section class="mb-card mb-main"><div class="mb-kline"><p class="mb-ok">' + I.tick.replace("mb-tick", "") + 'Weight logged</p></div>' +
      '<div class="mb-kline" style="align-items:center;margin-top:10px"><div class="mb-big">' + one(+e.weight) + "<small>" + e.unit + '</small></div><button type="button" class="mb-link" data-act="log" data-date="' + e.date + '">Edit</button></div>' +
      '<p class="mb-note">You&rsquo;ve got a starting point. Log a few more days to see your weight trend.</p><a class="mb-btn" href="/">Explore calculators</a></section>';
  }
  function focusCard(v) {
    var rel = CALC_LINK[RELATED[v.key]];
    var btn = v.key === "protein" ? "Update my protein goal" : v.key === "tdee" ? "Update my calorie goal" : v.key === "one_rep_max" ? "Calculate another lift" : "Open the calculator";
    return '<section class="mb-card mb-main"><div class="mb-kline"><h2 class="mb-k" style="display:flex;align-items:center;gap:10px">' + icon(v.icon).replace("<img", '<img style="width:30px;height:30px;image-rendering:pixelated"') +
      esc(v.key === "one_rep_max" && v.lift && v.lift !== "other" ? v.lift : v.key === "protein" ? "Daily protein" : v.key === "tdee" ? "Daily calories" : v.label) + '</h2><span class="mb-small">Saved ' + esc(P.day(v.date)) + "</span></div>" +
      '<div class="mb-big" style="margin-top:12px">' + esc(v.value) + (v.long ? "<small>" + esc(v.long) + "</small>" : "") + "</div>" +
      (v.based ? '<p class="mb-note">' + esc(v.based) + "</p>" : "") + '<a class="mb-btn" href="' + v.url + '">' + btn + "</a></section>" +
      (rel ? '<h2 class="mb-sec">Related calculator</h2><a class="mb-list mb-row" style="padding:0 20px" href="' + rel[1] + '">' + icon(rel[2]) + '<span class="mb-rl">' + rel[0] + "</span>" + I.chev + "</a>" : "") +
      '<nav class="mb-plainlist" aria-label="More">' + plain("/profile/?view=results", "Saved results", SAVE_IC) + "</nav>";
  }

  // the room, and two quiet lines from it to the daily targets
  function mountRoom() {
    var slot = root.querySelector(".mb-roomslot"); if (!slot) return;
    var spec = window.BMCharacters.normalize(prof.character || {});
    if (!room) { room = window.BMRoom.mount(spec); room.el.id = "pf-avatar"; } else room.set(spec);
    slot.appendChild(room.el);
    requestAnimationFrame(lines);
  }
  function lines() {
    var hero = root.querySelector("#mb-hero"), svg = hero && hero.querySelector(".mb-lines"); if (!svg || !room) return;
    var H = hero.getBoundingClientRect(), R = room.el.getBoundingClientRect(), d = "", dots = "";
    var c = hero.querySelector(".mb-cal"), p = hero.querySelector(".mb-pro");
    function pt(fx, fy) { return [R.left - H.left + R.width * fx, R.top - H.top + R.height * fy]; }
    if (c) { var cb = c.getBoundingClientRect(), y = cb.top - H.top + 30, a = pt(.3, .62); d += "M0 " + y + "H" + (R.left - H.left + R.width * .05) + "L" + a[0] + " " + a[1]; dots += '<circle cx="' + a[0] + '" cy="' + a[1] + '" r="3.5"/>'; }
    if (p) { var pb = p.getBoundingClientRect(), y2 = pb.top - H.top + 30, b = pt(.74, .4); d += "M" + H.width + " " + y2 + "H" + (R.left - H.left + R.width * .95) + "L" + b[0] + " " + b[1]; dots += '<circle cx="' + b[0] + '" cy="' + b[1] + '" r="3.5"/>'; }
    svg.setAttribute("viewBox", "0 0 " + H.width + " " + H.height);
    svg.innerHTML = '<path d="' + d + '"/>' + dots;
  }
  window.addEventListener("resize", function () { if (!VIEW) lines(); });
  var PHONE = window.matchMedia ? matchMedia("(max-width: 719px)") : { matches: false };
  if (PHONE.addEventListener) PHONE.addEventListener("change", function () { if (!VIEW && state === "ready") render(); });

  // ---------- Current goals (40) ----------
  function goalsView() {
    var tr = trendNow(), wg = prof.weight_goal, wu = prof.weight_goal_unit || weightUnit(), h = '<h1 class="mb-title">Current goals</h1>';
    h += '<section class="mb-card mb-main"><div class="mb-kline"><h2 class="mb-k">Weight goal</h2><a href="/trending-weight-tracker/?view=goal" style="color:var(--mb-ink);text-decoration:underline;text-underline-offset:4px">' + (wg != null || prof.goal_range_low != null ? "Edit" : "Set") + "</a></div>";
    if (prof.goal_mode === "maintain" && prof.goal_range_low != null) {
      h += '<div class="mb-big" style="margin-top:14px">' + one(+prof.goal_range_low) + "&ndash;" + one(+prof.goal_range_high) + "<small>" + esc(wu) + "</small></div><p class=\"mb-note\">Keep your trend weight inside this range.</p>";
    } else if (wg != null) {
      h += '<div class="mb-big" style="margin-top:14px">' + esc(P.fmtNum(+wg, Math.abs(wg - Math.round(wg)) > 1e-9 ? 1 : 0)) + "<small>" + esc(wu) + "</small></div>";
      if (tr) {
        var gap = P.toUnit(+wg, wu, tr.unit) - tr.value, pw = tr.perWeek, toward = pw != null && Math.abs(pw) >= 0.05 && (gap < 0) === (pw < 0);
        h += '<p class="mb-note">' + one(Math.abs(gap)) + " " + tr.unit + " from your current trend weight.</p>" +
          '<div class="mb-kline" style="border-top:1px solid var(--mb-edge);margin-top:14px;padding-top:12px"><span class="mb-note" style="margin:0;color:var(--mb-ink)">Current pace</span><span class="mb-note" style="margin:0;color:var(--mb-ink)">' +
          (pw == null ? "Not yet" : (pw < 0 ? "-" : "+") + one(Math.abs(pw)) + " " + tr.unit + " / week") + "</span></div>";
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
      '</div><p class="mb-note">Tap a target to open its calculator. Save a new result to change your goal.</p>';
    return h;
  }
  function targetRow(v) { return '<a class="mb-row" href="' + v.url + '">' + icon(v.icon) + '<span class="mb-rl">' + esc(v.label) + "<small>" + esc(P.day(v.date)) + '</small></span><span class="mb-rv">' + esc(valTxt(v)) + "</span>" + I.chev + "</a>"; }

  // ---------- Saved results (41) ----------
  var filter = "all";
  function resultsView() {
    var vs = views().filter(function (v) { return filter === "all" || CALC[v.key].group === filter; }), h = '<h1 class="mb-title">Saved results</h1>';
    h += '<div class="mb-seg" role="group" aria-label="Show">' + [["all", "All"], ["nutrition", "Nutrition"], ["training", "Training"]].map(function (f) {
      return '<button type="button" data-filter="' + f[0] + '" aria-pressed="' + (filter === f[0]) + '">' + f[1] + "</button>"; }).join("") + "</div>";
    var month = null, open = false;
    vs.forEach(function (v) {
      var m = v.date.toLocaleDateString("en-US", { month: "long", year: v.date.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined });
      if (m !== month) { if (open) h += "</div>"; h += '<h2 class="mb-sec">' + esc(m) + '</h2><div class="mb-list">'; month = m; open = true; }
      h += '<button type="button" class="mb-row" data-res="' + esc(v.row.id) + '">' + icon(v.icon) + '<span class="mb-rl">' + esc(v.label) + "<small>" + esc(P.day(v.date)) + '</small></span><span class="mb-rv">' + esc(valTxt(v)) + "</span>" + I.chev + "</button>";
    });
    if (open) h += "</div>";
    if (!vs.length) h += '<p class="mb-note" style="margin-top:18px">' + (filter === "all" ? "Nothing saved yet." : "No " + filter + " results saved yet.") + "</p>";
    h += '<section class="mb-card" style="margin-top:22px"><h2 class="mb-k" style="text-transform:none;letter-spacing:.05em;display:flex;gap:10px;align-items:center">' + SAVE_IC + 'Keep a result</h2>' +
      '<p class="mb-note">Use Save in any calculator to find that result here later.</p><p style="margin:12px 0 0"><a class="mb-link" href="/" style="text-decoration:none">Browse calculators &rsaquo;</a></p></section>';
    return h;
  }
  function openResult(id) {
    var r = data.rows.filter(function (x) { return x.id === id; })[0], v = r && view(r); if (!v) return;
    var inputs = [], i = r.inputs || {};
    if (i.weight != null && r.calculator !== "one_rep_max") inputs.push(i.weight + " " + unitOf(i));
    if (i.bf != null) inputs.push(i.bf + "% body fat");
    if (i.age != null) inputs.push("age " + i.age);
    var sh = M.sheet('<div class="mb-big" style="margin-top:18px">' + esc(v.value) + (v.long ? "<small>" + esc(v.long) + "</small>" : "") + "</div>" +
      '<p class="mb-note">Saved ' + esc(P.day(v.date, true)) + (v.based ? " · " + esc(v.based) : "") + "</p>" +
      (inputs.length ? '<p class="mb-note">Based on ' + esc(inputs.join(" · ")) + "</p>" : "") +
      '<a class="mb-btn" href="' + v.url + '">Open the calculator</a>' +
      '<p class="mb-center"><button type="button" class="mb-link mb-danger" data-act="del-res">Delete this result</button></p>', { title: v.label });
    sh.el.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-act='del-res']"); if (!b) return;
      if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "Tap again to delete it"; return; }
      b.disabled = true;
      A.client().then(function (c) { return c.from("saved_results").delete().eq("id", id); }).then(function (res) {
        if (res.error) throw res.error;
        data.rows = data.rows.filter(function (x) { return x.id !== id; }); sh.close(); render(); A.toast("Deleted.");
      }).catch(function () { b.disabled = false; b.textContent = "Couldn't delete it. Try again."; });
    });
  }

  // ---------- Settings (43) and Privacy & support (44) ----------
  function settingsView() {
    var u = A.user(), how = (u.app_metadata && u.app_metadata.provider) === "google" ? "Signed in with Google" : "Signed in with email", wu = prof.preferred_unit || weightUnit();
    return '<h1 class="mb-title">Settings</h1><div style="display:flex;align-items:center;gap:14px;margin:0 0 18px"><div class="mb-setav" style="width:52px;height:64px"></div>' +
      '<div><div style="font-family:var(--vt-native);font-size:24px;letter-spacing:.04em">' + esc(name()) + '</div><div class="mb-note" style="margin:2px 0 0;font-size:18px">' + how + "</div></div></div>" +
      '<h2 class="mb-sec">Profile</h2><div class="mb-list">' +
      '<a class="mb-row" href="/profile/character/">' + PEN_IC + '<span class="mb-rl">Edit profile</span>' + I.chev + "</a>" +
      '<a class="mb-row" href="/profile/?view=goals">' + GOAL_IC + '<span class="mb-rl">Current goals</span>' + I.chev + "</a>" +
      '<div class="mb-row" style="cursor:default">' + M.ICON.weight.replace('width="26" height="26"', 'width="22" height="22"') + '<span class="mb-rl" id="mb-units-l">Weight units</span>' +
      '<div class="mb-seg mb-small" role="group" aria-labelledby="mb-units-l"><button type="button" data-unit="lb" aria-pressed="' + (wu === "lb") + '">lb</button><button type="button" data-unit="kg" aria-pressed="' + (wu === "kg") + '">kg</button></div></div></div>' +
      '<h2 class="mb-sec">Your data</h2><div class="mb-list">' +
      '<a class="mb-row" href="/trending-weight-tracker/?view=logbook">' + BOOK_IC + '<span class="mb-rl">Weight log &amp; export</span>' + I.chev + "</a>" +
      '<a class="mb-row" href="/profile/?view=privacy">' + M.ICON.gear.replace('width="26" height="26"', 'width="22" height="22"') + '<span class="mb-rl">Privacy &amp; support</span>' + I.chev + "</a></div>" +
      '<button type="button" class="mb-btn mb-ghost" data-act="out">Sign out</button>' +
      '<p class="mb-center" style="margin-top:14px"><button type="button" class="mb-link mb-danger" data-act="delete">Delete account</button></p>';
  }
  function mountSettingsAvatar() {
    var el = root.querySelector(".mb-setav"); if (!el || !window.BMCharacters) return;
    try { window.BMCharacters.mount(el, window.BMCharacters.normalize(prof.character || {}), { height: 64, expression: "neutral" }); } catch (e) {}
  }
  function privacyView() {
    return '<h1 class="mb-title">Privacy &amp; support</h1><section class="mb-card mb-main"><h2 class="mb-k">What gets saved?</h2>' +
      '<p class="mb-note" style="color:var(--mb-ink)">Your saved results include the numbers you entered, the result and its date. Weight history includes entries, dates and any notes you add.</p>' +
      '<hr style="border:0;border-top:1px solid var(--mb-edge);margin:18px 0"><h2 class="mb-k">Your choices</h2>' +
      '<p class="mb-note" style="color:var(--mb-ink)">You can use every calculator without an account. In your profile, you can review saved results, export weigh-ins and manage your account.</p>' +
      '<p style="margin:14px 0 0"><a class="mb-link" href="/privacy/">Read the full privacy policy</a></p></section>' +
      '<div class="mb-list"><a class="mb-row" href="/trending-weight-tracker/?view=logbook">' + BOOK_IC + '<span class="mb-rl">View weight log</span>' + I.chev + "</a>" +
      '<a class="mb-row" href="/profile/?view=results">' + SAVE_IC + '<span class="mb-rl">Review saved results</span>' + I.chev + "</a>" +
      '<a class="mb-row" href="/profile/?view=settings">' + M.ICON.gear.replace('width="26" height="26"', 'width="22" height="22"') + '<span class="mb-rl">Account settings</span>' + I.chev + "</a></div>" +
      '<p class="mb-foot">Need help? <a href="mailto:anthony@trainbloom.com" style="color:inherit">Contact Bodymath</a></p>';
  }

  // ---------- measurements (test site, kept out of the beta's screens): only the old /body-measurements/ link opens them ----------
  var measureLoad = null;
  function openMeasure() {
    if (!A.staging) return;
    measureLoad = measureLoad || loadScript("/assets/js/body-data.js").then(function () { return loadScript("/assets/js/measure-panel.js"); });
    measureLoad.then(function () { window.BMMeasurePanel.open(A); }, function () { measureLoad = null; A.toast("Couldn't open measurements. Check your connection and try again."); });
  }

  // ---------- delete account (unchanged behaviour: type DELETE, then everything is removed) ----------
  function openDelete() {
    var sh = M.sheet('<div class="pf-zap"><p class="mb-body"><b>This permanently deletes your account and everything in it:</b> saved results, your weight log, your weight goal and your character. It can&rsquo;t be undone.</p>' +
      '<label class="mb-nl" for="pf-confirm" style="display:block">Type DELETE to confirm</label>' +
      '<input id="pf-confirm" class="mb-note-in" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="DELETE">' +
      '<button type="button" class="mb-btn" data-act="acct-yes" disabled style="background:#f3d6dc;box-shadow:0 4px 0 #d9a3ae">Delete my account</button>' +
      '<p class="mb-err" role="alert" hidden></p></div>', { title: "Delete my account" });
    var d = sh.el;
    d.addEventListener("input", function (e) { if (e.target.id === "pf-confirm") d.querySelector("[data-act=acct-yes]").disabled = e.target.value.trim().toUpperCase() !== "DELETE"; });
    d.addEventListener("click", function (e) { var b = e.target.closest && e.target.closest("[data-act=acct-yes]"); if (b) deleteAccount(b, d); });
  }
  function wipePhotos(c) {                                // progress photo files (test site) live in Storage: remove them first
    if (!A.staging || !c.storage) return Promise.resolve();
    var bucket = c.storage.from("progress-photos"), uid = A.user().id;
    function round() {
      return bucket.list(uid, { limit: 1000 }).then(function (r) {
        if (r.error) { if (/not found/i.test(r.error.message || "")) return; throw r.error; }
        var names = (r.data || []).filter(function (o) { return o && o.name; }).map(function (o) { return uid + "/" + o.name; });
        if (!names.length) return;
        return bucket.remove(names).then(function (d) { if (d.error) throw d.error; return round(); });
      });
    }
    return round();
  }
  function deleteAccount(btn, d) {
    btn.disabled = true; btn.textContent = "Deleting…";
    A.client().then(function (c) {
      return wipePhotos(c).then(function () { return c.rpc("delete_my_account"); }).then(function (r) {
        if (r.error) throw r.error;
        A.forget();
        try { sessionStorage.setItem("bm.toast", "Your account and all your data were deleted."); } catch (e) {}
        return c.auth.signOut({ scope: "local" }).catch(function () {});
      });
    }).then(function () { location.replace("/"); }).catch(function () {
      btn.disabled = false; btn.textContent = "Delete my account";
      var m = d.querySelector(".mb-err"); m.hidden = false;
      m.textContent = "Couldn't delete your account just now. Nothing was removed. Try again, or email anthony@trainbloom.com.";
    });
  }

  // ---------- events ----------
  root.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-act], [data-res], [data-filter], [data-unit]");
    if (!t || !A) return;
    if (t.dataset.res) return openResult(t.dataset.res);
    if (t.dataset.filter) { filter = t.dataset.filter; render(); return; }
    if (t.dataset.unit) {
      var u = t.dataset.unit; prof.preferred_unit = u; render();
      S.saveSettings({ preferred_unit: u }).then(function () { A.toast("Weights will show in " + u + "."); }, function () { A.toast("Couldn't save that. Try again."); });
      return;
    }
    var act = t.dataset.act;
    if (act === "reload") { state = "loading"; render(); start2(); }
    if (act === "log") {
      var wasEmpty = !S.entries.length;
      M.logWeight({ S: S, A: A, date: t.dataset.date, mode: t.dataset.mode, name: name(), unit: prof.preferred_unit || weightUnit(),
        onSaved: function () {
          if (room && room.happy) room.happy();
          flash = wasEmpty ? { kind: "first" } : null;
          render(); M.announce("Weight logged."); afterLog();
        },
        onDeleted: function () { flash = null; render(); } });
    }
    if (act === "out") { t.disabled = true; A.signOut().then(function () { A.toast("Signed out."); location.href = "/"; }); }
    if (act === "delete") openDelete();
  });
  function afterLog() {                                   // keep the profile's "seen" list in step (no surprise faces)
    var seen = prof.seen_stats || [];
    if (S.entries.length && seen.indexOf("weight") < 0) { prof.seen_stats = seen.concat(["weight"]); P.saveProfile(A, { seen_stats: prof.seen_stats }).catch(function () {}); }
  }

  // the habits summary (allowlisted testers on the test database only): today's habits done, from the habit tables
  function loadScript(src) { return new Promise(function (res, rej) { var x = document.createElement("script"); x.src = src; x.onload = res; x.onerror = rej; document.head.appendChild(x); }); }
  function loadHabits() {
    return M.habitsAllowed(A).then(function (ok) {
      habitsOk = ok;
      if (!ok) return;
      var t = P.todayISO();
      return (window.HabitLogic ? Promise.resolve() : loadScript("/assets/js/habits/logic.js")).then(function () {
        return A.client();
      }).then(function (c) {
        return Promise.all([c.from("habits").select("*"), c.from("habit_revisions").select("*"), c.from("habit_entries").select("*").eq("local_date", t)]);
      }).then(function (r) {
        if (r.some(function (x) { return x.error; })) return;
        var L = window.HabitLogic, sum = L.daySummary((r[0].data || []).filter(function (h) { return !h.archived_at; }), r[1].data || [], L.index(r[2].data || []), t, t);
        habits = { done: sum.done, total: sum.total };
        if (!sum.total) habits = null;
      }, function () {});
    });
  }

  var lastUser = null;
  function start2() {
    load().then(function () {
      var q = new URLSearchParams(location.search);
      try {                                               // one-shot: a result just saved on a calculator (12, 18, 20)
        var js = JSON.parse(sessionStorage.getItem("bm.justSaved") || "null"); sessionStorage.removeItem("bm.justSaved");
        if (js && js.calculator && CALC[js.calculator] && !VIEW && (!js.uid || js.uid === A.user().id)) flash = { kind: "saved", calculator: js.calculator };
      } catch (e) {}
      render();
      if (q.get("open") === "measurements" && A.staging) { history.replaceState(history.state, "", location.pathname); openMeasure(); }   // kept private work: the old link still opens it
      var saved = false;
      try { saved = sessionStorage.getItem("bm.characterSaved") === "1"; sessionStorage.removeItem("bm.characterSaved"); } catch (e) {}
      if (saved && room && room.happy) room.happy();
      loadHabits().then(function () { if (habitsOk && !VIEW) render(); });
    }).catch(function (e) {
      if (e && e.stale) return;
      state = e && e.invite ? (e.invite === "error" ? "inviteerr" : "invite") : "error"; render();
    });
  }
  function onAuth() {
    var u = A.user(), uid = u && u.id;
    if (uid && uid !== lastUser) { state = "loading"; flash = null; render(); start2(); }
    if (!uid) state = "loading";
    lastUser = uid;
    if (!uid || state !== "loading") render();
  }
  P.whenAuth(function (auth) {
    A = auth;
    render();
    if (A && A.enabled) { document.addEventListener("bm:auth-change", onAuth); onAuth(); }
  });
})();

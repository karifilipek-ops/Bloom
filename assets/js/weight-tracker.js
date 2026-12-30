// The Trending Weight Tracker page (/trending-weight-tracker/). Behind the same launch switch as accounts.
// Data: BMWeightStore (browser or account). Math: BMTrend (recomputed whenever the weigh-ins or the day change, never stored).
// Charts: BMWeightChart. Words: BM_WEIGHT_COPY (weight-copy.js).
// Rules: colour only ever follows the trend's direction against the goal (mint toward it, coral away; in gain mode up
// is the good direction; no goal = neutral). Single weigh-ins are never judged. No streaks, no BMI. The character
// reacts to logging, and walks the milestone line with the trend.
(function () {
  var root = document.getElementById("tracker");
  if (!root) return;
  var C = window.BM_WEIGHT_COPY, S = window.BMWeightStore, T = window.BMTrend, P = window.BMProfile, CH = window.BMWeightChart, V = window.BMWeightValidate;
  var WI = window.BMWeightImport;                        // reading CSV, paste, export.xml and #hk lines (weight-import.js)
  var LAND = false;                                      // the signed-out landing page (example data, no saving)
  var LB = T.KG_PER_LB, A = null, unit = "lb", res = null, av = null, walker = null, charSpec = null, profName = "";
  // members beta: signed in, the tracker is the Weight tab (BMMembers shell). ?view=logbook | goal are its inner screens.
  var M = window.BMMembers, VIEW = new URLSearchParams(location.search).get("view") || "";
  var ui = { range: "30", demo: "trend", editDate: null, goalEdit: false, confirmDel: null, openRow: null, logLimit: 14, pastRows: 3, imp: null, notice: false,
             impReadId: 0, reading: false, busy: null, impStop: false };
  // "Or try it on this device first" was tapped (signed out, nothing saved yet): the log card instead of the landing,
  // for the rest of this tab's visit
  ui.local = false; try { ui.local = sessionStorage.getItem("bm.wtLocal") === "1"; } catch (e) {}
  var RANGES = { "7": 7, "30": 30, "90": 91, "365": 365 };
  var UA = navigator.userAgent || "";
  function inApp() { return !!(window.BMAuth && window.BMAuth.inApp); }   // auth.js's one rule, read when drawing (it loads after this file)

  // ---------- Apple Health (iPhone) ----------
  // A Shortcut named HK_NAME reads recent weigh-ins from Apple Health and opens this page with them in the address
  // (#hk=date|value|unit lines). layout.js moves them into sessionStorage before analytics loads; hkApply() shows the
  // days that aren't logged yet (a weigh-in typed here always wins) and saves them only after a tap on Save.
  // HK_LINK: the shortcut's iCloud share link. While it is empty the feature is off (D33): no card, no Sync button,
  // and anything arriving in #hk= is thrown away unread.
  var HK_NAME = "Bodymath Sync", HK_LINK = "";
  function IOS() { return !inApp() && (/iPhone|iPad|iPod/.test(UA) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)); }
  function hkState() { try { return JSON.parse(localStorage.getItem("bm.hk") || "{}") || {}; } catch (e) { return {}; } }
  function hkSet(patch) { var s = hkState(); Object.keys(patch).forEach(function (k) { s[k] = patch[k]; }); try { localStorage.setItem("bm.hk", JSON.stringify(s)); } catch (e) {} }

  // ---------- units and formatting ----------
  function toKg(w, u) { return u === "kg" ? w : w * LB; }
  function fromKg(kg) { return unit === "kg" ? kg : kg / LB; }
  function fmt(v, dec) { return (Math.round(v * 10) / 10).toLocaleString("en-US", { minimumFractionDigits: dec == null ? 1 : dec, maximumFractionDigits: 1 }); }
  function fmtW(v) { return fmt(v) + " " + C.units[unit]; }
  function fmtKg(kg) { return fmtW(fromKg(kg)); }
  function fmtDelta(kg) { return fmt(Math.abs(fromKg(kg) - fromKg(0))) + " " + C.units[unit]; }
  function signed(kg) { var v = fromKg(kg) - fromKg(0); return (v > 0.04 ? "+" : v < -0.04 ? "−" : "") + fmt(Math.abs(v)) + " " + C.units[unit]; }
  function dayLabel(iso, withYear) { return P.day(new Date(iso + "T12:00:00"), withYear); }
  function today() { return P.todayISO(); }
  var esc = P.esc;
  function goalUnitConv(v, u) { return u && u !== unit ? fromKg(toKg(v, u)) : v; }   // a goal number shown in the page's unit

  // ---------- goal mode (the calorie goal leads when there is one) ----------
  var FROM_CALORIE = { cut: "lose", bulk: "gain", recomp: "maintain" };
  function lockedMode() { return S.mode === "account" && S.calorieGoal && FROM_CALORIE[S.calorieGoal] || null; }
  function goalMode() { return LAND ? "lose" : lockedMode() || S.settings.goal_mode || null; }
  // +1 when that direction of trend is toward the goal, -1 away, 0 neutral
  function towards(deltaKg) {
    var m = goalMode();
    if (!m || m === "maintain" || Math.abs(fromKg(deltaKg) - fromKg(0)) < 0.05) return 0;
    return (m === "lose" ? -deltaKg : deltaKg) > 0 ? 1 : -1;
  }
  function dirClass(deltaKg) { var t = towards(deltaKg); return t > 0 ? "wt-toward" : t < 0 ? "wt-away" : ""; }
  function pillClass(deltaKg) { var t = towards(deltaKg); return t > 0 ? "wt-pill wt-good" : t < 0 ? "wt-pill wt-bad" : "wt-pill"; }
  function arrow(deltaKg) { var v = fromKg(deltaKg) - fromKg(0); return Math.abs(v) < 0.05 ? "" : v < 0 ? "↓ " : "↑ "; }
  function rateTxt(kgPerWeek) { return arrow(kgPerWeek) + fmt(Math.abs(fromKg(kgPerWeek) - fromKg(0))); }

  // ---------- compute ----------
  // The trend is worked out again only when the weigh-ins or the day change. Every store write puts a new array in
  // S.entries, so the same array on the same day means the same answer: a range tap or a unit switch redraws without
  // recomputing ten years of days. The landing's example (res = demoDays()) clears the key.
  var resKey = null;
  function recompute() {
    var t = today();
    if (resKey && resKey.entries === S.entries && resKey.today === t) return;
    res = S.entries.length ? T.compute(S.entries.map(function (e) { return { date: e.date, kg: toKg(e.weight, e.unit) }; }), { today: t }) : null;
    resKey = { entries: S.entries, today: t };
  }
  function dayOf(date) { if (!res) return null; var i = T.dayNum(date) - T.dayNum(res.days[0].date); return res.days[i] || null; }

  // The trend chart's starting height without the members card: a bit over a quarter of the screen. Worked out once per
  // screen width: a phone's address bar sliding away changes the window's height, and a range tap after that would
  // otherwise make the chart jump and push its buttons out from under the thumb.
  var GROW = 1.39;                                       // how much taller the chart gets as the page scrolls: 160 -> 222 (Tony, 2026-12-30: 30% further than the 48 px before)
  var restH = 0, restW = 0;
  function plainRest() {
    if (restW !== window.innerWidth) { restW = window.innerWidth; restH = Math.round(Math.max(320, Math.min(440, (window.innerHeight || 800) * 0.5)) * 0.58); }
    return restH;
  }

  // ---------- page ----------
  // A redraw keeps the page's height until the new screen is in, so the browser doesn't move someone who is near the end
  // of the page.
  function render() {
    var box = root.querySelector(".wt-grows") && root.parentElement;
    if (box) box.style.minHeight = box.offsetHeight + "px";
    try { drawPage(); } finally { if (box) box.style.minHeight = ""; }
  }
  var landed = null, early = false, tapped = null;         // the landing on screen; drawn ahead of sign-in; the button tapped meanwhile
  function drawPage() {
    if (!A || !A.enabled) {
      root.innerHTML = '<div class="pf-box pf-center"><p>' + esc(C.notAvailable) + "</p></div>";   // the header's "Back to all tools" is the way back
      return;
    }
    shownDay = today();                                  // the day this screen was drawn for (midnight rollover)
    ui.warned = null;                                    // a redraw drops the plausibility prompt (the next Save asks again)
    LAND = S.mode === "local" && !S.entries.length && !ui.local;
    if (S.mode === "account" && M) return renderMember();
    if (M) M.unshell();
    root.classList.toggle("wt-landing-m", LAND && !!M);
    if (LAND) {
      res = demoDays(); resKey = null;
      var h0 = landing();
      if (h0 === landed && root.querySelector(".wt-example")) return;   // already there, drawn before sign-in was known
      landed = h0; root.innerHTML = h0; afterRender(); return;
    }
    landed = null;
    recompute();
    var n = S.entries.length, h = "";
    h += '<header class="wt-head"><h1>' + esc(C.title) + '</h1><p class="wt-intro">' + esc(C.intro) + "</p></header>";
    h += whereNote();
    if (ui.logOpen == null) ui.logOpen = !n;              // no weigh-ins yet: the log starts open
    // Tony's order (2026-12-30): the graph, the milestone, predictions, the logbook
    var rest = logCard() + hkCard();
    if (n) rest += goalCard() + predictCard() + logbookCard() + '<p class="wt-export"><button type="button" class="pf-link mb-link--btn" data-act="export">' + esc(C.exportCsv) + "</button></p>";
    root.innerHTML = h + (n ? trendCard() + below(rest) : rest);
    afterRender();
  }

  // everything after the trend card: it stands still while the chart grows with the scroll (weight-chart.js, slide())
  function below(h) { return '<div class="wt-below"><div class="wt-rest">' + h + "</div></div>"; }

  // ---------- members beta: the Weight tab (mockups 8, 26-29) ----------
  function renderMember() {
    M.shell(A, { tab: "weight", back: VIEW ? "/trending-weight-tracker/" : null });
    recompute();
    var n = S.entries.length, h = "", t = S.find(today());
    var here = A.localWeighins ? A.localWeighins() : 0;     // weigh-ins from before signing in: never added without asking
    if (!here) { ui.localAsk = null; ui.localErr = false; }
    var ask = !here ? "" : ui.localAsk === "remove"
      // Skip, second step: nothing is removed until this explicit tap; Keep them is the default focus
      ? '<section class="mb-card mb-main mb-import" aria-labelledby="mb-importq"><h2 class="mb-k" id="mb-importq" style="text-transform:none;letter-spacing:.04em">' + esc(C.localRemoveQ(here)) + "</h2>" +
        '<button type="button" class="mb-btn wt-btn-danger" data-act="local-remove">' + esc(C.localRemoveYes) + "</button>" +
        '<button type="button" class="mb-btn mb-ghost" data-act="local-keep">' + esc(C.localKeep) + "</button>" +
        '<p class="mb-center" style="margin:10px 0 0"><button type="button" class="mb-link mb-link--btn" data-act="local-export">' + esc(C.localExport) + "</button></p></section>"
      : '<section class="mb-card mb-main mb-import"><h2 class="mb-k" style="text-transform:none;letter-spacing:.04em">' + here + " weigh-in" + (here === 1 ? "" : "s") + " saved on this device</h2>" +
        '<p class="mb-note">They were logged before you signed in. Add them to this account, or skip them.</p>' +
        '<button type="button" class="mb-btn" data-act="local-add">Add to my account</button>' +
        (ui.localErr ? '<p class="mb-err" role="alert">' + esc(C.localAddFailed) + "</p>" : "") +
        '<p class="mb-center" style="margin:10px 0 0"><button type="button" class="mb-link mb-link--btn" data-act="local-skip">Skip</button></p></section>';
    if (VIEW === "logbook") {
      h = '<div class="mb-titlerow"><h1 class="mb-title">' + esc(C.logbookTitle) + "</h1>" + (n ? '<button type="button" class="mb-link mb-link--btn" data-act="export">' + esc(C.exportCsv) + "</button>" : "") + "</div>" +
        (n ? memberLogbook() : '<p class="mb-note">No weigh-ins yet.</p>') +
        '<button type="button" class="mb-btn" data-act="sheet">Add a weigh-in</button>' +
        '<p class="mb-center" style="margin:14px 0 0"><button type="button" class="mb-link mb-link--btn" data-act="past-toggle" aria-expanded="' + !!ui.pastOpen + '">Import previous weigh-ins</button></p>' +
        (ui.pastOpen ? pastCard() : "");
    } else if (VIEW === "goal") {
      if (ui.goalEdit == null || ui.goalEdit === false && !ui.goalShown) { ui.goalEdit = true; ui.goalShown = true; }
      h = '<h1 class="mb-title">' + esc(C.goalTitle) + "</h1>" + (n ? goalCard() : '<p class="mb-note">Log a weigh-in first, then set a goal from your trend.</p>');
    } else {
      h = '<div class="mb-titlerow"><h1 class="mb-title">Trending weight</h1><button type="button" class="mb-help" data-act="help" aria-label="How the trend works">?</button></div>';
      h += t ? '<div class="mb-logged mb-loggedtop">' + M.ICON.tick + "<span>" + esc(fmtW(goalUnitConv(t.weight, t.unit))) + ' logged today</span><button type="button" data-act="sheet" data-date="' + t.date + '">Edit</button></div>'
        : '<button type="button" class="mb-btn mb-logfirst" data-act="sheet">+ Log today&rsquo;s weight</button>';
      if (n) h += trendCard().replace('<section class="pf-box wt-trend">', '<section class="pf-box wt-trend mb-wtcard" id="mb-wchart">') + below(milestoneCard() + predictCard() +   // Tony's order (2026-12-30)
        '<div class="mb-list mb-booklist"><a class="mb-row mb-booklink" href="/trending-weight-tracker/?view=logbook"><img src="/assets/icons/book.svg" alt=""><span class="mb-rl">' + esc(C.logbookTitle) + "</span>" + M.ICON.chev + "</a></div>");
      else h += '<section class="mb-card mb-main"><p class="mb-note" style="margin:0">Log your first weigh-in to start your trend. Daily weights bounce around; the trend shows the direction.</p></section>';
    }
    root.innerHTML = '<div class="mb-page wt-member">' + ask + h + "</div>";
    afterRender();
    var wcd = root.querySelector("#mb-wchart");
    if (wcd) { var plot = wcd.querySelector(".wt-chart svg") || wcd.querySelector(".wt-chart"); M.growIn("weight", wcd, plot); M.growMark("weight", wcd, plot); }
    var go = null; try { go = sessionStorage.getItem("bm.afterSignin"); sessionStorage.removeItem("bm.afterSignin"); } catch (e) {}
    if (go === "weight-first" && !n && !VIEW) openSheet(null, "first");   // Start tracking free: signed in, straight to the first weigh-in
  }
  function memberLogbook() {                             // mockup 28: one table, newest first, a pencil on each row
    var list = S.entries.slice().reverse().slice(0, ui.logLimit), PEN = '<img src="/assets/icons/pen.svg" alt="">';
    var h = '<section class="mb-card mb-main mb-book"><table><thead><tr><th>' + esc(C.colDate) + "</th><th>Weight</th><th>" + esc(C.colTrend) + '</th><th><span class="sr-only">Edit</span></th></tr></thead><tbody>';
    list.forEach(function (e) {
      var d = dayOf(e.date), note = (e.tags || []).map(function (t) { return C.tags[t] || t; }).concat(e.note ? [e.note] : []).join(" · ");
      h += "<tr><td>" + esc(dayLabel(e.date)) + (note ? '<small>' + esc(note) + "</small>" : "") + "</td><td>" + esc(fmtW(goalUnitConv(e.weight, e.unit))) + '</td><td class="mb-tr">' + (d ? esc(fmtKg(d.filtered)) : "") +
        '</td><td><button type="button" class="mb-pen" data-act="edit" data-date="' + e.date + '" aria-label="Edit ' + esc(dayLabel(e.date, true)) + '">' + PEN + "</button></td></tr>";
    });
    return h + "</tbody></table>" + (S.entries.length > ui.logLimit ? '<p class="mb-center" style="margin:10px 0 0"><button type="button" class="mb-link mb-link--btn" data-act="more">' + esc(C.showMore) + "</button></p>" : "") + "</section>";
  }
  // the 'toward' cue without colour: the site's pixel check (W11, A3g), hidden from assistive tech (the words say it)
  var CHECK = '<span class="wt-check" aria-hidden="true"></span>';
  function milestoneCard() {
    var g = goalNumbers(), trend = fromKg(res.trend);
    var hasGoal = g.mode === "maintain" ? g.lo != null && g.hi != null : g.mode && g.target != null;
    var h = '<section class="mb-card mb-msc mb-night">';
    if (!hasGoal) return h + '<h2 class="mb-k">Next milestone</h2><p class="mb-note">Set a weight goal to see milestones on the way.</p><p style="margin:8px 0 0"><a class="mb-link" href="/trending-weight-tracker/?view=goal">Set a goal</a></p></section>';
    if (g.mode === "maintain") {
      var inside = trend >= g.lo && trend <= g.hi;
      return h + '<h2 class="mb-k">Your range</h2><div class="mb-big" style="margin-top:10px;font-size:34px">' + esc(fmt(g.lo) + "–" + fmt(g.hi)) + "<small>" + esc(C.units[unit]) + "</small></div>" +
        '<p class="mb-note">' + (inside ? CHECK : "") + esc(inside ? "Your trend is inside your range." : trend > g.hi ? C.outRangeAbove(fmtW(trend - g.hi)) : C.outRangeBelow(fmtW(g.lo - trend))) + "</p></section>";
    }
    var p = progress(g, trend);
    if (p.wrongSide) return h + '<h2 class="mb-k">Next milestone</h2><p class="mb-note">' + esc(C.targetWrongSide(g.mode)) + ' <a class="mb-link" href="/trending-weight-tracker/?view=goal">Edit goal</a></p></section>';
    if (p.reached >= p.stones.length) return h + '<h2 class="mb-k">' + CHECK + 'Goal reached</h2><p class="mb-note">' + esc(C.goalReached) + "</p></section>";
    return h + '<h2 class="mb-k">Next milestone</h2><div class="mb-kline" style="align-items:center;margin-top:8px"><div class="mb-msv">' + esc(fmtW(p.next)) + '</div><div class="mb-togo">' + esc(toGoTxt(trend - p.next)) + "</div></div>" +
      '<div class="wt-track mb-track" role="img" aria-label="' + esc(C.milestoneDone(Math.min(p.reached, p.stones.length), p.stones.length) + ", " + p.pct + "% " + C.complete) + '">' +
      '<div class="wt-track-line"><i style="width:' + p.pct + '%"></i></div><span class="wt-node on" style="left:0"></span>' +
      p.stones.map(function (x, k) { return '<span class="wt-node' + (k < p.reached ? " on" : "") + (k === p.stones.length - 1 ? " last" : "") + '" style="left:' + p.pos[k] + '%" title="' + esc(fmtW(x)) + '"></span>'; }).join("") +
      '<div class="wt-walker" id="wt-walker" style="left:' + p.pct + '%"></div></div>' +
      '<div class="mb-kline mb-msends"><span>Start ' + esc(fmt(p.start, 0) + " " + C.units[unit]) + "</span><span>Goal " + esc(fmt(g.target, 0) + " " + C.units[unit]) + "</span></div></section>";
  }
  function openSheet(date, mode) {
    M.logWeight({ S: S, A: A, date: date || undefined, mode: mode, name: profName, unit: unit,
      onSaved: function () { recompute(); render(); M.announce(C.saved || "Weigh-in saved."); },
      onDeleted: function () { recompute(); render(); } });
  }
  function helpSheet() {
    // the last 30 real days (up to the last weigh-in), never the held days after it
    var d = res ? realDays().slice(-30) : [], from = d.length ? fromKg(d[0].filtered) : null, to = res ? fromKg(res.trend) : null;
    var line = from != null && d.length > 1 ? "Over the last " + d.length + " days, your trend went from " + fmt(from) + " to " + fmt(to) + " " + C.units[unit] + ". That&rsquo;s " +
      (Math.abs(to - from) < 0.05 ? "no change" : fmt(Math.abs(to - from)) + " " + C.units[unit] + (to < from ? " down" : " up")) + ", even with a few higher weigh-ins." : "Log a few days to see what your trend is doing.";
    if (res && res.daysSince >= 2) line += " " + esc(C.lastWeighinAgo(res.daysSince));
    var sh = M.sheet('<p class="mb-body">Each dot is a weigh-in. Your trend line smooths out daily changes so you can see the direction over time.</p><p class="mb-body">' + line + "</p>" +
      '<button type="button" class="mb-btn" data-mb="close">Got it</button>', { title: "How the trend works" });
    return sh;
  }

  function whereNote() {
    // inside an app's browser the sign-in box (with the app warning) comes first, then (saving on this device) what can happen to the data
    if (inApp()) return '<div class="wt-where wt-inapp" data-signin="weight"></div>' + (S.mode === "local" && !LAND ? storageNote() : "");   // BMAuth.mountSignIn (afterRender)
    if (S.mode === "local") return storageNote();
    return "";
  }

  // the sign-in box's Copy link (under the app warning) once BMAuth.mountSignIn has drawn it
  function inAppFocus(n) { var wn = root.querySelector(".wt-inapp [data-si=copy]"); if (wn) wn.focus(); else if (n < 50) setTimeout(function () { inAppFocus(n + 1); }, 100); }
  // saved on this device: browsers can clear it; sign in or export a CSV (both inline in the sentence)
  function storageNote() {
    return '<div class="wt-where wt-storage"><p>' + esc(C.storageRisk) + ' <button type="button" class="pf-link" data-act="signin">' + esc(C.storageRiskSignIn) + "</button>" +
      esc(C.storageRiskOr) + '<button type="button" class="pf-link" data-act="export">' + esc(C.storageRiskExport) + "</button>" + esc(C.storageRiskEnd) + "</p></div>";
  }

  // a. demo (no data yet)
  var DEMO = null;
  // The example's weigh-ins before its last 30 days: n made-up mornings (lb), the same on every visit. A steady loss, a
  // flat stretch, a small regain, then down again to where the last 30 days start.
  function demoYear(n) {
    var turns = [[0, 226], [0.33, 215.6], [0.45, 215], [0.55, 216.8], [0.78, 211.6], [0.86, 211.4], [1, 207.7]], r = 11, out = [];
    function rnd() { r = (r * 16807) % 2147483647; return r / 2147483647; }
    for (var i = 0; i < n; i++) {
      var at = i / n, k = 1;
      while (turns[k][0] < at) k++;
      var a = turns[k - 1], b = turns[k], level = a[1] + (b[1] - a[1]) * (at - a[0]) / (b[0] - a[0]);
      out.push(Math.round((level + (rnd() + rnd() + rnd() - 1.5) * 1.7) * 10) / 10);
    }
    return out;
  }
  function demoDays() {
    if (DEMO) return DEMO;
    if (M) {
      var lb = [207.8, 207.2, 206.6, 208.3, 206.8, 206.1, 207.8, 207.1, 207.0, 207.2, 206.6, 206.2, 205.6, 206.9, 206.1, 205.3, 205.8, 206.6, 205.7, 206.7, 206.2, 205.3, 205.1, 204.3, 206.5, 205.1, 204.8, 205.2, 204.9, 205.6];
      lb = demoYear(365 - lb.length).concat(lb);         // a year of weigh-ins, so 90D and 1Y have something to show
      var t1 = T.dayNum(today()) - lb.length + 1;
      DEMO = T.compute(lb.map(function (v, i) { return { date: T.dateStr(t1 + i), kg: v * LB }; }), { today: today() });
      return DEMO;
    }
    var r = 7, w = 196, e = 0, out = [], t0 = T.dayNum(today()) - 89;
    function rnd() { r = (r * 16807) % 2147483647; return r / 2147483647; }
    for (var i = 0; i < 90; i++) {
      w += i < 40 ? -1 / 7 : i < 60 ? 0 : -1.4 / 7;
      e = 0.5 * e + 0.9 * (rnd() + rnd() + rnd() - 1.5) * 1.6;
      if (rnd() < 0.85) out.push({ date: T.dateStr(t0 + i), kg: (w + e + (rnd() < 0.06 ? 2.5 : 0)) * LB });
    }
    DEMO = T.compute(out, { today: today() });
    return DEMO;
  }
  function demoCard() {
    return '<section class="pf-box wt-demo"><div class="pf-box-h"><h2>' + esc(C.demoLabel) + "</h2></div>" +
      '<div class="seg" role="group" aria-label="' + esc(C.demoLabel) + '"><button type="button" data-demo="scale" aria-pressed="' + (ui.demo === "scale") + '">' + esc(C.demoScale) + "</button>" +
      '<button type="button" data-demo="trend" aria-pressed="' + (ui.demo === "trend") + '">' + esc(C.demoTrend) + "</button></div>" +
      '<div class="wt-chart" id="wt-demo-chart"></div><p class="pf-note">' + esc(C.demoCaption) + "</p></section>";
  }

  function rangeWords() { return ui.range === "365" ? "1 year" : ui.range + " days"; }   // the range shown, in words
  // The example's caption, from the numbers on screen (the range shown, the unit picked): the biggest one-day jump
  // between two weigh-ins and how far the trend fell over the same days. Only said when the data shows both.
  function exampleLine() {
    var dd = rangeDays(), jump = 0, u = C.units[unit];
    for (var i = 1; i < dd.length; i++) if (dd[i].weighin != null && dd[i - 1].weighin != null) jump = Math.max(jump, fromKg(dd[i].weighin) - fromKg(dd[i - 1].weighin));
    var fell = fromKg(dd[0].smoothed) - fromKg(dd[dd.length - 1].smoothed);
    if (!(jump >= 0.5 && fell >= 0.2 && dd.length >= 7)) return C.demoCaption;
    return "The scale jumped " + fmt(jump) + " " + u + " in a day. The trend fell " + fmt(fell) + " " + u + " in " + rangeWords() + ".";
  }
  // a2. the landing page: what it is, why it helps, the real chart on example data, what it does, sign up
  function landing() {
    var cta = function () {
      return '<div class="wt-ctabox"><button type="button" class="btn pf-log wt-cta" data-act="signin">' + esc(C.landCta) + "</button>" +
        '<p class="wt-ctanote">' + esc(C.landCtaNote) + "</p></div>";
    };
    var card = trendCard().replace('<section class="pf-box wt-trend">', '<section class="pf-box wt-trend wt-example" aria-label="' + esc(C.landExample) + '"><p class="wt-extag">' + esc(C.landExample) + "</p>");
    if (M) {                                              // members beta: the preview (mockup 22)
      var line = exampleLine();
      card = card.replace('<p class="wt-extag">' + esc(C.landExample) + "</p>", '<div class="mb-kline mb-exhead"><h2 class="mb-k">' + esc(C.landExample) + '</h2><span class="mb-small">' + esc(rangeWords()) + "</span></div>");
      return '<header class="wt-head wt-hero"><h1>' + esc(C.title) + '</h1><p class="wt-hook">' + esc(C.landHook) + ".</p></header>" + (inApp() ? whereNote() : "") + card + below(
        '<p class="wt-hook wt-caption">' + esc(line) + "</p>" +
        '<div class="wt-ctabox"><button type="button" class="btn pf-log wt-cta" data-act="start">Start tracking free</button><p class="wt-ctanote">' + esc(C.landCtaNoteFree) + "</p>" +
        '<button type="button" class="mb-link mb-link--btn" data-act="try-local">' + esc(C.tryLocal) + "</button></div>" +
        '<section class="pf-box wt-why"><h2>' + esc(C.landWhyTitle) + '</h2><ul class="wt-points">' +
        C.landPoints.map(function (p) { return "<li><b>" + esc(p[0]) + "</b> " + esc(p[1]) + "</li>"; }).join("") + "</ul></section>");
    }
    return '<header class="wt-head wt-hero"><h1>' + esc(C.title) + '</h1><p class="wt-hook">' + esc(C.landHook) + '</p><p class="wt-intro">' + esc(C.landIntro) + "</p></header>" +
      (inApp() ? whereNote() : "") + cta() + card + below(
      '<section class="pf-box wt-why"><h2>' + esc(C.landWhyTitle) + '</h2><ul class="wt-points">' +
      C.landPoints.map(function (p) { return "<li><b>" + esc(p[0]) + "</b> " + esc(p[1]) + "</li>"; }).join("") + "</ul></section>" + cta());
  }

  // b. log a weigh-in: date, weight, notes. Nothing else.
  function logCard() {
    if (!ui.logOpen && !ui.imp) {
      var hk = IOS() && hkState();
      return '<section class="pf-box wt-log wt-log-closed"><div class="wt-avatar wt-avatar-s" id="wt-avatar"></div>' +
        '<button type="button" class="wt-logbtn" data-act="log-open" aria-expanded="false">+ ' + esc(C.logWeight) + "</button>" +
        (HK_LINK && hk && hk.on ? '<button type="button" class="wt-syncbtn" data-act="hk-sync">' + HEART + esc(C.hkSync) + "</button>" +
          '<p class="wt-hklast">' + esc(C.hkLast(hkAgo(hk.last))) + "</p>" : "") + "</section>";
    }
    var d = ui.editDate || today(), e = S.find(d), note = e ? e.note : "";
    return '<section class="pf-box wt-log"><div class="wt-log-top"><div class="wt-avatar" id="wt-avatar"></div><h2>' + esc(C.logTitle) + "</h2>" +
      (S.entries.length ? '<button type="button" class="pf-link mb-link--btn wt-logclose" data-act="log-close" aria-expanded="true">' + esc(C.hide) + "</button>" : "") + "</div>" +
      '<form data-form="log" novalidate><div class="wt-logrow">' +
      '<label class="wt-f"><span>' + esc(C.date) + '</span><input type="date" id="wt-date" value="' + esc(d) + '" max="' + esc(today()) + '"></label>' +
      '<div class="wt-f wt-f-w"><div class="wt-wlabel"><label for="wt-weight">' + esc(C.weight) + "</label>" +
      '<div class="wt-unitseg" role="group" aria-label="Units"><button type="button" data-unit="lb" aria-pressed="' + (unit === "lb") + '">lb</button><button type="button" data-unit="kg" aria-pressed="' + (unit === "kg") + '">kg</button></div></div>' +
      '<div class="mb-ruler"><input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" class="bm-num" id="wt-weight" maxlength="7" value="' +
      (e ? esc(fmt(goalUnitConv(e.weight, e.unit)).replace(/,/g, "")) : "") + '"></div>' + (e ? "" : '<p class="wt-hint">' + esc(C.slideHint) + "</p>") + "</div></div>" +
      '<label class="wt-f wt-notes"><span>' + esc(C.notes) + '</span><textarea id="wt-notetext" rows="2" maxlength="280" placeholder="' + esc(C.notePlaceholder) + '">' + esc(note) + "</textarea></label>" +
      '<p class="wt-hint" id="wt-hint">' + (e ? esc(C.replaces(fmtW(goalUnitConv(e.weight, e.unit)))) : "") + "</p>" +
      (ui.notice ? '<p class="wt-notice">' + esc(C.notesNotice) + "</p>" : "") +
      '<button type="submit" class="btn pf-log">' + esc(C.save) + '</button><p class="pf-err" role="alert" hidden></p>' +
      '<p class="wt-useu" hidden><button type="button" class="pf-link mb-link--btn" data-act="use-unit"></button></p></form>' + pastCard() + "</section>";
  }

  var HEART = '<svg class="wt-heart" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.5 3 5 6.4 5c2 0 3.5 1.1 4.3 2.4h2.6C14.1 6.1 15.6 5 17.6 5 21 5 23.1 8.5 21.6 11.8 19.5 16.4 12 21 12 21z"/></svg>';
  function hkAgo(ms) {
    if (!ms) return C.hkNever;
    var m = Math.round((Date.now() - ms) / 60000);
    return m < 2 ? C.agoNow : m < 60 ? C.agoMin(m) : m < 60 * 36 ? C.agoHr(Math.round(m / 60)) : C.agoDay(Math.round(m / 1440));
  }
  // b2. Apple Health: Connect (until the first sync), then the Sync button lives in the log bar
  function hkCard() {
    var hk = hkState();
    if (!IOS() || !HK_LINK || hk.on || hk.hide) return "";
    return '<section class="pf-box wt-hkcard"><div class="wt-hkrow"><div class="wt-hkicon">' + HEART + '</div><p><b>' + esc(C.hkTitle) + "</b>" + esc(C.hkPitch) + "</p></div>" +
      '<button type="button" class="btn pf-log wt-hkbtn" data-act="hk-connect">' + esc(C.hkConnect) + "</button>" +
      '<p class="wt-hknote">' + esc(C.hkNote) + "</p>" +
      '<p class="wt-hklinks"><button type="button" class="pf-link mb-link--btn" data-act="hk-sync">' + esc(C.hkHaveIt) + '</button><button type="button" class="pf-link mb-link--btn" data-act="hk-hide">' + esc(C.hkNotNow) + "</button></p></section>";
  }
  // Runs the shortcut. If Safari is still showing this page a few seconds later, Shortcuts probably didn't open.
  function hkRun() {
    var left = false, off = function () { if (document.visibilityState === "hidden") left = true; };
    document.addEventListener("visibilitychange", off);
    window.addEventListener("pagehide", off);
    setTimeout(function () {
      document.removeEventListener("visibilitychange", off); window.removeEventListener("pagehide", off);
      if (!left && document.visibilityState === "visible") A.toast(C.hkNoApp);
    }, 5000);
    location.href = "shortcuts://run-shortcut?name=" + encodeURIComponent(HK_NAME);
  }
  // Weigh-ins from the shortcut. Feature off (HK_LINK empty): dropped unread. On: the same date and weight rules as
  // every import (weight-import.js), then a preview sheet; nothing is saved without a tap on Save.
  function hkApply() {
    var raw = null;
    try { raw = sessionStorage.getItem("bm.hk.in"); sessionStorage.removeItem("bm.hk.in"); } catch (e) {}
    if (raw == null || !HK_LINK) return;
    hkSet({ on: true, last: Date.now() });
    var got = WI.hkRows(raw, today()), add = got.list.filter(function (x) { return !S.find(x.date); });
    if (!add.length) { render(); A.toast(!got.list.length ? C.hkBad : C.hkNone); return; }
    var rows = add.slice(-8).reverse().map(function (e) { return "<tr><td>" + esc(dayLabel(e.date, true)) + "</td><td>" + esc(fmt(e.weight) + " " + e.unit) + "</td></tr>"; }).join("");
    var sh = M.sheet('<table class="wt-table wt-hkprev"><tbody>' + rows + (add.length > 8 ? '<tr><td colspan="2">… +' + (add.length - 8) + "</td></tr>" : "") + "</tbody></table>" +
      (got.skipped ? '<p class="mb-note">' + esc(C.importSkipped(got.skipped)) + "</p>" : "") +
      '<button type="button" class="mb-btn" data-act="hk-save">' + esc(C.save) + '</button><p class="mb-center" style="margin:10px 0 0"><button type="button" class="mb-link mb-link--btn" data-mb="close">' + esc(C.cancel) + "</button></p>",
      { title: C.hkAsk(add.length), cls: "wt-hksheet" });
    sh.el.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-act=hk-save]"); if (!b || b.disabled) return;
      b.disabled = true;
      S.upsert(add).then(function () { sh.close(); render(); if (av) av.happy(); A.toast(C.hkNew(add.length)); })
        .catch(function (err) { b.disabled = false; if (err && err.saved) render(); if (err && err.consentDeclined) return; window.BMReport && window.BMReport("weight_import", { stage: "health", status: err && err.status }); A.toast(err && err.saved ? C.importPartial(err.saved, err.total) : failText(err, C.saveFailed)); });
    });
  }

  // c. past weigh-ins + CSV import
  function pastCard() {
    var rows = "";
    for (var i = 0; i < ui.pastRows; i++) rows += '<div class="wt-pastrow"><input type="date" data-draft="past-d' + i + '" max="' + today() + '" aria-label="' + esc(C.date) + '"><input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" class="bm-num" data-draft="past-w' + i + '" aria-label="' + esc(C.weight) + '" placeholder="' + esc(C.units[unit]) + '"></div>';
    var h = '<details class="wt-past"' + (ui.imp || ui.pastOpen ? " open" : "") + '><summary>' + esc(C.pastTitle) + "</summary>" +
      '<form data-form="past" novalidate>' + rows + '<div class="pf-btns"><button type="button" class="pf-mini" data-act="addrow">' + esc(C.addRow) + '</button><button type="submit" class="pf-mini pf-primary">' + esc(C.saveRows) + '</button></div><p class="pf-err" role="alert" hidden></p></form>' +
      '<h3 class="wt-h3">' + esc(C.importTitle) + '</h3><p class="pf-note">' + esc(C.importHelp) + "</p>" +
      // sr-only, not hidden: the file input stays in the tab order (Enter or Space opens the chooser)
      '<label class="pf-mini wt-file">' + esc(C.importPick) + '<input type="file" accept=".csv,text/csv,text/plain,.xml,text/xml,application/xml,.zip,application/zip" id="wt-file" class="sr-only"' + (impLocked() ? " disabled" : "") + "></label>" +
      '<p class="pf-note wt-hk">' + esc(C.importHealth) + "</p>" + (ui.impMsg ? '<p class="pf-note wt-impmsg" role="status">' + esc(ui.impMsg) + "</p>" : "") +
      (ui.reading ? '<p class="wt-readcancel"><button type="button" class="' + (S.mode === "account" ? "mb-link" : "pf-link") + ' mb-link--btn" data-act="read-cancel">' + esc(C.cancel) + "</button></p>" : "") +
      '<p class="pf-note"><label for="wt-paste">' + esc(C.importOr) + '</label></p><textarea id="wt-paste" rows="3" placeholder="2026-03-01, 182.4"></textarea>' +
      '<div class="pf-btns"><button type="button" class="pf-mini" data-act="parse"' + (impLocked() ? " disabled" : "") + ">" + esc(C.importPreview) + "</button></div>" + importPreview() + "</details>";
    return h;
  }

  // d1. weight trend: trend, latest, this week's rate, the change over the range, and the chart
  // The chart follows the day-by-day trend: each point is the trend as it stood that day (what the Trend number
  // showed then), so the line bends with real changes like a moving average, instead of the after-the-fact smoothed curve.
  // Real days only (first to last weigh-in): the held days after the last weigh-in are never drawn or counted.
  function realDays() { return res.days.filter(function (d) { return !d.held; }); }
  function rangeDays() {
    var nDays = RANGES[ui.range], real = realDays(), d = isFinite(nDays) ? real.slice(-nDays) : real;   // filter first, then slice
    return d.map(function (x) { return Object.assign({}, x, { smoothed: x.filtered }); });
  }
  function toGoTxt(v) { return Math.abs(v) < 0.05 ? C.almost : fmt(Math.abs(v)) + " " + C.units[unit] + " " + C.toGo; }
  function changeWords(kg) {
    var v = fromKg(kg) - fromKg(0);
    if (Math.abs(v) < 0.05) return C.noChange;
    return fmt(Math.abs(v)) + " " + C.units[unit] + " " + (v < 0 ? C.down : C.up);
  }
  function trendCard() {
    var latest = res.latest, rate = res.weeklyRate, days = rangeDays();
    var change = days[days.length - 1].smoothed - days[0].smoothed;
    var ago = res.daysSince >= 2 ? '<p class="wt-sub">' + esc(C.latestAgo(res.daysSince)) + "</p>" : "";
    var rateCell = rate == null ? '<div class="wt-st"><span>' + esc(C.rateShort) + '</span><b class="wt-soon">' + esc(res.rateStale ? "—" : C.soon) + "</b></div>"
      : '<div class="wt-st"><span>' + esc(C.rateShort) + '</span><b class="' + dirClass(rate) + '">' + esc(signedNum(rate)) + " <small>" + esc(M ? C.units[unit] : C.units[unit] + " / " + C.wk) + "</small></b></div>";
    return '<section class="pf-box wt-trend"><div class="wt-th"><h2>' + esc(C.trendTitle) + "</h2>" +
      (days.length > 1 ? '<span class="wt-chg">' + esc(changeWords(change)) + "</span>" : "") + "</div>" +
      '<div class="wt-statrow"><div class="wt-st"><span>' + esc(C.trendNow) + "</span><b>" + esc(fmt(fromKg(res.trend))) + " <small>" + esc(C.units[unit]) + "</small></b></div>" +
      '<div class="wt-st"><span>' + esc(C.latestShort) + "</span><b>" + esc(fmt(fromKg(latest.kg))) + " <small>" + esc(C.units[unit]) + "</small></b>" + ago + "</div>" + rateCell + "</div>" +
      (rate == null ? '<p class="wt-sub">' + esc(res.rateStale ? C.rateStale : C.rateLocked(res.weighinsToRate, res.daysToRate)) + "</p>" : "") +
      (res.count === 1 ? '<p class="wt-read">' + esc(C.firstTrend) + "</p>" : "") +
      '<div class="wt-slide"><div class="wt-chart wt-main" id="wt-chart"></div><div class="wt-foot">' + (res.daysSince >= 2 ? '<p class="wt-sub">' + esc(C.lastWeighinAgo(res.daysSince)) + "</p>" : "") +
      '<p class="wt-legend"><span class="wt-li"><span class="wt-l-line"></span>' + esc(C.legendTrend) + '</span><span class="wt-li"><span class="wt-l-branch"></span>' + esc(C.legendDaily) +
      '</span><span class="wt-li"><span class="wt-l-fill"></span>' + esc(C.legendFill[goalMode() === "gain" ? "gain" : goalMode() === "lose" ? "lose" : "none"]) + "</span></p>" +
      '<div class="wt-ranges" role="group" aria-label="' + esc(C.chartRange) + '">' +
      Object.keys(RANGES).map(function (k) { return '<button type="button" data-range="' + k + '" aria-pressed="' + (ui.range === k) + '">' + esc(C.ranges[k]) + "</button>"; }).join("") + "</div>" +
      (S.mode === "local" && !LAND ? '<p class="wt-center"><a class="pf-link mb-link--btn" href="#wt-logbook">' + esc(C.seeAllWeighins) + "</a></p>" : "") + "</div></div></section>";
  }
  function signedNum(kg) { var v = fromKg(kg) - fromKg(0); return (v > 0.04 ? "+" : v < -0.04 ? "−" : "") + fmt(Math.abs(v)); }
  // the trend chart's text alternative: the range, the first and last trend values, the direction, the latest weigh-in
  function chartLabel(days) {
    var from = fromKg(days[0].smoothed), to = fromKg(days[days.length - 1].smoothed), v = Math.round(to * 10) / 10 - Math.round(from * 10) / 10, u = C.units[unit];
    var change = Math.abs(v) < 0.05 ? C.noChange : (v < 0 ? C.down : C.up) + " " + fmt(Math.abs(v)) + " " + u;
    var s = C.chartSummary(Math.min(+ui.range || days.length, days.length), fmt(from), fmt(to), u, change, fmtW(fromKg(res.latest.kg)), dayLabel(res.latest.date));
    return LAND ? C.exampleSummary(s) : s;
  }

  // d2. goal / next milestone
  function goalNumbers() {
    var s = S.settings, u = s.weight_goal_unit;
    return {
      mode: goalMode(), target: s.weight_goal != null ? goalUnitConv(+s.weight_goal, u) : null,
      start: s.goal_start != null ? goalUnitConv(+s.goal_start, u) : null,
      step: s.milestone_step != null ? goalUnitConv(+s.milestone_step, u) : null,          // null = picked to fit the goal
      lo: s.goal_range_low != null ? goalUnitConv(+s.goal_range_low, u) : null, hi: s.goal_range_high != null ? goalUnitConv(+s.goal_range_high, u) : null
    };
  }
  // milestones from the start toward the target, how many the trend has passed, and the overall percentage
  // The milestone step: the saved one, unless it would give fewer than 3 milestones for this goal; then a round
  // step that gives about 4 to 8 (a 6 lb goal: every 1 lb; 30 lb: every 5 lb).
  function stepFor(total, saved) {
    if (saved > 0 && total / saved >= 3) return saved;
    var nice = unit === "kg" ? [0.5, 1, 2, 2.5, 5, 10, 20] : [0.5, 1, 2, 2.5, 5, 10, 20, 25];
    var pick = nice[0];
    nice.forEach(function (x) { if (total / x >= 4) pick = x; });
    return pick;
  }
  function progress(g, trend) {
    var down = g.mode === "lose", start = g.start != null ? g.start : fromKg(res.days[0].smoothed);
    if (down ? g.target >= start : g.target <= start) return { wrongSide: true };
    g = Object.assign({}, g, { step: stepFor(Math.abs(start - g.target), g.step) });
    var stones = [], m = start;
    while (true) { m = down ? m - g.step : m + g.step; if (down ? m <= g.target : m >= g.target) { stones.push(g.target); break; } stones.push(m); if (stones.length > 200) break; }
    var reached = stones.filter(function (x) { return down ? trend <= x : trend >= x; }).length, total = Math.abs(start - g.target);
    var pct = Math.max(0, Math.min(100, Math.round((down ? start - trend : trend - start) / total * 100)));
    return { stones: stones, reached: reached, next: stones[Math.min(reached, stones.length - 1)], pct: pct, start: start, step: g.step,
      pos: stones.map(function (x) { return Math.round(Math.abs(x - start) / total * 1000) / 10; }) };
  }
  function goalCard() {
    var g = goalNumbers(), lock = lockedMode(), trend = fromKg(res.trend);
    if (ui.goalEdit) return goalForm(g, lock, trend);
    var hasGoal = g.mode === "maintain" ? g.lo != null && g.hi != null : g.mode && g.target != null;
    if (!hasGoal) {
      return '<section class="pf-box wt-goal"><div class="pf-box-h"><h2>' + esc(C.goalTitle) + "</h2></div><p class=\"pf-note\">" + esc(C.noGoal) + "</p>" +
        (lock ? '<p class="pf-note">' + esc(C.modeLocked(C.calorieGoalNames[S.calorieGoal])) + "</p>" : "") +
        '<div class="pf-btns"><button type="button" class="pf-mini pf-primary" data-act="goal-edit">' + esc(C.setGoal) + "</button></div></section>";
    }
    var h = '<section class="pf-box wt-goal"><div class="pf-box-h"><h2>' + esc(C.progressTitle[g.mode]) + "</h2></div>";
    if (g.mode === "maintain") {
      var inside = trend >= g.lo && trend <= g.hi;
      if (inside) {                                       // how long the trend has stayed inside
        var days = 0;
        var real = realDays();                            // real days only: not the days after the last weigh-in
        for (var i = real.length - 1; i >= 0; i--) { var v = fromKg(real[i].smoothed); if (v >= g.lo && v <= g.hi) days++; else break; }
        h += '<p class="wt-goalbig wt-toward">' + CHECK + esc(C.inRange(days)) + "</p>";
      } else h += '<p class="wt-goalbig">' + esc(trend > g.hi ? C.outRangeAbove(fmtW(trend - g.hi)) : C.outRangeBelow(fmtW(g.lo - trend))) + "</p>";
      h += '<p class="pf-note">' + esc(C.rangeLine(fmtW(g.lo), fmtW(g.hi))) + "</p>";
    } else {
      var p = progress(g, trend);
      if (p.wrongSide) {
        h += '<p class="wt-goalbig">' + esc(lock && S.settings.goal_mode && S.settings.goal_mode !== lock ? C.targetMismatch : C.targetWrongSide(g.mode)) + "</p>";
      } else {
        // a week before the last weigh-in, on a real day; none once the data is stale
        var wa = res.stale ? null : dayOf(T.dateStr(T.dayNum(res.lastDate) - 7)), weekAgo = wa && !wa.held ? fromKg(wa.filtered) : null;
        if (p.reached >= p.stones.length) h += '<p class="wt-goalbig wt-toward">' + CHECK + esc(C.goalReached) + "</p>";
        else h += '<p class="wt-ms">' + esc(C.milestoneN(p.reached + 1, p.stones.length)) + '</p><p class="wt-msbig">' + esc(fmtW(p.next)) + "</p>";
        h += '<dl class="wt-three"><div><dd>' + (weekAgo != null ? esc(fmt(weekAgo)) : "—") + "</dd><dt>" + esc(C.weekAgo) + "</dt></div>" +
          "<div><dd>" + p.pct + "%</dd><dt>" + esc(C.complete) + "</dt></div>" +
          "<div><dd>" + (p.reached >= p.stones.length ? "0" : Math.abs(trend - p.next) < 0.05 ? esc(C.almost) : esc(fmt(Math.abs(trend - p.next)))) + "</dd><dt>" + esc(C.toGo) + "</dt></div></dl>";
        // the milestone line, with the character standing at the current progress
        h += '<div class="wt-track" role="img" aria-label="' + esc(C.milestoneDone(Math.min(p.reached, p.stones.length), p.stones.length) + ", " + p.pct + "% " + C.complete) + '">' +
          '<div class="wt-track-line"><i style="width:' + p.pct + '%"></i></div>' +
          '<span class="wt-node on" style="left:0"></span>' +
          p.stones.map(function (x, k) { return '<span class="wt-node' + (k < p.reached ? " on" : "") + (k === p.stones.length - 1 ? " last" : "") + '" style="left:' + p.pos[k] + '%" title="' + esc(fmtW(x)) + '"></span>'; }).join("") +
          '<div class="wt-walker" id="wt-walker" style="left:' + p.pct + '%"></div></div>' +
          '<p class="wt-msdone">' + esc(C.milestoneDone(Math.min(p.reached, p.stones.length), p.stones.length)) + "</p>" +
          '<p class="pf-note wt-center">' + esc(C.targetLine(fmtW(g.target))) + " · " + esc(C.stepLine(fmtW(p.step))) + "</p>";
      }
    }
    if (lock) h += '<p class="pf-note">' + esc(C.modeLocked(C.calorieGoalNames[S.calorieGoal])) + "</p>";
    return h + '<div class="pf-btns"><button type="button" class="pf-mini" data-act="goal-edit">' + esc(C.editGoal) + "</button></div></section>";
  }
  function goalForm(g, lock, trend) {
    var mode = ui.formMode || lock || g.mode || "lose";
    var h = '<section class="pf-box wt-goal"><div class="pf-box-h"><h2>' + esc(C.goalTitle) + '</h2></div><form data-form="goal" novalidate>' +
      '<div class="pf-label wt-lbl">' + esc(C.modeLabel) + '</div><div class="seg" role="group" aria-label="' + esc(C.modeLabel) + '">' +
      ["lose", "gain", "maintain"].map(function (m) {
        return '<button type="button" data-mode="' + m + '" aria-pressed="' + (mode === m) + '"' + (lock && lock !== m ? " disabled" : "") + ">" + esc(C.modes[m]) + "</button>";
      }).join("") + "</div>" + (lock ? '<p class="pf-note">' + esc(C.modeLocked(C.calorieGoalNames[S.calorieGoal])) + "</p>" : "");
    var v = function (x) { return x != null ? esc(+x.toFixed(1)) : ""; };
    if (mode === "maintain") {
      h += '<div class="wt-logrow"><label class="wt-f"><span>' + esc(C.rangeLow) + " (" + C.units[unit] + ')</span><input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" class="bm-num" id="wt-lo" value="' + v(g.lo != null ? g.lo : trend - 2) + '"></label>' +
        '<label class="wt-f"><span>' + esc(C.rangeHigh) + " (" + C.units[unit] + ')</span><input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" class="bm-num" id="wt-hi" value="' + v(g.hi != null ? g.hi : trend + 2) + '"></label></div>';
    } else {
      h += '<div class="wt-logrow"><label class="wt-f"><span>' + esc(C.target) + " (" + C.units[unit] + ')</span><input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" class="bm-num" id="wt-target" value="' + v(g.target) + '"></label>' +
        '<label class="wt-f"><span>' + esc(C.step) + " (" + C.units[unit] + ')</span><input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" class="bm-num" id="wt-step" placeholder="' + esc(C.auto) + '" value="' + v(g.step) + '"></label></div>';
    }
    return h + '<div class="pf-btns"><button type="submit" class="pf-mini pf-primary">' + esc(C.save) + '</button><button type="button" class="pf-mini" data-act="goal-cancel">' + esc(C.cancel) + "</button>" +
      (g.mode ? '<button type="button" class="pf-mini" data-act="goal-clear">' + esc(C.removeGoal) + "</button>" : "") + '</div><p class="pf-err" role="alert" hidden></p></form></section>';
  }

  // d3. logbook, by month: date, weight, trend. The newest weigh-in is highlighted. Tap a date to edit or delete.
  function logbookCard() {
    var list = S.entries.slice().reverse().slice(0, ui.logLimit), months = [], cur = null;
    list.forEach(function (e) { var k = e.date.slice(0, 7); if (!cur || cur.k !== k) { cur = { k: k, rows: [] }; months.push(cur); } cur.rows.push(e); });
    var h = '<section class="pf-box wt-logbook" id="wt-logbook"><div class="pf-box-h"><h2>' + esc(C.logbookTitle) + "</h2></div>", firstRow = true;
    months.forEach(function (m) {
      var label = new Date(m.k + "-15T12:00:00").toLocaleDateString("en-US", { month: "long", year: "numeric" });
      h += '<h3 class="wt-month">' + esc(label) + '</h3><table class="wt-table"><thead><tr><th>' + esc(C.colDate) + "</th><th>" + esc(C.colWeighin) + "</th><th>" + esc(C.colTrend) + "</th></tr></thead><tbody>";
      m.rows.forEach(function (e) {
        var d = dayOf(e.date), note = (e.tags || []).map(function (t) { return C.tags[t] || t; }).concat(e.note ? [e.note] : []).join(" · ");
        var open = ui.openRow === e.date, cls = (firstRow ? " latest" : "") + (open ? " open" : "");
        firstRow = false;
        h += '<tr class="wt-row' + cls + '"><td><button type="button" class="wt-daybtn" data-act="row" data-date="' + e.date + '" aria-expanded="' + open + '">' +
          esc(dayLabel(e.date)) + (note ? '<span class="wt-hasnote" aria-label="' + esc(C.hasNote) + '" title="' + esc(note) + '">✎</span>' : "") + "</button></td>" +
          "<td>" + esc(fmtW(goalUnitConv(e.weight, e.unit))) + '</td><td class="wt-trendcell">' + (d ? esc(fmtKg(d.filtered)) : "") + "</td></tr>";
        if (open) {
          h += '<tr class="wt-ask"><td colspan="3">' + (note ? '<p class="wt-fullnote">' + esc(note) + "</p>" : "") +
            (ui.confirmDel === e.date
              ? esc(C.confirmDelete(dayLabel(e.date, true))) + ' <button type="button" class="pf-mini pf-danger" data-act="del-yes" data-date="' + e.date + '">' + esc(C.del) + '</button> <button type="button" class="pf-mini" data-act="del-no">' + esc(C.cancel) + "</button>"
              : '<button type="button" class="pf-mini" data-act="edit" data-date="' + e.date + '">' + esc(C.edit) + '</button> <button type="button" class="pf-mini" data-act="del" data-date="' + e.date + '">' + esc(C.del) + "</button>") + "</td></tr>";
        }
      });
      h += "</tbody></table>";
    });
    return h + (S.entries.length > ui.logLimit ? '<p class="wt-center"><button type="button" class="pf-link mb-link--btn" data-act="more">' + esc(C.showMore) + "</button></p>" : "") + "</section>";
  }

  // d4. predictions, small: the next milestone and the goal (or 4 and 12 weeks out) at the current or overall rate
  function predictCard() {
    var rate = res.weeklyRate, trend = fromKg(res.trend);
    var h = '<section class="pf-box wt-predict"><div class="pf-box-h"><h2>' + esc(C.predictTitle) + "</h2></div>" +
      '<div class="wt-predtop"><div><span>' + esc(C.currentTrend) + "</span><b>" + esc(fmtW(trend)) + "</b></div>" +
      (rate != null ? "<div><span>" + esc(C.pace) + "</span><b>" + esc(signedNum(rate) + " " + C.units[unit] + " / " + C.wk) + "</b></div>" : "") + "</div>";
    ui.proj = null;
    if (res.stale) return h + '<p class="wt-prednote">' + esc(C.predictStale) + "</p></section>";   // no projection from old data
    if (rate == null) return h + '<p class="wt-prednote">' + esc(C.rateLocked(res.weighinsToRate, res.daysToRate)) + "</p></section>";
    var perWeek = fromKg(rate) - fromKg(0), g = goalNumbers(), rows = [], t0 = T.dayNum(today()), head = "", away = false;
    // the trend and the pace are the model at the last weigh-in, ds days ago: a value d days from today is ds + d
    // model days on from it, and a crossing on or before today is no row at all (never 0 or a negative count)
    var ds = res.daysSince || 0, perDay = perWeek / 7;
    var valAt = function (d) { return trend + perDay * (ds + d); };
    var daysTo = function (v) { var m = (v - trend) / perDay; if (!(m > 0) || m / 7 >= 520) return null; var d = Math.round(m) - ds; return d >= 1 ? d : null; };
    var dateIn = function (d) { return dayLabel(T.dateStr(t0 + d), d > 300); };
    if ((g.mode === "lose" || g.mode === "gain") && g.target != null) {
      var p = progress(g, trend);
      if (p.wrongSide || p.reached >= p.stones.length) return h + '<p class="wt-prednote">' + esc(p.wrongSide ? C.targetWrongSide(g.mode) : C.goalReached) + "</p></section>";
      away = g.mode === "lose" ? perWeek > -0.05 : perWeek < 0.05;
      if (!away) {
        var nd = daysTo(p.next), gd = daysTo(g.target);
        if (nd != null) rows.push([C.nextMilestone, fmtW(p.next), nd]);
        if (p.stones.length - p.reached > 1 && gd != null) rows.push([C.goalLabel, fmtW(g.target), gd]);
        head = gd != null ? C.predictHead(fmtW(g.target), C.howLong(gd)) : "";
      }
    } else {
      [7, 30].forEach(function (d) { rows.push([C.inDays(d), fmtW(valAt(d)), null]); });
    }
    // the chart: the last two weeks, then 7 and 30 days ahead at this pace (one time scale)
    ui.proj = { perDay: perDay, away: away, horizon: 30, noGoal: !(g.mode === "lose" || g.mode === "gain") || g.target == null,
      marks: [7, 30].map(function (d) { return { v: valAt(d), days: d, label: fmtW(valAt(d)) }; }) };
    if (head) h += '<p class="wt-predhead">' + esc(head) + "</p>";
    h += '<div class="wt-chart wt-projchart" id="wt-proj"></div>';
    if (away) return h + '<p class="wt-predaway">' + esc(C.notToward) + "</p></section>";
    if (!rows.length) return h + "</section>";
    return h + '<ul class="wt-predlist">' + rows.map(function (r) {
      return "<li><span>" + esc(r[0]) + " <b>" + esc(r[1]) + "</b></span>" + (r[2] != null ? '<b class="wt-predwhen">' + esc(C.daysAway(r[2])) + "<small>" + esc(dateIn(r[2])) + "</small></b>" : "") + "</li>";
    }).join("") + "</ul>" + '<p class="wt-prednote">' + esc(ui.proj.noGoal ? C.predictNoteNoGoal : C.predictNote) + "</p></section>";
  }

  // ---------- charts and character after the HTML is in place ----------
  // the log form's weight: the same ruler as the weigh-in sheet (members.js). It stands on the last weigh-in, dim, until it is set
  var logRuler = null;
  function mountRuler() {
    var el = root.querySelector("#wt-weight"), form = el && el.closest("form"); logRuler = null; if (!el || !M) return;
    logRuler = M.weightRuler(el, { unit: unit, value: V.parseWeight(el.value), last: S.entries[S.entries.length - 1], onEdit: function () {
      clearWarn(); if (el.hasAttribute("aria-invalid")) { markBad(form, []); setErr(form, ""); }
    } });
  }
  function focusLog() { if (logRuler) logRuler.focus(); else { var w = root.querySelector("#wt-weight"); if (w) w.focus(); } }
  function afterRender() {
    mountRuler();
    var where = root.querySelector("[data-signin]");
    if (where && A.mountSignIn) A.mountSignIn(where, { context: "weight" });
    drawPictures();
  }
  // What is drawn to the page's width: again when that changes, on the same HTML (what afterRender puts in the page would be there twice)
  function drawPictures() {
    var base = chartBase();
    var demo = root.querySelector("#wt-demo-chart");
    if (demo) { var dd = demoDays(); CH.draw(demo, Object.assign({}, base, { days: dd.days, swing: ui.demo === "trend" ? dd.swing : null, showTrend: ui.demo === "trend", showRaw: true, interactive: true, label: C.demoLabel })); }
    drawMain(base);
    var pj = root.querySelector("#wt-proj");
    if (pj && res && ui.proj) {
      var F = 30, back = 14, m2 = goalMode();                                              // the last two weeks, then 30 days ahead
      // real days only, the last two weeks up to the last weigh-in; the projection starts there, daysSince before today
      var pastDays = realDays().slice(-back).map(function (x) { return Object.assign({}, x, { smoothed: x.filtered }); });
      CH.drawTrend(pj, Object.assign({}, base, { days: pastDays, height: 230, unitLabel: C.units[unit], startLabel: "", label: C.predictSummary(signedNum(res.weeklyRate) + " " + C.units[unit], ui.proj.marks[0].label, ui.proj.marks[1].label),
        goodBelow: m2 === "lose" ? true : m2 === "gain" ? false : null,
        future: { perDay: ui.proj.perDay, horizon: F, startOffset: res.daysSince || 0, marks: ui.proj.marks, away: ui.proj.away, todayLabel: C.todayLabel,
          endLabel: dayLabel(T.dateStr(T.dayNum(today()) + F), F > 300) } }));
    }
    var wk = root.querySelector("#wt-walker");
    if (walker) { walker.stop(); walker = null; }
    if (wk && window.BMCharacters) walker = P.avatar(wk, charSpec || { id: "tiny" }, 42);
    var a = root.querySelector("#wt-avatar");
    if (a && window.BMCharacters) { if (av) av.stop(); av = P.avatar(a, charSpec || { id: "tiny" }, a.classList.contains("wt-avatar-s") ? 52 : 84); }
  }
  function chartBase() { return { conv: fromKg, unit: unit, fmtDay: dayLabel, fmtW: fmtW, copy: C }; }
  // the trend chart, for the range picked
  function drawMain(base) {
    var notes = {};
    S.entries.forEach(function (e) { var t = (e.tags || []).map(function (x) { return C.tags[x] || x; }).concat(e.note ? [e.note] : []).join(" · "); if (t) notes[e.date] = t; });
    var big = root.querySelector("#wt-chart");
    if (big && res) {
      var days = rangeDays(), m = goalMode(), lastD = res.days[res.days.length - 1];
      var rKg = res.weeklyRate != null ? res.weeklyRate / 7 : lastD.filteredRate;   // kg per day
      var tail = !res.stale && rKg != null && isFinite(rKg) ? { perDay: fromKg(rKg) - fromKg(0) } : null;
      var compact = !!M && (!!root.querySelector(".wt-member") || LAND);   // members beta: the card of mockups 8 and 22
      // The chart starts small enough for the first screen (rest) and grows by GROW as the page scrolls. With reduced
      // motion the members card stays at its starting size.
      var rest = !compact ? plainRest() : LAND ? 150 : 160, full = Math.round(rest * GROW), calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      // members beta: the trend leads (no minor grid, softer weigh-ins, no dashed tail: the forecast has its own card)
      CH.drawTrend(big, Object.assign({}, base, { days: days, notes: notes, goodBelow: compact ? null : m === "lose" ? true : m === "gain" ? false : null, label: chartLabel(days), fineGrid: true, quiet: compact, softDots: compact, tail: compact ? null : tail,
        height: compact && calm ? rest : full, expand: calm ? null : { min: rest, hold: compact, card: big.closest(".wt-trend"), foot: big.closest(".wt-slide").querySelector(".wt-foot"), below: root.querySelector(".wt-below") }, area: compact ? "under" : null,
        unitLabel: C.units[unit], startLabel: compact ? "" : C.startAt(fmtW(fromKg(days[0].smoothed))) }));
    }
  }

  // Another range: only the chart and the words about it change. The rest of the page (the dark milestone card with its
  // stars, the character, an open form) stays as it is.
  function pickRange() {
    var card = root.querySelector(".wt-trend");
    if (!card || !res || !LAND && !(resKey && resKey.entries === S.entries && resKey.today === today())) return render();   // new weigh-ins or a new day: everything
    var fresh = document.createElement("div"); fresh.innerHTML = LAND ? landing() : trendCard();
    card.querySelectorAll("[data-range]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.range === ui.range)); });
    [".wt-chg", ".mb-exhead .mb-small", ".wt-caption"].forEach(function (q) { var a = root.querySelector(q), b = fresh.querySelector(q); if (a && b) a.textContent = b.textContent; });
    if (LAND) landed = landing();
    drawMain(chartBase());
  }

  // ---------- actions ----------
  function setErr(form, msg) { var e = form.querySelector(".pf-err"); if (e) { e.hidden = !msg; e.textContent = msg || ""; } }
  // a failed save or delete in words: the database refused the weight or date (BMMembers.errText, C27), else `fallback`
  function failText(e, fallback) { return M && M.errText ? M.errText(e, fallback) : fallback; }
  // one field's state for assistive tech: invalid fields point at the form's message
  function markBad(form, els) {
    var er = form.querySelector(".pf-err");
    if (logRuler && form.dataset.form === "log") logRuler.good();
    form.querySelectorAll("input[aria-invalid]").forEach(function (x) { x.removeAttribute("aria-invalid"); x.removeAttribute("aria-describedby"); });
    els.forEach(function (el) { if (!el) return; el.setAttribute("aria-invalid", "true"); if (er) { if (!er.id) er.id = "wt-err-" + form.dataset.form; el.setAttribute("aria-describedby", er.id); if (logRuler && el.id === "wt-weight") logRuler.bad(er.id); } });
  }
  function saveLog(form) {
    var wEl = form.querySelector("#wt-weight"), date = form.querySelector("#wt-date").value, raw = wEl.value, w = V.parseWeight(raw);
    markBad(form, []);
    // the one weight rule (weight-validate.js): lb 44-1,499.9, kg 20-700 on the rounded value; dates 2000-01-01 to today
    if (!String(raw).trim()) { markBad(form, [wEl]); return setErr(form, C.setWeight); }
    if (!V.validWeight(w, unit)) { markBad(form, [wEl]); return setErr(form, C.weightRange(unit)); }
    if (V.validDate(date) && date > today()) return setErr(form, C.futureDate);
    if (!V.okDate(date, today())) return setErr(form, C.errValidation);
    w = V.round1(w);
    // far from the trend, or the number reads right in the other unit: ask once; a second tap on the same value saves
    var key = unit + "|" + w + "|" + date, btn0 = form.querySelector("button[type=submit]"), useu = form.querySelector(".wt-useu");
    if (ui.warned !== key && M && M.weightRef) {
      var ref = M.weightRef(S, date), pl = ref ? V.plausible(toKg(w, unit), ref.kg, ref.swing, unit) : null;
      if (pl) {
        ui.warned = key; setErr(form, M.plausText(pl, w, unit, ref.kg)); btn0.textContent = C.saveAnyway;
        if (useu) { var ub = useu.querySelector("button"); useu.hidden = pl.kind !== "unit"; if (pl.kind === "unit") { ub.dataset.useunit = pl.suggestUnit; ub.textContent = C.useUnit(pl.suggestUnit); } }
        return;
      }
    }
    if (useu) useu.hidden = true;
    var tags = (S.find(date) || {}).tags || [];             // tags from before notes were plain text: kept as they were
    var note = (form.querySelector("#wt-notetext") || {}).value || "";
    var existed = !!S.find(date), hasNote = !!(note.trim() || tags.length);
    var btn = form.querySelector("button[type=submit]"); btn.disabled = true; btn.textContent = C.saving;
    if (av) av.effort(true);
    S.upsert({ date: date, weight: w, unit: unit, note: note.trim(), tags: tags }).then(function () {
      ui.editDate = null; ui.openRow = null;
      if (hasNote && S.mode === "account" && !S.settings.notes_notice_seen) { ui.notice = true; S.saveSettings({ notes_notice_seen: true }).catch(function () {}); }
      render(); if (av) av.happy();
      A.toast(existed ? C.updated : C.saved);
    }).catch(function (e) { btn.disabled = false; btn.textContent = C.save; if (av) av.effort(false); if (e && e.consentDeclined) return setErr(form, ""); window.BMReport && window.BMReport("weight_save", { stage: "save", status: e && e.status, code: e && e.code }); setErr(form, failText(e, C.saveFailed)); });   // declined consent: auth.js's toast is the message
  }
  // the plausibility prompt goes away when the value or the date changes (the next Save asks again)
  function clearWarn() {
    if (!ui.warned) return;
    ui.warned = null;
    var form = root.querySelector("form[data-form=log]"); if (!form) return;
    setErr(form, ""); form.querySelector("button[type=submit]").textContent = C.save;
    var u = form.querySelector(".wt-useu"); if (u) u.hidden = true;
  }
  function savePast(form) {
    // every filled row must pass the weight rule and the date bound; one that doesn't stops the save and is named,
    // and every typed value stays where it is (nothing is dropped without a word)
    var list = [], bad = [], badEls = [], t = today();
    form.querySelectorAll(".wt-pastrow").forEach(function (r, i) {
      var dEl = r.children[0], wEl = r.children[1], d = dEl.value, raw = wEl.value, w = V.parseWeight(raw);
      if (!d && !String(raw).trim()) return;                 // an empty row
      var dOk = V.okDate(d, t), wOk = V.validWeight(w, unit);
      if (dOk && wOk) list.push({ date: d, weight: V.round1(w), unit: unit, note: (S.find(d) || {}).note || "", tags: (S.find(d) || {}).tags || [] });
      else { bad.push(i + 1); if (!dOk) badEls.push(dEl); if (!wOk) badEls.push(wEl); }
    });
    markBad(form, badEls);
    if (bad.length) { setErr(form, C.pastRowBad(bad[0], unit)); if (badEls[0]) badEls[0].focus(); return; }
    if (!list.length) { setErr(form, C.enterWeight); return; }
    setErr(form, "");
    S.upsert(list).then(function () { ui.pastRows = 3; ui.pastOpen = false; render(); if (av) av.happy(); A.toast(C.rowsSaved(list.length)); })
      .catch(function (e) { if (e && e.consentDeclined) return; window.BMReport && window.BMReport("weight_save", { stage: "past", status: e && e.status }); A.toast(failText(e, C.saveFailed)); });
  }
  function saveGoal(form) {
    var mode = ui.formMode || lockedMode() || goalNumbers().mode || "lose", trend = Math.round(fromKg(res.trend) * 10) / 10;
    // one weight rule (BMWeightValidate): read with parseWeight, round to 0.1, then lb 44-1,499.9 / kg 20-700
    var num = function (id) { var el = form.querySelector(id); return el ? V.round1(V.parseWeight(el.value)) : NaN; };
    var bad = function (id, msg) {                         // the message, and the field it is about
      form.querySelectorAll("input[aria-invalid]").forEach(function (x) { x.removeAttribute("aria-invalid"); x.removeAttribute("aria-describedby"); });
      var el = id && form.querySelector(id), er = form.querySelector(".pf-err");
      if (el) { el.setAttribute("aria-invalid", "true"); if (er) { er.id = "wt-goalerr"; el.setAttribute("aria-describedby", "wt-goalerr"); } el.focus(); }
      setErr(form, msg);
    };
    var patch = { goal_mode: mode, weight_goal_unit: unit, preferred_unit: unit };
    if (mode === "maintain") {
      var lo = num("#wt-lo"), hi = num("#wt-hi");
      if (!V.validWeight(lo, unit)) return bad("#wt-lo", C.weightRange(unit));
      if (!V.validWeight(hi, unit)) return bad("#wt-hi", C.weightRange(unit));
      if (!(lo < hi)) return bad("#wt-hi", C.rangeBad);
      Object.assign(patch, { goal_range_low: lo, goal_range_high: hi, weight_goal: null, goal_start: null, milestone_step: null });
    } else {
      var target = num("#wt-target"), stepEl = form.querySelector("#wt-step"), stepTxt = stepEl ? stepEl.value.trim() : "", step = stepTxt ? num("#wt-step") : null;
      if (!V.validWeight(target, unit)) return bad("#wt-target", C.weightRange(unit));
      if (mode === "lose" ? target >= trend : target <= trend) return bad("#wt-target", C.targetWrongSide(mode));
      if (step != null && !(step >= 0.5 && step <= 100)) return bad("#wt-step", C.stepBad);   // empty: picked to fit the goal
      Object.assign(patch, { weight_goal: target, goal_start: trend, milestone_step: step, goal_range_low: null, goal_range_high: null });
    }
    bad(null, "");
    A.consentRetry(function () { return S.saveSettings(patch); }).then(function () { ui.goalEdit = false; ui.formMode = null; render(); if (av) av.happy(); A.toast(C.goalSaved); })
      .catch(function (err) {
        if (err && err.consentDeclined) return setErr(form, "");   // "Not now": auth.js's toast is the message
        // the database's own number checks (a check constraint, a malformed or out-of-range number): say which number
        // to fix; any other refusal or a lost connection: the weigh-in words (BMMembers.errText, C27)
        var k = M && M.errKind ? M.errKind(err) : "network", code = err && err.code;
        if (k === "validation" && (code === "23514" || code === "22P02" || code === "22003")) return setErr(form, mode === "maintain" ? C.rangeBad : C.weightRange(unit));
        setErr(form, failText(err, C.saveFailed));
      });
  }
  function clearGoal() {
    S.saveSettings({ goal_mode: null, weight_goal: null, goal_start: null, milestone_step: null, goal_range_low: null, goal_range_high: null })
      .then(function () { ui.goalEdit = false; render(); A.toast(C.goalRemoved); }).catch(function (e) { A.toast(failText(e, C.saveFailed)); });
  }
  function focusAct(act) { var x = root.querySelector('[data-act="' + act + '"]'); if (x) x.focus(); }
  function localList() {                                 // the weigh-ins kept in this browser, oldest first, for "Export them first"
    var l = []; try { l = JSON.parse(localStorage.getItem("bm.weighins") || "[]"); } catch (e) {}
    return (Array.isArray(l) ? l : []).filter(function (e) { return e && typeof e === "object"; }).slice().sort(function (a, b2) { return String(a.date) < String(b2.date) ? -1 : String(a.date) > String(b2.date) ? 1 : 0; });
  }
  // The CSV: one line per weigh-in. Cells go through WI.csvCell (a note or tag starting with = + - @ tab or CR is
  // written as text, with a leading apostrophe). Inside an app's browser (no downloads there) the same text is offered
  // in a sheet to copy instead (exportSheet).
  function exportCsv(list) {                             // list: other weigh-ins to export (this device's, no trend); default the shown ones
    var own = !list; list = list || S.entries;
    if (!list.length) return A.toast(C.exportEmpty);
    var q = WI.csvCell;
    var lines = ["date,weight,unit,trend_" + unit + ",note,tags"].concat(list.map(function (e) {
      var d = own ? dayOf(e.date) : null;
      return [q(e.date), q(e.weight), q(e.unit), d ? fmt(fromKg(d.filtered)).replace(/,/g, "") : "", q(e.note), q((Array.isArray(e.tags) ? e.tags : []).join(";"))].join(",");
    }));
    if (inApp()) return exportSheet(lines.join("\n") + "\n", list.length);
    var blob = new Blob([lines.join("\n") + "\n"], { type: "text/csv" }), a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "weigh-ins-" + today() + ".csv"; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  // Instagram's or TikTok's browser: why there's no file, 'Copy as text' (the clipboard, or a hidden textarea and
  // execCommand where the clipboard API is missing or refused) and Copy link to open the page in Safari or Chrome.
  function exportSheet(text, n) {
    var sh = M.sheet('<p class="mb-body">' + esc(C.exportInApp) + "</p>" +
      '<button type="button" class="mb-btn" data-act="copy-csv">' + esc(C.copyAsText) + "</button>" +
      '<p class="mb-center" style="margin:10px 0 0"><button type="button" class="mb-link mb-link--btn" data-act="copy">' + esc(C.copyLink) + "</button></p>",
      { title: C.exportCsv, cls: "wt-exportsheet" });
    function fallback() {
      var ta = document.createElement("textarea"), done = false;
      ta.value = text; ta.setAttribute("readonly", ""); ta.setAttribute("aria-hidden", "true"); ta.tabIndex = -1;
      ta.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;";
      sh.el.appendChild(ta);                             // inside the open dialog: the page behind it is inert
      ta.select(); try { ta.setSelectionRange(0, text.length); done = document.execCommand("copy"); } catch (e) { done = false; }
      ta.remove();
      return done;
    }
    sh.el.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("button[data-act]"); if (!b) return;
      if (b.dataset.act === "copy") { A.copyLink(b); return; }
      if (b.dataset.act !== "copy-csv" || b.disabled) return;
      b.disabled = true;
      var old = sh.el.querySelector(".mb-err"); if (old) old.remove();
      var p = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(text).then(function () { return true; }, fallback) : Promise.resolve(fallback());
      p.then(function (done) {
        if (done) { sh.close(); A.toast(C.copiedN(n)); return; }
        b.disabled = false; b.focus();
        var er = document.createElement("p"); er.className = "mb-err"; er.setAttribute("role", "alert"); er.textContent = C.copyFailed;
        b.insertAdjacentElement("afterend", er);
      });
    });
    return sh;
  }

  // ---------- CSV and Apple Health import (parsing and the rules: weight-import.js) ----------
  // ui.reading: an export.xml is being read (ui.impReadId names the read; Cancel moves it on, so a slice still in
  // flight finds itself stale and touches nothing). ui.busy: an import is being saved; ui.impStop asks it to stop
  // after the 500-row part being sent now. While either is on, the file, paste and Import controls are disabled.
  function impLocked() { return !!(ui.reading || ui.busy); }
  // Read in 4 MB slices so a 0.5-3 GB export never has to fit in memory at once.
  function readHealthXml(file) {
    var SL = 4 * 1024 * 1024, pos = 0, dec = new TextDecoder("utf-8"), sc = WI.healthScanner(), id = ++ui.impReadId;
    var stale = function () { return id !== ui.impReadId; };
    return new Promise(function (resolve, reject) {
      function next() {
        if (stale()) return reject({ cancelled: true });
        if (pos >= file.size) return resolve(sc.end(dec.decode()));
        var blob = file.slice(pos, pos + SL); pos += SL;
        var rd = new FileReader();
        rd.onload = function () {
          if (stale()) return reject({ cancelled: true });
          sc.push(dec.decode(new Uint8Array(rd.result), { stream: true }));
          ui.impMsg = C.importReading(Math.min(99, Math.round(pos / file.size * 100)));
          var m = root.querySelector(".wt-impmsg"); if (m) m.textContent = ui.impMsg;
          setTimeout(next, 0);
        };
        rd.onerror = function () { reject(stale() ? { cancelled: true } : rd.error); };
        rd.readAsArrayBuffer(blob);
      }
      next();
    });
  }
  function importEntries() { return WI.importEntries(ui.imp, today()); }
  // a preview row worth a second look: far from the trend on its date, or a likely lb/kg mix-up (the sheet's rule)
  function importCheck(e) {
    var ref = M && M.weightRef ? M.weightRef(S, e.date) : null;
    return !!(ref && V.plausible(toKg(e.weight, e.unit), ref.kg, ref.swing, e.unit));
  }
  function importPreview() {
    if (!ui.imp) return "";
    var got = importEntries(), list = got.list, imp = ui.imp, lock = impLocked() ? " disabled" : "";
    // every line left out is counted, also when nothing is left to import: dates the database would refuse (not a real
    // day, before 2000, after today), then lines that couldn't be read or have a weight outside the one weight rule
    var left = (got.badDate ? '<p class="pf-note">' + esc(C.importBadDates(got.badDate)) + "</p>" : "") +
      (got.skipped - got.badDate ? '<p class="pf-note">' + esc(C.importSkipped(got.skipped - got.badDate)) + "</p>" : "");
    if (!list.length) return '<p class="pf-err">' + esc(C.importNothing) + "</p>" + left;
    var h = '<div class="wt-preview">' + '<div class="pf-label wt-lbl" id="wt-implbl">' + esc(C.importUnit) + '</div><div class="seg" role="group" aria-labelledby="wt-implbl"><button type="button" data-impunit="lb" aria-pressed="' + (imp.unit === "lb") + '"' + lock + '>lb</button><button type="button" data-impunit="kg" aria-pressed="' + (imp.unit === "kg") + '"' + lock + ">kg</button></div>";
    if (imp.ambiguous) h += '<div class="pf-label wt-lbl">' + esc(C.importAmbiguous) + '</div><div class="seg" role="group" aria-label="' + esc(C.dateOrder) + '"><button type="button" data-order="md" aria-pressed="' + (imp.order === "md") + '"' + lock + ">" + esc(C.monthFirst) + '</button><button type="button" data-order="dm" aria-pressed="' + (imp.order === "dm") + '"' + lock + ">" + esc(C.dayFirst) + "</button></div>";
    h += '<table class="wt-table"><tbody>' + list.slice(0, 8).map(function (e) {
      return "<tr><td>" + esc(dayLabel(e.date, true)) + "</td><td>" + esc(fmt(e.weight) + " " + e.unit) + "</td><td>" + esc(S.find(e.date) ? C.importReplaces : C.importNew) + (importCheck(e) ? " · " + esc(C.importCheck) : "") + "</td></tr>";
    }).join("") + (list.length > 8 ? '<tr><td colspan="3">… +' + (list.length - 8) + "</td></tr>" : "") + "</tbody></table>";
    h += left;
    if (ui.busy) h += '<p class="pf-note wt-impprog" role="status">' + esc(C.importProgress(ui.busy.saved, ui.busy.total)) + "</p>";
    else if (ui.impNote) h += '<p class="pf-note wt-impnote" role="status">' + esc(ui.impNote) + "</p>";   // a part saved, the rest not: stays until the next try
    return h + '<div class="pf-btns"><button type="button" class="pf-mini pf-primary" data-act="import"' + lock + ">" + esc(C.importSave(list.length)) + '</button><button type="button" class="pf-mini" data-act="import-cancel">' + esc(C.cancel) + "</button></div></div>";
  }
  // Saves the preview in 500-row parts (weight-store.js), one after another, with the count on screen. A second tap
  // while it saves does nothing. If a part fails, or Cancel stops it, the parts already saved stay saved and show on
  // screen; the message says how many, and Import again finishes the rest (saving a day twice just replaces it).
  function runImport() {
    if (ui.busy) return;
    var list = importEntries().list;
    if (!list.length) return;
    list.forEach(function (x) { var old = S.find(x.date); if (old) { x.note = old.note; x.tags = old.tags; } });
    ui.busy = { saved: 0, total: list.length }; ui.impStop = false; ui.impNote = null; render();
    var done = function () { ui.busy = null; ui.impStop = false; };
    S.upsert(list, {
      onProgress: function (n, total) {
        if (!ui.busy) return;
        ui.busy.saved = n; var el = root.querySelector(".wt-impprog"); if (el) el.textContent = C.importProgress(n, total);
      },
      stop: function () { return ui.impStop; }
    }).then(function (saved) {
      done();
      if (saved.stopped) { ui.impNote = C.importPartial(saved.length, saved.total); render(); A.toast(ui.impNote); return; }
      ui.imp = null; ui.impMsg = null; render(); if (av) av.happy(); A.toast(C.rowsSaved(list.length));
    }).catch(function (e) {
      if (!(e && e.consentDeclined)) window.BMReport && window.BMReport("weight_import", { stage: "import", status: e && e.status });
      done(); ui.impNote = e && e.saved ? C.importPartial(e.saved, e.total) : null; render();
      if (e && e.consentDeclined && !ui.impNote) return;   // "Not now": auth.js's toast is the message; the preview stays
      A.toast(ui.impNote || failText(e, C.saveFailed));
    });
  }

  // ---------- events ----------
  root.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("button"); if (!b) return;
    if (!A) { if (early && b.dataset.act) tapped = b.dataset.act; return; }   // sign-in is still loading: done as soon as it's here
    var act = b.dataset.act;
    if (b.dataset.unit && b.dataset.unit !== unit) { unit = b.dataset.unit; S.saveSettings({ preferred_unit: unit }).catch(function () {}); keepDrafts(); convertDraft(); render(); restoreDrafts(); return; }
    if (act === "use-unit" && b.dataset.useunit) {        // "Use kg": the unit label changes, the typed number stays
      unit = b.dataset.useunit; S.saveSettings({ preferred_unit: unit }).catch(function () {});
      keepDrafts(); render(); restoreDrafts(); focusLog(); return;
    }
    if (b.dataset.demo) { ui.demo = b.dataset.demo; render(); return; }
    if (b.dataset.range) { ui.range = b.dataset.range; pickRange(); return; }
    if (b.dataset.tag) { b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") === "true" ? "false" : "true"); return; }
    if (b.dataset.mode && !b.disabled) { ui.formMode = b.dataset.mode; render(); return; }
    if (b.dataset.impunit) { if (!impLocked()) { ui.imp.unit = b.dataset.impunit; render(); } return; }
    if (b.dataset.order) { if (!impLocked()) { ui.imp.order = b.dataset.order; render(); } return; }
    if (act === "signin" && !M) { A.signIn(); return; }
    if (act === "start" || act === "signin") {             // Start tracking free / Sign in to keep it: the sign-in sheet (Google or an email code), then the first weigh-in
      var sh = M.sheet('<p class="mb-body">Sign in to save weigh-ins and see your trend across devices.</p><div class="mb-signin"></div>' +
        '<p class="mb-center"><a class="mb-link" href="/privacy/">Privacy</a></p>', { title: act === "start" ? "Start tracking free" : "Sign in", onClose: function () { if (si) si.destroy(); } });
      var after = function () { if (act === "start") try { sessionStorage.setItem("bm.afterSignin", "weight-first"); } catch (er) {} };   // weigh-ins on this device: the import question comes first
      var si = A.mountSignIn(sh.el.querySelector(".mb-signin"), { context: "weight", onStart: after, onDone: function () { after(); sh.close(); } });
      return;
    }
    if (act === "try-local") {                            // browser-only: straight to the open log card, nothing asked
      ui.local = true; ui.logOpen = true; try { sessionStorage.setItem("bm.wtLocal", "1"); } catch (er) {}
      render();
      if (inApp()) { window.scrollTo(0, 0); inAppFocus(0); }   // the app-browser warning first
      else focusLog();
      return;
    }
    if (act === "sheet") { openSheet(b.dataset.date || null, S.entries.length ? null : "first"); return; }
    if (act === "help") { helpSheet(); return; }
    if (act === "past-toggle") { ui.pastOpen = !ui.pastOpen; render(); return; }
    if (act === "local-add") {
      b.disabled = true; ui.localErr = false; var le = root.querySelector(".mb-import .mb-err"); if (le) le.remove();
      A.importWeighins().then(function () { load(); }, function (er) {
        b.disabled = false;
        if (er && er.consentDeclined) return;                // "Not now": auth.js's toast is the message; the browser copy stays
        ui.localErr = true;
        var e2 = document.createElement("p"); e2.className = "mb-err"; e2.setAttribute("role", "alert"); e2.textContent = C.localAddFailed;
        b.insertAdjacentElement("afterend", e2);               // the same words a re-render would show; the button keeps focus
      });
      return;
    }
    if (act === "local-skip") { ui.localAsk = "remove"; ui.localErr = false; render(); focusAct("local-keep"); return; }
    if (act === "local-keep") { ui.localAsk = null; render(); focusAct("local-skip"); return; }
    if (act === "local-export") { exportCsv(localList()); return; }
    if (act === "local-remove") { A.skipWeighins(); ui.localAsk = null; render(); A.toast(C.localRemoved); return; }
    if (act === "hk-sync") { hkRun(); return; }
    if (act === "hk-hide") { hkSet({ hide: true }); render(); return; }
    if (act === "hk-connect") { if (HK_LINK) location.href = HK_LINK; else A.toast(C.hkNoLink); return; }
    if (act === "copy") A.copyLink(b);
    if (act === "log-open") { ui.logOpen = true; render(); focusLog(); return; }
    if (act === "log-close") { ui.logOpen = false; ui.editDate = null; render(); var lb = root.querySelector(".wt-logbtn"); if (lb) lb.focus(); return; }
    if (act === "row") { ui.openRow = ui.openRow === b.dataset.date ? null : b.dataset.date; ui.confirmDel = null; render(); var rb = root.querySelector('.wt-daybtn[data-date="' + b.dataset.date + '"]'); if (rb) rb.focus(); }
    if (act === "addrow") { keepDrafts(); ui.pastRows++; ui.pastOpen = true; render(); restoreDrafts(); }
    if (act === "reload") { P.loading(root); load(); return; }
    if (act === "parse" && !impLocked()) { var txt = root.querySelector("#wt-paste").value; ui.imp = WI.parseCsv(txt, unit); ui.impMsg = null; ui.impNote = null; render(); }
    if (act === "import-cancel") {
      if (ui.busy) { ui.impStop = true; b.disabled = true; return; }   // stops after the part being sent now
      ui.imp = null; ui.impMsg = null; ui.impNote = null; render();
    }
    if (act === "read-cancel") { ui.impReadId++; ui.reading = false; ui.impMsg = null; render(); var fi = root.querySelector("#wt-file"); if (fi) fi.focus(); return; }
    if (act === "import") runImport();
    if (act === "goal-edit") { ui.goalEdit = true; ui.formMode = null; render(); }
    if (act === "goal-cancel") { ui.goalEdit = false; ui.formMode = null; render(); }
    if (act === "goal-clear") clearGoal();
    if (act === "edit" && S.mode === "account" && M) { openSheet(b.dataset.date); return; }
    if (act === "edit") { ui.editDate = b.dataset.date; ui.logOpen = true; render(); var w = root.querySelector("#wt-weight"); if (w) { w.scrollIntoView({ block: "center" }); focusLog(); } }
    if (act === "del") { ui.confirmDel = b.dataset.date; render(); }
    if (act === "del-no") { ui.confirmDel = null; render(); }

    if (act === "del-yes") { b.disabled = true; S.remove(b.dataset.date).then(function () { ui.confirmDel = null; ui.openRow = null; render(); A.toast(C.deleted); }).catch(function (e) { window.BMReport && window.BMReport("weight_delete", { stage: "delete", status: e && e.status }); b.disabled = false; A.toast(failText(e, C.saveFailed)); }); }
    if (act === "more") { ui.logLimit += 30; render(); }
    if (act === "export") exportCsv();
  });
  // ---------- typed values survive a re-render ----------
  // keepDrafts: every field in the page (an id or a data-draft key) whose value differs from what was rendered,
  // focused or not, plus the focused field and its caret. restoreDrafts writes them back after render(). Date rule
  // for the log form: a new weigh-in (the weight field was rendered empty) whose date wasn't touched moves to the new
  // today; an edit of an existing day (the weight was rendered filled) keeps its day.
  var shownDay = null, composing = false;
  function draftKey(el) { return el.getAttribute("data-draft") || el.id || ""; }
  function keepDrafts() {
    var d = { vals: {}, focus: null, sel: null, open: null };
    root.querySelectorAll("input, textarea, select").forEach(function (el) {
      var k = draftKey(el); if (!k || el.type === "file" || el.type === "button" || el.type === "submit") return;
      if (el.tagName === "SELECT" ? el.selectedIndex !== [].findIndex.call(el.options, function (o) { return o.defaultSelected; }) : el.value !== el.defaultValue) d.vals[k] = el.value;
    });
    var dEl = root.querySelector("#wt-date"), wEl = root.querySelector("#wt-weight"), nEl = root.querySelector("#wt-notetext");
    var typed = (wEl && "wt-weight" in d.vals) || (nEl && "wt-notetext" in d.vals);
    if (dEl && wEl && typed && wEl.defaultValue !== "" && !("wt-date" in d.vals)) ui.editDate = dEl.value;   // editing that day: it stays that day
    var a = document.activeElement;
    if (a && root.contains(a) && draftKey(a)) {
      d.focus = draftKey(a);
      try { if (typeof a.selectionStart === "number") d.sel = [a.selectionStart, a.selectionEnd]; } catch (e) {}
    }
    var det = root.querySelector("details.wt-past"); if (det) d.open = det.open;
    ui.draft = d;
  }
  // the unit was switched: a weight that was set stays the same weight, as in the weigh-in sheet (unit is already the new one).
  // Switched straight back, it is the very number it was: rounding there and back would lose a tenth
  var switched = null;
  function convertDraft() {
    var v = ui.draft.vals, was = v["wt-weight"], w = V.parseWeight(was); if (!(w > 0)) return;
    v["wt-weight"] = switched && switched.to === was && switched.unit === unit ? switched.from : V.round1(P.toUnit(w, unit === "kg" ? "lb" : "kg", unit)).toFixed(1);
    switched = { from: was, to: v["wt-weight"], unit: unit === "kg" ? "lb" : "kg" };
  }
  function restoreDrafts() {
    var d = ui.draft; ui.draft = null; if (!d) return;
    var find = function (k) { return root.querySelector('[data-draft="' + k + '"]') || document.getElementById(k); };
    Object.keys(d.vals).forEach(function (k) { var el = find(k); if (el && root.contains(el)) el.value = d.vals[k]; });
    if (logRuler && "wt-weight" in d.vals) logRuler.read();
    var det = root.querySelector("details.wt-past"); if (det && d.open) det.open = true;
    if (d.focus) {
      var f = find(d.focus);
      if (f && root.contains(f)) { try { f.focus({ preventScroll: true }); } catch (e) { f.focus(); } if (d.sel) { try { f.setSelectionRange(d.sel[0], d.sel[1]); } catch (e) {} } }
    }
  }
  root.addEventListener("compositionstart", function () { composing = true; });
  root.addEventListener("compositionend", function () { composing = false; });
  // Every automatic render (midnight, the quiet refresh, another tab's save) comes through here: never while a sheet
  // is open, an import is on screen or a word is being composed (it waits for the next chance), and typed values stay.
  var softWaiting = false;
  function softRender() {
    if (!loaded || !A) return false;
    if (document.querySelector("dialog.mb-sheet[open]") || ui.imp || ui.busy || ui.reading || composing) { softWaiting = true; return false; }
    softWaiting = false;
    keepDrafts(); render(); restoreDrafts();
    return true;
  }
  root.addEventListener("submit", function (e) {
    e.preventDefault();
    var f = e.target.dataset.form;
    if (f === "log") saveLog(e.target);
    if (f === "past") savePast(e.target);
    if (f === "goal") saveGoal(e.target);
  });
  root.addEventListener("change", function (e) {
    if (e.target.id === "wt-date") {                       // picking a date that has an entry: load it for editing
      var d = e.target.value, hint = root.querySelector("#wt-hint");
      ui.editDate = d; clearWarn();
      if (S.find(d)) render();                             // shows that day's weigh-in, note and tags
      else if (hint) hint.textContent = "";                // a new date: keep whatever was typed
    }
    if (e.target.id === "wt-file" && e.target.files[0] && !impLocked()) {
      var file = e.target.files[0], nm = (file.name || "").toLowerCase();
      ui.pastOpen = true; ui.imp = null; ui.impNote = null;
      if (/\.zip$/.test(nm) || file.type === "application/zip") { ui.impMsg = C.importUnzip; render(); return; }
      if (/\.xml$/.test(nm) || /xml/.test(file.type)) {
        ui.reading = true; ui.impMsg = C.importReading(0); render();
        readHealthXml(file).then(function (imp) {
          ui.reading = false;
          ui.impMsg = imp.rows.length ? C.importFoundHealth(imp.rows.length) : C.importNoHealth;
          ui.imp = imp.rows.length ? imp : null; render();
        }).catch(function (err) {
          if (err && err.cancelled) return;                // Cancel already put the page back
          ui.reading = false; ui.impMsg = C.importNoHealth; render();
        });
        return;
      }
      ui.impMsg = null;
      var rd = new FileReader(), id = ++ui.impReadId;
      rd.onload = function () { if (id !== ui.impReadId) return; ui.imp = WI.parseCsv(rd.result, unit); render(); };
      rd.readAsText(file);
    }
  });
  root.addEventListener("input", function (e) {
    // a field marked invalid (the log form, past rows, the goal form) is unmarked as soon as it is changed
    if (e.target.getAttribute && e.target.getAttribute("aria-invalid")) { e.target.removeAttribute("aria-invalid"); e.target.removeAttribute("aria-describedby"); }
  });
  var lastW = window.innerWidth;                           // so the first address-bar resize doesn't redraw the chart mid-scroll
  window.addEventListener("resize", function () { if (Math.abs(window.innerWidth - lastW) > 30 && res) { lastW = window.innerWidth; drawPictures(); } });

  // ---------- start ----------
  var lastUser, loaded = false;
  document.addEventListener("bm:hk", function () { if (loaded) hkApply(); });   // weigh-ins arrived while the page was open
  // opts.quiet: a background refresh of a screen already showing (account mode). It skips the membership check, never
  // shows the loading or failure screens, and ends through softRender(); a failure leaves the screen as it was.
  function load(opts) {
    var quiet = !!(opts && opts.quiet);
    if (quiet) {
      if (!loaded || S.mode !== "account") return Promise.resolve(false);
      var qid = A.user() ? A.user().id : null;
      return S.open(A).then(function () {
        if ((A.user() ? A.user().id : null) !== qid) return false;
        softWaiting = true; softRender(); return true;
      });
    }
    loaded = false;
    var uid = A.user() ? A.user().id : null, same = function () { return (A.user() ? A.user().id : null) === uid; };
    var wait = A.uploadingWeighins && A.uploadingWeighins();
    if (wait) wait = wait.catch(function () {});           // a failed Add says so on its own prompt; the page still loads
    // members beta: a signed-in account that isn't in the beta gets the invite-only screen (signed out: the example)
    var gate = M && uid ? M.memberAllowed(A) : Promise.resolve({ member: true }), inBeta = false;
    return gate.then(function (m) {
      if (!same()) throw { stale: true };
      if (!m.member) { M.inviteOnly(root, m.error); throw { stale: true }; }
      inBeta = !!(M && uid);
      return wait;
    }).then(function () { return S.open(A); }).then(function () {
      if (!same()) throw { stale: true };                // answered after a sign-out or switch: dropped
      unit = S.settings.preferred_unit || (S.entries.length ? S.entries[S.entries.length - 1].unit : "lb");
      if (S.mode === "account") return P.loadProfile(A).then(function (p) { charSpec = window.BMCharacters.normalize(p.character || {}); profName = p.display_name || (A.firstName && A.firstName()) || ""; }).catch(function () {});
      charSpec = null;
    }).then(function () { if (!same()) return; loaded = true; render(); hkApply(); if (tapped) { var t = root.querySelector('[data-act="' + tapped + '"]'); tapped = null; if (t) t.click(); } }, function (e) {
      if (e && e.stale) return;
      // couldn't load: say so, with a way to try again (a quiet refresh never comes here). A member gets the Weight
      // tab's frame (its card and button styles live under the members shell); anyone else the tracker's own box.
      if (inBeta) M.shell(A, { tab: "weight" });
      root.innerHTML = inBeta ? '<div class="mb-page"><div class="mb-card mb-center"><p class="mb-note">' + esc(C.loadFailed) + '</p><button type="button" class="mb-btn" data-act="reload">' + esc(C.tryAgain) + "</button></div></div>"
        : '<div class="pf-box pf-center"><p>' + esc(C.loadFailed) + '</p><p><button type="button" class="btn pf-btn" data-act="reload">' + esc(C.tryAgain) + "</button></p></div>";
    });
  }
  // ---------- coming back to an open page ----------
  // A new day since the last render: redraw (softly). Back after more than 5 minutes hidden, signed in: fetch the
  // weigh-ins again in the background; if that fails, the screen stays and the next return tries again.
  // hiddenAt is the start of the current absence only (cleared on every return); quietDue stays set until a quiet
  // load succeeds, so a failed one is tried again on the next return, however short that absence was.
  var hiddenAt = 0, quietDue = false, quietBusy = false, QUIET_AFTER = 5 * 60 * 1000;
  function onReturn() {
    if (!loaded || !A || document.visibilityState === "hidden") return;
    if (S.mode === "account" && quietDue) {
      if (quietBusy) return;
      quietBusy = true;
      load({ quiet: true }).then(function () { quietBusy = false; quietDue = false; }, function () { quietBusy = false; if (today() !== shownDay) softRender(); });
      return;
    }
    if (today() !== shownDay || softWaiting) softRender();
  }
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") { if (!hiddenAt) hiddenAt = Date.now(); return; }
    var away = hiddenAt ? Date.now() - hiddenAt : 0;
    hiddenAt = 0;
    if (S.mode === "account" && away > QUIET_AFTER) quietDue = true;
    onReturn();
  });
  window.addEventListener("pageshow", onReturn);
  window.addEventListener("focus", onReturn);
  // another tab of this browser saved weigh-ins (signed out): the store has read them again (its storage listener);
  // redraw softly, so what is typed here stays
  S.onChange = function () { if (!loaded || !A || S.mode !== "local") return; softWaiting = true; softRender(); };
  function onAuth() {
    if (!A.known()) return;
    var u = A.user(), uid = u ? u.id : null;
    if (uid === lastUser) return;
    lastUser = uid; load();
  }
  // Signed out, with nothing saved here: the example is certain, so it is on the page from the first frame (the page's
  // render hold waits for this script) and the trip from home has a card to land on. handoff.js has the rule.
  if (M && window.BMTrackerExample && window.BMTrackerExample()) {
    early = LAND = true; shownDay = today(); res = demoDays();
    root.classList.add("wt-landing-m"); landed = landing(); root.innerHTML = landed; afterRender();
  }
  P.whenAuth(function (auth) {
    A = auth;
    if (!A || !A.enabled) return render();
    if (!early) P.loading(root);
    document.addEventListener("bm:auth-change", onAuth);
    document.addEventListener("bm:weighins-uploaded", function () { load(); });
    if (A.known()) onAuth();
  });
})();

// Bodymath Habits: the rules, as pure functions over plain data (no DOM, no network), shared by the page and
// the Node tests (tests/habits/logic.test.js). Dates are local calendar dates as "YYYY-MM-DD" strings in the
// account's saved time zone; weeks run Monday-Sunday. Weekdays are a 7-bit mask, Monday = 1 ... Sunday = 64.
//
// Shapes (as stored in the database):
//   habit    {id, name, kind:'binary'|'amount', unit, quick_add, cadence:'daily'|'weekly', start_date,
//             archived_on, reminder_enabled, reminder_time:'HH:MM[:SS]', reminder_days, reminder_paused, icon, color}
//   revision {habit_id, effective_from, target, days}     (sorted or not; the latest one <= a date applies)
//   entry    {habit_id, local_date, value, skipped, version}
//   pause    {habit_id, week_start}
(function (root) {
  "use strict";

  // ---------- dates ----------
  var DAY = 86400000;
  function toUTC(s) { var p = s.split("-"); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }
  function fromUTC(t) { return new Date(t).toISOString().slice(0, 10); }
  function addDays(s, n) { return fromUTC(toUTC(s) + n * DAY); }
  function diffDays(a, b) { return Math.round((toUTC(a) - toUTC(b)) / DAY); }   // a - b
  function isoDow(s) { var d = new Date(toUTC(s)).getUTCDay(); return d === 0 ? 7 : d; }
  function dayBit(s) { return 1 << (isoDow(s) - 1); }
  function weekStart(s) { return addDays(s, 1 - isoDow(s)); }
  function isDate(s) { return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && fromUTC(toUTC(s)) === s; }
  // today's date in an IANA time zone
  function todayIn(tz, now) {
    var f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
    var parts = {}; f.formatToParts(now || new Date()).forEach(function (p) { parts[p.type] = p.value; });
    return parts.year + "-" + parts.month + "-" + parts.day;
  }
  function validTz(tz) { try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return /^(UTC|[A-Za-z]+(\/[A-Za-z0-9_+-]+){1,2})$/.test(tz); } catch (e) { return false; } }
  function deviceTz() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch (e) { return "UTC"; } }
  function tzLabel(tz) { if (tz === "UTC") return "UTC"; var c = String(tz).split("/"); return c[c.length - 1].replace(/_/g, " "); }

  var DOW = ["M", "T", "W", "T", "F", "S", "S"], DOW_LONG = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  function longDate(s) { var p = s.split("-"); return DOW_LONG[isoDow(s) - 1] + ", " + MONTHS[+p[1] - 1] + " " + (+p[2]); }
  // "Sat, Dec 19": the day line on small phones (D46), where the long form would wrap
  function dayDate(s) { var p = s.split("-"); return DOW_LONG[isoDow(s) - 1].slice(0, 3) + ", " + MONTHS[+p[1] - 1].slice(0, 3) + " " + (+p[2]); }
  function shortDate(s) { var p = s.split("-"); return MONTHS[+p[1] - 1].slice(0, 3) + " " + (+p[2]); }
  // "Today", "Yesterday", "Tomorrow", else the weekday and date
  function relDay(s, today) {
    var d = diffDays(s, today);
    if (d === 0) return "Today"; if (d === -1) return "Yesterday"; if (d === 1) return "Tomorrow";
    return longDate(s);
  }
  function timeLabel(t) {                       // "18:00:00" -> "6:00 PM"
    if (!t) return ""; var p = String(t).split(":"), h = +p[0], m = p[1];
    return ((h % 12) || 12) + ":" + m + " " + (h < 12 ? "AM" : "PM");
  }
  function daysLabel(mask) {
    if (mask === 127) return "Every day";
    if (mask === 31) return "Weekdays";
    if (mask === 96) return "Weekends";
    var out = []; for (var i = 0; i < 7; i++) if (mask & (1 << i)) out.push(DOW_LONG[i].slice(0, 3));
    return out.join(", ");
  }

  // ---------- revisions and entries ----------
  // Test-only counters (the page's performance guard): when window.__habits.stats is an object, dayStatus and
  // revisionAt count their calls in it. Nothing reads them otherwise.
  function counted(k) { var h = root.__habits, c = h && h.stats; if (c && typeof c === "object") c[k] = (c[k] || 0) + 1; }
  // Revisions by habit, newest first, built once per revisions array (and again if its length changes), so a lookup
  // is a short walk of one habit's list instead of a scan of every revision.
  var revIndex = typeof WeakMap === "function" ? new WeakMap() : null;
  function revsOf(revs, habitId) {
    if (!revIndex || !Array.isArray(revs)) return null;
    var c = revIndex.get(revs);
    if (!c || c.n !== revs.length) {
      var by = {};
      for (var i = 0; i < revs.length; i++) { var r = revs[i]; (by[r.habit_id] = by[r.habit_id] || []).push(r); }
      Object.keys(by).forEach(function (k) {
        // newest first; equal dates keep their order in the array (the first one wins, as in the plain scan)
        by[k] = by[k].map(function (r, j) { return [r, j]; }).sort(function (a, b) { return a[0].effective_from < b[0].effective_from ? 1 : a[0].effective_from > b[0].effective_from ? -1 : a[1] - b[1]; }).map(function (x) { return x[0]; });
      });
      c = { n: revs.length, by: by }; revIndex.set(revs, c);
    }
    return c.by[habitId] || [];
  }
  function revisionAt(revs, habitId, date) {
    counted("revisionAt");
    var list = revsOf(revs, habitId);
    if (list) { for (var j = 0; j < list.length; j++) if (list[j].effective_from <= date) return list[j]; return null; }
    var best = null;
    for (var i = 0; i < revs.length; i++) {
      var r = revs[i];
      if (r.habit_id === habitId && r.effective_from <= date && (!best || r.effective_from > best.effective_from)) best = r;
    }
    return best;
  }
  function index(entries) {                       // "habitId|date" -> entry
    var m = {}; (entries || []).forEach(function (e) { m[e.habit_id + "|" + e.local_date] = e; }); return m;
  }
  function entryOf(ix, habitId, date) { return ix[habitId + "|" + date] || null; }
  function pausedWeeks(pauses, habitId) {
    var s = {}; (pauses || []).forEach(function (p) { if (p.habit_id === habitId) s[p.week_start] = true; }); return s;
  }
  function activeOn(h, date) { return date >= h.start_date && (!h.archived_on || date < h.archived_on); }

  // ---------- one habit on one date ----------
  // daily: done | partial | missed | skipped | pending (today, not finished) | future | off (not scheduled) | inactive
  // weekly: session | none | future | inactive   (weekly goals never fail on a single day)
  function dayStatus(h, revs, ix, date, today) {
    counted("dayStatus");
    if (!activeOn(h, date)) return { status: "inactive" };
    var r = revisionAt(revs, h.id, date), e = entryOf(ix, h.id, date), v = e ? e.value : 0;
    if (!r) return { status: "inactive" };
    if (h.cadence === "weekly") {
      if (date > today) return { status: "future", value: 0, target: r.target };
      return { status: v >= 1 ? "session" : "none", value: v, target: r.target };
    }
    var scheduled = (r.days & dayBit(date)) !== 0;
    var base = { value: v, target: r.target, skipped: !!(e && e.skipped) };
    if (date > today) return Object.assign(base, { status: scheduled ? "future" : "off" });
    if (!scheduled) return Object.assign(base, { status: "off" });
    if (v >= r.target) return Object.assign(base, { status: "done" });
    if (e && e.skipped) return Object.assign(base, { status: "skipped" });
    if (date === today) return Object.assign(base, { status: "pending" });
    return Object.assign(base, { status: v > 0 ? "partial" : "missed" });
  }

  // ---------- one weekly goal in one week ----------
  // state: met | not_met | paused | practice | in_progress | future | inactive
  function weekStatus(h, revs, ix, pauses, ws, today) {
    var we = addDays(ws, 6);
    if (we < h.start_date || (h.archived_on && ws >= h.archived_on)) return { state: "inactive", week_start: ws };
    var r = revisionAt(revs, h.id, ws) || revisionAt(revs, h.id, h.start_date);
    var sessions = 0, days = [];
    for (var i = 0; i < 7; i++) {
      var d = addDays(ws, i), e = entryOf(ix, h.id, d), on = !!(e && e.value >= 1 && activeOn(h, d) && d <= today);
      if (on) sessions++;
      days.push({ date: d, session: on });
    }
    var target = r ? r.target : 1, paused = !!pausedWeeks(pauses, h.id)[ws];
    var practice = h.start_date > ws;            // created after Monday: a practice week
    var state;
    if (ws > today) state = "future";
    else if (today <= we) state = paused ? "paused" : "in_progress";
    else if (paused) state = "paused";
    else if (practice) state = "practice";
    else state = sessions >= target ? "met" : "not_met";
    return { state: state, week_start: ws, sessions: sessions, target: target, paused: paused, practice: practice, days: days,
      loggedToday: !!(entryOf(ix, h.id, today) && entryOf(ix, h.id, today).value >= 1) };
  }

  // ---------- metrics ----------
  // Daily completion rate = completed eligible dates / (eligible closed dates + completed current-day dates).
  // Eligible: scheduled, habit active, not skipped, not in the future. Today counts only once it's completed.
  function dailyRate(h, revs, ix, from, to, today) {
    var done = 0, den = 0, missed = 0, skipped = 0, partial = 0;
    var start = from > h.start_date ? from : h.start_date, end = to < today ? to : today;
    for (var d = start; d <= end; d = addDays(d, 1)) {
      var s = dayStatus(h, revs, ix, d, today).status;
      if (s === "done") { done++; den++; }
      else if (s === "missed" || s === "partial") { den++; missed++; if (s === "partial") partial++; }
      else if (s === "skipped") skipped++;
    }
    return { done: done, eligible: den, missed: missed, partial: partial, skipped: skipped, rate: den ? done / den : null };
  }
  // Weekly success rate = closed full weeks meeting the goal / closed full eligible weeks. A week belongs to a
  // range when its Sunday falls in the range. Paused and practice weeks are left out.
  function weeklyRate(h, revs, ix, pauses, from, to, today) {
    var met = 0, den = 0, paused = 0, practice = 0;
    for (var ws = weekStart(from < h.start_date ? h.start_date : from); addDays(ws, 6) <= to; ws = addDays(ws, 7)) {
      var sun = addDays(ws, 6);
      if (sun < from || sun > to) continue;
      var w = weekStatus(h, revs, ix, pauses, ws, today);
      if (w.state === "met") { met++; den++; }
      else if (w.state === "not_met") den++;
      else if (w.state === "paused") paused++;
      else if (w.state === "practice") practice++;
    }
    return { met: met, eligible: den, paused: paused, practice: practice, rate: den ? met / den : null };
  }
  // the last n days ending today (oldest first), with each day's status
  function grid(h, revs, ix, today, n) {
    var out = [];
    for (var i = n - 1; i >= 0; i--) { var d = addDays(today, -i); out.push(Object.assign({ date: d }, dayStatus(h, revs, ix, d, today))); }
    return out;
  }

  // ---------- Today ----------
  // Daily habits scheduled on the date (done / total); weekly goals listed separately, never in this count.
  function daySummary(habits, revs, ix, date, today) {
    var daily = [], weekly = [], off = 0;
    habits.forEach(function (h) {
      if (!activeOn(h, date)) return;
      if (h.cadence === "weekly") { weekly.push(h); return; }
      var s = dayStatus(h, revs, ix, date, today);
      if (s.status === "off") off++; else daily.push({ habit: h, s: s });
    });
    var done = daily.filter(function (x) { return x.s.status === "done"; }).length;
    var counted = daily.filter(function (x) { return x.s.status !== "skipped"; }).length;
    return { daily: daily, weekly: weekly, done: done, total: counted, off: off };
  }

  // ---------- creation ----------
  // The built-in habits, in groups. Amounts are starting points the person can change. `goal` habits take their
  // number from the person's profile (their saved TDEE / protein results) instead of a number of ours; `options`
  // are specific versions to pick from (the mobility focus areas lifting coaches name most: hips, upper back,
  // shoulders, ankles). Meal prep starts on Sundays only (bit 64): any "Choose days" habit counts only its days, and a
  // "Times per week" habit counts as met once it has that many sessions in the week.
  var TEMPLATES = [
    { group: "Move", template: "steps", name: "Steps", icon: "steps", color: "lavender", kind: "amount", unit: "steps", target: 8000, quick_add: 1000, cadence: "daily", days: 127, reminder_time: "19:00" },
    { group: "Move", template: "train", name: "Train", icon: "dumbbell", color: "sky", kind: "binary", cadence: "weekly", target: 3, reminder_days: 31, reminder_time: "17:30" },
    { group: "Move", template: "cardio", name: "Do cardio", icon: "heart", color: "rose", kind: "binary", cadence: "weekly", target: 3, reminder_days: 31, reminder_time: "07:00" },
    { group: "Move", template: "mobility", name: "Mobility", icon: "stretch", color: "sky", kind: "amount", unit: "min", target: 10, quick_add: 5, cadence: "daily", days: 127, reminder_time: "20:00",
      options: [
        { template: "mobility_hips", label: "Hips", name: "Mobility: hips", tip: "90/90 switches, hip flexor and adductor stretches." },
        { template: "mobility_upper_back", label: "Upper back", name: "Mobility: upper back", tip: "Open books, cat-cow, foam roller extensions." },
        { template: "mobility_shoulders", label: "Shoulders", name: "Mobility: shoulders", tip: "Wall slides, band pull-aparts, overhead reaches." },
        { template: "mobility_ankles", label: "Ankles", name: "Mobility: ankles", tip: "Knee-to-wall rocks and calf stretches." },
        { template: "mobility_full", label: "Full body", name: "Mobility: full body", tip: "A short flow: world's greatest stretch, deep squat hold, cat-cow." }
      ] },
    { group: "Fuel", template: "calorie_target", name: "Meet my calorie target", icon: "flame", color: "peach", kind: "binary", cadence: "daily", days: 127, reminder_time: "20:30", goal: "calories" },
    { group: "Fuel", template: "protein_goal", name: "Hit my protein goal", icon: "plate", color: "mint", kind: "amount", unit: "g", quick_add: 25, cadence: "daily", days: 127, reminder_time: "19:30", goal: "protein" },
    { group: "Fuel", template: "fiber", name: "Hit my fiber goal", icon: "leaf", color: "mint", kind: "amount", unit: "g", target: 30, quick_add: 5, cadence: "daily", days: 127, reminder_time: "19:30" },
    { group: "Fuel", template: "water", name: "Drink water", icon: "drop", color: "sky", kind: "amount", unit: "cups", target: 8, quick_add: 1, cadence: "daily", days: 127, reminder_time: "14:00" },
    { group: "Fuel", template: "fruit_veg", name: "Eat 5 servings of fruit & veg", icon: "apple", color: "mint", kind: "amount", unit: "servings", target: 5, quick_add: 1, cadence: "daily", days: 127, reminder_time: "19:00" },
    { group: "Fuel", template: "creatine", name: "Take creatine", icon: "jar", color: "peach", kind: "binary", cadence: "daily", days: 127, reminder_time: "09:00" },
    { group: "Fuel", template: "meal_prep", name: "Meal prep", icon: "pot", color: "sand", kind: "binary", cadence: "daily", days: 64, reminder_time: "16:00" },
    { group: "Focus", template: "read", name: "Read", icon: "book", color: "lavender", kind: "amount", unit: "pages", target: 10, quick_add: 5, cadence: "daily", days: 127, reminder_time: "21:30" },
    { group: "Focus", template: "meditate", name: "Meditate", icon: "moon", color: "sky", kind: "amount", unit: "min", target: 10, quick_add: 5, cadence: "daily", days: 127, reminder_time: "07:30" },
    { group: "Focus", template: "journal", name: "Journal", icon: "pen", color: "sand", kind: "binary", cadence: "daily", days: 127, reminder_time: "21:00" },
    { group: "Focus", template: "screen_time", name: "Keep screen time under 2 hours", icon: "phone", color: "rose", kind: "binary", cadence: "daily", days: 127, reminder_time: "21:30" },
    // linked habits: saving a weight (or a body measurement) checks these off for that date. XP: only the larger
    // reward counts (the habit's 35, not 35 + 10).
    { group: "Focus", template: "weigh_in", name: "Log my weight", icon: "scale", color: "lavender", kind: "binary", cadence: "daily", days: 127, reminder_time: "07:30", link: "weight" },
    { group: "Focus", template: "measure", name: "Take body measurements", icon: "tape", color: "lavender", kind: "binary", cadence: "weekly", target: 1, reminder_days: 64, reminder_time: "09:00", link: "measure" },
    { group: "Focus", template: "skill", name: "Practice a skill", icon: "star", color: "peach", kind: "amount", unit: "min", target: 20, quick_add: 10, cadence: "daily", days: 127, reminder_time: "18:30" },
    { group: "", template: "", name: "", icon: "check", color: "lavender", kind: "binary", cadence: "daily", days: 127, reminder_time: "18:00" }
  ];
  // the built-in habit a saved template key belongs to (a mobility focus belongs to Mobility)
  function templateOf(key) {
    key = key || "";
    for (var i = 0; i < TEMPLATES.length; i++) {
      var t = TEMPLATES[i];
      if (t.template === key) return t;
      if (t.options && t.options.some(function (o) { return o.template === key; })) return t;
    }
    return null;
  }
  // every built-in template key (the Mobility focus options too) and its group: {steps: "Move", ...}. The database has
  // the same map (habit_template_groups in supabase/migrations/20261220000600_habits.sql); the tests keep them equal.
  function templateGroups() {
    var m = {};
    TEMPLATES.forEach(function (t) {
      if (t.template && t.group) m[t.template] = t.group;
      (t.options || []).forEach(function (o) { if (t.group) m[o.template] = t.group; });
    });
    return m;
  }
  function wholeNumber(v, min, max) { var s = String(v == null ? "" : v).trim(); if (!/^\d+$/.test(s)) return null; var n = +s; return n >= min && n <= max ? n : null; }
  // returns { ok, errors: {field: message}, value }
  function validateHabit(d) {
    var e = {}, v = {};
    v.name = String(d.name || "").trim();
    if (!v.name) e.name = "Give your habit a name."; else if (v.name.length > 60) e.name = "Keep the name under 60 characters.";
    v.kind = d.kind === "amount" ? "amount" : "binary";
    v.cadence = d.cadence === "weekly" ? "weekly" : "daily";
    if (v.cadence === "weekly") v.kind = "binary";
    if (v.kind === "amount") {
      v.unit = String(d.unit || "").trim();
      if (!v.unit) e.unit = "Add a unit, like min or servings."; else if (v.unit.length > 16) e.unit = "Keep the unit short.";
      v.target = wholeNumber(d.target, 1, 100000); if (v.target == null) e.target = "Use a whole number from 1.";
      v.quick_add = wholeNumber(d.quick_add, 1, 100000); if (v.quick_add == null) e.quick_add = "Use a whole number from 1.";
    } else if (v.cadence === "weekly") {
      v.target = wholeNumber(d.target, 1, 7); if (v.target == null) e.target = "Pick 1 to 7 sessions a week.";
    } else v.target = 1;
    if (v.cadence === "daily") { v.days = +d.days || 0; if (v.days < 1 || v.days > 127) e.days = "Pick at least one day."; }
    v.reminder_enabled = !!d.reminder_enabled;
    v.reminder_time = d.reminder_time || null;
    if (v.reminder_enabled && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v.reminder_time || "")) e.reminder_time = "Pick a reminder time.";
    if (v.cadence === "weekly") { v.reminder_days = +d.reminder_days || 0; if (v.reminder_enabled && (v.reminder_days < 1 || v.reminder_days > 127)) e.reminder_days = "Pick at least one reminder day."; if (!v.reminder_days) v.reminder_days = 127; }
    v.icon = d.icon || "check"; v.color = d.color || "lavender"; v.template = d.template || "";
    return { ok: !Object.keys(e).length, errors: e, value: v };
  }
  // when an edit to target/schedule starts to apply
  function editEffective(h, today) { return h.cadence === "weekly" ? addDays(weekStart(today), 7) : addDays(today, 1); }

  // ---------- reminders ----------
  // the next reminder among habits (local wall time today, else tomorrow): for the "Next reminder" card
  function nextReminder(habits, revs, ix, pauses, today, nowHHMM) {
    var best = null;
    habits.forEach(function (h) {
      if (!h.reminder_enabled || h.reminder_paused || !h.reminder_time || !activeOn(h, today)) return;
      var t = String(h.reminder_time).slice(0, 5);
      if (t <= nowHHMM) return;
      var s = h.cadence === "weekly" ? null : dayStatus(h, revs, ix, today, today);
      if (s && s.status !== "pending") return;
      if (h.cadence === "weekly") {
        var w = weekStatus(h, revs, ix, pauses, weekStart(today), today);
        if (w.paused || w.loggedToday || w.sessions >= w.target || !(h.reminder_days & dayBit(today))) return;
      }
      if (!best || t < best.time) best = { habit: h, time: t };
    });
    return best;
  }

  // ---------- XP and levels (policy 1) ----------
  // The database (supabase/migrations/20261220000700_habits_xp.sql) decides real XP; these are the same numbers, for the demo and
  // for showing levels. A test checks they match the database's policy row.
  //   +35 per completed habit, at most 3 different habits a local date (105); +45 once a week (Monday–Sunday) for
  //   meeting the chosen weekly goal, outside the daily cap. A perfect week is 7 × 105 + 45 = 780.
  //   Outside the cap (policy 2, 20261220000800_habits_xp_rewards.sql): +10 for logging weight (once per date), +20 for a body
  //   measurement (once per calendar month), +20 for creating a profile and +20 for the first saved calculator
  //   result (once each).
  var XP = { version: 2, habit: 35, daily: 3, weekly: 45, weight: 10, measure: 20, profile: 20, result: 20 };
  var REWARD_LINK = { weight: "weigh_in", measure: "measure" };     // the habit a reward's entry checks off
  // [cumulative XP the level starts at, title]. The steps between levels never shrink: 300, then 900 five times, then
  // 1,000, 1,100 and 1,200 (the table before 2026-12 was 0, 300, 1,200, 2,700, 3,700, 4,800, 6,000, 7,250, 8,600,
  // 10,000; every threshold here is at or below the old one, so no total maps to a lower level than before).
  var LEVELS = [[0, "Day One"], [300, "Regular"], [1200, "Locked In"], [2100, "Gym Rat"], [3000, "Sleeper Build"],
    [3900, "Built Different"], [4800, "Absolute Unit"], [5800, "Final Form"], [6900, "Final Boss"], [8100, "Legend"]];
  // Level from total XP: the highest threshold reached. Progress is within the level, overflow kept
  // (290 + 35 = 325 -> level 2, 25 / 900). At 8,100+ the bar is full and the total keeps counting.
  function levelInfo(total) {
    var xp = Math.max(0, Math.floor(+total || 0)), n = 1;
    while (n < LEVELS.length && LEVELS[n][0] <= xp) n++;
    var max = n >= LEVELS.length, base = LEVELS[n - 1][0], span = max ? 0 : LEVELS[n][0] - base, into = xp - base;
    return { xp: xp, lvl: n, title: LEVELS[n - 1][1], max: max, into: into, span: span, left: max ? 0 : span - into,
      fill: max ? 1 : into / span, next: max ? null : n + 1 };
  }

  // The XP ledger rules, as pure functions over a store like the database's (used by the demo backend, and tested
  // against the same cases as the database). store = { habits, revs, entries, pauses, xp: { from, goal, awards, weeks } }
  // Back-dating earns for 7 days: xpSync's `today` is the latest date that may be logged (the database's log_max);
  // free slots fill only for dates from today - 6 to today, a week's bonus is created or earned only for a week ending on
  // or after today - 6, and a reward no longer earned is always removed (an undo of any age takes its XP back).
  // awards: { "habitId|date": { xp, policy, at } }, weeks: { weekStart: { goal, target, bonus, earned, first, policy } }
  function xpEligible(st, date) {
    var out = [];
    st.habits.forEach(function (h) {
      if (h.start_date > date || (h.archived_on && date >= h.archived_on)) return;
      var e = null; for (var i = 0; i < st.entries.length; i++) if (st.entries[i].habit_id === h.id && st.entries[i].local_date === date) { e = st.entries[i]; break; }
      if (!e) return;
      if (h.cadence === "weekly") { if (e.value >= 1) out.push({ id: h.id, at: e.at || 0 }); return; }
      var r = revisionAt(st.revs, h.id, date);
      if (r && (r.days & dayBit(date)) && e.value >= r.target) out.push({ id: h.id, at: e.at || 0 });
    });
    return out.sort(function (a, b) { return a.at - b.at || (a.id < b.id ? -1 : 1); }).map(function (x) { return x.id; });
  }
  function xpPickGoal(st, ws) {
    var list = st.habits.filter(function (h) { return h.cadence === "weekly" && h.start_date <= addDays(ws, 6) && (!h.archived_on || h.archived_on > ws); });
    list.sort(function (a, b) { return (b.id === st.xp.goal) - (a.id === st.xp.goal) || (a.sort_order || 0) - (b.sort_order || 0) || (a.created_at || "").localeCompare(b.created_at || ""); });
    return list.length ? list[0].id : null;
  }
  function xpSessions(st, id, from, to) {
    var h = null; st.habits.forEach(function (x) { if (x.id === id) h = x; });
    return st.entries.filter(function (e) { return e.habit_id === id && e.local_date >= from && e.local_date <= to && e.value >= 1 && h && e.local_date >= h.start_date && (!h.archived_on || e.local_date < h.archived_on); }).length;
  }
  function xpSync(st, date, today, now) {
    var x = st.xp, at = now || Date.now(), first = addDays(today, -6);
    var elig = xpEligible(st, date), keep = {}, n = 0;
    elig.forEach(function (id) { keep[id] = 1; });
    Object.keys(x.awards).forEach(function (k) { var p = k.split("|"); if (p[1] === date) { if (!keep[p[0]]) delete x.awards[k]; else n++; } });
    if (date >= x.from && date <= today && date >= first) {
      elig.forEach(function (id) { if (n < XP.daily && !x.awards[id + "|" + date]) { x.awards[id + "|" + date] = { xp: XP.habit, policy: XP.version, at: at }; n++; } });
    }
    xpLinkSync(st, date);
    var ws = weekStart(date), from = ws > x.from ? ws : x.from, to = addDays(ws, 6) < today ? addDays(ws, 6) : today;
    if (addDays(ws, 6) < x.from || ws > today) return;
    var w = x.weeks[ws];
    if (!w) {
      if (addDays(ws, 6) < first) return;                 // outside the window: no new bonus row
      var g = xpPickGoal(st, ws);
      if (!g || !xpSessions(st, g, from, to)) return;
      var h = null; st.habits.forEach(function (y) { if (y.id === g) h = y; });
      var r = revisionAt(st.revs, g, ws) || revisionAt(st.revs, g, h.start_date);
      w = x.weeks[ws] = { goal: g, target: Math.min(7, Math.max(1, r ? r.target : 1)), bonus: XP.weekly, earned: false, first: null, policy: XP.version };
    }
    var paused = st.pauses.some(function (p) { return p.habit_id === w.goal && p.week_start === ws; });
    var ok = !!w.goal && xpSessions(st, w.goal, from, to) >= w.target && !paused;
    if (ok && !w.earned && addDays(ws, 6) < first) ok = false;   // earned again only inside the window
    if (ok && !w.first) w.first = at;
    w.earned = ok;
  }
  // Other rewards (like 20261220000800_habits_xp_rewards.sql). A linked habit's reward on the same date replaces the smaller one.
  function xpLinkSync(st, date) {
    var x = st.xp; if (!x.rewards) return;
    Object.keys(x.rewards).forEach(function (k) {
      var r = x.rewards[k], kind = k.split("|")[0], tpl = REWARD_LINK[kind];
      if (!tpl || r.date !== date) return;
      var best = 0;
      st.habits.forEach(function (h) { var a = h.template === tpl && x.awards[h.id + "|" + date]; if (a && a.xp > best) best = a.xp; });
      r.xp = Math.max(0, r.base - best);
    });
  }
  // an entry dated today or in the 6 days before (and not before the account's first XP date) can earn
  function xpRecent(st, date, today) { return !!date && date <= today && date >= addDays(today, -6) && date >= st.xp.from; }
  function xpGrant(st, kind, period, date, now) {
    var x = st.xp; x.rewards = x.rewards || {};
    var k = kind + "|" + period, amt = { weight: XP.weight, measure: XP.measure, profile: XP.profile, first_result: XP.result }[kind];
    if (!x.rewards[k]) x.rewards[k] = { base: amt, xp: amt, date: date || null, policy: XP.version, at: now || Date.now() };
    if (date) xpLinkSync(st, date);
  }
  function xpState(st, today) {
    var x = st.xp, total = 0, t = { date: today, xp: 0, rewards: 0, max: XP.daily * XP.habit, credited: [] }, ws = weekStart(today), cred = [];
    Object.keys(x.awards).forEach(function (k) { var a = x.awards[k], d = k.split("|")[1]; total += a.xp; if (d === today) { t.xp += a.xp; t.rewards++; cred.push([a.at, k.split("|")[0]]); } });
    Object.keys(x.weeks).forEach(function (k) { if (x.weeks[k].earned) total += x.weeks[k].bonus; });
    var rw = x.rewards || {}, rx = 0, month = today.slice(0, 7), one = function (k) { var r = rw[k]; return { earned: !!r, xp: r ? r.xp : 0 }; };
    Object.keys(rw).forEach(function (k) { rx += rw[k].xp; });
    total += rx;
    var rewards = { xp: rx, weight: Object.assign({ date: today }, one("weight|" + today)), measure: Object.assign({ month: month }, one("measure|" + month)),
      profile: one("profile|once"), first_result: one("first_result|once") };
    t.credited = cred.sort(function (a, b) { return a[0] - b[0] || (a[1] < b[1] ? -1 : 1); }).map(function (c) { return c[1]; });
    var w = x.weeks[ws], goal = w ? w.goal : xpPickGoal(st, ws), r = goal ? revisionAt(st.revs, goal, ws) || revisionAt(st.revs, goal, today) : null;
    return { policy: XP.version, total: total, rewards: rewards, today: t,
      rules: { habit_xp: XP.habit, daily_rewards: XP.daily, weekly_xp: XP.weekly, weight_xp: XP.weight, measure_xp: XP.measure, profile_xp: XP.profile, result_xp: XP.result },
      week: { start: ws, goal: goal, target: w ? w.target : r ? r.target : null, sessions: goal ? xpSessions(st, goal, ws > x.from ? ws : x.from, today) : 0,
        earned: !!(w && w.earned), bonus: w ? w.bonus : XP.weekly, snapshot: !!w } };
  }

  // ---------- lifetime stats (Progress: check-ins, perfect days, a weekly goal met, a rounded week) ----------
  // The page's rules (player() in app.js) over every daily habit's days from `from` (a Monday, or null for the whole
  // history) to today, and every weekly goal's weeks starting from `from`. The database computes the same numbers for
  // the days and weeks BEFORE a Monday (habit_lifetime_stats); because the split is on a Monday no day or week is in
  // both, so combineLifetime(rpc, lifetimeStats(..., from = rpc.before, today)) equals lifetimeStats(..., null, today).
  // entries: an array, or an index from index().
  function lifetimeStats(habits, revs, entries, pauses, from, today) {
    if (from && isoDow(from) !== 1) throw new Error("lifetimeStats: from must be a Monday");
    var ix = Array.isArray(entries) ? index(entries) : (entries || {}), groups = templateGroups();
    var checks = 0, perfect = 0, days = {}, weeks = {}, weekMet = false;
    var mark = function (ws, g) { (weeks[ws] = weeks[ws] || {})[g] = 1; };
    (habits || []).forEach(function (h) {
      var g = groups[h.template] || "Other";
      if (h.cadence === "weekly") {
        var w0 = weekStart(h.start_date);
        for (var ws = from && from > w0 ? from : w0; ws <= today; ws = addDays(ws, 7)) {
          var w = weekStatus(h, revs, ix, pauses, ws, today);
          if (w.state === "inactive" || w.state === "future") continue;
          checks += w.sessions;
          if (w.sessions) mark(ws, g);
          if (w.state === "met") weekMet = true;
        }
        return;
      }
      for (var d = from && from > h.start_date ? from : h.start_date; d <= today; d = addDays(d, 1)) {
        var st = dayStatus(h, revs, ix, d, today).status;
        if (st === "done") { checks++; mark(weekStart(d), g); }
        if (st === "done" || st === "missed" || st === "partial" || st === "pending") { var o = days[d] = days[d] || { n: 0, done: 0 }; o.n++; if (st === "done") o.done++; }
      }
    });
    Object.keys(days).forEach(function (d) { if (days[d].n >= 2 && days[d].done === days[d].n) perfect++; });
    var rounded = Object.keys(weeks).some(function (ws) { return weeks[ws].Move && weeks[ws].Fuel && weeks[ws].Focus; });
    return { checks: checks, perfect: perfect, weekMet: weekMet, rounded: rounded };
  }
  // the database's part (habit_lifetime_stats: {before, checks, perfect_days, week_met, rounded_week}) plus the window's
  function combineLifetime(rpc, win) {
    if (!rpc) return win;
    return { checks: (+rpc.checks || 0) + win.checks, perfect: (+rpc.perfect_days || 0) + win.perfect,
      weekMet: !!rpc.week_met || win.weekMet, rounded: !!rpc.rounded_week || win.rounded };
  }

  // ---------- the export (H10): two CSV files, built from the whole history ----------
  // Every field is quoted, inner quotes doubled, and a field that starts with = + - @ a tab or a carriage return gets a
  // leading apostrophe, so a spreadsheet never runs it as a formula. Lines end with CRLF (RFC 4180).
  function csvCell(v) {
    var t = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
    return '"' + t.replace(/"/g, '""') + '"';
  }
  function csvLine(cells) { return cells.map(csvCell).join(","); }
  var CSV_ENTRIES = ["date", "habit", "category", "kind", "value", "target", "unit", "status", "skipped"];
  var CSV_HABITS = ["habit", "kind", "unit", "cadence", "schedule", "start_date", "archived_on"];
  var XP_FOR = { weight: "Weight logged", measure: "Measurement recorded", profile: "Profile created", first_result: "First result saved" };
  // data: {habits, revisions, entries, pauses} (no date window); o: {today, awards, weeks, rewards (null when the
  // database has no such table), xpTotal (the account's total from habit_xp_state, when known)}.
  // Returns {entries: text, habits: text}: one row per stored check-in, oldest first; one row per habit; then the XP
  // total and one row per XP award (habits, earned weekly bonuses, other rewards), by date.
  function habitCsv(data, o) {
    o = o || {};
    var hs = (data && data.habits) || [], revs = (data && data.revisions) || [], ents = (data && data.entries) || [], today = o.today;
    var ix = index(ents), groups = templateGroups(), byId = {}, order = {};
    hs.forEach(function (h, i) { byId[h.id] = h; order[h.id] = i; });
    var rows = ents.filter(function (e) { return byId[e.habit_id]; }).slice().sort(function (a, b) {
      return a.local_date < b.local_date ? -1 : a.local_date > b.local_date ? 1 : order[a.habit_id] - order[b.habit_id];
    }).map(function (e) {
      var h = byId[e.habit_id], r = revisionAt(revs, h.id, e.local_date) || revisionAt(revs, h.id, h.start_date) || { target: 1 };
      var st = dayStatus(h, revs, ix, e.local_date, today || e.local_date).status;
      return csvLine([e.local_date, h.name, groups[h.template] || "Own", h.kind, e.value, r.target, h.kind === "amount" ? h.unit || "" : "", st, e.skipped ? "true" : "false"]);
    });
    var entries = [csvLine(CSV_ENTRIES)].concat(rows).join("\r\n") + "\r\n";
    var hl = [csvLine(CSV_HABITS)].concat(hs.map(function (h) {
      var at = h.archived_on ? addDays(h.archived_on, -1) : today || h.start_date;
      var r = revisionAt(revs, h.id, at < h.start_date ? h.start_date : at) || { target: 1, days: 127 };
      var sched = h.cadence === "weekly" ? r.target + (r.target === 1 ? " session" : " sessions") + " a week" : daysLabel(r.days);
      return csvLine([h.name, h.kind, h.kind === "amount" ? h.unit || "" : "", h.cadence, sched, h.start_date, h.archived_on || ""]);
    }));
    var xp = [], sum = 0, any = false;
    (o.awards || []).forEach(function (a) { any = true; sum += +a.xp || 0; xp.push([a.local_date, +a.xp || 0, byId[a.habit_id] ? byId[a.habit_id].name : "A deleted habit"]); });
    (o.weeks || []).forEach(function (w) { any = true; if (w.earned) { sum += +w.bonus || 0; xp.push([w.week_start, +w.bonus || 0, "Weekly goal"]); } });
    (o.rewards || []).forEach(function (r) { any = true; if (+r.xp > 0) { sum += +r.xp; xp.push([r.local_date || "", +r.xp, XP_FOR[r.kind] || r.kind]); } });
    if (any || o.xpTotal != null) {
      hl.push("", csvLine(["XP total", o.xpTotal != null ? o.xpTotal : sum]));
      if (xp.length) hl.push(csvLine(["date", "xp", "for"]));
      xp.sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; }).forEach(function (x) { hl.push(csvLine(x)); });
    }
    return { entries: entries, habits: hl.join("\r\n") + "\r\n" };
  }

  var API = { XP: XP, LEVELS: LEVELS, levelInfo: levelInfo, xpEligible: xpEligible, xpSync: xpSync, xpState: xpState, xpRecent: xpRecent, xpGrant: xpGrant, REWARD_LINK: REWARD_LINK, addDays: addDays, diffDays: diffDays, isoDow: isoDow, dayBit: dayBit, weekStart: weekStart, isDate: isDate,
    todayIn: todayIn, validTz: validTz, deviceTz: deviceTz, tzLabel: tzLabel, longDate: longDate, dayDate: dayDate, shortDate: shortDate, relDay: relDay,
    timeLabel: timeLabel, daysLabel: daysLabel, DOW: DOW, revisionAt: revisionAt, index: index, entryOf: entryOf, activeOn: activeOn,
    dayStatus: dayStatus, weekStatus: weekStatus, dailyRate: dailyRate, weeklyRate: weeklyRate, grid: grid,
    daySummary: daySummary, TEMPLATES: TEMPLATES, templateOf: templateOf, templateGroups: templateGroups,
    lifetimeStats: lifetimeStats, combineLifetime: combineLifetime, csvCell: csvCell, habitCsv: habitCsv, validateHabit: validateHabit, editEffective: editEffective, nextReminder: nextReminder };
  if (typeof module === "object" && module.exports) module.exports = API; else root.HabitLogic = API;
})(typeof globalThis !== "undefined" ? globalThis : this);

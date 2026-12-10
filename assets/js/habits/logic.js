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
  function revisionAt(revs, habitId, date) {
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

  var API = { addDays: addDays, diffDays: diffDays, isoDow: isoDow, dayBit: dayBit, weekStart: weekStart, isDate: isDate,
    todayIn: todayIn, validTz: validTz, deviceTz: deviceTz, tzLabel: tzLabel, longDate: longDate, shortDate: shortDate, relDay: relDay,
    timeLabel: timeLabel, daysLabel: daysLabel, DOW: DOW, revisionAt: revisionAt, index: index, entryOf: entryOf, activeOn: activeOn,
    dayStatus: dayStatus, weekStatus: weekStatus, dailyRate: dailyRate, weeklyRate: weeklyRate, grid: grid,
    daySummary: daySummary, TEMPLATES: TEMPLATES, templateOf: templateOf, validateHabit: validateHabit, editEffective: editEffective, nextReminder: nextReminder };
  if (typeof module === "object" && module.exports) module.exports = API; else root.HabitLogic = API;
})(typeof globalThis !== "undefined" ? globalThis : this);

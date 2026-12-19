// Unit tests for assets/js/habits/logic.js (dates, schedules, statuses, metrics). Fixtures only.
const L = require("../../assets/js/habits/logic.js");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + (JSON.stringify(a) === JSON.stringify(b) ? "" : `  (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`));

console.log("Dates");
eq(L.isoDow("2026-12-07"), 1, "2026-12-07 is a Monday");
eq(L.weekStart("2026-12-13"), "2026-12-07", "Sunday belongs to the week starting Monday");
eq(L.addDays("2026-02-28", 1), "2026-03-01", "month rollover");
eq(L.addDays("2028-02-28", 1), "2028-02-29", "leap day");
eq(L.dayBit("2026-12-13"), 64, "Sunday bit is 64");
eq(L.todayIn("America/Los_Angeles", new Date("2026-12-08T07:30:00Z")), "2026-12-07", "today in LA just before local midnight");
eq(L.todayIn("Pacific/Auckland", new Date("2026-12-08T07:30:00Z")), "2026-12-08", "today in Auckland");
eq(L.todayIn("America/Los_Angeles", new Date("2026-03-08T10:30:00Z")), "2026-03-08", "today on a DST change day");
ok(L.validTz("America/Los_Angeles") && L.validTz("UTC") && !L.validTz("+05:00") && !L.validTz("Mars/Base"), "time zone validation");
ok(!L.validTz("+00:00") && !L.validTz("") && !L.validTz("GMT+5") && !L.validTz(null) && !L.validTz(undefined), "validTz rejects '+00:00', '', 'GMT+5' and nothing");
ok(L.validTz("UTC") && L.validTz("America/Los_Angeles") && L.validTz("Etc/GMT+5") && L.validTz("America/Argentina/Buenos_Aires"), "validTz accepts 'UTC', 'America/Los_Angeles', 'Etc/GMT+5' and a three-part zone");
{
  // the client and the database use the same pattern (habit_valid_tz in the production Habits migration)
  const sql = require("fs").readFileSync(require("path").join(__dirname, "../../supabase/migrations/20261220000600_habits.sql"), "utf8");
  const fn = (sql.match(/function public\.habit_valid_tz[\s\S]*?end \$\$;/) || [""])[0];
  const sqlRe = (fn.match(/tz !~ '([^']+)'/) || [])[1];
  const jsRe = (L.validTz.toString().match(/return \/(.+?)\/\.test\(tz\)/) || [])[1];
  // (a JavaScript literal escapes "/" as "\/"; RegExp sources compare the same way)
  ok(!!sqlRe && !!jsRe && new RegExp(sqlRe).source === new RegExp(jsRe).source, "validTz's pattern equals habit_valid_tz's in 20261220000600_habits.sql (" + sqlRe + " | " + jsRe + ")");
}
eq(L.relDay("2026-12-06", "2026-12-07"), "Yesterday", "relative label: yesterday");
eq(L.relDay("2026-12-01", "2026-12-07"), "Tuesday, December 1", "relative label: older date");
eq(L.timeLabel("18:00:00"), "6:00 PM", "time label PM");
eq(L.timeLabel("00:05"), "12:05 AM", "time label midnight");
eq(L.daysLabel(31), "Weekdays", "weekday label");

const today = "2026-12-07";                                   // Monday
const walk = { id: "w", name: "Go for a walk", kind: "amount", unit: "min", cadence: "daily", start_date: "2026-11-01" };
const crea = { id: "c", name: "Take creatine", kind: "binary", cadence: "daily", start_date: "2026-11-01" };
const weekdaysOnly = { id: "k", name: "Fruit", kind: "binary", cadence: "daily", start_date: "2026-11-01" };
const train = { id: "t", name: "Train", kind: "binary", cadence: "weekly", start_date: "2026-11-04", reminder_days: 127 };   // created on a Wednesday
const revs = [
  { habit_id: "w", effective_from: "2026-11-01", target: 20, days: 127 },
  { habit_id: "w", effective_from: "2026-12-08", target: 30, days: 127 },     // edit applies tomorrow
  { habit_id: "c", effective_from: "2026-11-01", target: 1, days: 127 },
  { habit_id: "k", effective_from: "2026-11-01", target: 1, days: 31 },
  { habit_id: "t", effective_from: "2026-11-02", target: 3, days: 127 },
  { habit_id: "t", effective_from: "2026-11-23", target: 2, days: 127 }       // weekly edit from a Monday
];
const entries = [
  { habit_id: "w", local_date: "2026-12-07", value: 12 },
  { habit_id: "w", local_date: "2026-12-06", value: 45 },                    // above target kept
  { habit_id: "w", local_date: "2026-12-05", value: 10 },                    // partial
  { habit_id: "w", local_date: "2026-12-04", value: 0, skipped: true },
  { habit_id: "c", local_date: "2026-12-07", value: 1 }
];
let ix = L.index(entries);

console.log("Daily statuses");
eq(L.dayStatus(walk, revs, ix, "2026-12-07", today).status, "pending", "today unfinished (12 of 20) is pending, not missed");
eq(L.dayStatus(walk, revs, ix, "2026-12-06", today).status, "done", "45 of 20 is done");
eq(L.dayStatus(walk, revs, ix, "2026-12-06", today).value, 45, "amount above the target is preserved");
eq(L.dayStatus(walk, revs, ix, "2026-12-05", today).status, "partial", "past day 10 of 20 is partial");
eq(L.dayStatus(walk, revs, ix, "2026-12-04", today).status, "skipped", "skipped day");
eq(L.dayStatus(walk, revs, ix, "2026-12-03", today).status, "missed", "past day with nothing is missed");
eq(L.dayStatus(walk, revs, ix, "2026-12-08", today), { value: 0, target: 30, skipped: false, status: "future" }, "tomorrow is future with the new target");
eq(L.dayStatus(walk, revs, ix, "2026-10-31", today).status, "inactive", "before the habit started");
eq(L.dayStatus(weekdaysOnly, revs, ix, "2026-12-06", today).status, "off", "off-day (Sunday, weekdays only) is not a failure");
eq(L.dayStatus(crea, revs, ix, today, today).status, "done", "binary done today");

console.log("Today summary");
const s = L.daySummary([walk, crea, weekdaysOnly, train], revs, ix, today, today);
eq([s.done, s.total], [1, 3], "1 of 3 daily done; the weekly goal is not in the daily count");
eq(s.weekly.map((h) => h.id), ["t"], "weekly goal listed separately");
const sun = L.daySummary([walk, crea, weekdaysOnly], revs, ix, "2026-12-06", today);
eq([sun.done, sun.total, sun.off], [1, 2, 1], "Sunday: off-day habit left out of the count");

console.log("Daily completion rate");
const crea2 = { id: "c2", name: "Protein", kind: "binary", cadence: "daily", start_date: "2026-11-30" };
const r2 = [{ habit_id: "c2", effective_from: "2026-11-30", target: 1, days: 127 }];
let ix2 = L.index([
  { habit_id: "c2", local_date: "2026-11-30", value: 1 }, { habit_id: "c2", local_date: "2026-12-01", value: 1 },
  { habit_id: "c2", local_date: "2026-12-02", value: 0 }, { habit_id: "c2", local_date: "2026-12-03", value: 0, skipped: true },
  { habit_id: "c2", local_date: "2026-12-04", value: 1 }]);
let dr = L.dailyRate(crea2, r2, ix2, "2026-11-01", today, today);
eq([dr.done, dr.eligible, dr.skipped], [3, 6, 1], "3 done of 6 eligible closed days (skip excluded, unfinished today excluded)");
ix2 = L.index([...Object.values(ix2), { habit_id: "c2", local_date: today, value: 1 }]);
dr = L.dailyRate(crea2, r2, ix2, "2026-11-01", today, today);
eq([dr.done, dr.eligible], [4, 7], "completed today joins the numerator and denominator");
eq(L.dailyRate(weekdaysOnly, revs, L.index([]), "2026-12-05", "2026-12-06", today).eligible, 0, "weekend off-days don't count");

console.log("Weekly goals");
const pauses = [{ habit_id: "t", week_start: "2026-11-16" }];
const tEntries = L.index([
  { habit_id: "t", local_date: "2026-11-04", value: 1 },                                    // practice week
  { habit_id: "t", local_date: "2026-11-09", value: 1 }, { habit_id: "t", local_date: "2026-11-11", value: 1 }, { habit_id: "t", local_date: "2026-11-13", value: 1 },
  { habit_id: "t", local_date: "2026-11-24", value: 1 },                                    // 1 of 2: not met
  { habit_id: "t", local_date: "2026-12-01", value: 1 }, { habit_id: "t", local_date: "2026-12-06", value: 1 },
  { habit_id: "t", local_date: "2026-12-07", value: 1 }]);
eq(L.weekStatus(train, revs, tEntries, pauses, "2026-11-02", today).state, "practice", "created on Wednesday: first week is practice");
eq(L.weekStatus(train, revs, tEntries, pauses, "2026-11-09", today).state, "met", "3 of 3: met");
eq(L.weekStatus(train, revs, tEntries, pauses, "2026-11-16", today).state, "paused", "paused week");
const w23 = L.weekStatus(train, revs, tEntries, pauses, "2026-11-23", today);
eq([w23.state, w23.sessions, w23.target], ["not_met", 1, 2], "edited target (2) applies from its Monday; 1 of 2 not met");
eq(L.weekStatus(train, revs, tEntries, pauses, "2026-11-30", today).state, "met", "2 of 2 met");
const cur = L.weekStatus(train, revs, tEntries, pauses, "2026-12-07", today);
eq([cur.state, cur.sessions, cur.target, cur.loggedToday], ["in_progress", 1, 2, true], "current week in progress, 1 of 2, logged today");
const wr = L.weeklyRate(train, revs, tEntries, pauses, "2026-11-01", today, today);
eq([wr.met, wr.eligible, wr.paused, wr.practice], [2, 3, 1, 1], "weekly rate: 2 of 3 closed weeks (paused + practice excluded, current week open)");
const wrRange = L.weeklyRate(train, revs, tEntries, pauses, "2026-11-15", "2026-11-29", today);
eq([wrRange.met, wrRange.eligible, wrRange.paused], [1, 2, 1], "date range Nov 15-29 counts the weeks ending Sun 15, 22 (paused) and 29");
ok(L.dayStatus(train, revs, tEntries, "2026-11-25", today).status === "none", "weekly goal: a day without a session is not a failure");

console.log("Grid");
const g = L.grid(walk, revs, ix, today, 28);
eq([g.length, g[0].date, g[27].date, g[27].status], [28, "2026-11-10", today, "pending"], "28-day grid ends today");

console.log("Creating habits");
let v = L.validateHabit({ name: " Go for a walk ", kind: "amount", unit: "min", target: "20", quick_add: "5", cadence: "daily", days: 127, reminder_enabled: true, reminder_time: "18:00" });
ok(v.ok && v.value.name === "Go for a walk" && v.value.target === 20, "valid amount habit");
v = L.validateHabit({ name: "Walk", kind: "amount", unit: "min", target: "2.5", quick_add: "5", cadence: "daily", days: 127 });
ok(!v.ok && v.errors.target, "amounts are whole numbers");
v = L.validateHabit({ name: "Train", kind: "binary", cadence: "weekly", target: "8" });
ok(!v.ok && v.errors.target, "weekly target 1-7");
v = L.validateHabit({ name: "Train", kind: "amount", cadence: "weekly", target: "3", reminder_enabled: true, reminder_time: "17:30", reminder_days: 0 });
ok(!v.ok && v.value.kind === "binary" && v.errors.reminder_days, "weekly goals are sessions (binary); need a reminder day");
v = L.validateHabit({ name: "", kind: "binary", cadence: "daily", days: 0, reminder_enabled: true, reminder_time: "" });
ok(!v.ok && v.errors.name && v.errors.days && v.errors.reminder_time, "missing name, days and time");
ok(L.TEMPLATES.length === 19 && L.TEMPLATES.every((t) => L.validateHabit(Object.assign({}, t, { name: t.name || "Custom", target: t.target || 150 })).ok), "all 19 built-in habits are valid starting points");
ok(L.TEMPLATES.every((t) => !t.options || t.options.every((o) => L.validateHabit(Object.assign({}, t, { name: o.name, template: o.template })).ok && /^[a-z][a-z0-9_]{0,23}$/.test(o.template))), "mobility focus options are valid and fit the template column");
ok(L.TEMPLATES.every((t) => !t.template || /^[a-z][a-z0-9_]{0,23}$/.test(t.template)), "template keys fit the database check");
ok(L.templateOf("mobility_ankles").template === "mobility" && L.templateOf("steps").name === "Steps" && L.templateOf("nope") === null, "templateOf finds the built-in habit (a focus belongs to Mobility)");
ok(L.TEMPLATES.find((t) => t.template === "meal_prep").days === 64, "meal prep: Sundays only");
ok(L.TEMPLATES.find((t) => t.template === "protein_goal").target == null && L.TEMPLATES.find((t) => t.template === "calorie_target").kind === "binary", "calorie and protein habits carry no number of ours: it comes from the profile");
ok(!L.TEMPLATES.some((t) => /\bmg\b|gram|kcal/i.test(JSON.stringify(t))), "templates don't prescribe doses");
eq(L.editEffective(walk, today), "2026-12-08", "daily edits from tomorrow");
eq(L.editEffective(train, "2026-12-09"), "2026-12-14", "weekly edits from next Monday");

console.log("Next reminder");
const rem = [Object.assign({}, walk, { reminder_enabled: true, reminder_time: "18:00:00" }), Object.assign({}, crea, { reminder_enabled: true, reminder_time: "09:00:00" })];
eq(L.nextReminder(rem, revs, ix, [], today, "08:00").habit.id, "w", "creatine done: next is the walk at 18:00");
eq(L.nextReminder(rem, revs, ix, [], today, "18:30"), null, "nothing later today");

console.log("XP and levels");
{
  // the amounts match the database's policy row (20261220000700_habits_xp.sql is the authority for real accounts)
  const sql = require("fs").readFileSync(require("path").join(__dirname, "../../supabase/migrations/20261220000700_habits_xp.sql"), "utf8");
  const m = sql.match(/values \(1, (\d+), (\d+), (\d+)\);/);
  ok(m && +m[1] === L.XP.habit && +m[2] === L.XP.daily && +m[3] === L.XP.weekly, "XP amounts match the database policy (35 / 3 a day / 45 a week)");
  // the level table before 2026-12 (kept here so no total can map to a lower level than it used to)
  const OLD_LEVELS = [0, 300, 1200, 2700, 3700, 4800, 6000, 7250, 8600, 10000];
  const oldLevel = (x) => { let n = 1; while (n < OLD_LEVELS.length && OLD_LEVELS[n] <= x) n++; return n; };
  eq(L.LEVELS.map((x) => x[0]), [0, 300, 1200, 2100, 3000, 3900, 4800, 5800, 6900, 8100], "level thresholds (Option A)");
  const spans = L.LEVELS.slice(1).map((x, i) => x[0] - L.LEVELS[i][0]);
  ok(spans.every((sp, i) => i === 0 || sp >= spans[i - 1]), "the steps between levels never shrink (" + spans.join(", ") + ")");
  ok(L.LEVELS.every((x, i) => x[0] <= OLD_LEVELS[i]), "every threshold is at or below the old one");
  const lower = []; for (let x = 0; x <= 12000; x += 50) if (L.levelInfo(x).lvl < oldLevel(x)) lower.push(x);
  ok(!lower.length, "for every total from 0 to 12,000 (steps of 50) the level is at least the old table's" + (lower.length ? " (lower at " + lower.slice(0, 5).join(", ") + ")" : ""));
  {
    const sql = require("fs").readFileSync(require("path").join(__dirname, "../../supabase/migrations/20261220000700_habits_xp.sql"), "utf8");
    ok(/0, 300, 1,200, 2,100, 3,000, 3,900, 4,800, 5,800, 6,900, 8,100 XP/.test(sql), "the XP migration's header names the same thresholds");
  }
  eq(L.LEVELS.map((x) => x[1]).join(","), "Day One,Regular,Locked In,Gym Rat,Sleeper Build,Built Different,Absolute Unit,Final Form,Final Boss,Legend", "level titles");
  const li = (x) => { const r = L.levelInfo(x); return [r.lvl, r.into, r.span, r.left]; };
  eq(li(0), [1, 0, 300, 300], "0 XP: level 1, 0 / 300");
  eq(li(299), [1, 299, 300, 1], "299 XP: still level 1");
  eq(li(300), [2, 0, 900, 900], "300 XP exactly: level 2");
  eq(li(290 + 35), [2, 25, 900, 875], "290 + 35 = 325: level 2, 25 / 900, overflow kept");
  eq(li(1200), [3, 0, 900, 900], "1,200: level 3");
  eq(li(2999 + 901), [6, 0, 900, 900], "one gain across two thresholds (2,999 -> 3,900): level 6");
  eq(li(8099), [9, 1199, 1200, 1], "8,099: level 9, 1 to go");
  const top = L.levelInfo(8100), over = L.levelInfo(25000);
  ok(top.lvl === 10 && top.title === "Legend" && top.max && top.fill === 1 && top.left === 0, "8,100: Legend, full bar");
  ok(L.levelInfo(10000).lvl === 10, "10,000 (the old top): still Legend");
  ok(over.lvl === 10 && over.xp === 25000 && over.fill === 1 && isFinite(over.fill), "25,000: still Legend, total kept, no division by zero");
  ok(L.levelInfo(-5).lvl === 1 && L.levelInfo(null).xp === 0, "bad totals read as 0");

  // the ledger rules (the same cases as the database tests)
  const T = "2026-12-11";                                       // a Friday
  const mk = () => {
    const hs = ["a", "b", "c", "d", "e"].map((id, i) => ({ id, cadence: "daily", kind: "binary", start_date: "2026-11-01", sort_order: i }));
    hs.push({ id: "s", cadence: "daily", kind: "amount", start_date: "2026-11-01", sort_order: 6 });
    hs.push({ id: "g", cadence: "weekly", kind: "binary", start_date: "2026-11-01", sort_order: 7 }, { id: "g2", cadence: "weekly", kind: "binary", start_date: "2026-11-01", sort_order: 8 });
    const revs = hs.map((h) => ({ habit_id: h.id, effective_from: "2026-11-01", target: h.id === "s" ? 8000 : h.id === "g" ? 3 : h.id === "g2" ? 2 : 1, days: 127 }));
    return { habits: hs, revs, entries: [], pauses: [], xp: { from: "1900-01-01", goal: null, awards: {}, weeks: {} }, n: 0 };
  };
  // today: the latest date that may be logged when the change is made (T unless a case simulates another day)
  const set = (st, id, d, v, today = T) => {
    let e = st.entries.find((x) => x.habit_id === id && x.local_date === d);
    if (!e) st.entries.push(e = { habit_id: id, local_date: d, value: 0 });
    e.value = v; e.at = ++st.n; L.xpSync(st, d, today, st.n);
  };
  const total = (st) => L.xpState(st, T).total;
  const day = (st, d) => Object.keys(st.xp.awards).filter((k) => k.endsWith("|" + d)).length * 35;
  let st = mk();
  set(st, "a", T, 1); eq(total(st), 35, "cap: 1 habit = 35");
  set(st, "b", T, 1); eq(total(st), 70, "cap: 2 habits = 70");
  ["c", "d", "e"].forEach((id) => set(st, id, T, 1)); eq(total(st), 105, "cap: 5 habits = 105");
  eq(L.xpState(st, T).today.credited, ["a", "b", "c"], "cap: the first 3 completed earn");
  set(st, "a", T, 0); eq(total(st), 105, "undo: 5 -> 4 done stays 105");
  set(st, "b", T, 0); set(st, "c", T, 0); eq(total(st), 70, "undo: 3 -> 2 done is 70");
  set(st, "d", T, 0); eq(total(st), 35, "undo: 2 -> 1 done is 35");
  set(st, "d", T, 1); set(st, "d", T, 1); eq(total(st), 70, "recheck, and a repeat: 70");
  const Y = "2026-12-10";
  set(st, "s", Y, 5000); eq(day(st, Y), 0, "partial: 5,000 of 8,000 earns nothing");
  set(st, "s", Y, 8000); eq(day(st, Y), 35, "numeric: at the target earns 35");
  set(st, "s", Y, 12000); eq(day(st, Y), 35, "numeric: over the target earns nothing extra");
  ok(!(() => { try { set(st, "a", "2026-12-12", 1); return day(st, "2026-12-12"); } catch (e) { return 1; } })(), "future: tomorrow earns nothing");

  // a perfect week (Mon 2026-11-23 .. Sun 11-29): 3 habits × 7 days + the weekly goal 3× = 780, logged as if it were
  // that Sunday (check-ins earn on their date or up to 6 days later), then the next week as if it were its Tuesday
  st = mk();
  const W = "2026-11-23", WS = L.addDays(W, 6), WT = L.addDays(W, 8);
  for (let i = 0; i < 7; i++) ["a", "b", "c"].forEach((id) => set(st, id, L.addDays(W, i), 1, WS));
  eq(total(st), 735, "week: 3 habits × 7 days = 735");
  set(st, "g", W, 1, WS); ok(st.xp.weeks[W] && st.xp.weeks[W].target === 3 && !st.xp.weeks[W].earned, "week: first session snapshots the goal and target");
  set(st, "g", L.addDays(W, 2), 1, WS); set(st, "g", L.addDays(W, 6), 1, WS);
  eq(total(st), 780, "week: a perfect week is 780 (Sunday counts for its week)");
  set(st, "g", L.addDays(W, 4), 1, WS); eq(total(st), 780, "week: a 4th session doesn't pay again");
  st.xp.goal = "g2"; set(st, "g2", L.addDays(W, 1), 1, WS); set(st, "g2", L.addDays(W, 3), 1, WS);
  eq(total(st), 780, "week: switching goals mid-week doesn't pay a second bonus");
  set(st, "g", L.addDays(W, 4), 0, WS); set(st, "g", L.addDays(W, 6), 0, WS); eq(total(st), 735, "week undo: below target takes the 45 back");
  const first = st.xp.weeks[W].first;
  set(st, "g", L.addDays(W, 6), 1, WS); ok(total(st) === 780 && st.xp.weeks[W].first === first, "week recheck: the same 45 comes back");
  set(st, "g2", L.addDays(W, 7), 1, WT); set(st, "g2", L.addDays(W, 8), 1, WT);
  ok(st.xp.weeks[L.addDays(W, 7)].goal === "g2" && st.xp.weeks[L.addDays(W, 7)].earned, "week: the new choice applies from the next Monday");

  // back-dating earns for 7 days (today - 6 to today); undoing always takes XP back (the same cases as xp.test.sql)
  st = mk();
  set(st, "a", L.addDays(T, -7), 1); eq(day(st, L.addDays(T, -7)), 0, "window: a check-in dated today - 7 earns nothing");
  set(st, "a", L.addDays(T, -6), 1); eq(day(st, L.addDays(T, -6)), 35, "window: today - 6 earns 35");
  set(st, "b", L.addDays(T, -2), 1); eq(day(st, L.addDays(T, -2)), 35, "window: today - 2 earns 35");
  set(st, "b", L.addDays(T, -2), 0, L.addDays(T, 8)); eq(day(st, L.addDays(T, -2)), 0, "window: unchecking it 8 days later (now 10 days back) still takes the XP back");
  const OLDW = L.weekStart(L.addDays(T, -16));
  st.revs.find((r) => r.habit_id === "g").target = 1;
  set(st, "g", L.addDays(OLDW, 2), 1); ok(!(st.xp.weeks[OLDW] && st.xp.weeks[OLDW].earned), "window: a back-dated session in a week that ended 10 or more days ago earns no weekly bonus");
  set(st, "g", T, 1); ok(st.xp.weeks[L.weekStart(T)] && st.xp.weeks[L.weekStart(T)].earned, "window: a session this week earns the bonus");
  // an earned week loses its bonus on an undo of any age, and can't earn it again once it is out of the window
  st = mk(); st.revs.find((r) => r.habit_id === "g").target = 1;
  const LW = L.weekStart(L.addDays(T, -3));
  set(st, "g", LW, 1, L.addDays(LW, 6)); ok(st.xp.weeks[LW].earned, "window: a week earned in time");
  set(st, "g", LW, 0); set(st, "g", LW, 1, L.addDays(LW, 30));
  ok(!st.xp.weeks[LW].earned, "window: undone, then re-checked weeks later: the bonus stays lost (earned only inside the window)");
  // the other rewards (policy 2): amounts match 006, limits, outside the cap, linked habits
  const sql2 = require("fs").readFileSync(require("path").join(__dirname, "../../supabase/migrations/20261220000800_habits_xp_rewards.sql"), "utf8");
  const m2 = sql2.match(/values \(2, (\d+), (\d+), (\d+), (\d+), (\d+), (\d+), (\d+)\);/);
  ok(m2 && [L.XP.habit, L.XP.daily, L.XP.weekly, L.XP.weight, L.XP.measure, L.XP.profile, L.XP.result].join() === m2.slice(1).join(), "reward amounts match the database policy 2 (10 / 20 / 20 / 20)");
  st = mk();
  const grant = (kind, d) => { if (kind === "weight" || kind === "measure") { if (!L.xpRecent(st, d, T)) return; L.xpGrant(st, kind, kind === "measure" ? d.slice(0, 7) : d, d); } else L.xpGrant(st, kind, "once", null); };
  grant("weight", T); grant("weight", T); eq(total(st), 10, "weight: 10 once per date");
  grant("weight", Y); grant("weight", L.addDays(T, -7)); grant("weight", L.addDays(T, 1)); eq(total(st), 20, "weight: yesterday earns; 7 days ago and tomorrow don't");
  grant("measure", T); grant("measure", L.addDays(T, -2)); eq(total(st), 40, "measurement: 20 once per calendar month");
  grant("profile"); grant("profile"); grant("first_result"); grant("first_result"); eq(total(st), 80, "profile and first result: 20 once each");
  ["a", "b", "c"].forEach((id) => set(st, id, T, 1)); eq(total(st), 185, "outside the cap: 105 from habits on top");
  st = mk(); st.habits.push({ id: "w", template: "weigh_in", cadence: "daily", kind: "binary", start_date: "2026-11-01", sort_order: 9 });
  st.revs.push({ habit_id: "w", effective_from: "2026-11-01", target: 1, days: 127 });
  grant("weight", T); eq(total(st), 10, "linked, smaller first: weight 10");
  set(st, "w", T, 1); eq(total(st), 35, "linked: checking off Log my weight adds only the difference (35, not 45)");
  set(st, "w", T, 0); eq(total(st), 10, "linked: undo leaves the 10");
  ["a", "b", "c"].forEach((id) => set(st, id, T, 1)); set(st, "w", T, 1); eq(total(st), 115, "linked past the cap: the habit can't earn, the 10 stays");
  const rs = L.xpState(st, T).rewards;
  ok(rs.weight.earned && rs.weight.xp === 10 && !rs.measure.earned && rs.xp === 10, "state: which rewards are earned");

  // history before the account's first XP date
  st = mk(); st.xp.from = T;
  set(st, "a", Y, 1); eq(total(st), 0, "history: a day before XP started earns nothing");
}

console.log("Template groups (the database's habit_template_groups uses the same map)");
{
  const fs = require("fs"), path = require("path"), file = path.join(__dirname, "fixtures/template-groups.json");
  const want = {};
  L.TEMPLATES.forEach((t) => { if (t.template) want[t.template] = t.group; (t.options || []).forEach((o) => { want[o.template] = t.group; }); });
  const sorted = (m) => { const o = {}; Object.keys(m).sort().forEach((k) => { o[k] = m[k]; }); return o; };
  if (process.env.UPDATE_FIXTURES === "1") fs.writeFileSync(file, JSON.stringify(sorted(want), null, 2) + "\n");
  const fix = JSON.parse(fs.readFileSync(file, "utf8"));
  eq(sorted(L.templateGroups()), sorted(want), "templateGroups: every TEMPLATES entry and Mobility focus option, with its group");
  eq(sorted(fix), sorted(want), "tests/habits/fixtures/template-groups.json equals every template in TEMPLATES (regenerate: UPDATE_FIXTURES=1 node tests/habits/logic.test.js)");
  ok(Object.values(want).every((g) => ["Move", "Fuel", "Focus"].includes(g)) && Object.keys(want).length === 23, "23 templates, each in Move, Fuel or Focus");
}

console.log("Lifetime stats (Progress)");
{
  const T2 = "2026-12-09";                                   // a Wednesday
  const hs = [
    { id: "m", template: "steps", cadence: "daily", kind: "binary", start_date: "2026-11-30" },
    { id: "f", template: "water", cadence: "daily", kind: "binary", start_date: "2026-11-30" },
    { id: "x", template: "mobility_hips", cadence: "daily", kind: "binary", start_date: "2026-11-30", archived_on: "2026-12-03" },
    { id: "w", template: "read", cadence: "weekly", kind: "binary", start_date: "2026-11-30" },
    { id: "c", template: null, cadence: "daily", kind: "binary", start_date: "2026-12-01" }];
  const rv = hs.map((h) => ({ habit_id: h.id, effective_from: h.start_date, target: h.cadence === "weekly" ? 2 : 1, days: 127 }));
  const en = [
    ["m", "2026-11-30"], ["f", "2026-11-30"], ["x", "2026-11-30"], ["w", "2026-12-01"], ["w", "2026-12-03"],   // a perfect Monday; read twice: met
    ["m", "2026-12-01"], ["c", "2026-12-01"],                                                                   // 2 of 4 done
    ["m", "2026-12-07"], ["f", "2026-12-07"], ["c", "2026-12-07"],                                              // perfect (x archived)
    ["m", "2026-12-09"], ["f", "2026-12-09"]].map(([h, d]) => ({ habit_id: h, local_date: d, value: 1 }));        // today: c pending
  en.push({ habit_id: "f", local_date: "2026-12-02", value: 0, skipped: true });
  const all = L.lifetimeStats(hs, rv, en, [], null, T2);
  eq(all, { checks: 12, perfect: 2, weekMet: true, rounded: true }, "the whole history: 12 check-ins, 2 perfect days, a met week, a rounded week");
  const win = L.lifetimeStats(hs, rv, L.index(en), [], "2026-12-07", T2);
  eq(win, { checks: 5, perfect: 1, weekMet: false, rounded: false }, "from Monday 2026-12-07 (entries as an index): 5 check-ins, 1 perfect day, no met or rounded week yet");
  eq(L.combineLifetime({ before: "2026-12-07", checks: 7, perfect_days: 1, week_met: true, rounded_week: true }, win), all,
    "the database's part before the Monday plus the window equals the whole history");
  eq(L.combineLifetime(null, win), win, "no database part yet: the window alone");
  ok((() => { try { L.lifetimeStats(hs, rv, en, [], "2026-12-08", T2); return false; } catch (e) { return true; } })(), "a window that doesn't start on a Monday is refused");
}

console.log("Revision lookups (H3: indexed once per revisions array)");
{
  // the plain scan, as revisionAt was before the index
  const scan = (revs, id, d) => { let best = null; revs.forEach((r) => { if (r.habit_id === id && r.effective_from <= d && (!best || r.effective_from > best.effective_from)) best = r; }); return best; };
  const revs = [], ids = ["a", "b", "c"];
  let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let i = 0; i < 60; i++) revs.push({ habit_id: ids[rnd(3)], effective_from: L.addDays("2025-01-01", rnd(500)), target: i + 1, days: 127 });
  let same = true;
  for (let i = 0; i < 400 && same; i++) { const id = ids[rnd(3)], d = L.addDays("2024-12-01", rnd(600)); same = scan(revs, id, d) === L.revisionAt(revs, id, d); }
  ok(same, "400 random lookups give the same revision as a plain scan (equal dates: the first one in the array)");
  revs.push({ habit_id: "a", effective_from: "2027-01-01", target: 999, days: 127 });
  eq(L.revisionAt(revs, "a", "2027-02-01").target, 999, "a revision pushed onto the same array is found (the index is rebuilt)");
  eq(L.revisionAt(revs, "zz", "2027-02-01"), null, "a habit with no revisions: null");
  global.__habits = { stats: { dayStatus: 0, revisionAt: 0 } };
  L.dayStatus({ id: "a", cadence: "daily", start_date: "2025-01-01" }, revs, {}, "2026-06-01", "2026-06-02");
  const st = global.__habits.stats; delete global.__habits;
  ok(st.dayStatus === 1 && st.revisionAt === 1, "window.__habits.stats counts dayStatus and revisionAt calls when a test sets it (" + JSON.stringify(st) + ")");
}

console.log("The CSV export (H10)");
{
  eq(L.csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`, "a formula is defused and its quotes doubled");
  eq(["+1", "-2", "@a", "\tx", "\rx", "plain", "a,b", 'say "hi"', "", null, 5].map(L.csvCell),
    [`"'+1"`, `"'-2"`, `"'@a"`, `"'\tx"`, `"'\rx"`, `"plain"`, `"a,b"`, `"say ""hi"""`, `""`, `""`, `"5"`], "+ - @ tab and CR get an apostrophe; every field is quoted");
  const habits = [
    { id: "a", name: "Steps", template: "steps", kind: "amount", unit: "steps", cadence: "daily", start_date: "2026-12-01", archived_on: null },
    { id: "b", name: '=HYPERLINK("x")', template: null, kind: "binary", unit: null, cadence: "daily", start_date: "2026-12-01", archived_on: "2026-12-05" },
    { id: "w", name: "Gym", template: null, kind: "binary", unit: null, cadence: "weekly", start_date: "2026-12-01", archived_on: null }];
  const revisions = [{ habit_id: "a", effective_from: "2026-12-01", target: 8000, days: 127 }, { habit_id: "b", effective_from: "2026-12-01", target: 1, days: 31 }, { habit_id: "w", effective_from: "2026-11-30", target: 3, days: 127 }];
  const entries = [{ habit_id: "a", local_date: "2026-12-02", value: 9000, skipped: false }, { habit_id: "b", local_date: "2026-12-01", value: 1, skipped: false },
    { habit_id: "a", local_date: "2026-12-01", value: 4000, skipped: false }, { habit_id: "b", local_date: "2026-12-02", value: 0, skipped: true }, { habit_id: "w", local_date: "2026-12-03", value: 1, skipped: false }];
  const out = L.habitCsv({ habits, revisions, entries, pauses: [] }, { today: "2026-12-09", xpTotal: 1500,
    awards: [{ habit_id: "a", local_date: "2026-12-02", xp: 35 }, { habit_id: "gone", local_date: "2026-12-01", xp: 35 }], weeks: [{ week_start: "2026-11-30", bonus: 45, earned: true }, { week_start: "2026-12-07", bonus: 45, earned: false }],
    rewards: [{ kind: "weight", period: "2026-12-03", local_date: "2026-12-03", xp: 10 }, { kind: "profile", period: "once", local_date: null, xp: 0 }] });
  const lines = out.entries.split("\r\n");
  eq(lines[0], '"date","habit","category","kind","value","target","unit","status","skipped"', "habit-data header");
  eq(lines.slice(1, 6), [
    '"2026-12-01","Steps","Move","amount","4000","8000","steps","partial","false"',
    `"2026-12-01","'=HYPERLINK(""x"")","Own","binary","1","1","","done","false"`,
    '"2026-12-02","Steps","Move","amount","9000","8000","steps","done","false"',
    `"2026-12-02","'=HYPERLINK(""x"")","Own","binary","0","1","","skipped","true"`,
    '"2026-12-03","Gym","Own","binary","1","3","","session","false"'], "one row per check-in, by date then habit order, with status, target and unit");
  eq(lines.length, 7, "and a final CRLF");
  const hl = out.habits.split("\r\n");
  eq(hl.slice(0, 4), ['"habit","kind","unit","cadence","schedule","start_date","archived_on"', '"Steps","amount","steps","daily","Every day","2026-12-01",""',
    `"'=HYPERLINK(""x"")","binary","","daily","Weekdays","2026-12-01","2026-12-05"`, '"Gym","binary","","weekly","3 sessions a week","2026-12-01",""'], "habits file: one row per habit");
  eq(hl.slice(4), ["", '"XP total","1500"', '"date","xp","for"', '"2026-11-30","45","Weekly goal"', '"2026-12-01","35","A deleted habit"', '"2026-12-02","35","Steps"', '"2026-12-03","10","Weight logged"', ""],
    "then the XP total and one row per award, by date (an unearned week and a 0-XP reward are left out)");
  const none = L.habitCsv({ habits: [], revisions: [], entries: [], pauses: [] }, { today: "2026-12-09" });
  eq(none.habits, '"habit","kind","unit","cadence","schedule","start_date","archived_on"\r\n', "no habits and no XP ledger: just the header");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

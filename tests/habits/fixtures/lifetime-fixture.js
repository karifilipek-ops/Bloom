// The mixed 600-day Habits history for the lifetime-stats parity test (tests/habits/db.test.js): the database's part
// (habit_lifetime_stats before a Monday) plus logic.js lifetimeStats over the window from that Monday must equal
// lifetimeStats over the whole history. Deterministic (a fixed seed and a fixed today), plain data shaped like the
// database rows. Covers done / partial / missed / skipped daily days, an off-day schedule and a target change, weekly
// goals met and not met, paused weeks, a practice week, archived habits (daily and weekly), habits in Move, Fuel and
// Focus (a Mobility focus option too), a custom habit with no template, and a weekly goal whose week starts exactly on
// the window's first Monday.
"use strict";
const L = require("../../../assets/js/habits/logic.js");

const TODAY = "2026-12-16";                                     // a Wednesday
const HIST_FROM = L.weekStart(L.addDays(TODAY, -400));          // the page's window start (a Monday)
const START = L.addDays(TODAY, -600);

function build() {
  let seed = 20261216;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const id = (n) => "f1000000-0000-0000-0000-" + String(n).padStart(12, "0");
  const habits = [], revisions = [], entries = [], pauses = [];
  const H = (n, o) => { const h = Object.assign({ id: id(n), template: null, kind: "binary", cadence: "daily", archived_on: null, sort_order: n }, o); habits.push(h); return h; };
  const R = (h, from, target, days) => revisions.push({ habit_id: h.id, effective_from: from, target, days });
  const E = (h, d, value, skipped) => entries.push({ habit_id: h.id, local_date: d, value, skipped: !!skipped });

  // daily habits
  const steps = H(1, { name: "Steps", template: "steps", kind: "amount", unit: "steps", quick_add: 1000, start_date: START });
  R(steps, START, 8000, 127); R(steps, L.addDays(TODAY, -300), 10000, 127);
  const creatine = H(2, { name: "Take creatine", template: "creatine", start_date: START });
  R(creatine, START, 1, 127);
  const read = H(3, { name: "Read", template: "read", kind: "amount", unit: "pages", quick_add: 5, start_date: L.addDays(START, 3) });
  R(read, L.addDays(START, 3), 10, 127); R(read, L.addDays(TODAY, -420), 10, 31);     // weekdays only from then on
  const custom = H(4, { name: "Stretch", template: null, start_date: L.addDays(START, 10) });
  R(custom, L.addDays(START, 10), 1, 127);
  const hips = H(5, { name: "Mobility: hips", template: "mobility_hips", kind: "amount", unit: "min", quick_add: 5, start_date: L.addDays(START, 20), archived_on: L.addDays(TODAY, -380) });
  R(hips, L.addDays(START, 20), 10, 127);
  const water = H(6, { name: "Drink water", template: "water", kind: "amount", unit: "cups", quick_add: 1, start_date: L.addDays(TODAY, -200) });
  R(water, L.addDays(TODAY, -200), 8, 127);
  const unknown = H(7, { name: "Old thing", template: "retired_template", start_date: L.addDays(START, 40), archived_on: L.addDays(TODAY, -100) });
  R(unknown, L.addDays(START, 40), 1, 127);
  // weekly goals
  const train = H(8, { name: "Train", template: "train", cadence: "weekly", reminder_days: 127, start_date: L.addDays(L.weekStart(START), 9) });   // a Wednesday: a practice week
  R(train, L.weekStart(train.start_date), 3, 127); R(train, L.addDays(L.weekStart(TODAY), -280), 2, 127);
  const measure = H(9, { name: "Take body measurements", template: "measure", cadence: "weekly", reminder_days: 64, start_date: L.addDays(HIST_FROM, -35) });
  R(measure, measure.start_date, 1, 127);
  const cardio = H(10, { name: "Do cardio", template: "cardio", cadence: "weekly", reminder_days: 31, start_date: L.addDays(START, 50), archived_on: L.addDays(HIST_FROM, 30) });
  R(cardio, L.weekStart(cardio.start_date), 2, 127);

  for (let d = START; d <= TODAY; d = L.addDays(d, 1)) {
    const good = rnd() < 0.08;                                  // a day where every daily habit is done
    for (const h of habits) {
      if (d < h.start_date || (h.archived_on && d >= h.archived_on)) continue;
      const r = rnd();
      if (h.cadence === "weekly") {
        if (r < (h === train ? 0.45 : 0.3)) E(h, d, 1);
        continue;
      }
      const target = L.revisionAt(revisions, h.id, d).target;
      if (good || r < 0.55) E(h, d, h.kind === "amount" ? target + Math.floor(rnd() * 3) : 1);
      else if (r < 0.65 && h.kind === "amount") E(h, d, Math.max(1, Math.floor(target / 2)));          // partial
      else if (r < 0.72) E(h, d, 0, true);                                                             // skipped
      else if (r < 0.75) E(h, d, 0);                                                                   // an unchecked row
    }
  }
  // the weekly goal 'measure' has a session in the week starting exactly on the window's first Monday
  if (!entries.some((e) => e.habit_id === measure.id && e.local_date === HIST_FROM)) E(measure, HIST_FROM, 1);
  // paused weeks on both sides of the window start
  for (const ws of [L.addDays(HIST_FROM, -70), L.addDays(HIST_FROM, -7), L.addDays(HIST_FROM, 14), L.addDays(HIST_FROM, 91)]) pauses.push({ habit_id: train.id, week_start: ws });
  pauses.push({ habit_id: measure.id, week_start: HIST_FROM });
  return { today: TODAY, histFrom: HIST_FROM, habits, revisions, entries, pauses };
}

module.exports = { build, TODAY, HIST_FROM };

// In-memory stand-in for HabitData (and optionally HabitPush), for the demo page (/habits/demo/), the
// browser tests and the local demo server. Made-up data, kept only in this browser's storage. Follows the same rules as the database functions closely enough to
// drive the screens: owner/tester checks, no future logging, idempotent quick adds, version conflicts,
// edits from tomorrow / next Monday. NOT used by the real page (/habits/), which talks only to the database.
//
// Configure before it loads:
//   window.__HABITS_FAKE_CONF__ = { user: "tester" | "ordinary" | null, tz: "America/Los_Angeles", seed: true,
//                                   push: "connected" | "install" | "not_requested" | "denied" | null (null = real push.js) }
(function () {
  "use strict";
  var conf = Object.assign({ user: "tester", tz: "America/Los_Angeles", seed: true, push: "connected" }, window.__HABITS_FAKE_CONF__ || {});
  var KEY = "fake.habits.db";
  var L = null;                                    // logic.js loads after us; looked up lazily
  function logic() { return L || (L = window.HabitLogic); }
  var USERS = { tester: { id: "11111111-1111-4111-8111-111111111111", email: "tester@example.test" }, ordinary: { id: "22222222-2222-4222-8222-222222222222", email: "someone@example.test" } };
  var user = conf.user ? USERS[conf.user] : null;
  function uid() { return crypto.randomUUID(); }
  function load() { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { return null; } }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) {} }
  var db = load();
  function today() { return logic().todayIn(db.settings ? db.settings.time_zone : conf.tz); }
  function seed() {
    var t = logic().todayIn(conf.tz), A = logic().addDays, start = A(t, -40);
    var H = function (o) { return Object.assign({ id: uid(), user_id: user.id, archived_at: null, archived_on: null, reminder_enabled: false, reminder_time: null, reminder_days: null, reminder_paused: false, version: 1, unit: null, quick_add: null, start_date: start, sort_order: 0 }, o); };
    var walk = H({ name: "Steps", template: "steps", icon: "steps", color: "lavender", kind: "amount", unit: "steps", quick_add: 1000, cadence: "daily", reminder_enabled: true, reminder_time: "18:00:00", sort_order: 1 });
    var crea = H({ name: "Take creatine", template: "creatine", icon: "jar", color: "peach", kind: "binary", cadence: "daily", reminder_enabled: true, reminder_time: "09:00:00", sort_order: 2 });
    var mob = H({ name: "Mobility: hips", template: "mobility_hips", icon: "stretch", color: "sky", kind: "amount", unit: "min", quick_add: 5, cadence: "daily", reminder_enabled: true, reminder_time: "20:00:00", sort_order: 3 });
    var prot = H({ name: "Hit my protein goal", template: "protein_goal", icon: "plate", color: "mint", kind: "amount", unit: "g", quick_add: 25, cadence: "daily", sort_order: 4 });
    var weigh = H({ name: "Log my weight", template: "weigh_in", icon: "scale", color: "lavender", kind: "binary", cadence: "daily", reminder_enabled: true, reminder_time: "07:30:00", sort_order: 6 });
    var train = H({ name: "Train this week", template: "train", icon: "dumbbell", color: "sky", kind: "binary", cadence: "weekly", reminder_enabled: true, reminder_time: "17:30:00", reminder_days: 31, sort_order: 5 });
    var TGT = {}; TGT[walk.id] = 8000; TGT[mob.id] = 10; TGT[prot.id] = 168;
    var revs = [walk, crea, mob, prot, weigh].map(function (h) { return { habit_id: h.id, effective_from: start, target: TGT[h.id] || 1, days: 127 }; });
    revs.push({ habit_id: train.id, effective_from: logic().weekStart(start), target: 3, days: 127 });
    var entries = [];
    for (var i = 1; i <= 27; i++) {
      var d = A(t, -i);
      entries.push({ habit_id: prot.id, local_date: d, value: i % 6 === 0 ? 0 : i % 4 === 0 ? 125 : 172, skipped: i % 9 === 0, version: 1 });
      if (i % 3 !== 0) entries.push({ habit_id: walk.id, local_date: d, value: i % 5 === 0 ? 4800 : 9200, skipped: false, version: 1 });
      if (i % 2 === 1) entries.push({ habit_id: mob.id, local_date: d, value: i % 7 === 0 ? 5 : 10, skipped: false, version: 1 });
      if (i % 4 !== 1) entries.push({ habit_id: crea.id, local_date: d, value: 1, skipped: false, version: 1 });
      if (i % 2 === 0) entries.push({ habit_id: train.id, local_date: d, value: 1, skipped: false, version: 1 });
      if (i % 3 !== 2) entries.push({ habit_id: weigh.id, local_date: d, value: 1, skipped: false, version: 1 });
    }
    entries.push({ habit_id: prot.id, local_date: t, value: 168, skipped: false, version: 1 });
    entries.push({ habit_id: walk.id, local_date: t, value: 6000, skipped: false, version: 1 });
    var ws = logic().weekStart(t);
    if (ws !== t && !entries.some(function (e) { return e.habit_id === train.id && e.local_date === ws; })) entries.push({ habit_id: train.id, local_date: ws, value: 1, skipped: false, version: 1 });
    return { settings: { time_zone: conf.tz, reminders_paused: false, show_names: false }, habits: [walk, crea, mob, prot, weigh, train], revs: revs, entries: entries, pauses: [], receipts: {}, devices: {}, tests: 0 };
  }
  function ensure() {
    if (!db) db = conf.seed && user ? seed() : { settings: null, habits: [], revs: [], entries: [], pauses: [], receipts: {}, devices: {}, tests: 0 };
    if (!db.xp) {                                  // the XP ledger (like 20261220000700_habits_xp.sql): built once from the demo's history
      db.xp = { from: "1900-01-01", goal: null, awards: {}, weeks: {} }; db.seq = db.seq || 0;
      var t = db.settings ? today() : logic().todayIn(conf.tz), seen = {};
      db.entries.map(function (e) { return e.local_date; }).sort().forEach(function (d) { if (!seen[d] && d <= t) { seen[d] = 1; logic().xpSync(xs(), d, t, 0); } });
    }
    save();
  }
  // the ledger's view of the store, and a recalculation after a change (like the database's triggers)
  function xs() { return { habits: db.habits, revs: db.revs, entries: db.entries, pauses: db.pauses, xp: db.xp }; }
  function touch(e) { db.seq = (db.seq || 0) + 1; e.at = db.seq; }
  function sync(d) { if (db.xp && db.settings) logic().xpSync(xs(), d, today()); }
  function xpNow() { return db.xp && db.settings ? logic().xpState(xs(), today()) : null; }
  function withXp(o) { o.xp = xpNow(); return o; }
  function fail() { return window.__HABITS_FAKE_FAIL__; }
  function ok(v) { return new Promise(function (res, rej) { setTimeout(function () { if (fail()) { var e = new Error("Failed to fetch"); e.offline = true; rej(e); } else { save(); res(JSON.parse(JSON.stringify(v))); } }, 40); }); }
  function no(msg) { return new Promise(function (res, rej) { setTimeout(function () { rej(new Error(msg)); }, 30); }); }
  function tester() { return user && conf.user === "tester"; }
  function habit(id) { for (var i = 0; i < db.habits.length; i++) if (db.habits[i].id === id) return db.habits[i]; return null; }
  function entry(id, d) { for (var i = 0; i < db.entries.length; i++) if (db.entries[i].habit_id === id && db.entries[i].local_date === d) return db.entries[i]; return null; }
  function ej(id, d) { var e = entry(id, d); var o = e ? Object.assign({}, e) : { habit_id: id, local_date: d, value: 0, skipped: false, version: 0 }; delete o.at; return withXp(o); }
  function checkDate(h, d) {
    if (d > today()) return "future dates can't be logged yet";
    if (d < h.start_date) return "before this habit started";
    if (h.archived_on && d >= h.archived_on) return "habit is archived";
    return null;
  }
  function guard(id, d) { if (!tester()) return "habits unavailable"; var h = habit(id); if (!h) return "habit not found"; return d ? checkDate(h, d) : null; }

  var API = {
    auth: {
      enabled: function () { return true; }, known: function () { return true; },
      user: function () { return user ? { id: user.id } : null; }, email: function () { return user ? user.email : ""; },
      signInGoogle: function () { user = USERS.tester; conf.user = "tester"; document.dispatchEvent(new CustomEvent("bm:auth-change")); },
      emailCode: function () { return ok({}); }, verifyCode: function () { user = USERS.tester; conf.user = "tester"; setTimeout(function () { document.dispatchEvent(new CustomEvent("bm:auth-change")); }, 10); return ok({}); },
      signOut: function () { user = null; conf.user = null; return ok({}); }
    },
    me: function () { ensure(); if (!user) return ok({ signed_in: false, access: false, tester: false, mode: "testers" }); if (!tester()) return ok({ signed_in: true, access: false, tester: false, mode: "testers" }); return ok({ signed_in: true, access: true, tester: true, mode: "testers", settings: db.settings, today: db.settings ? today() : null,
      log_max: db.settings ? today() : null, tz_locked_until: null, push_enabled: true, rewards_enabled: true }); },   // the demo shows reminders (push on)
    saveSettings: function (tz, names, paused) { if (!tester()) return no("habits unavailable"); if (!logic().validTz(tz)) return no("invalid time zone"); db.settings = { time_zone: tz, show_names: !!names, reminders_paused: !!paused }; return API.me(); },
    load: function (since) { if (!tester()) return ok({ habits: [], revisions: [], entries: [], pauses: [] }); return ok({ habits: db.habits, revisions: db.revs, entries: db.entries.filter(function (e) { return e.local_date >= since; }), pauses: db.pauses }); },
    goals: function () { return ok({ calories: 2233, protein: 168 }); },   // the demo profile's saved goals
    character: function () { return ok({ id: "kiki", options: { hair: "brunette" } }); },
    create: function (p) {
      if (!tester()) return no("habits unavailable");
      if (p.request_id && db.receipts[p.request_id]) return ok(db.receipts[p.request_id]);
      var t = today(), weekly = p.cadence === "weekly";
      var h = { id: uid(), user_id: user.id, name: String(p.name).trim(), template: p.template || null, icon: p.icon || "check", color: p.color || "lavender", kind: weekly ? "binary" : p.kind, unit: p.kind === "amount" && !weekly ? p.unit : null,
        quick_add: p.kind === "amount" && !weekly ? +p.quick_add : null, cadence: weekly ? "weekly" : "daily", start_date: t, archived_at: null, archived_on: null, reminder_enabled: !!p.reminder_enabled,
        reminder_time: p.reminder_time ? p.reminder_time + ":00" : null, reminder_days: weekly ? (p.reminder_days || 127) : null, reminder_paused: false, version: 1, sort_order: db.habits.length + 1 };
      db.habits.push(h);
      db.revs.push({ habit_id: h.id, effective_from: weekly ? logic().weekStart(t) : t, target: weekly || p.kind === "amount" ? +p.target : 1, days: weekly ? 127 : +p.days || 127 });
      var r = { id: h.id, start_date: t }; if (p.request_id) db.receipts[p.request_id] = r; return ok(r);
    },
    update: function (id, p, version) {
      var g = guard(id); if (g) return no(g); var h = habit(id);
      if (version != null && version !== h.version) return no("habit changed elsewhere; reload");
      ["name", "icon", "color", "unit", "reminder_enabled", "reminder_paused", "reminder_days"].forEach(function (k) { if (p[k] != null) h[k] = p[k]; });
      if (p.quick_add != null) h.quick_add = +p.quick_add;
      if ("reminder_time" in p) h.reminder_time = p.reminder_time ? String(p.reminder_time).slice(0, 5) + ":00" : null;
      if (p.target != null || p.days != null) {
        var eff = logic().editEffective(h, today()), cur = logic().revisionAt(db.revs, id, eff);
        db.revs = db.revs.filter(function (r) { return !(r.habit_id === id && r.effective_from >= eff); });
        db.revs.push({ habit_id: id, effective_from: eff, target: p.target != null ? +p.target : cur.target, days: p.days != null ? +p.days : cur.days });
      }
      h.version++; if (p.target != null || p.days != null) sync(logic().editEffective(h, today()));
      return ok({ id: id, version: h.version });
    },
    archive: function (id) { var g = guard(id); if (g) return no(g); var h = habit(id); h.archived_at = new Date().toISOString(); h.archived_on = logic().addDays(today(), 1); h.reminder_enabled = false; h.version++; return ok({ id: id, archived_on: h.archived_on }); },
    unarchive: function (id) {
      if (!tester()) return no("habits unavailable"); var h = habit(id); if (!h) return no("habit not found");
      if (!h.archived_at || h.archived_on !== logic().addDays(today(), 1)) return no("can only undo today");
      if (db.habits.filter(function (x) { return !x.archived_at; }).length >= 30) return no("too many habits");
      h.archived_at = null; h.archived_on = null; h.reminder_enabled = false; h.version++; sync(today());
      return ok({ id: id, version: h.version, xp: xpNow() });
    },
    remove: function (id) {
      if (!tester()) return no("habits unavailable"); var h = habit(id); if (!h) return no("habit not found");
      var gone = function (x) { return x.habit_id !== id; }, dates = db.entries.filter(function (x) { return x.habit_id === id; }).map(function (x) { return x.local_date; });
      db.habits = db.habits.filter(function (x) { return x.id !== id; }); db.revs = db.revs.filter(gone); db.entries = db.entries.filter(gone); db.pauses = db.pauses.filter(gone);
      if (db.xp && db.xp.awards) Object.keys(db.xp.awards).forEach(function (k) { if (k.split("|")[0] === id) delete db.xp.awards[k]; });
      dates.forEach(function (d) { sync(d); });
      return ok({ id: id, deleted: true, xp: xpNow() });
    },
    setDone: function (id, d, done, version) {
      var g = guard(id, d); if (g) return no(g);
      var e = entry(id, d), want = done ? 1 : 0;
      if (e) {
        if (e.value === want) return ok(Object.assign(ej(id, d), { changed: false }));
        if (version != null && e.version !== version) return ok(Object.assign(ej(id, d), { conflict: true }));
        e.value = want; if (done) e.skipped = false; e.version++; touch(e);
      } else if (done) { db.entries.push({ habit_id: id, local_date: d, value: 1, skipped: false, version: 1 }); touch(entry(id, d)); }
      sync(d);
      return ok(Object.assign(ej(id, d), { changed: true }));
    },
    addAmount: function (id, d, delta, req) {
      var g = guard(id, d); if (g) return no(g);
      if (db.receipts[req]) return ok(Object.assign({}, db.receipts[req], { replayed: true }));
      var e = entry(id, d);
      if (e) { e.value = Math.max(0, e.value + delta); e.version++; } else db.entries.push({ habit_id: id, local_date: d, value: Math.max(0, delta), skipped: false, version: 1 });
      touch(entry(id, d)); sync(d);
      db.receipts[req] = ej(id, d);
      if (window.__HABITS_FAKE_LOSE_RESPONSE__) { window.__HABITS_FAKE_LOSE_RESPONSE__ = false; save(); var x = new Error("Failed to fetch"); x.offline = true; return new Promise(function (r, j) { setTimeout(function () { j(x); }, 40); }); }
      return ok(ej(id, d));
    },
    setAmount: function (id, d, v, version) {
      var g = guard(id, d); if (g) return no(g);
      var e = entry(id, d);
      if (e) { if (e.value === v) return ok(ej(id, d)); if (version != null && e.version !== version) return ok(Object.assign(ej(id, d), { conflict: true })); e.value = v; e.version++; }
      else db.entries.push({ habit_id: id, local_date: d, value: v, skipped: false, version: 1 });
      touch(entry(id, d)); sync(d);
      return ok(ej(id, d));
    },
    setSkip: function (id, d, skip) {
      var g = guard(id, d); if (g) return no(g); var h = habit(id);
      if (h.cadence !== "daily") return no("weekly goals use Pause this week");
      var e = entry(id, d), r = logic().revisionAt(db.revs, id, d);
      if (skip && e && e.value >= r.target) return no("already complete; undo it first");
      if (e) { e.skipped = skip; e.version++; } else db.entries.push({ habit_id: id, local_date: d, value: 0, skipped: skip, version: 1 });
      touch(entry(id, d)); sync(d);
      return ok(ej(id, d));
    },
    setWeekPause: function (id, w, paused) {
      var g = guard(id); if (g) return no(g);
      db.pauses = db.pauses.filter(function (p) { return !(p.habit_id === id && p.week_start === w); });
      if (paused) db.pauses.push({ habit_id: id, week_start: w });
      sync(w);
      return ok({ habit_id: id, week_start: w, paused: paused });
    },
    // Demo only: what saving on the other pages does (like the 20261220000800_habits_xp_rewards.sql triggers): log a weight, record a
    // measurement, create a profile, save a first calculator result. The real page never has these.
    demoReward: function (kind) {
      if (!tester()) return no("habits unavailable");
      ensure(); var t = today(), L = logic();
      if (kind === "weight" || kind === "measure") {
        if (L.xpRecent(xs(), t, t)) L.xpGrant(xs(), kind, kind === "measure" ? t.slice(0, 7) : t, t);
        db.habits.forEach(function (h) {                  // check off the linked habit for the day
          if (h.template !== L.REWARD_LINK[kind] || !L.activeOn(h, t)) return;
          var r = L.revisionAt(db.revs, h.id, t);
          if (h.cadence === "daily" && !(r && (r.days & L.dayBit(t)))) return;
          var e = entry(h.id, t);
          if (e && e.value >= 1) return;
          if (e) { e.value = 1; e.skipped = false; e.version++; } else db.entries.push({ habit_id: h.id, local_date: t, value: 1, skipped: false, version: 1 });
          touch(entry(h.id, t));
        });
        sync(t);
      } else L.xpGrant(xs(), kind, "once", null);
      return ok(withXp({ kind: kind }));
    },
    // XP (like habit_xp_state / habit_set_xp_goal)
    xp: function () { if (!tester()) return no("habits unavailable"); ensure(); return ok(xpNow()); },
    setXpGoal: function (id) {
      var g = guard(id); if (g) return no(g); var h = habit(id);
      if (h.cadence !== "weekly") return no("only a weekly goal can earn the weekly bonus");
      if (h.archived_at) return no("habit is archived");
      db.xp.goal = id; return ok(xpNow());
    },
    deviceStatus: function (inst) { if (!tester()) return no("habits unavailable"); var d = db.devices[inst]; return ok({ here: d ? (d.enabled ? "connected" : "disabled") : "none", disabled_reason: d && d.reason, elsewhere: 0 }); },
    deviceRegister: function (inst) { if (!tester()) return no("habits unavailable"); db.devices[inst] = { enabled: true }; return ok({ ok: true }); },
    deviceOff: function (inst) { if (db.devices[inst]) { db.devices[inst].enabled = false; db.devices[inst].reason = "turned_off"; } return ok({ ok: true }); },
    deviceForget: function (inst) { delete db.devices[inst]; return ok({ ok: true }); },
    sendTest: function () { db.tests++; if (db.tests > 5) return no("Too many test notifications. Wait a few minutes and try again."); return ok({ accepted: true }); }
  };
  window.__HABITS_BACKEND__ = API;
  window.__HABITS_FAKE__ = { db: function () { return db; }, reset: function () { localStorage.removeItem(KEY); db = null; }, setUser: function (u) { user = u ? USERS[u] : null; conf.user = u; } };

  // A push stand-in with a fixed state (null = use the real push.js against this fake backend)
  if (conf.push) {
    var st = { state: conf.push, elsewhere: 0, label: "iPhone", ios: true, standalone: conf.push !== "install" };
    window.__HABITS_PUSH__ = {
      installation: function () { return "cccccccc-0000-4000-8000-000000000001"; },
      registerWorker: function () { return Promise.resolve({}); },
      check: function (env, paused) { return Promise.resolve(Object.assign({}, st, { paused: !!paused })); },
      enable: function () { st = Object.assign({}, st, { state: "connected" }); return API.deviceRegister("cccccccc-0000-4000-8000-000000000001").then(function () { return st; }); },
      turnOff: function () { st = Object.assign({}, st, { state: "off_here" }); return Promise.resolve(st); },
      sendTest: function () { return API.sendTest(); },
      detach: function () { return Promise.resolve(); }, claimOwner: function () { return Promise.resolve(false); },
      last: function () { return st; }, isIOS: true, standalone: st.standalone, supported: function () { return true; }
    };
  }
  // the header account button, as auth.js would draw it for a signed-in user
  document.addEventListener("DOMContentLoaded", function () {
    if (!user) return;
    var a = document.createElement("div"); a.className = "bm-acct in";
    a.innerHTML = '<button type="button" class="bm-acct-btn" aria-label="Account menu">' + user.email[0].toUpperCase() + "</button>";
    document.body.appendChild(a);
    setTimeout(function () { document.dispatchEvent(new CustomEvent("bm:auth-ready")); }, 0);
  });
})();

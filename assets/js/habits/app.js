// Bodymath Habits: the screens. Rules live in logic.js, server calls in data.js, this device's
// reminder connection in push.js. Access is decided by the database (habit_config.mode, habit_me.access and RLS); this
// file only shows what the server returns, and never shows a change as saved before the server confirmed it.
(function () {
  "use strict";
  var L = window.HabitLogic, D = window.HabitData, P = window.HabitPush;
  var root = document.getElementById("habits");
  if (!root || !L || !D || !P) return;
  var ENV = window.BM_HABITS_ENV || null;
  // the new-habit draft, per account: "bm.habits.draft.<user id>" = {at, form}; older than 7 days is dropped
  var DRAFT = "bm.habits.draft", DRAFT_DAYS = 7;
  var BASE = window.BM_HABITS_DEMO ? "/habits/demo/" : "/habits/";   // the demo page keeps its links inside itself

  // ---------- state ----------
  var S = { userId: null, email: "", settings: null, today: null, tz: null, habits: [], revs: [], entries: [], pauses: [], ix: {},
    loaded: false, busy: {}, errors: {}, device: { state: "unknown", elsewhere: 0 }, test: null, form: null, formErrors: {}, edit: null,
    progressHabit: null, progressRange: 28, archiveAsk: false, gateMsg: "", otp: { step: "email", email: "" }, xp: null,
    q: {}, known: {}, mut: {}, xpSeq: 0, xpApplied: 0, xpStale: false,
    pushEnabled: false, logMax: null, tzLockedUntil: null, rewardsOn: true, tzEdit: false, delAsk: false,
    // H3: check-ins and paused weeks are loaded from histFrom (the Monday on or before today - 400); life is the
    // database's count of everything before it (habit_lifetime_stats); dataRev changes whenever the loaded data does
    histFrom: null, life: null, lifeKeep: null, dataRev: 0, memo: {}, lastLoad: 0 };
  // copy shown by the check-off queue and the midnight rollover
  var COPY_NOT_SAVED = "Not saved. Check your connection.";
  var COPY_BACK_ONLINE = "Back online. Tap Retry to save.";   // a row that failed for want of a connection, once it is back
  var COPY_NEW_DAY = "It\u2019s a new day. Here\u2019s today\u2019s list.";
  var COPY_NEW_DAY_ELSEWHERE = "It\u2019s a new day.";            // (Progress, a habit's page or another day: no list to point at)
  // a real second writer: which habit, and that the screen now shows the other device's change
  function conflictCopy(h) { return h ? "\u201C" + h.name + "\u201D was changed on another device. This shows that change." : "Changed on another device. This shows that change."; }
  var COPY_NOT_OPEN = "You changed time zone recently. You can check this day off in a few hours.";
  var COPY_OLDER = "Older days are in Progress.";

  // Push reminders: only when this environment can send them (ENV.pushReady) AND the database has them on
  // (habit_config.push_enabled, from habit_me). While off there is no reminder UI, route, service worker or device check.
  function pushOn() { return !!(ENV && ENV.pushReady && S.pushEnabled); }

  // ---------- helpers ----------
  function esc(t) { return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function put(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join("");
    return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
  }
  function q() { var p = new URLSearchParams(location.search); return { view: p.get("view"), habit: p.get("habit"), date: p.get("date"), step: p.get("step") }; }
  function nowHHMM() {
    var f = new Intl.DateTimeFormat("en-GB", { timeZone: S.tz || "UTC", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    return f.format(new Date());
  }
  function habitById(id) { for (var i = 0; i < S.habits.length; i++) if (S.habits[i].id === id) return S.habits[i]; return null; }
  function active() { return S.habits.filter(function (h) { return !h.archived_at; }); }
  function reindex() { S.ix = L.index(S.entries); S.dataRev++; }
  // the oldest day that can still be changed (the database refuses older ones: 'too far back')
  function editFrom() { return L.addDays(S.today, -400); }
  // the history window: a Monday, so no week is split between the database's part and the page's (null: the backend
  // has no lifetime counts, so everything is loaded, as on the demo page)
  function windowFrom() { return D.lifetime ? L.weekStart(editFrom()) : null; }
  // test-only counters (window.__habits.stats, set and reset by the tests)
  function counted(k) { var c = window.__habits && window.__habits.stats; if (c && typeof c === "object") c[k] = (c[k] || 0) + 1; }
  // one result per (data, day): the same render twice does no work the second time
  function memo(name, key, fn) {
    var full = S.dataRev + "|" + S.today + "|" + key, m = S.memo[name] || (S.memo[name] = {});
    if (m.rev !== S.dataRev + "|" + S.today) { S.memo[name] = m = { rev: S.dataRev + "|" + S.today, v: {} }; }
    if (!(full in m.v)) m.v[full] = fn();
    return m.v[full];
  }
  // a day that is open in the account's time zone but above the database's log_max (H4: for a while after a time zone
  // change): treated like a future day, with its own line
  function notOpen(d) { return !!(S.logMax && d && d > S.logMax && d <= S.today); }
  function putEntry(e) {
    if (!e || !e.habit_id) return;
    S.entries = S.entries.filter(function (x) { return !(x.habit_id === e.habit_id && x.local_date === e.local_date); });
    S.entries.push({ habit_id: e.habit_id, local_date: e.local_date, value: e.value, skipped: e.skipped, version: e.version });
    reindex();
  }
  function href(params) {
    var p = new URLSearchParams();
    Object.keys(params).forEach(function (k) { if (params[k] != null && params[k] !== "") p.set(k, params[k]); });
    var s = p.toString(); return BASE + (s ? "?" + s : "");
  }
  function go(params, replace) {
    var url = href(params);
    if (replace) history.replaceState(null, "", url); else history.pushState(null, "", url);
    S.test = null; S.archiveAsk = false; S.delAsk = false; S.archErr = ""; S.tzEdit = false;
    render(true);
  }
  var toastEl = null, toastT = 0;
  // toast(msg, action, label): an optional button (default "Retry") that runs action
  function toast(msg, retry, label) {
    if (!toastEl) { toastEl = document.createElement("div"); toastEl.className = "hb-toast"; toastEl.setAttribute("role", "status"); document.body.appendChild(toastEl); }
    toastEl.innerHTML = "<span>" + esc(msg) + "</span>" + (retry ? '<button type="button">' + esc(label || "Retry") + "</button>" : "");
    toastEl.hidden = false;
    if (retry) toastEl.querySelector("button").onclick = function () { toastEl.hidden = true; retry(); };
    clearTimeout(toastT); toastT = setTimeout(function () { toastEl.hidden = true; }, retry ? 9000 : 3800);
  }
  // What an error says to the person: assets/js/habits/errors.js (loaded before this file) never shows raw server or
  // auth text. ctx {tzKeep} on the paths that change the time zone and keep the old one when the change is refused.
  // Network or server trouble is also reported (habit_save / not_saved) for the ops alerts.
  function errCopy(e, ctx) {
    var f = window.__habits && window.__habits.errText;
    return typeof f === "function" ? f(e, ctx) : "Something went wrong. Try again.";
  }
  function errText(e, ctx) {
    if (e && !e.offline && navigator.onLine && (e.status === 0 || e.status === 408 || e.status >= 500)) window.BMReport && window.BMReport("habit_save", { stage: "not_saved", status: e.status });
    return errCopy(e, ctx);
  }
  // a check-off that didn't reach the server keeps the check-off queue's own line
  function rowErrText(e) { var t = errText(e); return t === errCopy({ status: 503 }) ? COPY_NOT_SAVED : t; }

  // ---------- icons (line icons in the reference style) ----------
  var I = {
    walk: '<path d="M13 4.5a1.5 1.5 0 1 1 0 .01M10 21l2-6 3 3v3M12 15l-1-5 3-2 2 3 3 1M11 10l-3 2v3"/>',
    dumbbell: '<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/>',
    stretch: '<path d="M12 4.5a1.5 1.5 0 1 1 0 .01M5 9h14M12 9v5M12 14l-4 6M12 14l4 6"/>',
    jar: '<path d="M8 3h8v3H8zM7 6h10l1 3v10a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V9zM9 12h6M9 15h6"/>',
    plate: '<path d="M7 3v7a2 2 0 0 0 2 2M11 3v7a2 2 0 0 1-2 2v9M9 3v6M17 3c-2 2-2 6 0 8v10"/>',
    apple: '<path d="M12 7c-2-2-6-1.5-6 3.5S9 21 12 19c3 2 6-3.5 6-8.5S14 5 12 7zM12 7c0-2 1-3.5 3-4"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0"/>',
    cal: '<path d="M4.5 6.5h15v13h-15zM4.5 10.5h15M8.5 4v4M15.5 4v4"/>',
    chart: '<path d="M5 20h14M8 17v-5M12 17V8M16 17v-3"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    phone: '<path d="M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2"/>',
    back: '<path d="M14.5 5.5L8 12l6.5 6.5"/>',
    next: '<path d="M9.5 5.5L16 12l-6.5 6.5"/>',
    share: '<path d="M12 15V4M8 7.5l4-4 4 4M6 11v9h12v-9"/>',
    home: '<path d="M4 11l8-6.5 8 6.5M6.5 9.5V20h11V9.5"/>',
    x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    steps: '<path d="M8 3c1.7 0 2.5 1.8 2.5 4S9.5 11 8 11 5.5 9.2 5.5 7 6.3 3 8 3zM6 13.5h4V15a2 2 0 0 1-4 0zM16 8c1.7 0 2.5 1.8 2.5 4S17.5 16 16 16s-2.5-1.8-2.5-4S14.3 8 16 8zM14 18.5h4V20a2 2 0 0 1-4 0z"/>',
    heart: '<path d="M12 20s-7-4.4-8.5-9C2.4 7.6 4.6 5 7.5 5c1.9 0 3.4 1.1 4.5 2.6C13.1 6.1 14.6 5 16.5 5c2.9 0 5.1 2.6 4 6-1.5 4.6-8.5 9-8.5 9zM6 12h3l1.5-2.5 2.5 5 1.5-2.5H18"/>',
    flame: '<path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-4 2.5-5 .3 1.8 1 2.8 2 3.2C11 9 11 6 12 3z"/>',
    leaf: '<path d="M5 19c0-8 5-13 14-14-1 9-6 14-14 14zM5 19l7-7"/>',
    drop: '<path d="M12 3.5c3 4 6 7.2 6 10.5a6 6 0 0 1-12 0c0-3.3 3-6.5 6-10.5z"/>',
    pot: '<path d="M4.5 10h15v6a4 4 0 0 1-4 4h-7a4 4 0 0 1-4-4zM2.5 10h19M9 7c0-1 1-1.5 1-2.5M13.5 7c0-1 1-1.5 1-2.5"/>',
    book: '<path d="M4 5.5C6.5 4.5 9.5 4.5 12 6c2.5-1.5 5.5-1.5 8-.5v13c-2.5-1-5.5-1-8 .5-2.5-1.5-5.5-1.5-8-.5zM12 6v13"/>',
    moon: '<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z"/>',
    pen: '<path d="M4 20l1-4L16 5l3 3L8 19zM14 7l3 3"/>',
    star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.9z"/>'
  };
  // Habit icons: solid silhouettes, no extra detail (the Bodymath icon study). UI icons stay as outlines.
  var F = {
    steps: '<rect x="5" y="11" width="4.2" height="8.5" rx="2.1"/><rect x="14.3" y="4.5" width="4.2" height="8.5" rx="2.1"/>',
    walk: '<circle cx="13.5" cy="4.5" r="2.2"/><path d="M11 8h3.2l2.9 3.8 2.6 1-1 2.1-3.4-1.4-1-1.3-.9 3.2 2.8 3V21h-2.5v-2.4l-3-3L8.9 21H6.3l2.8-7.6.6-2.3L8 12.5V15H5.6v-3.7z"/>',
    dumbbell: '<rect x="1.8" y="9" width="2.6" height="6" rx="1.1"/><rect x="5" y="6" width="3.4" height="12" rx="1.3"/><rect x="8" y="10.7" width="8" height="2.6"/><rect x="15.6" y="6" width="3.4" height="12" rx="1.3"/><rect x="19.6" y="9" width="2.6" height="6" rx="1.1"/>',
    heart: '<path d="M12 20.6S3.5 15.7 3.5 9.6A4.8 4.8 0 0 1 12 6.6a4.8 4.8 0 0 1 8.5 3c0 6.1-8.5 11-8.5 11z"/>',
    stretch: '<circle cx="12" cy="4.6" r="2.2"/><rect x="4" y="8.6" width="16" height="2.6" rx="1.3"/><rect x="10.7" y="10" width="2.6" height="5"/><path d="M10.4 14h3.2l5 6.6h-3.3L12 16.7l-3.3 3.9H5.4z"/>',
    flame: '<path d="M12 2.5c1.2 3.6 6 6 6 11.2a6 6 0 0 1-12 0c0-2.9 1.7-4.6 2.9-5.8.3 2 1 3.2 2.2 3.7C10.4 8.6 10.6 5.6 12 2.5z"/>',
    plate: '<path d="M3.2 9.5h17.6a8.8 8.8 0 0 1-17.6 0z"/>',
    leaf: '<path d="M4 20.2C4 11 9.6 5 20.2 4 19.2 14.6 13.3 20.2 4 20.2z"/>',
    drop: '<path d="M12 2.8c3.4 4.4 6.8 8 6.8 11.7a6.8 6.8 0 0 1-13.6 0C5.2 10.8 8.6 7.2 12 2.8z"/>',
    apple: '<path d="M12 7.6c-2.3-1.6-7-1.2-7 4.2s3.6 9.8 7 8c3.4 1.8 7-2.6 7-8s-4.7-5.8-7-4.2z"/><path d="M12.4 6.6c0-2.4 1.6-4 4-4.2-.2 2.4-1.7 4-4 4.2z"/>',
    jar: '<rect x="6" y="3" width="12" height="2.6" rx="1.3"/><rect x="6.5" y="7" width="11" height="14" rx="2"/>',
    pot: '<rect x="10" y="4.5" width="4" height="2.2" rx="1.1"/><rect x="2" y="8" width="20" height="2.4" rx="1.2"/><path d="M4 11.4h16v4.1a4.5 4.5 0 0 1-4.5 4.5h-7A4.5 4.5 0 0 1 4 15.5z"/>',
    book: '<path d="M2.8 5c3.2-.7 6.2 0 8.2 1.6V20.3c-2.1-1.5-5-2-8.2-1.4z"/><path d="M21.2 5c-3.2-.7-6.2 0-8.2 1.6V20.3c2.1-1.5 5-2 8.2-1.4z"/>',
    moon: '<path d="M20.4 15.4A8.6 8.6 0 1 1 8.6 3.6a7 7 0 0 0 11.8 11.8z"/>',
    pen: '<path d="M3.6 20.4l1.2-4.7L14.9 5.6l3.5 3.5L8.3 19.2z"/><path d="M16.3 4.2l1.3-1.3a1.5 1.5 0 0 1 2.1 0l1.4 1.4a1.5 1.5 0 0 1 0 2.1l-1.3 1.3z"/>',
    phone: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.6"/>',
    star: '<path d="M12 2.8l2.8 5.7 6.3.9-4.6 4.4 1.1 6.2L12 17l-5.6 3 1.1-6.2-4.6-4.4 6.3-.9z"/>',
    check: '<path d="M3.8 12.7l2.3-2.3 3.9 3.9 7.9-7.9 2.3 2.3L10 18.9z"/>',
    scale: '<path fill-rule="evenodd" d="M7.6 3.5h8.8a4 4 0 0 1 4 4v9a4 4 0 0 1-4 4H7.6a4 4 0 0 1-4-4v-9a4 4 0 0 1 4-4zM8.8 7v3.2h6.4V7z"/>',
    tape: '<path fill-rule="evenodd" d="M10 3.5a7.5 7.5 0 1 1 0 15 7.5 7.5 0 0 1 0-15zm0 5.2a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6z"/><rect x="10" y="15.9" width="11.5" height="2.6" rx="1"/>'
  };
  function hicon(n, size) { return '<svg width="' + (size || 24) + '" height="' + (size || 24) + '" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' + (F[n] || F.check) + "</svg>"; }
  function icon(n, size) { return '<svg width="' + (size || 24) + '" height="' + (size || 24) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (I[n] || I.check) + "</svg>"; }
  var ICONS = ["steps", "walk", "dumbbell", "heart", "stretch", "flame", "plate", "leaf", "drop", "apple", "jar", "pot", "book", "moon", "pen", "phone", "scale", "tape", "star", "check"];
  function fmtN(n) { return Number(n || 0).toLocaleString("en-US"); }   // 8000 -> 8,000
  // one color per category: Move, Fuel, Focus (habits you make yourself: neutral)
  function catClass(g) { return "cat-" + (g === "Move" || g === "Fuel" || g === "Focus" ? g.toLowerCase() : "own"); }
  function hIcon(h) { return '<span class="hb-ic ' + catClass(groupOf(h)) + '">' + hicon(h.icon) + "</span>"; }

  // ---------- describing a habit ----------
  function revNow(h, date) { return L.revisionAt(S.revs, h.id, date || S.today) || L.revisionAt(S.revs, h.id, h.start_date) || { target: 1, days: 127 }; }
  function scheduleText(h, date) {
    var r = revNow(h, date);
    if (h.cadence === "weekly") return r.target + (r.target === 1 ? " session" : " sessions") + " a week";
    return L.daysLabel(r.days);
  }
  function metaText(h, date) {
    var r = revNow(h, date), parts = [];
    if (h.kind === "amount") parts.push(fmtN(r.target) + " " + h.unit); else parts.push(scheduleText(h, date));
    if (h.template === "calorie_target" && S.goals && S.goals.calories) parts.unshift(fmtN(S.goals.calories) + " cal");
    if (pushOn() && h.reminder_enabled && h.reminder_time) parts.push(L.timeLabel(h.reminder_time) + (h.reminder_paused ? " (paused)" : ""));
    return parts.join(" · ");
  }

  // ---------- shell ----------
  var VIEWS = { today: "Today", progress: "Progress", reminders: "Reminders" };
  function navLinks(cur, cls) {
    return [["today", "cal"], ["progress", "chart"]].concat(pushOn() ? [["reminders", "bell"]] : []).map(function (v) {
      return '<a href="' + href({ view: v[0] === "today" ? null : v[0] }) + '" data-nav="' + v[0] + '"' + (cur === v[0] ? ' aria-current="page"' : "") + ">" + icon(v[1], 22) + "<span>" + VIEWS[v[0]] + "</span></a>";
    }).join("");
  }
  function shell(view, main, aside) {
    var cur = view === "habit" || view === "new" || view === "edit" || view === "setup" ? (view === "setup" ? "reminders" : "today") : view;
    if (S.member && window.BMMembers) window.BMMembers.shell(window.BMAuth, { tab: "habits", back: view === "today" || view === "progress" ? null : href({}) });
    if (S.member && (view === "today" || view === "progress")) {       // mockup 30: Habits, + ADD, Today | Progress
      main = '<div class="mb-titlerow mb-hbtop"><h1 class="mb-title">Habits</h1><a class="mb-addbtn" href="' + href({ view: "new" }) + '" data-nav="new">+ Add</a></div>' +
        '<nav class="mb-seg mb-hbseg" aria-label="Habits"><a href="' + href({}) + '" data-nav="today"' + (view === "today" ? ' aria-current="page"' : "") + ">Today</a>" +
        '<a href="' + href({ view: "progress" }) + '" data-nav="progress"' + (view === "progress" ? ' aria-current="page"' : "") + ">Progress</a></nav>" + main;
    }
    document.body.classList.toggle("hb-form-view", view === "new" || view === "edit");
    root.classList.remove("hb-gated");
    root.classList.toggle("hb-wide-off", !aside);
    root.innerHTML =
      '<div class="hb-side"><p class="hb-eyebrow">My Bodymath</p><p class="hb-h2">Habit tracker</p>' +
      '<nav class="hb-sidenav" aria-label="Habits">' + navLinks(cur) + "</nav>" +
      '<a class="hb-btn2 wide" href="' + href({ view: "new" }) + '" data-nav="new">' + icon("plus", 20) + " New habit</a>" +
      '<p class="hb-motto"><svg width="44" height="22" viewBox="0 0 11 6" shape-rendering="crispEdges" aria-hidden="true"><path fill="#C9C2E2" d="M0 4h1v2H0zM2 3h1v3H2zM8 3h1v3H8zM10 4h1v2h-1z"/><path fill="#9892BA" d="M4 1h1v5H4zM6 2h1v4H6z"/><path fill="#64577F" d="M5 0h1v6H5z"/></svg>Show up.<br>Check in.<br>Keep going.</p></div>' +
      '<main class="hb-main" id="hb-main" tabindex="-1">' + main + "</main>" +
      (aside ? '<aside class="hb-aside" aria-label="This week">' + aside + "</aside>" : "") +
      '<nav class="hb-tabs" aria-label="Habits">' + navLinks(cur) + "</nav>";
  }

  // ---------- gates ----------
  function gate(html) {
    // signed out, not set up, or not on the Habits list: no member tab bar here (the page's own header shows)
    if (window.BMMembers && !(S.member && S.loaded)) { var Mm = window.BMMembers; if (D.auth.user && !D.auth.user()) Mm.unshell(); else if (Mm.holding()) Mm.unshell(); }
    document.body.classList.remove("hb-form-view"); root.classList.add("hb-wide-off", "hb-gated"); root.innerHTML = '<main class="hb-main hb-gate" id="hb-main" tabindex="-1">' + html + "</main>"; }
  // copy (H7): who may use Habits right now comes from the database's mode (habit_status signed out, habit_me signed in)
  var COPY_UNAVAILABLE = "Habits isn\u2019t available right now.";
  var COPY_SIGNIN = "Sign in to track your habits. It\u2019s free.";
  var COPY_SIGNIN_TESTERS = "Habits is open to a small group of testers right now. Sign in if you\u2019re one of them.";
  var COPY_NO_ACCESS_TESTERS = "Habits isn\u2019t on for this account yet. It\u2019s open to a small group of testers right now.";
  var COPY_SIGNIN_STANDALONE = "Your Home Screen app has its own sign-in. We\u2019ll email you a 6-digit code.";   // H8: the installed app
  function renderUnavailable() {
    gate('<p class="hb-eyebrow">Bodymath Habits</p><h1 class="hb-h1">Not available.</h1><p class="hb-sub">' + esc(COPY_UNAVAILABLE) + '</p><a class="hb-btn2" href="/">See the calculators</a>');
  }
  function renderSignIn() {
    var o = S.otp;
    var codeForm = o.step === "email"
      ? '<form class="hb-field" data-form="otp-email"><label for="hb-otp-email">Email</label><input class="hb-input" id="hb-otp-email" type="email" autocomplete="email" required value="' + esc(o.email) + '"><button class="hb-btn2 wide" type="submit">Email me a sign-in code</button></form>'
      : '<form class="hb-field" data-form="otp-code"><p class="hb-help" style="margin:0 0 8px">Check your email (' + esc(o.email) + '). Tap the <b>Sign in</b> link in it, in this browser. If the email has a code instead, enter it here.</p><label for="hb-otp-code">Code from the email</label><input class="hb-input" id="hb-otp-code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,8}" required><button class="hb-btn wide" type="submit">Sign in</button><button class="hb-link" type="button" data-act="otp-restart">Use a different email</button></form>';
    gate('<p class="hb-eyebrow">Bodymath Habits</p><h1 class="hb-h1">Habits.</h1>' +
      '<p class="hb-sub">' + esc(S.mode === "testers" ? COPY_SIGNIN_TESTERS : COPY_SIGNIN) + '</p>' +
      (S.gateMsg ? '<p class="hb-fielderr" role="alert">' + esc(S.gateMsg) + "</p>" : "") +
      '<div class="hb-card">' + (P.standalone ? "" : '<button type="button" class="hb-btn wide" data-act="google">Continue with Google</button><p class="hb-help hb-center">or</p>') + codeForm +
      (P.standalone ? '<p class="hb-help">' + esc(COPY_SIGNIN_STANDALONE) + "</p>" : "") + "</div>");
  }
  function renderNoAccess() {
    gate('<p class="hb-eyebrow">Bodymath Habits</p><h1 class="hb-h1">No access.</h1>' +
      '<p class="hb-sub">' + esc(COPY_NO_ACCESS_TESTERS) + '</p>' +
      (S.email ? '<p class="hb-small">Signed in as ' + esc(S.email) + "</p>" : "") +
      '<button type="button" class="hb-btn2" data-act="signout">Sign out</button>');
  }
  function renderError() {
    gate('<h1 class="hb-h1">Couldn&rsquo;t load.</h1><p class="hb-sub">' + esc(S.gateMsg || "Check your connection and try again.") + '</p><button type="button" class="hb-btn" data-act="reload">Retry</button>');
  }

  // ---------- reminder status chip / device line ----------
  function anyReminders() { return active().some(function (h) { return h.reminder_enabled; }); }
  function reminderChip() {
    var st = S.device.state;
    if (!pushOn() || !anyReminders()) return "";
    if (S.settings && S.settings.reminders_paused) return '<a class="hb-chip off" href="' + href({ view: "reminders" }) + '">' + icon("bell", 16) + " Reminders paused</a>";
    if (st === "connected") return '<span class="hb-chip ok">' + icon("bell", 16) + " Reminders on</span>";
    if (st === "unknown") return "";
    return '<a class="hb-chip todo" href="' + href({ view: st === "install" || st === "not_requested" ? "setup" : "reminders" }) + '">' + icon("bell", 16) + " Finish reminder setup</a>";
  }
  function deviceLine() {
    var d = S.device;
    if (d.state === "connected") return '<p class="hb-status ok">' + icon("check", 16) + " This " + esc(d.label || "device") + " · connected</p>";
    if (d.state === "unknown") return '<p class="hb-status">Checking this device&hellip;</p>';
    return '<p class="hb-status todo">This device isn&rsquo;t set up for reminders yet' + (d.elsewhere ? " (connected on " + d.elsewhere + " other device" + (d.elsewhere > 1 ? "s" : "") + ")" : "") + ".</p>";
  }

  // ---------- Today ----------
  function rowControls(h, s, date) {
    var k = h.id + "|" + date, busy = S.busy[k] ? " hb-busy" : "", future = date > S.today, label = L.relDay(date, S.today).toLowerCase(), shut = notOpen(date) ? ' aria-disabled="true"' : "";
    var e = L.entryOf(S.ix, h.id, date);
    if (h.kind === "binary") {
      var on = s.status === "done";
      return '<div class="hb-ctrl' + busy + '"><button type="button" class="hb-check" data-act="done" data-h="' + h.id + '" data-d="' + date + '" aria-pressed="' + on + '"' + shut +
        (future ? ' disabled aria-label="' + esc(h.name) + ': can&rsquo;t be completed early"' : ' aria-label="' + (on ? "Undo " + esc(h.name) + " for " + label : "Mark " + esc(h.name) + " done for " + label) + '"') + ">" +
        (on ? icon("check", 24) : "") + "</button></div>";
    }
    return '<div class="hb-ctrl' + busy + '"><button type="button" class="hb-plus" data-act="add" data-h="' + h.id + '" data-d="' + date + '"' + shut +
      (future ? " disabled" : "") + ' aria-label="+' + fmtN(h.quick_add) + " " + esc(h.unit) + (future ? ", can&rsquo;t log early" : ", add to " + esc(h.name)) + '">+' + fmtN(h.quick_add) + "</button></div>";   // the name starts with what it shows (WCAG 2.5.3)
  }
  function row(h, s, date) {
    var k = h.id + "|" + date, err = S.errors[k], future = date > S.today, r = revNow(h, date), e = L.entryOf(S.ix, h.id, date);
    var cls = s.status === "done" ? "done" : s.status === "skipped" ? "skipped" : "";
    var meta = metaText(h, date);
    if (s.status === "done" && h.kind === "binary") meta = date === S.today ? "Done today" : "Done";
    if (s.status === "skipped") meta = "Skipped" + (date === S.today ? " today" : "") + " · not counted";
    if (s.status === "missed") meta = "Not done · " + meta;
    if (s.status === "partial") meta = "Partly done · " + meta;
    var html = '<li class="hb-row ' + cls + '" data-row="' + k + '"' + (S.busy[k] ? ' aria-busy="true"' : "") + ">" + hIcon(h) +
      '<div class="hb-title"><button type="button" class="hb-name" data-act="open" data-h="' + h.id + '" data-d="' + date + '">' + esc(h.name) + '</button><span class="hb-meta">' + esc(meta) + "</span></div>" +
      (s.status === "skipped" ? "<span></span>" : rowControls(h, s, date));
    if (h.kind === "amount" && s.status !== "skipped") {
      var v = s.value || 0, pct = Math.min(100, Math.round(v / r.target * 100));
      html += '<div class="hb-amt"><span><b>' + fmtN(v) + "</b> / " + fmtN(r.target) + " " + esc(h.unit) + '</span><span class="hb-bar" role="progressbar" aria-label="' + esc(h.name) + ' progress" aria-valuemin="0" aria-valuemax="' + r.target + '" aria-valuenow="' + Math.min(v, r.target) + '" aria-valuetext="' + fmtN(v) + " of " + fmtN(r.target) + " " + esc(h.unit) + '"><i style="width:' + pct + '%"></i></span></div>';
    }
    var acts = [];
    if (!future) {
      if (h.kind === "binary" && s.status === "done") acts.push('<button type="button" class="hb-link" data-act="undo" data-h="' + h.id + '" data-d="' + date + '">Undo</button>');
      if (h.kind === "amount" && s.status !== "skipped") acts.push(S.q[k] && S.q[k].inflight
        ? '<button type="button" class="hb-link" data-act="editamt" data-h="' + h.id + '" data-d="' + date + '" aria-disabled="true">Saving&hellip;</button>'
        : '<button type="button" class="hb-link" data-act="editamt" data-h="' + h.id + '" data-d="' + date + '">Edit amount</button>');
      if (S.rowSkip && h.cadence === "daily" && (s.status === "pending" || s.status === "missed" || s.status === "partial")) acts.push('<button type="button" class="hb-link" data-act="skip" data-h="' + h.id + '" data-d="' + date + '">Skip ' + (date === S.today ? "today" : "this day") + "</button>");
      if (s.status === "skipped") acts.push('<button type="button" class="hb-link" data-act="unskip" data-h="' + h.id + '" data-d="' + date + '">Unskip</button>');
    }
    if (acts.length) html += '<div class="hb-rowact">' + acts.join("") + "</div>";
    if (S.editAmt === k) {
      html += '<form class="hb-amtedit" data-form="amount" data-h="' + h.id + '" data-d="' + date + '"><label class="hb-sr" for="hb-amt-' + h.id + '">Amount in ' + esc(h.unit) + '</label>' +
        '<input class="hb-input" id="hb-amt-' + h.id + '" inputmode="numeric" pattern="[0-9]*" value="' + (e ? e.value : 0) + '"><button class="hb-btn2" type="submit">Save</button><button class="hb-link" type="button" data-act="editamt-cancel">Cancel</button></form>';
    }
    if (err) html += '<p class="hb-err" role="alert">' + esc(err.msg) + ' <button type="button" class="hb-link" data-act="retry" data-k="' + k + '">Retry</button></p>';
    return html + "</li>";
  }
  function weeklyCard(h, date, compact) {
    var ws = L.weekStart(date), w = L.weekStatus(h, S.revs, S.ix, S.pauses, ws, S.today), k = h.id + "|" + date;
    var e = L.entryOf(S.ix, h.id, date), loggedOn = !!(e && e.value >= 1), future = date > S.today;
    var boxes = ""; for (var i = 1; i <= Math.max(w.target, 1); i++) boxes += '<span class="' + (i <= w.sessions ? "on" : "") + '" aria-hidden="true">' + (i <= w.sessions ? icon("check", 20) : i) + "</span>";
    var dayWord = date === S.today ? "today" : L.relDay(date, S.today).toLowerCase();
    var btn = future
      ? '<button type="button" class="hb-btn2 wide" disabled>You can log this on the day</button>'
      : w.paused ? '<p class="hb-small">Paused this week. It won&rsquo;t count either way.</p>'
      : loggedOn ? '<button type="button" class="hb-btn2 wide' + (S.busy[k] ? " hb-busy" : "") + '" data-act="session" data-h="' + h.id + '" data-d="' + date + '" data-on="0" aria-label="Logged ' + esc(dayWord) + '. Undo">' + icon("check", 18) + " Logged " + esc(dayWord) + " · Undo</button>"
      : '<button type="button" class="hb-btn wide' + (S.busy[k] ? " hb-busy" : "") + '" data-act="session" data-h="' + h.id + '" data-d="' + date + '" data-on="1">Log a session ' + esc(dayWord) + "</button>";
    var err = S.errors[k];
    var wid = "wk-" + (compact ? "a-" : "") + h.id;
    return '<section class="hb-card" aria-labelledby="' + wid + '"><p class="hb-eyebrow">Weekly goal</p>' +
      '<h3 id="' + wid + '"><button type="button" data-act="open" data-h="' + h.id + '" data-d="' + date + '">' + esc(h.name) + "</button></h3>" +
      '<p class="hb-small" style="margin:6px 0 0"><b style="color:var(--hb-text)">' + w.sessions + " of " + w.target + "</b> sessions logged" + (date < S.today && ws !== L.weekStart(S.today) ? " that week" : "") + "</p>" +
      (w.practice ? '<span class="hb-practice">Practice week: doesn&rsquo;t count toward your rate</span>' : "") +
      xpTag(h, ws) +
      '<div class="hb-sessions">' + boxes + "</div>" +
      '<p class="hb-small" style="margin:0 0 12px">Monday – Sunday<br>One check-in per day counts.</p>' + btn +
      (err ? '<p class="hb-err" role="alert">' + esc(err.msg) + ' <button type="button" class="hb-link" data-act="retry" data-k="' + k + '">Retry</button></p>' : "") +
      (!future && !compact ? '<p style="margin:8px 0 0"><button type="button" class="hb-link" data-act="weekpause" data-h="' + h.id + '" data-w="' + ws + '" data-on="' + (w.paused ? 0 : 1) + '">' + (w.paused ? "Resume this week" : "Pause this week") + "</button></p>" : "") +
      "</section>";
  }
  // this week's weekly XP bonus: on the goal that earns it, and a way to pick another weekly goal
  function xpTag(h, ws) {
    var w = S.xp && S.xp.week;
    if (!w || ws !== w.start || h.archived_at) return "";
    if (w.goal === h.id) return '<p class="hb-xptag' + (w.earned ? " on" : "") + '">' + icon("star", 16) + (w.earned ? " Weekly bonus earned · +" + w.bonus + " XP" : " Weekly XP goal · +" + w.bonus + " XP at " + w.target + " of " + w.target) + "</p>";
    return '<p style="margin:8px 0 0"><button type="button" class="hb-link" data-act="xpgoal" data-h="' + h.id + '">Make this my weekly XP goal</button></p>';
  }
  function nextReminderCard() {
    var n = L.nextReminder(active(), S.revs, S.ix, S.pauses, S.today, nowHHMM());
    var paused = S.settings && S.settings.reminders_paused;
    return '<section class="hb-card"><span class="hb-ic lavender">' + icon("bell") + '</span><p class="hb-eyebrow" style="margin-top:14px">Next reminder</p>' +
      (paused ? '<p class="hb-h2">Paused</p>' : n ? '<p class="hb-h2">' + esc(L.timeLabel(n.time)) + '</p><p class="hb-small" style="margin:4px 0 0">' + esc(n.habit.name) + "</p>" : '<p class="hb-small">Nothing else today.</p>') +
      '<div style="margin-top:10px">' + deviceLine() + "</div>" +
      '<a class="hb-link" href="' + href({ view: "reminders" }) + '" style="display:inline-flex;align-items:center;padding:0">Manage reminders ' + icon("next", 16) + "</a></section>" +
      '<p class="hb-small" style="margin:16px 4px 0">All habits are logged manually.<br>No health-data connection required.</p>';
  }
  function renderToday() {
    var p = q(), date = L.isDate(p.date || "") ? p.date : S.today;
    var sum = L.daySummary(active(), S.revs, S.ix, date, S.today);
    var isToday = date === S.today, past = date < S.today, rel = L.relDay(date, S.today);
    var pending = sum.daily.filter(function (x) { return x.s.status === "pending" || x.s.status === "future"; });
    var notDone = sum.daily.filter(function (x) { return x.s.status === "missed" || x.s.status === "partial"; });
    var done = sum.daily.filter(function (x) { return x.s.status === "done"; });
    var skipped = sum.daily.filter(function (x) { return x.s.status === "skipped"; });
    var ws = L.weekStart(date), strip = "";
    for (var i = 0; i < 7; i++) {
      var d = L.addDays(ws, i);
      strip += '<li><button type="button" class="hb-day' + (d === S.today ? " today" : "") + (d > S.today ? " future" : "") + '" data-act="day" data-d="' + d + '"' + (d === date ? ' aria-current="date"' : "") +
        ' aria-label="' + esc(L.longDate(d)) + (d === S.today ? ", today" : "") + '"><small aria-hidden="true">' + L.DOW[i] + '</small><b aria-hidden="true">' + (+d.slice(8)) + "</b></button></li>";
    }
    var pct = sum.total ? Math.round(sum.done / sum.total * 100) : 0;
    var main = '<div class="hb-head"><div><p class="hb-eyebrow">' + esc((isToday ? "" : rel === L.longDate(date) ? "" : rel + " · ") + L.longDate(date)) + '</p><h1 class="hb-h1">Your habits.</h1></div>' +
      '<a class="hb-add" href="' + href({ view: "new" }) + '" data-nav="new" aria-label="Add habit">' + icon("plus", 26) + "</a></div>";
    if (!active().length) {
      main += '<div class="hb-empty" style="margin-top:24px"><p style="margin:0 0 14px">No habits yet. Start with a template or make your own.</p><a class="hb-btn" href="' + href({ view: "new" }) + '" data-nav="new">' + icon("plus", 20) + " Add a habit</a></div>";
      shell("today", main + '<p class="hb-tagline">One check-in at a time.</p>', pushOn() ? nextReminderCard() : null);
      return;
    }
    var pl = level();
    if (S.member) return renderTodayMember(date, sum, pending, notDone, done, skipped, pl);
    main += '<section class="hb-game hb-daypanel"><div class="hb-dayhero"><div class="hb-stage hb-ministage"><div id="hb-char" class="hb-char"></div><span class="hb-beam" aria-hidden="true"></span><span class="hb-ripple" aria-hidden="true"></span></div><div>' +
      '<p class="hb-lv">Level ' + pl.lvl + " · " + titleFor(pl.lvl) + "</p>" + blocks(pl.max ? 1 : pl.into / pl.span, "hb-xp hb-xpmini") +
      '<p class="hb-xptext">' + xpLines(pl) + "</p></div></div>" + dailyXp() +
      '<div class="hb-sum"><span class="hb-count"><b>' + sum.done + "</b> / " + sum.total + " done</span>" + reminderChip() + "</div>" +
      '<div class="hb-bar" role="progressbar" aria-label="Daily habits done" aria-valuemin="0" aria-valuemax="' + sum.total + '" aria-valuenow="' + sum.done + '"><i style="width:' + pct + '%"></i></div>' +
      '<ol class="hb-week" aria-label="Choose a day">' + strip + "</ol>" +
      '<div class="hb-weeknav">' + (!S.histFrom || L.addDays(ws, -7) >= S.histFrom ? '<button type="button" class="hb-link" data-act="day" data-d="' + L.addDays(ws, -7) + '">' + icon("back", 16) + " Earlier</button>" : "<span></span>") +
      (isToday ? "" : '<button type="button" class="hb-link" data-act="day" data-d="' + S.today + '">Back to today</button>') +
      (L.addDays(ws, 7) <= L.addDays(S.today, 7) ? '<button type="button" class="hb-link" data-act="day" data-d="' + L.addDays(ws, 7) + '">Later ' + icon("next", 16) + "</button>" : "<span></span>") + "</div></section>";
    if (date > S.today) main += '<p class="hb-banner"><span>Planned for ' + esc(rel.toLowerCase() === "tomorrow" ? "tomorrow" : L.longDate(date)) + ". You can check these off on the day.</span></p>";
    if (past) main += '<p class="hb-banner"><span>You&rsquo;re editing ' + esc(rel === "Yesterday" ? "yesterday" : L.longDate(date)) + ".</span></p>";
    function list(title, right, items) {
      if (!items.length) return "";
      return '<div class="hb-sec"><h2>' + title + "</h2><span>" + right + '</span></div><ul class="hb-list">' + items.map(function (x) { return row(x.habit, x.s, date); }).join("") + "</ul>";
    }
    if (!sum.daily.length) main += '<p class="hb-empty" style="margin-top:20px">No daily habits scheduled ' + (isToday ? "today" : "this day") + ".</p>";
    main += list(date > S.today ? "Planned" : past ? "Not done" : "Up next", past ? "" : pending.length + " remaining", past ? notDone : pending);
    main += list(isToday ? "Done today" : "Done", done.length && isToday && !pending.length ? "All done." : done.length && isToday ? "Nice work." : "", done);
    main += list("Skipped", "not counted", skipped);
    if (sum.off) main += '<p class="hb-small" style="margin-top:14px">' + sum.off + " habit" + (sum.off > 1 ? "s aren&rsquo;t" : " isn&rsquo;t") + " scheduled " + (isToday ? "today" : "this day") + ".</p>";
    var weekly = sum.weekly.map(function (h) { return weeklyCard(h, date); }).join("");
    if (weekly) main += '<div class="hb-weekly-main"><div class="hb-sec"><h2>Weekly goals</h2><span>Separate from today&rsquo;s count</span></div>' + weekly + "</div>";
    main += '<p class="hb-tagline">One check-in at a time.</p>';
    shell("today", main, (weekly ? '<div class="hb-weekly-aside">' + sum.weekly.map(function (h) { return weeklyCard(h, date, true); }).join("") + "</div>" : "") + (pushOn() ? '<div style="margin-top:' + (weekly ? 16 : 0) + 'px">' + nextReminderCard() + "</div>" : "") || null); mountChar(true); levelFx(pl);
  }

  // ---------- members beta: Today for an allowlisted tester (mockup 30; fixes page 7) ----------
  // A slim day panel (about 90 px: character, date, "2 of 4 done", level, one block per habit), then what's left
  // today, this week's goals, and what's done. Day-by-day navigation sits under the panel. Checking a habit off shows
  // at once and the row moves into Done (520 ms); its box (or Undo) takes it back.
  function renderTodayMember(date, sum, pending, notDone, done, skipped, pl) {
    var isToday = date === S.today, past = date < S.today, rel = L.relDay(date, S.today), segs = "";
    for (var i = 0; i < sum.total; i++) segs += '<i class="' + (i < sum.done ? "on" : "") + '"></i>';
    var dx = dailyXpNums();
    var main = '<section class="hb-game mb-hbday" aria-label="' + esc(L.longDate(date)) + ": " + sum.done + " of " + sum.total + ' done">' +
      '<div class="hb-stage hb-ministage mb-hbstage"><div id="hb-char" class="hb-char"></div><span class="hb-beam" aria-hidden="true"></span></div>' +
      '<div class="mb-hbdaytxt"><p class="mb-hbdate"><span class="mb-dlong">' + esc(L.longDate(date)) + '</span><span class="mb-dshort">' + esc(L.dayDate(date)) + '</span></p><p class="mb-hbcount">' + sum.done + " of " + sum.total + ' done</p></div>' +
      '<p class="mb-hblvl">Level ' + pl.lvl + "</p>" +
      '<span class="mb-hbsegs" aria-hidden="true">' + segs + "</span></section>" +
      '<nav class="mb-hbnav" aria-label="Choose a day">' + (date > editFrom() ? '<button type="button" class="hb-link" data-act="day" data-d="' + L.addDays(date, -1) + '">' + icon("back", 16) + " " + esc(L.relDay(L.addDays(date, -1), S.today) === "Yesterday" ? "Yesterday" : "Earlier") + "</button>" : "<span></span>") +
      (isToday ? "" : '<button type="button" class="hb-link" data-act="day" data-d="' + S.today + '">Today</button>') +
      (date < L.addDays(S.today, 7) ? '<button type="button" class="hb-link" data-act="day" data-d="' + L.addDays(date, 1) + '">' + esc(L.addDays(date, 1) === S.today ? "Today" : "Later") + " " + icon("next", 16) + "</button>" : "<span></span>") + "</nav>";
    if (date <= editFrom()) main += '<p class="hb-small">' + esc(COPY_OLDER) + "</p>";   // the oldest day that can be changed
    if (date > S.today) main += '<p class="hb-banner"><span>Planned for ' + esc(rel.toLowerCase() === "tomorrow" ? "tomorrow" : L.longDate(date)) + ". You can check these off on the day.</span></p>";
    if (past) main += '<p class="hb-banner"><span>You&rsquo;re editing ' + esc(rel === "Yesterday" ? "yesterday" : L.longDate(date)) + ".</span></p>";
    function list(title, right, items) {
      if (!items.length) return "";
      return '<div class="hb-sec mb-hbsec"><h2>' + title + "</h2><span>" + right + '</span></div><ul class="hb-list mb-hblist">' + items.map(function (x) { return row(x.habit, x.s, date); }).join("") + "</ul>";
    }
    main += tzCard();
    var left = past ? notDone : pending;
    main += list(date > S.today ? "Planned" : past ? "Not done" : "Up next", left.length + " habit" + (left.length === 1 ? "" : "s"), left);
    if (!sum.daily.length) main += '<p class="hb-empty" style="margin-top:16px">No daily habits scheduled ' + (isToday ? "today" : "this day") + ".</p>";
    if (sum.weekly.length) {
      var ws = L.weekStart(date);
      main += '<div class="hb-sec mb-hbsec"><h2>This week</h2><span>' + esc(L.shortDate(ws) + " – " + (+L.addDays(ws, 6).slice(8))) + '</span></div><ul class="hb-list mb-hblist">' + sum.weekly.map(function (h) {
        var w = L.weekStatus(h, S.revs, S.ix, S.pauses, ws, S.today);
        return '<li class="hb-row mb-hbweek">' + hIcon(h) + '<div class="hb-title"><button type="button" class="hb-name" data-act="open" data-h="' + h.id + '" data-d="' + date + '">' + esc(h.name) + '</button><span class="hb-meta">' + w.sessions + " of " + w.target + " days logged" + (w.paused ? " · paused" : "") + "</span></div>" +
          '<button type="button" class="mb-hbgo" data-act="open" data-h="' + h.id + '" data-d="' + date + '" aria-label="Open ' + esc(h.name) + '">' + icon("next", 20) + "</button></li>";
      }).join("") + "</ul>";
    }
    main += list(isToday ? "Done today" : "Done", isToday && dx ? fmtN(dx.got) + " / " + fmtN(dx.cap) + " daily XP" : "", done);
    main += list("Skipped", "not counted", skipped);
    // push reminders stay out of the members beta (the classic test layout keeps them)
    if (S.undo && S.undo.until > Date.now()) {          // a quick Undo right above the tabs, without scrolling
      var uh = habitById(S.undo.h);
      // a screen reader hears it short: "Take creatine done. Undo." (the visible pieces are hidden from it)
      if (uh) main += '<div class="mb-hbundo" role="status"><span class="hb-sr">' + esc(uh.name) + ' done. </span><span class="mb-hbundo-n" aria-hidden="true">' + esc(uh.name) + '</span><span class="mb-hbundo-d" aria-hidden="true">done</span>' +
        (S.undo.xp ? '<span class="mb-hbundo-x" aria-hidden="true">' + esc(S.undo.xp) + "</span>" : "") + '<button type="button" data-act="undo" data-h="' + uh.id + '" data-d="' + S.undo.d + '">Undo</button><span class="hb-sr">.</span></div>';
    }
    shell("today", main, null); mountChar(true); levelFx(pl);
    flipRow();
  }
  function dailyXpNums() {
    var x = S.xp && S.xp.today; if (!x) return null;
    return { got: x.xp || 0, cap: x.max || 105 };
  }
  // the row just checked moves to its new place (520 ms) instead of jumping
  // (the screen redraws when the save answers: the move carries on from where it is, on the same 520 ms)
  function flipRow() {
    var f = S.flip;
    if (!f || (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches)) { S.flip = null; return; }
    var gone = performance.now() - f.t0; if (gone >= 520) { S.flip = null; return; }
    var el = root.querySelector('[data-row="' + f.k + '"]'); if (!el || !el.animate) return;
    if (f.dy == null) { f.dy = f.top - el.getBoundingClientRect().top; }
    if (Math.abs(f.dy) < 2) { S.flip = null; return; }
    var a = el.animate([{ transform: "translateY(" + f.dy + "px)", boxShadow: "0 8px 20px rgba(29,27,46,.14)" }, { transform: "none", boxShadow: "none" }], { duration: 520, easing: "cubic-bezier(.65,0,.35,1)" });
    a.currentTime = gone;
  }

  // members beta (mockup 35): the 28-day grid leads, then the character and XP, then three counts
  function progressLead(h, pl, bd) {
    var list = active().length ? active() : S.habits, i = list.indexOf(h), next = list[(i + 1) % list.length];
    // done, part done and missed are clearly marked; a rest day (not scheduled), today not finished yet, days still to
    // come and days before the habit started each look different, and none of them count as missed
    var ws = L.addDays(L.weekStart(S.today), -21), end = L.addDays(ws, 27), cells = "", done = 0, elig = 0, MARK = { done: icon("check", 16), partial: "½", missed: "×", skipped: "–", pending: "", off: "·", future: "", inactive: "" };
    var weekly = h.cadence === "weekly";
    for (var k = 0; k < 28; k++) {
      var d = L.addDays(ws, k), st = weekly ? null : d > S.today ? "future" : L.dayStatus(h, S.revs, S.ix, d, S.today).status;
      if (weekly) { var e = L.entryOf(S.ix, h.id, d); st = d > S.today ? "future" : e && e.value >= 1 ? "done" : "off"; }
      if (st === "done") done++;
      if (st === "done" || st === "missed" || st === "partial") elig++;
      cells += '<li class="mb-pc ' + st + '"><span aria-hidden="true">' + (MARK[st] != null ? MARK[st] : "") + '</span><span class="hb-sr">' + esc(L.longDate(d) + ": " + (WORD[st] || st)) + "</span></li>";
    }
    var pct = elig ? Math.round(done / elig * 100) : null;
    return '<div class="mb-pchead"><button type="button" class="mb-pcpick" data-quest="' + next.id + '" aria-label="' + esc(h.name) + ". Show the next habit" + '">' + hIcon(h) + "<span>" + esc(h.name) + "</span>" + icon("next", 16) + "</button>" +
      '<span class="mb-small">' + esc(L.shortDate(ws) + " – " + L.shortDate(end)) + "</span></div>" +
      '<section class="hb-card mb-pcard" aria-label="' + esc(h.name) + ', 28 days"><div class="mb-pctop"><p><b>' + done + "</b> of 28 days</p><p class=\"mb-pcpct\">" + (pct == null ? "" : pct + "% complete") + "</p></div>" +
      '<ol class="mb-pcdow" aria-hidden="true">' + L.DOW.map(function (x) { return "<li>" + x + "</li>"; }).join("") + '</ol><ol class="mb-pcgrid">' + cells + "</ol>" +
      '<p class="mb-pclegend"><span><i class="mb-pc done"></i>Done</span><span><i class="mb-pc partial"></i>Partial</span><span><i class="mb-pc missed"></i>Missed</span><span><i class="mb-pc off"></i>Rest</span><span><i class="mb-pc future"></i>Ahead</span></p></section>' +
      '<section class="hb-game mb-plv" aria-label="Level ' + pl.lvl + ", " + pl.xp + ' XP"><div class="hb-stage hb-ministage mb-hbstage"><div id="hb-char" class="hb-char"></div><span class="hb-beam" aria-hidden="true"></span><span class="hb-ripple" aria-hidden="true"></span></div>' +
      '<div><p class="mb-plvt">Level ' + pl.lvl + " · " + titleFor(pl.lvl) + "</p>" + blocks(pl.max ? 1 : pl.into / pl.span, "hb-xp hb-xpmini") + '<p class="mb-plvx">' + esc(xpLeft(pl)) + "</p></div></section>" +
      '<div class="mb-pcounts"><div><b>' + fmtN(pl.xp) + "</b><span>Total XP</span></div><div><b>" + fmtN(pl.checks) + "</b><span>Check-ins</span></div><div><b>" + bd.got + " / " + bd.total + "</b><span>Badges</span></div></div>" +
      '<a class="mb-plain mb-ptoday" href="' + href({}) + '" data-nav="today">' + icon("cal", 20) + "<span>Today&rsquo;s habits</span>" + icon("next", 18) + "</a>";
  }

  // ---------- habit detail / history ----------
  var CELL = { done: "✓", session: "✓", met: "✓", missed: "×", not_met: "×", partial: "½", skipped: "–", paused: "–", pending: "○", in_progress: "○", off: "·", none: "", future: "", inactive: "", practice: "P" };
  var WORD = { done: "done", session: "session logged", met: "goal met", missed: "missed", not_met: "goal not met", partial: "partly done", skipped: "skipped", paused: "paused",
    pending: "today, not finished yet", in_progress: "this week, in progress", off: "not scheduled", none: "no session", future: "upcoming", inactive: "before the habit started", practice: "practice week" };
  function legend(kinds) {
    return '<p class="hb-legend2">' + kinds.map(function (k) { return '<span><i class="hb-cell ' + k + '" aria-hidden="true">' + CELL[k] + "</i>" + esc(WORD[k][0].toUpperCase() + WORD[k].slice(1)) + "</span>"; }).join("") + "</p>";
  }
  function dailyGrid(h, n) {
    return '<ol class="hb-grid" aria-label="Last ' + n + ' days">' + L.grid(h, S.revs, S.ix, S.today, n).map(function (c) {
      return '<li class="hb-cell ' + c.status + '" title="' + esc(L.shortDate(c.date)) + '"><span aria-hidden="true">' + CELL[c.status] + '</span><span class="hb-sr">' + esc(L.longDate(c.date) + ": " + WORD[c.status] + (c.status === "partial" ? " (" + c.value + " of " + c.target + ")" : "")) + "</span></li>";
    }).join("") + "</ol>";
  }
  function weeksList(h, count) {
    var out = [], ws = L.weekStart(S.today);
    for (var i = 0; i < count; i++) {
      var w = L.weekStatus(h, S.revs, S.ix, S.pauses, L.addDays(ws, -7 * i), S.today);
      if (w.state === "inactive") break;
      out.push('<li><span><b>' + esc(L.shortDate(w.week_start)) + " – " + esc(L.shortDate(L.addDays(w.week_start, 6))) + '</b><span class="hb-meta">' + w.sessions + " of " + w.target + " sessions</span></span>" +
        '<span class="hb-cell ' + w.state + '" style="aspect-ratio:auto;padding:4px 10px">' + esc(WORD[w.state]) + "</span></li>");
    }
    return '<ul class="hb-weeks">' + out.join("") + "</ul>";
  }
  function renderHabit() {
    var p = q(), h = habitById(p.habit);
    if (!h) { shell("habit", '<p class="hb-empty">That habit isn&rsquo;t here. It may belong to another account.</p><p><a class="hb-link" href="' + href({}) + '">Back to today</a></p>', null); return; }
    var date = L.isDate(p.date || "") && L.activeOn(h, p.date) ? p.date : (L.activeOn(h, S.today) ? S.today : L.addDays(h.archived_on || S.today, -1));
    if (date > S.today) date = S.today;
    var main = '<a class="hb-link" href="' + href({ date: date === S.today ? null : date }) + '" style="padding:0;display:inline-flex;align-items:center">' + icon("back", 18) + " " + (date === S.today ? "Today" : esc(L.relDay(date, S.today))) + "</a>" +
      '<section class="hb-game hb-habitpanel"><div class="hb-head"><div class="hb-hpic">' + hIcon(h) + '</div><div style="flex:1;min-width:0"><p class="hb-lv">' + (h.cadence === "weekly" ? "Weekly quest" : "Daily quest") + " · " + esc(GROUPS[groupOf(h)].label) + (h.archived_at ? " · archived" : "") + '</p><h1 class="hb-h1" style="overflow-wrap:anywhere">' + esc(h.name) + "</h1>" +
      '<p class="hb-sub">' + esc(scheduleText(h)) + (h.kind === "amount" ? " · " + fmtN(revNow(h).target) + " " + esc(h.unit) + " a day" : "") +
      (pushOn() ? "<br>" + (h.reminder_enabled ? "Reminder " + esc(L.timeLabel(h.reminder_time)) + " · " + esc(L.tzLabel(S.tz)) + " time" + (h.reminder_paused ? " · paused" : "") : "No reminder") : "") + "</p></div>" +
      (h.archived_at ? "" : '<a class="hb-btn2" href="' + href({ view: "edit", habit: h.id }) + '">Edit</a>') + "</div>";
    var hq = questRate(h);
    var archActs = h.archived_at ? archivedActions(h) : "";
    main += '<div class="hb-hprate"><span>' + (h.cadence === "weekly" ? "Last 12 weeks" : "Last 28 days") + '</span><b>' + (hq.rate == null ? "—" : Math.round(hq.rate * 100) + "%") + "</b>" + blocks(hq.rate, "hb-xp") + "</div></section>";
    main += archActs;
    if (!h.archived_at) {
      if (h.cadence === "weekly") main += '<div style="margin-top:20px">' + weeklyCard(h, date) + "</div>";
      else {
        var s = L.dayStatus(h, S.revs, S.ix, date, S.today);
        S.rowSkip = true;
        main += '<div class="hb-sec"><h2>' + esc(L.relDay(date, S.today)) + '</h2><span></span></div><ul class="hb-list">' + row(h, s, date) + "</ul>";
        S.rowSkip = false;
        if (s.status === "pending") main += '<p class="hb-help" style="margin-top:8px">' + (pushOn() ? "Skipping a day doesn&rsquo;t count against you and stops its reminder. It isn&rsquo;t a completion." : "Skipping a day doesn&rsquo;t count against you. It isn&rsquo;t a completion.") + "</p>";
      }
    }
    if (h.cadence === "daily") {
      var r = L.dailyRate(h, S.revs, S.ix, L.addDays(S.today, -27), S.today, S.today);
      main += '<div class="hb-sec"><h2>Last 28 days</h2><span>' + (r.rate == null ? "No finished days yet" : Math.round(r.rate * 100) + "% · " + r.done + " of " + r.eligible) + "</span></div>" +
        dailyGrid(h, 28) + legend(["done", "partial", "missed", "skipped", "off", "pending"]) +
        '<p class="hb-help" style="margin-top:10px">The rate counts scheduled days that have ended, plus today once it&rsquo;s done. Skipped days, days off and today (until it&rsquo;s done) aren&rsquo;t counted.</p>';
    } else {
      var wr = L.weeklyRate(h, S.revs, S.ix, S.pauses, L.addDays(S.today, -7 * 12), S.today, S.today);
      main += '<div class="hb-sec"><h2>Recent weeks</h2><span>' + (wr.rate == null ? "No full weeks yet" : Math.round(wr.rate * 100) + "% · " + wr.met + " of " + wr.eligible + " weeks") + "</span></div>" + weeksList(h, 8) +
        '<p class="hb-help" style="margin-top:10px">Only full Monday–Sunday weeks that have ended count. Paused weeks and the practice week (the week you started part-way through) are left out.</p>';
    }
    shell("habit", main, pushOn() ? nextReminderCard() : null);
  }

  // ---------- new / edit ----------
  function draftFrom(t, opt) {
    var goal = t.goal && S.goals ? S.goals[t.goal] : null;
    var target = t.goal === "protein" ? (goal || "") : t.target || (t.cadence === "weekly" ? 3 : 20);
    return { template: opt ? opt.template : t.template || "", name: opt ? opt.name : t.name || "", icon: t.icon || "check", color: t.color || "lavender", kind: t.kind || "binary", unit: t.unit || "", target: target,
      quick_add: t.quick_add || 5, cadence: t.cadence || "daily", days: t.days || 127, sched: t.cadence === "weekly" ? "weekly" : (t.days && t.days !== 127 ? "days" : "every"),
      reminder_enabled: true, reminder_time: t.reminder_time || "18:00", reminder_days: t.reminder_days || 31, request_id: uuid() };
  }
  function draftKey() { return S.userId ? DRAFT + "." + S.userId : null; }
  function loadDraft() {
    var k = draftKey(); if (!k) return null;
    try {
      var d = JSON.parse(get(k) || "null");
      if (!d || typeof d !== "object" || !d.form || typeof d.form !== "object" || !(Date.now() - (+d.at || 0) < DRAFT_DAYS * 864e5)) { del(k); return null; }
      return d.form;
    } catch (e) { del(k); return null; }
  }
  function saveDraft() { var k = draftKey(); if (k && S.form && !S.edit) put(k, JSON.stringify({ at: Date.now(), form: S.form })); }
  function dropDraft() { var k = draftKey(); if (k) del(k); }
  // every account's draft on this browser (sign-out, a different account, this device detached)
  function clearDrafts() {
    try { for (var i = localStorage.length - 1; i >= 0; i--) { var k = localStorage.key(i); if (k && k.indexOf(DRAFT) === 0) localStorage.removeItem(k); } } catch (e) {}
  }
  function seg(name, opts, value, disabled) {
    return '<div class="hb-seg" role="group" aria-label="' + esc(name) + '">' + opts.map(function (o) {
      return '<button type="button" data-seg="' + esc(name) + '" data-v="' + o[0] + '" aria-pressed="' + (o[0] === value) + '"' + (disabled ? " disabled" : "") + ">" + o[1] + "</button>";
    }).join("") + "</div>";
  }
  function dayPick(name, mask) {
    return '<div class="hb-days" role="group" aria-label="' + esc(name) + '">' + L.DOW.map(function (d, i) {
      var full = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][i];
      return '<button type="button" data-daybit="' + (1 << i) + '" data-for="' + esc(name) + '" aria-pressed="' + !!(mask & (1 << i)) + '" aria-label="' + full + '">' + d + "</button>";
    }).join("") + "</div>";
  }
  // Built-in habits in groups (Move, Eat, Mind), then "Create your own"
  function pickerHTML(f) {
    var cur = L.templateOf(f.template), h = '<div class="hb-field hb-game hb-pick"><span class="hb-lv">Pick a quest</span>';
    var groups = [];
    L.TEMPLATES.forEach(function (t, i) { if (t.group && groups.indexOf(t.group) < 0) groups.push(t.group); });
    var btn = function (t, i) {
      var on = cur ? cur === t : !t.template && !f.template;
      return '<button type="button" data-tpl="' + i + '" aria-pressed="' + on + '"><span class="hb-ic ' + catClass(t.group) + '">' + hicon(t.icon) + "</span>" + esc(t.name || "Create your own") + "</button>";
    };
    groups.forEach(function (g) {
      h += '<p class="hb-tplh">' + esc(g) + '</p><div class="hb-templates" role="group" aria-label="' + esc(g) + '">' +
        L.TEMPLATES.map(function (t, i) { return t.group === g ? btn(t, i) : ""; }).join("") + "</div>";
    });
    h += '<div class="hb-templates hb-tplown" role="group" aria-label="Your own">' + L.TEMPLATES.map(function (t, i) { return t.group ? "" : btn(t, i); }).join("") + "</div>";
    if (cur && cur.options) {
      var sel = cur.options.filter(function (o) { return o.template === f.template; })[0];
      h += '<div class="hb-focus"><span class="hb-label">Focus</span><div class="hb-chips" role="group" aria-label="Focus">' + cur.options.map(function (o) {
        return '<button type="button" data-opt="' + esc(o.template) + '" aria-pressed="' + (o.template === f.template) + '">' + esc(o.label) + "</button>";
      }).join("") + "</div>" + (sel ? '<p class="hb-help">' + esc(sel.tip) + "</p>" : '<p class="hb-help">Pick an area, or keep it general.</p>') + "</div>";
    }
    if (cur && cur.goal === "calories") h += '<p class="hb-goalnote">' + (S.goals && S.goals.calories
      ? "Your calorie goal from your profile: <b>" + fmtN(S.goals.calories) + " cal a day</b>. It updates when you change it there."
      : 'No calorie goal on your profile yet. Get one from the <a href="/calorie-calculator-tdee/">TDEE calculator</a> and it shows up here.') + "</p>";
    if (cur && cur.goal === "protein") h += '<p class="hb-goalnote">' + (S.goals && S.goals.protein
      ? "Your protein goal from your profile: <b>" + fmtN(S.goals.protein) + " g a day</b>. It updates when you change it there."
      : 'No protein goal on your profile yet. Get one from the <a href="/protein-calculator-1/">protein calculator</a>, or type your own below.') + "</p>";
    return h + '<p class="hb-help">Amounts are just starting points. Change anything.</p></div>';
  }
  // Delete a habit (Edit and an archived habit's page): a text button, then a confirm card
  function deleteBlock(h) {
    if (S.delAsk) return '<div class="hb-card hb-delask" role="group" aria-label="Delete habit"><p style="margin:0 0 12px">Delete &ldquo;' + esc(h.name) + "&rdquo; and all of its history? Its check-ins and the XP they earned are removed. This can&rsquo;t be undone.</p>" +
      '<button type="button" class="hb-btn2 danger' + (S.deleting ? " hb-busy" : "") + '" data-act="delete-yes" data-h="' + h.id + '">Delete for good</button> <button type="button" class="hb-link" data-act="delete-no">Cancel</button></div>';
    return '<p class="hb-endacts"><button type="button" class="hb-link hb-danger" data-act="delete" data-h="' + h.id + '">Delete habit</button></p>';
  }
  // An archived habit's page: Undo archive on the day it was archived, else Start again; then Delete
  function archivedActions(h) {
    var undo = canUndoArchive(h);
    return '<section class="hb-card hb-archcard" aria-labelledby="hb-archh"><h2 class="hb-h2" id="hb-archh" style="overflow-wrap:anywhere">' + esc(h.name) + "</h2>" +
      '<p class="hb-small" style="margin:4px 0 14px">' + (undo ? "Archived today. It stops from tomorrow, and you can undo this today." : "Archived. Its history stays, and you can start it again as a new habit from today.") + "</p>" +
      (undo ? '<button type="button" class="hb-btn2 wide' + (S.unarchiving ? " hb-busy" : "") + '" data-act="unarchive" data-h="' + h.id + '">Undo archive</button>'
        : '<button type="button" class="hb-btn2 wide' + (S.restarting ? " hb-busy" : "") + '" data-act="restart" data-h="' + h.id + '">Start again</button>') +
      (S.archErr ? '<p class="hb-fielderr" role="alert" style="margin-top:10px">' + esc(S.archErr) + "</p>" : "") + "</section>" + deleteBlock(h);
  }
  function ferr(k) { return S.formErrors[k] ? '<p class="hb-fielderr" id="err-' + k + '">' + esc(S.formErrors[k]) + "</p>" : ""; }
  function renderForm() {
    var p = q(), editing = p.view === "edit", h = editing ? habitById(p.habit) : null;
    if (editing && !h) { go({}, true); return; }
    if (!S.form || (editing && (!S.edit || S.edit.id !== h.id)) || (!editing && S.edit)) {
      if (editing) {
        var r = L.revisionAt(S.revs, h.id, L.editEffective(h, S.today)) || revNow(h);
        S.edit = { id: h.id, version: h.version, orig: { target: r.target, days: r.days } };
        S.form = { name: h.name, icon: h.icon, color: h.color, kind: h.kind, unit: h.unit || "", target: r.target, quick_add: h.quick_add || 5, cadence: h.cadence, days: r.days,
          sched: h.cadence === "weekly" ? "weekly" : r.days === 127 ? "every" : "days", reminder_enabled: !!h.reminder_enabled, reminder_time: (h.reminder_time || "18:00").slice(0, 5), reminder_days: h.reminder_days || 31 };
      } else { S.edit = null; S.form = loadDraft() || draftFrom(L.TEMPLATES[0]); }
      S.formErrors = {};
    }
    var f = S.form, weekly = f.sched === "weekly";
    if (S.member && !editing) return renderFormMember(f);
    var connected = S.device.state === "connected";
    if (!pushOn()) f.reminder_enabled = false;           // reminders are off here: no reminder block, preview or device line
    var primary = editing ? "Save changes" : (!f.reminder_enabled || connected ? "Create habit" : "Save & set up reminders");
    var main = '<a class="hb-link" href="' + (editing ? href({ view: "habit", habit: h.id }) : href({})) + '" style="padding:0;display:inline-flex;align-items:center">' + icon("back", 18) + " Back</a>" +
      '<p class="hb-eyebrow" style="margin-top:12px">' + (editing ? "Edit habit" : "Make it yours") + '</p><h1 class="hb-h1">' + (editing ? "Edit habit." : "New habit.") + "</h1>" +
      '<form class="hb-form" data-form="habit" novalidate>';
    if (!editing) main += pickerHTML(f);
    main += '<div class="hb-field"><label for="hb-name">Habit name</label><input class="hb-input" id="hb-name" data-f="name" maxlength="60" autocomplete="off" value="' + esc(f.name) + '"' + (S.formErrors.name ? ' aria-invalid="true" aria-describedby="err-name"' : "") + ">" + ferr("name") + "</div>";
    main += '<div class="hb-field"><span class="hb-label" id="lbl-track">How will you track it?</span>' + seg("How will you track it?", [["binary", "Done / not done"], ["amount", "Amount"]], weekly ? "binary" : f.kind, editing || weekly) +
      (weekly ? '<p class="hb-help">Weekly goals count sessions: one check-in per day.</p>' : editing ? '<p class="hb-help">The tracking type can&rsquo;t change after creating a habit.</p>' : "") + "</div>";
    if (f.kind === "amount" && !weekly) {
      main += '<div class="hb-two"><div class="hb-field"><label for="hb-target">Daily goal</label><div class="hb-unitwrap"><input class="hb-input" id="hb-target" data-f="target" inputmode="numeric" pattern="[0-9]*" value="' + esc(f.target) + '"' + (S.formErrors.target ? ' aria-invalid="true" aria-describedby="err-target"' : "") + "><span>" + esc(f.unit || "") + "</span></div>" + ferr("target") + "</div>" +
        '<div class="hb-field"><label for="hb-quick">Quick add</label><div class="hb-unitwrap"><input class="hb-input" id="hb-quick" data-f="quick_add" inputmode="numeric" pattern="[0-9]*" value="' + esc(f.quick_add) + '"' + (S.formErrors.quick_add ? ' aria-invalid="true" aria-describedby="err-quick_add"' : "") + "><span>" + esc(f.unit || "") + "</span></div>" + ferr("quick_add") + "</div></div>" +
        '<div class="hb-field"><label for="hb-unit">Unit</label><input class="hb-input" id="hb-unit" data-f="unit" maxlength="16" value="' + esc(f.unit) + '" placeholder="min, servings, glasses"' + (S.formErrors.unit ? ' aria-invalid="true"' : "") + ">" + ferr("unit") + "</div>";
    }
    main += '<div class="hb-field"><span class="hb-label">Schedule</span>' + seg("Schedule", [["every", "Every day"], ["days", "Choose days"], ["weekly", "Times per week"]], f.sched, false);
    if (editing) main += '<p class="hb-help">Changes to the target or schedule start ' + (h.cadence === "weekly" ? "next Monday" : "tomorrow") + ". Past days keep what they had." + (h.cadence === "weekly" ? " A weekly goal stays weekly." : " A daily habit stays daily.") + "</p>";
    if (f.sched === "days") main += dayPick("Scheduled days", f.days) + ferr("days");
    if (weekly) main += '<div class="hb-switchrow"><span class="hb-label">Sessions per week</span><span class="hb-stepper"><button type="button" data-act="step" data-by="-1" aria-label="Fewer sessions">−</button><output aria-live="polite">' + esc(f.target) + '</output><button type="button" data-act="step" data-by="1" aria-label="More sessions">+</button></span></div>' + ferr("target");
    main += "</div>";
    if (pushOn()) main += '<div class="hb-remind"><div class="hb-switchrow"><span class="hb-label" id="lbl-remind">' + icon("bell", 20) + ' Remind me</span><button type="button" class="hb-switch" role="switch" aria-labelledby="lbl-remind" aria-checked="' + !!f.reminder_enabled + '" data-act="toggle-remind"></button></div>';
    if (pushOn() && f.reminder_enabled) {
      main += '<hr><div class="hb-switchrow"><label for="hb-time">At</label><input class="hb-time" type="time" id="hb-time" data-f="reminder_time" value="' + esc(f.reminder_time) + '" step="60"></div>' + ferr("reminder_time") +
        (weekly ? '<span class="hb-label">Reminder days</span>' + dayPick("Reminder days", f.reminder_days) + ferr("reminder_days") + '<p class="hb-help">Reminder days are separate from your weekly target. No reminder once you&rsquo;ve logged that day or hit the goal.</p>' : "") +
        '<p class="hb-small" style="margin:0">' + esc(L.tzLabel(S.tz)) + " · account time zone</p>" + deviceLine();
    }
    if (pushOn()) main += "</div>";
    if (pushOn() && f.reminder_enabled) main += '<p class="hb-help" style="margin-top:-12px">Only reminds you if it&rsquo;s still unfinished.</p>';
    // the color comes from the category (Move, Fuel, Focus); only the icon is a choice
    var fcat = catClass((L.templateOf(f.template) || {}).group);
    main += '<details class="hb-details"><summary>Icon (optional)</summary><div class="hb-field" style="margin-top:8px"><div class="hb-swatches" role="group" aria-label="Icon">' +
      ICONS.map(function (n) { return '<button type="button" data-icon="' + n + '" aria-pressed="' + (f.icon === n) + '" aria-label="' + n + ' icon"><span class="hb-ic ' + fcat + '" style="width:36px;height:36px">' + hicon(n, 20) + "</span></button>"; }).join("") +
      "</div></div></details>";
    if (pushOn()) main += '<div class="hb-preview"><p class="hb-eyebrow">Your reminder</p><p>' + (S.settings && S.settings.show_names && f.name ? esc(f.name) : "Your habit reminder is ready.") + "</p></div>";
    if (S.formErr) main += '<p class="hb-fielderr" role="alert">' + esc(S.formErr) + "</p>";
    main += '<div class="hb-formfoot"><button type="submit" class="hb-btn wide' + (S.saving ? " hb-busy" : "") + '">' + esc(primary) + " " + icon(editing ? "check" : "plus", 20) + "</button></div>";
    if (editing) main += S.archiveAsk
      ? '<div class="hb-card"><p style="margin:0 0 12px">Archive &ldquo;' + esc(h.name) + "&rdquo;? It stops from tomorrow" + (pushOn() ? " and its reminders stop now" : "") + ". You can undo this today. After that, you can start it again as a new habit.</p><button type=\"button\" class=\"hb-btn2 danger\" data-act=\"archive-yes\">Archive</button> <button type=\"button\" class=\"hb-link\" data-act=\"archive-no\">Cancel</button></div>"
      : '<div class="hb-endacts"><button type="button" class="hb-btn2 danger" data-act="archive">Archive habit</button></div>';
    if (editing) main += deleteBlock(h);
    main += "</form>";
    shell(editing ? "edit" : "new", main, null);
  }
  // ---------- members beta: choosing and setting up a habit (mockups 36-39) ----------
  // Step one: Create your own, or a habit from Move, Fuel or Focus. Step two: one card with what it tracks, the goal,
  // the schedule and a plain sentence of the habit, then Create habit. Same form state, checks and saving as before.
  function habitSentence(f) {
    var n = +f.target || 0, u = f.unit || "", sched = f.sched === "weekly" ? n + (n === 1 ? " day" : " days") + " a week" : f.sched === "days" ? "on " + L.daysLabel(f.days) : "every day";
    if (f.sched === "weekly") return (f.name || "Your habit") + " " + sched;
    if (f.kind !== "amount") return (f.name || "Your habit") + " " + sched;
    var t = (f.template || "").split(":")[0], amt = fmtN(n) + (u ? " " + u : "");
    if (t === "steps") return "Walk " + amt + " " + sched;
    if (t === "protein_goal") return "Hit " + amt + " of protein " + sched;
    if (/water/.test(t)) return "Drink " + amt + " " + sched;
    return (f.name || "Your habit") + " for " + amt + " " + sched;
  }
  function renderFormMember(f) {
    var main = '<h1 class="mb-title">New habit</h1>';
    if (!f.picked) {
      var own = -1; L.TEMPLATES.forEach(function (t, i) { if (!t.group && own < 0) own = i; });
      main += '<button type="button" class="mb-btn mb-hbown" data-tpl="' + own + '">+ Create your own</button>';
      var groups = []; L.TEMPLATES.forEach(function (t) { if (t.group && groups.indexOf(t.group) < 0) groups.push(t.group); });
      groups.forEach(function (g) {
        main += '<h2 class="mb-sec mb-hbgrp">' + esc(g) + '</h2><div class="mb-tplgrid" role="group" aria-label="' + esc(g) + '">' + L.TEMPLATES.map(function (t, i) {
          return t.group === g ? '<button type="button" class="mb-tpl" data-tpl="' + i + '"><span class="hb-ic ' + catClass(t.group) + '">' + hicon(t.icon) + "</span><span>" + esc(t.name) + "</span></button>" : "";
        }).join("") + "</div>";
      });
      shell("new", main, null); return;
    }
    var t = L.templateOf(f.template), weekly = f.sched === "weekly", src = !t || !t.group ? "Custom habit" : t.goal === "protein" ? "From your protein calculator" : t.goal === "calories" ? "From your calorie calculator" : "Manual entry";
    main += '<form class="hb-form mb-hbform" data-form="habit" novalidate><section class="mb-card mb-main mb-hbedit">' +
      '<div class="mb-hbname">' + '<span class="hb-ic ' + catClass(t && t.group) + '">' + hicon(f.icon || (t && t.icon) || "check") + "</span>" +
      (S.renaming || !f.name || S.formErrors.name ? '<div class="hb-field" style="flex:1;margin:0"><label class="hb-sr" for="hb-name">Habit name</label><input class="hb-input" id="hb-name" data-f="name" maxlength="60" autocomplete="off" value="' + esc(f.name) + '" placeholder="Name your habit"' + (S.formErrors.name ? ' aria-invalid="true" aria-describedby="err-name"' : "") + ">" + ferr("name") + "</div>"
        : '<div class="mb-hbnm"><b>' + esc(f.name) + "</b><small>" + esc(src) + '</small></div><button type="button" class="mb-hbpen" data-act="rename" aria-label="Rename">' + ICON_PEN + "</button>") + "</div>";
    if (t && t.options) main += '<div class="hb-focus"><span class="hb-label">Focus</span><div class="hb-chips" role="group" aria-label="Focus">' + t.options.map(function (o) {
      return '<button type="button" data-opt="' + esc(o.template) + '" aria-pressed="' + (o.template === f.template) + '">' + esc(o.label) + "</button>"; }).join("") + "</div></div>";
    main += '<div class="hb-field"><span class="hb-label" id="lbl-track">Track by</span>' + seg("Track by", [["binary", "Done / not done"], ["amount", "Amount"]], weekly ? "binary" : f.kind, weekly) + "</div>";
    if (f.kind === "amount" && !weekly) {
      main += '<div class="hb-two"><div class="hb-field"><label for="hb-target">Daily goal</label><div class="hb-unitwrap"><input class="hb-input" id="hb-target" data-f="target" inputmode="numeric" pattern="[0-9]*" value="' + esc(f.target) + '"' + (S.formErrors.target ? ' aria-invalid="true" aria-describedby="err-target"' : "") + "><span>" + esc(f.unit || "") + "</span></div>" + ferr("target") + "</div>" +
        '<div class="hb-field"><label for="hb-quick">Quick add</label><div class="hb-unitwrap"><input class="hb-input" id="hb-quick" data-f="quick_add" inputmode="numeric" pattern="[0-9]*" value="' + esc(f.quick_add) + '"' + (S.formErrors.quick_add ? ' aria-invalid="true" aria-describedby="err-quick_add"' : "") + "><span>" + esc(f.unit || "") + "</span></div>" + ferr("quick_add") + "</div></div>";
      if (!t || !t.group) main += '<div class="hb-field"><label for="hb-unit">Unit</label><input class="hb-input" id="hb-unit" data-f="unit" maxlength="16" value="' + esc(f.unit) + '" placeholder="min, servings, glasses"' + (S.formErrors.unit ? ' aria-invalid="true"' : "") + ">" + ferr("unit") + "</div>";
    }
    main += '<div class="hb-field"><span class="hb-label">Schedule</span>' + seg("Schedule", [["every", "Every day"], ["days", "Pick days"], ["weekly", "Per week"]], f.sched, false);
    if (f.sched === "days") main += dayPick("Scheduled days", f.days) + ferr("days");
    if (weekly) main += '<div class="hb-switchrow"><span class="hb-label">Days per week</span><span class="hb-stepper"><button type="button" data-act="step" data-by="-1" aria-label="Fewer days">−</button><output aria-live="polite">' + esc(f.target) + '</output><button type="button" data-act="step" data-by="1" aria-label="More days">+</button></span></div>' + ferr("target");
    main += "</div>";
    if (t && t.goal === "protein") main += '<p class="hb-goalnote">' + (S.goals && S.goals.protein ? "Linked to your saved protein goal: <b>" + fmtN(S.goals.protein) + " g a day</b>. It follows your profile when you change it there." : 'No protein goal on your profile yet. Get one from the <a href="/protein-calculator-1/">protein calculator</a>, or type your own above.') + "</p>";
    if (t && t.goal === "calories") main += '<p class="hb-goalnote">' + (S.goals && S.goals.calories ? "Linked to your saved calorie goal: <b>" + fmtN(S.goals.calories) + " cal a day</b>. It follows your profile." : 'No calorie goal on your profile yet. Get one from the <a href="/calorie-calculator-tdee/">calorie calculator</a>.') + "</p>";
    main += '<div class="mb-hbpreview"><p class="mb-k">Your habit</p><p>' + esc(habitSentence(f)) + "</p></div></section>";
    f.reminder_enabled = false;                          // push reminders are not part of the members beta
    if (S.formErr) main += '<p class="hb-fielderr" role="alert">' + esc(S.formErr) + "</p>";
    main += '<button type="submit" class="mb-btn' + (S.saving ? " hb-busy" : "") + '">Create habit ' + icon("check", 20) + "</button>" +
      '<p class="mb-center" style="margin:12px 0 0"><button type="button" class="mb-link" data-act="repick">Choose a different habit</button></p></form>';
    shell("new", main, null);
  }
  var ICON_PEN = '<svg viewBox="0 0 8 8" width="20" height="20" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="M5 0h1v1h1v1h1v1h-1v1h-1v1h-1v1h-1v1h-1v1h-3v-3h1v-1h1v-1h1v-1h1v-1h1z"/></svg>';
  function submitForm() {
    var f = S.form, editing = !!S.edit;
    var input = Object.assign({}, f, { cadence: f.sched === "weekly" ? "weekly" : "daily", days: f.sched === "every" ? 127 : f.days });
    var v = L.validateHabit(input);
    S.formErrors = v.errors; S.formErr = "";
    if (!v.ok) { render(); var first = root.querySelector('[aria-invalid="true"], .hb-fielderr'); if (first) (first.focus ? first : root).focus(); return; }
    var payload = v.value;
    S.saving = true; render();
    var p;
    var push = pushOn();
    if (editing) {
      var up = { name: payload.name, icon: payload.icon, color: payload.color };
      if (push) { up.reminder_enabled = payload.reminder_enabled; up.reminder_time = payload.reminder_enabled ? payload.reminder_time : null; }
      var hh = habitById(S.edit.id);
      if (hh.kind === "amount") { up.unit = payload.unit; up.quick_add = payload.quick_add; }
      if (push && hh.cadence === "weekly") up.reminder_days = payload.reminder_days;
      if (payload.target !== S.edit.orig.target) up.target = payload.target;
      if (hh.cadence === "daily" && payload.days !== S.edit.orig.days) up.days = payload.days;
      p = D.update(S.edit.id, up, S.edit.version).then(function () { return { id: S.edit.id }; });
    } else {
      var cp = Object.assign({}, payload, { request_id: f.request_id || uuid(), reminder_time: payload.reminder_enabled ? payload.reminder_time : null });
      if (!push) { delete cp.reminder_enabled; delete cp.reminder_time; delete cp.reminder_days; }
      f.request_id = cp.request_id;
      p = createWithConsent(cp);
    }
    p.then(function (res) {
      S.saving = false;
      var needSetup = push && payload.reminder_enabled && S.device.state !== "connected";
      if (!editing) dropDraft();
      S.form = null; S.edit = null;
      return refresh().then(function () {
        toast(editing ? "Saved." : "Habit created.");
        if (needSetup && !editing) go({ view: "setup" });
        else go(editing ? { view: "habit", habit: res.id } : {});
      });
    }, function (e) {
      S.saving = false; S.formErr = errText(e) + (e.offline ? " Your changes are still here." : ""); render();
    });
  }
  // Health-data consent (X6): creating a habit is a health write. When the database answers consent_required, the
  // shared health sheet (BMAuth.healthConsent, when the page has it) asks once; on "I agree" the SAME habit_create call
  // (same payload and request id) is sent once more, with no second tap. "Not now" (or no sheet on this page) writes
  // nothing and the form keeps everything; the caller shows the consent line. Every create here comes from a tap (Save,
  // Start again), so the sheet is asked with { again: true }: after "Not now", tapping Save again opens it again.
  function isConsent(e) {
    var k = null; try { k = window.BMErrors && window.BMErrors.kind ? window.BMErrors.kind(e) : null; } catch (x) {}
    return k === "consent" || /consent_required/.test(String(e && (e.message || "")) + " " + String(e && e.hint || ""));
  }
  function createWithConsent(payload) {
    return D.create(payload).catch(function (e) {
      if (!isConsent(e)) throw e;
      var A = window.BMAuth;
      if (!A || typeof A.healthConsent !== "function") throw e;
      return Promise.resolve(A.healthConsent({ again: true })).then(function (agreed) { if (!agreed) throw e; return D.create(payload); });
    });
  }

  // ---------- delete, undo an archive, start again ----------
  // Delete: the habit and all of its history, and the XP it earned (habit_delete re-syncs XP). Undo archive: only while
  // archived_on is still tomorrow (the same day). Start again: an older archive comes back as a new habit from today,
  // with the archived habit's settings (reminder off); the archived one stays as history.
  function deleteHabit(h) {
    if (S.deleting) return; S.deleting = true; render();
    D.remove(h.id).then(function () {
      S.deleting = false; S.delAsk = false; S.form = null; S.edit = null; S.formErr = "";
      return refresh().then(function () { refreshXp(); toast("Deleted."); go({}, true); });
    }, function (e) { S.deleting = false; S.formErr = S.archErr = errText(e); render(); });
  }
  function canUndoArchive(h) { return !!(h && h.archived_at && h.archived_on === L.addDays(S.today, 1)); }
  function unarchiveHabit(h) {
    if (S.unarchiving) return; S.unarchiving = true; S.archErr = ""; render();   // a second tap while saving does nothing
    D.unarchive(h.id).then(function (res) {
      if (res && res.xp) S.xp = res.xp;
      return refresh().then(function () { S.unarchiving = false; refreshXp(); toast("Archive undone."); go({ view: "habit", habit: h.id }, true); },
        function (e) { S.unarchiving = false; toast(errText(e)); render(); });
    }, function (e) { S.unarchiving = false; toast(errText(e)); render(); });
  }
  function restartPayload(h) {
    var r = L.revisionAt(S.revs, h.id, L.addDays(h.archived_on || S.today, -1)) || revNow(h);
    var p = { name: h.name, template: h.template || null, icon: h.icon, color: h.color, kind: h.kind, cadence: h.cadence, target: r.target, days: h.cadence === "weekly" ? 127 : r.days, request_id: uuid() };
    if (h.kind === "amount") { p.unit = h.unit; p.quick_add = h.quick_add; }
    if (pushOn()) p.reminder_enabled = false;
    return p;
  }
  function restartHabit(h) {
    if (S.restarting) return; S.restarting = true; S.archErr = ""; render();
    var p = S.restartP && S.restartP.from === h.id ? S.restartP.p : restartPayload(h);
    S.restartP = { from: h.id, p: p };                   // a retry after "Not now" resends the same request
    createWithConsent(p).then(function (res) {
      S.restarting = false; S.restartP = null;
      return refresh().then(function () { refreshXp(); toast("Started again."); go(res && res.id ? { view: "habit", habit: res.id } : {}, true); });
    }, function (e) { S.restarting = false; S.archErr = errText(e); render(); });
  }

  // ---------- progress ----------
  // ---------- progress: a character stat screen ----------
  // XP is decided by the database (20261220000700_habits_xp.sql), never here: 35 per completed habit, up to 3 different habits a day,
  // and 45 once a week for the weekly goal. The page shows the total it's given (S.xp) as a level (L.levelInfo, the
  // one level table). Stats are the last 28 days of each category of built-in habits (Move, Fuel, Focus; habits
  // you make yourself are "Own"); check-ins, perfect days and badges are counted from history.
  var GROUPS = { Move: { label: "Move", icon: "dumbbell" }, Fuel: { label: "Fuel", icon: "plate" }, Focus: { label: "Focus", icon: "book" }, Other: { label: "Own", icon: "star" } };
  function titleFor(n) { return L.LEVELS[n - 1][1]; }
  // both lines under the XP bar: "215 / 900 XP" (what they have in this level), then what's left; at the top
  // level "Max level" and the lifetime total
  function xpLines(pl) { return (pl.max ? "<b>Max level</b><br>" : "<b>" + fmtN(pl.into) + " / " + fmtN(pl.span) + " XP</b><br>") + xpLeft(pl); }
  function xpLeft(pl) { return pl.max ? "Legend · " + fmtN(pl.xp) + " XP total" : fmtN(pl.left) + " XP to level " + (pl.lvl + 1); }
  // Today's XP, apart from the level: "Daily XP 70 / 105" and one pip per habit reward
  function dailyXp() {
    var x = S.xp, t = x && x.today, max = x ? x.rules.daily_rewards : L.XP.daily, n = t ? t.rewards : 0, pips = "";
    for (var i = 0; i < max; i++) pips += '<i class="' + (i < n ? "on" : "") + '"></i>';
    return '<div class="hb-dxp"><span class="hb-dxplbl">Daily XP</span><span class="hb-pips" aria-hidden="true">' + pips + "</span><b>" +
      (t ? fmtN(t.xp) + " / " + fmtN(t.max) : "—") + "</b>" + '<span class="hb-sr">' + (t ? t.xp + " of " + t.max + " XP earned today" : "") + "</span></div>";
  }
  // the account's XP after a change: show what was really earned (never after the cap, never on an undo).
  // The gain is split into what changed: the weekly bonus on its own line, the rest with what caused it.
  var REWARDS = [
    // [kind, name, how often, policy amount, message, where to do it, link text]
    ["weight", "Log your weight", "Once a day", "weight_xp", "Weight logged", "/trending-weight-tracker/", "Log it"],
    ["measure", "Record a body measurement", "Once a month (waist, chest, arms…)", "measure_xp", "Measurement recorded", "/profile/?open=measurements", "Log one"],
    ["profile", "Create a profile", "Once", "profile_xp", "Profile created", "/profile/", "Open"],
    ["first_result", "Save your first calculator result", "Once", "result_xp", "First result saved", "/", "Pick one"]
  ];
  function setXp(next, res) {
    var prev = S.xp; S.xp = next;
    // members beta: a check-off has one confirmation, the Undo bar, which shows the XP that tap really earned
    if (S.member && S.undo && res && res.habit_id === S.undo.h && res.local_date === S.undo.d && res.value > 0) {
      var g = prev && next ? next.total - prev.total : 0;
      S.undo.xp = g > 0 ? "+" + fmtN(g) + " XP" : prev && next && prev.today.rewards >= next.rules.daily_rewards ? "XP maxed" : "";
      return;
    }
    if (!prev || !next || next.total <= prev.total) {
      if (prev && next && res && res.value > 0 && !res.skipped && res.local_date === next.today.date && next.total === prev.total && prev.today.rewards >= next.rules.daily_rewards)
        toast("Done. Today's XP is maxed (" + fmtN(next.today.max) + " / " + fmtN(next.today.max) + ").");
      return;
    }
    toast(xpGainText(prev, next));
  }
  // What a gain was made of: the habits' part ("+70 XP" for two), each reward that became earned with its own amount
  // ("+10 XP · Weight logged"; a reward that counts through its linked habit names the habits' part instead), then
  // the weekly bonus. Parts are joined with ", ".
  function xpGainText(prev, next) {
    var gain = next.total - prev.total, wk = 0, parts = [], rw = [];
    if (prev.week && next.week && prev.week.start === next.week.start && !prev.week.earned && next.week.earned) wk = next.week.bonus;
    var pr = prev.rewards || {}, nr = next.rewards || {}, rwXp = 0, via = "";
    REWARDS.forEach(function (r) {                    // a reward that became earned is named with what it added
      var a = pr[r[0]], b = nr[r[0]];
      if (b && b.earned && !(a && a.earned) && (r[0] !== "weight" || !a || a.date === b.date) && (r[0] !== "measure" || !a || a.month === b.month)) {
        var x = Math.max(0, Math.min(+b.xp || 0, gain - wk - rwXp)); rwXp += x;
        if (x > 0) rw.push("+" + fmtN(x) + " XP · " + r[4]); else via = via || r[4];   // 0: counted in the linked habit
      }
    });
    var rest = gain - wk - rwXp;
    if (rest > 0) parts.push("+" + fmtN(rest) + " XP" + (via ? " · " + via : ""));
    parts = parts.concat(rw);
    if (wk) parts.push("Weekly goal complete! +" + fmtN(wk) + " XP");
    return parts.join(", ");
  }
  // More ways to earn XP, apart from habits (on top of the daily cap): what each is worth and whether it's earned
  function rewardsCard() {
    var x = S.xp, rw = x && x.rewards;
    if (!rw || !S.rewardsOn) return "";                  // no reward triggers on this database: nothing to promise
    var demo = !!D.demoReward;
    var when = { weight: "today", measure: "this month", profile: "", first_result: "" };
    return '<section class="hb-card hb-rewards"><div class="hb-sec" style="margin-top:0"><h2>More ways to earn XP</h2><span>On top of the daily cap</span></div><ul class="hb-rwlist">' +
      REWARDS.map(function (r) {
        var st = rw[r[0]] || {}, amt = x.rules[r[3]] || 0, got = !!st.earned;
        var status = got ? (st.xp < amt ? "Earned " + when[r[0]] + " (counted in a linked habit)" : "Earned" + (when[r[0]] ? " " + when[r[0]] : "")) : "Not yet" + (when[r[0]] ? " " + when[r[0]] : "");
        return '<li class="hb-rw' + (got ? " on" : "") + '"><b class="hb-rwamt">+' + amt + '</b><span class="hb-rwname">' + esc(r[1]) + '<small>' + esc(r[2]) + " · " + esc(status) + "</small></span>" +
          (demo && !got ? '<button type="button" class="hb-btn2" data-act="demoreward" data-k="' + r[0] + '">Try it</button>'
            : !got ? '<a class="hb-btn2" href="' + r[5] + '">' + esc(r[6]) + "</a>" : '<span class="hb-rwok">' + icon("check", 20) + "</span>") + "</li>";
      }).join("") + "</ul>" +
      '<p class="hb-small" style="margin:10px 0 0">Weight and measurements count for entries dated in the last 7 days. If the entry also checks off a linked habit (Log my weight, Take body measurements), only the larger reward counts.' +
      (demo ? " Demo: Try it acts as if you saved one on that page." : "") + "</p></section>";
  }
  // XP answers can come back in any order (one write per habit, each on its own request). Every request that returns
  // XP takes a number when it is sent; only an answer newer than the one on screen is shown, so the figure never goes
  // back to an older state. An older answer is dropped, and once every write has settled the XP is read again.
  function applyXp(x, seq, res, quiet) {
    if (!x) return;
    if (seq > S.xpApplied) { S.xpApplied = seq; if (quiet) S.xp = x; else setXp(x, res); } else S.xpStale = true;
  }
  function xpCatchUp() { if (S.xpStale && !Object.keys(S.q).length) { S.xpStale = false; refreshXp(); } }
  function refreshXp() {
    if (!D.xp) return;
    var seq = ++S.xpSeq;
    D.xp().then(function (x) { if (x) { applyXp(x, seq); render(); } }, function () {});
  }
  function groupOf(h) { var t = L.templateOf(h.template); return t && t.group ? t.group : "Other"; }
  // the level only (Today): from the XP total the database gives
  function level() { return Object.assign(L.levelInfo(S.xp ? S.xp.total : 0), { known: !!S.xp }); }
  // Progress's check-ins, perfect days, weekly goal met and rounded week (H3): the database's part for everything
  // before the window (S.life) plus the page's rules over the loaded window (L.lifetimeStats), so a check-off or its
  // Undo shows at once with no refetch. Until the database's part for this window has arrived (or if it failed), the
  // window's numbers are shown without going below the last complete figures, with an 'Updating…' note.
  function lifetime() {
    return memo("life", (S.histFrom || "") + "|" + (S.life ? S.life.before : ""), function () {
      counted("player");
      var win = L.lifetimeStats(S.habits, S.revs, S.ix, S.pauses, S.histFrom, S.today);
      if (!S.histFrom) { win.updating = false; return win; }
      if (S.life && S.life.before === S.histFrom) { var v = L.combineLifetime(S.life, win); v.updating = false; S.lifeKeep = v; return v; }
      var k = S.lifeKeep || { checks: 0, perfect: 0, weekMet: false, rounded: false };
      return { checks: Math.max(k.checks, win.checks), perfect: Math.max(k.perfect, win.perfect), weekMet: k.weekMet || win.weekMet, rounded: k.rounded || win.rounded, updating: true };
    });
  }
  function player() {
    var x = lifetime();
    return Object.assign(level(), { checks: x.checks, perfect: x.perfect, weekMet: x.weekMet, rounded: x.rounded, updating: !!x.updating });
  }
  function questRate(h) {
    return memo("quest", h.id, function () {
      if (h.cadence === "weekly") { var w = L.weeklyRate(h, S.revs, S.ix, S.pauses, L.addDays(S.today, -83), S.today, S.today); return { rate: w.rate, text: w.met + " of " + w.eligible + " weeks" }; }
      var r = L.dailyRate(h, S.revs, S.ix, L.addDays(S.today, -27), S.today, S.today);
      return { rate: r.rate, text: r.done + " of " + r.eligible + " days" };
    });
  }
  function blocks(rate, cls) {
    // XP bars only show a block once it's fully earned (1,490 / 1,500 isn't a full bar); rates round
    var xpBar = /hb-xp/.test(cls || ""), on = rate == null ? 0 : xpBar ? Math.floor(rate * 10 + 1e-9) : Math.round(rate * 10), h = '<span class="hb-blocks ' + (cls || "") + '" aria-hidden="true">';
    for (var i = 0; i < 10; i++) h += '<i class="' + (i < on ? "on" : "") + '"></i>';
    return h + "</span>";
  }
  function statRows() { return memo("stats", "", statRowsNow); }
  function statRowsNow() {
    var from = L.addDays(S.today, -27), acc = {};
    active().forEach(function (h) {
      var g = groupOf(h), x = acc[g] = acc[g] || { done: 0, n: 0, habits: 0, names: [] };
      x.habits++; x.names.push(h.name);
      if (h.cadence === "weekly") { var w = L.weeklyRate(h, S.revs, S.ix, S.pauses, from, S.today, S.today); x.done += w.met; x.n += w.eligible; }
      else { var r = L.dailyRate(h, S.revs, S.ix, from, S.today, S.today); x.done += r.done; x.n += r.eligible; }
    });
    return ["Move", "Fuel", "Focus", "Other"].filter(function (g) { return g !== "Other" || acc.Other; }).map(function (g) {
      var G = GROUPS[g], x = acc[g], rate = x && x.n ? x.done / x.n : null, val = rate == null ? "—" : Math.round(rate * 100);
      return '<li class="hb-stat' + (x ? "" : " locked") + '"><span class="hb-ab ' + catClass(g) + '">' + hicon(G.icon, 20) + "<span>" + G.label + '</span></span><span class="hb-stlbl">' + esc(x ? x.names.join(" · ") : "No " + G.label.toLowerCase() + " habits yet") + "</span><b>" + val + "</b>" +
        blocks(rate) + '<span class="hb-stsub">' + (x ? (x.n ? x.done + " of " + x.n + " check-ins" : "Nothing finished yet") : "Add a " + G.label + " habit to level this up") + "</span></li>";
    }).join("");
  }
  function badges(pl) {
    var list = [
      ["check", "First step", "Log your first check-in", pl.checks >= 1],
      ["star", "Perfect day", "Finish every habit planned for a day", pl.perfect >= 1],
      ["cal", "Goal week", "Hit a times-per-week goal", pl.weekMet],
      ["heart", "All-rounder", "Move, Fuel and Focus in one week", pl.rounded],
      ["flame", "Century", "100 check-ins", pl.checks >= 100],
      ["chart", "Sleeper Build", "Reach level 5", pl.lvl >= 5]
    ];
    var got = list.filter(function (x) { return x[3]; }).length;
    return { got: got, total: list.length, html: '<ul class="hb-badges">' + list.map(function (x) {
      return '<li class="hb-badge' + (x[3] ? " on" : "") + '"><span class="hb-bicon">' + (x[3] ? icon(x[0], 24) : "?") + "</span><b>" + esc(x[1]) + "</b><span>" + esc(x[2]) + "</span>" +
        '<span class="hb-sr">' + (x[3] ? "Unlocked" : "Locked") + "</span></li>";
    }).join("") + "</ul>" };
  }
  // ---------- time zone: a row on Progress and a card on Today when the phone is on another zone ----------
  function tzLocked() { return !!(S.tzLockedUntil && Date.parse(S.tzLockedUntil) > Date.now()); }
  function tzOffset(tz) {
    try { var p = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" }).formatToParts(new Date()); for (var i = 0; i < p.length; i++) if (p[i].type === "timeZoneName") return p[i].value; } catch (e) {}
    return null;
  }
  var tzList = null;
  function tzZones() {
    if (!tzList) { try { tzList = (Intl.supportedValuesOf ? Intl.supportedValuesOf("timeZone") : []).filter(L.validTz); } catch (e) { tzList = []; } if (tzList.indexOf("UTC") < 0) tzList.unshift("UTC"); }
    return S.tz && tzList.indexOf(S.tz) < 0 ? [S.tz].concat(tzList) : tzList;
  }
  function tzRow() {
    if (!S.tz) return "";
    var body = S.tzEdit
      ? '<label class="hb-label" for="hb-tz">Choose a time zone</label><select class="hb-select hb-tzsel" id="hb-tz">' + tzZones().map(function (z) { return '<option value="' + esc(z) + '"' + (z === S.tz ? " selected" : "") + ">" + esc(z.replace(/_/g, " ")) + "</option>"; }).join("") + "</select>" +
        '<div class="hb-tzbtns"><button type="button" class="hb-btn2" data-act="tz-save">Save</button><button type="button" class="hb-link" data-act="tz-cancel">Cancel</button></div>'
      : '<div class="hb-tzline"><p><b>' + esc(L.tzLabel(S.tz)) + "</b> time</p>" + '<button type="button" class="hb-btn2" data-act="tz-change" aria-label="Change time zone">Change</button></div>';
    return '<section class="hb-card hb-tzrow" aria-labelledby="hb-tzh"><div class="hb-sec" style="margin-top:0"><h2 id="hb-tzh">Time zone</h2><span></span></div>' + body +
      '<p class="hb-small" style="margin:10px 0 0">' + (tzLocked() ? "You can change your time zone again in a few hours." : "Your days start and end at midnight in this time zone.") + "</p></section>";
  }
  function tzCard() {
    var dev = L.deviceTz();
    if (!S.tz || !S.userId || !L.validTz(dev) || dev === S.tz || tzOffset(dev) === tzOffset(S.tz) || get("bm.habits.tzask." + S.userId) === dev) return "";
    var here = L.tzLabel(dev), there = L.tzLabel(S.tz);
    return '<section class="hb-banner hb-tzcard" aria-label="Time zone"><p>Your phone is on <b>' + esc(here) + "</b> time. Your habits use <b>" + esc(there) + "</b> time.</p>" +
      '<div class="hb-tzbtns">' + (tzLocked() ? '<p class="hb-small" style="margin:0">You can change your time zone again in a few hours.</p>' : '<button type="button" class="hb-btn2" data-act="tz-switch" data-tz="' + esc(dev) + '">Switch to ' + esc(here) + "</button>") +
      '<button type="button" class="hb-link" data-act="tz-keep" data-tz="' + esc(dev) + '">Keep ' + esc(there) + "</button></div></section>";
  }
  function renderProgress() {
    var list = S.habits.slice();
    if (!list.length) { shell("progress", '<p class="hb-eyebrow">Player stats</p><h1 class="hb-h1">Your character.</h1><p class="hb-empty" style="margin-top:20px">Add a habit to start earning XP.</p>', null); return; }
    var h = habitById(S.progressHabit) || active()[0] || list[0]; S.progressHabit = h.id;
    var weekly = h.cadence === "weekly", n = S.progressRange, pl = player(), bd = badges(pl), fill = pl.fill;
    var main = S.member ? progressLead(h, pl, bd) : '<p class="hb-eyebrow">Player stats</p><h1 class="hb-h1">Your character.</h1>' +
      '<section class="hb-game" aria-label="Level ' + pl.lvl + ", " + pl.xp + ' XP"><div class="hb-hero"><div class="hb-stage"><div id="hb-char" class="hb-char"></div><span class="hb-beam" aria-hidden="true"></span><span class="hb-ripple" aria-hidden="true"></span></div><div>' +
      '<p class="hb-lv">Level</p><p class="hb-lvnum">' + pl.lvl + '</p><p class="hb-ttl">' + titleFor(pl.lvl) + "</p>" +
      blocks(fill, "hb-xp") + '<p class="hb-xptext">' + xpLines(pl) + "</p></div></div>" + dailyXp() +
      '<div class="hb-counters"><div><b>' + fmtN(pl.xp) + "</b><span>Total XP</span></div><div><b>" + fmtN(pl.checks) + "</b><span>Check-ins</span></div><div><b>" + pl.perfect + "</b><span>Perfect days</span></div><div><b>" + bd.got + "/" + bd.total + "</b><span>Badges</span></div></div></section>";
    main += rewardsCard();
    main += '<section class="hb-card hb-statcard"><div class="hb-sec" style="margin-top:0"><h2>Stats</h2><span>Last 28 days</span></div><ul class="hb-stats">' + statRows() + "</ul></section>";
    main += '<section class="hb-card hb-quests"><div class="hb-sec" style="margin-top:0"><h2>Quest log</h2><span>Tap one to open it</span></div><ul class="hb-qlist">' + list.map(function (x) {
      var q = questRate(x);
      return '<li><button type="button" class="hb-quest' + (x.archived_at ? " archived" : "") + '" data-quest="' + x.id + '" aria-pressed="' + (x.id === h.id) + '">' + hIcon(x) +
        '<span class="hb-qname">' + esc(x.name) + (x.archived_at ? " <small>(archived)</small>" : "") + '<small class="hb-qsub">' + esc(q.text) + "</small></span>" +
        '<b class="hb-qpct">' + (q.rate == null ? "—" : Math.round(q.rate * 100) + "%") + "</b>" + blocks(q.rate, "hb-qbar") + "</button></li>";
    }).join("") + "</ul></section>";
    // the open quest: its rate, counts and history
    main += '<section class="hb-quest-open" id="hb-quest" aria-label="' + esc(h.name) + '"><div class="hb-qhead"><p class="hb-eyebrow" style="margin:0">Quest</p><h2 class="hb-h2">' + esc(h.name) + "</h2></div>" +
      '<div class="hb-filters"><label class="hb-sr" for="hb-pr">Range</label><select class="hb-select" id="hb-pr" data-act="pr">' + (weekly ? [[84, "12 weeks"], [182, "26 weeks"]] : [[28, "28 days"], [56, "8 weeks"], [91, "13 weeks"]]).map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === n ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") + "</select></div>";
    var from = L.addDays(S.today, -(n - 1));
    if (!weekly) {
      var r = L.dailyRate(h, S.revs, S.ix, from, S.today, S.today);
      main += '<section class="hb-rate"><p class="hb-eyebrow">Completion rate</p><p class="hb-big">' + (r.rate == null ? "—" : Math.round(r.rate * 100) + "<small>%</small>") + '</p><p class="hb-small" style="margin:0 0 12px">' + r.done + " of " + r.eligible + " planned check-ins</p>" +
        blocks(r.rate, "hb-ratebar") + "</section>" +
        '<div class="hb-tiles"><div class="hb-tile"><b>' + r.done + '</b><span>Done</span></div><div class="hb-tile"><b>' + r.missed + '</b><span>Missed</span></div><div class="hb-tile"><b>' + r.skipped + "</b><span>Skipped</span></div></div>" +
        '<div class="hb-sec"><h2>Last 28 days</h2><span>' + esc(L.shortDate(L.addDays(S.today, -27)) + " – " + L.shortDate(S.today)) + "</span></div>" + dailyGrid(h, 28) + legend(["done", "missed", "skipped", "partial", "off", "pending"]) +
        '<p class="hb-help" style="margin-top:14px">Rate = completed days ÷ scheduled days that have ended (plus today once it&rsquo;s done). Skipped days don&rsquo;t count toward your rate, and neither do days off or today before it&rsquo;s done.</p>';
    } else {
      var wr = L.weeklyRate(h, S.revs, S.ix, S.pauses, from, S.today, S.today), cur = L.weekStatus(h, S.revs, S.ix, S.pauses, L.weekStart(S.today), S.today);
      main += '<section class="hb-rate"><p class="hb-eyebrow">Weekly success</p><p class="hb-big">' + (wr.rate == null ? "—" : Math.round(wr.rate * 100) + "<small>%</small>") + '</p><p class="hb-small" style="margin:0 0 12px">' + wr.met + " of " + wr.eligible + " full weeks met the goal</p>" +
        blocks(wr.rate, "hb-ratebar") + "</section>" +
        '<div class="hb-tiles"><div class="hb-tile"><b>' + wr.met + '</b><span>Met</span></div><div class="hb-tile"><b>' + (wr.eligible - wr.met) + '</b><span>Not met</span></div><div class="hb-tile"><b>' + wr.paused + "</b><span>Paused</span></div></div>" +
        '<div class="hb-sec"><h2>This week</h2><span>' + cur.sessions + " of " + cur.target + "</span></div>" +
        '<div class="hb-sec"><h2>Recent weeks</h2><span></span></div>' + weeksList(h, Math.round(n / 7)) +
        '<p class="hb-help" style="margin-top:14px">Weekly success counts full Monday–Sunday weeks that have ended, by the week&rsquo;s Sunday. Paused weeks and the practice week are left out. This is separate from daily completion rates.</p>';
    }
    main += "</section>";
    main += '<section class="hb-card hb-badgecard"><div class="hb-sec" style="margin-top:0"><h2>Badges</h2><span>' + bd.got + " of " + bd.total + " unlocked" + (pl.updating ? " · Updating\u2026" : "") + "</span></div>" + bd.html + "</section>" + exportBlock() +
      '<p class="hb-help" style="margin-top:14px">How XP works: each habit you complete earns 35 XP, for up to 3 different habits a day (105 XP). Hitting your weekly goal earns 45 more, once a week. ' +
      (S.rewardsOn ? "Logging your weight (+10 a day), a body measurement (+20 a month), creating your profile (+20) and your first saved calculator result (+20) count on top. " : "") +
      "A missed day never costs XP. Check-ins count for XP on the day or up to 6 days later. Undoing a check-in takes its XP back. Stats are the last 28 days of your Move, Fuel and Focus habits.</p>";
    main += tzRow();
    shell("progress", main, null);
    mountChar(!!S.member);
    levelFx(pl);
  }
  // ---------- the export (H10): 'Download my habit data (CSV)' on Progress ----------
  // The whole history (no date window, paged by BMFetchAll) and the XP ledger, as two CSV files built here
  // (L.habitCsv). Inside Instagram's or TikTok's browser a download doesn't arrive: the files go to the share sheet when
  // it takes files, else the page says to open it in Safari or Chrome, with Copy link.
  var COPY_INAPP_DOWNLOAD = "Downloads don\u2019t work inside Instagram or TikTok. Open this page in Safari or Chrome to download.";
  function exportFiles(x) {
    var c = L.habitCsv(x.data, { today: S.today, awards: x.awards, weeks: x.weeks, rewards: x.rewards, xpTotal: S.xp ? S.xp.total : null });
    return [{ name: "habit-data-" + S.today + ".csv", text: c.entries }, { name: "habits-" + S.today + ".csv", text: c.habits }];
  }
  // members layout, below Badges: the button, and what happened (the in-app browser line with Copy link, or an error)
  function exportBlock() {
    if (!S.member || !D.exportData) return "";
    var m = S.exportMsg, h = '<button type="button" class="mb-btn mb-ghost' + (S.exporting ? " hb-busy" : "") + '" data-act="export"' + (S.exporting ? ' aria-busy="true"' : "") + ">" +
      (S.exporting ? "Preparing\u2026" : "Download my habit data (CSV)") + "</button>";
    if (m && m.inApp) h += '<p class="hb-small hb-exportline" role="status">' + esc(COPY_INAPP_DOWNLOAD) + '</p><button type="button" class="mb-btn mb-ghost" data-act="export-copy">Copy link</button>';
    if (m && m.err) h += '<p class="hb-fielderr" role="alert">' + esc(m.err) + "</p>";
    return h;
  }
  function downloadFile(f) {
    var blob = new Blob([f.text], { type: "text/csv" }), a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = f.name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function exportHabits() {
    if (S.exporting || !D.exportData) return;
    S.exporting = true; S.exportMsg = null; render();
    D.exportData().then(function (x) {
      var files = exportFiles(x), A = window.BMAuth;
      S.exporting = false;
      if (A && A.inApp) return shareOrExplain(files);
      try { files.forEach(downloadFile); S.exportMsg = { ok: true }; } catch (e) { S.exportMsg = { inApp: true }; }
      render();
    }).catch(function (e) { S.exporting = false; S.exportMsg = { err: errText(e) }; render(); });
  }
  function shareOrExplain(files) {
    var fl = null;
    try { if (typeof File === "function") fl = files.map(function (f) { return new File([f.text], f.name, { type: "text/csv" }); }); } catch (e) { fl = null; }
    if (fl && navigator.canShare && navigator.share && navigator.canShare({ files: fl })) {
      return navigator.share({ files: fl, title: "My habit data" }).then(function () { S.exportMsg = { ok: true }; render(); },
        function (e) { S.exportMsg = e && e.name === "AbortError" ? null : { inApp: true }; render(); });
    }
    S.exportMsg = { inApp: true }; render();
  }

  // ---------- the light under the character and the level-up ----------
  // "Soft uplight": the platform and a beam of light under the character get brighter as the XP bar fills
  // (--glow 0..1 on the stage). "Soft ripple": when the level went up since this device last showed it, the old
  // level charges to full, "Level up!" pops with a ripple and a happy face, then the new level and title appear and
  // the bar fills to where it really is. What was last shown is kept per account in localStorage. Reduced motion:
  // no animation, the new level just shows (and a toast says it).
  var fxT = [];
  function levelFx(pl) {
    fxT.forEach(clearTimeout); fxT = [];
    var panel = root.querySelector(".hb-game"), stage = panel && panel.querySelector(".hb-stage");
    if (!stage) return;
    var key = "bm.habits.lv." + (S.userId || "me"), fill = pl.fill, saved = null;
    try { saved = JSON.parse(get(key) || "null"); } catch (e) {}
    // demo page only: ?levelup replays the level-up once (as if the last level shown was one lower)
    if (window.BM_HABITS_DEMO && /[?&]levelup\b/.test(location.search) && !S.demoLevelUp && pl.lvl > 1) { S.demoLevelUp = true; saved = { lvl: pl.lvl - 1, fill: 0.4 }; }
    var save = function () { put(key, JSON.stringify({ lvl: pl.lvl, fill: Math.round(fill * 1000) / 1000 })); };
    var still = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    var bar = panel.querySelector(".hb-xp"), txt = panel.querySelector(".hb-xptext");
    var off = 0;                                          // a redraw part way through a level-up carries on from there
    var at = function (ms, fn) { fxT.push(setTimeout(function () { if (stage.isConnected) fn(); }, Math.max(0, ms - off))); };
    var glow = function (g, ms) { stage.style.transition = ms ? "--glow " + ms + "ms ease" : "none"; stage.style.setProperty("--glow", (Math.round(g * 1000) / 1000).toString()); };
    var blk = function (fl) { return Math.floor(fl * 10 + 1e-9); };
    var setFill = function (fl) { if (bar) [].forEach.call(bar.children, function (b, i) { b.classList.toggle("on", i < blk(fl)); }); };
    var stepFill = function (from, to, ms) {
      var a = blk(from), b = blk(to), n = Math.abs(b - a);
      for (var k = 1; k <= n; k++) (function (k) { at(Math.round(ms * k / n), function () { setFill((a + (b > a ? k : -k)) / 10); }); })(k);
    };
    var showLevel = function (n, flash) {
      var num = panel.querySelector(".hb-lvnum"), ttl = panel.querySelector(".hb-ttl"), lv = panel.querySelector(".hb-dayhero .hb-lv");
      if (num) num.textContent = n;
      if (ttl) ttl.textContent = titleFor(n);
      if (lv) lv.textContent = "Level " + n + " · " + titleFor(n);
      [num, ttl, lv].forEach(function (e) { if (e && flash) { e.classList.remove("hb-newlv"); void e.offsetWidth; e.classList.add("hb-newlv"); } });
    };
    if (!pl.known) { glow(fill); return; }               // XP didn't load: show it, but don't remember it
    var run = S.lvAnim && Date.now() - S.lvAnim.t < 3700 && S.lvAnim.lvl === pl.lvl && !still;
    if (run) { saved = S.lvAnim.saved; off = Date.now() - S.lvAnim.t; }
    var up = saved && saved.lvl < pl.lvl;
    // a decrease (an undo) is never animated
    if (!saved || still || saved.lvl > pl.lvl || (!up && fill < saved.fill)) { glow(fill); save(); if (up) toast("Level up! You're " + titleFor(pl.lvl) + " now."); return; }
    if (!up) {                                            // same level: slide from what was shown to now
      if (Math.abs(saved.fill - fill) < 0.002) { glow(fill); return; }
      glow(saved.fill); setFill(saved.fill); void stage.offsetWidth;
      at(80, function () { glow(fill, 700); stepFill(saved.fill, fill, 600); });
      save(); return;
    }
    // the level-up sequence: 01 start, 02 charge, 03 full, 04 celebrate, 05 new level, 06 ready. Remembered as shown
    // right away, so a reload (or a re-render part way through) never plays it again.
    if (!run) { S.lvAnim = { t: Date.now(), saved: saved, lvl: pl.lvl }; save(); }
    showLevel(saved.lvl); if (txt) txt.style.visibility = "hidden";
    glow(saved.fill); setFill(saved.fill); void stage.offsetWidth;
    at(300, function () { glow(1, 1000); stepFill(saved.fill, 1, 1000); });                       // charge
    at(1500, function () {                                                                          // celebrate
      S.cheerUntil = Date.now() + 2400; if (S.charM) S.charM.express("happy");
      stage.classList.add("hb-celebrate");
      var head = panel.querySelector(".hb-lv");                                 // the heading says it, like the mockup
      if (head) { head.textContent = "Level up!"; head.classList.add("hb-lvupnow"); }
    });
    at(2900, function () {                                                                          // new level
      var head = panel.querySelector(".hb-lv"); if (head) { head.classList.remove("hb-lvupnow"); if (!panel.querySelector(".hb-dayhero")) head.textContent = "Level"; }
      showLevel(pl.lvl, true); setFill(0); glow(0.25, 500);
    });
    at(3700, function () {                                                                          // ready
      stage.classList.remove("hb-celebrate"); if (txt) txt.style.visibility = "";
      glow(fill, 800); stepFill(0, fill, 700);
      toast("Level up! You're " + titleFor(pl.lvl) + " now.");
    });
  }

  // Your character from the site (the profile's when there is one). Like on the profile: a little idle bounce
  // (one art pixel, every 520 ms), a blink every few seconds, now and then a smile, and a cheer after a check-in.
  // Off for reduced motion. Each render mounts it again and restarts its timers.
  var charT = [];
  function mountChar(small) {
    charT.forEach(clearTimeout); charT = [];
    var el = root.querySelector("#hb-char"), C = window.BMCharacters;
    if (!el || !C) return;
    var big = window.matchMedia && matchMedia("(min-width: 960px)").matches, m;
    var cheer = S.cheerUntil && Date.now() < S.cheerUntil;
    try { S.charM = m = C.mount(el, C.normalize(S.character || { id: "tiny" }), { height: small && S.member ? (window.matchMedia && matchMedia("(max-width: 360px)").matches ? 46 : 56) : small ? (big ? 96 : 76) : big ? 180 : 104, expression: cheer ? "happy" : "neutral" }); } catch (e) { return; }
    if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var later = function (fn, ms) { charT.push(setTimeout(function () { if (el.isConnected) fn(); }, ms)); };
    if (cheer) later(function () { m.express("neutral"); }, S.cheerUntil - Date.now());
    var down = false;
    (function bounce() { later(function () { var cv = el.querySelector("canvas.bm-char"); if (cv) { down = !down; cv.style.transform = down ? "translateY(" + (parseFloat(cv.style.height) / cv.height) + "px)" : ""; } bounce(); }, 520); })();
    (function face() {
      later(function () {
        if (S.cheerUntil && Date.now() < S.cheerUntil) { face(); return; }
        if (Math.random() < 0.22) { m.express("happy"); later(function () { m.express("neutral"); }, 1500); }
        else { m.express("blink"); later(function () { m.express("neutral"); }, 140); }
        face();
      }, 2600 + Math.random() * 3400);
    })();
  }

  // ---------- reminders ----------
  var TROUBLE = '<ul style="text-align:left;margin:0;padding-left:20px;color:var(--hb-soft);font-size:15px"><li>Check Focus or Do Not Disturb isn&rsquo;t on.</li><li>iPhone: Settings → Notifications → Habits → Allow Notifications.</li><li>Open Habits from its Home Screen icon (not Safari), then try again.</li><li>Still nothing? Turn off on this device, then reconnect.</li></ul>';
  function deviceCard() {
    var d = S.device, lbl = esc(d.label || "device");
    var card = function (cls, title, text, action) { return '<div class="hb-device ' + cls + '"><span class="hb-ic ' + (cls === "ok" ? "mint" : "lavender") + '">' + icon("phone") + '</span><div style="flex:1;min-width:0"><b>' + title + "</b><p>" + text + "</p></div>" + (action || "") + "</div>"; };
    switch (d.state) {
      case "connected": return card("ok", "This " + lbl, "● Connected", icon("check", 22));
      case "install": return card("warn", "Add to your Home Screen", "On iPhone, reminders work from the Habits icon.", "") + '<p style="margin-top:10px"><a class="hb-btn wide" href="' + href({ view: "setup" }) + '">Set up this iPhone</a></p>';
      case "not_requested": return card("warn", "Finish reminder setup", "Reminders aren&rsquo;t on for this " + lbl + " yet.", "") + '<p style="margin-top:10px"><a class="hb-btn wide" href="' + href({ view: "setup" }) + '">Enable reminders</a></p>';
      case "denied": return card("warn", "Notifications are off for Habits", P.isIOS ? "Turn them on in Settings → Notifications → Habits → Allow Notifications, then come back." : "Allow notifications for this site in your browser&rsquo;s site settings, then come back.", "") +
        '<p style="margin-top:10px"><button type="button" class="hb-btn2 wide" data-act="recheck">I&rsquo;ve turned them on</button></p>';
      case "no_subscription": case "save_failed": case "off_here":
        return card("warn", d.state === "off_here" ? "Off on this " + lbl : "Not connected", d.state === "save_failed" ? "This " + lbl + " has permission, but saving the connection failed." : d.state === "off_here" ? "Reminders are turned off here." : "Permission is on, but this " + lbl + " isn&rsquo;t connected.", "") +
          '<p style="margin-top:10px"><button type="button" class="hb-btn wide" data-act="enable">' + (d.state === "save_failed" ? "Retry" : d.state === "off_here" ? "Turn on again" : "Reconnect") + "</button></p>";
      case "unsupported": return card("warn", "This browser can&rsquo;t get reminders", P.isIOS ? "iPhone reminders need iOS 16.4 or newer, from a Home Screen icon." : "Try Chrome, Edge or Firefox, or an iPhone with iOS 16.4+.", "");
      case "unconfigured": return card("warn", "Reminders aren&rsquo;t set up yet", "Habits still track normally.", "");
      case "offline": return card("warn", "You&rsquo;re offline", "Connect to check this device.", '<button type="button" class="hb-btn2" data-act="recheck">Retry</button>');
      default: return card("", "Checking this device&hellip;", "", "");
    }
  }
  function renderReminders() {
    var s = S.settings || {}, d = S.device, devTz = L.deviceTz();
    var main = '<p class="hb-eyebrow">Your schedule</p><h1 class="hb-h1">Reminders.</h1><p class="hb-sub">A nudge when you need it.</p>' + deviceCard();
    if (d.elsewhere && d.state !== "connected") main += '<p class="hb-small" style="margin:8px 4px 0">Connected on ' + d.elsewhere + " other device" + (d.elsewhere > 1 ? "s" : "") + ", not this one.</p>";
    main += '<div class="hb-panel"><div class="hb-switchrow"><span class="hb-label" id="lbl-all">Phone reminders</span><button type="button" class="hb-switch" role="switch" aria-labelledby="lbl-all" aria-checked="' + !s.reminders_paused + '" data-act="pause-all"></button></div>' +
      '<div class="hb-kv"><span>Time zone</span><span><b style="font-weight:500">' + esc(L.tzLabel(S.tz)) + "</b>" + (devTz !== S.tz && L.validTz(devTz) ? ' <button type="button" class="hb-link" data-act="use-tz" data-tz="' + esc(devTz) + '">Use ' + esc(L.tzLabel(devTz)) + "</button>" : "") + "</span></div>" +
      '<div class="hb-switchrow"><span class="hb-label" id="lbl-names">Show habit names on the Lock Screen</span><button type="button" class="hb-switch" role="switch" aria-labelledby="lbl-names" aria-checked="' + !!s.show_names + '" data-act="names"></button></div></div>';
    if (s.reminders_paused) main += '<p class="hb-small" style="margin:8px 4px 0">All reminders are paused. Your habits still track as normal.</p>';
    if (d.state === "connected") {
      var t = S.test;
      main += '<div class="hb-testbox">';
      if (!t || t.state === "idle") main += '<button type="button" class="hb-btn2 wide" data-act="test">' + icon("bell", 18) + " Send test notification</button>";
      else if (t.state === "sending") main += '<button type="button" class="hb-btn2 wide hb-busy" aria-busy="true">Sending&hellip;</button>';
      else if (t.state === "sent") main += '<button type="button" class="hb-btn2 wide" data-act="test">' + icon("bell", 18) + ' Send another</button><p role="status">Test sent — did it arrive?</p><p><button type="button" class="hb-link" data-act="test-yes">Yes, I received it ' + icon("check", 16) + '</button> <button type="button" class="hb-link" data-act="test-no">I didn&rsquo;t get it</button></p>';
      else if (t.state === "yes") main += '<p role="status"><b>Great.</b> Reminders on this ' + esc(d.label || "device") + " are working.</p>";
      else if (t.state === "no") main += '<p role="status"><b>Let&rsquo;s check a few things.</b></p>' + TROUBLE + '<button type="button" class="hb-btn2 wide" data-act="test">Send another test</button>';
      else if (t.state === "error") main += '<p role="alert">' + esc(t.msg) + '</p><button type="button" class="hb-btn2 wide" data-act="' + (t.code === "subscription_gone" ? "enable" : "test") + '">' + (t.code === "subscription_gone" ? "Reconnect" : "Retry") + "</button>";
      main += "</div>";
    }
    var withR = active().filter(function (h) { return h.reminder_enabled; }), without = active().filter(function (h) { return !h.reminder_enabled; });
    main += '<div class="hb-sec"><h2>Your reminders</h2><span></span></div>';
    if (!withR.length) main += '<p class="hb-empty">No reminders yet. Turn on &ldquo;Remind me&rdquo; when you add or edit a habit.</p>';
    else main += '<ul class="hb-rlist">' + withR.map(function (h) {
      var k = "rem|" + h.id;
      return '<li>' + hIcon(h) + '<div><button type="button" class="hb-name" data-act="open" data-h="' + h.id + '">' + esc(h.name) + '</button><span class="hb-meta">' + esc(h.cadence === "weekly" ? L.daysLabel(h.reminder_days) : scheduleText(h)) + (h.reminder_paused ? " · paused" : "") + "</span></div>" +
        '<label class="hb-sr" for="t-' + h.id + '">Reminder time for ' + esc(h.name) + '</label><input class="hb-time" type="time" id="t-' + h.id + '" data-act="rtime" data-h="' + h.id + '" value="' + esc(String(h.reminder_time).slice(0, 5)) + '" step="60">' +
        '<div class="hb-rtools"><button type="button" class="hb-link" data-act="rpause" data-h="' + h.id + '" data-on="' + (h.reminder_paused ? 0 : 1) + '">' + (h.reminder_paused ? "Resume reminders" : "Pause reminders for this habit") + "</button>" +
        (S.errors[k] ? '<span class="hb-fielderr" role="alert">' + esc(S.errors[k].msg) + "</span>" : "") + "</div></li>";
    }).join("") + "</ul>";
    if (without.length) main += '<p class="hb-small" style="margin-top:10px">No reminder: ' + without.map(function (h) { return '<a class="hb-link" href="' + href({ view: "edit", habit: h.id }) + '">' + esc(h.name) + "</a>"; }).join(", ") + "</p>";
    if (d.state === "connected") main += '<p style="margin-top:18px"><button type="button" class="hb-btn2 danger" data-act="device-off">Turn off on this device</button></p>';
    main += '<p class="hb-small" style="margin-top:18px">Focus settings and connectivity can delay notifications. Reminders arrive close to the time you set, not to the second, and are skipped if they&rsquo;d be more than 30 minutes late.</p>';
    shell("reminders", main, null);
  }

  // ---------- iPhone setup ----------
  function renderSetup() {
    var d = S.device;
    if (d.state === "install") {
      shell("setup", '<a class="hb-link" href="' + href({ view: "reminders" }) + '" style="padding:0;display:inline-flex;align-items:center">' + icon("back", 18) + " Back</a>" +
        '<p class="hb-eyebrow" style="margin-top:12px">iPhone setup · 1 of 2</p><h1 class="hb-h1">Your reminder.<br>On your phone.</h1>' +
        '<p class="hb-sub">Add Habits to your Home Screen to receive habit reminders. Your habit is already saved.</p>' +
        '<ol class="hb-steps"><li><b>Open in Safari</b><span>You&rsquo;re here. Tap Share ' + icon("share", 16) + ' (tap ••• first if you don&rsquo;t see it).</span></li>' +
        "<li><b>Add to Home Screen</b><span>Choose Add to Home Screen, then Add.</span></li>" +
        "<li><b>Open the new icon</b><span>Launch Habits from your Home Screen and sign in there.</span></li>" +
        "<li><b>Enable reminders</b><span>Tap Enable reminders, then Allow.</span></li></ol>" +
        '<div class="hb-tip"><p><b>If you see &ldquo;Open as Web App&rdquo;</b></p><p class="hb-small">Leave it switched on before tapping Add.</p></div>' +
        '<div class="hb-device"><img src="/habits/icon-180.png" width="52" height="52" alt="" style="border-radius:12px"><div><b>Habits</b><p>Your new Home Screen icon</p></div></div>' +
        '<p class="hb-small hb-center" style="margin-top:22px">Already added? Open the Habits icon.</p>' +
        '<details class="hb-details hb-card"><summary>Need help?</summary><ul style="margin:6px 0 0;padding-left:20px;color:var(--hb-soft)"><li>Use Safari. Other browsers on iPhone can&rsquo;t add it with notifications.</li><li>You need iOS 16.4 or newer (Settings → General → About).</li><li>The Home Screen app keeps its own sign-in, so you may need to sign in again there (an email code works best).</li></ul></details>', null);
      return;
    }
    var main = '<a class="hb-link" href="' + href({ view: "reminders" }) + '" style="padding:0;display:inline-flex;align-items:center">' + icon("back", 18) + " Back</a>" +
      '<p class="hb-eyebrow hb-center" style="margin-top:12px">' + (P.isIOS ? "iPhone setup · 2 of 2" : "Reminder setup") + "</p>";
    if (d.state === "connected") {
      main += '<div class="hb-bell">' + icon("check", 48) + '</div><h1 class="hb-h1 hb-center">You&rsquo;re set.</h1><p class="hb-sub hb-center">This ' + esc(d.label || "device") + " is connected. Send a test to make sure it arrives.</p>" +
        '<p style="margin-top:22px"><a class="hb-btn wide" href="' + href({ view: "reminders" }) + '">Send a test notification</a></p>';
    } else if (d.state === "unsupported" || d.state === "unconfigured" || d.state === "offline") {
      main += deviceCard();
    } else {
      main += '<div class="hb-bell">' + icon("bell", 48) + '</div><h1 class="hb-h1 hb-center">One last step.</h1><p class="hb-sub hb-center">Let Bodymath remind you at the times you choose.</p>' +
        '<div class="hb-example" aria-hidden="true"><div class="top"><span>Habits</span><span>now</span></div><b>Bodymath</b><span>Your habit reminder is ready.</span></div><p class="hb-small hb-center" style="margin:0">Example notification</p>' +
        '<ul class="hb-ticks"><li>' + icon("check", 20) + "Your schedule, your time.</li><li>" + icon("check", 20) + "Finished habits stay quiet.</li><li>" + icon("check", 20) + "Change reminders anytime.</li></ul>" +
        (d.state === "denied" ? deviceCard() : '<button type="button" class="hb-btn wide" data-act="enable"' + (S.swReady ? "" : ' aria-disabled="true"') + ">Enable reminders " + icon("bell", 20) + '</button><p class="hb-small hb-center">' + (P.isIOS ? "Then choose Allow in the iPhone prompt." : "Then choose Allow when your browser asks.") + "</p>") +
        (d.state === "save_failed" ? '<p class="hb-fielderr" role="alert">Permission is on, but saving the connection failed. Tap Enable reminders to retry.</p>' : "");
    }
    shell("setup", main, null);
  }

  // ---------- render ----------
  var lastView = null;
  // the element that has focus, described so the same control can get it back after a redraw
  function focusKey(el) {
    if (!el || el === document.body || !root.contains(el)) return null;
    if (el.id) return "#" + el.id;
    var d = el.dataset || {};
    return [el.tagName, d.act, d.h, d.d, d.seg, d.v, d.daybit, d.tpl, d.icon, d.color, d.nav, d.k].join("|");
  }
  function restoreFocus(key, sel) {
    if (!key) return;
    var el = null;
    if (key[0] === "#") el = document.getElementById(key.slice(1));
    else { var all = root.querySelectorAll("button, a, input, select"); for (var i = 0; i < all.length; i++) if (focusKey(all[i]) === key) { el = all[i]; break; } }
    if (!el) el = focusFallback(key);
    if (!el) return;
    el.focus({ preventScroll: true });
    if (sel && el.setSelectionRange) try { el.setSelectionRange(sel[0], sel[1]); } catch (e) {}
  }
  // The focused control went away (an Undo in the row or in the Undo bar, a row that moved): keyboard focus goes to
  // that habit's own check (or +amount, or session button) for that day, not back to the top of the page.
  function focusFallback(key) {
    var parts = String(key).split("|"), h = parts[2], d = parts[3];
    if (!h || !d) return null;
    var sel = '[data-h="' + h.replace(/"/g, "") + '"][data-d="' + d.replace(/"/g, "") + '"]';
    return root.querySelector(".hb-check" + sel) || root.querySelector(".hb-plus" + sel) || root.querySelector('[data-act="session"]' + sel);
  }
  function render(focus) {
    var ae = document.activeElement, fk = focus ? null : focusKey(ae), sel = null;
    try { if (ae && ae.selectionStart != null) sel = [ae.selectionStart, ae.selectionEnd]; } catch (e) {}
    draw(focus);
    restoreFocus(fk, sel);
  }
  function draw(focus) {
    var p = q(), view = p.view || (p.habit ? "habit" : "today");
    if ((view === "reminders" || view === "setup") && !pushOn()) { history.replaceState(null, "", href({})); view = "today"; }   // push off: no such pages
    // no screen shows a day outside the loaded history (H3): an older ?date= becomes the oldest day that can be changed
    if ((view === "today" || view === "habit") && S.today && L.isDate(p.date || "") && p.date < editFrom()) {
      var o = { view: p.view, habit: p.habit, date: editFrom() }; history.replaceState(null, "", href(o)); p = q();
    }
    if (view === "habit") renderHabit();
    else if (view === "new" || view === "edit") renderForm();
    else if (view === "progress") renderProgress();
    else if (view === "reminders") renderReminders();
    else if (view === "setup") renderSetup();
    else renderToday();
    if (focus && view !== lastView) { var m = document.getElementById("hb-main"); if (m) m.focus({ preventScroll: true }); window.scrollTo(0, 0); }
    lastView = view;
  }

  // ---------- actions ----------
  function mutate(k, fn, after) {
    S.busy[k] = true; delete S.errors[k]; render();
    var run = function () {
      var seq = ++S.xpSeq;
      S.mut[k] = (S.mut[k] || 0) + 1;
      return fn().then(function (res) {
        delete S.busy[k];
        if (res && res.habit_id) {
          if (res.conflict) toast(conflictCopy(habitById(res.habit_id)));
          if (res.value > 0 && !res.skipped) S.cheerUntil = Date.now() + 2200;   // the character cheers
          putEntry(res);
        }
        if (after) after(res);
        if (res && res.xp) applyXp(res.xp, seq, res); else refreshXp();
        mutDone(k, res);
        xpCatchUp();
        render();
      }, function (e) {
        delete S.busy[k];
        S.errors[k] = { msg: rowErrText(e), retry: function () { S.busy[k] = true; delete S.errors[k]; render(); run(); } };
        mutDone(k, null);
        xpCatchUp();
        render();
      });
    };
    S.errors[k] = null; run();
  }
  // ---------- check-offs: one write queue per habit and day ----------
  // Every tap is recorded as an intent (done or not, or an amount to add) and shown at once (members layout). Only one
  // write per habit and day is on its way at a time; the next one is sent with the version the last answer returned,
  // so a quick Undo, a double tap or keyboard repeats end on the last intent instead of a false conflict.
  // S.q[k] = { inflight, sending (the op on its way), want (done intent not sent yet), addPend (amount not sent yet),
  //            inflightDelta, setTo (exact amount not sent yet), confirmed (the server's last answer) }
  function entryCopy(e) { return e ? { habit_id: e.habit_id, local_date: e.local_date, value: e.value, skipped: !!e.skipped, version: e.version || 0 } : null; }
  function qFor(h, date) {
    var k = h.id + "|" + date;
    if (!S.q[k]) { var e = L.entryOf(S.ix, h.id, date); S.q[k] = { k: k, h: h, d: date, inflight: false, sending: null, want: null, addPend: 0, inflightDelta: 0, setTo: null, confirmed: e ? entryCopy({ habit_id: h.id, local_date: date, value: e.value, skipped: e.skipped, version: e.version }) : null }; }
    return S.q[k];
  }
  function pendingQ(Q) { return Q.inflight || !!Q.flush || Q.want !== null || Q.addPend > 0 || Q.setTo !== null; }
  // what the row shows while writes are on their way: the latest intent on top of the server's last answer
  function shownQ(Q) {
    if (Q.flush) return Object.assign({}, Q.flush.shown, { version: Q.confirmed ? Q.confirmed.version : 0 });   // sent on leaving
    var c = Q.confirmed || { value: 0, skipped: false, version: 0 }, v, sk = c.skipped, s = Q.sending;
    var done = Q.want !== null ? Q.want : s && s.fn === "done" ? s.want : null;
    if (done !== null) { v = done ? 1 : 0; if (done) sk = false; }
    else {
      v = Q.setTo !== null ? Q.setTo : s && s.fn === "amount" ? s.value : c.value + Q.inflightDelta;
      v = Math.min(1000000, Math.max(0, v + Q.addPend));
    }
    return { habit_id: Q.h.id, local_date: Q.d, value: v, skipped: sk, version: c.version };
  }
  function showQ(Q) { if (S.member) putEntry(shownQ(Q)); }      // the classic layout shows only what the server confirmed
  function dropEntry(id, date) { S.entries = S.entries.filter(function (x) { return !(x.habit_id === id && x.local_date === date); }); reindex(); }
  // a check-off tapped while another write for the same habit and day (a skip) is on its way waits for its answer,
  // then goes with that answer's version
  function mutDone(k, res) {
    if (S.mut[k] > 1) { S.mut[k]--; return; }
    delete S.mut[k];
    var Q = S.q[k]; if (!Q) return;
    if (res && res.habit_id) Q.confirmed = entryCopy(res);
    showQ(Q); pump(Q);
  }
  function pump(Q) {
    if (Q.inflight || Q.flush || S.mut[Q.k]) return;
    if (Q.want !== null) { var want = Q.want; Q.want = null; return send(Q, { fn: "done", want: want }); }
    if (Q.setTo !== null) { var to = Q.setTo; Q.setTo = null; return send(Q, { fn: "amount", value: to }); }
    if (Q.addPend > 0) { var dl = Q.addPend; Q.addPend = 0; return send(Q, { fn: "add", delta: dl, req: uuid() }); }
    settleQ(Q);
  }
  function send(Q, op) {
    var c = Q.confirmed, ver = c ? c.version : 0, seq = ++S.xpSeq, h = Q.h, d = Q.d, p;
    Q.inflight = true; Q.sending = op; if (op.fn === "add") Q.inflightDelta = op.delta;
    S.busy[Q.k] = true; delete S.errors[Q.k];
    if (op.fn === "done") p = D.setDone(h.id, d, op.want, ver);
    else if (op.fn === "add") p = D.addAmount(h.id, d, op.delta, op.req);     // a retry resends the same request id
    else p = D.setAmount(h.id, d, op.value, ver);
    p.then(function (res) { answered(Q, op, res, seq); }, function (e) { failedQ(Q, op, e); });
  }
  function answered(Q, op, res, seq) {
    Q.inflight = false; Q.sending = null; Q.inflightDelta = 0;
    if (res && res.habit_id) { Q.confirmed = entryCopy(res); S.known[Q.k] = Q.confirmed; }
    var newer = Q.want !== null || Q.addPend > 0 || Q.setTo !== null;   // a tap made while this write was on its way
    if (Q.want !== null && res && res.habit_id && Q.want === (res.value > 0)) Q.want = null;   // already what was asked
    var more = pendingQ(Q);
    if (res && res.xp) applyXp(res.xp, seq, res, more);              // (no XP notice for a state already replaced)
    if (more) { showQ(Q); pump(Q); render(); return; }               // a newer intent: send it with this answer's version
    if (res && res.conflict && !newer) toast(conflictCopy(Q.h));     // a real second writer, and nothing newer here
    if (res && res.habit_id && res.value > 0 && !res.skipped && res.changed !== false) S.cheerUntil = Date.now() + 2200;   // the character cheers
    settleQ(Q);
  }
  function settleQ(Q) {
    if (S.q[Q.k] === Q) delete S.q[Q.k];
    delete S.busy[Q.k];
    if (Q.confirmed) putEntry(Q.confirmed);
    xpCatchUp();
    render();
  }
  function failedQ(Q, op, e) {
    // back to what the server last confirmed; whatever was still waiting is dropped, and Retry repeats the last intent
    var last = op.fn === "done" && Q.want !== null ? { fn: "done", want: Q.want } : op.fn === "add" ? op : op.fn === "amount" && Q.setTo !== null ? { fn: "amount", value: Q.setTo } : op;
    // a failed quick add keeps the taps made behind it: Retry sends the failed batch (same request id), then those
    var held = op.fn === "add" && Q.setTo === null ? Q.addPend : 0;
    Q.inflight = false; Q.sending = null; Q.want = null; Q.addPend = 0; Q.inflightDelta = 0; Q.setTo = null;
    if (S.q[Q.k] === Q) delete S.q[Q.k];
    delete S.busy[Q.k];
    if (Q.confirmed) putEntry(Q.confirmed); else dropEntry(Q.h.id, Q.d);
    if (S.undo && S.undo.h === Q.h.id && S.undo.d === Q.d) { S.undo = null; clearTimeout(S.undoT); dropUndoBar(); }
    var h = Q.h, d = Q.d;
    S.errors[Q.k] = { msg: rowErrText(e), retry: function () { retryQ(h, d, last, held); } };
    xpCatchUp();
    render();
  }
  function retryQ(h, d, op, held) {
    delete S.errors[h.id + "|" + d];
    if (op.fn === "done") return setDone(h, d, op.want);
    var Q = qFor(h, d);
    if (op.fn === "amount") { Q.setTo = op.value; Q.addPend = 0; }
    else if (Q.inflight || Q.flush) Q.addPend += op.delta + (held || 0);
    else { send(Q, op); Q.addPend += held || 0; showQ(Q); render(); return; }   // the same delta and request id: counted once; then the held taps
    showQ(Q); pump(Q); render();
  }
  // the Undo bar goes; if it had keyboard focus, focus moves to its habit's check
  function dropUndoBar() {
    var u = root.querySelector(".mb-hbundo"); if (!u) return;
    var b = u.querySelector("button"), had = b && document.activeElement === b, k = had ? focusKey(b) : null;
    u.remove();
    if (k) { var f = focusFallback(k); if (f) f.focus({ preventScroll: true }); }
  }
  function setDone(h, date, on) {
    var k = h.id + "|" + date;
    if (S.member) {                                      // members: the tick shows at once; a failed save puts it back
      var row0 = root.querySelector('[data-row="' + k + '"]');
      if (row0) S.flip = { k: k, top: row0.getBoundingClientRect().top, t0: performance.now() };
      if (on) { S.undo = { h: h.id, d: date, until: Date.now() + 5000 }; clearTimeout(S.undoT); S.undoT = setTimeout(function () { S.undo = null; dropUndoBar(); }, 5000); }
      else { S.undo = null; var tn = document.querySelector(".hb-toast"); if (tn) tn.hidden = true; }   // the reward goes with it
    }
    var Q = qFor(h, date);
    delete S.errors[k];
    Q.want = on; showQ(Q);
    pump(Q); render();
  }
  function addAmount(h, date) {
    var Q = qFor(h, date);
    delete S.errors[Q.k];
    Q.addPend += h.quick_add; showQ(Q);
    pump(Q); render();
  }
  function setAmount(h, date, v) {
    var Q = qFor(h, date);
    delete S.errors[Q.k];
    Q.setTo = v; Q.addPend = 0; showQ(Q);
    pump(Q); render();
  }
  // ---------- leaving the page with taps still queued behind a write ----------
  // Leaving (beforeunload, pagehide, or the tab going to the background): every intent still waiting behind a write on its way is sent at
  // once with fetch keepalive, which the browser finishes after the page is gone, and with no expected version, so the
  // server ends on the last intent even when the write ahead of it lands first. If the page stays, the answers come back
  // here like any other: the row settles on whichever answer is newer.
  function leaveOp(Q) {
    if (Q.want !== null) { var w = Q.want; Q.want = null; return { op: { fn: "done", want: w }, call: { fn: "habit_set_done", args: { p_habit: Q.h.id, p_date: Q.d, p_done: w, p_expected_version: null } } }; }
    if (Q.setTo !== null) { var v = Math.min(1000000, Math.max(0, Q.setTo + Q.addPend)); Q.setTo = null; Q.addPend = 0; return { op: { fn: "amount", value: v }, call: { fn: "habit_set_amount", args: { p_habit: Q.h.id, p_date: Q.d, p_value: v, p_expected_version: null } } }; }
    if (Q.addPend > 0) { var dl = Q.addPend, req = uuid(); Q.addPend = 0; return { op: { fn: "add", delta: dl, req: req }, call: { fn: "habit_add_amount", args: { p_habit: Q.h.id, p_date: Q.d, p_delta: dl, p_request: req } } }; }
    return null;
  }
  function flushQueues() {
    if (!D.flush) return;
    var list = [];
    Object.keys(S.q).forEach(function (k) {
      // a queue with nothing on its way has already sent, unless it waits behind a skip/unskip of the same day
      var Q = S.q[k]; if ((!Q.inflight && !S.mut[Q.k]) || Q.flush) return;
      var shown = shownQ(Q), x = leaveOp(Q); if (!x) return;
      Q.flush = { op: x.op, shown: shown }; list.push({ Q: Q, call: x.call });
    });
    if (!list.length) return;
    var ps = D.flush(list.map(function (x) { return x.call; }));
    list.forEach(function (x, i) { var Q = x.Q, seq = ++S.xpSeq; ps[i].then(function (res) { flushed(Q, res, seq); }, function (e) { flushFailed(Q, e); }); });
  }
  function flushed(Q, res, seq) {
    Q.flush = null;
    if (res && res.habit_id && (!Q.confirmed || (res.version || 0) >= (Q.confirmed.version || 0))) { Q.confirmed = entryCopy(res); S.known[Q.k] = Q.confirmed; }
    if (res && res.xp) applyXp(res.xp, seq, res, true);
    if (!Q.inflight) { if (pendingQ(Q)) { showQ(Q); pump(Q); render(); } else settleQ(Q); }
    else render();
  }
  function flushFailed(Q, e) {
    var op = Q.flush.op; Q.flush = null;
    if (Q.inflight) {                                     // the page is still here: send it the normal way after the answer
      if (op.fn === "done") { if (Q.want === null) Q.want = op.want; }
      else if (op.fn === "amount") { if (Q.setTo === null) Q.setTo = op.value; }
      else Q.addPend += op.delta;
      return;
    }
    failedQ(Q, op, e);
  }
  // (beforeunload too: a navigation can cancel the write on its way before pagehide fires, which would drop the queue)
  window.addEventListener("beforeunload", flushQueues);
  window.addEventListener("pagehide", flushQueues);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") flushQueues(); });
  // a reload of everything (visibility, online, midnight, after archive) must not undo what is still on its way:
  // rows with a write in flight keep their intent unless the server already has a newer write from elsewhere, and
  // no row goes back to a version older than an answer this page has already had
  function mergeLocal() {
    var at = {};
    S.entries.forEach(function (x, i) { at[x.habit_id + "|" + x.local_date] = i; });
    var put1 = function (k, e) { if (at[k] != null) S.entries[at[k]] = e; else { at[k] = S.entries.length; S.entries.push(e); } };
    Object.keys(S.known).forEach(function (k) {
      var kn = S.known[k], sr = at[k] != null ? S.entries[at[k]] : null;
      if (!habitById(kn.habit_id)) { delete S.known[k]; return; }
      if (!sr || (sr.version || 0) < kn.version) put1(k, entryCopy(kn));
    });
    Object.keys(S.q).forEach(function (k) {
      var Q = S.q[k]; if (!pendingQ(Q)) return;
      var sr = at[k] != null ? S.entries[at[k]] : null, base = Q.confirmed ? Q.confirmed.version : 0;
      if (sr && (sr.version || 0) > base + (Q.inflight ? 1 : 0)) return;     // newer from elsewhere: its answer will settle it
      if (S.member) put1(k, shownQ(Q));
    });
  }
  // ---------- a page left open past midnight ----------
  // Today moves on by itself (every 30 s while the page is visible, when it becomes visible, and before any check-off),
  // and a tap on the old day's row in that moment is not logged to the old date.
  // The day moves on only when the server agrees (habit_me.today): a device clock a little ahead of the server's around
  // midnight would otherwise show a day the server can't log yet. While the server is asked, taps on the old day's rows
  // are held back (returns true); if the server's day hasn't changed, it isn't asked again for a minute and the page
  // stays on the server's day. No answer (offline): the device's clock decides, as before.
  function rollover() {
    if (!S.loaded || !S.tz) return false;
    var t = L.todayIn(S.tz);
    if (!S.today || t <= S.today) return false;           // only ever forward
    var a = S.dayAsk;
    if (a && a.t === t) { if (a.pending) return true; if (Date.now() - a.at < 60000) return false; }
    var ask = S.dayAsk = { t: t, pending: true, at: Date.now() }, from = S.today;
    Promise.resolve(D.me ? D.me() : null).then(function (me) { return me && me.today ? me : null; }, function () { return null; }).then(function (me) {
      ask.pending = false; ask.at = Date.now();
      if (S.today !== from) return;                       // moved on meanwhile (a reload, a time zone change)
      var next = me ? me.today : t;
      if (!(next > S.today)) { render(); return; }        // the server's day hasn't changed yet
      var wasToday = !q().date, onList = wasToday && (q().view || "today") === "today";
      if (me) applyMe(me); else S.today = next;
      S.dayAsk = null; S.undo = null; S.flip = null;
      render();
      refresh().then(function () { refreshXp(); render(); if (wasToday) toast(onList ? COPY_NEW_DAY : COPY_NEW_DAY_ELSEWHERE); }, function () { render(); });
    });
    return true;
  }
  var rollT = 0;
  function rollTimer() { clearInterval(rollT); rollT = 0; if (document.visibilityState === "visible") rollT = setInterval(rollover, 30000); }

  root.addEventListener("click", function (ev) {
    var a = ev.target.closest("[data-nav]");
    if (a && a.tagName === "A" && !ev.metaKey && !ev.ctrlKey) {
      ev.preventDefault();
      var u = new URL(a.href); var o = {}; u.searchParams.forEach(function (v, k) { o[k] = v; }); go(o); return;
    }
    var b = ev.target.closest("button"); if (!b || !root.contains(b)) return;
    var act = b.dataset.act, h = b.dataset.h ? habitById(b.dataset.h) : null, d = b.dataset.d;
    if (act === "done" || act === "undo" || act === "add" || act === "session" || act === "skip" || act === "unskip") {
      var was = S.today;                                 // past midnight: the day moves on first, and a tap on the old
      if (rollover() && d === was && !q().date) return;  // day's row (still on screen) is not logged to that date
      if (notOpen(d)) { toast(COPY_NOT_OPEN); return; }  // just after a time zone change: like a future day, nothing sent
    }
    if (b.dataset.seg) { onSeg(b.dataset.seg, b.dataset.v); return; }
    if (b.dataset.tpl != null) { var keepId = S.form && S.form.request_id; S.form = draftFrom(L.TEMPLATES[+b.dataset.tpl]); if (keepId) S.form.request_id = keepId; if (S.member) { S.form.picked = true; S.renaming = false; } S.formErrors = {}; saveDraft(); render(); window.scrollTo(0, 0); return; }
    if (b.dataset.act === "repick") { S.form.picked = false; saveDraft(); render(); window.scrollTo(0, 0); return; }
    if (b.dataset.act === "rename") { S.renaming = true; render(); var ni = document.getElementById("hb-name"); if (ni) ni.focus(); return; }
    if (b.dataset.opt) {
      var base = L.templateOf(b.dataset.opt), opt = base && base.options.filter(function (o) { return o.template === b.dataset.opt; })[0];
      if (opt) { if (S.form.template === opt.template) { S.form.template = base.template; S.form.name = base.name; } else { S.form.template = opt.template; S.form.name = opt.name; } saveDraft(); render(); }
      return;
    }
    if (b.dataset.quest) { S.progressHabit = b.dataset.quest; var qh = habitById(b.dataset.quest); S.progressRange = qh && qh.cadence === "weekly" ? 84 : 28; render(); var qs = root.querySelector("#hb-quest"); if (qs && qs.scrollIntoView && !b.classList.contains("mb-pcpick")) qs.scrollIntoView({ block: "start", behavior: "smooth" }); return; }
    if (b.dataset.daybit) { var key = b.dataset.for === "Reminder days" ? "reminder_days" : "days"; S.form[key] ^= +b.dataset.daybit; saveDraft(); render(); return; }
    if (b.dataset.icon) { S.form.icon = b.dataset.icon; saveDraft(); render(); return; }
    if (b.dataset.color) { S.form.color = b.dataset.color; saveDraft(); render(); return; }
    switch (act) {
      case "google": D.auth.signInGoogle(); return;
      case "otp-restart": S.otp = { step: "email", email: S.otp.email }; S.gateMsg = ""; renderSignIn(); return;
      case "signout": signOut(); return;
      case "reload": boot(); return;
      case "day": go({ date: d === S.today ? null : d }); return;
      case "open": go({ view: "habit", habit: b.dataset.h, date: d && d !== S.today ? d : null }); return;
      case "done": if (h) setDone(h, d, b.getAttribute("aria-pressed") !== "true"); return;
      case "undo": if (h) setDone(h, d, false); return;
      case "add": if (h) addAmount(h, d); return;
      case "editamt": if (b.getAttribute("aria-disabled") === "true") return; S.editAmt = h.id + "|" + d; render(); var inp = root.querySelector(".hb-amtedit input"); if (inp) { inp.focus(); inp.select(); } return;
      case "editamt-cancel": S.editAmt = null; render(); return;
      case "demoreward": if (D.demoReward) { var rk = b.dataset.k; mutate("rw|" + rk, function () { return D.demoReward(rk); }); } return;
      case "xpgoal": if (h && D.setXpGoal) {
        var later = S.xp && S.xp.week && S.xp.week.snapshot;
        mutate("xpgoal|" + h.id, function () { return D.setXpGoal(h.id); }, function (x) { if (x) S.xp = x; toast(later ? "From next week, " + h.name + " earns the weekly bonus." : h.name + " now earns the weekly bonus."); });
      } return;
      case "skip": case "unskip": if (h) mutate(h.id + "|" + d, function () { return D.setSkip(h.id, d, act === "skip"); }); return;
      case "session": if (h) setDone(h, d, b.dataset.on === "1"); return;
      case "weekpause": if (h) { var w = b.dataset.w, on = b.dataset.on === "1"; mutate(h.id + "|" + w + "|pause", function () { return D.setWeekPause(h.id, w, on); }, function () {
        S.pauses = S.pauses.filter(function (x) { return !(x.habit_id === h.id && x.week_start === w); }); if (on) S.pauses.push({ habit_id: h.id, week_start: w }); S.dataRev++;
        toast(on ? "This week is paused. It won't count either way." : "This week counts again."); }); } return;
      case "retry": var er = S.errors[b.dataset.k]; if (er && er.retry) er.retry(); return;
      case "toggle-remind": S.form.reminder_enabled = !S.form.reminder_enabled; saveDraft(); render(); return;
      case "step": S.form.target = Math.max(1, Math.min(7, (+S.form.target || 1) + +b.dataset.by)); saveDraft(); render(); return;
      case "archive": S.archiveAsk = true; render(); return;
      case "archive-no": S.archiveAsk = false; render(); return;
      case "delete": S.delAsk = true; S.archiveAsk = false; render(); return;
      case "delete-no": S.delAsk = false; render(); return;
      case "delete-yes": { var dh = habitById(b.dataset.h || (S.edit && S.edit.id)); if (dh) deleteHabit(dh); } return;
      case "unarchive": { var uh2 = habitById(b.dataset.h); if (uh2) unarchiveHabit(uh2); } return;
      case "restart": { var rh = habitById(b.dataset.h); if (rh) restartHabit(rh); } return;
      case "export": exportHabits(); return;
      case "export-copy": if (window.BMAuth && window.BMAuth.copyLink) window.BMAuth.copyLink(b); return;
      case "tz-change": S.tzEdit = true; render(); var ts = document.getElementById("hb-tz"); if (ts) ts.focus(); return;
      case "tz-cancel": S.tzEdit = false; render(); return;
      case "tz-save": { var sel = document.getElementById("hb-tz"), nz = sel && sel.value; if (!nz || nz === S.tz) { S.tzEdit = false; render(); return; }
        saveSettings({ tz: nz }).then(function (saved) { if (saved) S.tzEdit = false; render(); }); } return;
      case "tz-switch": { var dz = b.dataset.tz; if (dz) saveSettings({ tz: dz }); } return;
      case "tz-keep": { var kz = b.dataset.tz; if (kz && S.userId) put("bm.habits.tzask." + S.userId, kz); render(); } return;
      case "archive-yes": { var ah = habitById(S.edit.id);
        D.archive(S.edit.id).then(function () { S.form = null; S.edit = null; return refresh(); }).then(function () {
          go({ view: "progress" }); toast("Archived.", function () { var x = habitById(ah.id); if (x) unarchiveHabit(x); }, "Undo");
        }, function (e) { S.formErr = errText(e); render(); }); } return;
      case "pause-all": saveSettings({ paused: !(S.settings && S.settings.reminders_paused) }); return;
      case "names": saveSettings({ names: !(S.settings && S.settings.show_names) }); return;
      case "use-tz": saveSettings({ tz: b.dataset.tz }); return;
      case "rpause": if (h) { var on2 = b.dataset.on === "1"; mutate("rem|" + h.id, function () { return D.update(h.id, { reminder_paused: on2 }, null); }, function () { h.reminder_paused = on2; h.version++; }); } return;
      case "enable": enable(); return;
      case "recheck": checkDevice(); return;
      case "device-off": P.turnOff().then(function (st) { S.device = Object.assign({}, S.device, st); toast("Reminders turned off on this device."); render(); }, function (e) { toast(errText(e)); }); return;
      case "test": sendTest(); return;
      case "test-yes": S.test = { state: "yes" }; render(); return;
      case "test-no": S.test = { state: "no" }; render(); return;
    }
  });
  root.addEventListener("input", function (ev) {
    var el = ev.target;
    if (el.dataset.f && S.form) { S.form[el.dataset.f] = el.value; saveDraft(); if (el.dataset.f === "unit") { root.querySelectorAll(".hb-unitwrap span").forEach(function (s) { s.textContent = el.value; }); } if (el.dataset.f === "name") { var pv = root.querySelector(".hb-preview p:last-child"); if (pv && S.settings && S.settings.show_names) pv.textContent = el.value || "Your habit reminder is ready."; } var mp = root.querySelector(".mb-hbpreview p:last-child"); if (mp) mp.textContent = habitSentence(S.form); }
  });
  root.addEventListener("change", function (ev) {
    var el = ev.target;
    if (el.dataset.act === "ph") { S.progressHabit = el.value; var hh = habitById(el.value); S.progressRange = hh && hh.cadence === "weekly" ? 84 : 28; render(); }
    if (el.dataset.act === "pr") { S.progressRange = +el.value; render(); }
    if (el.dataset.act === "rtime" && /^\d\d:\d\d$/.test(el.value)) {
      var h = habitById(el.dataset.h), t = el.value;
      mutate("rem|" + h.id, function () { return D.update(h.id, { reminder_time: t }, null); }, function () { h.reminder_time = t + ":00"; h.version++; toast("Reminder moved to " + L.timeLabel(t) + "."); });
    }
  });
  root.addEventListener("submit", function (ev) {
    ev.preventDefault();
    var f = ev.target, kind = f.dataset.form;
    if (kind === "habit") submitForm();
    if (kind === "amount") {
      var h = habitById(f.dataset.h), d = f.dataset.d, v = f.querySelector("input").value.trim();
      if (!/^\d+$/.test(v) || +v > 1000000) { toast("Use a whole number."); return; }
      var was = S.today;                                 // past midnight: an edit of the old day's row is not saved to it
      if (rollover() && d === was && !q().date) { S.editAmt = null; return; }
      S.editAmt = null;
      if (notOpen(d)) { toast(COPY_NOT_OPEN); render(); return; }
      setAmount(h, d, +v);                               // sent with the version of the last answer, after any add on its way
    }
    if (kind === "otp-email") {
      var em = f.querySelector("input").value.trim(); S.otp = { step: "email", email: em };
      D.auth.emailCode(em).then(function () { S.otp = { step: "code", email: em }; S.gateMsg = ""; renderSignIn(); var c = document.getElementById("hb-otp-code"); if (c) c.focus(); },
        function (e) { S.gateMsg = errText(e); renderSignIn(); });
    }
    if (kind === "otp-code") {
      var code = f.querySelector("input").value.trim();
      D.auth.verifyCode(S.otp.email, code).then(function () { S.gateMsg = ""; }, function () { S.gateMsg = "That code didn't work. Check it, or send a new one."; renderSignIn(); });
    }
  });
  function onSeg(name, v) {
    var f = S.form; if (!f) return;
    if (name === "How will you track it?") { if (!S.edit) f.kind = v; if (v === "amount" && !f.unit) f.unit = "min"; }
    if (name === "Schedule") {
      if (S.edit) { var hh = habitById(S.edit.id); if ((v === "weekly") !== (hh.cadence === "weekly")) { toast(hh.cadence === "weekly" ? "A weekly goal stays weekly. Make a new habit instead." : "A daily habit stays daily. Make a new habit instead."); return; } }
      f.sched = v; if (v === "weekly") { f.kind = "binary"; if (!(f.target >= 1 && f.target <= 7)) f.target = 3; } if (v === "days" && f.days === 127) f.days = 31;
    }
    saveDraft(); render();
  }
  // A saved change can move "today" (a new time zone): the loaded days, the XP figures and the screen follow at once.
  // A refused time zone change keeps the old zone and says so (errText ctx {tzKeep}). Resolves true when saved.
  function saveSettings(o) {
    var s = S.settings || {}, keep = S.tz;
    var tz = o.tz || S.tz, names = o.names != null ? o.names : !!s.show_names, paused = o.paused != null ? o.paused : !!s.reminders_paused;
    return D.saveSettings(tz, names, paused).then(function (me) {
      applyMe(me);
      return refresh().then(function () { refreshXp(); render(); toast("Saved."); return true; }, function () { render(); toast("Saved."); return true; });
    }, function (e) {
      var msg = errText(e, o.tz ? { tzKeep: keep } : null), m = String(e && e.message || "");
      if (/invalid time zone|time zone changed recently/.test(m)) toast(msg); else toast(msg, function () { saveSettings(o); });
      render();
      return false;
    });
  }

  // ---------- device ----------
  function checkDevice() {
    if (!pushOn()) return Promise.resolve(S.device);
    return P.check(ENV, S.settings && S.settings.reminders_paused).then(function (st) { S.device = st; render(); return st; });
  }
  function enable() {
    P.enable(ENV).then(function (st) {
      S.device = Object.assign({}, S.device, st);
      if (st.state === "connected") { toast("Reminders are on for this device."); go({ view: "reminders" }); }
      else render();
    }, function (e) { window.BMReport && window.BMReport("push_subscribe", { stage: "enable", code: e && e.code, status: e && e.status }); S.device = Object.assign({}, S.device, { state: e && e.code === "unsupported" ? "unsupported" : "save_failed" }); render(); });
  }
  function sendTest() {
    S.test = { state: "sending" }; render();
    P.sendTest().then(function (r) {
      S.test = r.accepted ? { state: "sent" } : { state: "error", code: r.code, msg: r.error || "The test wasn't accepted." };
      if (r.code === "subscription_gone") S.device = Object.assign({}, S.device, { state: "no_subscription" });
      render();
    }, function (e) { S.test = { state: "error", code: e.code, msg: errText(e) }; if (e.code === "not_connected") checkDevice(); render(); });
  }
  // On the site, BMAuth.signOut runs window.BMHabitsBeforeSignOut (the device detach below) first, then clears this
  // browser; the demo page has no site account, so it detaches here
  function signOut() { clearDrafts(); (window.BM_HABITS_DEMO ? P.detach(pushOn(), pushOn()) : Promise.resolve()).then(function () { return D.auth.signOut(); }).catch(function () {}).then(function () { location.href = BASE; }); }
  window.BMHabitsBeforeSignOut = function () { clearDrafts(); return P.detach(pushOn(), pushOn()); };

  // ---------- loading ----------
  function applyMe(me) {
    S.settings = me.settings; S.tz = me.settings ? me.settings.time_zone : null;
    S.today = me.today || (S.tz ? L.todayIn(S.tz) : null);
    // H4/H5: the latest date that may be logged (below today for a while after a time zone change), when the zone may
    // change again, whether the non-habit rewards exist here, and whether push is on in the database
    S.logMax = me.log_max || null; S.tzLockedUntil = me.tz_locked_until || null;
    S.rewardsOn = me.rewards_enabled !== false; S.pushEnabled = !!me.push_enabled;
  }
  // Everything the page draws: every habit and revision, the check-ins and paused weeks from the window's Monday
  // (H3), and the database's counts before it (habit_lifetime_stats, fetched again whenever the window moves: a new
  // day, a time zone change, or after a delete or an undone archive, which all come through here).
  function refresh() {
    var goals = D.goals ? D.goals().catch(function () { return null; }) : Promise.resolve(null);
    var chr = D.character ? D.character().catch(function () { return null; }) : Promise.resolve(null);
    var xp = D.xp ? D.xp().catch(function () { return null; }) : Promise.resolve(null), xs = ++S.xpSeq;
    var from = windowFrom();
    var life = from ? D.lifetime(from).catch(function () { return null; }) : Promise.resolve(null);
    return Promise.all([D.load(from || "0000-01-01"), goals, chr, xp, life]).then(function (res) {
      var d = res[0]; S.character = res[2] || null;
      if (res[3]) { if (xs > S.xpApplied) { S.xpApplied = xs; S.xp = res[3]; } else S.xpStale = true; }
      S.habits = d.habits || []; S.revs = d.revisions || []; S.entries = d.entries || []; S.pauses = d.pauses || []; S.goals = res[1] || {};
      S.histFrom = from;
      if (res[4] && res[4].before === from) S.life = res[4];   // (a failed or stale answer: the window's numbers, 'Updating…')
      mergeLocal(); reindex(); S.loaded = true; S.lastLoad = Date.now();
      return syncGoals();
    });
  }
  var synced = {};
  function syncGoals() {
    var want = S.goals && S.goals.protein, jobs = [];
    if (!want) return null;
    S.habits.forEach(function (h) {
      if (h.template !== "protein_goal" || h.kind !== "amount" || h.archived_at || synced[h.id] === want) return;
      var r = L.revisionAt(S.revs, h.id, L.editEffective(h, S.today));
      synced[h.id] = want;
      if (r && r.target !== want) jobs.push(D.update(h.id, { target: want }, h.version).catch(function () {}));
    });
    return jobs.length ? Promise.all(jobs).then(refresh) : null;
  }
  // First run: the device's time zone when the database accepts it (an offset like "+00:00" isn't a zone), else UTC,
  // with one more try on UTC if the server still says 'invalid time zone'. The member can change it in Progress.
  function firstSettings() {
    var tz = L.deviceTz(); if (!L.validTz(tz)) tz = "UTC";
    return D.saveSettings(tz, false, false).catch(function (e) {
      if (tz !== "UTC" && /invalid time zone/.test(String(e && e.message || ""))) return D.saveSettings("UTC", false, false);
      throw e;
    });
  }
  var booting = false;
  function boot() {
    if (booting) return; booting = true;
    var chip = document.querySelector(".hb-top .hb-test[data-staging-only]");   // the Test marker: test site only
    if (chip) chip.hidden = !(window.BMAuth && window.BMAuth.staging);
    if (!ENV || !ENV.enabled || !D.auth.enabled()) { booting = false; renderUnavailable(); return; }
    var u = D.auth.user();
    if (!u) {
      S.userId = null;
      if (!D.auth.known()) { booting = false; return; }
      // signed out: ask the database's mode first (habit_status, as anon), before showing anything. off -> not
      // available, no sign-in form; testers -> the sign-in gate with the testers line; members or everyone -> the
      // normal sign-in gate. No answer -> the normal sign-in gate (access is still checked after sign-in).
      (D.status ? D.status() : Promise.resolve(null)).then(function (st) { return st && st.mode; }, function () { return null; }).then(function (mode) {
        booting = false;
        if (D.auth.user()) { boot(); return; }         // signed in meanwhile: draw the signed-in page instead
        S.mode = mode || null;
        if (mode === "off") renderUnavailable(); else renderSignIn();
      });
      return;
    }
    S.userId = u.id; S.email = D.auth.email();
    if (!(window.BMMembers && window.BMMembers.holding && window.BMMembers.holding(root))) root.innerHTML = '<p class="hb-loading" role="status">Loading&hellip;</p>';
    D.me().then(function (me) {
      S.mode = me && me.mode || null;
      if (!me || me.access !== true) {
        booting = false;
        if (me && me.mode === "off") renderUnavailable();
        else if (me && me.mode === "members" && window.BMMembers && window.BMMembers.inviteOnly) window.BMMembers.inviteOnly(root);   // (staging only)
        else renderNoAccess();
        return;
      }
      // members layout: anyone the mode lets in sees Habits as the fourth tab (the shared tab bar replaces this page's own)
      S.member = !!(window.BMMembers && window.BMAuth && !/\/demo\//.test(location.pathname) && !window.__BM_HABITS_CLASSIC);   // (the flag: tests of the classic layout only)
      if (S.member) { window.BMMembers.shell(window.BMAuth, { tab: "habits" }); document.body.classList.add("hb-member"); }
      applyMe(me);
      return P.claimOwner(u.id, pushOn()).then(function (switched) {
        // drafts always go; the message is about reminders, so only while push is on
        if (switched) { clearDrafts(); if (pushOn()) toast("This device was disconnected from the previous account."); }
        if (!me.settings) return firstSettings().then(function (m2) { applyMe(m2); });
      }).then(refresh).then(function () {
        booting = false;
        if (!D.auth.user() || D.auth.user().id !== u.id) return;   // answered after a sign-out or switch: dropped
        if (pushOn()) P.registerWorker().then(function (r) { S.swReady = !!r; if (q().view === "setup") render(); });
        render(true);
        checkDevice();
      });
    }).catch(function (e) {
      booting = false; S.gateMsg = errText(e); renderError();
    });
  }

  window.addEventListener("popstate", function () { S.test = null; render(true); });
  function onlineBar() { var b = document.querySelector(".hb-offline"); if (b) b.hidden = navigator.onLine; }
  // Coming back to the page (focus, or back online) reloads only when the last load is more than 60 s old or the day
  // has moved on; otherwise it just redraws (H3): Progress's window part is worked out from what is already here.
  function stale() { return Date.now() - S.lastLoad > 60000; }
  // Back online: rows that failed for want of a connection say so and keep their Retry (writes are never resent on
  // their own); other failures keep their own line.
  function backOnlineRows() {
    var net = [COPY_NOT_SAVED, errCopy({ offline: true }), errCopy({ status: 503 })];
    Object.keys(S.errors).forEach(function (k) { var er = S.errors[k]; if (er && net.indexOf(er.msg) >= 0) er.msg = COPY_BACK_ONLINE; });
  }
  window.addEventListener("online", function () { onlineBar(); backOnlineRows(); if (S.loaded) { if (stale()) refresh().then(function () { render(); checkDevice(); }); else render(); } });
  window.addEventListener("offline", onlineBar);
  document.addEventListener("click", function (e) { if (e.target.closest && e.target.closest("[data-act=retry-online]")) { if (navigator.onLine) { onlineBar(); boot(); } } });
  document.addEventListener("visibilitychange", function () {
    rollTimer();
    if (document.visibilityState === "visible" && S.loaded) { if (rollover()) checkDevice(); else if (stale()) refresh().then(function () { render(); checkDevice(); }); else render(); }
  });
  rollTimer();
  // H8: the service worker that keeps the offline page (habits/sw.js) is registered on the app page, push on or off
  // (never on the demo). Registering it reads nothing from pushManager; only the reminder code does, and only while push is on.
  if (!window.BM_HABITS_DEMO && P && P.registerWorker) window.addEventListener("load", function () { P.registerWorker(); });
  // the account system (auth.js) tells us when sign-in state is known or changes
  var authUser = undefined;
  function onAuth() {
    var u = D.auth.enabled() ? D.auth.user() : null, id = u ? u.id : null;
    if (!D.auth.known() && !id) return;
    if (id === authUser && S.loaded) return;
    if (authUser && !id) { clearDrafts(); P.detach(false, pushOn()); }   // signed out elsewhere: drop drafts and any subscription this browser made
    authUser = id; S.loaded = false; boot();
  }
  document.addEventListener("bm:auth-ready", onAuth);
  document.addEventListener("bm:auth-change", onAuth);
  onlineBar();
  if (window.BMAuth) onAuth();
  // if the account system never loads (blocked script), say so rather than spin forever
  setTimeout(function () { if (!window.BMAuth && root.querySelector(".hb-loading")) { S.gateMsg = "Sign-in didn't load. Check your connection."; renderError(); } }, 8000);
  window.__habits = Object.assign(window.__habits || {}, { state: function () { return S; }, render: render, player: function () { return player(); }, xpGainText: xpGainText });   // tests only (errors.js adds errText)
})();

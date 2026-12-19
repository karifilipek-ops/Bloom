// Bodymath Habits: everything the page asks of the server, in one place.
//   * Reads: the account's own rows (Supabase RLS also requires access under the database's Habits mode).
//   * Writes: only the database functions (habit_create, habit_set_done, ...), which check the session user,
//     access and ownership themselves.
//   * Devices / test sends: the /api/habits/* functions, with the session's access token.
// Nothing is changed in this browser unless the server said it was saved (no offline queue): a failed save is
// reported as not saved, with Retry.
// Automated tests replace this with an in-memory backend (window.__HABITS_BACKEND__); real pages never do.
(function (root) {
  "use strict";
  if (root.__HABITS_BACKEND__) { root.HabitData = root.__HABITS_BACKEND__; return; }

  var A = function () { return root.BMAuth; };
  function c() { return A().client(); }
  function unwrap(r) {
    if (r.error) { var e = new Error(r.error.message || "Couldn't save"); e.code = r.error.code; e.status = r.status || r.error.status; e.offline = isOffline(r.error); throw e; }
    return r.data;
  }
  function isOffline(err) { return !navigator.onLine || /Failed to fetch|NetworkError|Load failed|network/i.test(String(err && (err.message || err))); }
  // the session token the last call used, kept for flush() (a page that is unloading can't wait for a lookup)
  var lastToken = null;
  function keepToken() { try { var a = A(); if (a && a.accessToken) a.accessToken().then(function (t) { if (t) lastToken = t; }, function () {}); } catch (e) {} }
  function rpc(fn, args) {
    keepToken();
    return c().then(function (cl) { return cl.rpc(fn, args || {}); }).then(unwrap, function (e) { e.offline = isOffline(e); throw e; });
  }
  // Shown when the history needs more than HISTORY_MAX_PAGES requests (or the pager can't finish).
  var HISTORY_TOO_LARGE = "Couldn\u2019t load all of your history. Try again.";
  var HISTORY_MAX_PAGES = 50;
  // Every row of a table, page by page (Supabase answers at most 1,000 rows per request), through the shared pager
  // (assets/js/fetch-all.js, loaded before this file). cols: the columns the page uses; keys: the table's primary key;
  // filter: extra conditions (the history window). Rows come back in key order; display order is applied by the caller.
  function selectAll(table, cols, keys, filter) {
    if (typeof root.BMFetchAll !== "function") return Promise.reject(new Error("fetch-all.js not loaded"));
    return c().then(function (cl) {
      return root.BMFetchAll(function () { var b = cl.from(table).select(cols); return filter ? filter(b) : b; }, keys, { maxPages: HISTORY_MAX_PAGES });
    }).catch(function (err) {
      if (err && (err.code === "too_many_pages" || err.code === "bad_cursor" || err.code === "missing_key")) { var e = new Error(HISTORY_TOO_LARGE); e.code = "history_too_large"; throw e; }
      if (err && !(err instanceof Error)) { var x = new Error(err.message || "Couldn't load"); x.code = err.code; x.status = err.status; x.offline = isOffline(err); throw x; }
      if (err && err.offline === undefined) err.offline = isOffline(err);
      throw err;
    });
  }
  function bySortOrder(a, b) {
    var x = a.sort_order == null ? Infinity : a.sort_order, y = b.sort_order == null ? Infinity : b.sort_order;
    return x !== y ? (x < y ? -1 : 1) : (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0);
  }
  function api(path, body) {
    return A().accessToken().then(function (token) {
      if (!token) { var e = new Error("Sign in again."); e.code = "signed_out"; throw e; }
      return fetch(path, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", authorization: "Bearer " + token }, body: JSON.stringify(body) });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (b) {
        if (!r.ok) { var e = new Error(b.error || "Something went wrong."); e.status = r.status; e.code = b.code; throw e; }
        return b;
      });
    }, function (e) { if (!e.code) e.offline = isOffline(e); throw e; });
  }

  root.HabitData = {
    // ---------- auth (the site's account system: the staging project on the test site, production on live) ----------
    auth: {
      enabled: function () { return !!(A() && A().enabled); },
      known: function () { return A().known ? A().known() : true; },
      user: function () { return A().user(); },
      email: function () { return A().email ? A().email() : ""; },
      signInGoogle: function () { A().signIn(); },
      // a 6-digit code by email: works inside the Home Screen app, where a Google redirect can't come back
      // (Supabase's built-in email sends a sign-in LINK unless the project has its own email sender; the link comes
      // back to this page, in the browser it was requested from.)
      emailCode: function (email) { return c().then(function (cl) { return cl.auth.signInWithOtp({ email: email, options: { shouldCreateUser: true, emailRedirectTo: location.origin + location.pathname } }); }).then(unwrap); },
      verifyCode: function (email, code) { return c().then(function (cl) { return cl.auth.verifyOtp({ email: email, token: code, type: "email" }); }).then(unwrap); },
      signOut: function () { return A().signOut(); }
    },
    HISTORY_TOO_LARGE: HISTORY_TOO_LARGE,
    me: function () { return rpc("habit_me"); },
    // the Habits mode, {mode: off|testers|members|everyone}: anyone may ask (signed out it goes as anon, with the
    // publishable key only)
    status: function () { return rpc("habit_status"); },
    saveSettings: function (tz, showNames, paused) { return rpc("habit_save_settings", { p_time_zone: tz, p_show_names: showNames, p_reminders_paused: paused }); },
    // everything the page draws: every habit and revision, and the check-ins and paused weeks from `since` (a Monday,
    // the history window; null: all of them, for the export). Older days are counted by lifetime() below.
    load: function (since) {
      return Promise.all([
        selectAll("habits", "*", ["id"]),
        selectAll("habit_revisions", "habit_id, effective_from, target, days", ["habit_id", "effective_from"]),
        selectAll("habit_entries", "habit_id, local_date, value, skipped, version", ["habit_id", "local_date"], since ? function (b) { return b.gte("local_date", since); } : null),
        selectAll("habit_week_pauses", "habit_id, week_start", ["habit_id", "week_start"], since ? function (b) { return b.gte("week_start", since); } : null)
      ]).then(function (r) { return { habits: r[0].sort(bySortOrder), revisions: r[1], entries: r[2], pauses: r[3] }; });
    },
    // Progress's counts for the days and weeks before `before` (a Monday): {before, checks, perfect_days, week_met,
    // rounded_week}, with the page's own rules (habit_lifetime_stats)
    lifetime: function (before) { return rpc("habit_lifetime_stats", { p_before: before }); },
    // The export: the whole history (no window) and the XP ledger. A ledger table this database doesn't have (404) is
    // left out; any other failure fails the export.
    exportData: function () {
      var opt = function (p) { return p.catch(function (e) { if (e && (e.status === 404 || e.code === "42P01" || e.code === "PGRST205")) return null; throw e; }); };
      return Promise.all([
        root.HabitData.load(null),
        opt(selectAll("habit_xp_awards", "habit_id, local_date, xp", ["habit_id", "local_date"])),
        opt(selectAll("habit_xp_weeks", "week_start, bonus, earned", ["week_start"])),
        opt(selectAll("habit_xp_rewards", "kind, period, local_date, xp", ["kind", "period"]))
      ]).then(function (r) { return { data: r[0], awards: r[1], weeks: r[2], rewards: r[3] }; });
    },
    // Writes still waiting when the page is left (pagehide, or the tab hidden): sent with fetch keepalive, which the
    // browser finishes after the page is gone. calls: [{fn, args}]; one promise per call (the answer, when the page is
    // still here to read it). The token is the one the last write used (no async lookup while the page unloads).
    flush: function (calls) {
      var a = A(), url = a && a.supabaseUrl, key = a && a.publishableKey;
      return calls.map(function (x) {
        if (!url || !key || !lastToken) return Promise.reject(Object.assign(new Error("Not saved. Check your connection."), { offline: true }));
        return fetch(url + "/rest/v1/rpc/" + x.fn, { method: "POST", keepalive: true, credentials: "omit",
          headers: { apikey: key, authorization: "Bearer " + lastToken, "content-type": "application/json" }, body: JSON.stringify(x.args) })
          .then(function (r) {
            return r.json().catch(function () { return {}; }).then(function (b) {
              if (!r.ok) { var e = new Error((b && b.message) || "Couldn't save"); e.code = b && b.code; e.status = r.status; throw e; }
              return b;
            });
          }, function (e) { e.offline = isOffline(e); throw e; });
      });
    },
    // The calorie and protein goals saved on the person's profile (TDEE and protein calculators), for the
    // "Meet my calorie target" and "Hit my protein goal" habits. Null when there's none, or the project has no
    // saved results (the staging test project doesn't): the habits then use a number the person types.
    goals: function () {
      var num = function (v) { var n = parseInt(String(v == null ? "" : v).replace(/[^0-9]/g, ""), 10); return n > 0 ? n : null; };
      return c().then(function (cl) {
        return cl.from("saved_results").select("calculator, results, calculated_at").in("calculator", ["tdee", "protein"]).order("calculated_at", { ascending: false }).limit(20);
      }).then(function (r) {
        if (r.error || !r.data) return null;
        var g = { calories: null, protein: null };
        r.data.forEach(function (row) {
          var x = row.results || {};
          if (row.calculator === "tdee" && g.calories == null) g.calories = num(x.g_cal || x.r_tdee);
          if (row.calculator === "protein" && g.protein == null) g.protein = num(x.r_opt);
        });
        return g;
      }, function () { return null; });
    },
    // the character from the person's profile, for the Progress page (null: the site's Tiny)
    character: function () {
      return c().then(function (cl) { return cl.from("profiles").select("character").maybeSingle(); })
        .then(function (r) { return r && !r.error && r.data && r.data.character && r.data.character.id ? r.data.character : null; }, function () { return null; });
    },
    create: function (p) { return rpc("habit_create", { p: p }); },
    update: function (id, p, version) { return rpc("habit_update", { p_habit: id, p: p, p_expected_version: version }); },
    archive: function (id) { return rpc("habit_archive", { p_habit: id }); },
    // same-day undo of an archive (archived_on is still tomorrow), and deleting a habit with all of its history
    unarchive: function (id) { return rpc("habit_unarchive", { p_habit: id }); },
    remove: function (id) { return rpc("habit_delete", { p_habit: id }); },
    setDone: function (id, date, done, version) { return rpc("habit_set_done", { p_habit: id, p_date: date, p_done: done, p_expected_version: version }); },
    addAmount: function (id, date, delta, requestId) { return rpc("habit_add_amount", { p_habit: id, p_date: date, p_delta: delta, p_request: requestId }); },
    setAmount: function (id, date, value, version) { return rpc("habit_set_amount", { p_habit: id, p_date: date, p_value: value, p_expected_version: version }); },
    setSkip: function (id, date, skip) { return rpc("habit_set_skip", { p_habit: id, p_date: date, p_skip: skip }); },
    setWeekPause: function (id, weekStart, paused) { return rpc("habit_set_week_pause", { p_habit: id, p_week_start: weekStart, p_paused: paused }); },
    // XP: decided by the database (20261220000700_habits_xp.sql) from check-ins; the page only reads it. Every check-in above also
    // returns the account's XP after the change (as .xp).
    xp: function () { return rpc("habit_xp_state"); },
    setXpGoal: function (id) { return rpc("habit_set_xp_goal", { p_habit: id }); },
    deviceStatus: function (installation, endpointHash) { return rpc("habit_device_status", { p_installation: installation, p_endpoint_hash: endpointHash }); },
    deviceRegister: function (installation, subscription, label) { return api("/api/habits/device", { action: "register", installation_id: installation, subscription: subscription, label: label }); },
    deviceOff: function (installation) { return api("/api/habits/device", { action: "off", installation_id: installation }); },
    deviceForget: function (installation) { return api("/api/habits/device", { action: "forget", installation_id: installation }); },
    sendTest: function (installation) { return api("/api/habits/test", { installation_id: installation }); }
  };
})(typeof globalThis !== "undefined" ? globalThis : this);

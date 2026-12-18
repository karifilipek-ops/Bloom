// Bodymath Habits: everything the page asks of the server, in one place.
//   * Reads: the account's own rows (Supabase RLS also requires an approved tester).
//   * Writes: only the database functions (habit_create, habit_set_done, ...), which check the session user,
//     the allowlist and ownership themselves.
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
    if (r.error) { var e = new Error(r.error.message || "Couldn't save"); e.code = r.error.code; e.status = r.status; e.offline = isOffline(r.error); throw e; }
    return r.data;
  }
  function isOffline(err) { return !navigator.onLine || /Failed to fetch|NetworkError|Load failed|network/i.test(String(err && (err.message || err))); }
  function rpc(fn, args) {
    return c().then(function (cl) { return cl.rpc(fn, args || {}); }).then(unwrap, function (e) { e.offline = isOffline(e); throw e; });
  }
  function select(table, q) {
    return c().then(function (cl) { var b = cl.from(table).select("*"); return q ? q(b) : b; }).then(unwrap);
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
    // ---------- auth (the site's account system, on the staging project) ----------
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
    me: function () { return rpc("habit_me"); },
    saveSettings: function (tz, showNames, paused) { return rpc("habit_save_settings", { p_time_zone: tz, p_show_names: showNames, p_reminders_paused: paused }); },
    // everything the page draws, for a window of days
    load: function (since) {
      return Promise.all([
        select("habits", function (b) { return b.order("sort_order"); }),
        select("habit_revisions"),
        select("habit_entries", function (b) { return b.gte("local_date", since); }),
        select("habit_week_pauses")
      ]).then(function (r) { return { habits: r[0], revisions: r[1], entries: r[2], pauses: r[3] }; });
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
    setDone: function (id, date, done, version) { return rpc("habit_set_done", { p_habit: id, p_date: date, p_done: done, p_expected_version: version }); },
    addAmount: function (id, date, delta, requestId) { return rpc("habit_add_amount", { p_habit: id, p_date: date, p_delta: delta, p_request: requestId }); },
    setAmount: function (id, date, value, version) { return rpc("habit_set_amount", { p_habit: id, p_date: date, p_value: value, p_expected_version: version }); },
    setSkip: function (id, date, skip) { return rpc("habit_set_skip", { p_habit: id, p_date: date, p_skip: skip }); },
    setWeekPause: function (id, weekStart, paused) { return rpc("habit_set_week_pause", { p_habit: id, p_week_start: weekStart, p_paused: paused }); },
    // XP: decided by the database (005_xp.sql) from check-ins; the page only reads it. Every check-in above also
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

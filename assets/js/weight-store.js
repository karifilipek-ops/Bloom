// Weigh-ins and the weight goal, wherever they live:
//   - signed out (or accounts off): this browser's local storage ("bm.weighins", "bm.weightSettings")
//   - signed in: the weight_log table and the profiles row (the same data as the profile's "Log today's weight")
// Entries: { date: "YYYY-MM-DD", weight, unit: "lb"|"kg", note, tags: [...], edited (ISO time of the last edit) }.
// One entry per date. When someone signs in, auth.js uploads this browser's entries (newest edit wins per date).
(function () {
  var LOCAL = "bm.weighins", LOCAL_SET = "bm.weightSettings";
  var SETTING_KEYS = ["weight_goal", "weight_goal_unit", "goal_mode", "goal_start", "milestone_step", "goal_range_low", "goal_range_high", "preferred_unit", "notes_notice_seen"];
  var COLS = "id, logged_on, weight, unit, note, tags, updated_at";

  function readLocal(key, fallback) { try { var v = JSON.parse(localStorage.getItem(key) || "null"); return v == null ? fallback : v; } catch (e) { return fallback; } }
  function writeLocal(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); return true; } catch (e) { return false; } }
  // the shared pager (assets/js/fetch-all.js, loaded by the page before this file); never a capped single query
  function fetchAll() { if (typeof window.BMFetchAll !== "function") throw new Error("fetch-all.js not loaded"); return window.BMFetchAll; }
  // a failed Supabase result as an error with its HTTP status attached (sb-errors.js, C27), so callers can tell a
  // refused value from a lost connection
  function sbErr(r) { return window.BMErrors ? window.BMErrors.withStatus(r) : Object.assign(r.error, { status: r.status }); }
  function byDate(a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; }
  // this browser's weigh-ins as stored now (another tab may have saved since this one read them)
  function localEntries() { return readLocal(LOCAL, []).filter(function (e) { return e && e.date && e.weight > 0; }).sort(byDate); }
  function fromRow(r) {
    return { id: r.id, date: r.logged_on, weight: +r.weight, unit: r.unit, note: r.note || "", tags: r.tags || [], edited: r.updated_at };
  }
  function clean(e) {
    return { date: e.date, weight: Math.round(+e.weight * 10) / 10, unit: e.unit === "kg" ? "kg" : "lb",
             note: String(e.note || "").slice(0, 280), tags: (e.tags || []).slice(0, 12), edited: new Date().toISOString() };
  }

  var S = { mode: "local", entries: [], settings: {}, calorieGoal: null, A: null };

  S.open = function (A) {
    S.A = A;
    var signedIn = !!(A && A.enabled && A.user && A.user());
    S.mode = signedIn ? "account" : "local";
    if (!signedIn) {
      S.entries = localEntries();
      S.settings = readLocal(LOCAL_SET, {});
      S.calorieGoal = null;
      return Promise.resolve(S);
    }
    return A.client().then(function (c) {
      return Promise.all([
        // every weigh-in, page by page (Supabase answers at most 1,000 rows per request): fetch-all.js
        fetchAll()(function () { return c.from("weight_log").select(COLS); }, ["logged_on"]),
        c.from("profiles").select(SETTING_KEYS.join(", ")).maybeSingle(),
        c.from("saved_results").select("inputs, calculated_at").eq("calculator", "tdee").order("calculated_at", { ascending: false }).limit(1)
      ]);
    }).then(function (res) {
      if (res[1].error) throw sbErr(res[1]);
      S.entries = res[0].map(fromRow).sort(byDate);
      S.settings = res[1].data || {};
      var t = res[2] && !res[2].error && res[2].data && res[2].data[0];
      S.calorieGoal = t && t.inputs && t.inputs.goal || null;
      return S;
    });
  };

  S.find = function (date) { return S.entries.filter(function (e) { return e.date === date; })[0] || null; };

  // add or replace the entry for each date
  // opts (optional): onProgress(saved, total) after each part is saved; stop() -> true to stop before the next part.
  // An account saves in parts of 500 rows, one after another. Whatever happens, S.entries ends up holding exactly the
  // rows the database has: a part that fails rejects with err.saved (rows saved before it) and err.total, after the
  // saved rows are merged in; a stop resolves with the saved rows, marked .stopped and .total.
  S.upsert = function (list, opts) {
    opts = opts || {};
    list = (Array.isArray(list) ? list : [list]).map(clean);
    if (!list.length) return Promise.resolve([]);
    function combine(base, add) {                          // newest wins per date (a map, so thousands of rows stay quick)
      var by = {};
      base.forEach(function (e) { by[e.date] = e; });
      add.forEach(function (e) { by[e.date] = e; });
      return Object.keys(by).map(function (k) { return by[k]; }).sort(byDate);
    }
    function merge(saved) { S.entries = combine(S.entries, saved); return saved; }
    function progress(n) { if (opts.onProgress) { try { opts.onProgress(n, list.length); } catch (e) {} } }
    if (S.mode === "local") {                              // combined with what is stored now, never this tab's older copy
      var next = combine(localEntries(), list);
      if (!writeLocal(LOCAL, next)) return Promise.reject(new Error("storage"));
      S.entries = next;
      progress(list.length);
      return Promise.resolve(list);
    }
    var uid = S.A.user().id;
    var rows = list.map(function (e) { return { user_id: uid, logged_on: e.date, weight: e.weight, unit: e.unit, note: e.note || null, tags: e.tags }; });
    var parts = [], out = [], stopped = false;
    for (var i = 0; i < rows.length; i += 500) parts.push(rows.slice(i, i + 500));
    return S.A.client().then(function (c) {
      return parts.reduce(function (p, part, k) {
        return p.then(function () {
          if (stopped || k > 0 && opts.stop && opts.stop()) { stopped = true; return; }
          // health data: asks for consent first when needed (BMAuth.consentRetry), once per part at most
          return (S.A.consentRetry || function (f) { return f(); })(function () { return c.from("weight_log").upsert(part, { onConflict: "user_id,logged_on" }).select(COLS); })
            .then(function (r) { if (r.error) throw sbErr(r); out = out.concat((r.data || []).map(fromRow)); progress(out.length); });
        });
      }, Promise.resolve());
    }).then(function () {
      if (out.length && S.A.xpCheck) S.A.xpCheck("Weight logged");   // test site: XP message
      merge(out);
      if (stopped) { out.stopped = true; out.total = rows.length; }
      return out;
    }, function (err) {
      merge(out);                                          // the parts saved before the failure stay saved: show them
      if (err && typeof err === "object") { err.saved = out.length; err.total = rows.length; }
      throw err;
    });
  };

  S.remove = function (date) {
    if (S.mode === "local") {                              // from what is stored now, so another tab's saves stay
      var next = localEntries().filter(function (x) { return x.date !== date; });
      if (!writeLocal(LOCAL, next)) return Promise.reject(new Error("storage"));
      S.entries = next; return Promise.resolve();
    }
    var e = S.find(date);
    if (!e) return Promise.resolve();
    function drop() { S.entries = S.entries.filter(function (x) { return x.date !== date; }); }
    return S.A.client().then(function (c) { return c.from("weight_log").delete().eq("logged_on", date); }).then(function (r) {
      if (r.error) throw sbErr(r); drop();
    });
  };

  S.saveSettings = function (patch) {
    Object.keys(patch).forEach(function (k) { S.settings[k] = patch[k]; });
    if (S.mode === "local") {
      var keep = {}; SETTING_KEYS.forEach(function (k) { if (S.settings[k] != null) keep[k] = S.settings[k]; });
      return writeLocal(LOCAL_SET, keep) ? Promise.resolve() : Promise.reject(new Error("storage"));
    }
    return window.BMProfile.saveProfile(S.A, patch);
  };

  // Another tab of this browser saved (signed out): read the weigh-ins and the goal again, then tell the page
  // (S.onChange; the tracker redraws softly, keeping what is typed). The only storage listener for these keys.
  // e.key null: the other tab cleared this site's storage.
  window.addEventListener("storage", function (e) {
    if (S.mode !== "local" || (e.key !== LOCAL && e.key !== LOCAL_SET && e.key !== null)) return;
    S.entries = localEntries();
    S.settings = readLocal(LOCAL_SET, {});
    if (S.onChange) S.onChange();
  });

  S.LOCAL_KEYS = [LOCAL, LOCAL_SET];
  window.BMWeightStore = S;
})();

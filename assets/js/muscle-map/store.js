// Muscle Map local storage: preferences and completed Challenge records only, under one versioned key.
// Nothing about a round in progress is kept. Bad, old or blocked storage never stops the game: it just
// plays from memory.
(function (root) {
  "use strict";
  // v2: the 3D version (50 targets in regional lessons). v1 held the old 12-group set and is simply ignored.
  var KEY = "bodymath.muscle-map.v2";
  var LIMIT = { all: 12, chest_core: 8, shoulders_arms: 15, back: 7, thighs: 13, hips_glutes: 3, lower_legs: 4 };   // questions per round
  var PREFS = { mode: ["learn", "challenge"], scope: Object.keys(LIMIT), inputMode: ["map", "locations"], model: ["male", "female"] };
  var RECORD_KEYS = [];
  Object.keys(LIMIT).forEach(function (k) { RECORD_KEYS.push(k + ":map", k + ":locations"); });
  var DEFAULT_PREFS = { mode: "learn", scope: "all", inputMode: "map", model: "male" };

  function clean(raw) {
    var out = { version: 2, preferences: {}, records: {} }, p = raw && raw.preferences || {}, r = raw && raw.records || {};
    Object.keys(PREFS).forEach(function (k) { out.preferences[k] = PREFS[k].indexOf(p[k]) >= 0 ? p[k] : DEFAULT_PREFS[k]; });
    if (!raw || raw.version !== 2) return out;
    RECORD_KEYS.forEach(function (k) {
      var x = r[k], max = LIMIT[k.split(":")[0]];
      if (!x || typeof x !== "object") return;
      var best = x.bestCorrect, fast = x.fastestPerfectMs, runs = x.completedRuns;
      var ok = Number.isInteger(best) && best >= 0 && best <= max &&
        (fast === null || (Number.isInteger(fast) && fast > 0 && fast < 36e5)) &&
        Number.isInteger(runs) && runs >= 1 && runs < 1e6;
      if (ok) out.records[k] = { bestCorrect: best, fastestPerfectMs: fast, completedRuns: runs };
    });
    return out;
  }

  function create(storage) {
    var mem = clean(null), works = true, saved = {};
    try {
      storage = storage === undefined ? root.localStorage : storage;
      var t = "bodymath.muscle-map.test"; storage.setItem(t, "1"); storage.removeItem(t);
      var raw = storage.getItem(KEY);
      if (raw) { try { mem = clean(JSON.parse(raw)); } catch (e) { mem = clean(null); } }
    } catch (e) { works = false; }
    function write() {
      if (!works) return false;
      try { storage.setItem(KEY, JSON.stringify(mem)); return true; } catch (e) { works = false; return false; }
    }
    return {
      works: function () { return works; },
      prefs: function () { return Object.assign({}, mem.preferences); },
      setPref: function (k, v) { if (PREFS[k] && PREFS[k].indexOf(v) >= 0) { mem.preferences[k] = v; write(); } },
      record: function (scope, input) { var r = mem.records[scope + ":" + input]; return r ? Object.assign({}, r) : null; },
      // A finished Challenge round (not a review). Saved once per roundId. Returns what changed.
      finish: function (s, ms) {
        if (s.mode !== "challenge" || s.review || saved[s.roundId] || !LIMIT[s.scope]) return null;
        if (s.total !== LIMIT[s.scope] || !(s.correct >= 0 && s.correct <= s.total)) return null;
        saved[s.roundId] = true;
        var k = s.scope + ":" + (s.inputBucket === "locations" ? "locations" : "map"), prev = mem.records[k] || null;
        var perfect = s.correct === s.total, t = Math.round(ms);
        var r = { bestCorrect: prev ? Math.max(prev.bestCorrect, s.correct) : s.correct,
          fastestPerfectMs: prev ? prev.fastestPerfectMs : null, completedRuns: (prev ? prev.completedRuns : 0) + 1 };
        var fasterTime = perfect && t > 0 && (r.fastestPerfectMs === null || t < r.fastestPerfectMs);
        if (fasterTime) r.fastestPerfectMs = t;
        mem.records[k] = r; write();
        return { key: k, record: Object.assign({}, r), newBest: !prev || s.correct > prev.bestCorrect, newFastest: fasterTime };
      },
      reset: function () { mem = clean(null); saved = {}; if (works) { try { storage.removeItem(KEY); } catch (e) {} } }
    };
  }

  var API = { KEY: KEY, create: create, clean: clean, RECORD_KEYS: RECORD_KEYS, LIMIT: LIMIT };
  if (typeof module === "object" && module.exports) module.exports = API; else root.MM_STORE = API;
})(typeof globalThis !== "undefined" ? globalThis : this);

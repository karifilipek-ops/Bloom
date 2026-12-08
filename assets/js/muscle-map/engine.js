// Muscle Map game rules: rounds, answers, scoring, results. Pure functions over plain state objects (each
// transition returns a new state and never edits the old one), so the screen code has one source of truth
// and the rules can be unit tested in Node (tests/muscle-map.test.js).
(function (root) {
  "use strict";
  var C = typeof module === "object" && module.exports ? require("./content.js") : { MUSCLES: root.MM_MUSCLES, LESSONS: root.MM_LESSONS };
  var MUSCLES = C.MUSCLES, LESSONS = C.LESSONS, BY_ID = {};
  MUSCLES.forEach(function (m) { BY_ID[m.id] = m; });
  // Detailed anatomy: "all" deals 12 of the 50 targets at random; each regional lesson plays all of its targets.
  var SCOPES = { all: MUSCLES.map(function (m) { return m.id; }) }, ROUND_SIZE = { all: 12 };
  LESSONS.forEach(function (l) { SCOPES[l.id] = MUSCLES.filter(function (m) { return m.lesson === l.id; }).map(function (m) { return m.id; }); });
  function roundSize(scope) { return ROUND_SIZE[scope] || SCOPES[scope].length; }
  var MODES = ["learn", "challenge"];

  function shuffle(list, rng) {                      // Fisher-Yates, on a copy
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor((rng || Math.random)() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  var seq = 0;
  function newId() { seq += 1; return "r" + Date.now().toString(36) + "-" + seq + "-" + Math.floor(Math.random() * 1e6).toString(36); }
  function assign(o, patch) { var n = {}, k; for (k in o) n[k] = o[k]; for (k in patch) n[k] = patch[k]; return n; }
  function setQ(state, q) { var qs = state.questions.slice(); qs[state.i] = q; return assign(state, { questions: qs }); }

  // A new round. opts: { mode, scope, ids (review subset), rng, inputMode }
  function newRound(opts) {
    var mode = MODES.indexOf(opts.mode) >= 0 ? opts.mode : "learn";
    var scope = SCOPES[opts.scope] ? opts.scope : "all";
    var review = !!opts.ids;
    var pool = review ? opts.ids.filter(function (id, k, a) { return BY_ID[id] && a.indexOf(id) === k; }) : SCOPES[scope];
    if (!pool.length) throw new Error("empty round");
    var order = shuffle(pool, opts.rng);
    if (!review) order = order.slice(0, roundSize(scope));
    return {
      phase: "answering", roundId: newId(), mode: review ? "learn" : mode, scope: scope, review: review,
      inputBucket: opts.inputMode === "locations" ? "locations" : "map",
      i: 0, view: BY_ID[order[0]].view,
      questions: order.map(function (id) { return { id: id, wrong: 0, picks: [], outcome: null, assisted: false }; })
    };
  }
  function current(state) { return state.questions[state.i]; }
  function target(state) { return BY_ID[current(state).id]; }
  function isLive(state, token) { return !!token && token.roundId === state.roundId && token.i === state.i; }

  // An answer: the id of the region (or location button) chosen. Ignored unless the round, the question and
  // the phase all still match (stale callbacks, a second tap, a held key).
  function answer(state, token, pickedId) {
    if (state.phase !== "answering" || !isLive(state, token) || !BY_ID[pickedId]) return { state: state, event: null };
    var q = current(state), right = pickedId === q.id, picks = q.picks.concat([pickedId]);
    if (state.mode === "challenge") {
      return { state: assign(setQ(state, assign(q, { picks: picks, outcome: right ? "correct" : "missed", wrong: right ? 0 : 1 })), { phase: "feedback", view: BY_ID[q.id].view }),
        event: { type: right ? "correct" : "missed", picked: pickedId } };
    }
    if (right) {
      return { state: assign(setQ(state, assign(q, { picks: picks, outcome: q.wrong ? "second" : "first" })), { phase: "feedback" }),
        event: { type: q.wrong ? "second" : "first", picked: pickedId } };
    }
    if (q.wrong === 0) {                               // Learn, first miss: say what they picked, one more try
      return { state: setQ(state, assign(q, { picks: picks, wrong: 1 })), event: { type: "retry", picked: pickedId } };
    }
    return { state: assign(setQ(state, assign(q, { picks: picks, wrong: 2, outcome: "assisted", assisted: true })), { phase: "feedback", view: BY_ID[q.id].view }),
      event: { type: "revealed", picked: pickedId } };
  }
  // Learn only: reveal the answer (counts as assisted, no first-try credit).
  function showMe(state, token) {
    if (state.mode !== "learn" || state.phase !== "answering" || !isLive(state, token)) return { state: state, event: null };
    var q = current(state);
    return { state: assign(setQ(state, assign(q, { outcome: "assisted", assisted: true })), { phase: "feedback", view: BY_ID[q.id].view }),
      event: { type: "shown" } };
  }
  function next(state, token) {
    if (state.phase !== "feedback" || !isLive(state, token)) return state;
    if (state.i >= state.questions.length - 1) return assign(state, { phase: "results" });
    var i = state.i + 1;
    return assign(state, { phase: "answering", i: i, view: BY_ID[state.questions[i].id].view });
  }
  function setView(state, view) {
    if ((view !== "front" && view !== "back") || state.phase === "results") return state;
    return assign(state, { view: view });
  }
  function pause(state) {
    if (state.phase !== "answering" && state.phase !== "feedback") return state;
    return assign(state, { phase: "paused", resumeTo: state.phase });
  }
  function resume(state) {
    if (state.phase !== "paused") return state;
    return assign(state, { phase: state.resumeTo || "answering", resumeTo: null });
  }
  function useLocations(state) { return state.inputBucket === "locations" ? state : assign(state, { inputBucket: "locations" }); }

  function summary(state) {
    var qs = state.questions, n = qs.length, count = function (o) { return qs.filter(function (q) { return q.outcome === o; }).length; };
    var s = { total: n, mode: state.mode, scope: state.scope, review: state.review, inputBucket: state.inputBucket, roundId: state.roundId };
    if (state.mode === "learn") {
      s.firstTry = count("first"); s.secondTry = count("second"); s.assisted = count("assisted");
      s.explored = qs.filter(function (q) { return q.outcome; }).length;
      s.misses = qs.filter(function (q) { return q.outcome && q.outcome !== "first"; }).map(function (q) { return q.id; });
    } else {
      s.correct = count("correct");
      s.misses = qs.filter(function (q) { return q.outcome === "missed"; }).map(function (q) { return q.id; });
    }
    return s;
  }

  // Answer time: integer milliseconds, summed over the periods the question was ready and accepting answers.
  function timer(now) {
    now = now || function () { return performance.now(); };
    var total = 0, since = null;
    return {
      start: function () { if (since == null) since = now(); },
      stop: function () { if (since != null) { total += Math.max(0, Math.round(now() - since)); since = null; } },
      running: function () { return since != null; },
      ms: function () { return total + (since != null ? Math.max(0, Math.round(now() - since)) : 0); },
      reset: function () { total = 0; since = null; }
    };
  }
  function formatTime(ms) {
    ms = Math.max(0, Math.floor(ms || 0));
    var m = Math.floor(ms / 60000), s = Math.floor(ms / 1000) % 60, t = Math.floor(ms / 100) % 10;
    return (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s + "." + t;
  }

  var API = { MUSCLES: MUSCLES, LESSONS: LESSONS, BY_ID: BY_ID, SCOPES: SCOPES, roundSize: roundSize, shuffle: shuffle, newRound: newRound, current: current, target: target,
    answer: answer, showMe: showMe, next: next, setView: setView, pause: pause, resume: resume, useLocations: useLocations,
    summary: summary, timer: timer, formatTime: formatTime };
  if (typeof module === "object" && module.exports) module.exports = API; else root.MM_ENGINE = API;
})(typeof globalThis !== "undefined" ? globalThis : this);

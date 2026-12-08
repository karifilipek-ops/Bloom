// Muscle Map: the screens (Ready, playing, paused, results) for /learn/muscle-map/. The rules live in engine.js,
// storage in store.js and the 50 targets in content.js (generated from the 3D asset map). The body is the supplied
// 3D viewer (learn/muscle-map/assets/3d/BodymathMuscleViewer.bundle.js): it shows the models and reports which
// muscle mesh was tapped; every score decision stays here.
(function () {
  "use strict";
  var root = document.getElementById("mm");
  if (!root) return;
  if (!window.BM_LEARN_ON) {                         // live site before launch: nothing to play (layout.js LEARN_LIVE)
    root.innerHTML = '<div class="mm-card mm-center"><p>Muscle Map isn&rsquo;t available yet.</p><p><a class="btn" href="/">See the calculators &#9656;</a></p></div>';
    return;
  }
  var E = window.MM_ENGINE, store = window.MM_STORE.create();
  var prefs = store.prefs();
  var BASE = "/learn/muscle-map/assets/3d/";
  var LABEL = { learn: "Learn", challenge: "Challenge" };
  var SCOPE_LABEL = { all: "All regions" };
  E.LESSONS.forEach(function (l) { SCOPE_LABEL[l.id] = l.label; });
  var now = function () { return performance.now(); };

  // ---------- state ----------
  var state = null;            // the round (engine state) or null on Ready
  var screen = "ready";        // ready | play | results
  var timer = E.timer(now);
  var mapReady = false, mapFailed = false;
  var lastAccepted = -1e9, nextLock = false;
  var feedback = null;         // { event } for the question on screen
  var locOpen = false, confirming = false;
  var result = null;           // { summary, ms, saved }

  function esc(t) { return String(t).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function name(id) { var l = E.BY_ID[id].label; return l.charAt(0).toLowerCase() + l.slice(1); }   // "the deltoid — posterior portion"
  function instance() { return state ? state.roundId + ":" + state.i : null; }

  // ---------- the 3D viewer: made once, moved between screens ----------
  var host = document.createElement("div"); host.className = "mm-3d";
  var viewer = null, mapping = null, viewerP = null, modelLoaded = null;
  function ensureViewer() {
    if (viewerP) return viewerP;
    viewerP = Promise.all([import(BASE + "BodymathMuscleViewer.bundle.js?v=1"), fetch(BASE + "Muscle_Map_Asset_Map.json?v=1").then(function (r) { if (!r.ok) throw new Error("map"); return r.json(); })])
      .then(function (res) {
        mapping = res[1];
        viewer = new res[0].BodymathMuscleViewer(host, {
          mapping: mapping,
          modelURLs: { male: BASE + "Muscle_Map_Male.glb?v=1", female: BASE + "Muscle_Map_Female.glb?v=1" },
          onSelect: function (id, detail) {
            if (!state || detail.questionId !== instance()) return;            // stale or Ready-screen taps
            submit(id, detail.source === "accessible-choice" ? "locations" : "map");
          },
          onLoadingChange: function (loading) {
            mapReady = !loading && !mapFailed && !!modelLoaded; host.classList.toggle("is-loading", loading); syncTimer(); syncEnabled();
          },
          onModelLoaded: function (info) { modelLoaded = info.model; mapFailed = false; mapReady = true; hideFail(); syncTimer(); syncEnabled(); refreshChoices(); },
          onViewChange: function () { clearTimeout(choiceT); if (locOpen) choiceT = setTimeout(refreshChoices, 150); },
          onError: function () { mapFailed = true; mapReady = false; showFail(); syncTimer(); }
        });
        window.__mmViewer = viewer;                    // tests only
        return viewer;
      });
    viewerP.catch(function () { mapFailed = true; showFail(); });
    return viewerP;
  }
  function loadModel(model) {
    return ensureViewer().then(function (v) {
      if (v.model === model && modelLoaded === model) return v;
      mapReady = false; syncTimer();
      return v.loadModel(model).then(function () { return v; });
    });
  }
  function syncEnabled() { if (viewer) viewer.setEnabled(!!state && screen === "play" && state.phase === "answering" && mapReady); }
  function showFail() {
    var f = root.querySelector(".mm-artfail"); if (f) f.hidden = false;
    if (screen === "play") setLocs(true);
  }
  function hideFail() { var f = root.querySelector(".mm-artfail"); if (f) f.hidden = true; }

  // ---------- timing: only while a Challenge question is on screen, loaded and waiting for an answer ----------
  // (rotating and zooming the model doesn't stop the clock; loading, feedback, pause and a hidden tab do)
  var tick = 0;
  function syncTimer() {
    var run = state && screen === "play" && state.mode === "challenge" && state.phase === "answering" && mapReady && !document.hidden;
    if (run) timer.start(); else timer.stop();
    if (run && !tick) tick = setInterval(showTime, 100);
    if (!run && tick) { clearInterval(tick); tick = 0; }
    showTime();
  }
  function showTime() { var t = root.querySelector(".mm-timer"); if (t) t.textContent = E.formatTime(timer.ms()); }

  // ---------- Ready ----------
  function seg(key, label, options, value) {
    return '<fieldset class="mm-group"><legend>' + label + '</legend><div class="mm-seg" data-pref="' + key + '">' +
      options.map(function (o) {
        return '<button type="button" data-value="' + o[0] + '" aria-pressed="' + (o[0] === value) + '"><span class="mm-opt">' + o[1] + "</span>" + (o[2] ? '<span class="mm-desc">' + o[2] + "</span>" : "") + "</button>";
      }).join("") + "</div></fieldset>";
  }
  function scopeOptions() {
    return [["all", "All regions &middot; 12 of 50"]].concat(E.LESSONS.map(function (l) { return [l.id, esc(l.label) + " &middot; " + E.roundSize(l.id)]; }));
  }
  function recordLine() {
    if (prefs.mode !== "challenge") return "";
    var r = store.record(prefs.scope, prefs.inputMode), n = E.roundSize(prefs.scope);
    var where = SCOPE_LABEL[prefs.scope] + (prefs.inputMode === "locations" ? ", location buttons" : ", 3D model");
    if (!r) return '<p class="mm-record">Your best (' + where + "): none yet.</p>";
    return '<p class="mm-record">Your best (' + where + "): <b>" + r.bestCorrect + " / " + n + "</b> &middot; " +
      (r.fastestPerfectMs ? "fastest perfect round <b>" + E.formatTime(r.fastestPerfectMs) + "</b>" : "Find all " + n + " to set a time") + "</p>";
  }
  function renderReady() {
    screen = "ready"; state = null; syncTimer();
    root.innerHTML =
      '<nav class="mm-crumb" aria-label="Breadcrumb"><a href="/learn/">Learn</a> <span aria-hidden="true">&rsaquo;</span> <span>Muscle Map</span></nav>' +
      '<header class="mm-head"><h1>Muscle Map</h1><p class="mm-hook">You train them. Can you find them?</p>' +
      '<p class="mm-sub">50 muscles, heads and portions on a 3D body. Spin it, zoom in, tap the one you&rsquo;re asked for.</p></header>' +
      '<section class="mm-card mm-start" aria-labelledby="mm-start-h"><h2 id="mm-start-h" class="mm-visually-hidden">Start a round</h2>' +
      '<div class="mm-preview"><div class="mm-slot"></div><p class="mm-proto">Prototype 3D models: the final look isn&rsquo;t done, and the anatomy hasn&rsquo;t been expert-reviewed yet. This preview shows the outside only; it can&rsquo;t be answered.</p></div>' +
      '<div class="mm-controls">' +
      seg("model", "Model", [["male", "Male"], ["female", "Female"]], prefs.model) +
      seg("mode", "Mode", [["learn", "Learn", "At your pace. Mistakes help you learn."], ["challenge", "Challenge", "One try per muscle. Accuracy + answer time."]], prefs.mode) +
      seg("scope", "Lesson", scopeOptions(), prefs.scope) +
      seg("inputMode", "Input", [["map", "3D model"], ["locations", "Location buttons"]], prefs.inputMode) +
      recordLine() +
      '<button type="button" class="btn mm-go" data-act="start">' + (prefs.mode === "challenge" ? "Start challenge" : "Start learning") + "</button>" +
      '<p class="mm-small">Free to play. No sign-up.<br>Either side of the body counts.</p>' +
      (store.works() ? "" : '<p class="mm-note" role="note">Progress won&rsquo;t be saved in this browser.</p>') +
      '<div class="mm-artfail" hidden><p>The 3D model couldn&rsquo;t load.</p><button type="button" class="btn" data-act="retry">Retry</button><p class="mm-small">You can still play with location buttons.</p></div>' +
      "</div></section>";
    root.querySelector(".mm-slot").appendChild(host);
    loadModel(prefs.model).then(function (v) {
      if (screen !== "ready") return;
      v.setQuestion(null); v.setLayer("appearance"); v.setEnabled(false);   // outside only: never answerable
    }).catch(function () {});
    if (mapFailed) showFail();
  }

  // ---------- playing ----------
  function renderPlay() {
    screen = "play"; feedback = null; confirming = false;
    root.innerHTML =
      '<section class="mm-play" aria-labelledby="mm-prompt">' +
      '<div class="mm-statusrow"><span class="mm-count"></span><span class="mm-mode"></span>' +
      '<span class="mm-timer" role="timer" aria-live="off" aria-label="Answer time"' + (state.mode === "challenge" ? "" : " hidden") + ">00:00.0</span>" +
      '<button type="button" class="mm-pause" data-act="pause">Pause</button></div>' +
      '<ol class="mm-ticks" aria-hidden="true"></ol>' +
      '<div class="mm-live">' +
      '<h2 id="mm-prompt" class="mm-prompt" tabindex="-1"></h2>' +
      '<p class="mm-layer"></p>' +
      '<div class="mm-board">' +
      '<button type="button" class="mm-loc-toggle" data-act="locs" aria-expanded="false" aria-controls="mm-locs">Use location buttons</button>' +
      '<div class="mm-stagewrap"><div class="mm-slot"></div>' +
      '<div class="mm-artfail" hidden><p>The 3D model couldn&rsquo;t load.</p><button type="button" class="btn" data-act="retry">Retry</button><p class="mm-small">You can still answer with the location buttons.</p></div></div>' +
      '<p class="mm-proto">Prototype model &middot; anatomy not yet expert-reviewed</p>' +
      '<div class="mm-locs" id="mm-locs" role="group" aria-label="Places on the body you can see now" hidden></div>' +
      "</div>" +
      '<div class="mm-feedback"><p class="mm-msg" role="status" aria-live="polite"></p><div class="mm-fact"></div>' +
      '<div class="mm-actions"><button type="button" class="mm-showme" data-act="showme">Show me</button>' +
      '<button type="button" class="btn mm-next" data-act="next" hidden>Next muscle</button></div></div>' +
      "</div>" +
      '<div class="mm-paused" hidden></div>' +
      "</section>";
    root.querySelector(".mm-slot").appendChild(host);
    if (mapFailed) showFail();
    if (prefs.inputMode === "locations") setLocs(true);
    drawQuestion(true, true);
    toTop(root.querySelector(".mm-play"));
  }
  // fresh: a new question (set its layer and starting view); otherwise just redraw the feedback
  function drawQuestion(focus, fresh) {
    var q = E.current(state), t = E.target(state), n = state.questions.length;
    root.querySelector(".mm-count").textContent = (state.i + 1) + " of " + n;
    root.querySelector(".mm-mode").textContent = state.review ? "Review" : LABEL[state.mode];
    root.querySelector(".mm-ticks").innerHTML = state.questions.map(function (x, k) { return '<li class="' + (k < state.i || (k === state.i && x.outcome) ? "done" : k === state.i ? "now" : "") + '"></li>'; }).join("");
    root.querySelector(".mm-prompt").textContent = "Find the " + name(q.id);
    if (fresh) setupView(t);
    var resolved = state.phase === "feedback";
    var msg = root.querySelector(".mm-msg"), fact = root.querySelector(".mm-fact");
    var showme = root.querySelector(".mm-showme"), next = root.querySelector(".mm-next");
    showme.hidden = state.mode !== "learn" || resolved;
    next.hidden = !resolved;
    next.textContent = state.i >= n - 1 ? "See results" : "Next muscle";
    nextLock = false;
    if (!feedback) { msg.innerHTML = '<span class="mm-help">Tap the muscle on the model. Drag to turn it, pinch or use + and &minus; to zoom. Either side counts.</span>'; fact.innerHTML = ""; }
    else writeFeedback(q, t);
    paint();
    syncEnabled();
    if (focus) root.querySelector(".mm-prompt").focus({ preventScroll: true });
  }
  function setupView(t) {
    var layerLabel = mapping && mapping.layers[t.layer] ? mapping.layers[t.layer].label : "";
    var lay = root.querySelector(".mm-layer");
    lay.textContent = t.layer === "surface" ? "" : "Showing a deeper layer: " + layerLabel;
    loadModel(prefs.model).then(function (v) {
      if (!state || screen !== "play") return;
      var tt = E.target(state);
      if (!lay.textContent && mapping && tt.layer !== "surface") lay.textContent = "Showing a deeper layer: " + mapping.layers[tt.layer].label;
      v.setQuestion({ id: instance(), layer: tt.layer, view: mapping.targets[tt.id].viewPreset });
      paint(); syncEnabled(); syncTimer(); refreshChoices();
    }).catch(function () {});
  }
  function writeFeedback(q, t) {
    var ev = feedback.event, msg = root.querySelector(".mm-msg"), fact = root.querySelector(".mm-fact");
    var picked = ev.picked ? name(ev.picked) : "", here = "Here is the " + name(q.id) + ".";
    var html;
    if (ev.type === "retry") html = '<span class="mm-ic mm-ic-x" aria-hidden="true">&times;</span> That&rsquo;s the ' + esc(picked) + ". Try again.";
    else if (ev.type === "first" || ev.type === "correct") html = '<span class="mm-ic mm-ic-ok" aria-hidden="true">&#10003;</span> Found it.';
    else if (ev.type === "second") html = '<span class="mm-ic mm-ic-ok" aria-hidden="true">&#10003;</span> Found it on your second try.';
    else if (ev.type === "missed") html = '<span class="mm-ic mm-ic-x" aria-hidden="true">&times;</span> Not quite: that&rsquo;s the ' + esc(picked) + ". " + esc(here);
    else html = '<span class="mm-ic mm-ic-shown" aria-hidden="true">&#9680;</span> ' + (ev.type === "revealed" ? "That&rsquo;s the " + esc(picked) + ". " : "") +
      esc(here) + ' <span class="mm-assist">Shown answer, not counted as first try.</span>';
    msg.innerHTML = html;
    fact.innerHTML = ev.type === "retry" ? "" :
      '<p class="mm-name"><b>' + esc(t.label) + "</b></p><p>" + esc(t.locationLabel) + ". " + esc(t.fact) + "</p>";
  }
  // Colours on the actual muscle meshes. Before an answer nothing is marked. A wrong pick turns coral; the
  // answer turns mint when found, lavender when shown.
  function paint() {
    if (!viewer || !state || screen !== "play") return;
    var q = E.current(state), resolved = state.phase === "feedback";
    viewer.clearStates();
    q.picks.forEach(function (id) { if (id !== q.id) viewer.setRegionState(id, "wrong"); });
    if (resolved) viewer.setRegionState(q.id, q.assisted || q.outcome === "missed" ? "revealed" : "correct");
  }
  // Location buttons: the targets visible in the current view and layer, by place, not by name.
  var choiceT = 0;
  function refreshChoices() {
    var box = root.querySelector(".mm-locs");
    if (!box || !locOpen || screen !== "play") return;
    var list;
    if (viewer && mapReady && !mapFailed) list = viewer.getAvailableChoices();
    else {                                             // no 3D model: the places in this target's lesson
      var t = state && E.target(state);
      list = t ? E.MUSCLES.filter(function (m) { return m.lesson === t.lesson; }).map(function (m) { return { id: m.id, locationLabel: m.locationLabel }; }) : [];
    }
    list.sort(function (a, b) { return a.locationLabel.localeCompare(b.locationLabel); });
    var html = list.map(function (c) { return '<button type="button" class="mm-loc" data-loc="' + c.id + '">' + esc(c.locationLabel) + "</button>"; }).join("");
    if (box.innerHTML !== html) box.innerHTML = html;
  }
  function setLocs(open) {
    locOpen = open;
    var b = root.querySelector(".mm-loc-toggle"), l = root.querySelector(".mm-locs");
    if (!b) return;
    b.setAttribute("aria-expanded", String(open)); b.textContent = open ? "Hide location buttons" : "Use location buttons";
    l.hidden = !open;
    if (open && state) state = E.useLocations(state);   // any round that shows them counts as a "locations" round
    refreshChoices();
  }

  // One handler for every answer: taps on the model and location buttons.
  function submit(id, source) {
    if (!state || screen !== "play" || state.phase !== "answering") return;
    if (source === "map" && !mapReady) return;
    var t = now();
    if (t - lastAccepted < 300) return;                // a double tap is one answer
    var token = { roundId: state.roundId, i: state.i };
    timer.stop();                                      // the answer ends this timing period
    var r = E.answer(state, token, id);
    if (!r.event) { syncTimer(); return; }
    lastAccepted = t;
    state = r.state;
    feedback = { event: r.event };
    drawQuestion(false, false);
    syncTimer();
  }
  function doShowMe() {
    if (!state || state.phase !== "answering") return;
    var r = E.showMe(state, { roundId: state.roundId, i: state.i });
    if (!r.event) return;
    state = r.state; feedback = { event: r.event }; drawQuestion(false, false); syncTimer();
  }
  function doNext() {
    if (!state || state.phase !== "feedback" || nextLock) return;
    nextLock = true;
    var before = state;
    state = E.next(state, { roundId: state.roundId, i: state.i });
    if (state === before) { nextLock = false; return; }
    if (state.phase === "results") return finish();
    feedback = null; drawQuestion(true, true); syncTimer();
    var pr = root.querySelector(".mm-statusrow"); if (pr && pr.getBoundingClientRect().top < 0) toTop(pr);
  }
  function toTop(el) {
    if (!el) return;
    var y = el.getBoundingClientRect().top + window.scrollY - 12;
    window.scrollTo({ top: Math.max(0, y), behavior: "instant" });
  }

  // ---------- pause ----------
  function pause() {
    if (!state || screen !== "play" || (state.phase !== "answering" && state.phase !== "feedback")) return;
    state = E.pause(state); syncTimer(); syncEnabled();
    root.querySelector(".mm-live").hidden = true;
    var p = root.querySelector(".mm-paused");
    p.hidden = false; confirming = false; drawPaused();
    root.querySelector(".mm-pause").hidden = true;
    var r = p.querySelector("[data-act=resume]"); if (r) r.focus();
  }
  function drawPaused() {
    var p = root.querySelector(".mm-paused");
    p.innerHTML = '<div class="mm-card mm-center"><h2>Paused</h2><p>Pick up where you left off.</p>' +
      '<button type="button" class="btn" data-act="resume">Resume</button>' +
      '<div class="mm-controls">' + seg("model", "Model", [["male", "Male"], ["female", "Female"]], prefs.model) + "</div>" +
      (confirming ? '<div class="mm-confirm" role="group" aria-label="Leave this round?"><p>Leave this round? It won&rsquo;t be saved.</p>' +
        '<button type="button" class="mm-link" data-act="exit-yes">Leave round</button> <button type="button" class="mm-link" data-act="exit-no">Keep playing</button></div>'
        : '<button type="button" class="mm-link" data-act="exit">Exit round</button>') + "</div>";
  }
  function resume() {
    if (!state || state.phase !== "paused") return;
    state = E.resume(state);
    root.querySelector(".mm-paused").hidden = true;
    root.querySelector(".mm-live").hidden = false;
    root.querySelector(".mm-pause").hidden = false;
    if (viewer) viewer.resize();
    // the model may have changed while paused: load it (same view, layer and colours); timing waits for it
    loadModel(prefs.model).then(function () { paint(); syncEnabled(); syncTimer(); refreshChoices(); }).catch(function () {});
    drawQuestion(true, false);
    syncTimer();
  }

  // ---------- results ----------
  function finish() {
    timer.stop(); syncTimer();
    var s = E.summary(state), ms = timer.ms(), saved = null;
    if (s.mode === "challenge" && !s.review) saved = store.finish(s, ms);
    result = { summary: s, ms: ms, saved: saved };
    if (viewer) { viewer.clearStates(); viewer.setEnabled(false); }
    renderResults();
  }
  function renderResults() {
    screen = "results";
    var s = result.summary, list = s.misses.map(function (id) { return "<li>" + esc(E.BY_ID[id].label) + ' <span class="mm-small">' + esc(E.BY_ID[id].locationLabel) + "</span></li>"; }).join("");
    var body;
    if (s.mode === "learn") {
      body = '<p class="mm-score"><b>' + s.firstTry + " / " + s.total + "</b> first try</p>" +
        "<p>Explored " + s.explored + " of " + s.total + (s.review ? " in this review." : " targets.") +
        (s.secondTry ? " Found on the second try: " + s.secondTry + "." : "") + (s.assisted ? " Shown: " + s.assisted + "." : "") + "</p>";
    } else {
      var rec = result.saved && result.saved.record, n = s.total;
      body = '<p class="mm-score"><b>' + s.correct + " / " + n + '</b> correct</p><p class="mm-time">Answer time <b>' + E.formatTime(result.ms) + "</b></p>";
      if (rec) body += '<p class="mm-record">Your best: <b>' + rec.bestCorrect + " / " + n + "</b>" + (result.saved.newBest ? " (new best)" : "") + " &middot; " +
        (rec.fastestPerfectMs ? "fastest perfect round <b>" + E.formatTime(rec.fastestPerfectMs) + "</b>" + (result.saved.newFastest ? " (new record)" : "") : "Find all " + n + " to set a time") + "</p>";
    }
    root.innerHTML =
      '<section class="mm-card mm-results" aria-labelledby="mm-res-h"><h2 id="mm-res-h" tabindex="-1">Round complete</h2>' + body +
      (list ? "<h3>" + (s.mode === "learn" ? "Not first try" : "Missed") + '</h3><ul class="mm-misses">' + list + "</ul>" : "") +
      '<div class="mm-actions">' + (s.misses.length && !s.review ? '<button type="button" class="btn" data-act="review">Review misses</button>' : "") +
      '<button type="button" class="btn" data-act="again">Play again</button>' +
      '<button type="button" class="mm-link" data-act="change">Change mode</button></div></section>';
    root.querySelector("#mm-res-h").focus({ preventScroll: true });
    toTop(root.querySelector(".mm-results"));
    state = null;
  }

  // ---------- start a round ----------
  function start(ids) {
    lastAccepted = -1e9; timer.reset(); locOpen = false;
    state = E.newRound({ mode: prefs.mode, scope: prefs.scope, inputMode: prefs.inputMode, ids: ids });
    renderPlay();
  }

  // ---------- events ----------
  root.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("button");
    if (!b || !root.contains(b) || host.contains(b)) return;        // the viewer's own buttons handle themselves
    var pref = b.closest("[data-pref]");
    if (pref) {
      var k = pref.getAttribute("data-pref"), v = b.dataset.value;
      prefs[k] = v; store.setPref(k, v);
      pref.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      if (screen === "ready") { var keep = document.activeElement && document.activeElement.dataset.value; renderReady(); refocus(k, keep); }
      // paused: the new model loads on Resume; the round carries on unchanged
      return;
    }
    if (b.dataset.loc) {
      var id = b.dataset.loc;
      if (viewer && mapReady && !mapFailed) viewer.select(id, { source: "accessible-choice" });   // routed back through onSelect
      else submit(id, "locations");
      return;
    }
    switch (b.dataset.act) {
      case "start": return start();
      case "showme": return doShowMe();
      case "next": return doNext();
      case "pause": return pause();
      case "resume": return resume();
      case "exit": confirming = true; drawPaused(); var y = root.querySelector("[data-act=exit-yes]"); if (y) y.focus(); return;
      case "exit-no": confirming = false; drawPaused(); var x = root.querySelector("[data-act=exit]"); if (x) x.focus(); return;
      case "exit-yes": state = null; timer.reset(); renderReady(); var go = root.querySelector(".mm-go"); if (go) go.focus(); return;
      case "locs": setLocs(!locOpen); return;
      case "retry":
        mapFailed = false; hideFail();
        if (!viewer) viewerP = null;                   // the viewer code itself failed: fetch it again
        loadModel(prefs.model).then(function () { if (screen === "play" && state) setupView(E.target(state)); else if (screen === "ready") renderReady(); }).catch(function () {});
        return;
      case "review": return start(result.summary.misses);
      case "again": return start();
      case "change": renderReady(); var g = root.querySelector(".mm-go"); if (g) g.focus(); return;
    }
  });
  function refocus(k, v) { var b = root.querySelector('[data-pref="' + k + '"] [data-value="' + v + '"]'); if (b) b.focus(); }
  // hovering or focusing a location button outlines that muscle on the model (without naming it)
  function hl(e, on) {
    var b = e.target.closest && e.target.closest(".mm-loc"); if (!b || !viewer || !state || state.phase !== "answering") return;
    viewer.setHover(on ? b.dataset.loc : null);
  }
  root.addEventListener("mouseover", function (e) { hl(e, true); });
  root.addEventListener("mouseout", function (e) { hl(e, false); });
  root.addEventListener("focusin", function (e) { hl(e, true); });
  root.addEventListener("focusout", function (e) { hl(e, false); });
  // A held Enter/Space doesn't keep pressing buttons.
  document.addEventListener("keydown", function (e) {
    if (e.repeat && (e.key === "Enter" || e.key === " ") && root.contains(document.activeElement)) e.preventDefault();
  }, true);
  // Leaving the tab pauses; coming back needs Resume.
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) { if (state && screen === "play" && state.phase !== "paused") pause(); else syncTimer(); }
  });
  window.addEventListener("pagehide", function () { timer.stop(); });

  // tests only
  window.__mm = { start: function (ids) { start(ids); }, state: function () { return state; }, ms: function () { return timer.ms(); }, mapReady: function () { return mapReady; }, store: store, instance: instance };
  renderReady();
})();

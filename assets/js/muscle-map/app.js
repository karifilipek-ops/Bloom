// Muscle Map: the screens (Ready, playing, paused, results) for /learn/muscle-map/. The rules live in engine.js,
// storage in store.js, region shapes in regions.js and the 12 targets in content.js.
(function () {
  "use strict";
  var root = document.getElementById("mm");
  if (!root) return;
  if (!window.BM_LEARN_ON) {                         // live site before launch: nothing to play (layout.js LEARN_LIVE)
    root.innerHTML = '<div class="mm-card mm-center"><p>Muscle Map isn&rsquo;t available yet.</p><p><a class="btn" href="/">See the calculators &#9656;</a></p></div>';
    return;
  }
  var E = window.MM_ENGINE, REG = window.MM_REGIONS, store = window.MM_STORE.create();
  var prefs = store.prefs();
  var LABEL = { learn: "Learn", challenge: "Challenge" };
  var SCOPE_LABEL = { full: "Full body", upper: "Upper body", lower: "Lower body" };
  var reduced = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  var now = function () { return performance.now(); };

  // ---------- state ----------
  var state = null;            // the round (engine state) or null on Ready
  var screen = "ready";        // ready | play | results
  var timer = E.timer(now);
  var mapReady = false, mapFailed = false, loadToken = 0;
  var lastAccepted = -1e9, nextLock = false;
  var feedback = null;         // { event, pickedView } for the question on screen
  var locOpen = false, zoomed = false, confirming = false;
  var result = null;           // { summary, ms, saved }

  function esc(t) { return String(t).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function low(id) { return E.BY_ID[id].label.toLowerCase(); }
  function art(model, view) { return "/assets/img/muscle-map/" + model + "-" + view + ".webp?v=1"; }
  var imgCache = {};
  function loadImg(src) {
    if (!imgCache[src]) imgCache[src] = new Promise(function (res, rej) {
      var im = new Image(); im.onload = function () { res(im); }; im.onerror = function () { delete imgCache[src]; rej(new Error("art")); }; im.src = src;
    });
    return imgCache[src];
  }
  function preload(model) { loadImg(art(model, "front")).catch(function () {}); loadImg(art(model, "back")).catch(function () {}); }

  // ---------- timing: only while a Challenge question is on screen, loaded and waiting for an answer ----------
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
  function seg(name, label, options, value) {
    return '<fieldset class="mm-group"><legend>' + label + '</legend><div class="mm-seg" data-pref="' + name + '">' +
      options.map(function (o) {
        return '<button type="button" data-value="' + o[0] + '" aria-pressed="' + (o[0] === value) + '"><span class="mm-opt">' + o[1] + "</span>" + (o[2] ? '<span class="mm-desc">' + o[2] + "</span>" : "") + "</button>";
      }).join("") + "</div></fieldset>";
  }
  function recordLine() {
    if (prefs.mode !== "challenge") return "";
    var r = store.record(prefs.scope, prefs.inputMode), n = E.SCOPES[prefs.scope].length;
    var where = SCOPE_LABEL[prefs.scope] + (prefs.inputMode === "locations" ? ", location buttons" : ", map");
    if (!r) return '<p class="mm-record">Your best (' + where + "): none yet.</p>";
    return '<p class="mm-record">Your best (' + where + "): <b>" + r.bestCorrect + " / " + n + "</b> &middot; " +
      (r.fastestPerfectMs ? "fastest perfect round <b>" + E.formatTime(r.fastestPerfectMs) + "</b>" : "Find all " + n + " to set a time") + "</p>";
  }
  function renderReady() {
    screen = "ready"; state = null; syncTimer();
    root.innerHTML =
      '<nav class="mm-crumb" aria-label="Breadcrumb"><a href="/learn/">Learn</a> <span aria-hidden="true">&rsaquo;</span> <span>Muscle Map</span></nav>' +
      '<header class="mm-head"><h1>Muscle Map</h1><p class="mm-hook">You train them. Can you find them?</p>' +
      '<p class="mm-sub">Learn 12 muscles and muscle groups, one tap at a time.</p></header>' +
      '<section class="mm-card mm-start" aria-labelledby="mm-start-h"><h2 id="mm-start-h" class="mm-visually-hidden">Start a round</h2>' +
      '<div class="mm-teaser" aria-hidden="true"><img src="' + art(prefs.model, "front") + '" alt="" width="360" height="865"><img src="' + art(prefs.model, "back") + '" alt="" width="360" height="865"></div>' +
      '<div class="mm-controls">' +
      seg("model", "Model", [["male", "Male"], ["female", "Female"]], prefs.model) +
      seg("mode", "Mode", [["learn", "Learn", "At your pace. Mistakes help you learn."], ["challenge", "Challenge", "One try per muscle. Accuracy + answer time."]], prefs.mode) +
      seg("scope", "Body set", [["full", "Full body &middot; 12"], ["upper", "Upper body &middot; 8"], ["lower", "Lower body &middot; 4"]], prefs.scope) +
      seg("inputMode", "Input", [["map", "Map"], ["locations", "Location buttons"]], prefs.inputMode) +
      recordLine() +
      '<button type="button" class="btn mm-go" data-act="start">' + (prefs.mode === "challenge" ? "Start challenge" : "Start learning") + "</button>" +
      '<p class="mm-small">Free to play. No sign-up.<br>Tap either side of the named muscle.</p>' +
      (store.works() ? "" : '<p class="mm-note" role="note">Progress won&rsquo;t be saved in this browser.</p>') +
      "</div></section>";
    preload(prefs.model);
  }

  // ---------- playing ----------
  function regionsSVG(model, view) {
    var regs = REG[model + "-" + view], paths = "";
    Object.keys(regs).forEach(function (id) {
      regs[id].forEach(function (d) { paths += '<path class="mm-r" data-muscle="' + id + '" d="' + d + '"></path>'; });
    });
    return '<svg class="mm-svg" viewBox="0 0 360 865" role="img" aria-label="' + (view === "front" ? "Front" : "Back") +
      ' view of a body with selectable muscle regions" focusable="false">' +
      '<image class="mm-art" href="' + art(model, view) + '" x="0" y="0" width="360" height="865" preserveAspectRatio="xMidYMid meet"></image>' +
      '<g class="mm-regions">' + paths + "</g></svg>";
  }
  function locationsFor(view) {
    return E.MUSCLES.filter(function (m) { return m.view === view; }).map(function (m) {
      return '<button type="button" class="mm-loc" data-loc="' + m.id + '">' + esc(m.locationLabel) + "</button>";
    }).join("");
  }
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
      '<div class="mm-viewseg" role="group" aria-label="Body view"><button type="button" data-view="front">Front</button><button type="button" data-view="back">Back</button></div>' +
      '<div class="mm-board">' +
      '<button type="button" class="mm-loc-toggle" data-act="locs" aria-expanded="false" aria-controls="mm-locs">Use location buttons</button>' +
      '<div class="mm-stagewrap"><div class="mm-stage"></div>' +
      '<button type="button" class="mm-zoom" data-act="zoom" aria-pressed="false">Zoom</button>' +
      '<div class="mm-artfail" hidden><p>The body map couldn&rsquo;t load.</p><button type="button" class="btn mm-retry" data-act="retry">Retry</button><p class="mm-small">You can still answer with the location buttons.</p></div></div>' +
      '<div class="mm-locs" id="mm-locs" role="group" aria-label="Locations on the body" hidden></div>' +
      "</div>" +
      '<div class="mm-feedback"><p class="mm-msg" role="status" aria-live="polite"></p><div class="mm-fact"></div>' +
      '<div class="mm-actions"><button type="button" class="mm-showme" data-act="showme">Show me</button>' +
      '<button type="button" class="btn mm-next" data-act="next" hidden>Next muscle</button></div></div>' +
      "</div>" +
      '<div class="mm-paused" hidden></div>' +
      "</section>";
    if (prefs.inputMode === "locations") setLocs(true);
    drawQuestion(true);
    toTop(root.querySelector(".mm-play"));
  }
  function stageFor(view) {
    var st = root.querySelector(".mm-stage"), fail = root.querySelector(".mm-artfail");
    var my = ++loadToken;
    mapReady = false; mapFailed = false; syncTimer();
    st.innerHTML = regionsSVG(prefs.model, view);
    st.classList.add("is-loading"); fail.hidden = true;
    loadImg(art(prefs.model, view)).then(function () {
      if (my !== loadToken) return;
      st.classList.remove("is-loading"); mapReady = true; paintRegions(); syncTimer();
    }).catch(function () {
      if (my !== loadToken) return;
      st.classList.remove("is-loading"); mapFailed = true; fail.hidden = false; setLocs(true); syncTimer();
    });
  }
  function drawQuestion(focus) {
    var q = E.current(state), t = E.target(state), n = state.questions.length;
    root.querySelector(".mm-count").textContent = (state.i + 1) + " of " + n;
    root.querySelector(".mm-mode").textContent = state.review ? "Review" : LABEL[state.mode];
    root.querySelector(".mm-ticks").innerHTML = state.questions.map(function (x, k) { return '<li class="' + (k < state.i || (k === state.i && x.outcome) ? "done" : k === state.i ? "now" : "") + '"></li>'; }).join("");
    root.querySelector(".mm-prompt").textContent = "Find the " + low(q.id);
    showView();
    var resolved = state.phase === "feedback";
    var msg = root.querySelector(".mm-msg"), fact = root.querySelector(".mm-fact");
    var showme = root.querySelector(".mm-showme"), next = root.querySelector(".mm-next");
    showme.hidden = state.mode !== "learn" || resolved;
    next.hidden = !resolved;
    next.textContent = state.i >= n - 1 ? "See results" : "Next muscle";
    nextLock = false;
    if (!feedback) { msg.innerHTML = '<span class="mm-help">Tap the muscle on the body. Either side counts.</span>'; fact.innerHTML = ""; }
    else writeFeedback(q, t);
    paintRegions();
    if (focus) root.querySelector(".mm-prompt").focus({ preventScroll: true });
  }
  function writeFeedback(q, t) {
    var ev = feedback.event, msg = root.querySelector(".mm-msg"), fact = root.querySelector(".mm-fact");
    var picked = ev.picked ? low(ev.picked) : "", here = "Here are your " + low(q.id) + ".";
    var html;
    if (ev.type === "retry") html = '<span class="mm-ic mm-ic-x" aria-hidden="true">&times;</span> That&rsquo;s your ' + esc(picked) + ". Try again.";
    else if (ev.type === "first" || ev.type === "correct") html = '<span class="mm-ic mm-ic-ok" aria-hidden="true">&#10003;</span> Found it.';
    else if (ev.type === "second") html = '<span class="mm-ic mm-ic-ok" aria-hidden="true">&#10003;</span> Found it on your second try.';
    else if (ev.type === "missed") html = '<span class="mm-ic mm-ic-x" aria-hidden="true">&times;</span> Not quite: that&rsquo;s your ' + esc(picked) +
      (feedback.pickedView !== t.view ? " (on the " + feedback.pickedView + ")" : "") + ". " + esc(here);
    else html = '<span class="mm-ic mm-ic-shown" aria-hidden="true">&#9680;</span> ' + (ev.type === "revealed" ? "That&rsquo;s your " + esc(picked) + ". " : "") +
      esc(here) + ' <span class="mm-assist">Shown answer, not counted as first try.</span>';
    msg.innerHTML = html;
    fact.innerHTML = ev.type === "retry" ? "" :
      '<p class="mm-name"><b>' + esc(t.label) + "</b> &middot; " + esc(t.anatomicalName) + "</p><p>" + esc(t.hint) + " " + esc(t.fact) + "</p>";
  }
  // Region states. Before an answer every region has the same subtle outline; nothing names or marks the target.
  function paintRegions() {
    if (!state) return;
    var q = E.current(state), resolved = state.phase === "feedback";
    root.querySelectorAll(".mm-r").forEach(function (p) {
      var id = p.getAttribute("data-muscle");
      var wrong = q.picks.indexOf(id) >= 0 && id !== q.id;
      p.classList.toggle("is-wrong", wrong);
      p.classList.toggle("is-right", resolved && id === q.id && !q.assisted && q.outcome !== "missed");
      p.classList.toggle("is-shown", resolved && id === q.id && (q.assisted || q.outcome === "missed"));
    });
  }
  function showView() {
    var v = state.view;
    root.querySelectorAll(".mm-viewseg button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.view === v)); });
    var svg = root.querySelector(".mm-svg");
    if (!svg || svg.getAttribute("data-key") !== prefs.model + "-" + v) {
      stageFor(v);
      var s2 = root.querySelector(".mm-svg"); if (s2) s2.setAttribute("data-key", prefs.model + "-" + v);
    }
    var locs = root.querySelector(".mm-locs");
    if (locs && locs.getAttribute("data-view") !== v) { locs.innerHTML = locationsFor(v); locs.setAttribute("data-view", v); }
  }
  function setLocs(open) {
    locOpen = open;
    var b = root.querySelector(".mm-loc-toggle"), l = root.querySelector(".mm-locs");
    if (!b) return;
    b.setAttribute("aria-expanded", String(open)); b.textContent = open ? "Hide location buttons" : "Use location buttons";
    l.hidden = !open;
    if (open && state) state = E.useLocations(state);   // any round that shows them counts as a "locations" round
  }

  // One handler for every answer: map taps and location buttons.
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
    var pickedView = state.view;
    state = r.state;
    feedback = { event: r.event, pickedView: pickedView };
    drawQuestion(false);
    syncTimer();
  }
  function doShowMe() {
    if (!state || state.phase !== "answering") return;
    var r = E.showMe(state, { roundId: state.roundId, i: state.i });
    if (!r.event) return;
    state = r.state; feedback = { event: r.event }; drawQuestion(false); syncTimer();
  }
  function doNext() {
    if (!state || state.phase !== "feedback" || nextLock) return;
    nextLock = true;
    var before = state;
    state = E.next(state, { roundId: state.roundId, i: state.i });
    if (state === before) { nextLock = false; return; }
    if (state.phase === "results") return finish();
    feedback = null; drawQuestion(true); syncTimer();
    var pr = root.querySelector(".mm-statusrow"); if (pr && pr.getBoundingClientRect().top < 0) toTop(pr);
  }
  // bring a new screen to the top of the view (below the sticky header), so the map isn't left above the fold
  function toTop(el) {
    if (!el) return;
    var y = el.getBoundingClientRect().top + window.scrollY - 12;
    window.scrollTo({ top: Math.max(0, y), behavior: reduced ? "auto" : "instant" });
  }

  // ---------- pause ----------
  function pause() {
    if (!state || screen !== "play" || (state.phase !== "answering" && state.phase !== "feedback")) return;
    state = E.pause(state); syncTimer();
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
    drawQuestion(true);                                // reloads the art if the model changed; timing waits for it
    syncTimer();
  }

  // ---------- results ----------
  function finish() {
    timer.stop(); syncTimer();
    var s = E.summary(state), ms = timer.ms(), saved = null;
    if (s.mode === "challenge" && !s.review) saved = store.finish(s, ms);
    result = { summary: s, ms: ms, saved: saved };
    renderResults();
  }
  function renderResults() {
    screen = "results";
    var s = result.summary, list = s.misses.map(function (id) { return "<li>" + esc(E.BY_ID[id].label) + ' <span class="mm-small">' + esc(E.BY_ID[id].locationLabel) + "</span></li>"; }).join("");
    var body;
    if (s.mode === "learn") {
      body = '<p class="mm-score"><b>' + s.firstTry + " / " + s.total + "</b> first try</p>" +
        "<p>Explored " + s.explored + " of " + s.total + (s.review ? " in this review." : " muscles and groups.") +
        (s.secondTry ? " Found on the second try: " + s.secondTry + "." : "") + (s.assisted ? " Shown: " + s.assisted + "." : "") + "</p>";
    } else {
      var rec = result.saved && result.saved.record, n = s.total;
      body = '<p class="mm-score"><b>' + s.correct + " / " + n + '</b> correct</p><p class="mm-time">Answer time <b>' + E.formatTime(result.ms) + "</b></p>";
      if (rec) body += '<p class="mm-record">Your best: <b>' + rec.bestCorrect + " / " + n + "</b>" + (result.saved.newBest ? " (new best)" : "") + " &middot; " +
        (rec.fastestPerfectMs ? "fastest perfect round <b>" + E.formatTime(rec.fastestPerfectMs) + "</b>" + (result.saved.newFastest ? " (new record)" : "") : "Find all " + n + " to set a time") + "</p>";
    }
    root.innerHTML =
      '<section class="mm-card mm-results" aria-labelledby="mm-res-h"><h2 id="mm-res-h" tabindex="-1">Round complete</h2>' + body +
      (list ? '<h3>' + (s.mode === "learn" ? "Not first try" : "Missed") + '</h3><ul class="mm-misses">' + list + "</ul>" : "") +
      '<div class="mm-actions">' + (s.misses.length && !s.review ? '<button type="button" class="btn" data-act="review">Review misses</button>' : "") +
      '<button type="button" class="btn" data-act="again">Play again</button>' +
      '<button type="button" class="mm-link" data-act="change">Change mode</button></div></section>';
    root.querySelector("#mm-res-h").focus({ preventScroll: true });
    toTop(root.querySelector(".mm-results"));
    state = null;
  }

  // ---------- start a round ----------
  function start(ids) {
    lastAccepted = -1e9; timer.reset(); locOpen = false; zoomed = false;
    state = E.newRound({ mode: prefs.mode, scope: prefs.scope, inputMode: prefs.inputMode, ids: ids });
    renderPlay();
  }

  // ---------- events ----------
  var down = null;
  root.addEventListener("pointerdown", function (e) { down = { x: e.clientX, y: e.clientY, t: now() }; });
  root.addEventListener("click", function (e) {
    var path = e.target.closest && e.target.closest(".mm-r");
    if (path) {                                        // a tap on a muscle region (not a drag or a scroll)
      var moved = down ? Math.hypot(e.clientX - down.x, e.clientY - down.y) : 0;
      if (moved < 10) submit(path.getAttribute("data-muscle"), "map");
      return;
    }
    var b = e.target.closest && e.target.closest("button");
    if (!b || !root.contains(b)) return;
    var pref = b.closest("[data-pref]");
    if (pref) {
      var k = pref.getAttribute("data-pref"), v = b.dataset.value;
      prefs[k] = v; store.setPref(k, v);
      pref.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      if (screen === "ready") { var keep = document.activeElement && document.activeElement.dataset.value; renderReady(); refocus(k, keep); }
      else if (k === "model") preload(v);              // paused: the new art loads now, the round carries on unchanged
      return;
    }
    if (b.dataset.loc) return submit(b.dataset.loc, "locations");
    if (b.dataset.view && state && screen === "play") {
      if (state.view === b.dataset.view) return;
      state = E.setView(state, b.dataset.view); showView(); paintRegions(); return;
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
      case "zoom":
        zoomed = !zoomed; b.setAttribute("aria-pressed", String(zoomed)); b.textContent = zoomed ? "Zoom out" : "Zoom";
        root.querySelector(".mm-stagewrap").classList.toggle("is-zoomed", zoomed); return;
      case "retry": showViewRetry(); return;
      case "review": return start(result.summary.misses);
      case "again": return start();
      case "change": renderReady(); var g = root.querySelector(".mm-go"); if (g) g.focus(); return;
    }
  });
  function showViewRetry() { var svg = root.querySelector(".mm-svg"); if (svg) svg.removeAttribute("data-key"); showView(); }
  function refocus(k, v) { var b = root.querySelector('[data-pref="' + k + '"] [data-value="' + v + '"]'); if (b) b.focus(); }
  // hovering or focusing a location button outlines its region (without naming it)
  function hl(e, on) {
    var b = e.target.closest && e.target.closest(".mm-loc"); if (!b) return;
    root.querySelectorAll('.mm-r[data-muscle="' + b.dataset.loc + '"]').forEach(function (p) { p.classList.toggle("is-hover", on); });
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
  window.__mm = { state: function () { return state; }, ms: function () { return timer.ms(); }, mapReady: function () { return mapReady; }, store: store };
  renderReady();
})();

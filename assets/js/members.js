// Members area (private beta): the shell shared by Profile, Weight and (allowlisted Habits testers only) Habits.
//   BMMembers.shell(A, { tab, back })  compact header (wordmark + settings, back on inner screens) and the tab bar
//   BMMembers.sheet(html, opts)        a bottom sheet (opens in 620 ms, closes in 610 ms)
//   BMMembers.logWeight(opts)          the one weigh-in sheet used by Profile and Weight (BMWeightStore)
//   BMMembers.habitsAllowed(A)         true only for an existing allowlisted Habits tester on the test database
// Nothing here runs for signed-out visitors or with the accounts switch off: pages call shell() once signed in.
(function () {
  var P = window.BMProfile;
  var esc = P ? P.esc : function (s) { return String(s); };
  var reduced = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);

  // pixel icons (8x8 art, drawn with crisp edges)
  function px(d, size) { return '<svg viewBox="0 0 8 8" width="' + (size || 26) + '" height="' + (size || 26) + '" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="' + d + '"/></svg>'; }
  var ICON = {
    profile: px("M3 0h2v1h1v2h-1v1h-2v-1h-1v-2h1zM3 1v2h2v-2zM1 5h6v1h1v2h-8v-2h1zM2 6v1h4v-1z"),
    weight: px("M0 0h8v8h-8zM1 1v6h6v-6zM2 2h4v2h-4zM3 3h2v-1h-2z"),
    habits: px("M0 1h6v1h-5v5h5v-3h1v4h-7zM7 0h1v1h-1v1h-1v1h-1v1h-1v1h-1v-1h-1v-1h1v1h1v-1h1v-1h1v-1h1z"),
    calc: px("M1 0h6v8h-6zM2 1v2h4v-2zM2 4v1h1v-1zM4 4v1h1v-1zM5 4v1h1v-1zM2 6v1h1v-1zM4 6v1h1v-1zM5 6v1h1v-1z"),
    gear: '<svg viewBox="0 0 10 10" width="22" height="22" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="M4 0h2v1h-2zM1 1h1v1h-1zM3 1h4v1h-4zM8 1h1v1h-1zM2 2h6v1h-6zM1 3h3v1h-3zM6 3h3v1h-3zM0 4h4v1h-4zM6 4h4v1h-4zM0 5h4v1h-4zM6 5h4v1h-4zM1 6h3v1h-3zM6 6h3v1h-3zM2 7h6v1h-6zM1 8h1v1h-1zM3 8h4v1h-4zM8 8h1v1h-1zM4 9h2v1h-2z"/></svg>',
    back: '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M20 12H5M11 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="square"/></svg>',
    close: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" fill="none" stroke="currentColor" stroke-width="2.4"/></svg>',
    chev: '<svg class="mb-chev" viewBox="0 0 12 18" aria-hidden="true"><path d="M3 2l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.4"/></svg>',
    tick: '<svg class="mb-tick" viewBox="0 0 26 26" aria-hidden="true"><circle cx="13" cy="13" r="13" fill="#6e5eae"/><path d="M7.5 13.5l4 4 7-8" fill="none" stroke="#fff" stroke-width="2.6"/></svg>',
    cal: px("M1 1h6v6h-6zM2 3v3h4v-3zM2 0h1v1h-1zM5 0h1v1h-1z", 24),
    pencil: px("M5 0h1v1h1v1h1v1h-1v1h-1v1h-1v1h-1v1h-1v1h-3v-3h1v-1h1v-1h1v-1h1v-1h1z", 20)
  };

  // ---------- who may see Habits: an existing allowlisted tester, on the test database only ----------
  var habitsAsk = null;
  function habitsAllowed(A) {
    if (!A || !A.staging || !A.user || !A.user()) return Promise.resolve(false);
    var key = "bm.habitsOk." + A.user().id;
    try { var c = sessionStorage.getItem(key); if (c === "1" || c === "0") return Promise.resolve(c === "1"); } catch (e) {}
    habitsAsk = habitsAsk || A.client().then(function (c) { return c.rpc("habit_me"); }).then(function (r) {
      var ok = !!(r && !r.error && r.data && r.data.tester === true);
      try { sessionStorage.setItem(key, ok ? "1" : "0"); } catch (e) {}
      return ok;
    }, function () { return false; });
    return habitsAsk;
  }

  // ---------- header + tab bar ----------
  var bar = null;
  function shell(A, o) {
    o = o || {};
    document.documentElement.classList.add("mb-on");
    var head = document.querySelector(".site-header");
    if (head && !head.querySelector(".mb-gear")) {
      var g = document.createElement("a"); g.className = "mb-hbtn mb-gear"; g.href = "/profile/?view=settings"; g.setAttribute("aria-label", "Settings"); g.innerHTML = ICON.gear;
      head.appendChild(g);
    }
    var back = head && head.querySelector(".mb-back");
    if (o.back && head && !back) { back = document.createElement("a"); back.className = "mb-hbtn mb-back"; back.innerHTML = ICON.back; back.setAttribute("aria-label", "Back"); head.appendChild(back); }
    if (back) {
      if (o.back) { back.href = o.back; back.hidden = false; } else back.hidden = true;
    }
    drawTabs(o.tab, false);
    habitsAllowed(A).then(function (ok) { if (ok) drawTabs(o.tab, true); });
  }
  function unshell() {
    document.documentElement.classList.remove("mb-on");
    if (bar) { bar.remove(); bar = null; }
    document.querySelectorAll(".mb-hbtn").forEach(function (b) { b.remove(); });
  }
  function drawTabs(tab, habits) {
    var tabs = [["profile", "/profile/", "Profile", ICON.profile], ["weight", "/trending-weight-tracker/", "Weight", ICON.weight]];
    if (habits) tabs.push(["habits", "/habits/", "Habits", ICON.habits]);
    tabs.push(["calc", "/", "Calculators", ICON.calc]);
    if (!bar) { bar = document.createElement("nav"); bar.className = "mb-tabs ph-no-capture"; bar.setAttribute("aria-label", "Members"); document.body.appendChild(bar); }
    if (bar.dataset.n === String(tabs.length) && bar.dataset.tab === String(tab)) return;
    bar.dataset.n = tabs.length; bar.dataset.tab = tab;
    // the page keeps the bar's real height (home indicator included) clear at the bottom, so the last row is reachable
    var setH = function () { if (bar) document.documentElement.style.setProperty("--mb-tabs-real", Math.ceil(bar.getBoundingClientRect().height) + "px"); };
    setH(); if (!drawTabs.rs) { drawTabs.rs = 1; window.addEventListener("resize", setH); }
    bar.innerHTML = tabs.map(function (t) {
      var on = t[0] === tab;
      return '<a class="mb-tab" href="' + t[1] + '"' + (on ? ' aria-current="page"' : "") + ">" + (on ? '<i class="mb-pill" aria-hidden="true"></i>' : "") + t[3] + "<span>" + t[2] + "</span></a>";
    }).join("");
    // a tap registers once: the second tap on the way out does nothing
    bar.onclick = function (e) {
      var a = e.target.closest && e.target.closest("a.mb-tab"); if (!a) return;
      if (a.getAttribute("aria-current") === "page" && !location.search) { e.preventDefault(); return; }
      if (bar.dataset.going) { e.preventDefault(); return; }
      bar.dataset.going = "1";                           // the page transition glides the pill to the new tab
    };
    window.addEventListener("pageshow", function () { if (bar) delete bar.dataset.going; });
  }

  // a save that already shows on screen (checkmark, value, Edit) is said once to screen readers, with no toast on top
  var live = null;
  function announce(msg) {
    if (!live) { live = document.createElement("p"); live.className = "sr-only"; live.setAttribute("role", "status"); document.body.appendChild(live); }
    live.textContent = ""; setTimeout(function () { live.textContent = msg; }, 60);
  }

  // ---------- bottom sheet ----------
  function sheet(html, o) {
    o = o || {};
    var d = document.createElement("dialog");
    d.className = "mb-sheet ph-no-capture" + (o.cls ? " " + o.cls : "");
    d.setAttribute("aria-labelledby", "mb-sh-" + (++sheetN));
    d.innerHTML = '<div class="mb-grab" aria-hidden="true"></div><div class="mb-sheethead"><h2 id="mb-sh-' + sheetN + '">' + esc(o.title || "") + '</h2>' +
      '<button type="button" class="mb-x" data-mb="close" aria-label="Close">' + ICON.close + "</button></div>" + html;
    document.body.appendChild(d);
    var opener = document.activeElement, closing = false;
    function close(val) {
      if (closing) return; closing = true;
      d.classList.remove("mb-in"); d.classList.add("mb-out");
      setTimeout(function () { d.close(); d.remove(); if (opener && opener.focus && document.contains(opener)) opener.focus(); if (o.onClose) o.onClose(val); }, reduced ? 0 : 600);
    }
    d.addEventListener("click", function (e) {
      if (e.target === d) return close();                // tap outside the panel
      var b = e.target.closest && e.target.closest("[data-mb='close']"); if (b) close();
    });
    d.addEventListener("cancel", function (e) { e.preventDefault(); close(); });
    d.showModal(); d.classList.add("mb-in");
    return { el: d, close: close };
  }
  var sheetN = 0;

  // ---------- the weigh-in sheet ----------
  // opts: { S (BMWeightStore, opened), A, date, mode: "log" | "first" | "edit", name, unit, onSaved(entry), onDeleted(date) }
  function logWeight(o) {
    var S = o.S, date = o.date || P.todayISO(), existing = S.find(date), unit = (existing && existing.unit) || o.unit || "lb";
    var last = S.entries.length ? S.entries[S.entries.length - 1] : null;
    var start = existing ? existing.weight : last ? (last.unit === unit ? last.weight : P.toUnit(last.weight, last.unit, unit)) : "";
    var mode = existing ? "edit" : o.mode || "log";
    var title = mode === "edit" ? "Edit weigh-in" : mode === "first" ? "Your first weigh-in" : "Log weight";
    function dayWords(iso) {
      var d = new Date(iso + "T12:00:00"), t = P.todayISO(), lab = P.day(d);
      return iso === t ? "Today, " + lab : lab;
    }
    var html = '<form class="mb-logform" novalidate>' +
      '<label class="mb-daterow">' + ICON.cal + '<span>Date</span><span class="mb-dv"><span class="mb-dtext">' + esc(dayWords(date)) + "</span>" + ICON.chev + "</span>" +
      '<input type="date" name="date" value="' + esc(date) + '" max="' + esc(P.todayISO()) + '" aria-label="Date"></label>' +
      '<div class="mb-wl"><span id="mb-wlab">Weight</span><div class="mb-seg" role="group" aria-label="Units">' +
      '<button type="button" data-u="lb" aria-pressed="' + (unit === "lb") + '">lb</button><button type="button" data-u="kg" aria-pressed="' + (unit === "kg") + '">kg</button></div></div>' +
      '<div class="mb-step"><button type="button" data-step="-1" aria-label="Decrease">&minus;</button><label><input name="w" type="number" inputmode="decimal" step="0.1" min="1" max="1499" aria-labelledby="mb-wlab" value="' +
      (start === "" ? "" : esc((Math.round(+start * 10) / 10).toFixed(1))) + '" placeholder="0.0"><span class="mb-u">' + unit + '</span></label><button type="button" data-step="1" aria-label="Increase">+</button></div>' +
      '<div class="mb-nl"><label for="mb-note">Note</label><small>Optional</small></div>' +
      '<input id="mb-note" class="mb-note-in" name="note" maxlength="280" autocomplete="off" placeholder="Add a note…" value="' + esc(existing ? existing.note || "" : "") + '">' +
      '<p class="mb-err" role="alert" hidden>This weigh-in hasn&rsquo;t been saved. Check your connection and try again.</p>' +
      (mode === "edit" ? '<p class="mb-foot mb-upd">This updates your existing entry for ' + esc(P.day(new Date(date + "T12:00:00"))) + ".</p>" : "") +
      '<button type="submit" class="mb-btn">' + (mode === "edit" ? "Update " + esc(P.day(new Date(date + "T12:00:00"))) + " weigh-in" : "Save weigh-in") + "</button>" +
      (mode === "edit" ? '<p class="mb-center"><button type="button" class="mb-link mb-danger" data-act="del">Delete entry</button></p>' :
        '<p class="mb-foot mb-keep">Adds this entry to ' + (o.name ? esc(o.name) + "&rsquo;s" : "your") + " logbook</p>") + "</form>";
    var sh = sheet(html, { title: title, cls: "mb-logsheet" }), d = sh.el, f = d.querySelector("form"), busy = false;
    var w = f.querySelector('input[name="w"]');
    if (!reduced) setTimeout(function () { w.focus({ preventScroll: true }); }, 380);
    function setUnit(u) {
      if (u === unit) return;
      var v = parseFloat(w.value); if (v > 0) w.value = (Math.round(P.toUnit(v, unit, u) * 10) / 10).toFixed(1);
      unit = u; f.querySelector(".mb-u").textContent = u;
      f.querySelectorAll("[data-u]").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.u === u ? "true" : "false"); });
    }
    function refreshForDate(iso) {
      date = iso; f.querySelector(".mb-dtext").textContent = dayWords(iso);
      var e = S.find(iso);
      var btn = f.querySelector('button[type="submit"]');
      if (e) { w.value = (+e.weight).toFixed(1); setUnit(e.unit); f.note.value = e.note || ""; btn.textContent = "Update " + P.day(new Date(iso + "T12:00:00")) + " weigh-in"; }
      else btn.textContent = "Save weigh-in";
    }
    f.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("button"); if (!b) return;
      if (b.dataset.u) setUnit(b.dataset.u);
      if (b.dataset.step) {
        var v = parseFloat(w.value); if (!(v > 0)) v = last ? +last.weight : unit === "kg" ? 80 : 180;
        w.value = Math.max(1, Math.round((v + 0.1 * +b.dataset.step) * 10) / 10).toFixed(1);
      }
      if (b.dataset.act === "del") {
        if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "Tap again to delete " + P.day(new Date(date + "T12:00:00")); return; }
        b.disabled = true;
        S.remove(date).then(function () { sh.close(); if (o.onDeleted) o.onDeleted(date); if (o.A) o.A.toast("Entry deleted."); },
          function () { b.disabled = false; f.querySelector(".mb-err").hidden = false; f.querySelector(".mb-err").textContent = "That entry wasn’t deleted. Check your connection and try again."; });
      }
    });
    f.addEventListener("change", function (e) { if (e.target.name === "date" && e.target.value) refreshForDate(e.target.value); });
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      if (busy) return;                                  // one write per tap
      var v = parseFloat(w.value), err = f.querySelector(".mb-err"), btn = f.querySelector('button[type="submit"]');
      if (!(v > 0 && v < 1500)) { w.focus(); err.hidden = false; err.textContent = "Enter your weight."; return; }
      if (date > P.todayISO()) { err.hidden = false; err.textContent = "Pick today or an earlier day."; return; }
      busy = true; btn.disabled = true; err.hidden = true;
      var prev = S.find(date);
      var entry = { date: date, weight: Math.round(v * 10) / 10, unit: unit, note: f.note.value.trim(), tags: prev ? prev.tags : [] };
      S.upsert(entry).then(function (saved) {
        sh.close();
        if (o.onSaved) o.onSaved((saved && saved[0]) || entry);
      }, function () {
        busy = false; btn.disabled = false;
        err.hidden = false; err.textContent = "This weigh-in hasn’t been saved. Check your connection and try again.";
        btn.textContent = "Try again";
        var keep = f.querySelector(".mb-keep"); if (keep) keep.textContent = "Your entry is still here while this form is open.";
      });
    });
    return sh;
  }

  // ---------- the small chart grows into Weight, and back (mockup 49) ----------
  // The page being left records its card (box, plot box, markup); the page arriving draws an overlay at that box and
  // moves it, with the 30-day path, to its own card on one 860 ms clock: motion 6t^5-15t^4+10t^3, opacity 3t^2-2t^3.
  // The leaving card's details fade out in the first 400 ms; the arriving card's detail fades in from 450 to 950 ms.
  var GROW = "bm.grow";
  function boxOf(el) { var r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }
  var marked = null;                                      // the card on this page right now (re-renders replace it)
  function growMark(kind, card, plot) {
    if (!card) return;
    var first = !marked; marked = { kind: kind, card: card, plot: plot };
    if (!first) return;
    function save() {
      var m = marked; if (!m || !m.card.isConnected) return;
      var r = m.card.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) return;   // scrolled away: no grow
      try { sessionStorage.setItem(GROW, JSON.stringify({ kind: m.kind, t: Date.now(), card: boxOf(m.card), plot: m.plot ? boxOf(m.plot) : null, html: m.card.outerHTML.slice(0, 60000) })); } catch (e) {}
    }
    window.addEventListener("pageswap", save);
    window.addEventListener("pagehide", save);            // browsers without page-swap events
  }
  function ease5(t) { t = Math.max(0, Math.min(1, t)); return t * t * t * (10 + t * (-15 + 6 * t)); }
  function ease3(t) { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }
  function growIn(kind, card, plot) {
    var g = null; try { g = JSON.parse(sessionStorage.getItem(GROW) || "null"); sessionStorage.removeItem(GROW); } catch (e) {}
    if (!g || !card || g.kind === kind || Date.now() - g.t > 4000 || reduced) return;
    var to = boxOf(card), toPlot = plot ? boxOf(plot) : to, from = g.card, fromPlot = g.plot || g.card;
    if (!(to.w > 0 && from.w > 0)) return;
    var ov = document.createElement("div"); ov.className = "mb-grow"; ov.setAttribute("aria-hidden", "true");
    // Into Weight: the profile card's own details fade out over the first 400 ms. Back to Profile: the big chart is gone
    // with its page, so the 30-day line (the profile's own) travels back from where the chart was.
    var old = document.createElement("div"); old.className = "mb-grow-old";
    if (kind === "weight") {
      old.innerHTML = g.html;
      var oldCard = old.firstElementChild; if (oldCard) { oldCard.removeAttribute("id"); oldCard.style.margin = "0"; oldCard.style.width = from.w + "px"; }
    }
    ov.appendChild(old);
    var pathSrc = (kind === "weight" ? old.querySelector(".mb-spark") : card.querySelector(".mb-spark")) || null, line = null;
    if (pathSrc) { line = pathSrc.cloneNode(true); line.classList.add("mb-grow-line"); if (kind === "weight") pathSrc.style.visibility = "hidden"; ov.appendChild(line); }
    document.body.appendChild(ov);
    card.style.opacity = "0";
    var N = 48, frames = [], lineFrames = [], D = 860;
    for (var i = 0; i <= N; i++) {
      var t = i / N, e = ease5(t);
      var x = from.x + (to.x - from.x) * e, y = from.y + (to.y - from.y) * e, w = from.w + (to.w - from.w) * e, h = from.h + (to.h - from.h) * e;
      frames.push({ offset: t, transform: "translate(" + x.toFixed(2) + "px," + y.toFixed(2) + "px)", width: w.toFixed(2) + "px", height: h.toFixed(2) + "px" });
      if (line) {
        var px = fromPlot.x + (toPlot.x - fromPlot.x) * e, py = fromPlot.y + (toPlot.y - fromPlot.y) * e, pw = fromPlot.w + (toPlot.w - fromPlot.w) * e, ph = fromPlot.h + (toPlot.h - fromPlot.h) * e;
        lineFrames.push({ offset: t, transform: "translate(" + (px - x).toFixed(2) + "px," + (py - y).toFixed(2) + "px)", width: pw.toFixed(2) + "px", height: ph.toFixed(2) + "px", opacity: String(1 - ease3((t * D - 450) / 500)) });
      }
    }
    var a = ov.animate(frames, { duration: D, easing: "linear", fill: "both" });
    old.animate([{ opacity: 1 }, { opacity: 0, offset: 400 / D }, { opacity: 0 }], { duration: D, easing: "linear", fill: "both" });
    if (line) line.animate(lineFrames, { duration: D, easing: "linear", fill: "both" });
    var fadeK = []; for (var k = 0; k <= 20; k++) { var tt = 450 + 500 * k / 20; fadeK.push({ offset: k / 20, opacity: String(ease3((tt - 450) / 500)) }); }
    var f = card.animate(fadeK, { duration: 500, delay: 450, easing: "linear", fill: "both" });
    function done() { ov.remove(); card.style.opacity = ""; try { f.cancel(); } catch (e) {} }
    f.finished.then(done, done);
    window.addEventListener("pagehide", done, { once: true });
  }

  // ---------- the calculator directory (home page, mockup 9): the eight tools stay together; members get My tools ----------
  function homeTools(A) {
    var tiles = document.querySelector("main.home .tiles");
    if (!tiles) return;
    var box = document.querySelector(".mb-mytools");
    if (!A || !A.enabled || !A.user || !A.user()) { if (box) box.remove(); unshell(); return; }
    shell(A, { tab: "calc" });
    function draw(habits) {
      if (!box) { box = document.createElement("div"); box.className = "mb-mytools"; tiles.insertAdjacentElement("afterend", box); }
      box.innerHTML = '<div class="mb-kline"><h2 class="mb-k">My tools</h2><span class="mb-small">Free with an account</span></div><div class="mb-mtgrid">' +
        '<a class="mb-mt" href="/trending-weight-tracker/">' + ICON.weight.replace('width="26" height="26"', 'width="20" height="20"') + "<span>Weight</span>" + ICON.chev + "</a>" +
        (habits ? '<a class="mb-mt" href="/habits/">' + ICON.habits.replace('width="26" height="26"', 'width="20" height="20"') + "<span>Habits</span>" + ICON.chev + "</a>" : "") + "</div>";
    }
    draw(false);
    habitsAllowed(A).then(function (ok) { if (ok) draw(true); });
  }
  if (document.querySelector("main.home .tiles")) {
    var onA = function () { homeTools(window.BMAuth); };
    if (window.BMAuth) onA(); else document.addEventListener("bm:auth-ready", onA, { once: true });
    document.addEventListener("bm:auth-change", onA);
  }

  window.BMMembers = { announce: announce, shell: shell, unshell: unshell, sheet: sheet, logWeight: logWeight, habitsAllowed: habitsAllowed, growMark: growMark, growIn: growIn, ICON: ICON };
})();

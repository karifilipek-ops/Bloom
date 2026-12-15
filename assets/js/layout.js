// Shared header + footer. Edit the CALCULATORS list to change the nav everywhere.
(function () {
  // ===================== LAUNCH SWITCH (accounts, profile and the Trending Weight Tracker) =====================
  // false: all of it only shows on Vercel preview links, and on the live site for a browser that has opened any page
  //        with ?accounts=1 (?accounts=0 undoes it).
  // true:  it shows for everyone on the live site.
  var ACCOUNTS_LIVE = false;
  // ==============================================================================================================
  window.BM_ACCOUNTS_ON = (function () {
    var liveHost = /^(www\.)?bodymath\.io$/.test(location.hostname), flag = new URLSearchParams(location.search).get("accounts"), sticky = false;
    try {
      if (flag === "1") localStorage.setItem("bm.accounts", "1");   // sticky, so it survives page changes and the trip to Google
      if (flag === "0") localStorage.removeItem("bm.accounts");
      sticky = localStorage.getItem("bm.accounts") === "1";
    } catch (e) {}
    return ACCOUNTS_LIVE || !liveHost || sticky;
  })();

  // ===================== LAUNCH SWITCH (Learn: Muscle Map) =====================================================
  // false: /learn/ and /learn/muscle-map/ only work on Vercel preview links and local copies. On bodymath.io they
  //        just say "not available yet" (no override), and nothing links to them: no menu entry, no tool listing,
  //        no sitemap entry. Flip to true only when Tony approves the public launch (see learn/README.md).
  var LEARN_LIVE = false;
  window.BM_LEARN_ON = LEARN_LIVE || !/^(www\.)?bodymath\.io$/.test(location.hostname);
  // ==============================================================================================================

  // Members beta: a member who was just on a member screen in this tab gets the member chrome (no Calculators menu,
  // no footer) from the first frame, so moving between Profile, Weight, Habits and Calculators never shows the public
  // header or footer in between. members.js draws the tab bar at once and confirms (or undoes) this when sign-in is known.
  (function () {
    if (!window.BM_ACCOUNTS_ON) return;
    try {
      var s = JSON.parse(sessionStorage.getItem("bm.mbShell") || "null"), p = location.pathname;
      if (s && s.uid && (p === "/" || /^\/(profile|trending-weight-tracker|habits)\//.test(p)) && !/^\/habits\/demo\//.test(p))
        document.documentElement.classList.add("mb-on", "mb-pre");
    } catch (e) {}
  })();

  // Coming back from the Apple Health shortcut: its weigh-ins ride in the address (#hk=...). Move them out before
  // anything (analytics included) can read the URL; the tracker picks them up from sessionStorage.
  // Also when the page is already open and only the #hk= part changes (no reload): these listeners are added before
  // analytics loads, so they run first and the address is clean by the time anything else looks.
  function takeHealth() {
    if (location.hash.slice(0, 4) !== "#hk=") return;
    try { sessionStorage.setItem("bm.hk.in", location.hash.slice(4)); } catch (e) {}
    history.replaceState(history.state, "", location.pathname + location.search);
    document.dispatchEvent(new Event("bm:hk"));
  }
  takeHealth();
  window.addEventListener("popstate", takeHealth);
  window.addEventListener("hashchange", takeHealth);
  // Coming back from "Continue with Google": move the one-time sign-in code out of the address bar before
  // anything (analytics included) can read it. auth.js picks it up from sessionStorage.
  var qp = new URLSearchParams(location.search);
  if (qp.has("code") || qp.has("error_description")) {
    try { sessionStorage.setItem("bm.oauth", JSON.stringify({ code: qp.get("code"), error: qp.get("error_description") })); } catch (e) {}
    ["code", "error", "error_code", "error_description", "state"].forEach(function (k) { qp.delete(k); });
    var rest = qp.toString();
    history.replaceState(history.state, "", location.pathname + (rest ? "?" + rest : "") + location.hash);
  }
  // Accounts and saving results (see assets/js/auth.js).
  // The TEST SITE (preview links, never bodymath.io) signs in to the staging database, where Habits and XP live:
  // /api/habits/env says whether this host has it (and its public URL and key). The live site never asks.
  function loadAuth() {
    var au = document.createElement("script");
    au.src = "/assets/js/auth.js";
    au.async = true;
    document.head.appendChild(au);
  }
  if (/^(www\.)?bodymath\.io$/.test(location.hostname) || window.BM_HABITS_ENV !== undefined || /^\/(lab|tools)\//.test(location.pathname)) loadAuth();
  else {
    var env = document.createElement("script");
    env.src = "/api/habits/env";
    env.async = true;
    env.onload = env.onerror = loadAuth;
    document.head.appendChild(env);
  }
  // Analytics on every page (see assets/js/analytics.js), except the private Habits test: nothing from those
  // pages (page views, clicks, habit names) goes to analytics.
  var HABITS_PAGE = /^\/habits\//.test(location.pathname);
  if (!HABITS_PAGE) {
    var an = document.createElement("script");
    an.src = "/assets/js/analytics.js";
    an.async = true;
    document.head.appendChild(an);
  }
  // FAQ structured data on pages with an FAQ section (see assets/js/seo-faq.js).
  if (document.querySelector("section.faq > details")) {
    var faq = document.createElement("script");
    faq.src = "/assets/js/seo-faq.js";
    faq.async = true;
    document.head.appendChild(faq);
  }

  var CALCULATORS = [
    ["/calorie-calculator-tdee/", "Calorie (TDEE) Calculator"],
    ["/protein-calculator-1/", "Protein Calculator"],
    ["/vo2-max-calculator/", "VO2 Max Calculator"],
    ["/1-rep-max-calculator/", "One-Rep Max Calculator"],
    ["/strength-standards-calculator/", "Strength Standards"],
    ["/muscle-gain-potential-calculator/", "Muscle Gain Calculator"],
    ["/creatine-calculator/", "Creatine Calculator"],
    ["/how-long-should-i-diet-calculator/", "How Long to Diet"]
  ];
  // Supplement Check is in private preview: add ["/supplement-check/", "Supplement Check"] above at launch.
  if (window.BM_ACCOUNTS_ON) CALCULATORS.push(["/trending-weight-tracker/", "Trending Weight Tracker"]);   // launches with accounts
  // Anything marked data-accounts (e.g. the tracker's home page tile) appears only while accounts are on.
  if (window.BM_ACCOUNTS_ON) Array.prototype.forEach.call(document.querySelectorAll("[data-accounts]"), function (el) { el.hidden = false; });

  var here = location.pathname.replace(/index\.html$/, "");
  if (here.slice(-1) !== "/") here += "/";

  // Home page: no header bar (every calculator is linked right there on the page).
  // Calculator pages: just the "Calculators" menu, with a link back to the full list first.
  var isHome = here === "/" || here.indexOf("/lab/") === 0;   // /lab/ pages are test versions of the home page
  if (!isHome && !HABITS_PAGE) {                             // Habits draws its own compact app header
    var items = '<li class="nav-home"><a href="/">All calculators</a></li>' + CALCULATORS.map(function (c) {
      var cur = c[0] === here ? ' aria-current="page"' : "";
      return '<li><a href="' + c[0] + '"' + cur + ">" + c[1] + "</a></li>";
    }).join("");

    var header = document.createElement("header");
    header.className = "site-header";
    // Daylight pages (they have the pixel sky): the "✦ bodymath.io" title, linking home, sits exactly where
    // it does on the home page, with a small "calculators" menu under it. Other pages: the old dark bar.
    var LOGO = '<svg width="21" height="21" viewBox="0 0 7 7" shape-rendering="crispEdges" aria-hidden="true">' +
      '<path fill="#6e5eae" d="M3 0h1v1h-1zM0 3h1v1h-1zM6 3h1v1h-1zM3 6h1v1h-1z"/>' +
      '<path fill="#b9abf1" d="M3 1h1v1h-1zM2 2h1v1h-1zM3 2h1v1h-1zM4 2h1v1h-1zM1 3h1v1h-1zM2 3h1v1h-1zM4 3h1v1h-1zM5 3h1v1h-1zM2 4h1v1h-1zM3 4h1v1h-1zM4 4h1v1h-1zM3 5h1v1h-1z"/>' +
      '<path fill="#ffffff" d="M3 3h1v1h-1z"/></svg>';
    header.innerHTML = document.getElementById("sky")
      ? '<a class="brand-mark" href="/">' + LOGO + '<span>bodymath<span class="io">.io</span></span></a>' +
        '<nav class="nav" aria-label="Calculators">' +
        '<button class="nav-toggle" aria-expanded="false" aria-controls="nav-menu">calculators</button>' +
        '<ul class="nav-menu" id="nav-menu">' + items + "</ul></nav>"
      : '<div class="bar">' +
        '<nav class="nav" aria-label="Calculators">' +
        '<button class="nav-toggle" aria-expanded="false" aria-controls="nav-menu">Calculators</button>' +
        '<ul class="nav-menu" id="nav-menu">' + items + "</ul>" +
        "</nav></div>";
    document.body.insertBefore(header, document.body.firstChild);
    if (window.BMMembers && window.BMMembers.early) window.BMMembers.early();   // members beta: settings button from the first frame

    var nav = header.querySelector(".nav");
    var toggle = header.querySelector(".nav-toggle");
    var setOpen = function (open) {
      nav.classList.toggle("open", open);
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
    };
    toggle.addEventListener("click", function (e) {
      e.stopPropagation();
      setOpen(!nav.classList.contains("open"));
    });
    document.addEventListener("click", function (e) {
      if (!nav.contains(e.target)) setOpen(false);
    });
    // choosing a page from the menu, or leaving by Back with it open: close it at once, so the next page's
    // transition never captures it half-open
    nav.querySelector(".nav-menu").addEventListener("click", function (e) { if (e.target.closest("a[href]")) setOpen(false); });
    window.addEventListener("pageswap", function () { setOpen(false); });
    window.addEventListener("pagehide", function () { setOpen(false); });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { setOpen(false); toggle.focus(); }
    });
  }

  var footer = document.createElement("footer");
  footer.className = "site-footer";
  var TREADMILL = here === "/vo2-max-calculator/";      // VO2 max page: me running on a treadmill
  var SHAKE = here === "/protein-calculator-1/";          // the protein page: me with a protein shake
  var DONUT = here === "/calorie-calculator-tdee/";      // TDEE page: me sitting on "Built by Tony" eating donuts
  var DEADLIFT = here === "/1-rep-max-calculator/";       // 1RM page: me pulling a 1 rep max deadlift
  var RANKUP = here === "/strength-standards-calculator/"; // strength standards: me ranking up on a strength meter
  var CREATINE = here === "/creatine-calculator/";        // creatine page: me taking creatine and hulking out
  var MONSTER = here === "/muscle-gain-potential-calculator/"; // muscle gain page: me sitting on the text sipping a white Monster
  var HOURGLASS = here === "/how-long-should-i-diet-calculator/";   // diet length page: me and an hourglass running out
  footer.innerHTML = HOURGLASS
    ? '<div class="by-wrap hg-wrap"><div class="hg" aria-hidden="true"></div><div class="hg-me" aria-hidden="true"></div><p class="by"><span class="by-name">Built by Tony</span><a class="by-ig" href="https://www.instagram.com/trainbloom" target="_blank" rel="noopener"><span class="by-ig-text">@trainbloom</span><span class="by-arrow" aria-hidden="true">↗</span></a></p></div>'
    : MONSTER
    ? '<div class="by-wrap mo-wrap"><div class="mo" aria-hidden="true"></div><p class="by"><span class="by-name">Built by Tony</span><a class="by-ig" href="https://www.instagram.com/trainbloom" target="_blank" rel="noopener"><span class="by-ig-text">@trainbloom</span><span class="by-arrow" aria-hidden="true">↗</span></a></p></div>'
    : CREATINE
    ? '<div class="by-wrap cr-wrap"><div class="cr-props" aria-hidden="true"></div><div class="cr" aria-hidden="true"></div><p class="by"><span class="by-name">Built by Tony</span><a class="by-ig" href="https://www.instagram.com/trainbloom" target="_blank" rel="noopener"><span class="by-ig-text">@trainbloom</span><span class="by-arrow" aria-hidden="true">↗</span></a></p></div>'
    : RANKUP
    ? '<div class="by-wrap rk-wrap"><div class="rk" aria-hidden="true"></div><div class="rk-meter" aria-hidden="true"><b>PRO</b><span><i></i><i></i><i></i><i></i><i></i><i></i></span></div><p class="by"><span class="by-name">Built by Tony</span><a class="by-ig" href="https://www.instagram.com/trainbloom" target="_blank" rel="noopener"><span class="by-ig-text">@trainbloom</span><span class="by-arrow" aria-hidden="true">↗</span></a></p></div>'
    : DEADLIFT
    ? '<div class="by-wrap dl-wrap"><div class="dl" aria-hidden="true"></div><p class="by"><span class="by-name">Built by Tony</span><a class="by-ig" href="https://www.instagram.com/trainbloom" target="_blank" rel="noopener"><span class="by-ig-text">@trainbloom</span><span class="by-arrow" aria-hidden="true">↗</span></a></p></div>'
    : DONUT
    ? '<div class="by-wrap mo-wrap"><div class="ds" aria-hidden="true"></div><p class="by"><span class="by-name">Built by Tony</span><a class="by-ig" href="https://www.instagram.com/trainbloom" target="_blank" rel="noopener"><span class="by-ig-text">@trainbloom</span><span class="by-arrow" aria-hidden="true">↗</span></a></p></div>'
    : SHAKE
    ? '<div class="by-wrap sp-wrap"><div class="sp" aria-hidden="true"></div><p class="by"><span class="by-name">Built by Tony</span><a class="by-ig" href="https://www.instagram.com/trainbloom" target="_blank" rel="noopener"><span class="by-ig-text">@trainbloom</span><span class="by-arrow" aria-hidden="true">↗</span></a></p></div>'
    : TREADMILL
    ? '<div class="by-wrap tm-wrap"><div class="tm" aria-hidden="true"></div><div class="tm-guy" aria-hidden="true"></div><p class="by"><span class="by-name">Built by Tony</span><a class="by-ig" href="https://www.instagram.com/trainbloom" target="_blank" rel="noopener"><span class="by-ig-text">@trainbloom</span><span class="by-arrow" aria-hidden="true">↗</span></a></p></div>'
    : '<div class="by-wrap"><i class="peek-hole" aria-hidden="true"></i><div class="peek-clip" aria-hidden="true"><div class="peek"></div></div><i class="peek-shadow" aria-hidden="true"></i><p class="by"><span class="by-name">Built by Tony</span><a class="by-ig" href="https://www.instagram.com/trainbloom" target="_blank" rel="noopener"><span class="by-ig-text">@trainbloom</span><span class="by-arrow" aria-hidden="true">↗</span></a></p></div>';
  document.body.appendChild(footer);

  // Pixel sprites stay crisp only when each sprite pixel covers a whole number of screen pixels. Otherwise
  // a 1-pixel feature (like an eye) comes out 3 screen pixels wide on one side and 4 on the other.
  // crisp(s): the nearest scale to s that is a whole number of screen pixels per sprite pixel.
  var DPR = window.devicePixelRatio || 1;
  function crisp(s) { return Math.max(1, Math.round(s * DPR)) / DPR; }
  // Tiny (the pixel me): his artwork and animation runtime, copied unchanged from the Tiny Animation Lab
  // (tools/tiny/), live in /assets/js/tiny/. Loaded only on pages whose footer uses him.
  var REDUCED = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  var TINY_PX = Math.max(1, Math.round(DPR)) / DPR;       // CSS px per Tiny art pixel (same rule as tiny-site.js)
  var tinyP = null;
  function loadTiny() {
    if (!tinyP) tinyP = ["tiny-data.js", "tiny.js", "tiny-site.js"].reduce(function (p, f) {
      return p.then(function () {
        return new Promise(function (res, rej) {
          var s = document.createElement("script");
          s.src = "/assets/js/tiny/" + f + "?v=1.1"; s.onload = res; s.onerror = rej;
          document.head.appendChild(s);
        });
      });
    }, Promise.resolve()).then(function () { return window.BloomTiny.ready(); });
    return tinyP;
  }
  // Lay a sprite out at its native size (whole CSS px, so its frames step by whole pixels) and enlarge it
  // with an exact CSS scale: layout units can't hold sizes like 4/3 px exactly, a scale can.
  function sprite(el, w, h, sc) {
    el.style.width = w + "px"; el.style.height = h + "px";
    el.style.transformOrigin = "0 0"; el.style.scale = String(sc); el.dataset.sc = sc;
  }
  // ...and the sprites have to start on a screen pixel: nudge the footer text block onto the pixel grid and
  // pin sprites that hang off its right edge by their left instead, rounded to a whole screen pixel.
  function gridAlign() {
    var wrap = footer.querySelector(".by-wrap");
    if (!wrap || footer.querySelector(".peek")) return;     // the pop-up guy snaps himself
    wrap.style.transform = "";
    var r = wrap.getBoundingClientRect(), y = r.top + (window.scrollY || 0);
    var dx = Math.round(r.left * DPR) / DPR - r.left, dy = Math.round(y * DPR) / DPR - y;
    if (dx || dy) wrap.style.transform = "translate(" + dx + "px," + dy + "px)";
    Array.prototype.forEach.call(wrap.querySelectorAll(".tm, .tm-guy, .sp, .cr, .cr-props, .dl, .vo, .rk, .rk-meter"), function (el) {
      if (el.dataset.right == null) { var cr = getComputedStyle(el).right; el.dataset.right = cr === "auto" ? "" : parseFloat(cr); }
      if (el.dataset.right === "") return;
      el.style.right = "auto";
      el.style.left = Math.round((wrap.clientWidth - el.offsetWidth * (+el.dataset.sc || 1) - +el.dataset.right) * DPR) / DPR + "px";
    });
  }

  // VO2 max page: pixel me and a treadmill beside the text. The first time the footer comes into view he's
  // standing on the ground next to it: he hops on, presses start (the screen lights up), and runs for a
  // few seconds, then slows down, stops and bends over to catch his breath, wipes his brow, and starts
  // running again, on a loop. He and the treadmill are separate sprites (35x35 frames drawn at 2x) and he
  // only ever moves in whole 2px steps at 15fps, so everything stays crisp.
  if (TREADMILL) (function () {
    var tm = footer.querySelector(".tm"), guy = footer.querySelector(".tm-guy"), wrap = footer.querySelector(".by-wrap");
    var ig = footer.querySelector(".by-ig-text");
    function frame(n) { guy.style.backgroundPosition = ((n - 1) * 100 / 23) + "% 0"; }
    function pos(dx, dy) { guy.style.transform = "translate(" + dx * 2 + "px," + dy * 2 + "px)"; }
    function screen(on) { tm.style.backgroundPosition = on ? "100% 0" : "0 0"; }
    function place() {                                   // wheels on the baseline of "@trainbloom"
      var mark = document.createElement("span");
      mark.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
      ig.insertBefore(mark, ig.firstChild);
      var base = mark.getBoundingClientRect().top - wrap.getBoundingClientRect().top;
      ig.removeChild(mark);
      tm.style.top = guy.style.top = Math.round(base - 70) + "px";
    }
    place();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(place);
    window.addEventListener("resize", place);
    if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) { frame(14); screen(true); return; }
    var GROUND = [-22, 6];                               // standing on the ground just left of the treadmill
    frame(14); pos(GROUND[0], GROUND[1]); screen(false);
    var TICK = 1000 / 15, RUN = [], i;
    for (i = 1; i <= 12; i++) RUN.push([i, 90]);
    var LOOP = [[23, 110], [24, 110]].concat(RUN, RUN, RUN, [[13, 120], [14, 260], [15, 160], [16, 260], [17, 260],
      [18, 260], [17, 260], [18, 260], [19, 220], [20, 420], [21, 450], [22, 320]]);
    function play(seq, k, done) {
      if (k >= seq.length) return done();
      var s = seq[k]; frame(s[0]); if (s[2]) s[2]();
      setTimeout(function () { play(seq, k + 1, done); }, s[1]);
    }
    function loop() { play(LOOP, 0, loop); }
    function hop() {                                     // [dx, dy] in sprite pixels, one per 15fps tick
      var path = [[-19, 3], [-16, 0], [-13, -2], [-10, -3], [-7, -3], [-4, -2], [-2, -1]], k = 0;
      frame(5);
      (function step() {
        if (k < path.length) { pos(path[k][0], path[k][1]); k++; setTimeout(step, TICK); return; }
        pos(0, 0);
        play([[13, TICK], [14, 450], [20, 380, function () { setTimeout(function () { screen(true); }, 120); }], [14, 300]], 0, loop);
      })();
    }
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (en) { if (en[0].isIntersecting) { io.disconnect(); setTimeout(hop, 900); } });
      io.observe(footer);
    } else setTimeout(hop, 900);
  })();

  // Pixel me in the footer: he pops up out of the ground beside "Built by Tony / @trainbloom" (like
  // popping out of a hole), lands, turns to face the text, and idles there breathing and blinking.
  // Protein page: Tiny beside the text with his shaker. Once the footer comes into view he shakes it hard,
  // takes a long drink (his own drink move: raise, sip, lower), and waits a moment before going again.
  if (SHAKE) (function () {
    var sp = footer.querySelector(".sp"), wrap = footer.querySelector(".by-wrap"), ig = footer.querySelector(".by-ig-text");
    function place() {                                   // feet on the baseline of "@trainbloom"
      var mark = document.createElement("span");
      mark.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
      ig.insertBefore(mark, ig.firstChild);
      var base = mark.getBoundingClientRect().top - wrap.getBoundingClientRect().top;
      ig.removeChild(mark);
      sp.style.top = Math.round(base - 66) + "px";
    }
    place();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(place);
    window.addEventListener("resize", place);
    loadTiny().then(function () {
      var tiny = BloomTiny.actor(sp, 22, 66);            // his floor anchor on the bottom of the box (the baseline)
      tiny.hold("shaker-hold", 0);
      if (REDUCED) return;
      function loop() {
        tiny.play("shaker-shake")
          .then(function () { return tiny.play("shaker-hold", { duration: 0.4 }); })
          .then(function () { return tiny.play("drink"); })
          .then(function () { return tiny.play("shaker-hold", { duration: 1.8 }); })
          .then(loop);
      }
      if ("IntersectionObserver" in window) {
        var io = new IntersectionObserver(function (en) { if (en[0].isIntersecting) { io.disconnect(); loop(); } }, { threshold: 0.6 });
        io.observe(sp);                                  // start the moment he's actually on screen
      } else loop();
    });
  })();

  // TDEE page: pixel me sitting on the right end of "Built by Tony" (same seat as the Monster guy), eating a
  // donut: he lifts it, takes a bite with his eyes shut, chews, finishes it in a second bite, sits back
  // happy, and a little later there's another one in his hand.
  if (DONUT) (function () {
    var ds = footer.querySelector(".ds"), wrap = footer.querySelector(".by-wrap"), name = footer.querySelector(".by-name");
    var REST = 0, BLINK = 1, MID = 2, UP = 3, BITE = 4, MID_B = 5, CHEW_A = 6, CHEW_B = 7, REST_B = 8, BLINK_B = 9,
      UP_B = 10, BITE2 = 11, CHEW2_A = 12, CHEW2_B = 13, DONE = 14, BLINK_E = 15;
    function frame(n) { ds.style.backgroundPosition = (n * 100 / 15) + "% 0"; }
    function place() {
      var mark = document.createElement("span");
      mark.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
      name.insertBefore(mark, name.firstChild);
      var w = wrap.getBoundingClientRect(), base = mark.getBoundingClientRect().top - w.top;
      name.removeChild(mark);
      var cs = getComputedStyle(name), c = document.createElement("canvas").getContext("2d");
      c.font = cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily;
      var top = base - c.measureText("B").actualBoundingBoxAscent;
      var dpr = DPR, sc = crisp(1.35), snap = function (v) { return Math.round(v * dpr) / dpr; };
      sprite(ds, 22, 38, sc);
      var nr = name.getBoundingClientRect();
      ds.style.top = snap(top - 30 * sc) + "px";                       // his seat (sprite row 30) on the letter tops
      ds.style.left = snap(nr.right - w.left - 8 * sc + sc) + "px";      // legs (from sprite column 8) just past the word
    }
    place();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(place);
    window.addEventListener("resize", place);
    frame(REST);
    if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var SEQ = [[REST, 1300], [BLINK, 140], [REST, 800], [MID, 180], [UP, 380], [BITE, 520], [MID_B, 180],
      [CHEW_B, 240], [CHEW_A, 240], [CHEW_B, 240], [CHEW_A, 240], [REST_B, 1300], [BLINK_B, 140], [REST_B, 700],
      [UP_B, 380], [BITE2, 520], [CHEW2_B, 240], [CHEW2_A, 240], [CHEW2_B, 240], [CHEW2_A, 600], [DONE, 1200],
      [BLINK_E, 140], [DONE, 1400]];
    var k = 0;
    function step() { var s = SEQ[k]; frame(s[0]); k = (k + 1) % SEQ.length; setTimeout(step, s[1]); }
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (en) { if (en[0].isIntersecting) { io.disconnect(); setTimeout(step, 300); } }, { threshold: 0.6 });
      io.observe(ds);
    } else step();
  })();

  // Diet length page: Tiny standing beside the text with an hourglass draining next to him. He stands there
  // breathing and blinking, turns to look at it, looks back at you; as the last of the sand drops he's surprised,
  // turns to the empty glass looking tired, and when it's turned over it all goes again.
  if (HOURGLASS) (function () {
    var hg = footer.querySelector(".hg"), me = footer.querySelector(".hg-me");
    var wrap = footer.querySelector(".by-wrap"), name = footer.querySelector(".by-name"), ig = footer.querySelector(".by-ig");
    var dpr = DPR, sc = crisp(1.75), snap = function (v) { return Math.round(v * dpr) / dpr; };
    sprite(hg, 13, 21, sc);
    var ME_W = 26 * TINY_PX, ME_H = 48 * TINY_PX;           // Tiny's standing box: 26 x 48 art pixels
    me.style.width = ME_W + "px"; me.style.height = ME_H + "px";
    var GAP = 8, BETWEEN = 3 * TINY_PX;
    wrap.style.paddingRight = Math.ceil(GAP + ME_W + BETWEEN + 13 * sc + 4) + "px";
    function glass(level, phase) { hg.style.backgroundPosition = ((level * 2 + phase) * 100 / 15) + "% 0"; }
    function place() {                                   // both standing on the baseline of "@trainbloom"
      var mark = document.createElement("span");
      mark.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
      ig.insertBefore(mark, ig.firstChild);
      var w = wrap.getBoundingClientRect(), base = mark.getBoundingClientRect().top - w.top;
      ig.removeChild(mark);
      var right = Math.max(name.getBoundingClientRect().right, ig.getBoundingClientRect().right) - w.left;
      me.style.left = snap(right + GAP) + "px";
      hg.style.left = snap(right + GAP + ME_W + BETWEEN) + "px";
      me.style.top = snap(base - ME_H) + "px";
      hg.style.top = snap(base - 21 * sc) + "px";
    }
    place();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(place);
    window.addEventListener("resize", place);
    glass(0, 0);
    loadTiny().then(function () {
      var tiny = BloomTiny.actor(me, 13 * TINY_PX, ME_H);
      tiny.hold("idle", 0);
      if (REDUCED) { glass(3, 0); return; }
      function look(from, to) { return function () { tiny.play("turn", { duration: 0.5, fromFacing: from, toFacing: to, fullTurn: false }); }; }
      function stand(facing, expression) { return function () { tiny.play("idle", { facing: facing, expression: expression }); }; }
      // one turn of the hourglass: 8 sand levels ~1.1s apart, then a pause with it empty. [ms from the start, cue]
      var TICK = 160, LEVEL = 1100, CYCLE = 8 * LEVEL + 1800;
      var CUES = [[0, stand("front")], [2300, look("front", "right")], [2800, stand("right")], [5300, look("right", "front")],
        [5800, stand("front")], [7600, stand("front", "surprised")], [8600, look("front", "right")],
        [9100, stand("right", "tired")], [10100, look("right", "front")]];
      var t = 0, phase = 0, ci = 0;
      function step() {
        var level = Math.min(7, Math.floor(t / LEVEL));
        phase ^= 1;
        glass(level, level < 7 ? phase : 0);
        while (ci < CUES.length && CUES[ci][0] <= t) CUES[ci++][1]();
        t += TICK; if (t >= CYCLE) { t = 0; ci = 0; }    // turned over: full again
        setTimeout(step, TICK);
      }
      if ("IntersectionObserver" in window) {
        var io = new IntersectionObserver(function (en) { if (en[0].isIntersecting) { io.disconnect(); setTimeout(step, 400); } }, { threshold: 0.6 });
        io.observe(me);
      } else step();
    });
  })();

  // Muscle gain page: pixel me sitting on the right end of "Built by Tony", legs hanging off past the end of
  // the word, sipping a white Monster. His body stays still; only the can and his arm move (resting on
  // his leg, half way up, at his mouth), with a blink now and then and a content eyes-closed "ahh".
  if (MONSTER) (function () {
    var mo = footer.querySelector(".mo"), wrap = footer.querySelector(".by-wrap"), name = footer.querySelector(".by-name");
    var REST = 0, BLINK = 1, MID = 2, UP = 3, SIP = 4, AHH = 5;
    function frame(n) { mo.style.backgroundPosition = (n * 100 / 5) + "% 0"; }
    function place() {
      var mark = document.createElement("span");
      mark.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
      name.insertBefore(mark, name.firstChild);
      var w = wrap.getBoundingClientRect(), base = mark.getBoundingClientRect().top - w.top;
      name.removeChild(mark);
      var cs = getComputedStyle(name), c = document.createElement("canvas").getContext("2d");
      c.font = cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily;
      var top = base - c.measureText("B").actualBoundingBoxAscent;
      // 1.35 CSS px per sprite pixel, snapped to whole screen pixels where it can be
      var dpr = DPR, sc = crisp(1.35);
      var snap = function (v) { return Math.round(v * dpr) / dpr; };
      sprite(mo, 23, 38, sc);
      var nr = name.getBoundingClientRect();
      mo.style.top = snap(top - 30 * sc) + "px";                       // his seat (sprite row 30) on the letter tops
      mo.style.left = snap(nr.right - w.left - 8 * sc + sc) + "px";      // legs (from sprite column 8) just past the word
    }
    place();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(place);
    window.addEventListener("resize", place);
    frame(REST);
    if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var SEQ = [[MID, 180], [UP, 450], [SIP, 1000], [UP, 250], [MID, 180], [AHH, 800], [REST, 1300], [BLINK, 140],
      [REST, 1500], [MID, 180], [UP, 450], [SIP, 800], [UP, 250], [MID, 180], [REST, 1800], [BLINK, 140], [REST, 900]];
    var k = 0;
    function step() { var s = SEQ[k]; frame(s[0]); k = (k + 1) % SEQ.length; setTimeout(step, s[1]); }
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (en) { if (en[0].isIntersecting) { io.disconnect(); setTimeout(step, 300); } }, { threshold: 0.6 });
      io.observe(mo);
    } else step();
  })();

  // Creatine page: pixel me beside the text with a tub of creatine. Once he's on screen he scoops some into
  // his water, drinks it, starts shaking, his eyes go red, he bulks up and rips through his shirt, looks
  // around as a jacked monster, then sprints off the side of the screen. A beat later it starts over.
  if (CREATINE) (function () {
    var cr = footer.querySelector(".cr"), props = footer.querySelector(".cr-props");
    var wrap = footer.querySelector(".by-wrap"), ig = footer.querySelector(".by-ig-text");
    var dpr = DPR, sc = crisp(1.3);           // CSS px per sprite pixel
    var W = 64 * sc, H = 63 * sc, FLOOR = 62 * sc, snap = function (v) { return Math.round(v * dpr) / dpr; };
    sprite(cr, 64, 63, sc); sprite(props, 64, 63, sc);
    wrap.style.paddingRight = Math.ceil(W + 6) + "px";
    footer.style.overflowX = "clip";                     // so running off the side never makes the page scroll
    function frame(n) { cr.style.backgroundPosition = ((n - 1) * 100 / 29) + "% 0"; }
    function scene(n) { props.style.backgroundPosition = (n * 100 / 4) + "% 0"; }   // 0 shut tub, 1-2 lid off, 3 + shirt scraps, 4 cup in his hand
    function place() {                                   // the floor of the scene on the baseline of "@trainbloom"
      var mark = document.createElement("span");
      mark.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
      ig.insertBefore(mark, ig.firstChild);
      var base = mark.getBoundingClientRect().top - wrap.getBoundingClientRect().top;
      ig.removeChild(mark);
      cr.style.top = props.style.top = snap(base - FLOOR) + "px";
    }
    place();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(place);
    window.addEventListener("resize", place);
    frame(1); scene(0);
    if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) { frame(16); scene(3); return; }
    // [frame, ms, scene]
    var SEQ = [[1, 700, 0], [2, 650, 1],                                                   // scoops some out of the tub
      [29, 170, 1], [30, 170, 1], [29, 170, 1], [30, 170, 1], [29, 170, 1], [30, 220, 1],          // pours it in his water
      [6, 750, 4], [7, 400, 4], [8, 500, 1],                                                      // drinks it
      [9, 220, 1], [10, 220, 1], [9, 220, 1], [10, 260, 1], [11, 300, 1], [12, 320, 2], [13, 260, 2], [14, 340, 2],
      [15, 600, 3], [16, 450, 3], [17, 550, 3], [18, 550, 3], [19, 450, 3], [20, 550, 3], [21, 140, 3]];
    var k = 0, run = 0, x = 0;
    function sprint() {                                  // he keeps running, right off the side of the screen
      frame(22 + run % 3); run++;
      x += 14 * sc; cr.style.translate = snap(x) + "px 0";
      if (cr.getBoundingClientRect().left < window.innerWidth + 10) return setTimeout(sprint, 75);
      setTimeout(function () {                           // gone; a beat later he's back, tiny again
        cr.style.translate = ""; x = 0; run = 0; k = 0; step();
      }, 1500);
    }
    function step() {
      if (k >= SEQ.length) return sprint();
      var s = SEQ[k++]; frame(s[0]); scene(s[2]); setTimeout(step, s[1]);
    }
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (en) { if (en[0].isIntersecting) { io.disconnect(); setTimeout(step, 300); } }, { threshold: 0.6 });
      io.observe(cr);
    } else step();
  })();

  // Strength standards page: pixel me beside a little strength meter. He deadlifts a light bar (the meter
  // barely moves), looks up at it confused, loads big plates on, grinds out a heavy pull that maxes the
  // meter out, then jumps to celebrate. Then it all resets and plays again.
  if (RANKUP) (function () {
    var rk = footer.querySelector(".rk"), meter = footer.querySelector(".rk-meter"), segs = meter.querySelectorAll("i");
    var wrap = footer.querySelector(".by-wrap"), ig = footer.querySelector(".by-ig-text");
    var dpr = DPR, sc = crisp(1.3);           // CSS px per sprite pixel
    var W = 80 * sc, H = 40 * sc, snap = function (v) { return Math.round(v * dpr) / dpr; };
    sprite(rk, 80, 40, sc);
    meter.style.right = "0px"; rk.style.right = "18px";
    wrap.style.paddingRight = Math.ceil(W + 18 + 10) + "px";
    function frame(n) { rk.style.backgroundPosition = ((n - 1) * 100 / 58) + "% 0"; }
    function fill(n) {
      for (var i = 0; i < segs.length; i++) segs[i].className = i < n ? "on" : "";
      meter.classList.toggle("max", n >= segs.length);
    }
    function place() {                                   // plates (and the meter) on the baseline of "@trainbloom"
      var mark = document.createElement("span");
      mark.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
      ig.insertBefore(mark, ig.firstChild);
      var base = mark.getBoundingClientRect().top - wrap.getBoundingClientRect().top;
      ig.removeChild(mark);
      rk.style.top = snap(base - H) + "px";
      meter.style.top = snap(base - meter.offsetHeight) + "px";
    }
    place();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(place);
    window.addEventListener("resize", place);
    frame(1); fill(0);
    if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) { frame(59); fill(6); return; }
    // [sprite frame, ms, meter level]
    var SEQ = [[1, 600, 0], [2, 250, 0], [3, 400, 0], [4, 250, 0], [5, 250, 1], [6, 250, 1], [7, 250, 1], [8, 350, 2],
      [9, 700, 2], [10, 200, 2], [11, 200, 2], [12, 200, 2], [13, 400, 2],             // light pull: barely moves it
      [14, 500, 2], [15, 1100, 2],                                                      // looks up at it... ?
      [16, 160, 2], [17, 160, 2], [18, 160, 2], [19, 160, 2],                           // walks to the left plate
      [20, 400, 2], [21, 300, 2], [22, 200, 2], [23, 220, 2],                           // picks it up, carries it over
      [24, 300, 2], [25, 250, 2], [26, 450, 2],                                         // slides it on
      [27, 160, 2], [28, 160, 2], [29, 160, 2], [30, 160, 2], [31, 160, 2],             // walks across
      [32, 160, 2], [33, 160, 2], [34, 400, 2], [35, 300, 2], [36, 200, 2], [37, 220, 2],
      [38, 300, 2], [39, 250, 2], [40, 450, 2],                                         // right side loaded
      [41, 160, 2], [42, 160, 2], [43, 350, 2],                                         // back to the middle
      [44, 400, 2], [45, 320, 3], [46, 300, 3], [47, 300, 4], [48, 300, 4], [49, 350, 5],
      [50, 300, 6], [51, 300, 6], [50, 300, 6], [51, 300, 6],                           // heavy pull: maxed out
      [52, 200, 6], [53, 200, 6], [54, 250, 6], [55, 350, 6],
      [56, 180, 6], [57, 260, 6], [58, 220, 6], [59, 400, 6], [56, 180, 6], [57, 260, 6], [58, 220, 6], [59, 1400, 6]];
    var k = 0;
    function step() { var s = SEQ[k]; frame(s[0]); fill(s[2]); k = (k + 1) % SEQ.length; setTimeout(step, s[1]); }
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (en) { if (en[0].isIntersecting) { io.disconnect(); setTimeout(step, 300); } }, { threshold: 0.6 });
      io.observe(rk);
    } else step();
  })();

  // 1RM page: pixel me beside the text pulling a 1 rep max deadlift. Once he's on screen he shakes out
  // and psyches up, grips the bar, grinds it up squinting, holds the lockout shaking, sets it down, jumps
  // to celebrate, then wobbles, falls back and passes out with X eyes, breathing hard with stars circling
  // his head (that last part loops). One clean barbell is drawn into every frame so it never changes shape.
  if (DEADLIFT) (function () {
    var dl = footer.querySelector(".dl"), wrap = footer.querySelector(".by-wrap"), ig = footer.querySelector(".by-ig-text");
    var dpr = DPR, sc = crisp(1.3);           // CSS px per sprite pixel
    var W = 42 * sc, H = 40 * sc, snap = function (v) { return Math.round(v * dpr) / dpr; };
    sprite(dl, 42, 40, sc);
    wrap.style.paddingRight = Math.ceil(W + 12) + "px";
    function frame(n) { dl.style.backgroundPosition = ((n - 1) * 100 / 30) + "% 0"; }
    function place() {                                   // the plates rest on the baseline of "@trainbloom"
      var mark = document.createElement("span");
      mark.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
      ig.insertBefore(mark, ig.firstChild);
      var base = mark.getBoundingClientRect().top - wrap.getBoundingClientRect().top;
      ig.removeChild(mark);
      dl.style.top = snap(base - H) + "px";
    }
    place();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(place);
    window.addEventListener("resize", place);
    frame(1);
    if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var SEQ = [[1, 500], [2, 220], [3, 220], [2, 220], [3, 300],              // shake out, psych up
      [4, 260], [5, 450],                                                       // bend down, grip
      [6, 320], [7, 280], [8, 280], [9, 280], [10, 300],                        // grind it up, squinting
      [11, 280], [12, 280], [11, 280], [12, 280],                               // lockout, shaking
      [13, 200], [14, 200], [15, 250], [16, 300],                               // set it down
      [17, 180], [18, 260], [19, 220], [20, 400],                               // jump to celebrate
      [21, 450], [22, 180], [23, 180], [24, 220], [25, 600]];                   // wobble, fall back, out
    var k = 0, LOOP = 26;                                                       // 26-31: breathing, stars circling
    function step() {
      if (k < SEQ.length) { var s = SEQ[k++]; frame(s[0]); setTimeout(step, s[1]); return; }
      frame(LOOP + (k++ - SEQ.length) % 6); setTimeout(step, 260);
    }
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (en) { if (en[0].isIntersecting) { io.disconnect(); setTimeout(step, 300); } }, { threshold: 0.6 });
      io.observe(dl);
    } else step();
  })();

  if (!TREADMILL && !SHAKE && !DONUT && !DEADLIFT && !HOURGLASS && !RANKUP && !CREATINE && !MONSTER) (function () {
    var clip = footer.querySelector(".peek-clip"), peek = footer.querySelector(".peek");
    var wrap = footer.querySelector(".by-wrap"), shadow = footer.querySelector(".peek-shadow");
    var hole = footer.querySelector(".peek-hole");
    function holeSize(n) {                               // 0 = gone, 1..3 = opening sizes
      hole.style.display = n ? "block" : "none";
      if (n) hole.style.backgroundPosition = ((n - 1) * 50) + "% 0";
    }
    peek.innerHTML = '<div class="peek-guy"></div>';
    var guy = peek.firstChild;
    var STAND = 0, BLINK = 1, BREATHE = 2, CROUCH = 3, WAVE_A = 4, WAVE_B = 5;
    var PAD = 50, H = 54, TICK = 1000 / 15;
    // Where the text's ink actually sits (from the font metrics), relative to the top of .by-wrap:
    // he pops out from behind the top line ("Built by Tony") and lands on the bottom line's baseline.
    var ig = footer.querySelector(".by-ig-text");
    var DROP = 0;
    function inkBox(el, sample) {
      // a zero-size marker sitting on the text's baseline gives the exact baseline position
      var mark = document.createElement("span");
      mark.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
      el.insertBefore(mark, el.firstChild);
      var w = wrap.getBoundingClientRect(), base = mark.getBoundingClientRect().top - w.top;
      el.removeChild(mark);
      var cs = getComputedStyle(el), c = document.createElement("canvas").getContext("2d");
      c.font = cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily;
      return { top: base - c.measureText(sample).actualBoundingBoxAscent, base: base, right: el.getBoundingClientRect().right - w.left };
    }
    function geometry() {
      var b = inkBox(ig, "t");
      clip.style.bottom = "auto";
      clip.style.top = Math.round(b.base - 140) + "px";              // clip edge = the ground line beside the text
      DROP = 0;
      shadow.style.bottom = "auto"; shadow.style.top = Math.round(b.base - 1) + "px";
    }
    function frame(n) { guy.style.backgroundPosition = (n * 20) + "% 0"; }
    var bx = 0, by = 0;
    function snap(v, base) { return Math.round((base + v) / 2) * 2 - base; }
    function pose(x, y) { peek.style.transform = "translate(" + snap(x, bx) + "px," + snap(y, by) + "px)"; }
    function measure() { peek.style.transform = "none"; var r = peek.getBoundingClientRect(); bx = r.left; by = r.top; }
    var textW = function () { return wrap.offsetWidth - PAD; };

    function idle() {                                    // breathe in/out; now and then a blink
      var n = 0, nextBlink = 6 + Math.floor(Math.random() * 6);
      (function step() {
        n++;
        if (n === nextBlink) { frame(BLINK); nextBlink = n + 6 + Math.floor(Math.random() * 6); setTimeout(function () { frame(STAND); }, 140); }
        else frame(n % 2 ? BREATHE : STAND);
        setTimeout(step, 520);
      })();
    }
    function wave() {                                    // arm up, wiggle the hand twice, arm down
      var seq = [WAVE_A, WAVE_B, WAVE_A, WAVE_B, WAVE_A, STAND], i = 0;
      (function next() {
        frame(seq[i]);
        if (++i < seq.length) setTimeout(next, 170); else setTimeout(idle, 500);
      })();
    }
    function land(x2, quick) {
      clip.classList.add("free"); peek.style.opacity = 1; pose(x2, DROP); shadow.classList.add("on");
      if (quick) { guy.classList.add("flip"); idle(); return; }
      frame(CROUCH);
      setTimeout(function () { frame(BREATHE); }, TICK);                      // soak up the landing...
      setTimeout(function () { frame(STAND); }, TICK * 2);                    // ...and stand
      setTimeout(function () { guy.classList.add("flip"); }, TICK * 2 + 300); // turn to face the text
      setTimeout(wave, TICK * 2 + 1300);                                      // a second later, a little wave
    }
    if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) {
      frame(STAND); geometry(); measure(); land(textW() + 4, true); return;
    }
    function run() {
      geometry(); measure();
      var x2 = textW() + 4;
      var wr = wrap.getBoundingClientRect();              // centred under his feet, on the ground line (pixel-snapped)
      hole.style.left = snap(x2 + 22 - 22, wr.left) + "px";
      hole.style.top = snap(parseFloat(clip.style.top) + 140 - 7, wr.top) + "px";
      // 15fps frames, [x, y]: y = 0 is the ground line (the bottom text line's baseline) right beside
      // the words. He shoots up out of the ground (hidden below that line), hops, and drops back down.
      var path = [[x2, 36], [x2, 14], [x2, -4], [x2, -10], [x2, -12], [x2, -10], [x2, -5]];
      frame(STAND);
      pose(x2, H + 4);                                   // park him out of sight below the ground first
      // (measure() clears his transform, which would otherwise flash him at the left edge of the text)
      // A hole opens in the ground, he shoots up out of it, and it closes behind him while he's in the air.
      var holeAt = { 0: 1, 1: 2, 2: 3, 6: 2, 7: 1, 8: 0 }, LEAD = 3;   // path frame -> hole size
      var f = -LEAD;
      (function step() {
        var hf = f + LEAD;
        if (f < 0) { holeSize(holeAt[hf]); f++; setTimeout(step, TICK); return; }
        if (hf in holeAt) holeSize(holeAt[hf]);
        if (f >= path.length) { holeSize(0); land(x2); return; }
        var pt = path[f++];
        peek.style.opacity = 1;
        if (pt[1] <= 0) clip.classList.add("free");      // fully out of the ground
        pose(pt[0], pt[1]);
        setTimeout(step, TICK);
      })();
    }
    pose(0, H + 2);
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (en) {
        if (en[0].isIntersecting) { io.disconnect(); setTimeout(run, 950); }
      });
      io.observe(footer);
    } else setTimeout(run, 1000);
  })();

  gridAlign();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(gridAlign);
  window.addEventListener("resize", gridAlign);
  window.addEventListener("load", gridAlign);

  // Header banners (calculator pages and the home page): star dots that each drift on their own
  // small loop, a few of them sparkling.
  // A seeded random keeps the layout the same on every visit.
  var hero = document.getElementById("sky") ? null : document.querySelector(".hero.sm, .hero-art");   // daylight pages have the shared sky instead
  var wide = hero && hero.classList.contains("hero-art");
  var count = wide ? Math.max(30, Math.min(56, Math.round(hero.clientWidth / 20))) : 40;   // home banner: scale to its width
  if (hero) {
    var seed = 7;
    function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
    var stars = document.createElement("div");
    stars.className = "stars";
    stars.setAttribute("aria-hidden", "true");
    for (var k = 0; k < count; k++) {
      var st = document.createElement("i");
      var r = rnd();
      if (r < 0.18) st.className = "s-lav"; else if (r > 0.9) st.className = "s-big";
      st.style.left = (rnd() * 98 + 1).toFixed(1) + "%";
      st.style.top = (rnd() * (wide ? 94 : 72) + 2).toFixed(1) + "%";   // calculator headers keep clear of the grid floor
      st.style.setProperty("--t", (8 + rnd() * 5).toFixed(1) + "s");          // drift loop
      st.style.setProperty("--s", (5.2 + rnd() * 3.4).toFixed(1) + "s");        // sparkle beat (slow)
      if (k % 4 === 0) st.classList.add("spark");                          // 10 of the 40 sparkle
      st.style.setProperty("--d", (-rnd() * 10).toFixed(1) + "s");
      st.style.setProperty("--dx", ((rnd() - 0.5) * 12).toFixed(1) + "px");
      st.style.setProperty("--dy", (-4 - rnd() * 7).toFixed(1) + "px");
      st.style.setProperty("--o", (0.4 + rnd() * 0.4).toFixed(2));
      stars.appendChild(st);
    }
    hero.insertBefore(stars, hero.firstChild);
    hero.classList.add("has-stars");

    // Every 7 seconds a tiny comet streaks across a random patch of the sky.
    if (!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches)) {
      setInterval(function () {
        if (document.hidden) return;
        var c = document.createElement("i"), right = Math.random() < 0.5;
        var ang = 14 + Math.random() * 20;                                   // degrees below horizontal
        c.className = "comet";
        c.style.left = (right ? 8 + Math.random() * 45 : 45 + Math.random() * 45) + "%";
        c.style.top = (6 + Math.random() * 40) + "%";
        c.style.setProperty("--a", (right ? ang : 180 - ang).toFixed(1) + "deg");
        c.style.setProperty("--len", (90 + Math.random() * 70).toFixed(0) + "px");
        c.addEventListener("animationend", function () { c.remove(); });
        stars.appendChild(c);
      }, 7000);
    }
  }

  // Reveal: wait for the fonts and the images near the top, then fade the page in (see the <head> script).
  if (window.bloomShow) {
    // Fade the top of the page in piece by piece: hero first, then the title, then the cards one after another.
    var plainShow = window.bloomShow;
    window.bloomShow = function () {
      if (!document.documentElement.classList.contains("loading")) return;
      var calm = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
      var seq = [], vh = window.innerHeight;
      var add = function (el, d) { if (el && el.getBoundingClientRect().top < vh) seq.push([el, d]); };
      var hdr = document.querySelector(".site-header");
      if (hdr) add(hdr, 0);
      var grid = document.querySelector("main .grid");
      var d = 0;
      Array.prototype.forEach.call(document.querySelectorAll("main > *"), function (el, i) {
        if (el === grid) {
          Array.prototype.forEach.call(grid.children, function (card, j) { add(card, d + j * 90); });
        } else add(el, d);
        d = i === 0 ? 450 : d + 180;   // the hero gets a head start
      });
      var growing = false; try { growing = !!sessionStorage.getItem("bm.grow"); } catch (e) {}   // members: the card grows instead
      seq.forEach(function (s) {
        if (!s[0].animate || growing) return;
        if (!calm && s[0].matches("main.home > .hero-box") && s[0].querySelector("canvas[data-bm-sky-duo]")) return;   // Sky Duo draws its own entrance
        s[0].animate(
          calm ? [{ opacity: 0 }, { opacity: 1 }]
               : [{ opacity: 0, translate: "0 16px" }, { opacity: 1, translate: "0 0" }],
          { duration: 1000, delay: s[1], easing: "cubic-bezier(.22,1,.36,1)", fill: "backwards" });
      });
      plainShow();

      // Cards further down the page fade up the same way as they scroll into view.
      if (grid && "IntersectionObserver" in window) {
        var later = Array.prototype.filter.call(grid.children, function (c) {
          return !seq.some(function (x) { return x[0] === c; });
        });
        later.forEach(function (c) { c.style.opacity = "0"; });
        var io = new IntersectionObserver(function (entries) {
          var n = 0;
          entries.forEach(function (en) {
            if (!en.isIntersecting) return;
            var c = en.target;
            io.unobserve(c);
            c.style.opacity = "";
            if (c.animate) c.animate(
              calm ? [{ opacity: 0 }, { opacity: 1 }]
                   : [{ opacity: 0, translate: "0 16px" }, { opacity: 1, translate: "0 0" }],
              { duration: 900, delay: n++ * 90, easing: "cubic-bezier(.22,1,.36,1)", fill: "backwards" });
          });
        }, { rootMargin: "0px 0px -8% 0px" });
        later.forEach(function (c) { io.observe(c); });
      }
    };
    var waits = [];
    if (document.fonts && document.fonts.load) {
      ['16px "BM Pixel"', "16px VT323", '16px "VT323 Native"', "16px Poppins"].forEach(function (f) { waits.push(document.fonts.load(f).catch(function () {})); });
    }
    Array.prototype.forEach.call(document.querySelectorAll("main img"), function (img) {
      if (img.getBoundingClientRect().top > window.innerHeight * 1.5) return;
      if (!img.complete) waits.push(new Promise(function (r) { img.addEventListener("load", r); img.addEventListener("error", r); }));
    });
    Promise.all(waits).then(function () { requestAnimationFrame(function () { requestAnimationFrame(window.bloomShow); }); });
  }
})();

// Analytics (PostHog). Loaded by layout.js, which decides where: never on the member health pages, only for
// signed-out visitors on the Trending Weight Tracker, and not at all with Global Privacy Control on.
//
// - Requests go through this site's own /ingest path (see vercel.json), so ad blockers don't hide visitors.
// - Cookieless: PostHog's cookieless mode "always". Nothing is stored in the browser (no cookies, no local or session
//   storage); PostHog counts visitors with a daily hash on its side. No identify(), no session recordings.
// - Your own visits: open any page with ?notrack=1 once and this browser stops being counted (?track=1 undoes it).
//
// Custom events (on top of PostHog's automatic page views and clicks):
//   calculator_used       someone pressed Calculate and got a result (which calculator only, never what they entered)
//   calculator_error      they pressed Calculate but the form asked them to fix something
//   result_save_clicked   they tapped "Save this to your profile" (which calculator, and whether they were signed in)
//
// Privacy rules (don't break these):
// - Never send calculator inputs or results (weight, body fat, ...) as event properties.
// - Nobody is identified: no account id, email or name is ever sent.
// - Trending Weight Tracker: if someone signs in on it after analytics loaded, nothing more is sent from that page.
// - Clicks inside the calculator form, the results and the account menu aren't autocaptured (ph-no-capture).
//   Session replay is off (and unavailable in cookieless mode); its masking of inputs and those areas stays set.
//   outbound_click        a click on a link that leaves the site (Instagram, TikTok, email, ...)
//   bodyfat_guide_opened  they opened the "not sure? use the body fat guide" pictures
(function () {
  var KEY = "phc_BTJFcHcCXn248xcDViCdDEcVbEY36tAEwBGA5XkPnhPY";
  var path = location.pathname;

  // Not on test pages, not on the local preview server (unless a test turns it on).
  if (/^\/(lab|tools)\//.test(path)) return;
  var local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) || location.protocol === "file:";
  if (local && !window.__BM_ANALYTICS_TEST) return;
  if (navigator.globalPrivacyControl === true) return;

  // Opt this browser out / back in.
  var params = new URLSearchParams(location.search);
  try {
    if (params.has("notrack")) localStorage.setItem("bm.notrack", "1");
    if (params.has("track")) localStorage.removeItem("bm.notrack");
    if (localStorage.getItem("bm.notrack") === "1") return;
  } catch (e) { /* storage blocked: just track normally */ }

  var CALCULATORS = {
    "/calorie-calculator-tdee/": "tdee",
    "/protein-calculator-1/": "protein",
    "/vo2-max-calculator/": "vo2_max",
    "/1-rep-max-calculator/": "one_rep_max",
    "/muscle-gain-potential-calculator/": "muscle_gain",
    "/how-long-should-i-diet-calculator/": "diet_length",
    "/fiber-calculator/": "fiber",
    "/where-do-you-rank/": "rank",
    "/supplement-research-index/": "supplement_index"
  };
  var page = path.replace(/index\.html$/, "");
  if (page.slice(-1) !== "/") page += "/";
  var calculator = CALCULATORS[page] || null;
  var section = calculator ? "calculator" : page === "/" ? "home" : page.split("/")[1] || "other";

  // Events sent before the library has loaded wait here.
  var queue = [], ready = false;
  function track(name, props, opts) {
    if (stopped) return;
    if (ready) window.posthog.capture(name, props, opts);
    else queue.push([name, props, opts]);
  }

  // ---- Signed-in members on the Trending Weight Tracker: nothing is sent ----
  // layout.js loads this file there only for signed-out visitors. Signing in on the page stops everything at once:
  // this listener is on window in the capture phase, so it runs before any page code draws the member view.
  var SIGNED_OUT_ONLY = page === "/trending-weight-tracker/";
  var stopped = false;
  function stop() {
    if (!SIGNED_OUT_ONLY || stopped) return;
    stopped = true;
    queue.length = 0;
    if (ready && window.posthog.stopSessionRecording) window.posthog.stopSessionRecording();
  }
  if (window.BMAuth && window.BMAuth.user && window.BMAuth.user()) stop();
  window.addEventListener("bm:signed-in", stop, true);

  var s = document.createElement("script");
  s.async = true;
  s.src = "/ingest/static/array.js";
  s.onerror = function () {};   // optional (content blockers stop it): monitor.js skips loads with their own handler, so no report
  s.onload = function () {
    if (stopped || !window.posthog || !window.posthog.init) return;
    window.posthog.init(KEY, {
      api_host: "/ingest",
      ui_host: "https://us.posthog.com",
      cookieless_mode: "always",            // no cookies, no local or session storage, no identify
      person_profiles: "identified_only",   // no person records: nobody is identified
      capture_pageview: true,
      capture_pageleave: true,
      autocapture: true,
      disable_session_recording: true,      // not available in cookieless mode; off here too
      before_send: function (event) { return stopped ? null : event; },
      session_recording: {
        maskAllInputs: true,
        maskTextSelector: "#form, #results, .results, .bm-save, .bm-acct, .bm-toast, #profile, #tracker, .pf-sheet, .mb-growlayer, .mb-sheet"
      },
      opt_out_useragent_filter: !!window.__BM_ANALYTICS_TEST   // automated tests only; real bots stay filtered
    });
    window.posthog.register({ site_section: section, calculator: calculator });
    ready = true;
    queue.splice(0).forEach(function (q) { window.posthog.capture(q[0], q[1], q[2]); });
  };
  document.head.appendChild(s);

  // Signing out (the account menu, or any sign-out through BMAuth): PostHog forgets this visit's id, so nothing
  // carries over to whoever uses this browser next. Nothing identifies anyone anyway (cookieless, no identify).
  document.addEventListener("bm:signed-out", function () {
    if (ready && window.posthog && window.posthog.reset) { try { window.posthog.reset(); } catch (e) {} }
  });

  document.addEventListener("bm:save-clicked", function (e) {
    track("result_save_clicked", { calculator: calculator, signed_in: !!(e.detail && e.detail.signed_in) });
  });

  // ---- Calculator results: which calculator, nothing they typed ----
  // Keep clicks inside the form out of autocapture (button text like "Male" or "Lose weight" is an input).
  function shield() {
    ["form", "results", "profile", "tracker"].forEach(function (id) { var el = document.getElementById(id); if (el) el.classList.add("ph-no-capture"); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", shield); else shield();
  document.addEventListener("submit", function (e) {
    var form = e.target;
    if (!calculator || !form || form.id !== "form" || !e.isTrusted) return;      // not trusted: calc.js putting a result back after Back
    setTimeout(function () {                       // let the page's own handler finish first
      var err = form.querySelector(".form-error");
      var results = document.getElementById("results");
      if (err && !err.hidden && err.textContent.trim()) {
        track("calculator_error", { calculator: calculator }, { send_instantly: true });
      } else if (results && !results.hidden) {
        track("calculator_used", { calculator: calculator }, { send_instantly: true });
      }
    }, 60);
  });

  // ---- Links that leave the site ----
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]");
    if (!a) return;
    var href = a.getAttribute("href");
    var external = /^mailto:/i.test(href) || (a.hostname && a.hostname !== location.hostname);
    if (!external || a.closest("#rk-sheet")) return;      // Where Do You Rank?: its source links depend on the test and sex
    track("outbound_click", {
      url: a.href,
      destination: /^mailto:/i.test(href) ? "email" : a.hostname.replace(/^www\./, ""),
      link_text: (a.textContent || a.getAttribute("aria-label") || "").trim().slice(0, 80)
    }, { transport: "sendBeacon" });
  }, true);

  // ---- Body fat guide ----
  document.addEventListener("toggle", function (e) {
    var d = e.target;
    if (d.classList && d.classList.contains("bf-guide") && d.open) track("bodyfat_guide_opened", {});
  }, true);
})();

// Analytics (PostHog). Loaded on every page by layout.js.
//
// - Requests go through this site's own /ingest path (see vercel.json), so ad blockers don't hide visitors.
// - No cookies: PostHog keeps its anonymous visitor id in the browser's local storage instead.
// - Your own visits: open any page with ?notrack=1 once and this browser stops being counted (?track=1 undoes it).
//
// Custom events (on top of PostHog's automatic page views and clicks):
//   calculator_used       someone pressed Calculate and got a result; includes every input they chose
//   calculator_error      they pressed Calculate but the form asked them to fix something
//   outbound_click        a click on a link that leaves the site (Instagram, TikTok, email, ...)
//   bodyfat_guide_opened  they opened the "not sure? use the body fat guide" pictures
(function () {
  var KEY = "phc_BTJFcHcCXn248xcDViCdDEcVbEY36tAEwBGA5XkPnhPY";
  var path = location.pathname;

  // Not on test pages, not on the local preview server (unless a test turns it on).
  if (/^\/(lab|tools)\//.test(path)) return;
  var local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) || location.protocol === "file:";
  if (local && !window.__BM_ANALYTICS_TEST) return;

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
    "/strength-standards-calculator/": "strength_standards",
    "/muscle-gain-potential-calculator/": "muscle_gain",
    "/creatine-calculator/": "creatine",
    "/how-long-should-i-diet-calculator/": "diet_length"
  };
  var page = path.replace(/index\.html$/, "");
  if (page.slice(-1) !== "/") page += "/";
  var calculator = CALCULATORS[page] || null;
  var section = calculator ? "calculator" : page === "/" ? "home" : page.split("/")[1] || "other";

  // Events sent before the library has loaded wait here.
  var queue = [], ready = false;
  function track(name, props, opts) {
    if (ready) window.posthog.capture(name, props, opts);
    else queue.push([name, props, opts]);
  }

  var s = document.createElement("script");
  s.async = true;
  s.src = "/ingest/static/array.js";
  s.onload = function () {
    if (!window.posthog || !window.posthog.init) return;
    window.posthog.init(KEY, {
      api_host: "/ingest",
      ui_host: "https://us.posthog.com",
      persistence: "localStorage",          // no cookies
      person_profiles: "identified_only",   // anonymous visitors don't create person records (cheaper); sign-ups will
      capture_pageview: true,
      capture_pageleave: true,
      autocapture: true,
      opt_out_useragent_filter: !!window.__BM_ANALYTICS_TEST   // automated tests only; real bots stay filtered
    });
    window.posthog.register({ site_section: section, calculator: calculator });
    ready = true;
    queue.splice(0).forEach(function (q) { window.posthog.capture(q[0], q[1], q[2]); });
  };
  document.head.appendChild(s);

  // ---- Calculator results ----
  function inputs(form) {
    var out = {};
    form.querySelectorAll(".seg[data-name]").forEach(function (g) {
      if (g.dataset.value != null) out["in_" + g.dataset.name] = g.dataset.value;
    });
    form.querySelectorAll("select[id]").forEach(function (el) { out["in_" + el.id] = el.value; });
    form.querySelectorAll('input[id]').forEach(function (el) {
      if (el.type === "number" || el.type === "range") {
        if (el.value !== "") out["in_" + el.id] = parseFloat(el.value);
      } else if (el.type === "checkbox") {
        out["in_" + el.id] = el.checked;
      }
    });
    return out;
  }
  document.addEventListener("submit", function (e) {
    var form = e.target;
    if (!calculator || !form || form.id !== "form") return;
    setTimeout(function () {                       // let the page's own handler finish first
      var err = form.querySelector(".form-error");
      var results = document.getElementById("results");
      var props = inputs(form);
      props.calculator = calculator;
      if (err && !err.hidden && err.textContent.trim()) {
        props.error = err.textContent.trim();
        track("calculator_error", props, { send_instantly: true });
      } else if (results && !results.hidden) {
        track("calculator_used", props, { send_instantly: true });
      }
    }, 60);
  });

  // ---- Links that leave the site ----
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]");
    if (!a) return;
    var href = a.getAttribute("href");
    var external = /^mailto:/i.test(href) || (a.hostname && a.hostname !== location.hostname);
    if (!external) return;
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

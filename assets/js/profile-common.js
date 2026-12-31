// Shared by the profile page (/profile/) and the customize screen (/profile/character/).
// - waits for auth.js (window.BMAuth), and shows the "not available yet" / "sign in" panels when needed
// - loads and saves the `profiles` row (name, character, weight goal, stats already seen)
// - the animated character. Idle: a small bounce and a blink (off for reduced motion). Its face only reacts to
//   what the person DOES (effort while saving, happy after saving or logging). Never to their numbers.
//   "surprised" still exists (BMCharacters) but nothing on the profile triggers it.
(function () {
  var LB_PER_KG = 2.2046226218;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function whenAuth(cb) {
    if (window.BMAuth) return cb(window.BMAuth);
    document.addEventListener("bm:auth-ready", function () { cb(window.BMAuth); }, { once: true });
  }
  function fmtNum(n, dec) {
    return Number(n).toLocaleString("en-US", { minimumFractionDigits: dec || 0, maximumFractionDigits: dec || 0 });
  }
  function toUnit(value, from, to) {
    if (from === to) return value;
    return to === "kg" ? value / LB_PER_KG : value * LB_PER_KG;
  }
  function day(d, withYear) {
    var o = { month: "short", day: "numeric" };
    if (withYear || d.getFullYear() !== new Date().getFullYear()) o.year = "numeric";
    return d.toLocaleDateString("en-US", o);
  }
  function todayISO() {                                   // the person's own calendar day, not UTC
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  // ---------- keeping keyboard focus across a redraw (CONTRACTS C25) ----------
  // keepFocus(container, fn): fn replaces the container's HTML. If focus was inside the container (not the container
  // itself), the control with the same key gets it back afterwards (no scroll); if that control is gone, disabled or
  // hidden, the container's [data-focus-fallback], else its h1 (either made focusable with tabindex=-1 when it isn't already). Focus elsewhere
  // (a dialog, the camera, the page) is left alone. The one shared helper (the Habits app has its own).
  // Keys, always with the tag name: data-act, then data-opt/data-slot plus data-val, else the first FOCUS_KEYS present
  // (C25); else the id; else (beyond C25's list) the name, plus the value for a radio or checkbox. When the control
  // has more than one FOCUS_KEYS attribute, a control matching all of them is tried first (two photos' angle buttons
  // share data-act and data-v and differ only in data-i), then the C25 key.
  var FOCUS_KEYS = ["data-v", "data-id", "data-i", "data-scrub", "data-unit", "data-filter", "data-hist", "data-res", "data-char"];
  function cssStr(v) { return '"' + String(v).replace(/["\\]/g, "\\$&") + '"'; }
  function focusKeys(el) {                                // the selectors to try, most exact first
    var sel = "", all = "", i, k, n = 0, tag = el.tagName.toLowerCase();
    if (el.hasAttribute("data-act")) sel += "[data-act=" + cssStr(el.getAttribute("data-act")) + "]";
    if (el.hasAttribute("data-opt") || el.hasAttribute("data-slot")) {
      k = el.hasAttribute("data-opt") ? "data-opt" : "data-slot";
      sel += "[" + k + "=" + cssStr(el.getAttribute(k)) + "][data-val=" + cssStr(el.getAttribute("data-val") || "") + "]";
    } else {
      all = sel;
      for (i = 0; i < FOCUS_KEYS.length; i++) if (el.hasAttribute(FOCUS_KEYS[i])) {
        k = "[" + FOCUS_KEYS[i] + "=" + cssStr(el.getAttribute(FOCUS_KEYS[i])) + "]";
        if (!n) sel += k;
        all += k; n++;
      }
    }
    if (!sel && el.id) sel = "#" + (window.CSS && CSS.escape ? CSS.escape(el.id) : el.id);
    if (!sel && el.getAttribute("name")) {
      sel = "[name=" + cssStr(el.getAttribute("name")) + "]";
      if ((el.type === "radio" || el.type === "checkbox") && el.getAttribute("value") !== null) sel += "[value=" + cssStr(el.getAttribute("value")) + "]";
    }
    if (!sel) return [];
    return n > 1 ? [tag + all, tag + sel] : [tag + sel];
  }
  function focusFallback(container) {
    var f = container.querySelector("[data-focus-fallback]") || container.querySelector("h1");
    if (f && f.tabIndex < 0 && !f.hasAttribute("tabindex")) f.setAttribute("tabindex", "-1");   // a fallback or h1 not focusable by itself
    return f;
  }
  // usable: enabled and rendered (the hidden attribute, or display:none on it or an ancestor, leaves no box to focus)
  function usable(t) { return !!t && !t.disabled && !t.hidden && !t.closest("[hidden]") && t.getClientRects().length > 0; }
  function keepFocus(container, fn) {
    var a = document.activeElement, inside = !!(container && a && a !== container && container.contains(a));
    var keys = inside ? focusKeys(a) : [], out = fn();
    if (!inside) return out;
    var t = null;
    for (var i = 0; i < keys.length && !t; i++) {
      try { t = container.querySelector(keys[i]); } catch (e) { t = null; }
    }
    if (!usable(t)) t = focusFallback(container);
    if (t && t.focus) { try { t.focus({ preventScroll: true }); } catch (e) { t.focus(); } }
    return out;
  }

  // the page's name for its one h1 in the states without a visible heading: the title before " | Bodymath.io"
  function pageName() { return (document.title || "").split(" | ")[0] || "Your profile"; }
  function srH1(text) { return '<h1 class="sr-only" tabindex="-1">' + esc(text || pageName()) + "</h1>"; }
  function setBusy(root, on) { if (on) root.setAttribute("aria-busy", "true"); else root.removeAttribute("aria-busy"); }

  // ---------- panels shared by both pages ----------
  function notAvailable(root, title) {
    setBusy(root, false);
    root.innerHTML = '<div class="pf-box pf-center">' + srH1(title) + '<p>Profiles aren&rsquo;t available yet.</p>' +
      '<p><a class="btn pf-btn" href="/">See the calculators &gt;</a></p></div>';
  }
  // The sign-in panel (profile, character, photos): BMAuth.mountSignIn inside it. Asked again while still signed out
  // (every auth event redraws these pages), it keeps the panel already there, so the email step is never reset.
  function signInPanel(root, A, title) {
    var have = root.querySelector(":scope > .pf-signin");
    if (have && have.getAttribute("data-title") === title && have.querySelector(".bm-signin")) return;
    setBusy(root, false);
    root.innerHTML = '<div class="pf-box pf-center pf-signin"><h1>' + esc(title) + "</h1></div>";
    var box = root.querySelector(".pf-signin");
    box.setAttribute("data-title", title);
    if (A.mountSignIn) A.mountSignIn(box, { context: "panel" });
  }
  function loading(root, text, title) {
    setBusy(root, true);                                  // the page is busy until the real view replaces this
    if (window.BMMembers && window.BMMembers.holding && window.BMMembers.holding(root)) return;   // the last view stays until the real one is ready
    root.innerHTML = srH1(title) + '<p class="pf-loading"><span class="sr-only">' + esc(text || "Loading") + "</span></p>"; }

  // ---------- the profile row ----------
  // a failed Supabase result as an error with its HTTP status attached (BMErrors.withStatus, sb-errors.js, C27)
  function sbErr(r) { return window.BMErrors ? window.BMErrors.withStatus(r) : Object.assign(r.error, { status: r.status }); }
  function loadProfile(A) {
    return A.client().then(function (c) {
      return c.from("profiles").select("display_name, character, weight_goal, weight_goal_unit, seen_stats, goal_mode, goal_range_low, goal_range_high").maybeSingle();
    }).then(function (r) {
      if (r.error) throw sbErr(r);
      return r.data || { display_name: null, character: {}, weight_goal: null, weight_goal_unit: null, seen_stats: [] };
    });
  }
  function saveProfile(A, patch) {                       // creates the row the first time, updates only these fields after
    var row = { user_id: A.user().id };
    Object.keys(patch).forEach(function (k) { row[k] = patch[k]; });
    return A.client().then(function (c) {
      return c.from("profiles").upsert(row, { onConflict: "user_id" });
    }).then(function (r) { if (r.error) throw sbErr(r); if (A.xpCheck) A.xpCheck("Profile created"); });   // test site: first save earns XP
  }

  // ---------- the animated character ----------
  // rest: the face it keeps between reactions ("neutral" unless asked). Happy eyes are already closed arcs, so a figure
  // that rests happy doesn't blink.
  function avatar(el, spec, height, rest) {
    rest = rest || "neutral";
    var C = window.BMCharacters, m = C.mount(el, spec, { height: height, expression: rest });
    var hold = null, holdUntil = 0, blinkT = 0, reduced = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
    function show(ex) { m.express(ex); el.setAttribute("data-expression", ex); }   // the attribute is for tests
    function base() { show(hold && Date.now() < holdUntil ? hold : rest); }
    function blink() {                                    // idle: a blink every few seconds
      clearTimeout(blinkT);
      if (reduced || rest === "happy") return;
      blinkT = setTimeout(function () {
        if (!(hold && Date.now() < holdUntil)) { show("blink"); setTimeout(base, 140); }
        blink();
      }, 2600 + Math.random() * 3400);
    }
    el.setAttribute("data-expression", rest);
    blink();
    // The same little idle bounce as the home page Tiny: every 520 ms he sits one art pixel lower, then back up.
    // One art pixel is a whole number of screen pixels, so the sprite stays crisp. Off for reduced motion.
    var bounceT = 0, down = false;
    function bounce() {
      clearTimeout(bounceT);
      if (reduced) return;
      bounceT = setTimeout(function () {
        var cv = el.querySelector("canvas.bm-char");
        if (cv) { down = !down; cv.style.transform = down ? "translateY(" + (parseFloat(cv.style.height) / cv.height) + "px)" : ""; }
        bounce();
      }, 520);
    }
    bounce();
    function flash(ex, ms) { hold = ex; holdUntil = Date.now() + ms; show(ex); setTimeout(function () { if (Date.now() >= holdUntil) { hold = null; base(); } }, ms + 20); }
    return {
      set: function (s) { m = C.mount(el, s, { height: height, expression: rest }); base(); },
      happy: function () { flash("happy", 2200); },
      surprised: function () { flash("surprised", 2200); },
      effort: function (on) { if (on) { hold = "effort"; holdUntil = Date.now() + 60000; show("effort"); } else { hold = null; base(); } },
      stop: function () { reduced = true; clearTimeout(blinkT); clearTimeout(bounceT); }
    };
  }

  window.BMProfile = {
    esc: esc, whenAuth: whenAuth, fmtNum: fmtNum, toUnit: toUnit, day: day, todayISO: todayISO,
    notAvailable: notAvailable, signInPanel: signInPanel, loading: loading, keepFocus: keepFocus, srH1: srH1, setBusy: setBusy,
    loadProfile: loadProfile, saveProfile: saveProfile, avatar: avatar, LB_PER_KG: LB_PER_KG
  };
})();

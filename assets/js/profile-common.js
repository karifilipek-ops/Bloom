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

  // ---------- panels shared by both pages ----------
  function notAvailable(root) {
    root.innerHTML = '<div class="pf-box pf-center"><p>Profiles aren&rsquo;t available yet.</p>' +
      '<p><a class="btn pf-btn" href="/">See the calculators &#9656;</a></p></div>';
  }
  function signInPanel(root, A, title) {
    root.innerHTML = '<div class="pf-box pf-center pf-signin"><h2>' + esc(title) + "</h2>" + A.signInHTML() + "</div>";
    var box = root.querySelector(".pf-signin");
    box.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("button");
      if (!b) return;
      if (b.dataset.act === "google") A.signIn();
      if (b.dataset.act === "copy") A.copyLink(b);
    });
  }
  function loading(root, text) {
    if (window.BMMembers && window.BMMembers.holding && window.BMMembers.holding(root)) return;   // the last view stays until the real one is ready
    root.innerHTML = '<p class="pf-loading"><span class="sr-only">' + esc(text || "Loading") + "</span></p>"; }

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
  function avatar(el, spec, height) {
    var C = window.BMCharacters, m = C.mount(el, spec, { height: height, expression: "neutral" });
    var hold = null, holdUntil = 0, blinkT = 0, reduced = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
    function show(ex) { m.express(ex); el.setAttribute("data-expression", ex); }   // the attribute is for tests
    function base() { show(hold && Date.now() < holdUntil ? hold : "neutral"); }
    function blink() {                                    // idle: a blink every few seconds
      clearTimeout(blinkT);
      if (reduced) return;
      blinkT = setTimeout(function () {
        if (!(hold && Date.now() < holdUntil)) { show("blink"); setTimeout(base, 140); }
        blink();
      }, 2600 + Math.random() * 3400);
    }
    el.setAttribute("data-expression", "neutral");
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
      set: function (s) { m = C.mount(el, s, { height: height, expression: "neutral" }); base(); },
      happy: function () { flash("happy", 2200); },
      surprised: function () { flash("surprised", 2200); },
      effort: function (on) { if (on) { hold = "effort"; holdUntil = Date.now() + 60000; show("effort"); } else { hold = null; base(); } },
      stop: function () { reduced = true; clearTimeout(blinkT); clearTimeout(bounceT); }
    };
  }

  // Keeps keyboard focus across a re-render of container (CONTRACTS C25: the one shared helper; the Habits app has its
  // own). Before fn: if focus is inside container (and isn't container itself), remember the focused element's key.
  // After fn: if focus wasn't inside, do nothing (focus in a dialog, the camera or the page stays where it is).
  // Otherwise focus the element with the same key; if it's gone or now disabled (a Save button while it saves), the
  // [data-focus-fallback], else the view's h1 (a fallback or h1 that isn't focusable by itself gets tabindex=-1 first).
  // Keys: data-act plus the FOCUS_KEYS present, data-opt/data-slot plus data-val, else id, else name (+ value).
  var FOCUS_KEYS = ["data-v", "data-id", "data-i", "data-scrub", "data-unit", "data-filter", "data-hist", "data-res", "data-char"];
  function attrSel(name, v) { return "[" + name + '="' + String(v).replace(/["\\]/g, "\\$&") + '"]'; }
  function focusKey(el) {
    if (!el || !el.getAttribute) return null;
    var act = el.getAttribute("data-act"), k = null;
    if (act !== null) {
      k = attrSel("data-act", act);
      for (var i = 0; i < FOCUS_KEYS.length; i++) { var v = el.getAttribute(FOCUS_KEYS[i]); if (v !== null) k += attrSel(FOCUS_KEYS[i], v); }
    }
    [["data-opt", "data-val"], ["data-slot", "data-val"]].forEach(function (pr) {
      if (el.getAttribute(pr[0]) !== null) {
        k = (k || "") + attrSel(pr[0], el.getAttribute(pr[0]));
        if (el.getAttribute(pr[1]) !== null) k += attrSel(pr[1], el.getAttribute(pr[1]));
      }
    });
    if (!k && el.id) k = attrSel("id", el.id);
    // beyond C25's list: a form control with only a name is found again by its name (and, for a radio or checkbox,
    // its value attribute), so a re-render doesn't drop focus from it
    if (!k && el.getAttribute("name")) {
      k = attrSel("name", el.getAttribute("name"));
      if ((el.type === "radio" || el.type === "checkbox") && el.getAttribute("value") !== null) k += attrSel("value", el.getAttribute("value"));
    }
    return k;
  }
  function keepFocus(container, fn) {
    var a = document.activeElement;
    var inside = !!(container && a && a !== container && container.contains(a));
    var key = inside ? focusKey(a) : null;
    var out = fn();
    if (!inside) return out;
    var el = null;
    try { el = key ? container.querySelector(key) : null; } catch (e) { el = null; }
    if (el && el.disabled) el = null;                     // a disabled control can't hold focus: it would drop to the page
    if (!el) el = container.querySelector("[data-focus-fallback]") || container.querySelector("h1");
    if (el) {
      if (el.tabIndex < 0 && !el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
      try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
    }
    return out;
  }

  window.BMProfile = {
    esc: esc, whenAuth: whenAuth, fmtNum: fmtNum, toUnit: toUnit, day: day, todayISO: todayISO,
    notAvailable: notAvailable, signInPanel: signInPanel, loading: loading,
    loadProfile: loadProfile, saveProfile: saveProfile, avatar: avatar, LB_PER_KG: LB_PER_KG, keepFocus: keepFocus
  };
})();

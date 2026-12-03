// The profile page (/profile/): saved results grouped by calculator, history, delete, sign out, delete account.
// Uses window.BMAuth from auth.js, and is behind the same ACCOUNTS_LIVE switch (when accounts are off, the page
// just says profiles aren't available yet).
(function () {
  var root = document.getElementById("profile");
  if (!root) return;

  // How each calculator's saved result is shown. `main` is the headline (a key in the saved results), `sub` an extra
  // line, `inputs` the short line of what was entered. Results are saved as the text that was on screen.
  function wu(i) { return i.units === "metric" ? "kg" : "lb"; }
  var GOALS = { cut: "lose weight", bulk: "bulk", recomp: "recomp", maintain: "maintain", build: "build muscle" };
  var PGOALS = { cut: "lose fat", maintain: "maintain", build: "build muscle" };   // the Protein page's own words
  var LEVELS = ["Untrained", "Beginner", "Novice", "Intermediate", "Advanced", "Elite"];
  var CALCS = {
    tdee: { name: "TDEE / Calorie", url: "/calorie-calculator-tdee/", icon: "tdee.png", main: "r_tdee", unit: "cal/day",
      sub: function (r, i) { return r.g_cal ? "Daily target " + r.g_cal + " cal" + (GOALS[i.goal] ? " to " + GOALS[i.goal] : "") : ""; },
      inputs: function (i) { return [i.weight != null && i.weight + " " + wu(i), i.bf != null && i.bf + "% body fat", i.steps != null && fmtN(i.steps) + " steps"]; } },
    protein: { name: "Protein", url: "/protein-calculator-1/", icon: "protein.png", main: "r_opt", unit: "g/day",
      sub: function (r) { return r.r_min && r.r_max ? "Range " + r.r_min + "–" + r.r_max + " g" : ""; },
      inputs: function (i) { return [i.weight != null && i.weight + " " + wu(i), i.bf != null && i.bf + "% body fat", PGOALS[i.goal] && "goal: " + PGOALS[i.goal]]; } },
    vo2_max: { name: "VO2 Max", url: "/vo2-max-calculator/", icon: "vo2.png", main: "r_vo2", unit: "ml/kg/min",
      sub: function (r) { return r.r_rating || ""; },
      inputs: function (i) { return [i.age != null && "age " + i.age]; } },
    one_rep_max: { name: "One-Rep Max", url: "/1-rep-max-calculator/", icon: "1rm-bar.png", main: "r_1rm", unitOf: wu,
      sub: function () { return ""; },
      inputs: function (i) { return [i.weight != null && i.weight + " " + wu(i) + " × " + (i.reps || 1) + (i.reps == 1 ? " rep" : " reps")]; } },
    strength_standards: { name: "Strength Standards", url: "/strength-standards-calculator/", icon: "strength-bars.png", main: "r_overall", levels: LEVELS,
      sub: function () { return "Overall strength level"; },
      inputs: function (i) { return [i.bw != null && "bodyweight " + i.bw + " " + wu(i)]; } },
    muscle_gain: { name: "Muscle Gain Potential", url: "/muscle-gain-potential-calculator/", icon: "muscle.png", main: "r_pct", unit: "% of your potential",
      sub: function (r) { return r.r_left || ""; },
      inputs: function (i) { return [i.weight != null && i.weight + " " + wu(i), i.bf != null && i.bf + "% body fat"]; } },
    creatine: { name: "Creatine", url: "/creatine-calculator/", icon: "creatine.png", main: "r_dose", unit: "g/day",
      sub: function (r) { return r.r_scoop || ""; },
      inputs: function (i) { return [i.weight != null && i.weight + " " + wu(i), i.bf != null && i.bf + "% body fat"]; } },
    diet_length: { name: "How Long to Diet", url: "/how-long-should-i-diet-calculator/", icon: "diet.png", main: "r_weeks", unit: "weeks",
      sub: function (r) { return r.r_fat_s || ""; },
      inputs: function (i) { return [i.weight != null && i.weight + " " + wu(i), i.bf != null && i.goal != null && i.bf + "% → " + i.goal + "% body fat"]; } }
  };

  // ---------- helpers ----------
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function fmtN(n) { return Number(n).toLocaleString("en-US"); }
  function day(iso, withYear) {
    var d = new Date(iso);
    var o = { month: "short", day: "numeric" };
    if (withYear || d.getFullYear() !== new Date().getFullYear()) o.year = "numeric";
    return d.toLocaleDateString("en-US", o);
  }
  // The headline as a number: "2,181" -> 2181, a range "8–12" -> its middle (10). Text levels use their rank.
  function value(cfg, row) {
    var t = (row.results || {})[cfg.main];
    if (t == null) return null;
    if (cfg.levels) { var k = cfg.levels.indexOf(String(t).trim()); return k < 0 ? null : k; }
    var nums = String(t).replace(/,/g, "").match(/\d+(?:\.\d+)?/g);
    if (!nums) return null;
    if (nums.length >= 2 && /[–-]/.test(t)) return (parseFloat(nums[0]) + parseFloat(nums[1])) / 2;
    return parseFloat(nums[0]);
  }
  function unitOf(cfg, row) { return cfg.unitOf ? cfg.unitOf(row.inputs || {}) : cfg.unit || ""; }
  function decimals(t) { var m = String(t || "").match(/\.(\d+)/); return m ? m[1].length : 0; }
  // Change from the save before. Neutral on purpose: up or down isn't good or bad by itself.
  function change(cfg, row, prev) {
    if (!prev || unitOf(cfg, row) !== unitOf(cfg, prev)) return "";       // different units: don't compare
    var a = value(cfg, row), b = value(cfg, prev);
    if (a == null || b == null) return "";
    if (cfg.levels) return a === b ? "same" : (a > b ? "▲" : "▼") + " from " + cfg.levels[b];
    var d = a - b, dec = Math.max(decimals(row.results[cfg.main]), decimals(prev.results[cfg.main]));
    var mag = Math.abs(d).toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec });
    if (parseFloat(mag.replace(/,/g, "")) === 0) return "same";
    return (d > 0 ? "▲ " : "▼ ") + mag;
  }
  function headline(cfg, row) {
    var t = (row.results || {})[cfg.main];
    return t == null ? "—" : String(t);
  }

  // A small trend line, oldest to newest (only saves in the same units as the latest).
  function trend(cfg, rows) {
    var u = unitOf(cfg, rows[0]);
    var pts = rows.filter(function (r) { return unitOf(cfg, r) === u && value(cfg, r) != null; }).slice().reverse();
    if (pts.length < 2) return "";
    var W = 300, H = 64, P = 8;
    var vs = pts.map(function (r) { return value(cfg, r); });
    var lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs);
    if (hi === lo) { lo -= 1; hi += 1; }
    var xy = vs.map(function (v, k) {
      return [P + (W - 2 * P) * (pts.length === 1 ? 0.5 : k / (pts.length - 1)), H - P - (H - 2 * P) * (v - lo) / (hi - lo)];
    });
    var line = xy.map(function (p) { return p[0].toFixed(1) + "," + p[1].toFixed(1); }).join(" ");
    var dots = xy.map(function (p) { return '<rect x="' + (p[0] - 3).toFixed(1) + '" y="' + (p[1] - 3).toFixed(1) + '" width="6" height="6"/>'; }).join("");
    return '<svg class="pf-trend" viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none" role="img" aria-label="Trend over ' + pts.length + ' saves">' +
      '<polyline points="' + line + '" fill="none" vector-effect="non-scaling-stroke"/>' + '<g>' + dots + "</g></svg>";
  }

  // ---------- state ----------
  var rows = [], confirming = null, loadErr = false, loaded = false;
  var A = null;

  function render() {
    if (!A || !A.enabled) {
      root.innerHTML = '<div class="calc pf-empty"><p>Profiles aren&rsquo;t available yet.</p><p><a class="btn pf-btn" href="/">See the calculators &#9656;</a></p></div>';
      return;
    }
    if (!A.known()) { root.innerHTML = '<p class="pf-who">Loading&hellip;</p>'; return; }
    if (!A.user()) {
      root.innerHTML = '<div class="calc pf-signin"><h2>Sign in to see your saved results</h2>' + A.signInHTML() + "</div>";
      return;
    }
    var who = '<p class="pf-who">Signed in as <span class="pf-email"></span></p>';
    var body;
    if (loadErr) body = '<div class="calc pf-empty"><p>Couldn&rsquo;t load your saved results.</p><p><button type="button" class="btn pf-btn" data-act="reload">Try again</button></p></div>';
    else if (!loaded) body = '<p class="pf-who">Loading your results&hellip;</p>';
    else if (!rows.length) body = '<div class="calc pf-empty"><h2>No saved results yet</h2><p>Run any calculator and tap <b>Save</b> under your result. It shows up here.</p>' +
      '<ul class="pf-links">' + Object.keys(CALCS).map(function (k) { return '<li><a href="' + CALCS[k].url + '">' + esc(CALCS[k].name) + "</a></li>"; }).join("") + "</ul></div>";
    else body = groups();
    root.innerHTML = who + body + account();
    var em = root.querySelector(".pf-email");
    if (em) em.textContent = A.email();
    var input = root.querySelector(".pf-confirm-input");
    if (input) input.focus();
  }

  function groups() {
    var by = {}, order = [];
    rows.forEach(function (r) { if (!by[r.calculator]) { by[r.calculator] = []; order.push(r.calculator); } by[r.calculator].push(r); });
    return order.map(function (name) {
      var list = by[name];                                  // already newest first
      var cfg = CALCS[name] || { name: name.replace(/[_-]/g, " "), url: "/", main: Object.keys(list[0].results || {})[0] || "", sub: function () { return ""; }, inputs: function () { return []; } };
      var top = list[0], ins = (cfg.inputs(top.inputs || {}) || []).filter(Boolean).join(" · ");
      var sub = cfg.sub(top.results || {}, top.inputs || {});
      var u = unitOf(cfg, top);
      var hist = list.length > 1 ? '<div class="pf-h">History</div><ol class="pf-hist">' + list.map(function (r, k) {
        if (confirming === r.id) {
          return '<li class="pf-row pf-ask" data-id="' + esc(r.id) + '"><span>Delete the ' + esc(day(r.calculated_at)) + ' result?</span>' +
            '<span class="pf-ask-btns"><button type="button" class="pf-mini pf-danger" data-act="del-yes">Delete</button><button type="button" class="pf-mini" data-act="del-no">Cancel</button></span></li>';
        }
        var c = change(cfg, r, list[k + 1]);
        return '<li class="pf-row" data-id="' + esc(r.id) + '"><span class="pf-d">' + esc(day(r.calculated_at)) + '</span><span class="pf-vc"><span class="pf-v">' + esc(headline(cfg, r)) +
          (unitOf(cfg, r) && unitOf(cfg, r) !== u ? " " + esc(unitOf(cfg, r)) : "") + '</span><span class="pf-c">' + esc(c) + "</span></span>" +
          '<button type="button" class="pf-del" data-act="del" aria-label="Delete the ' + esc(day(r.calculated_at)) + ' result">' + TRASH + "</button></li>";
      }).join("") + "</ol>" : "";
      var single = list.length === 1 ? (confirming === top.id
        ? '<div class="pf-row pf-ask" data-id="' + esc(top.id) + '"><span>Delete this result?</span><span class="pf-ask-btns"><button type="button" class="pf-mini pf-danger" data-act="del-yes">Delete</button><button type="button" class="pf-mini" data-act="del-no">Cancel</button></span></div>'
        : '<div class="pf-one" data-id="' + esc(top.id) + '"><button type="button" class="pf-del" data-act="del" aria-label="Delete this result">' + TRASH + "</button></div>") : "";
      return '<section class="calc pf-card">' +
        '<div class="pf-head">' + (cfg.icon ? '<img class="px" src="/assets/icons/' + cfg.icon + '" alt="" height="28">' : "") +
          "<h2>" + esc(cfg.name) + '</h2><span class="pf-count">' + list.length + (list.length === 1 ? " save" : " saves") + "</span></div>" +
        '<div class="pf-top"><div class="pf-big">' + esc(headline(cfg, top)) + (u ? ' <small>' + esc(u) + "</small>" : "") + "</div>" +
          '<div class="pf-date">' + esc(day(top.calculated_at, true)) + "</div></div>" +
        (sub ? '<p class="pf-sub">' + esc(sub) + "</p>" : "") +
        (ins ? '<p class="pf-in">' + esc(ins) + "</p>" : "") +
        trend(cfg, list) + hist + single +
        '<a class="pf-again" href="' + esc(cfg.url) + '">Recalculate &#9656;</a>' +
        "</section>";
    }).join("");
  }

  var TRASH = '<svg width="16" height="16" viewBox="0 0 8 8" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M3 0h2v1h-2zM1 1h6v1h-6zM2 2h4v6h-4zM3 3v4h2v-4z"/></svg>';

  var deleting = false;
  function account() {
    var danger = confirming === "account"
      ? '<div class="pf-zap">' +
          '<p><b>This permanently deletes your account and every result you&rsquo;ve saved.</b> It can&rsquo;t be undone.</p>' +
          '<label for="pf-confirm">Type <b>DELETE</b> to confirm</label>' +
          '<input id="pf-confirm" class="pf-confirm-input" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="DELETE">' +
          '<div class="pf-zap-btns"><button type="button" class="pf-mini pf-danger" data-act="acct-yes" disabled>Delete my account</button>' +
          '<button type="button" class="pf-mini" data-act="acct-no">Cancel</button></div>' +
          '<p class="pf-zap-msg" role="alert" hidden></p></div>'
      : '<button type="button" class="pf-zap-open" data-act="acct">Delete my account and all my data</button>';
    return '<section class="calc pf-account"><h2>Account</h2>' +
      '<button type="button" class="btn pf-btn" data-act="out">Sign out</button>' + danger + "</section>";
  }

  function load() {
    loadErr = false;
    A.client().then(function (c) {
      return c.from("saved_results").select("id, calculator, inputs, results, calculated_at")
        .order("calculated_at", { ascending: false }).limit(1000);
    }).then(function (r) {
      if (r.error) throw r.error;
      rows = r.data || []; loaded = true; render();
    }).catch(function () { loadErr = true; render(); });
  }

  function removeRow(id, btn) {
    btn.disabled = true;
    A.client().then(function (c) { return c.from("saved_results").delete().eq("id", id); }).then(function (r) {
      if (r.error) throw r.error;
      rows = rows.filter(function (x) { return x.id !== id; });
      confirming = null; render();
      A.toast("Result deleted.");
    }).catch(function () { btn.disabled = false; A.toast("Couldn't delete that. Try again."); });
  }

  function deleteAccount(btn) {
    if (deleting) return;
    deleting = true; btn.disabled = true; btn.textContent = "Deleting…";
    var msg = root.querySelector(".pf-zap-msg");
    A.client().then(function (c) {
      return c.rpc("delete_my_account").then(function (r) {
        if (r.error) throw r.error;
        A.forget();
        try { sessionStorage.setItem("bm.toast", "Your account and all your data were deleted."); } catch (e) {}
        // The account is gone on the server, so just clear this browser's session.
        return c.auth.signOut({ scope: "local" }).catch(function () {});
      });
    }).then(function () {
      location.replace("/");
    }).catch(function () {
      deleting = false; btn.disabled = false; btn.textContent = "Delete my account";
      if (msg) { msg.hidden = false; msg.textContent = "Couldn't delete your account just now. Nothing was removed. Try again, or email anthony@trainbloom.com."; }
    });
  }

  root.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("button");
    if (!b || !A) return;
    var act = b.dataset.act, li = b.closest("[data-id]"), id = li && li.dataset.id;
    if (act === "google") A.signIn();
    else if (act === "copy") A.copyLink(b);
    else if (act === "reload") { loaded = false; render(); load(); }
    else if (act === "del") { confirming = id; render(); var y = root.querySelector('[data-act="del-yes"]'); if (y) y.focus(); }
    else if (act === "del-no" || act === "acct-no") { confirming = null; render(); }
    else if (act === "del-yes") removeRow(id, b);
    else if (act === "acct") { confirming = "account"; render(); }
    else if (act === "acct-yes") deleteAccount(b);
    else if (act === "out") { b.disabled = true; A.signOut().then(function () { A.toast("Signed out."); }); }
  });
  root.addEventListener("input", function (e) {
    if (!e.target.classList.contains("pf-confirm-input")) return;
    var yes = root.querySelector('[data-act="acct-yes"]');
    if (yes) yes.disabled = e.target.value.trim().toUpperCase() !== "DELETE";
  });
  root.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && confirming) { confirming = null; render(); }
  });

  var lastUser = null;
  function onChange() {
    var u = A.user(), uid = u && u.id;
    if (uid && uid !== lastUser) { loaded = false; rows = []; load(); }
    if (!uid) { rows = []; loaded = false; confirming = null; }
    lastUser = uid;
    render();
  }
  function start() {
    A = window.BMAuth || null;
    render();
    if (A && A.enabled) { document.addEventListener("bm:auth-change", onChange); onChange(); }
  }
  if (window.BMAuth) start(); else document.addEventListener("bm:auth-ready", start, { once: true });
})();

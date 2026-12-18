// A9a: where members find Progress photos and Measurements (the profile and Settings > Your data).
// Three directions are prototyped here for Tony to choose from; /profile/?a9a=1|2|3 switches between them.
// Once one is picked: set PICK to it, delete the other two from DIRS (and their CSS blocks in members.css, marked A9a-n),
// and drop the ?a9a= reading. profile.js only asks this module for HTML at named places; it never knows the direction.
//   1  "Your body" list: two rows at the end of the profile, the same rows as Your stats
//   2  Check-in keys: two pressable keys right under the weight card, beside the day's weigh-in
//   3  Body glance: a two-column card between Your stats and Current goals, showing where each one stands
// Settings > Your data gets the same two rows in every direction (a settings list is a list of rows).
// Shown only when photos and measurements are switched on for this host (A.photos from F1; until then the test site).
(function () {
  var PICK = "1";                                          // the default direction when no ?a9a= is given
  var q = new URLSearchParams(location.search).get("a9a");
  var DIR = /^[123]$/.test(q || "") ? q : PICK;

  // 12 x 12 pixel glyphs drawn at 24px, the same family as the Your stats icons (profile.js STAT_IC)
  var CAMERA = "M3 2h4v1h-4zM1 3h10v1h-10zM0 4h4v1h-4zM8 4h4v1h-4zM0 5h3v1h-3zM4 5h4v1h-4zM9 5h3v1h-3zM0 6h3v1h-3zM4 6h4v1h-4zM9 6h3v1h-3zM0 7h3v1h-3zM4 7h4v1h-4zM9 7h3v1h-3zM0 8h4v1h-4zM8 8h4v1h-4zM0 9h12v1h-12zM1 10h10v1h-10z";
  var RULER = "M0 3h12v1h-12zM0 4h3v1h-3zM4 4h2v1h-2zM7 4h2v1h-2zM10 4h2v1h-2zM0 5h3v1h-3zM4 5h2v1h-2zM7 5h2v1h-2zM10 5h2v1h-2zM0 6h6v1h-6zM7 6h5v1h-5zM0 7h12v1h-12zM0 8h12v1h-12zM0 9h12v1h-12z";
  function glyph(d, cls) { return '<svg class="pf-sic' + (cls ? " " + cls : "") + '" viewBox="0 0 12 12" width="24" height="24" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="' + d + '"/></svg>'; }
  function chev() { return (window.BMMembers && window.BMMembers.ICON.chev) || ""; }
  function on(A) { return !!A && (A.photos === true || (A.photos === undefined && !!A.staging)); }

  // ---------- 1: "Your body" list ----------
  var D1 = {
    at: { goals: function () {
      return '<section class="a9a-1" data-a9a="1" aria-labelledby="a9a-h"><div class="mb-sechead"><h2 class="mb-sec" id="a9a-h">Your body</h2></div>' +
        '<div class="mb-list pf-statlist">' +
        '<a class="mb-row" href="/progress-photos/">' + glyph(CAMERA) + '<span class="mb-rl">Progress photos</span>' + chev() + "</a>" +
        '<button type="button" class="mb-row" data-act="measure">' + glyph(RULER) + '<span class="mb-rl">Measurements</span>' + chev() + "</button>" +
        "</div></section>";
    } }
  };

  // ---------- 2: check-in keys under the weight card ----------
  // Photos and measurements sit beside the day's weigh-in as two pressable keys: the profile's daily check-in, in one place.
  var D2 = {
    at: { weight: function () {
      return '<div class="a9a-2" data-a9a="2" role="group" aria-label="Your body">' +
        '<a class="mb-btn mb-ghost" href="/progress-photos/">' + glyph(CAMERA) + "<span>Photos</span></a>" +
        '<button type="button" class="mb-btn mb-ghost" data-act="measure">' + glyph(RULER) + "<span>Measure</span></button></div>";
    } }
  };

  // ---------- 3: body glance ----------
  // A two-column card in the Current goals language, between Your stats and Current goals: each side shows where it
  // stands (the last photo date, the latest waist) and opens it. It reads small queries of its own after the profile is
  // drawn; until they answer the columns hold their size, and a failed read says so (the tap still opens the tool).
  var KIND = { waist: "Waist", hips: "Hips", chest: "Chest", arm: "Upper arm", thigh: "Thigh" };
  // each side has its own state (idle | loading | ready | error), so one failed read never blanks the other; a re-read
  // keeps the values on screen until the new ones arrive
  var glance = { uid: null, photos: { state: "idle" }, ms: { state: "idle" } };
  function dayOf(iso) { var P = window.BMProfile; return P.day(new Date(iso + "T12:00:00")); }
  function fmt(v) { var n = +v; return window.BMProfile.fmtNum(n, Math.abs(n * 10 - Math.round(n * 10)) > 1e-9 ? 2 : Math.abs(n - Math.round(n)) > 1e-9 ? 1 : 0); }   // 34.75 stays 34.75 (quarter inches)
  function cols() {
    var ph = glance.photos, ms = glance.ms;
    var p = { key: "Photos", label: "Progress photos" }, m = { key: "Measurements", label: "Measurements" };
    if (ph.data && ph.data.last) { p.value = esc(dayOf(ph.data.last)); p.unit = ph.data.count === 1 ? "1 photo date" : fmt(ph.data.count) + " photo dates"; p.say = "last photos " + dayOf(ph.data.last) + ", " + p.unit; }
    else if (ph.data) { p.add = true; p.unit = "Add your first"; p.say = "none yet, add your first"; }
    else if (ph.state === "error") { p.value = "&ndash;"; p.unit = "Couldn&rsquo;t load"; p.say = "couldn't load, open to try again"; }
    else { p.value = "&nbsp;"; p.unit = "&nbsp;"; }
    if (ms.data && ms.data.kind) {                        // the key stays "Measurements" (the entry's name); the reading names its kind
      var x = ms.data, what = (KIND[x.kind] || x.kind).toLowerCase() + (x.side ? " (" + x.side + ")" : "");
      m.value = esc(fmt(x.value)); m.unit = esc(x.unit + " " + what + " · " + dayOf(x.measured_on)); m.say = "latest " + what + " " + fmt(x.value) + " " + x.unit + ", " + dayOf(x.measured_on);
    }
    else if (ms.data) { m.add = true; m.unit = "Log your first"; m.say = "none yet, log your first"; }
    else if (ms.state === "error") { m.value = "&ndash;"; m.unit = "Couldn&rsquo;t load"; m.say = "couldn't load, open to try again"; }
    else { m.value = "&nbsp;"; m.unit = "&nbsp;"; }
    function col(c, open) {
      var aria = ' aria-label="' + esc(c.label + (c.say ? ": " + c.say : "")) + '"';
      return open.replace("%A", aria) + glyph(c === p ? CAMERA : RULER) + '<span class="pf-gk">' + esc(c.key) + "</span>" +
        (c.add ? '<span class="pf-gv pf-plus" aria-hidden="true">+</span>' : '<span class="pf-gv">' + c.value + "</span>") + '<span class="pf-gu">' + c.unit + "</span>";
    }
    return col(p, '<a class="pf-gcol' + (p.add ? " pf-gset" : "") + '" href="/progress-photos/"%A>') + "</a>" +
      col(m, '<button type="button" class="pf-gcol' + (m.add ? " pf-gset" : "") + '" data-act="measure"%A>') + "</button>";
  }
  function busy() { return !!((glance.photos.state === "loading" && !glance.photos.data) || (glance.ms.state === "loading" && !glance.ms.data)); }
  function esc(s) { return window.BMProfile.esc(String(s)); }
  function fetchGlance(A) {
    var uid = A.user() && A.user().id; if (!uid) return Promise.resolve();
    if (glance.uid !== uid) glance = { uid: uid, photos: { state: "idle" }, ms: { state: "idle" } };   // another account: nothing carried over
    glance.photos.state = glance.ms.state = "loading";
    function side(key, read, shape) {
      return read.then(function (r) {
        var bad = r.filter(function (x) { return x.error; })[0]; if (bad) throw bad.error;
        if (glance.uid === uid) { glance[key] = { state: "ready", data: shape(r) }; }
      }).catch(function () { if (glance.uid === uid) glance[key] = { state: "error", data: glance[key].data }; });
    }
    return A.client().then(function (c) {
      return Promise.all([
        side("photos", Promise.all([c.from("progress_photo_sessions").select("taken_on", { count: "exact" }).order("taken_on", { ascending: false }).limit(1)]), function (r) {
          return { count: r[0].count != null ? r[0].count : (r[0].data || []).length, last: r[0].data && r[0].data[0] ? r[0].data[0].taken_on : null };
        }),
        side("ms", Promise.all([
          c.from("body_measurements").select("kind, value, unit, side, measured_on").eq("kind", "waist").order("measured_on", { ascending: false }).limit(1),
          c.from("body_measurements").select("kind, value, unit, side, measured_on").order("measured_on", { ascending: false }).limit(1)
        ]), function (r) { return (r[0].data && r[0].data[0]) || (r[1].data && r[1].data[0]) || {}; })
      ]);
    }).catch(function () { if (glance.uid === uid) { glance.photos.state = "error"; glance.ms.state = "error"; } });
  }
  function paint(root) {
    var g = root.querySelector(".a9a-3 .pf-goalrow"); if (!g) return;
    g.innerHTML = cols(); g.setAttribute("aria-busy", String(busy()));
  }
  var D3 = {
    at: { stats: function () {
      return '<section class="a9a-3" data-a9a="3" aria-labelledby="a9a-h"><div class="mb-sechead"><h2 class="mb-sec" id="a9a-h">Your body</h2></div>' +
        '<div class="mb-list pf-goalrow" aria-busy="' + busy() + '">' + cols() + "</div></section>";
    } },
    mounted: function (root, ctx) {
      var A = ctx.A, uid = A.user() && A.user().id;
      if (glance.uid !== uid || glance.photos.state === "idle") { fetchGlance(A).then(function () { paint(root); }); paint(root); }
      if (!D3.listening) {                                // a measurement saved in the sheet: read again when it closes
        D3.listening = true;
        document.addEventListener("close", function (e) {
          if (e.target && e.target.classList && e.target.classList.contains("ms-sheet")) fetchGlance(A).then(function () { paint(root); });
        }, true);
      }
    }
  };

  var DIRS = { "1": D1, "2": D2, "3": D3 };
  var D = DIRS[DIR] || D1;

  window.BMBodyEntry = {
    direction: DIR,
    on: on,
    // profile.js calls this after each section of the main view ("weight", "stats", "goals"); "" where nothing goes
    at: function (where, ctx) { return on(ctx.A) && D.at[where] ? D.at[where](ctx) : ""; },
    // after the main view is drawn (a direction that fills itself in later hooks in here)
    mounted: function (root, ctx) { if (on(ctx.A) && D.mounted) D.mounted(root, ctx); },
    // Settings > Your data: the same two rows in every direction
    settingsRows: function (ctx) {
      if (!on(ctx.A)) return "";
      // after "Weight log & export", so the two exports sit together
      return '<button type="button" class="mb-row" data-act="measure" data-view="history" data-a9a-set="1">' + glyph(RULER) + '<span class="mb-rl">Measurements &amp; export</span>' + chev() + "</button>" +
        '<a class="mb-row" href="/progress-photos/" data-a9a-set="1">' + glyph(CAMERA) + '<span class="mb-rl">Progress photos</span>' + chev() + "</a>";
    }
  };
})();

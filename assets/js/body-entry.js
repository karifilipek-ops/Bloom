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
  var TAPE = "M2 2h4v1h-4zM1 3h6v1h-6zM0 4h8v1h-8zM0 5h3v1h-3zM5 5h3v1h-3zM0 6h3v1h-3zM5 6h3v1h-3zM0 7h8v1h-8zM1 8h6v1h-6zM8 8h1v1h-1zM10 8h1v1h-1zM2 9h10v1h-10z";
  function glyph(d, cls) { return '<svg class="pf-sic' + (cls ? " " + cls : "") + '" viewBox="0 0 12 12" width="24" height="24" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="' + d + '"/></svg>'; }
  function chev() { return (window.BMMembers && window.BMMembers.ICON.chev) || ""; }
  function on(A) { return !!A && (A.photos === true || (A.photos === undefined && !!A.staging)); }

  // ---------- 1: "Your body" list ----------
  var D1 = {
    at: { goals: function () {
      return '<section class="a9a-1" data-a9a="1" aria-labelledby="a9a-h"><div class="mb-sechead"><h2 class="mb-sec" id="a9a-h">Your body</h2></div>' +
        '<div class="mb-list pf-statlist">' +
        '<a class="mb-row" href="/progress-photos/">' + glyph(CAMERA) + '<span class="mb-rl">Progress photos</span>' + chev() + "</a>" +
        '<button type="button" class="mb-row" data-act="measure">' + glyph(TAPE) + '<span class="mb-rl">Measurements</span>' + chev() + "</button>" +
        "</div></section>";
    } }
  };

  // ---------- 2: check-in keys under the weight card ----------
  // Photos and measurements sit beside the day's weigh-in as two pressable keys: the profile's daily check-in, in one place.
  var D2 = {
    at: { weight: function () {
      return '<div class="a9a-2" data-a9a="2" role="group" aria-label="Your body">' +
        '<a class="mb-btn mb-ghost" href="/progress-photos/">' + glyph(CAMERA) + "<span>Photos</span></a>" +
        '<button type="button" class="mb-btn mb-ghost" data-act="measure">' + glyph(TAPE) + "<span>Measure</span></button></div>";
    } }
  };

  var DIRS = { "1": D1, "2": D2 };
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
      return '<a class="mb-row" href="/progress-photos/" data-a9a-set="1">' + glyph(CAMERA) + '<span class="mb-rl">Progress photos</span>' + chev() + "</a>" +
        '<button type="button" class="mb-row" data-act="measure" data-view="history" data-a9a-set="1">' + glyph(TAPE) + '<span class="mb-rl">Measurements &amp; export</span>' + chev() + "</button>";
    }
  };
})();

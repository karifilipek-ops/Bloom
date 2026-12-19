// A9a: where members find Progress photos and Measurements (the profile and Settings > Your data).
// Tony picked direction 2 (2026-12-19): check-in keys, two pressable keys right under the weight card, beside the
// day's weigh-in. profile.js only asks this module for HTML at named places; it never knows the layout.
// Settings > Your data gets the same two rows (a settings list is a list of rows).
// Shown only when photos and measurements are switched on for this host (A.photos from F1; until then the test site).
(function () {
  // 12 x 12 pixel glyphs drawn at 24px, the same family as the Your stats icons (profile.js STAT_IC)
  var CAMERA = "M3 2h4v1h-4zM1 3h10v1h-10zM0 4h4v1h-4zM8 4h4v1h-4zM0 5h3v1h-3zM4 5h4v1h-4zM9 5h3v1h-3zM0 6h3v1h-3zM4 6h4v1h-4zM9 6h3v1h-3zM0 7h3v1h-3zM4 7h4v1h-4zM9 7h3v1h-3zM0 8h4v1h-4zM8 8h4v1h-4zM0 9h12v1h-12zM1 10h10v1h-10z";
  var RULER = "M0 3h12v1h-12zM0 4h3v1h-3zM4 4h2v1h-2zM7 4h2v1h-2zM10 4h2v1h-2zM0 5h3v1h-3zM4 5h2v1h-2zM7 5h2v1h-2zM10 5h2v1h-2zM0 6h6v1h-6zM7 6h5v1h-5zM0 7h12v1h-12zM0 8h12v1h-12zM0 9h12v1h-12z";
  function glyph(d, cls) { return '<svg class="pf-sic' + (cls ? " " + cls : "") + '" viewBox="0 0 12 12" width="24" height="24" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="' + d + '"/></svg>'; }
  function chev() { return (window.BMMembers && window.BMMembers.ICON.chev) || ""; }
  function on(A) { return !!A && (A.photos === true || (A.photos === undefined && !!A.staging)); }

  // ---------- check-in keys under the weight card ----------
  // Photos and measurements sit beside the day's weigh-in as two pressable keys: the profile's daily check-in, in one place.
  var D2 = {
    at: { weight: function () {
      return '<div class="a9a-2" data-a9a="2" role="group" aria-label="Your body">' +
        '<a class="mb-btn mb-ghost" href="/progress-photos/">' + glyph(CAMERA) + "<span>Photos</span></a>" +
        '<button type="button" class="mb-btn mb-ghost" data-act="measure">' + glyph(RULER) + "<span>Measure</span></button></div>";
    } }
  };

  var D = D2;

  window.BMBodyEntry = {
    direction: "2",
    on: on,
    // profile.js calls this after each section of the main view ("weight", "stats", "goals"); "" where nothing goes
    at: function (where, ctx) { return on(ctx.A) && D.at[where] ? D.at[where](ctx) : ""; },
    // after the main view is drawn (kept for a layout that fills itself in later; the keys need nothing)
    mounted: function (root, ctx) { if (on(ctx.A) && D.mounted) D.mounted(root, ctx); },
    // Settings > Your data: the same two rows
    settingsRows: function (ctx) {
      if (!on(ctx.A)) return "";
      // after "Weight log & export", so the two exports sit together
      return '<button type="button" class="mb-row" data-act="measure" data-view="history" data-a9a-set="1">' + glyph(RULER) + '<span class="mb-rl">Measurements &amp; export</span>' + chev() + "</button>" +
        '<a class="mb-row" href="/progress-photos/" data-a9a-set="1">' + glyph(CAMERA) + '<span class="mb-rl">Progress photos</span>' + chev() + "</a>";
    }
  };
})();

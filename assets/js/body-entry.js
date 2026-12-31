// A9a: where members find Progress photos and Measurements (the profile and Settings > Your data).
// Tony picked direction 2 (2026-12-19): check-in keys, two pressable keys right under the weight card, beside the
// day's weigh-in. profile.js only asks this module for HTML at named places; it never knows the layout.
// Settings > Your data gets the same two rows (a settings list is a list of rows).
// Shown only when photos and measurements are switched on for this host (A.photos), and not while the test site is
// showing just what the live site shows (layout.js BM_UNLAUNCHED).
(function () {
  // the tool icon family (assets/icons; P12), drawn inline by BMMembers.lic: a camera, and the tape-measure ruler
  // (muscle.svg, the Body Measurements icon). 26 px in a settings row, as beside them; 24 px on the keys, as before.
  function glyph(name, size) { return window.BMMembers && window.BMMembers.lic ? window.BMMembers.lic(name, size || 26) : ""; }
  function chev() { return (window.BMMembers && window.BMMembers.ICON.chev) || ""; }
  function on(A) { return !!A && window.BM_UNLAUNCHED !== false && (A.photos === true || (A.photos === undefined && !!A.staging)); }

  // ---------- check-in keys under the weight card ----------
  // Photos and measurements sit beside the day's weigh-in as two pressable keys: the profile's daily check-in, in one place.
  var D2 = {
    at: { weight: function () {
      return '<div class="a9a-2" data-a9a="2" role="group" aria-label="Your body">' +
        '<a class="mb-btn mb-ghost" href="/progress-photos/">' + glyph("camera", 24) + "<span>Photos</span></a>" +
        '<button type="button" class="mb-btn mb-ghost" data-act="measure">' + glyph("muscle", 24) + "<span>Measure</span></button></div>";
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
      return '<button type="button" class="mb-row" data-act="measure" data-view="history" data-a9a-set="1">' + glyph("muscle") + '<span class="mb-rl">Measurements &amp; export</span>' + chev() + "</button>" +
        '<a class="mb-row" href="/progress-photos/" data-a9a-set="1">' + glyph("camera") + '<span class="mb-rl">Progress photos</span>' + chev() + "</a>";
    }
  };
})();

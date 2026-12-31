// Members area (private beta): the shell shared by Profile, Weight and (allowlisted Habits testers only) Habits.
//   BMMembers.shell(A, { tab, back })  compact header (wordmark + settings, back on inner screens) and the tab bar
//   BMMembers.sheet(html, opts)        a bottom sheet (opens in 340 ms, closes in 240 ms)
//   BMMembers.logWeight(opts)          the one weigh-in sheet used by Profile and Weight (BMWeightStore)
//   BMMembers.weightRuler(input, opts) the slider in it, for any weight that is logged (needs haptics.js and weigh-ruler.js)
//   BMMembers.habitsAllowed(A)         true when the database's Habits mode lets this account in (habit_me.access)
// Nothing here runs for signed-out visitors or with the accounts switch off: pages call shell() once signed in.
(function () {
  // loaded early (the member pages link it before their own scripts; home and the calculators get it from layout.js,
  // before the first frame when the browser holds a sign-in), so the profile helpers are looked up when used, not now
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var reduced = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);

  // pixel icons (8x8 art, drawn with crisp edges)
  function px(d, size) { return '<svg viewBox="0 0 8 8" width="' + (size || 24) + '" height="' + (size || 24) + '" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="' + d + '"/></svg>'; }
  var ICON = {
    profile: px("M3 0h2v1h1v2h-1v1h-2v-1h-1v-2h1zM3 1v2h2v-2zM1 5h6v1h1v2h-8v-2h1zM2 6v1h4v-1z"),
    calc: px("M1 0h6v8h-6zM2 1v2h4v-2zM2 4v1h1v-1zM4 4v1h1v-1zM5 4v1h1v-1zM2 6v1h1v-1zM4 6v1h1v-1zM5 6v1h1v-1z"),
    back: '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M20 12H5M11 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="square"/></svg>',
    close: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" fill="none" stroke="currentColor" stroke-width="2.4"/></svg>',
    chev: '<svg class="mb-chev" viewBox="0 0 12 18" aria-hidden="true"><path d="M3 2l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.4"/></svg>',
    tick: '<svg class="mb-tick" viewBox="0 0 26 26" aria-hidden="true"><circle cx="13" cy="13" r="13" fill="#6e5eae"/><path d="M7.5 13.5l4 4 7-8" fill="none" stroke="#fff" stroke-width="2.6"/></svg>'
  };

  // Tab bar glyphs: the tool icon family (assets/icons/*.svg: rounded line icons on a 992-unit box, an 80-unit stroke
  // with round caps and joins, art centred in the box). Weight and Habits are the tool set's weight.svg and habit.svg,
  // path for path (tests/members-tabs.browser.js checks they still match the files); Profile and Calculators are drawn
  // in the same family on the same box. Coloured by the tab (currentColor): Dusk Ink, like every tool icon.
  function tline(inner) { return '<svg class="mb-tic" viewBox="0 0 992 992" aria-hidden="true">' + inner + "</svg>"; }
  function ttrace(dd) { return tline('<path fill="currentColor" transform="translate(0,992) scale(1,-1)" d="' + dd + '"/>'); }
  var STROKE = ' fill="none" stroke="currentColor" stroke-width="80" stroke-linecap="round" stroke-linejoin="round"';
  var TAB = {
    profile: tline('<g' + STROKE + '><circle cx="496" cy="284" r="180"/><path d="M826 888v-80a180 180 0 0 0-180-180H346a180 180 0 0 0-180 180v80"/></g>'),
    weight: ttrace("M251 924 c-19 -1 -36 -3 -47 -7 -2 0 -5 -1 -6 -1 -1 0 -4 -1 -6 -2 -4 -2 -9 -4 -14 -5 -6 -2 -15 -6 -28 -15 -7 -4 -14 -8 -15 -9 -7 -4 -29 -27 -34 -36 -1 -2 -3 -4 -4 -5 -2 -3 -6 -10 -11 -18 -1 -3 -2 -6 -3 -7 0 -1 -2 -4 -3 -7 -1 -4 -3 -10 -4 -13 -2 -4 -3 -10 -4 -13 -1 -5 -2 -13 -5 -27 -3 -14 -3 -46 -3 -274 1 -258 0 -241 5 -265 1 -4 2 -10 3 -14 1 -4 2 -8 3 -9 0 -2 1 -3 1 -4 0 -2 1 -4 2 -6 1 -2 2 -5 2 -6 0 -3 11 -24 20 -36 1 -2 3 -6 4 -7 1 -2 7 -9 12 -15 10 -10 15 -14 25 -20 3 -1 6 -3 7 -5 1 -1 3 -2 3 -2 1 0 4 -2 7 -4 5 -3 23 -11 26 -11 1 0 4 -1 7 -2 8 -4 22 -7 42 -10 18 -3 52 -3 262 -3 219 0 248 0 265 4 2 0 8 2 13 2 10 2 16 4 21 6 2 1 5 2 6 2 1 0 3 1 4 2 1 0 3 1 5 1 2 0 20 8 23 11 2 2 7 5 18 12 6 3 30 26 30 28 0 1 1 3 3 5 2 3 4 6 5 7 1 1 2 4 4 6 1 2 3 6 5 9 2 3 4 6 4 7 0 1 1 3 2 4 1 0 2 2 2 4 0 1 1 3 1 5 4 6 8 23 10 34 0 4 1 8 2 10 2 4 3 13 4 26 2 16 2 454 1 476 -1 17 -4 37 -6 46 0 2 -1 6 -2 9 -4 21 -10 37 -19 50 -2 3 -4 7 -4 7 0 0 -2 3 -4 6 -2 3 -4 7 -5 8 -4 9 -27 30 -38 36 -2 1 -4 3 -5 4 -1 1 -3 2 -4 3 -2 0 -6 3 -8 5 -3 1 -6 3 -7 3 -1 0 -3 1 -5 2 -1 1 -3 2 -5 2 -1 0 -2 0 -2 1 -1 0 -3 1 -6 2 -3 1 -7 2 -8 3 -2 1 -4 2 -6 2 -1 0 -5 1 -8 2 -3 0 -8 2 -12 2 -4 1 -7 2 -9 2 -5 3 -36 3 -261 4 -175 0 -234 -1 -248 -2z m480 -79 c10 -1 20 -2 21 -3 1 0 4 -1 8 -1 4 -1 9 -2 13 -4 3 -2 7 -3 8 -3 1 0 6 -2 11 -5 5 -4 9 -6 10 -6 2 0 13 -12 16 -16 1 -3 3 -6 5 -7 2 -4 10 -19 11 -24 2 -10 4 -15 4 -16 1 -2 4 -22 5 -33 0 -5 1 -109 1 -230 0 -227 0 -240 -4 -255 -2 -8 -3 -13 -4 -19 -1 -3 -1 -6 -2 -6 0 -1 -1 -4 -2 -7 -1 -2 -3 -8 -5 -11 -3 -4 -5 -8 -6 -10 -3 -5 -13 -15 -20 -19 -7 -5 -26 -15 -28 -15 -1 0 -3 -1 -5 -1 -1 -1 -4 -2 -6 -2 -2 0 -5 -1 -7 -1 -9 -4 -17 -4 -247 -5 -229 0 -257 0 -271 4 -4 0 -9 1 -11 1 -5 1 -21 7 -27 10 -19 10 -23 14 -31 26 -7 9 -15 25 -16 30 -8 38 -7 7 -7 282 0 192 0 245 1 248 0 2 2 7 2 12 3 15 7 27 14 37 2 4 5 9 6 10 6 12 37 30 59 35 3 0 9 1 12 2 11 2 40 3 252 3 179 0 225 0 240 -1z M465 751 c-1 0 -10 -2 -20 -3 -10 -1 -19 -3 -20 -3 -1 -1 -3 -1 -5 -1 -1 0 -4 -1 -6 -2 -4 -1 -9 -2 -19 -5 -2 -1 -6 -2 -9 -3 -2 -1 -4 -2 -5 -2 -1 0 -6 -2 -10 -4 -4 -2 -8 -4 -9 -4 -2 0 -27 -12 -37 -18 -4 -2 -10 -6 -13 -7 -3 -2 -6 -4 -8 -5 -1 -1 -2 -2 -3 -2 -1 0 -8 -4 -21 -14 -3 -2 -10 -7 -16 -11 -14 -10 -14 -11 -18 -17 -2 -3 -5 -6 -5 -8 -2 -2 -4 -11 -4 -16 0 -5 3 -16 5 -18 1 -2 3 -4 4 -7 5 -7 14 -12 24 -14 7 -1 10 -1 12 0 2 0 4 1 6 1 1 0 6 2 10 5 18 12 25 17 33 23 5 4 11 8 13 9 3 1 8 4 11 6 4 2 7 5 9 5 1 1 4 2 5 3 2 2 5 4 8 4 2 1 7 3 11 5 4 2 9 4 9 4 1 0 5 2 10 4 4 2 8 4 10 4 1 0 4 1 6 1 14 5 19 6 25 6 3 1 10 2 16 3 19 4 65 2 68 -3 1 -1 1 -3 -1 -6 -2 -2 -3 -5 -3 -6 0 -1 0 -2 -1 -3 -1 0 -2 -3 -4 -6 -1 -4 -3 -7 -4 -7 0 -1 -1 -2 -1 -3 0 -2 0 -3 -1 -4 -1 0 -2 -3 -4 -6 -2 -4 -3 -7 -4 -7 -1 -1 -1 -2 -1 -3 0 -2 0 -3 -1 -4 -1 0 -2 -3 -4 -6 -1 -4 -3 -7 -4 -7 0 -1 -1 -2 -1 -3 0 -2 0 -3 -1 -4 -1 0 -2 -3 -4 -6 -2 -4 -3 -7 -4 -7 -1 -1 -1 -2 -1 -3 0 -2 0 -3 -1 -4 -1 0 -2 -3 -4 -6 -1 -4 -3 -7 -4 -7 0 -1 -1 -2 -1 -3 0 -2 0 -3 -1 -4 -1 0 -2 -3 -4 -6 -2 -4 -3 -7 -4 -7 -1 -1 -1 -2 -1 -3 0 -2 0 -3 -1 -4 -1 0 -2 -3 -4 -6 -1 -4 -3 -7 -4 -7 0 -1 -1 -2 -1 -3 0 -2 -1 -3 -2 -4 0 -2 -1 -3 -1 -5 0 -1 -1 -4 -1 -6 -3 -12 5 -30 18 -38 12 -8 30 -9 41 -1 1 1 4 3 6 4 4 2 8 9 16 26 3 6 7 14 9 18 2 3 7 12 10 20 4 7 8 16 10 20 2 3 7 12 10 20 4 7 8 16 10 20 2 3 7 13 11 20 13 27 15 31 16 32 2 0 10 -3 12 -6 1 -1 5 -4 9 -6 4 -2 8 -4 9 -5 1 0 2 -1 3 -1 1 0 8 -4 15 -10 3 -3 7 -6 9 -7 6 -4 11 -7 15 -11 8 -5 13 -8 15 -8 2 0 5 -1 7 -1 7 -2 19 1 27 7 7 4 16 16 16 21 0 1 1 4 1 6 3 11 -4 28 -16 38 -3 2 -7 5 -9 7 -2 2 -5 3 -6 3 0 0 -3 2 -7 5 -3 4 -6 6 -7 6 0 0 -3 2 -5 4 -4 3 -11 7 -21 12 -2 1 -4 3 -5 4 -1 0 -5 3 -8 5 -4 2 -8 4 -9 4 -1 1 -9 5 -17 9 -9 4 -18 8 -19 9 -2 0 -4 1 -5 1 -1 0 -4 1 -7 3 -6 3 -18 7 -35 11 -10 3 -21 5 -37 7 -5 1 -12 1 -15 2 -9 1 -53 1 -56 0z"),
    habits: ttrace("M464 922 c-26 -3 -31 -3 -35 -5 -3 0 -8 -1 -11 -1 -4 0 -8 -1 -9 -2 -2 0 -4 -1 -6 -1 -1 0 -4 -1 -6 -1 -6 -2 -10 -3 -24 -7 -6 -1 -13 -3 -14 -4 -2 0 -4 -1 -5 -1 -1 0 -4 -1 -7 -2 -2 -2 -5 -3 -6 -3 -1 0 -4 -1 -7 -3 -9 -4 -20 -9 -22 -9 0 0 -4 -2 -7 -3 -4 -2 -10 -6 -13 -7 -4 -2 -8 -5 -10 -6 -1 -1 -5 -3 -8 -5 -4 -2 -9 -5 -11 -7 -15 -9 -23 -15 -31 -21 -4 -4 -11 -9 -15 -12 -7 -5 -20 -17 -28 -25 -4 -4 -5 -6 -13 -15 -2 -3 -8 -9 -12 -13 -4 -4 -7 -8 -7 -9 0 0 -2 -3 -4 -6 -3 -3 -5 -5 -5 -6 0 -1 -2 -3 -4 -6 -3 -3 -6 -7 -7 -10 -2 -2 -4 -6 -6 -8 -1 -2 -3 -5 -4 -7 -1 -3 -3 -5 -4 -6 -1 -1 -2 -3 -2 -3 0 -1 -1 -3 -2 -4 -1 -1 -2 -3 -2 -4 0 -1 -1 -3 -2 -3 -1 -1 -2 -3 -2 -4 0 -1 -1 -3 -2 -5 -5 -10 -15 -31 -15 -33 0 -1 -1 -4 -3 -8 -2 -3 -3 -6 -3 -7 0 0 -1 -4 -3 -8 -2 -3 -3 -8 -4 -10 0 -3 -1 -5 -1 -5 -2 -3 -7 -24 -9 -41 -1 -4 -2 -11 -3 -14 -1 -4 -2 -12 -3 -18 -1 -6 -2 -12 -2 -13 -1 -4 -1 -63 0 -74 1 -11 3 -22 4 -28 1 -3 1 -9 2 -13 1 -4 2 -10 2 -12 1 -3 3 -10 4 -15 3 -14 4 -18 6 -22 0 -2 1 -4 1 -5 0 -2 1 -4 2 -5 1 -2 2 -5 2 -6 0 -1 1 -4 2 -6 1 -2 2 -4 2 -5 0 -1 2 -5 4 -10 2 -4 4 -8 4 -9 0 -3 19 -41 23 -45 0 -1 1 -2 1 -3 0 0 1 -3 3 -5 2 -3 6 -8 9 -13 8 -12 25 -35 33 -43 3 -4 8 -9 11 -13 2 -3 6 -7 8 -9 2 -1 10 -8 17 -15 7 -7 16 -15 19 -17 4 -3 14 -10 21 -15 1 -2 3 -3 4 -3 1 0 3 -1 5 -3 1 -2 4 -4 6 -5 4 -2 9 -5 13 -8 8 -6 48 -26 51 -26 1 0 4 -1 7 -3 6 -3 16 -6 27 -10 4 -1 8 -2 9 -3 1 0 4 -1 7 -2 4 0 7 -2 9 -3 1 0 3 -1 5 -1 1 0 5 -1 8 -2 4 -1 9 -2 12 -3 4 0 7 -1 8 -1 2 -1 7 -1 13 -2 5 0 14 -2 20 -2 13 -2 76 -3 85 -1 3 1 12 2 19 2 8 1 17 3 20 3 3 1 8 2 11 3 4 0 7 1 9 2 1 0 4 1 6 1 1 0 3 1 5 1 1 1 2 2 3 2 1 0 5 1 8 2 4 1 11 3 16 5 4 1 10 3 12 4 2 1 5 2 7 2 1 1 5 2 8 4 3 2 6 3 8 4 4 1 24 10 28 13 3 1 6 3 7 4 1 0 3 1 4 2 1 0 2 1 3 1 1 1 4 2 6 4 2 2 7 4 10 6 2 2 7 5 11 8 3 2 7 5 9 6 4 2 14 10 30 23 10 8 44 42 44 44 0 0 4 5 9 10 4 5 8 10 8 10 0 1 1 3 2 4 1 1 3 4 5 6 4 7 9 14 12 17 2 2 4 6 6 10 2 4 4 8 5 9 3 3 22 41 22 44 0 0 2 4 4 9 2 4 4 9 5 11 1 3 1 5 2 7 0 1 1 3 2 6 0 2 3 9 5 16 3 7 6 17 7 21 0 4 2 10 2 14 3 11 4 17 7 43 2 18 3 47 2 64 -1 21 -5 51 -6 54 -1 2 -1 4 -1 6 0 3 -10 17 -14 19 -2 0 -4 2 -5 3 -5 4 -18 7 -25 5 -2 -1 -6 -2 -8 -2 -1 -1 -3 -2 -4 -3 -1 0 -3 -2 -5 -3 -3 -1 -6 -5 -9 -9 -9 -12 -9 -16 -4 -61 3 -30 0 -78 -9 -114 -3 -11 -4 -13 -7 -21 -2 -5 -3 -9 -3 -10 0 -2 0 -3 -1 -4 0 0 -2 -4 -4 -8 -1 -5 -5 -14 -9 -21 -8 -17 -12 -23 -13 -27 -1 -2 -3 -5 -5 -7 -2 -2 -3 -4 -3 -5 0 0 -2 -3 -3 -5 -2 -2 -4 -4 -4 -5 0 -1 -8 -12 -15 -20 -4 -4 -8 -10 -10 -12 -3 -5 -35 -37 -37 -37 0 0 -6 -4 -12 -9 -7 -6 -13 -10 -15 -11 -1 -1 -8 -5 -14 -9 -6 -5 -12 -8 -12 -8 -1 0 -15 -7 -27 -13 -4 -2 -8 -4 -9 -4 -1 0 -5 -2 -9 -3 -4 -2 -8 -4 -9 -4 -1 0 -14 -4 -22 -7 -9 -3 -16 -5 -18 -5 -2 0 -5 -1 -7 -1 -2 -1 -9 -2 -14 -3 -6 -1 -12 -2 -14 -2 -3 -1 -19 -1 -36 -2 -39 0 -55 1 -87 8 -11 3 -18 5 -23 7 -2 1 -4 2 -5 2 -3 0 -30 10 -35 13 -1 0 -9 4 -18 9 -9 4 -17 9 -19 10 -2 2 -4 3 -4 3 -1 0 -3 1 -5 3 -4 3 -14 9 -15 9 0 0 -2 1 -3 3 -1 1 -5 4 -7 5 -7 5 -16 13 -25 22 -4 5 -9 9 -10 10 -2 0 -5 4 -8 7 -3 4 -8 10 -12 14 -4 4 -8 9 -9 10 0 2 -3 6 -6 9 -4 7 -12 18 -18 28 -5 7 -17 33 -20 40 -1 3 -3 8 -4 10 -2 3 -3 6 -4 8 0 1 -1 4 -1 6 -3 6 -7 20 -8 25 0 2 -1 6 -2 9 -2 8 -3 14 -5 25 0 6 -2 12 -2 13 -2 5 -3 65 -1 76 1 5 3 13 3 17 1 4 1 10 2 12 1 2 2 8 2 12 3 14 5 20 6 23 1 2 2 4 2 5 0 1 1 5 3 9 1 3 2 8 3 10 0 1 2 5 4 8 2 4 3 7 3 8 0 3 15 32 18 37 2 2 4 5 4 6 1 1 2 3 3 5 2 3 7 10 10 15 1 2 3 5 5 6 1 1 4 5 6 8 19 26 61 64 89 80 4 2 9 5 11 7 2 1 7 4 12 6 4 3 12 6 18 9 18 9 35 15 48 18 6 1 13 3 18 5 2 1 8 2 12 2 3 1 9 2 13 2 31 7 90 6 125 -3 2 0 6 -1 9 -2 6 -1 22 -6 28 -8 26 -7 50 6 55 32 1 5 1 8 0 11 0 2 -1 5 -1 7 0 2 -1 4 -2 6 -2 1 -4 4 -5 6 -3 5 -14 12 -22 15 -6 2 -10 3 -28 8 -3 0 -9 2 -13 3 -4 0 -13 2 -19 4 -23 4 -79 7 -103 5z M871 902 c-2 -1 -5 -2 -6 -2 -5 0 -20 -12 -25 -21 -2 -2 -6 -7 -9 -11 -6 -7 -13 -14 -18 -22 -2 -2 -6 -7 -8 -10 -3 -3 -7 -8 -9 -10 -2 -2 -6 -8 -9 -12 -4 -4 -8 -9 -10 -11 -5 -7 -15 -19 -20 -25 -3 -3 -5 -6 -5 -6 0 -1 -3 -4 -6 -7 -3 -4 -8 -9 -10 -12 -2 -4 -7 -9 -10 -13 -3 -3 -6 -7 -6 -7 0 -1 -3 -4 -7 -9 -4 -4 -8 -8 -9 -10 -1 -1 -4 -5 -7 -8 -3 -4 -5 -7 -5 -7 0 -1 -3 -5 -7 -10 -4 -4 -8 -9 -9 -10 -1 -2 -5 -6 -8 -9 -3 -4 -7 -8 -8 -11 -2 -2 -6 -7 -9 -11 -6 -7 -13 -14 -18 -22 -2 -2 -6 -7 -8 -10 -3 -3 -7 -8 -9 -10 -2 -2 -6 -8 -9 -12 -4 -4 -8 -9 -10 -11 -5 -7 -15 -19 -20 -25 -3 -3 -5 -6 -5 -6 0 -1 -3 -4 -6 -7 -3 -4 -8 -9 -10 -12 -2 -4 -7 -9 -10 -13 -3 -3 -6 -7 -6 -7 0 -1 -3 -4 -7 -9 -4 -4 -8 -8 -9 -10 -1 -1 -4 -5 -7 -8 -3 -4 -5 -7 -5 -7 0 -1 -3 -5 -8 -10 -4 -5 -9 -11 -12 -14 -8 -11 1 -17 -79 63 -78 78 -78 77 -94 81 -5 1 -4 1 -20 -3 -2 -1 -3 -1 -3 -2 0 0 -2 -2 -5 -3 -16 -10 -20 -34 -10 -52 5 -9 181 -184 188 -188 7 -3 15 -5 20 -4 9 1 17 2 19 4 3 2 14 13 21 21 8 10 16 21 21 27 3 3 7 8 9 11 13 15 17 20 21 24 2 3 4 5 4 6 0 1 3 4 6 7 3 4 8 9 10 13 2 3 7 8 10 12 3 3 6 7 6 7 0 1 3 4 7 9 4 4 8 8 9 10 1 1 4 5 7 8 3 4 5 7 5 7 0 1 3 5 7 10 4 4 8 9 9 10 1 2 5 6 8 9 3 4 7 8 8 11 2 2 6 7 9 11 6 7 13 14 18 22 2 2 6 7 8 10 3 3 7 8 9 10 2 2 6 8 9 12 4 4 8 9 10 11 5 7 15 19 20 25 3 3 5 6 5 6 0 1 3 4 6 7 3 4 8 9 10 13 2 3 7 8 10 12 3 3 6 7 6 7 0 1 3 4 7 9 4 4 8 8 9 10 1 1 4 5 7 8 3 4 5 7 5 7 0 1 3 5 7 10 4 4 8 9 9 10 1 2 5 6 8 9 3 4 7 8 8 11 2 2 6 7 9 11 6 7 13 14 18 22 2 2 6 7 8 10 3 3 7 8 9 10 2 2 5 6 6 8 8 8 13 25 11 34 0 2 -1 5 -1 7 0 2 -1 4 -2 6 -2 1 -4 4 -5 6 -7 11 -28 19 -38 15z"),
    calc: tline('<g' + STROKE + '><rect x="182" y="104" width="628" height="784" rx="110"/><path d="M339 268h314M339 480h.01M496 480h.01M339 690h.01M496 690h.01M653 480v210"/></g>')
  };
  // A tab's glyph at another size, as an inline tool icon: home's My tools rows draw Weight and Habits this way, from the
  // art already here, so home needs no line-icons.js (data-ic names the assets/icons file: weight.svg, habit.svg).
  function tic(tab, size) {
    return TAB[tab].replace('class="mb-tic"', 'class="mb-lic" data-ic="' + (tab === "habits" ? "habit" : tab) + '" width="' + size + '" height="' + size + '" focusable="false"');
  }

  // The tool icon family inline (P12): lic(name, size, cls) draws assets/icons/<name>.svg as an <svg> coloured by
  // currentColor, so an icon can follow its row's state; decorative (aria-hidden), sized by its 992-unit box like every
  // tool icon. The art comes from assets/js/line-icons.js (window.BMLineIcons, generated from the files by
  // tools/build-line-icons.mjs; pages that draw row icons link it before this file) or, for the icons the shared header
  // needs on every page, from LIC_EMBED (the same generator keeps it in step; tests/icons.test.js checks both).
  // An unknown name draws an empty box of the same size, so a row stays aligned.
  var LIC_EMBED = /* line-icons:embed */{"gear":"<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"80\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M402.1 251.4L418.4 159.8A345 345 0 0 1 573.6 159.8L589.9 251.4A262 262 0 0 1 660.9 292.4L748.3 260.7A345 345 0 0 1 825.9 395.1L754.8 455A262 262 0 0 1 754.8 537L825.9 596.9A345 345 0 0 1 748.3 731.3L660.9 699.6A262 262 0 0 1 589.9 740.6L573.6 832.2A345 345 0 0 1 418.4 832.2L402.1 740.6A262 262 0 0 1 331.1 699.6L243.7 731.3A345 345 0 0 1 166.1 596.9L237.2 537A262 262 0 0 1 237.2 455L166.1 395.1A345 345 0 0 1 243.7 260.7L331.1 292.4A262 262 0 0 1 402.1 251.4Z\"/><circle cx=\"496\" cy=\"496\" r=\"100\"/></g>","calendar":"<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"80\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"176\" y=\"226\" width=\"640\" height=\"620\" rx=\"100\"/><path d=\"M176 426h640M356 146v160M636 146v160\"/></g>"}/* /line-icons:embed */;
  function lic(name, size, cls) {
    var art = (window.BMLineIcons && window.BMLineIcons[name]) || LIC_EMBED[name] || "", s = size || 24;
    return '<svg class="mb-lic' + (cls ? " " + cls : "") + '" data-ic="' + esc(name) + '" viewBox="0 0 992 992" width="' + s + '" height="' + s + '" aria-hidden="true" focusable="false">' + art + "</svg>";
  }

  // ---------- header + tab bar ----------
  // The member chrome (wordmark, settings, tab bar) is the same element on every member screen and is there from the
  // first frame: layout.js marks the page (html.mb-pre) when this tab was just on a member screen, early() draws the
  // tab bar and, on Habits, the same header as the other tabs. shell() confirms it once sign-in is known; unshell()
  // takes it all back (signed out, another person, accounts off).
  var SHELL = "bm.mbShell";
  function tabFor(p) {
    p = p || location.pathname;
    return /^\/(profile|progress-photos)\//.test(p) ? "profile" : /^\/trending-weight-tracker\//.test(p) ? "weight" : /^\/habits\//.test(p) ? "habits" : p === "/" ? "calc" : null;
  }
  var LOGO = '<svg width="21" height="21" viewBox="0 0 7 7" shape-rendering="crispEdges" aria-hidden="true"><path fill="#6e5eae" d="M3 0h1v1h-1zM0 3h1v1h-1zM6 3h1v1h-1zM3 6h1v1h-1z"/>' +
    '<path fill="#b9abf1" d="M3 1h1v1h-1zM2 2h1v1h-1zM3 2h1v1h-1zM4 2h1v1h-1zM1 3h1v1h-1zM2 3h1v1h-1zM4 3h1v1h-1zM5 3h1v1h-1zM2 4h1v1h-1zM3 4h1v1h-1zM4 4h1v1h-1zM3 5h1v1h-1z"/><path fill="#ffffff" d="M3 3h1v1h-1z"/></svg>';
  // Markup set through a <template> (the same nodes as el.innerHTML = h): in Chrome 153, innerHTML on a header, nav,
  // section or main, or markup with SVG in it, ended the page's #sky-ready first-frame hold. Used by early()'s path.
  function setHTML(el, h) { var t = document.createElement("template"); t.innerHTML = h; el.textContent = ""; el.appendChild(t.content); }
  function header() {
    var head = document.querySelector(".site-header");
    if (!head && document.querySelector(".hb-top")) {     // Habits draws its own app header: members get the shared one
      head = document.createElement("header"); head.className = "site-header mb-header";
      setHTML(head, '<a class="brand-mark" href="/">' + LOGO + '<span>bodymath<span class="io">.io</span></span></a><span class="mb-testchip" hidden>Test</span>');   // shown by shell() on the test site only
      document.body.insertBefore(head, document.body.firstChild);
    }
    if (head && !head.querySelector(".mb-gear")) {
      var g = document.createElement("a"); g.className = "mb-hbtn mb-gear"; g.href = "/profile/?view=settings"; g.setAttribute("aria-label", "Settings"); setHTML(g, lic("gear", 24));   // the tool icon family's gear (P12), 24 px in the 48 px button
      head.appendChild(g);
    }
    return head;
  }
  // whose sign-in this browser holds right now, read straight from the sign-in library's storage (before it loads)
  function sessionUid() {
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && /^sb-[a-z0-9-]+-auth-token$/.test(k)) { var v = JSON.parse(localStorage.getItem(k) || "null"); var u = v && (v.user || (v.currentSession && v.currentSession.user)); if (u && u.id) return u.id; }
      }
    } catch (e) {}
    return null;
  }
  function early() {
    var de = document.documentElement, s = null;
    try { s = JSON.parse(sessionStorage.getItem(SHELL) || "null"); } catch (e) {}
    if (!s || !s.uid) return;
    // signed out, or someone else signed in (another tab, an expired session): nothing of the last person shows
    if (sessionUid() !== s.uid) { forget(); de.classList.remove("mb-on", "mb-pre"); return; }
    if (!de.classList.contains("mb-pre") && !de.classList.contains("mb-on")) {
      // pages that load this before layout.js (Habits, the directory) decide here, the same way layout.js does
      var on = window.BM_ACCOUNTS_ON, p = location.pathname;
      if (on === undefined) on = !/^((www\.)?bodymath\.io|trainbloom-calculators\.vercel\.app)$/.test(location.hostname);
      if (!on || !(p === "/" || /^\/(profile|trending-weight-tracker|progress-photos|habits)\//.test(p)) || /^\/habits\/demo\//.test(p)) return;
      de.classList.add("mb-on", "mb-pre");
    }
    if (!de.classList.contains("mb-pre")) return;
    // the page doesn't hide itself for the public fade-in: the member chrome and last view are already there
    if (de.classList.contains("loading") && window.bloomShow) window.bloomShow();
    header();
    // the screen's content is its own layer in the page transition from the first frame (otherwise it sits under the
    // sky's layer until the transition is over); the same name the site's other scripts give it
    var mm = document.querySelector("main") || rootEl();
    if (mm && !mm.style.viewTransitionName) { mm.style.viewTransitionName = "page-" + (location.pathname.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "home"); mm.style.viewTransitionClass = "content"; }
    var tab = tabFor();
    if (tab && !bar) drawTabs(tab, s.n === 4);
    if (!early.done) expect();
    if (growPending()) growStart();
    if (!early.done) { early.done = 1; restore(s.uid); }
  }
  // ---------- who may see Habits: whoever the database's Habits mode lets in (habit_me.access) ----------
  // A yes is remembered in this tab for at most 5 minutes ({ok, at} in sessionStorage), so turning Habits off
  // (habit_config.mode = 'off') takes the tab away on any page load more than 5 minutes later, or in a tab opened fresh.
  // A no (or no answer) is never remembered: the next page load asks again.
  var HABITS_OK_MS = 5 * 60 * 1000;
  var habitsAsk = {};                                    // uid -> {p, at}: the answer habitsAllowed shares in this tab
  var habitsData = {};                                   // uid -> true when habit_me (no access) says habit rows remain (has_data)
  var habitsUnknown = {};                                // uid -> true when habit_me failed (an error or no answer): access unknown
  function habitsAllowed(A) {
    if (window.BM_UNLAUNCHED === false) return Promise.resolve(false);      // the test site showing what the live site shows (layout.js)
    if (!A || !A.enabled || !A.client || !A.user || !A.user()) return Promise.resolve(false);
    var uid = A.user().id, key = "bm.habitsOk." + uid, t = Date.now();
    try {
      var c = JSON.parse(sessionStorage.getItem(key) || "null");
      if (c && c.ok === true && typeof c.at === "number" && t >= c.at && t - c.at < HABITS_OK_MS) return Promise.resolve(true);
      if (c) sessionStorage.removeItem(key);
    } catch (e) { try { sessionStorage.removeItem(key); } catch (e2) {} }
    var mem = habitsAsk[uid];
    if (mem && t - mem.at < HABITS_OK_MS) return mem.p;
    var p = A.client().then(function (cl) { return cl.rpc("habit_me"); }).then(function (r) {
      var ok = !!(r && !r.error && r.data && r.data.access === true);
      habitsData[uid] = !!(r && !r.error && r.data && r.data.has_data === true);   // only a server that sends has_data
      // an error is not a no, except a server without habit_me (404: no Habits there)
      habitsUnknown[uid] = !r || (!!r.error && r.status !== 404 && r.error.code !== "PGRST202");
      try { if (ok) sessionStorage.setItem(key, JSON.stringify({ ok: true, at: Date.now() })); else sessionStorage.removeItem(key); } catch (e) {}
      return ok;
    }, function () { habitsUnknown[uid] = true; return false; });
    habitsAsk[uid] = { p: p, at: t };
    return p;
  }
  // ---------- who may use Profile and Weight: an invited member (or an existing Habits tester) ----------
  // Asked on every page load (the database enforces it on every request anyway, so a revoked account loses access at
  // once; this only picks the screen). Before the test database has the invite rule (the staging gate), the answer is
  // "member" so the preview keeps working; result.rule says which.
  var memberAsk = {};
  function memberAllowed(A, again) {
    if (!A || !A.user || !A.user()) return Promise.resolve({ member: false, rule: true });
    var uid = A.user().id;
    if (again) delete memberAsk[uid];
    if (!A.staging) return Promise.resolve({ member: true, rule: false });
    memberAsk[uid] = memberAsk[uid] || A.client().then(function (c) { return c.rpc("member_me"); }).then(function (r) {
      if (r && r.error) {
        var missing = r.error.code === "PGRST202" || /could not find the function|does not exist/i.test(r.error.message || "") || r.status === 404;
        var required = !!(window.BM_HABITS_ENV && window.BM_HABITS_ENV.membersRule);
        return missing && !required ? { member: true, rule: false } : { member: false, rule: true, error: true };   // with the gate: fail closed
      }
      return { member: !!(r && r.data && r.data.member), tester: !!(r && r.data && r.data.tester), rule: true };
    }, function () { return { member: false, rule: true, error: true }; });
    memberAsk[uid].then(function (m) { if (m.error) delete memberAsk[uid]; });
    return memberAsk[uid];
  }
  // the screen an account that isn't (or is no longer) in the beta sees: the calculators stay free. It can still
  // delete itself and everything in it (the server does that with its own key, whatever the members-only rules say);
  // not on the "couldn't check" variant, where we don't know yet.
  function inviteOnly(root, error, A) {
    unshell();
    root.innerHTML = '<div class="mb-page mb-invite"><section class="mb-card mb-main mb-center"><h1 class="mb-title" style="text-align:center;margin-top:4px">Not open yet</h1>' +
      '<p class="mb-note">' + (error ? "We couldn&rsquo;t check your account just now. Check your connection and try again." : "The profile, weight tracker, measurements and progress photos aren&rsquo;t open to this account yet.") + "</p>" +
      (error ? '<button type="button" class="mb-btn" data-act="mb-reload">Try again</button>' : "") +
      '<a class="mb-btn' + (error ? " mb-ghost" : "") + '" href="/">Use the calculators</a>' +
      (error ? "" : '<p class="mb-center"><button type="button" class="mb-link mb-danger mb-invdel" data-act="acct-delete">' + INVITE_DELETE + "</button></p>") +
      '<p class="mb-foot">The calculators are free for everyone.</p></section></div>';
    var del = root.querySelector('[data-act="acct-delete"]');
    if (del) del.addEventListener("click", function () { openDelete(A || window.BMAuth); });
    // 'Try again' reloads through one delegated listener per root (no inline handler, so it works under a strict CSP).
    // Its own name, so a page's in-place data-act="reload" retry on the same root never reloads the page.
    if (!root.dataset.mbReload) {
      root.dataset.mbReload = "1";
      root.addEventListener("click", function (e) { if (e.target.closest && e.target.closest('[data-act="mb-reload"]')) location.reload(); });
    }
  }

  var bar = null;
  function remember(uid, n) { try { sessionStorage.setItem(SHELL, JSON.stringify({ uid: uid, n: n })); } catch (e) {} }
  function shell(A, o) {
    o = o || {};
    var de = document.documentElement, uid = A && A.user && A.user() ? A.user().id : null;
    var was = null; try { was = JSON.parse(sessionStorage.getItem(SHELL) || "null"); } catch (e) {}
    if (was && was.uid !== uid) { forget(); was = null; }  // someone else signed in on this tab: nothing of theirs stays
    de.classList.add("mb-on"); de.classList.remove("mb-pre");
    var head = header();
    var chip = head && head.querySelector(".mb-testchip");
    if (chip) chip.hidden = !(A && A.staging);           // the Test marker: the test site (staging database) only
    var back = head && head.querySelector(".mb-back");
    // Back is the header's first child, so the tab order matches what is seen: Back, the wordmark, Settings
    if (o.back && head && !back) { back = document.createElement("a"); back.className = "mb-hbtn mb-back"; back.innerHTML = ICON.back; back.setAttribute("aria-label", "Back"); head.insertBefore(back, head.firstChild); }
    if (back) {
      if (o.back) { back.href = o.back; back.hidden = false; } else back.hidden = true;
    }
    var known = (bar && bar.dataset.n) ? +bar.dataset.n : was && was.n ? was.n : 3;
    drawTabs(o.tab, known === 4);
    if (uid) remember(uid, known);
    habitsAllowed(A).then(function (ok) { drawTabs(o.tab, ok); if (uid) remember(uid, ok ? 4 : 3); });
  }
  function forget() {
    try {
      sessionStorage.removeItem(SHELL); sessionStorage.removeItem("bm.grow");
      for (var i = sessionStorage.length - 1; i >= 0; i--) { var k = sessionStorage.key(i); if (k && k.indexOf(SNAP) === 0) sessionStorage.removeItem(k); }
    } catch (e) {}
  }
  function unshell() {
    var de = document.documentElement;
    de.classList.remove("mb-on", "mb-pre");
    habitsTeaser(false);
    if (bar) { bar.remove(); bar = null; }
    document.querySelectorAll(".mb-hbtn, .mb-header").forEach(function (b) { b.remove(); });
    release(true);
    forget();
  }
  // The Habit Tracker teaser on home is for visitors who don't have Habits: whoever gets the Habits tab doesn't see it.
  // While they have it, it's marked data-guests, so layout.js and handoff.js keep it hidden (accounts are on for
  // them); unmarked, it shows again.
  function habitsTeaser(has) {
    var t = document.querySelector('main.home [data-preview-tile="habit-tracker"]');
    if (!t || t.hasAttribute("data-guests") === !!has) return;
    if (has) { t.setAttribute("data-guests", ""); t.hidden = true; return; }
    t.removeAttribute("data-guests"); t.hidden = false;
  }
  function drawTabs(tab, habits) {
    habitsTeaser(habits);
    var tabs = [["profile", "/profile/", "Profile", TAB.profile], ["weight", "/trending-weight-tracker/", "Weight", TAB.weight]];
    if (habits) tabs.push(["habits", "/habits/", "Habits", TAB.habits]);
    tabs.push(["calc", "/", "Calculators", TAB.calc]);
    if (!bar) { bar = document.createElement("nav"); bar.className = "mb-tabs ph-no-capture"; bar.setAttribute("aria-label", "Members"); document.body.appendChild(bar); }
    if (bar.dataset.n === String(tabs.length) && bar.dataset.tab === String(tab)) return;
    bar.dataset.n = tabs.length; bar.dataset.tab = tab;
    // the page keeps the bar's real height (home indicator included) clear at the bottom, so the last row is reachable
    var setH = function () { if (bar) { document.documentElement.style.setProperty("--mb-tabs-real", Math.ceil(bar.getBoundingClientRect().height) + "px"); pillTo(bar.querySelector('.mb-tab[aria-current="page"]')); } };
    setHTML(bar, '<i class="mb-pill" aria-hidden="true"></i>' + tabs.map(function (t) {
      var on = t[0] === tab;
      return '<a class="mb-tab" data-tab="' + t[0] + '" href="' + t[1] + '"' + (on ? ' aria-current="page"' : "") + '><i class="mb-tslot">' + t[3] + "</i><span>" + t[2] + "</span></a>";
    }).join(""));
    setH(); if (!drawTabs.rs) { drawTabs.rs = 1; window.addEventListener("resize", setH); }
    // The tapped tab answers at once (its press and its label); the indicator travels with the screens, never ahead of them.
    // The same tab again does nothing more; another tab on the way out changes the destination.
    bar.onclick = function (e) {
      var a = e.target.closest && e.target.closest("a.mb-tab"); if (!a || !opensHere(e)) return;
      if (a.getAttribute("aria-current") === "page" && !location.search) { e.preventDefault(); return; }
      if (bar.dataset.going === a.dataset.tab && Date.now() - bar.goingAt < 4000) { e.preventDefault(); return; }
      var was = bar.dataset.going; bar.dataset.going = a.dataset.tab; bar.goingAt = Date.now();
      // once every click handler has had its say: a trip something else cancelled leaves the bar as it was
      setTimeout(function () { if (e.defaultPrevented || !bar || !a.isConnected) { if (bar) { if (was) bar.dataset.going = was; else delete bar.dataset.going; } return; } select(a); }, 0);
    };
  }
  // While the screens slide, the browser holds the bar as a picture and a tap on it lands on the page instead: it still
  // means the tab under the finger.
  document.addEventListener("click", function (e) {
    if (e.target !== document.documentElement || !rootHas("mb-go") || !bar || !opensHere(e)) return;
    var t = [].filter.call(bar.querySelectorAll("a.mb-tab"), function (x) { var r = x.getBoundingClientRect(); return e.clientX >= r.left && e.clientX < r.right && e.clientY >= r.top && e.clientY < r.bottom; })[0];
    if (t) t.click();
  });
  // a click that opens its link in this tab: not one that asks for another tab or window
  function opensHere(e) { return !(e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey); }
  // the indicator sits behind the selected tab's glyph slot (a transform, so it can glide; no layout work)
  function pillTo(a) {
    var pill = bar && bar.querySelector(".mb-pill"), slot = a && a.querySelector(".mb-tslot"); if (!pill) return;
    if (!slot) { pill.style.visibility = "hidden"; return; }
    var b = bar.getBoundingClientRect(), r = slot.getBoundingClientRect();
    pill.style.visibility = "";
    pill.style.setProperty("--mb-px", (r.left - b.left - bar.clientLeft) + "px"); pill.style.setProperty("--mb-py", (r.top - b.top - bar.clientTop) + "px");
  }
  function select(a) {
    clearTimeout(giveUp); giveUp = setTimeout(comeBack, 20000);
    bar.querySelectorAll(".mb-tab").forEach(function (t) { t.classList.toggle("mb-to", t === a); });
  }
  window.addEventListener("pageshow", function (e) {
    if (bar) delete bar.dataset.going;
    if (e.persisted) { clearTimeout(giveUp); if (!rootHas("mb-go")) tidy(); if (bar) pillTo(bar.querySelector('.mb-tab[aria-current="page"]')); }
    // back/forward from the browser's page cache: if the account changed since, this page is someone else's; reload it
    if (e.persisted && document.documentElement.classList.contains("mb-on")) {
      var s = null; try { s = JSON.parse(sessionStorage.getItem(SHELL) || "null"); } catch (x) {}
      if (!s || sessionUid() !== s.uid) { document.documentElement.style.visibility = "hidden"; location.reload(); }
    }
  });

  // ---------- the screen stays until the next one is ready ----------
  // Leaving a member screen keeps a copy of what it showed (this tab only, this person only). Coming back, that copy is
  // shown at once while the real data loads, then replaced. A tap on one of its buttons in that moment is kept and
  // made once on the real screen; links work as links. Signing out (or another person) clears every copy.
  var SNAP = "bm.mbSnap:", ROOTS = "#profile, #tracker, #habits", held = null;
  function rootEl() { return document.querySelector(ROOTS); }
  function snapKey() { return SNAP + location.pathname + location.search; }
  function capture() {
    if (under) under();
    var r = rootEl(), de = document.documentElement;
    if (!r || held || !de.classList.contains("mb-on") || !r.querySelector(".mb-page, .hb-main, .hb-wrap, main")) return;
    var s = null; try { s = JSON.parse(sessionStorage.getItem(SHELL) || "null"); } catch (e) {}
    if (!s) return;
    var copy = r.cloneNode(true);
    // canvases (the room, characters) travel as pictures
    var live = r.querySelectorAll("canvas"), dead = copy.querySelectorAll("canvas");
    for (var i = 0; i < live.length && i < dead.length; i++) {
      try {
        var bx = live[i].getBoundingClientRect(), k = Math.min(2, window.devicePixelRatio || 1);
        var small = document.createElement("canvas"); small.width = Math.max(1, Math.round(bx.width * k)); small.height = Math.max(1, Math.round(bx.height * k));
        var cx = small.getContext("2d"); cx.imageSmoothingEnabled = false; cx.drawImage(live[i], 0, 0, small.width, small.height);
        var img = document.createElement("img"); img.src = small.toDataURL(); img.alt = "";
        img.className = live[i].className; img.setAttribute("style", (live[i].getAttribute("style") || "") + ";width:" + live[i].getBoundingClientRect().width + "px;height:" + live[i].getBoundingClientRect().height + "px");
        dead[i].parentNode.replaceChild(img, dead[i]);
      } catch (e) {}
    }
    copy.querySelectorAll("dialog, .mb-grow, .bm-toast").forEach(function (x) { x.remove(); });
    if (window.BMWeightChart) window.BMWeightChart.rest(copy);   // the chart at its starting size: coming back starts at the top
    var html = copy.innerHTML;
    try { if (html.length < 900000) sessionStorage.setItem(snapKey(), JSON.stringify({ uid: s.uid, t: Date.now(), html: html })); else sessionStorage.removeItem(snapKey()); } catch (e) { try { sessionStorage.removeItem(snapKey()); } catch (x) {} }
  }
  window.addEventListener("pageswap", capture);
  // ---------- one motion between the tabs ----------
  // Tap a tab and the lavender indicator travels to it while the screens move with it: the new one comes from the side its
  // tab is on, the old one leaves the other way. The tab bar, the wordmark and the sky stay where they are.
  // All of it is one page transition the browser runs by itself (members.css, html.mb-go), on one clock, and it starts only
  // when the new page has finished putting itself on screen (hold). Started any sooner, an iPhone spends the first part of
  // the slide drawing the page and then shows it half way across: that was the leap in Tony's recording of 2026-12-30.
  // The same trip runs whichever way the tab changes: the bar, the home tile, the wordmark, Back and Forward (the
  // direction is the order of the tabs, so Back runs it in reverse). The Weight card's own link and Back from it keep the
  // grow (below); only the indicator slides then. Without the browser's page transition the new page makes the last few
  // steps of the trip by itself; with reduced motion none of this runs.
  var GO = "bm.mbGo", GO_MS = 380, GO_EASE = "cubic-bezier(.4, 0, .2, 1)", HOLD_MS = 320, FIRST_MS = 900;
  var ORDER = ["profile", "weight", "habits", "calc"], cameBy = null, lastLink = null, moved = [], sliding = null, landed = [], under = null;
  var pageMoves = "onpagereveal" in window && !!document.startViewTransition;
  function rootHas(c) { return document.documentElement.classList.contains(c); }
  function pillRest(a) { var s = a && a.querySelector(".mb-tslot"); return s ? s.getBoundingClientRect().left - bar.getBoundingClientRect().left - bar.clientLeft : null; }
  function pillMove(frames, o) {
    var p = bar.querySelector(".mb-pill"), y = p.style.getPropertyValue("--mb-py") || "0px";
    p.getAnimations().forEach(function (x) { x.cancel(); });
    return p.animate(frames.map(function (f) { var k = { transform: "translate(" + f.x.toFixed(2) + "px, " + y + ")" }; if (f.at != null) k.offset = f.at; if (f.ease) k.easing = f.ease; return k; }), o);
  }
  // what moves with the page: its content, and the site footer when it is on screen
  function screenEl() { return document.querySelector("main:not(.hb-main)") || rootEl(); }
  function footEl() { var f = document.querySelector(".site-footer"), r = f && f.getBoundingClientRect(); return r && r.height && r.top < innerHeight && r.bottom > 0 ? f : null; }
  function headEl() { return document.querySelector("main.home") ? null : document.querySelector(".site-header"); }
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]");
    if (!a || a.origin !== location.origin || a.target === "_blank" || a.hasAttribute("download") || !opensHere(e)) return;
    lastLink = { path: a.pathname, t: Date.now() };
    if (!bar || a.classList.contains("mb-tab")) return;
    // another way to a tab: the home tile, the wordmark, a card. The bar answers it like a tap on the tab.
    var tab = tabFor(a.pathname), here = tabFor(), t = tab && tab !== here && bar.querySelector('.mb-tab[data-tab="' + tab + '"]');
    if (t) setTimeout(function () { if (!e.defaultPrevented && bar && t.isConnected) select(t); }, 0);
  }, true);
  // The trip was called off (Stop, no answer): the label goes back to the tab that is on screen.
  var giveUp = 0;
  function comeBack() {
    if (!bar || !bar.querySelector(".mb-to")) return;
    delete bar.dataset.going; bar.querySelectorAll(".mb-to").forEach(function (t) { t.classList.remove("mb-to"); });
  }
  if (window.navigation && navigation.addEventListener) navigation.addEventListener("navigateerror", function () { if (!lastLink || Date.now() - lastLink.t > 200) comeBack(); });   // (a second tap calls off the first trip too)
  function named(el, name, cls) { if (!el) return; moved.push([el, el.style.viewTransitionName, el.style.viewTransitionClass]); el.style.viewTransitionName = name; if (cls) el.style.viewTransitionClass = cls; }
  function tidy() {                                       // everything back as it was (after a trip, or a page brought back from the browser's memory)
    var de = document.documentElement;
    moved.reverse().forEach(function (m) { m[0].style.viewTransitionName = m[1] || ""; m[0].style.viewTransitionClass = m[2] || ""; }); moved = [];
    de.classList.remove("mb-go", "mb-go-y", "mb-hold"); ["--mb-way", "--mb-from", "--mb-mark", "--mb-go-ms", "--mb-go-ease"].forEach(function (k) { de.style.removeProperty(k); });
    if (bar && !bar.dataset.going) { bar.querySelectorAll(".mb-to").forEach(function (t) { t.classList.remove("mb-to"); }); }
  }
  // the wordmark's box: home's is larger than the header's, and it glides from one to the other
  function markBox() { var m = document.querySelector("main.home > .brand > h1, .site-header .brand-mark"), r = m && m.getBoundingClientRect(); return r && r.width ? [r.left, r.top, r.width] : null; }
  // Where the page being left stands. Its header stays put only while both pages are at their top: on a scrolled page
  // the header (and home's wordmark) belongs to the page, and travels with it.
  function leave(e) {
    if (!rootHas("mb-on") || !bar || !tabFor()) return;
    try { sessionStorage.setItem(GO, JSON.stringify({ tab: tabFor(), path: location.pathname, y: window.scrollY || 0, mark: markBox(), t: Date.now() })); } catch (x) {}
    if (e.type !== "pageswap" || !e.viewTransition || reduced) return;
    var to = null; try { to = new URL(e.activation.entry.url).pathname; } catch (x) { if (lastLink && Date.now() - lastLink.t < 30000) to = lastLink.path; }
    if (to && (!tabFor(to) || tabFor(to) === tabFor())) return;
    var top = !(window.scrollY > 1), home = document.querySelector("main.home > .brand > h1");
    if (!top) { named(headEl(), "mb-head-out", "content"); named(home, "none"); }
    else if (to === "/") named(document.querySelector(".site-header .brand-mark"), "brand");       // home's wordmark is another size: it glides from one to the other
    named(footEl(), "mb-foot-out", "content");
  }
  window.addEventListener("pageswap", leave);
  window.addEventListener("pagehide", leave);
  // The trip this page is the far end of, or null. Asked as the page is built (expect(), so what would play an entrance of
  // its own knows it is simply there) and again as it appears.
  function coming() {
    var t = null, here = tabFor(); try { t = JSON.parse(sessionStorage.getItem(GO) || "null"); } catch (e) {}
    return t && here && !reduced && bar && rootHas("mb-on") && t.tab !== here && Date.now() - t.t < 20000 ? t : null;
  }
  function expect() {
    if (!coming()) return;
    document.documentElement.classList.add("mb-go");
    if (!pageMoves) arrive({});
  }
  function arrive(e) {
    var t = coming(), de = document.documentElement, vt = e.viewTransition, here = tabFor(), a = bar && bar.querySelector('.mb-tab[aria-current="page"]');
    tidy(); try { sessionStorage.removeItem(GO); } catch (x) {}
    cameBy = null;
    if (!t || !a) return;
    var grow = !!(run && !run.done) || growPending(), way = ORDER.indexOf(here) > ORDER.indexOf(t.tab) ? 1 : -1;
    cameBy = grow ? "grow" : "slide";
    bar.querySelectorAll(".mb-to").forEach(function (x) { x.classList.remove("mb-to"); });
    pillTo(a);
    var was = pillRest(bar.querySelector('.mb-tab[data-tab="' + t.tab + '"]')), now = pillRest(a);
    if (was != null && now != null) de.style.setProperty("--mb-from", (was - now) + "px");      // how far the indicator has to come
    if (!grow) {
      if (rootHas("loading") && window.bloomShow) window.bloomShow();
      de.classList.remove("nav-in", "nav-again", "from-home");       // it arrives with the slide, whole: no second entrance after it lands
      de.classList.add("mb-go"); de.style.setProperty("--mb-way", way); de.style.setProperty("--mb-go-ms", GO_MS + "ms"); de.style.setProperty("--mb-go-ease", GO_EASE);
      if (!held && !document.querySelector("main.home")) lateIn(way);
    }
    if (!vt) {                                            // no page transition here: the old page is gone, and this one makes the end of the trip
      if (!pageMoves && was != null && now != null && bar.animate) pillMove([{ x: was }, { x: now }], { duration: GO_MS, easing: GO_EASE });
      if (grow) return;
      if (pageMoves) { setTimeout(tidy, GO_MS); return; }   // a typed address, or a transition the browser left out: the page is simply there, never blank first
      var el = screenEl(); if (el && el.animate) el.animate([{ opacity: 0, translate: way * 28 + "px 0" }, { opacity: 1, translate: "0 0" }], { duration: GO_MS, easing: GO_EASE });
      setTimeout(tidy, GO_MS); return;
    }
    if (!grow) {
      if (t.y > 1 || window.scrollY > 1) { de.classList.add("mb-go-y"); named(headEl(), "mb-head-in", "content"); named(document.querySelector("main.home > .brand > h1"), "none"); }
      else {
        if (t.tab === "calc") named(document.querySelector(".site-header .brand-mark"), "brand");
        var m = markBox(); if (m && t.mark) de.style.setProperty("--mb-mark", "translate(" + (t.mark[0] - m[0]) + "px, " + (t.mark[1] - m[1]) + "px) scale(" + t.mark[2] / m[2] + ")");
      }
      named(footEl(), "mb-foot-in", "content");
    }
    if (!grow) hold(vt);
    var done = function () { tidy(); setTimeout(land, 120); };      // (the page takes its own place back first: both at once, and Safari drew neither in time)
    vt.finished.then(done, done);
  }
  // The slide stands at its start, the page being left still whole on screen, until the new page draws two frames in a row
  // on time; then everything sets off together. A page that never gets there goes anyway: after HOLD_MS, or FIRST_MS when
  // it has nothing to show yet.
  function hold(vt) {
    var de = document.documentElement, off = false, t0 = 0, last = 0, good = 0, seen = 0, r = rootEl();
    var go = function () { if (off) return; off = true; de.classList.remove("mb-hold"); };
    var drawn = function () { return !r || !!r.querySelector(".mb-page, .hb-main"); };       // a tab opened for the first time has no copy: its own content is worth a moment's wait
    de.classList.add("mb-hold"); sliding = true;
    vt.ready.then(function () {
      t0 = performance.now();
      requestAnimationFrame(function look(n) {
        var t = performance.now() - t0;
        if (!seen && drawn()) { seen = t || 1; last = 0; }          // count from when there is something to draw
        good = last && n - last < 25 ? good + 1 : 0; last = n;
        if (seen ? good >= 2 || t - seen > HOLD_MS : t > FIRST_MS) go(); else requestAnimationFrame(look);
      });
      setTimeout(go, FIRST_MS + HOLD_MS);
    }, go);
  }
  // What a page draws from its data waits for the slide to land: redrawing a screen that is moving is what makes it stutter.
  // The copy of its last view is on screen meanwhile, or the page's own placeholder.
  function land() { sliding = null; landed.splice(0).forEach(function (f) { f(); }); }
  function whenStill(f) { var r = rootEl(); if (sliding && (!rootHas("mb-hold") || !r || r.querySelector(".mb-page, .hb-main"))) landed.push(f); else f(); }
  // The first real screen after the copy of the last view: it waits over the copy, all but unseen, until it is painted,
  // and then takes its place. Safari shows a new sticky or animated part empty until then (about 50 ms), and the graph blinked.
  function put(r, html) {
    var old = holding(r) && r.querySelector(":scope > .mb-page"); if (under) under();
    if (!old) { r.innerHTML = html; return; }
    var t = document.createElement("template"); t.innerHTML = html;
    var page = t.content.firstElementChild, css = page.style.cssText, pos = r.style.position, id;
    old.setAttribute("aria-hidden", "true");               // (the new one comes before it: an id finds the new one)
    if (getComputedStyle(r).position === "static") r.style.position = "relative";
    page.style.cssText += ";position:absolute;z-index:1;opacity:.01;top:" + old.offsetTop + "px;left:" + old.offsetLeft + "px;width:" + old.offsetWidth + "px;margin:0";
    r.insertBefore(t.content, old);
    under = function () { under = null; clearTimeout(id); old.remove(); page.style.cssText = css + ";position:relative"; r.style.position = pos; if (!r.getAttribute("style")) r.removeAttribute("style"); };
    id = setTimeout(under, 160);
  }
  window.addEventListener("pagereveal", arrive);
  // A tab opened for the first time has no last view: its content comes when its data does, from the same side.
  function lateIn(way) {
    var r = rootEl(); if (!r || r.querySelector(".mb-page, .hb-main")) return;
    var mo = new MutationObserver(function () {
      if (!r.querySelector(".mb-page, .hb-main")) return;
      mo.disconnect();
      if (rootHas("mb-hold")) return;                     // in time for the slide: it comes in whole, with its page
      if (r.animate) r.animate([{ opacity: 0, translate: way * 28 + "px 0" }, { opacity: 1, translate: "0 0" }], { duration: GO_MS, easing: GO_EASE });
    });
    mo.observe(r, { childList: true, subtree: true });
    setTimeout(function () { mo.disconnect(); }, 15000);
  }
  window.addEventListener("pagehide", capture);
  function restore(uid) {
    var r = rootEl(), snap = null; if (!r) return;
    try { snap = JSON.parse(sessionStorage.getItem(snapKey()) || "null"); } catch (e) {}
    if (!snap || snap.uid !== uid || Date.now() - snap.t > 30 * 60 * 1000) return;
    setHTML(r, snap.html); r.setAttribute("aria-busy", "true"); r.classList.add("mb-held");
    held = { root: r, tap: null, uid: uid };
    // one tap on a button while it's a copy: kept, then made on the real screen
    held.onTap = function (e) {
      var b = e.target.closest && e.target.closest("button, [role=button], input, select, textarea");
      if (!b || !r.contains(b)) return;
      e.preventDefault(); e.stopPropagation();
      if (!held.tap) held.tap = tapKey(b);
    };
    r.addEventListener("click", held.onTap, true);
    held.mo = new MutationObserver(function (ms) { roomStays(r, ms); release(false); });
    held.mo.observe(r, { childList: true });
    // the copy's card starts the grow on the next frame (starting it before the page's first frame stopped the
    // browser's page transition); until then the card waits unseen under the leaving page
    var card = r.querySelector("#mb-wcard, #mb-wchart");
    if (card && run && !run.done) growIn(card.id === "mb-wchart" ? "weight" : "profile", card);
  }
  // The real room is drawn once its pictures are in, a moment after the screen it stands in: until then its canvas shows
  // the copy's picture of it, so the room never empties and fills again (mid-slide, that was a blink).
  function roomStays(r, ms) {
    var was = null, cv = r.querySelector("canvas.pf-room-cv"), t0 = Date.now();
    ms.forEach(function (m) { m.removedNodes.forEach(function (n) { was = was || n.querySelector && n.querySelector("img.pf-room-cv"); }); });
    if (!was || !cv) return;
    var dot = document.createElement("canvas"), cx = dot.getContext("2d"); dot.width = dot.height = 1;
    cv.style.background = 'url("' + was.src + '") 0 0 / 100% 100% no-repeat';
    (function look() {
      cx.drawImage(cv, cv.width / 2, cv.height / 2, 1, 1, 0, 0, 1, 1);
      if (cx.getImageData(0, 0, 1, 1).data[3] || Date.now() - t0 > 4000) { cv.style.background = ""; return; }
      requestAnimationFrame(look);
    })();
  }
  function tapKey(b) {
    var k = { tag: b.tagName, attrs: {} };
    ["data-act", "data-date", "data-mode", "data-range", "data-demo", "data-id", "data-h", "name", "value"].forEach(function (a) { if (b.hasAttribute(a)) k.attrs[a] = b.getAttribute(a); });
    k.text = (b.textContent || "").trim().slice(0, 40);
    return k;
  }
  function release(drop) {
    if (!held) return;
    var h = held; held = null;
    h.mo.disconnect(); h.root.removeEventListener("click", h.onTap, true);
    h.root.removeAttribute("aria-busy"); h.root.classList.remove("mb-held");
    if (drop || !h.tap) return;
    setTimeout(function () {
      var A = window.BMAuth;
      if (!A || !A.user || !A.user() || A.user().id !== h.uid) return;   // never replay a tap for another account                              // after the page's own handlers have drawn the real screen
      var sel = h.tap.tag.toLowerCase() + Object.keys(h.tap.attrs).map(function (a) { return "[" + a + '="' + String(h.tap.attrs[a]).replace(/"/g, '\\"') + '"]'; }).join("");
      var hit = Array.prototype.filter.call(h.root.querySelectorAll(sel), function (x) { return (x.textContent || "").trim().slice(0, 40) === h.tap.text; })[0] || h.root.querySelector(sel);
      if (hit && !hit.disabled) hit.click();
    }, 0);
  }
  // pages ask before drawing a "loading" placeholder: while the copy is up, it stays
  function holding(r) { return !!held && (!r || held.root === r); }

  // a save that already shows on screen (checkmark, value, Edit) is said once to screen readers, with no toast on top
  var live = null;
  function announce(msg) {
    if (!live) { live = document.createElement("p"); live.className = "sr-only"; live.setAttribute("role", "status"); document.body.appendChild(live); }
    live.textContent = ""; setTimeout(function () { live.textContent = msg; }, 60);
  }

  // ---------- leaving a screen with unsaved edits ----------
  // setLeaveGuard(fn, { discard }): while fn() is true, Back, the tab bar, the Settings gear and the wordmark ask
  // "Discard your changes?" before leaving. Discard runs o.discard() and goes; Keep editing stays. setLeaveGuard(null)
  // removes it. (The page also keeps its own draft, so leaving any other way, swipe-back included, loses nothing.)
  var LEAVE_COPY = { title: "Discard your changes?", body: "You have changes that aren&rsquo;t saved yet.", keep: "Keep editing", discard: "Discard" };
  var leaveGuard = null;
  function setLeaveGuard(fn, o) { leaveGuard = fn ? { fn: fn, o: o || {} } : null; }
  document.addEventListener("click", function (e) {
    if (!leaveGuard || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;   // a new tab leaves this page as it is
    var a = e.target.closest && e.target.closest("a.mb-tab, a.mb-gear, a.mb-back, .site-header a.brand-mark");
    if (!a || !a.href) return;
    if (a.classList.contains("mb-tab") && a.getAttribute("aria-current") === "page" && !location.search) return;   // the tab bar ignores it anyway
    var g = leaveGuard; if (!g.fn()) return;
    e.preventDefault(); e.stopPropagation();
    var href = a.href;
    var sh = sheet('<p class="mb-body">' + LEAVE_COPY.body + '</p><button type="button" class="mb-btn" data-act="leave-keep">' + LEAVE_COPY.keep + "</button>" +
      '<button type="button" class="mb-btn mb-ghost" data-act="leave-discard">' + LEAVE_COPY.discard + "</button>", { title: LEAVE_COPY.title, cls: "mb-leave" });
    sh.el.addEventListener("click", function (ev) {
      var b = ev.target.closest && ev.target.closest("[data-act^='leave-']"); if (!b) return;
      if (b.dataset.act === "leave-keep") return sh.close();
      if (leaveGuard === g) leaveGuard = null;
      if (g.o.discard) { try { g.o.discard(); } catch (x) {} }
      location.href = href;
    });
  }, true);

  // ---------- bottom sheet ----------
  function sheet(html, o) {
    o = o || {};
    var d = document.createElement("dialog");
    d.className = "mb-sheet ph-no-capture" + (o.cls ? " " + o.cls : "");
    d.setAttribute("aria-labelledby", "mb-sh-" + (++sheetN));
    d.innerHTML = '<div class="mb-grab" aria-hidden="true"></div><div class="mb-sheethead"><h2 id="mb-sh-' + sheetN + '">' + esc(o.title || "") + '</h2>' +
      '<button type="button" class="mb-x" data-mb="close" aria-label="Close">' + ICON.close + "</button></div>" + html;
    document.body.appendChild(d);
    var opener = document.activeElement, closing = false;
    // o.returnFocus(): runs after onClose and decides where focus goes (the opener may have been redrawn by onClose)
    function close(val) {
      if (closing) return; closing = true;
      d.classList.remove("mb-in"); d.classList.add("mb-out");
      setTimeout(function () {
        d.close(); d.remove();
        if (!o.returnFocus && opener && opener.focus && document.contains(opener)) opener.focus();
        if (o.onClose) o.onClose(val);
        if (o.returnFocus) o.returnFocus();
      }, reduced ? 0 : 230);
    }
    // A tap outside the panel closes it only when the press also started outside, and not in the first moments after
    // opening: the second tap of a double tap on the button that opened it lands on the backdrop and must not close it.
    var openedAt = performance.now(), downOut = false;
    d.addEventListener("pointerdown", function (e) { downOut = e.target === d; });
    d.addEventListener("click", function (e) {
      if (e.target === d) { var was = downOut; downOut = false; if (was && performance.now() - openedAt > SHEET_GUARD_MS()) close(); return; }
      var b = e.target.closest && e.target.closest("[data-mb='close']"); if (b) close();
    });
    d.addEventListener("cancel", function (e) { e.preventDefault(); close(); });
    d.showModal(); d.classList.add("mb-in");
    return { el: d, close: close };
  }
  var sheetN = 0;
  function SHEET_GUARD_MS() { return reduced ? 300 : 650; }   // backdrop taps are ignored this long after a sheet opens

  // ---------- weigh-in write errors (C27) ----------
  // What a failed weigh-in save or delete was: "future" (the database's logged_on_future refusal), "validation" (a
  // weight or date it refused), "auth", "consent", or "network" (connection, server, anything else). BMErrors.kind
  // (sb-errors.js) decides first; this only narrows it for weigh-ins.
  function errKind(e) {
    var k = window.BMErrors ? window.BMErrors.kind(e) : "network";
    if (k === "hint") return e && e.hint === "logged_on_future" ? "future" : "validation";
    return k === "validation" || k === "auth" || k === "consent" ? k : "network";
  }
  // The words for it: the weight copy (weight-copy.js) for a refused weight or date; `fallback`, the place's own
  // connection message, for everything else. Never the server's own text.
  function errText(e, fallback) {
    var C = window.BM_WEIGHT_COPY || {}, k = errKind(e);
    if (k === "future" && C.errFuture) return C.errFuture;
    if (k === "validation" && C.errValidation) return C.errValidation;
    return fallback;
  }
  // a typed weight: BMWeightValidate.parseWeight (dot or comma) where the page loads weight-validate.js
  function readWeight(s) {
    var V = window.BMWeightValidate; if (V) return V.parseWeight(s);
    var t = String(s == null ? "" : s).trim();                // the same rule inline: digits with one "." or ","
    return /^(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(t) ? +t.replace(",", ".") : NaN;
  }

  // What a new weigh-in on `date` is compared with (the plausibility prompt): the trend on that date from the other
  // weigh-ins (BMTrend, where loaded), else the last weigh-in, in kg; swing is the normal swing (null: not yet).
  // { kg, swing } or null when there is nothing to compare with. S: an opened BMWeightStore.
  function weightRef(S, date) {
    var LBK = 0.45359237, list = (S && S.entries || []).filter(function (e) { return e && e.date !== date && e.weight > 0; });
    if (!list.length) return null;
    var kgOf = function (e) { return e.unit === "kg" ? +e.weight : e.weight * LBK; }, lastE = list[list.length - 1], T = window.BMTrend;
    if (T && T.compute && date >= list[0].date) {
      var r = T.compute(list.map(function (e) { return { date: e.date, kg: kgOf(e) }; }), { today: date > lastE.date ? date : lastE.date });
      var d = r && r.days[T.dayNum(date) - T.dayNum(r.days[0].date)];
      if (d && isFinite(d.filtered)) return { kg: d.filtered, swing: r.swing };
    }
    return { kg: kgOf(lastE), swing: null };
  }
  // The words for a plausibility result p (BMWeightValidate.plausible) of `value` typed in `unit` against ref (kg)
  function plausText(p, value, unit, refKg) {
    var C = window.BM_WEIGHT_COPY || {}, LBK = 0.45359237, f1 = function (x) { return (Math.round(x * 10) / 10).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 }); };
    if (p.kind === "unit") return C.plausUnit ? C.plausUnit(f1(p.value) + " " + p.suggestUnit) : "Did you mean " + f1(p.value) + " " + p.suggestUnit + "?";
    var ref = unit === "kg" ? refKg : refKg / LBK, diff = Math.round(value * 10) / 10 - ref;
    return C.plausJump ? C.plausJump(f1(Math.abs(diff)) + " " + unit, f1(ref) + " " + unit, diff > 0) : "That’s " + f1(Math.abs(diff)) + " " + unit + (diff > 0 ? " above" : " below") + " your trend (" + f1(ref) + " " + unit + "). Save anyway?";
  }

  // ---------- the weight ruler: how a weigh-in's weight is set, here and in weight-tracker.js's log form ----------
  // input: a text field alone in a <div class="mb-ruler">. It stays the form's own record of the weight ("205.6", or empty);
  // weigh-ruler.js draws the ruler round it (Tony's "Where Do You Rank?" one, in steps of 0.1), and typing in it still works.
  // o: { unit, value (null: none yet, the ruler stands on a dim suggestion that doesn't count), last (a weigh-in: what to
  // suggest), onEdit() }. Returns { set(value, unit), read() (the field was written to from outside), focus(), bad(id), good() }.
  function weightRuler(input, o) {
    var P = window.BMProfile, V = window.BMWeightValidate, L = window.WeighRuler, unit = o.unit, r1 = function (x) { return Math.round(x * 10) / 10; }, ruler = null, slider = null;
    function state(v) {
      var b = (V && V.BOUNDS[unit]) || { min: 20, max: 1499.9 }, near = o.last ? P.toUnit(+o.last.weight, o.last.unit, unit) : unit === "kg" ? 80 : 180;
      return { weight: r1(v > 0 ? v : Math.max(b.min, Math.min(b.max, near))), weightSet: v > 0, unit: unit, step: 0.1, min: b.min, max: b.max };
    }
    if (L) {
      ruler = L.mount(input.parentNode, state(o.value), function () { o.onEdit(); }, input, readWeight); slider = input.parentNode.querySelector("[role=slider]");
      if (input.id) slider.setAttribute("data-draft", input.id + "-ruler");
    } else input.addEventListener("input", function () { o.onEdit(); });      // its file didn't load: a plain field
    // never the field: that would bring up the phone's keyboard
    function focus() { (slider || input).focus({ preventScroll: true }); }
    function good() { [input, slider].forEach(function (x) { if (x) { x.removeAttribute("aria-invalid"); x.removeAttribute("aria-describedby"); } }); if (ruler) ruler.wrong(false); }
    return {
      set: function (v, u) { unit = u || unit; if (ruler) ruler.set(state(v)); else input.value = v > 0 ? r1(v).toFixed(1) : ""; },
      read: function () { if (ruler) ruler.set(state(readWeight(input.value))); },
      focus: focus, good: good,
      // refused, for the reason in the element with this id: a number goes back to the field it was typed in, none yet to the ruler
      bad: function (id) {
        var none = !input.value.trim();
        [input, slider].forEach(function (x) { if (x) { x.setAttribute("aria-invalid", "true"); x.setAttribute("aria-describedby", id); } });
        if (ruler) ruler.wrong(true);
        if (none) focus(); else input.focus();
      }
    };
  }

  // ---------- the weigh-in sheet ----------
  // opts: { S (BMWeightStore, opened), A, date, mode: "log" | "first" | "edit", name, unit, onSaved(entry), onDeleted(date) }
  // Midnight: a new weigh-in opened yesterday and saved today (date untouched) lands on today; an edit keeps its day.
  // Edit mode: picking another date with no entry says it adds a new entry; Delete is for the entry the sheet opened
  // on (or the picked date's own entry) and never reports a delete that didn't happen.
  // Plausibility: a weigh-in far from the trend, or a likely lb/kg mix-up, asks first; a second tap saves it.
  function logWeight(o) {
    var openedBy = o.A && o.A.user && o.A.user() ? o.A.user().id : null;   // the account this sheet belongs to
    var P = window.BMProfile, S = o.S, date = o.date || P.todayISO(), existing = S.find(date), unit = (existing && existing.unit) || o.unit || "lb";
    var C = window.BM_WEIGHT_COPY || {};
    var last = S.entries.length ? S.entries[S.entries.length - 1] : null;
    var start = existing ? existing.weight : last ? (last.unit === unit ? last.weight : P.toUnit(last.weight, last.unit, unit)) : "";
    var mode = existing ? "edit" : o.mode || "log";
    var openedDay = P.todayISO(), openedDate = date, dateTouched = false, warned = null;
    var title = mode === "edit" ? "Edit weigh-in" : mode === "first" ? "Your first weigh-in" : "Log weight";
    function dayWords(iso) {
      var d = new Date(iso + "T12:00:00"), t = P.todayISO(), lab = P.day(d);
      return iso === t ? "Today, " + lab : lab;
    }
    function dayShort(iso) { return P.day(new Date(iso + "T12:00:00")); }
    var html = '<form class="mb-logform" novalidate>' +
      '<label class="mb-daterow">' + lic("calendar", 24) + '<span>Date</span><span class="mb-dv"><span class="mb-dtext">' + esc(dayWords(date)) + "</span>" + ICON.chev + "</span>" +
      '<input type="date" name="date" value="' + esc(date) + '" max="' + esc(P.todayISO()) + '" aria-label="Date"></label>' +
      '<div class="mb-wl"><span id="mb-wlab">Weight</span><div class="mb-seg" role="group" aria-label="Units">' +
      '<button type="button" data-u="lb" aria-pressed="' + (unit === "lb") + '">lb</button><button type="button" data-u="kg" aria-pressed="' + (unit === "kg") + '">kg</button></div></div>' +
      '<div class="mb-ruler"><input name="w" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" class="bm-num" maxlength="7" aria-label="Type your weight" value="' +
      (start === "" ? "" : esc((Math.round(+start * 10) / 10).toFixed(1))) + '"></div>' +
      (start === "" ? '<p class="mb-foot mb-how">' + esc(C.slideHint || "Slide, or tap the number to type.") + "</p>" : "") +
      '<div class="mb-nl"><label for="mb-note">Note</label><small>Optional</small></div>' +
      '<input id="mb-note" class="mb-note-in" name="note" maxlength="280" autocomplete="off" placeholder="Add a note…" value="' + esc(existing ? existing.note || "" : "") + '">' +
      '<p class="mb-err" id="mb-logerr" role="alert" hidden>This weigh-in hasn&rsquo;t been saved. Check your connection and try again.</p>' +
      '<p class="mb-center mb-useu" hidden><button type="button" class="mb-link mb-link--btn" data-act="use-unit"></button></p>' +
      (mode === "edit" ? '<p class="mb-foot mb-upd">This updates your existing entry for ' + esc(dayShort(date)) + ".</p>" : "") +
      '<button type="submit" class="mb-btn">' + (mode === "edit" ? "Update " + esc(dayShort(date)) + " weigh-in" : "Save weigh-in") + "</button>" +
      (mode === "edit" ? '<p class="mb-center"><button type="button" class="mb-link mb-link--btn mb-danger" data-act="del">Delete entry</button></p>' :
        '<p class="mb-foot mb-keep">Adds this entry to ' + (o.name ? esc(o.name) + "&rsquo;s" : "your") + " logbook</p>") + "</form>";
    var sh = sheet(html, { title: title, cls: "mb-logsheet" }), d = sh.el, f = d.querySelector("form"), busy = false;
    var w = f.querySelector('input[name="w"]'), dIn = f.querySelector('input[name="date"]'), useu = f.querySelector(".mb-useu");
    var err = f.querySelector(".mb-err"), btn = f.querySelector('button[type="submit"]'), delBtn = f.querySelector("[data-act=del]");
    var held = null;                                   // before a change of unit: the weight that was converted, so there and back is the same one
    var ruler = weightRuler(w, { unit: unit, value: start === "" ? null : +start, onEdit: function () { held = null; clearWarn(); clearBad(); } });
    ruler.focus();
    // the message above Save: its room opens and closes instead of the sheet jumping (the ruler may be under a finger)
    function slide(el, from, to) { if (!reduced && el.animate) return el.animate([from, to], { duration: 220, easing: "cubic-bezier(.22, 1, .36, 1)" }); }
    function say(msg) {
      var was = err.hidden; err.hidden = false; err.textContent = msg; if (!was) return;
      f.querySelectorAll(".mb-errgap").forEach(function (g) { g.remove(); });
      slide(err, { height: 0, paddingTop: 0, paddingBottom: 0, marginTop: 0, opacity: 0, overflow: "hidden" }, { height: err.offsetHeight + "px", opacity: 1, overflow: "hidden" });
    }
    function hush() {
      var foot = function (x) { return x.getBoundingClientRect().bottom; }, shown = [err, useu].filter(function (x) { return !x.hidden; }).pop(), h = shown ? foot(shown) - foot(f.querySelector("#mb-note")) : 0, gap;
      err.hidden = true; useu.hidden = true; if (!h || reduced || !err.animate) return;
      gap = document.createElement("div"); gap.className = "mb-errgap"; err.before(gap);
      slide(gap, { height: h + "px" }, { height: 0 }).onfinish = function () { gap.remove(); };
    }
    function clearBad() { if (w.hasAttribute("aria-invalid")) hush(); ruler.good(); }
    function label() { return S.find(date) ? "Update " + dayShort(date) + " weigh-in" : "Save weigh-in"; }
    // the plausibility prompt goes away on a second tap (it saves), a changed value, unit or date
    function clearWarn() {
      if (!warned) return;
      warned = null; hush(); btn.textContent = label();
    }
    function setUnit(u, keepNumber) {
      if (u === unit) return;
      var v = readWeight(w.value); if (!held) held = { value: v, unit: unit };
      if (keepNumber) held = null; else v = P.toUnit(held.value, held.unit, u);
      unit = u; ruler.set(v > 0 ? v : null, u); clearBad();
      f.querySelectorAll("[data-u]").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.u === u ? "true" : "false"); });
      clearWarn();
    }
    function refreshForDate(iso) {
      date = iso; f.querySelector(".mb-dtext").textContent = dayWords(iso);
      clearWarn();
      var e = S.find(iso);
      if (e) { setUnit(e.unit); held = null; ruler.set(+e.weight, e.unit); clearBad(); f.note.value = e.note || ""; }   // its own number: never converted
      btn.textContent = label();
      if (mode !== "edit") return;
      // edit mode: another date with no entry adds a new one (and the opened entry stays); Delete is for an entry only
      var upd = f.querySelector(".mb-upd");
      if (upd) upd.textContent = e || iso === openedDate ? "This updates your existing entry for " + dayShort(e ? iso : openedDate) + "."
        : C.editNewDate ? C.editNewDate(dayShort(iso), dayShort(openedDate)) : "This adds a new entry for " + dayShort(iso) + ". Your " + dayShort(openedDate) + " entry stays.";
      if (delBtn) { delBtn.hidden = !e && iso !== openedDate; delBtn.dataset.sure = ""; delBtn.textContent = "Delete entry"; }
    }
    f.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("button"); if (!b) return;
      if (b.dataset.u) setUnit(b.dataset.u);
      if (b.dataset.act === "use-unit" && b.dataset.useunit) { setUnit(b.dataset.useunit, true); ruler.focus(); return; }   // the label only: the number stays
      if (b.dataset.act === "del") {
        // the entry this sheet opened on, unless the date picked since has its own entry
        var target = S.find(date) ? date : openedDate;
        if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "Tap again to delete " + dayShort(target); return; }
        b.disabled = true;
        if (!o.A || !o.A.user() || o.A.user().id !== openedBy) { say("You signed in with a different account. Nothing was deleted; reload the page."); return; }
        if (!S.find(target)) { sh.close(); return; }       // nothing there to delete: no "Entry deleted."
        S.remove(target).then(function () { sh.close(); if (o.onDeleted) o.onDeleted(target); if (o.A) o.A.toast("Entry deleted."); },
          function (er) { window.BMReport && window.BMReport("weight_delete", { stage: "delete", status: er && er.status }); b.disabled = false; say(errText(er, "That entry wasn’t deleted. Check your connection and try again.")); });
      }
    });
    // the date picker's latest day is today, also when the sheet was opened yesterday
    function freshMax() { dIn.max = P.todayISO(); }
    dIn.addEventListener("focus", freshMax); dIn.addEventListener("pointerdown", freshMax);
    f.addEventListener("change", function (e) { if (e.target.name === "date" && e.target.value) { dateTouched = true; refreshForDate(e.target.value); } });
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      if (busy) return;                                  // one write per tap
      var V = window.BMWeightValidate, today = P.todayISO();
      var v = readWeight(w.value);
      function bad(msg) { ruler.bad("mb-logerr"); say(msg); }
      ruler.good();
      // opened before midnight, saved after: a new weigh-in on the untouched default day moves to today (an edit, or a
      // date picked on purpose, keeps its day). Today may already have an entry: say so and let the next tap replace it.
      if (mode !== "edit" && !dateTouched && date === openedDay && openedDay !== today) {
        openedDay = today; dIn.value = today; freshMax();
        date = today; f.querySelector(".mb-dtext").textContent = dayWords(today); warned = null; useu.hidden = true;
        var had = S.find(today);
        if (had) {
          btn.textContent = label();
          say(C.replaces ? C.replaces((+had.weight).toFixed(1) + " " + had.unit) : "You already have " + (+had.weight).toFixed(1) + " " + had.unit + " for this date. Saving replaces it.");
          return;
        }
      }
      // the one weight rule (weight-validate.js, through BMAuth where that file isn't loaded): lb 44-1,499.9, kg 20-700
      var okW = V ? V.validWeight(v, unit) : !!(o.A && o.A.okWeight && o.A.okWeight(v, unit));
      if (!okW) { clearWarn(); return bad(!String(w.value).trim() || !C.weightRange ? C.setWeight || "Set your weight first." : C.weightRange(unit)); }
      if (date > today) { say("Pick today or an earlier day."); return; }
      if (V && !V.okDate(date, today)) { say(C.errValidation || "Pick today or an earlier day."); return; }
      // far from the trend, or the number reads right in the other unit: ask once (a second tap on the same value saves)
      var key = unit + "|" + Math.round(v * 10) / 10 + "|" + date;
      if (V && V.plausible && warned !== key) {
        var ref = weightRef(S, date), kgNew = unit === "kg" ? v : v * V.KG_PER_LB;
        var pl = ref ? V.plausible(kgNew, ref.kg, ref.swing, unit) : null;
        if (pl) {
          warned = key; say(plausText(pl, v, unit, ref.kg));
          btn.textContent = C.saveAnyway || "Save anyway";
          var ub = useu.querySelector("button");
          if (pl.kind === "unit") { ub.dataset.useunit = pl.suggestUnit; ub.textContent = C.useUnit ? C.useUnit(pl.suggestUnit) : "Use " + pl.suggestUnit; useu.hidden = false; slide(useu, { height: 0, marginTop: 0, opacity: 0 }, { height: useu.offsetHeight + "px", opacity: 1 }); }
          else useu.hidden = true;
          return;
        }
      }
      if (!o.A || !o.A.user() || o.A.user().id !== openedBy) { say("You signed in with a different account. This weigh-in wasn’t saved; reload the page."); return; }
      busy = true; btn.disabled = true; hush();
      var prev = S.find(date);
      var entry = { date: date, weight: Math.round(v * 10) / 10, unit: unit, note: f.note.value.trim(), tags: prev ? prev.tags : [] };
      S.upsert(entry).then(function (saved) {
        sh.close();
        if (o.onSaved) o.onSaved((saved && saved[0]) || entry);
      }, function (er) {
        busy = false; btn.disabled = false; warned = null;
        if (er && er.consentDeclined) return;              // "Not now" on the health sheet: auth.js's toast is the message; the entry stays
        window.BMReport && window.BMReport("weight_save", { stage: "save", status: er && er.status, code: er && er.code });
        say(errText(er, "This weigh-in hasn’t been saved. Check your connection and try again."));
        var k = errKind(er);
        if (k === "future" || k === "validation") { btn.textContent = label(); return; }   // the same values would be refused again: fix, don't retry
        btn.textContent = "Try again";
        var keep = f.querySelector(".mb-keep"); if (keep) keep.textContent = "Your entry is still here while this form is open.";
      });
    });
    return sh;
  }

  // ---------- the small chart grows into Weight, and back (mockup 49, fixes page 2) ----------
  // Only from the card's own links and Back from it: a tab bar trip slides (above).
  // One card frame (one background, border and shadow) moves from the card being left to the card arriving, on one
  // 860 ms clock with 6t^5-15t^4+10t^3. The 30-day trend is the same line on both screens: each day's point moves in
  // screen pixels from where it was to where it lands, with its soft fill down to the plot's floor, a stroke of fixed
  // width and a round end dot, at full strength the whole way. Only the details fade: the leaving card's over
  // 0-400 ms, the arriving card's over 450-950 ms (3t^2-2t^3). At the end the frame and line sit exactly on the real
  // card, which takes over in the same frame. When the two lines don't cover the same days (another range on Weight,
  // missing days), nothing pretends to match: the frame moves and the details cross-fade.
  var GROW = "bm.grow", D = 860, FADE_OUT = 400, IN_A = 450, IN_B = 950, END = 1700, TURN_A = 150, TURN_B = 450;
  function boxOf(el) { var r = el.getBoundingClientRect(), f = footOf(el); return { x: r.left, y: r.top, w: r.width, h: (f ? f.getBoundingClientRect().bottom : r.bottom) - r.top }; }
  // the Weight card while its chart grows with the scroll: its foot has slid down over it (weight-chart.js, slide()), so
  // the card ends where the foot does, and a copy of it needs to know how far
  function footOf(card) { return card.classList.contains("wt-grows") ? card.querySelector(".wt-foot") : null; }
  function footStill(copy, card) {
    var pin = footOf(card) && card.querySelector(".wc-pin");
    if (pin) copy.style.setProperty("--wt-g", Math.max(0, pin.getBoundingClientRect().top - pin.parentNode.getBoundingClientRect().top).toFixed(2) + "px");
    return copy;
  }
  // the card's surface: its ground, edge colour, lip depth and lip colour (the frame takes them over on the way: Profile's
  // panel is night, Weight's chart card is white)
  function edgeOf(card) {
    var cs = getComputedStyle(footOf(card) || card), m = /^(rgba?\([^)]*\)) 0px (\d+(?:\.\d+)?)px/.exec(cs.boxShadow) || [0, "rgb(201,203,230)", 4];
    var bg = cs.backgroundColor; bg = bg === "transparent" || /, ?0\)$/.test(bg) ? [255, 255, 255] : rgb(bg);   // the growing chart's foot paints its white as a picture
    return { bg: bg, c: rgb(cs.borderBottomColor), y: +m[2], lip: rgb(m[1]) };
  }
  function ease5(t) { t = Math.max(0, Math.min(1, t)); return t * t * t * (10 + t * (-15 + 6 * t)); }
  function ease3(t) { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }
  function lerp(a, b, e) { return a + (b - a) * e; }
  function rgb(c) { var m = String(c).match(/[\d.]+/g) || [0, 0, 0]; return [+m[0], +m[1], +m[2]]; }
  function mix(a, b, e) { return "rgb(" + [0, 1, 2].map(function (i) { return Math.round(lerp(a[i], b[i], e)); }).join(",") + ")"; }
  // the trend line of a card, in screen pixels: points by date, the fill's floor, stroke, end dot and colours
  function lineOf(card) {
    var path = card.querySelector("path[data-pts]"); if (!path || !path.getScreenCTM) return null;
    var M = path.getScreenCTM(); if (!M) return null;
    var raw; try { raw = JSON.parse(path.getAttribute("data-pts")); } catch (e) { return null; }
    var P = function (x, y) { return [M.a * x + M.c * y + M.e, M.b * x + M.d * y + M.f]; };
    var pts = raw.map(function (q) { var p = P(q[1], q[2]); return [q[0], p[0], p[1]]; });
    var base = P(0, +path.getAttribute("data-base"))[1];
    var cs = getComputedStyle(path), fill = card.querySelector(".mb-spark .f, .wc-under"), dot = card.querySelector(".mb-sparkdot, .wc-end");
    var sw = parseFloat(cs.strokeWidth) || 3; if (cs.vectorEffect !== "non-scaling-stroke") sw *= Math.abs(M.d) || 1;
    var dr = 4; if (dot) { var b = dot.getBoundingClientRect(); dr = Math.max(2, Math.min(b.width, b.height) / 2); }
    var dc = dot ? (dot instanceof SVGElement ? getComputedStyle(dot).fill : getComputedStyle(dot).backgroundColor) : cs.stroke;
    return { pts: pts, base: base, sw: sw, dr: dr, line: rgb(cs.stroke), fill: rgb(fill ? getComputedStyle(fill).fill : "rgb(236,233,251)"), dot: rgb(dc) };
  }
  // a smooth curve through [x, y] points (the same monotone cubic both charts draw, so the ends match exactly)
  function curve(p) {
    var n = p.length, f = function (v) { return v.toFixed(2); };
    if (n < 3) return p.map(function (q, i) { return (i ? "L" : "M") + f(q[0]) + " " + f(q[1]); }).join("");
    var dx = [], m = [], t = [], i;
    for (i = 0; i < n - 1; i++) { dx.push(p[i + 1][0] - p[i][0]); m.push((p[i + 1][1] - p[i][1]) / (dx[i] || 1)); }
    t.push(m[0]);
    for (i = 1; i < n - 1; i++) t.push(m[i - 1] * m[i] <= 0 ? 0 : 3 * (dx[i - 1] + dx[i]) / ((2 * dx[i] + dx[i - 1]) / m[i - 1] + (dx[i] + 2 * dx[i - 1]) / m[i]));
    t.push(m[n - 2]);
    var d = "M" + f(p[0][0]) + " " + f(p[0][1]);
    for (i = 0; i < n - 1; i++) { var h = dx[i] / 3; d += "C" + f(p[i][0] + h) + " " + f(p[i][1] + t[i] * h) + " " + f(p[i + 1][0] - h) + " " + f(p[i + 1][1] - t[i + 1] * h) + " " + f(p[i + 1][0]) + " " + f(p[i + 1][1]); }
    return d;
  }
  // the same days on both lines, in order, or null
  function matched(a, b) {
    if (!a || !b || a.pts.length !== b.pts.length || a.pts.length < 2) return null;
    for (var i = 0; i < a.pts.length; i++) if (a.pts[i][0] !== b.pts[i][0]) return null;
    return true;
  }
  var marked = null, run = null;                          // the card on this page now; the motion in progress
  function snapshotOf(card) {                             // the card's markup without its own trend (the shared line)
    var c = footStill(card.cloneNode(true), card); c.removeAttribute("id");
    c.querySelectorAll("canvas").forEach(function (x) { x.remove(); });
    return c.outerHTML.slice(0, 80000);
  }
  function growMark(kind, card, plot) {
    if (!card) return;
    var first = !marked; marked = { kind: kind, card: card };
    if (!first) return;
    function save() {
      var m = marked; if (!m || !m.card.isConnected) return;
      // The tab bar is the quick way between screens: its trips are the one short slide, never the 0.9 s grow,
      // so the next screen's header is there from its first frame. The card's own links (and Back) still grow it.
      // Nor does Back undo a slide with a grow: a screen reached by the tab bar is left the way it came.
      if (bar && bar.dataset.going || cameBy === "slide" && !(lastLink && Date.now() - lastLink.t < 4000)) { try { sessionStorage.removeItem(GROW); } catch (e) {} return; }
      var g;
      if (run && run.cur) g = { kind: m.kind, uid: sessionUid(), t: Date.now(), card: run.cur.box, line: run.cur.line, edge: run.cur.edge, html: snapshotOf(m.card) };   // mid-motion: back from here
      else {
        var r = m.card.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) return;  // scrolled away: no grow
        g = { kind: m.kind, uid: sessionUid(), t: Date.now(), card: boxOf(m.card), line: lineOf(m.card), edge: edgeOf(m.card), html: snapshotOf(m.card) };
      }
      try { sessionStorage.setItem(GROW, JSON.stringify(g)); } catch (e) {}
    }
    window.addEventListener("pageswap", save);
    window.addEventListener("pagehide", save);            // browsers without page-swap events
  }
  function hideLine(el) { el.querySelectorAll(".mb-spark .l, .mb-spark .f, .mb-sparkdot, .wc-trend2, .wc-under, .wc-end").forEach(function (x) { x.style.visibility = "hidden"; }); }
  // The layer has to exist before the page's first frame to be its own layer in the page transition, so it's made as
  // soon as a grow is on its way (early()), and filled when the card is there. It shows the card's numbers, so it is
  // kept out of session replay like the sheets and the tab bar (ph-no-capture).
  function growLayer() {
    var l = document.querySelector(".mb-growlayer");
    if (!l) { l = document.createElement("div"); l.className = "mb-growlayer ph-no-capture"; l.setAttribute("aria-hidden", "true"); document.body.appendChild(l); }
    return l;
  }
  function growPending() {
    var g = null; try { g = JSON.parse(sessionStorage.getItem(GROW) || "null"); } catch (e) {}
    return !!(g && g.uid && g.uid === sessionUid() && Date.now() - g.t < 4000 && !reduced && g.kind !== tabFor());   // the same person's card only
  }
  // The frame starts where the leaving card was, from the arriving page's first frame (growStart, called by early()),
  // and waits there with the leaving card's details until this page's card exists; then the one clock starts.
  function growStart() {
    if (run || !growPending()) return null;
    var g = null; try { g = JSON.parse(sessionStorage.getItem(GROW) || "null"); sessionStorage.removeItem(GROW); } catch (e) {}
    var kind = tabFor(); if (!g || !g.card || !(g.card.w > 0) || kind !== "weight" && kind !== "profile" || /[?&]view=/.test(location.search)) return null;
    var from = g.card, NS = "http://www.w3.org/2000/svg";
    var ov = document.createElement("div"); ov.className = "mb-grow"; ov.setAttribute("aria-hidden", "true");
    var under = document.createElementNS(NS, "svg"); under.setAttribute("class", "mb-grow-under");
    var area = document.createElementNS(NS, "path"); under.appendChild(area);
    var old = document.createElement("div"); old.className = "mb-grow-old wt-member"; old.innerHTML = g.html || "";
    var oc = old.firstElementChild; if (oc) { oc.style.margin = "0"; oc.style.width = from.w + "px"; }
    // arriving at Weight: its own "logged today" row is above the card, so the leaving card's copy of it isn't shown
    if (kind === "weight") old.querySelectorAll(".mb-logged").forEach(function (x) { x.style.visibility = "hidden"; });
    var nu = document.createElement("div"); nu.className = "mb-grow-new wt-member";
    ov.appendChild(under); ov.appendChild(old); ov.appendChild(nu);
    var top = document.createElementNS(NS, "svg"); top.setAttribute("class", "mb-grow-line"); top.setAttribute("aria-hidden", "true");
    var ln = document.createElementNS(NS, "path"), dt = document.createElementNS(NS, "circle"); top.appendChild(ln); top.appendChild(dt);
    var layer = growLayer(); layer.appendChild(ov); layer.appendChild(top);
    document.documentElement.classList.add("mb-gin");    // the arriving screen's details wait (they reveal on the clock)
    run = { kind: kind, waiting: true, t: Date.now(), layer: layer, from: from, to: from, src: g.line, edge: g.edge, edgeTo: g.edge, ov: ov, top: top, area: area, ln: ln, dt: dt, old: old, nu: nu, done: false, reveal: [] };
    if (g.line) { run.match = true; run.dst = g.line; }   // until the target is known, the line sits where it was
    frame(0);
    run.match = false;
    setTimeout(function () { if (run && run.waiting) finish(); }, 3500);   // the screen never came: no frame left behind
    window.addEventListener("pagehide", function () { if (run && !run.done) finish(); }, { once: true });
    return run;
  }
  function growIn(kind, card) {
    if (!card) return;
    if (!run || run.done) { if (!growPending()) return; growStart(); }
    if (!run || run.kind !== kind) return;
    adopt(card);
    if (run.waiting) {
      run.waiting = false;
      // the one clock: an animation on the frame (so slowed-down replays and the page's timeline apply to all of it)
      run.clock = run.ov.animate([{ opacity: 1 }, { opacity: 1 }], { duration: END, fill: "forwards" });
      var tick = function () {
        if (!run || run.done) return;
        var ms = +run.clock.currentTime || 0; frame(ms);
        if (ms >= END || run.clock.playState === "finished" || (ms >= IN_B && run.reveal.every(function (x) { return x.at != null && ms - x.at >= 500; }))) finish(); else requestAnimationFrame(tick);
      };
      frame(0); requestAnimationFrame(tick);
    }
  }
  function adopt(card) {                                  // take over this card as the target (first time, or the real one)
    if (!run) return;
    if (run.card && run.card !== card) run.card.style.opacity = "";
    run.card = card; run.to = boxOf(card); run.edgeTo = edgeOf(card); run.dst = lineOf(card);
    run.match = !!(run.src && run.dst && matched(run.src, run.dst));
    if (!run.match && run.src) run.src = run.src;        // kept: a quiet cross-fade uses the details only
    card.style.opacity = "0";                             // still takes taps; shown again in the frame the overlay goes
    var c = footStill(card.cloneNode(true), card); c.removeAttribute("id"); c.style.opacity = ""; c.style.margin = "0"; c.style.width = run.to.w + "px";
    c.querySelectorAll("canvas").forEach(function (x) { x.remove(); });
    if (run.match) hideLine(c);
    run.nu.innerHTML = ""; run.nu.appendChild(c);
    if (run.match) hideLine(run.old);
    run.top.style.display = run.match ? "" : "none"; run.area.parentNode.style.display = run.match ? "" : "none";
    // the rest of the arriving screen: each piece fades in over 500 ms from 450 ms, but only once the moving card
    // has cleared it (the room and the name wait for the card to pass)
    var page = card.closest(".mb-page"), was = run.reveal; run.reveal = [];
    if (page) Array.prototype.forEach.call(page.children, function (el, i) {
      if (el === card || el.contains(card)) return;
      var r = (el.classList.contains("wt-grows") ? el.firstElementChild : el).getBoundingClientRect();   // where its cards stand (sticky, weight-chart.js slide())
      run.reveal.push({ el: el, box: { x: r.left, y: r.top, w: r.width, h: r.height }, at: was[i] ? was[i].at : null });
    });
  }
  function frame(ms) {
    var r = run, e = ease5(ms / D), a = r.from, b = r.to || r.from;
    var box = { x: lerp(a.x, b.x, e), y: lerp(a.y, b.y, e), w: lerp(a.w, b.w, e), h: lerp(a.h, b.h, e) };
    var st = r.ov.style;
    st.transform = "translate(" + box.x.toFixed(2) + "px," + box.y.toFixed(2) + "px)"; st.width = box.w.toFixed(2) + "px"; st.height = box.h.toFixed(2) + "px";
    r.old.style.opacity = String(1 - ease3(ms / FADE_OUT));
    r.nu.style.opacity = String(ease3((ms - IN_A) / (IN_B - IN_A)));
    r.nu.style.transform = "translate(" + (b.x - box.x).toFixed(2) + "px," + (b.y - box.y).toFixed(2) + "px)";
    var cur = { box: box, line: null, edge: null }, k = e;      // k: how far the colours have come
    if (r.edge && r.edgeTo) {
      var E = r.edge, F = r.edgeTo, tone = function (p, q) { return p.map(function (v, i) { return Math.round(lerp(v, q[i], k)); }); };
      var B = E.bg || [255, 255, 255], G = F.bg || B;
      // night to white (Profile's panel, Weight's card) turns quickly, after the old words have gone and before the new
      // ones come: no numbers on the grey between the two
      if (String(B) !== String(G)) { r.old.style.opacity = String(1 - ease3(ms / 260)); k = Math.min(1, Math.max(0, (ms - TURN_A) / (TURN_B - TURN_A))); k = k * k * (3 - 2 * k); }
      var sky = r.ov.querySelector(".mb-grow > .sky-pane");
      cur.edge = { bg: tone(B, G), c: tone(E.c, F.c), y: lerp(E.y, F.y, e), lip: tone(E.lip, F.lip) };
      st.backgroundColor = "rgb(" + cur.edge.bg + ")";
      if (sky) sky.style.opacity = lerp(B[0] < 128 ? 1 : 0, G[0] < 128 ? 1 : 0, k).toFixed(3);      // a night card's stars leave, or come, with its ground
      st.borderColor = "rgb(" + cur.edge.c + ")"; st.boxShadow = "0 " + cur.edge.y.toFixed(2) + "px 0 rgb(" + cur.edge.lip + ")";
    }
    if (r.match) {
      var S = r.src, T = r.dst, pts = S.pts.map(function (p, i) { return [p[0], lerp(p[1], T.pts[i][1], e), lerp(p[2], T.pts[i][2], e)]; });
      var xy = pts.map(function (p) { return [p[1], p[2]]; }), base = lerp(S.base, T.base, e), d = curve(xy);
      var first = xy[0], last = xy[xy.length - 1], sw = lerp(S.sw, T.sw, e), dr = lerp(S.dr, T.dr, e);
      r.area.setAttribute("d", d + "L" + last[0].toFixed(2) + " " + base.toFixed(2) + "L" + first[0].toFixed(2) + " " + base.toFixed(2) + "Z");
      r.area.setAttribute("fill", mix(S.fill, T.fill, k));
      r.area.setAttribute("transform", "translate(" + (-box.x - 1).toFixed(2) + " " + (-box.y - 1).toFixed(2) + ")");   // inside the 1 px border
      r.ln.setAttribute("d", d); r.ln.setAttribute("stroke", mix(S.line, T.line, k)); r.ln.setAttribute("stroke-width", sw.toFixed(2));
      r.dt.setAttribute("cx", last[0].toFixed(2)); r.dt.setAttribute("cy", last[1].toFixed(2)); r.dt.setAttribute("r", dr.toFixed(2)); r.dt.setAttribute("fill", mix(S.dot, T.dot, k));
      cur.line = { pts: pts, base: base, sw: sw, dr: dr, line: S.line.map(function (v, i) { return lerp(v, T.line[i], k); }), fill: S.fill.map(function (v, i) { return lerp(v, T.fill[i], k); }), dot: S.dot.map(function (v, i) { return lerp(v, T.dot[i], k); }) };
    }
    r.cur = cur;
    (r.reveal || []).forEach(function (x) {
      if (x.at == null && ms >= IN_A) {
        var o = box.x < x.box.x + x.box.w && x.box.x < box.x + box.w && box.y < x.box.y + x.box.h && x.box.y < box.y + box.h + 6;
        if (!o) x.at = ms;
      }
      x.el.style.opacity = x.at == null ? "0" : String(ease3((ms - x.at) / 500));
    });
    if (window.__BM_GROW_LOG) window.__BM_GROW_LOG.push({ ms: Math.round(ms), match: r.match, turn: k, box: box, pts: cur.line ? [cur.line.pts[0], cur.line.pts[cur.line.pts.length - 1]] : null, old: +r.old.style.opacity, nu: +r.nu.style.opacity });   // tests only
  }
  function finish() {
    var r = run; if (!r || r.done) return;
    r.done = true;
    if (r.card) r.card.style.opacity = "";                // same frame: the real card where the overlay was
    (r.reveal || []).forEach(function (x) { x.el.style.opacity = ""; });
    document.documentElement.classList.remove("mb-gin");
    r.layer.innerHTML = "";
    run = null;
  }

  // ---------- the calculator directory (home page): members see the same home as everyone, tracker tile included, plus
  // the tab bar. My tools (Habits) is added only for whoever has Habits, so nothing arrives late for anyone else ----------
  function homeTools(A) {
    var tiles = document.querySelector("main.home .tiles");
    if (!tiles) return;
    var box = document.querySelector(".mb-mytools");
    if (!A || !A.enabled) { if (box) box.remove(); unshell(); return; }
    if (A.known && !A.known()) return;                    // sign-in not known yet: keep what's on screen
    if (!A.user || !A.user()) { if (box) box.remove(); unshell(); return; }
    memberAllowed(A).then(function (m) { if (!m.member) { if (box) box.remove(); box = null; unshell(); return; } homeMember(A); });
  }
  function homeMember(A) {
    var groups = document.querySelectorAll("main.home .tiles"), tiles = groups[groups.length - 1];
    shell(A, { tab: "calc" });
    function draw() {
      var box = document.querySelector(".mb-mytools");    // asked as it is drawn: two sign-in events can both be waiting for the answer
      if (!box) { box = document.createElement("div"); box.className = "mb-mytools"; tiles.insertAdjacentElement("afterend", box); }
      box.innerHTML = '<div class="mb-kline"><h2 class="mb-k">My tools</h2><span class="mb-small">Free with an account</span></div><div class="mb-mtgrid">' +
        '<a class="mb-mt" href="/habits/">' + tic("habits", 20) + "<span>Habits</span>" + ICON.chev + "</a></div>";
    }
    habitsAllowed(A).then(function (ok) { if (ok) return draw(); var old = document.querySelector(".mb-mytools"); if (old) old.remove(); });
  }
  if (document.querySelector("main.home .tiles")) {
    var onA = function () { homeTools(window.BMAuth); };
    if (window.BMAuth) onA(); else document.addEventListener("bm:auth-ready", onA, { once: true });
    document.addEventListener("bm:auth-change", onA);
  }

  // ---------- deleting the account: one flow, used by Settings (profile.js) and the invite card above ----------
  // The server does it (POST /api/account/delete, api/account/delete.mjs): photos first, then the account, then the
  // sign-in. Each answer says how many photo files were removed, so the message is always true; this page adds them up
  // across tries. Every failure re-enables the button: trying again runs the same steps and finishes what's left.
  var INVITE_DELETE = "Delete my account and data";
  function contact() { return (window.BMLegal && window.BMLegal.CONTACT_EMAIL) || "anthony@trainbloom.com"; }
  var DELETE_COPY = {
    nothing: function (m) { return "Couldn't delete your account just now. Nothing was removed. Try again, or email " + m + "."; },
    somePhotos: function (m) { return "Some of your photos were removed, but your account wasn't deleted. Try again, or email " + m + "."; },
    photosOnly: function (m) { return "Your photos were removed, but your account wasn't deleted. Try again to finish, or email " + m + "."; },
    signIn: function (m) { return "Your data was deleted, but we couldn't finish closing your sign-in. Try again to finish, or email " + m + "."; },
    // the first answer was lost (no answer, or not JSON) and the automatic second try answered definitely (the account
    // is still there) but removed nothing: with Photos on the first try may have removed some, so nobody can say
    // "nothing was removed" (copy approved by Tony, 2026-12-19)
    unsure: function (m) { return "We couldn't confirm what was removed. Your account wasn't deleted. Try again, or email " + m + "."; },
    // no answer could be trusted (the first answer lost, and the second one too): whether the account itself was
    // deleted is unknown, so nothing is claimed either way (P7, copy approved by the lead)
    unknown: function (m) { return "We couldn't confirm what was removed. Try again, or email " + m + "."; },
    offline: function () { return "You're offline. Check your connection and try again."; },
    done: "Your account and all your data were deleted."
  };
  // D10: reminders on members' phones ship only with Track B; then the reminder devices are listed too
  var REMINDERS_LIVE = false;
  function listWords(items) { return items.length < 2 ? items.join("") : items.slice(0, -1).join(", ") + " and " + items[items.length - 1]; }
  // What deleting removes, built from what this account and site actually have (async: asks whether Habits is on, at
  // most 2 s; with no answer Habits is listed, so the list never leaves anything out). Habits is listed too when it
  // isn't allowed but the account still has habit data (a removed tester: habit_me's has_data). Resolves the sheet's HTML.
  function deleteWarning(A) {
    var habits = new Promise(function (res) {
      var t = setTimeout(function () { res(true); }, 2000);
      // C31: never leave anything out. Habits are listed when allowed, when rows remain (has_data), and whenever the
      // answer is unknown: no answer in 2 s, or habit_me failed
      habitsAllowed(A).then(function (ok) { var u = A && A.user && A.user() ? A.user().id : null; clearTimeout(t); res(!!ok || !!(u && (habitsData[u] || habitsUnknown[u]))); }, function () { clearTimeout(t); res(true); });
    });
    return habits.then(function (h) {
      var items = ["saved results", "weigh-ins with their notes and tags", "your goals"];
      if (A && A.photos) items.push("body measurements", "progress photos");
      // XP is named on its own: XP rewards (a weigh-in, a measurement, the profile, a first result) need no habit, so a
      // removed tester can have XP and no habits. XP is stored only while Habits is open to the account, and any XP row
      // makes habit_me's has_data true, so h covers every account that can have XP (A21a)
      if (h) items.push("habits and check-ins", "your XP and XP rewards");
      if (REMINDERS_LIVE) items.push("reminder devices");
      if (A && typeof A.hasHealthConsent === "function") items.push("your consent records");   // the consent records exist (X6)
      items.push("your name and character");
      return "<b>This permanently deletes your account and everything in it:</b> " + esc(listWords(items)) + ". It can&rsquo;t be undone.";
    });
  }
  // unknown: an answer was lost (no answer although online, or a 5xx or non-JSON reply without an error), so the
  // account may already be deleted; it stays set until a definite answer comes, across taps
  var deleteState = { uid: null, removed: 0, signInLeft: false, unknown: false };
  var DELETE_RETRY_MS = 1200;                             // the pause before the one automatic second try
  function deleteAccount(A, o) {
    o = o || {};
    var btn = o.btn, box = o.sheet, msg = box && box.querySelector(".mb-err"), label = btn ? btn.textContent : "";
    var uid = A && A.user && A.user() ? A.user().id : null;
    if (deleteState.uid !== uid) deleteState = { uid: uid, removed: 0, signInLeft: false, unknown: false };
    if (btn) { btn.disabled = true; btn.textContent = "Deleting\u2026"; }
    if (msg) msg.hidden = true;
    function failed(stage, status, text) {
      if (window.BMReport) { try { window.BMReport("account_delete", { stage: stage, status: status }); } catch (e) {} }
      if (btn) { btn.disabled = false; btn.textContent = label; }
      if (msg) { msg.hidden = false; msg.textContent = text; }
      // disabling the button dropped keyboard focus to the page: give it back, unless the person has moved on
      var at = document.activeElement;
      if (btn && btn.isConnected && (!at || at === document.body || at === btn)) { try { btn.focus({ preventScroll: true }); } catch (e) { btn.focus(); } }
      return { ok: false, stage: stage, status: status };
    }
    function done() {
      A.forget();
      if (A.clearHabitsLocal) A.clearHabitsLocal();
      try { sessionStorage.setItem("bm.toast", DELETE_COPY.done); } catch (e) {}
      forget();
      return Promise.resolve().then(function () { return A.signOut({ skipHooks: true }); }).catch(function () {})
        .then(function () { location.replace("/"); return { ok: true }; });
    }
    // One automatic second try, only when the answer can't be trusted to mean "not deleted": no answer although the
    // device is online (the request may have arrived), a 5xx, or a reply that isn't JSON (a gateway's timeout page).
    // Never for a 4xx: those are definite. The server makes a repeat safe (it answers already:true once it's done).
    function send(tok) {
      return fetch("/api/account/delete", { method: "POST", cache: "no-store", headers: { authorization: "Bearer " + tok, "content-type": "application/json" }, body: "{}" })
        .then(function (r) { return r.json().then(function (b) { return { status: r.status, body: b && typeof b === "object" ? b : {}, json: !!b && typeof b === "object" }; }, function () { return { status: r.status, body: {}, json: false }; }); });
    }
    function again(res) { return !res ? navigator.onLine !== false : res.status >= 500 || (!res.json && res.status < 400); }
    // an answer that says nothing about the account: none, or a 5xx or non-JSON reply (not a 4xx: those are definite)
    // without an error
    function lost(res) { return !res || ((res.status >= 500 || (!res.json && res.status < 400)) && !res.body.error); }
    var unknownFirst = false;                             // the first answer said nothing we can trust about what it removed
    return Promise.resolve().then(function () { return uid ? A.accessToken() : null; }).then(function (tok) {
      if (!tok) return { status: 401, body: {} };
      return send(tok).then(null, function () { return null; }).then(function (first) {
        if (!again(first)) { if (!first) throw new Error("offline"); return first; }
        unknownFirst = !first || !first.json;
        if (lost(first)) deleteState.unknown = true;
        if (first) deleteState.removed += Math.max(0, +first.body.removed || 0);   // files the first try removed still count
        if (first && first.body.error === "auth_delete_failed") deleteState.signInLeft = true;
        // its own report name: the monitor sends each name once per page, so the failure that may follow still gets through
        if (window.BMReport) { try { window.BMReport("account_delete_retry", { stage: "retry", status: first ? first.status : 0 }); } catch (e) {} }
        return new Promise(function (r) { setTimeout(r, DELETE_RETRY_MS); }).then(function () { return send(tok); });
      });
    }).then(function (res) {
      var b = res.body, m = contact();
      if (res.status === 200 && b.deleted === true) return done();
      // a try after "couldn't finish closing your sign-in", or after an answer that was lost: the account is already
      // gone, so its token is refused
      if (res.status === 401 && (deleteState.signInLeft || deleteState.unknown)) return done();
      deleteState.unknown = lost(res);                    // a definite answer settles it; another lost one keeps it unknown
      deleteState.removed += Math.max(0, +b.removed || 0);
      if (b.error === "auth_delete_failed") { deleteState.signInLeft = true; return failed(b.error, res.status, DELETE_COPY.signIn(m)); }
      var stage = b.error || "http";
      if (deleteState.unknown) return failed(stage, res.status, DELETE_COPY.unknown(m));   // never "wasn't deleted" or "nothing was removed"
      if (deleteState.removed > 0) return failed(stage, res.status, b.error === "wipe_failed" ? DELETE_COPY.somePhotos(m) : DELETE_COPY.photosOnly(m));
      // removed unknown (a second gateway page, a 500 with no body) or 0: after an unknown first try, photos may be gone
      if (unknownFirst && A.photos && !(+b.removed > 0)) return failed(stage, res.status, DELETE_COPY.unsure(m));
      return failed(stage, res.status, DELETE_COPY.nothing(m));
    }, function (e) {
      // the second try got no answer after a lost first one: the account may be gone (offline: say so instead)
      if (deleteState.unknown && !(e && e.message === "offline")) return failed("network", 0, DELETE_COPY.unknown(contact()));
      return failed("network", 0, DELETE_COPY.offline());   // no answer: we can't say what happened, only how to go on
    });
  }
  // The confirm sheet: what will be deleted, then type DELETE. From Settings it also offers the data download first.
  function openDelete(A, o) {
    o = o || {};
    return deleteWarning(A).then(function (warn) {
      var sh = sheet('<div class="pf-zap"><p class="mb-body">' + warn + (o.settings ? ' <a class="mb-link" href="/profile/?view=privacy">Download your data first</a>.' : "") + "</p>" +
        '<label class="mb-nl" for="pf-confirm" style="display:block">Type DELETE to confirm</label>' +
        '<input id="pf-confirm" class="mb-note-in" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="DELETE">' +
        '<button type="button" class="mb-btn" data-act="acct-yes" disabled style="background:#f3d6dc;box-shadow:0 4px 0 #d9a3ae">Delete my account</button>' +
        '<p class="mb-err" role="alert" hidden></p></div>', { title: "Delete my account" });
      var d = sh.el;
      d.addEventListener("input", function (e) { if (e.target.id === "pf-confirm") d.querySelector("[data-act=acct-yes]").disabled = e.target.value.trim().toUpperCase() !== "DELETE"; });
      d.addEventListener("click", function (e) { var b = e.target.closest && e.target.closest("[data-act=acct-yes]"); if (b && !b.disabled) deleteAccount(A, { btn: b, sheet: d }); });
      return sh;
    });
  }

  window.BMMembers = { whenStill: whenStill, put: put, memberAllowed: memberAllowed, inviteOnly: inviteOnly, deleteAccount: deleteAccount, deleteWarning: deleteWarning, openDelete: openDelete, DELETE_COPY: DELETE_COPY, early: early, holding: holding, announce: announce, shell: shell, unshell: unshell, sheet: sheet, logWeight: logWeight, weightRuler: weightRuler, weightRef: weightRef, plausText: plausText, errKind: errKind, errText: errText, habitsAllowed: habitsAllowed, growMark: growMark, growIn: growIn, ICON: ICON, lic: lic, setLeaveGuard: setLeaveGuard };
  early();
})();

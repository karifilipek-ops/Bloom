// All the words on the Trending Weight Tracker, in one place, so they can be rewritten without touching the code.
// Entries that are functions fill in numbers; keep their arguments, change the words around them.
// Weights arrive already formatted with their unit (e.g. "182.4 lb").
window.BM_WEIGHT_COPY = {
  title: "Trending Weight Tracker",
  intro: "Your scale bounces a few pounds a day from water, salt, carbs and digestion. Log your weigh-ins and this shows your trend weight: the best estimate of what you actually weigh under the noise.",
  notAvailable: "This tool isn’t available yet.",

  // Apple Health sync (iPhone)
  hkTitle: "Apple Health",
  hkPitch: "Pull in weigh-ins from your scale",
  hkConnect: "Connect Apple Health",
  hkNote: "iPhone only. Takes about 15 seconds.",
  hkHaveIt: "Already added the shortcut? Sync now",
  hkNotNow: "Not now",
  hkSync: "Sync",
  hkLast: function (t) { return "Last synced from Apple Health: " + t; },
  hkNever: "not yet",
  agoNow: "just now",
  agoMin: function (m) { return m + " min ago"; },
  agoHr: function (h) { return h === 1 ? "1 hour ago" : h + " hours ago"; },
  agoDay: function (d) { return d === 1 ? "yesterday" : d + " days ago"; },
  hkNew: function (n) { return n === 1 ? "1 new weigh-in from Apple Health" : n + " new weigh-ins from Apple Health"; },
  hkNone: "You’re up to date. No new weigh-ins in Apple Health.",
  hkBad: "Couldn’t read what Apple Health sent. Try Sync again.",
  hkNoApp: "Shortcuts didn’t open? Check the Shortcuts app is on your iPhone and the shortcut is named “Bodymath Sync”.",
  hkNoLink: "The Apple Health shortcut isn’t ready yet. Check back soon.",
  // hkAsk: approved by Tony 2026-12-19 (A7 batch 2)
  hkAsk: function (n) { return n === 1 ? "Add 1 weigh-in from Apple Health?" : "Add " + n.toLocaleString("en-US") + " weigh-ins from Apple Health?"; },

  // the landing page (signed out, nothing saved yet)
  landHook: "See the progress your daily weigh-ins can hide",
  landIntro: "Capture daily fluctuations to calculate your weight trends, make more informed adjustments, and better predict when you could reach your goals.",
  landCta: "Create a profile",
  landCtaNote: "Sign in with Google. Your history stays in your profile.",
  landExample: "Example",
  landWhyTitle: "What it does",
  landPoints: [
    ["See your real weight.", "A trend line filters out the daily bounce, so one salty dinner doesn’t look like a setback."],
    ["Predictions.", "Where you’ll be in 7 and 30 days, and how many days until you hit your goal."],
    ["Know your pace.", "How many pounds a week you’re really losing or gaining, measured from your trend, not two random weigh-ins."],
    ["A logbook with notes.", "Jot down “late dinner” or “poor sleep” and see why a day jumped."],
    ["Bring your history.", "Import your weigh-ins from Apple Health or a CSV, in lb or kg."],
    ["Private.", "Your weights and notes are never sent to analytics."]
  ],

  // demo (before any weigh-ins)
  demoLabel: "Example: 90 days of real-looking weigh-ins",
  demoScale: "Scale weight",
  demoTrend: "Trend",
  demoCaption: "The dots jump around. The trend line shows what’s really happening.",

  // where it's saved
  savedLocalOnly: "Saved on this device only.",
  inApp: function (app) { return "You’re in " + app + "’s browser. Weigh-ins saved here stay in " + app + " and won’t carry over. Open this page in Safari or Chrome instead."; },
  copyLink: "Copy link",
  linkCopied: "Link copied",
  uploaded: function (n) { return n === 1 ? "Your weigh-in from this device is now in your profile." : n + " weigh-ins from this device are now in your profile."; },
  // weigh-ins saved on this device before signing in (the Weight tab's Add / Skip prompt)
  localRemoveQ: function (n) { return "Remove " + n + " weigh-in" + (n === 1 ? "" : "s") + " from this device? This can’t be undone."; },
  localRemoveYes: "Remove from this device",
  localKeep: "Keep them",
  localExport: "Export them first",
  localRemoved: "Skipped. They were removed from this device.",
  localAddFailed: "Couldn’t add them just now. They’re still on this device. Try again.",
  // after Add: rows the account can't take (an impossible date or weight, a date after today, a second entry for the
  // same date) are left out and counted (n = 0 sentence included): approved by Tony 2026-12-19 (A7 batch 2).
  uploadedSkipped: function (n, skipped) {
    var head = n === 1 ? "Your weigh-in from this device is now in your profile." : n + " weigh-ins from this device are now in your profile.";
    if (!skipped) return head;
    if (!n) return skipped + " weigh-in" + (skipped === 1 ? "" : "s") + " from this device couldn’t be added (an impossible date or weight, or a repeat of a date) and " + (skipped === 1 ? "was" : "were") + " left out.";
    return head + " " + skipped + " couldn’t be added (an impossible date or weight, or a repeat of a date) and " + (skipped === 1 ? "was" : "were") + " left out.";
  },

  // quick log
  logTitle: "Log a weigh-in",
  logWeight: "Log weight",
  hide: "Hide",
  date: "Date",
  weight: "Weight",
  addNote: "Add a note",
  hideNote: "Hide note",
  notes: "Notes",
  notePlaceholder: "Optional: late dinner, travel, bad sleep…",
  save: "Save",
  saving: "Saving…",
  saved: "Weigh-in saved.",
  updated: "Weigh-in updated.",
  replaces: function (w) { return "You already have " + w + " for this date. Saving replaces it."; },
  enterWeight: "Enter a weight.",
  slideHint: "Slide, or tap the number to type.",   // under the weight ruler, before a weight is set
  setWeight: "Set your weight first.",              // Save without one
  futureDate: "That date is in the future.",
  saveFailed: "Couldn’t save just now. Try again.",
  // the database refused the value or the date (BMMembers.errText picks these; a lost connection keeps the message above)
  errValidation: "That weight or date can’t be saved. Check it and try again.",
  errFuture: "That date is in the future. Pick today or earlier.",
  // the first load of the tracker failed (offline, a server error); a background refresh never shows this
  loadFailed: "Couldn’t load your weigh-ins. Check your connection and try again.",   // W2 (plan wording, A8)
  tryAgain: "Try again",   // W2 (plan wording, A8)
  // a weigh-in far from the trend, or a likely lb/kg mix-up: asked once, a second tap saves (amounts arrive formatted
  // with their unit, e.g. "20.0 lb"; up: above the trend, else below)
  plausJump: function (amt, ref, up) { return "That’s " + amt + (up ? " above" : " below") + " your trend (" + ref + "). Save anyway?"; },   // W2 (plan wording, A8); the "below" mirror: approved by the lead for Tony 2026-12-19 (A7 batch 3)
  plausUnit: function (w) { return "Did you mean " + w + "?"; },   // W2 (plan wording, A8)
  useUnit: function (u) { return "Use " + u; },   // W2 (plan wording, A8)
  saveAnyway: "Save anyway",   // W2 (plan wording, A8)
  // the weigh-in sheet in edit mode, another date picked that has no entry yet (days arrive formatted, e.g. "Dec 5")
  editNewDate: function (newDay, oldDay) { return "This adds a new entry for " + newDay + ". Your " + oldDay + " entry stays."; },   // W2 (plan wording, A8)
  notesNotice: "Notes are saved to your profile. Only you can see them, and you can delete them anytime.",

  // tags (keys are stored; labels can change freely)
  tags: {
    high_sodium: "High-sodium meal", late_dinner: "Late dinner", travel: "Travel", alcohol: "Alcohol",
    poor_sleep: "Poor sleep", hard_training: "Hard training", supplement_change: "Started or stopped a supplement",
    medication_change: "Started or stopped a medication", period: "Period"
  },

  // past weigh-ins and import
  pastTitle: "Add past weigh-ins, or import from Apple Health or a CSV",
  addRow: "Add another row",
  saveRows: "Save these",
  rowsSaved: function (n) { return n === 1 ? "1 weigh-in saved." : n + " weigh-ins saved."; },
  pastRowBad: function (row, u) {                          // the first row that can't be saved; = BMWeightValidate.okDate and BOUNDS
    return "Row " + row + ": pick a date on or before today and a weight between " + (u === "kg" ? "20 and 700 kg." : "44 and 1,499 lb.");
  },
  importTitle: "Import a CSV or Apple Health",
  importHealth: "From Apple Health: open the Health app, tap your picture (top right), then Export All Health Data. Save it to Files, tap the zip to unzip it, then choose export.xml here.",
  importReading: function (p) { return "Reading your Apple Health export… " + p + "%"; },
  importFoundHealth: function (n) { return "Found " + n + (n === 1 ? " day" : " days") + " of weigh-ins in Apple Health (the first one each day)."; },
  importNoHealth: "No weigh-ins found in that file. Choose export.xml from the unzipped apple_health_export folder.",
  importUnzip: "That’s the zip. Open it in Files (tap it once to unzip), then choose export.xml from the apple_health_export folder.",
  importHelp: "A file with a date column and a weight column. Headers are optional. Dates like 2026-03-04 work best.",
  importPick: "Choose a file",
  importOr: "or paste it here",
  importPreview: "Check before saving",
  importNew: "new",
  importCheck: "check",   // W2 (plan wording, A8): a row far from the trend, or a likely lb/kg mix-up
  importReplaces: "replaces",
  importUnit: "These weights are in",
  importAmbiguous: "Some dates could be read two ways. Which comes first?",
  monthFirst: "Month first (03/04 = Mar 4)",
  dayFirst: "Day first (03/04 = 3 Apr)",
  importSkipped: function (n) { return n === 1 ? "1 line couldn’t be read and will be skipped." : n + " lines couldn’t be read and will be skipped."; },
  // W5: lines whose date the database would refuse (no such day, before 2000, after today): approved by Tony 2026-12-19 (A7 batch 2).
  importBadDates: function (n) { return n === 1 ? "1 line has a date before 2000, in the future or that doesn’t exist, and will be skipped." : n.toLocaleString("en-US") + " lines have a date before 2000, in the future or that doesn’t exist, and will be skipped."; },
  dateOrder: "Date order",   // approved by Tony 2026-12-19 (A7 batch 2)
  importSave: function (n) { return n === 1 ? "Import 1 weigh-in" : "Import " + n + " weigh-ins"; },
  // importProgress and importPartial: approved by Tony 2026-12-19 (A7 batch 2)
  importProgress: function (n, total) { return "Importing… " + n.toLocaleString("en-US") + " of " + total.toLocaleString("en-US"); },
  importPartial: function (n, total) { return "Saved " + n.toLocaleString("en-US") + " of " + total.toLocaleString("en-US") + ". Try again to finish."; },
  importNothing: "No weigh-ins found. Check the file has a date and a weight on each line.",
  cancel: "Cancel",

  // trend card
  trendTitle: "Weight trend",
  unitPerWeek: function (u) { return u + " per week"; },
  latestShort: "Latest",
  rateShort: "Per week",
  wk: "wk",
  soon: "soon",
  down: "down",
  up: "up",
  noChange: "no change",
  startAt: function (w) { return "Start " + w; },
  legendDaily: "Daily weight",
  legendFill: { lose: "Weight lost", gain: "Weight gained", none: "Change since start" },
  low30: "30-day low",
  daysAgo: function (n) { return n === 0 ? "today" : n === 1 ? "yesterday" : n + " days ago"; },
  chartRange: "Chart range",
  legendGood: "Toward goal",
  legendBad: "Away",
  latest: function (w, day) { return "Last weigh-in: " + w + " on " + day; },
  perWeek: "per week",
  rateLocked: function (more, days) {
    if (more > 0 && days > 0) return "Weekly rate shows after " + more + " more weigh-in" + (more === 1 ? "" : "s") + " and " + days + " more day" + (days === 1 ? "" : "s") + ".";
    if (more > 0) return "Weekly rate shows after " + more + " more weigh-in" + (more === 1 ? "" : "s") + ".";
    return "Weekly rate shows after " + days + " more day" + (days === 1 ? "" : "s") + " of weigh-ins.";
  },
  // when weigh-ins stop: the trend holds, its age shows from 2 days, pace and predictions hide after 14 (D30, A8)
  latestAgo: function (n) { return n + " days ago"; },
  lastWeighinAgo: function (n) { return "Your last weigh-in was " + n + " days ago."; },
  rateStale: "Log a weigh-in to update your pace.",
  predictStale: "Predictions pick up again after your next weigh-in.",
  almost: "Almost there",   // approved by Tony 2026-12-19 (A7 batch 1)
  gapAbove: function (gap) { return gap + " above your trend."; },
  gapBelow: function (gap) { return gap + " below your trend."; },
  gapOn: "Right on your trend.",
  swing: function (s) { return "Your normal swing is ±" + s + "."; },
  swingSoon: "Your normal swing shows after 10 weigh-ins.",
  steady: "Holding steady",
  recentHigh: "Recent high",
  latestWeighin: "Latest weigh-in",
  trendNow: "Trend",
  recentLow: "Recent low",
  firstTrend: "That’s your starting point. The trend sharpens with every weigh-in.",

  // goal
  goalTitle: "Goal",
  setGoal: "Set a goal",
  editGoal: "Edit goal",
  removeGoal: "Remove goal",
  noGoal: "No goal set. The tracker works fine without one.",
  modes: { lose: "Lose", gain: "Gain", maintain: "Maintain" },
  modeLabel: "I want to",
  modeLocked: function (label) { return "Set by your calorie goal (" + label + "). Change it in the Calorie Calculator."; },
  calorieGoalNames: { cut: "lose weight", bulk: "bulk", recomp: "recomp" },
  target: "Target weight",
  step: "Milestone every",
  auto: "auto",
  rangeLow: "Range from",
  rangeHigh: "to",
  goalSaved: "Goal saved.",
  goalRemoved: "Goal removed.",
  targetWrongSide: function (mode) { return mode === "lose" ? "Your target is above your trend. Set a target below it to lose." : "Your target is below your trend. Set a target above it to gain."; },
  targetMismatch: "Your calorie goal now points the other way from your target. Set a new target.",
  rangeBad: "The first number should be lower than the second.",
  weightRange: function (u) { return u === "kg" ? "Enter a weight between 20 and 700 kg." : "Enter a weight between 44 and 1,499 lb."; },   // = BMWeightValidate.BOUNDS
  stepBad: "Enter a milestone step between 0.5 and 100.",    // approved by Tony 2026-12-19 (A7 batch 1)

  // progress card
  progressTitle: { lose: "Weight loss progress", gain: "Weight gain progress", maintain: "Staying in range" },
  milestoneN: function (n, total) { return "Milestone " + n + " of " + total; },
  weekAgo: "1 week ago",
  complete: "complete",
  toGo: "to go",
  stepLine: function (w) { return "a milestone every " + w; },
  milestoneTitle: "Next milestone",
  milestoneNext: function (w) { return "Next: " + w; },
  milestoneToGo: function (amt, pct) { return amt + " to go · " + pct + "% of this step"; },
  milestoneDone: function (done, total) { return done + " of " + total + " milestones completed"; },
  goalReached: "You’ve reached your target.",
  targetLine: function (w) { return "Target: " + w; },
  inRange: function (days) { return days <= 1 ? "Your trend is inside your range." : "Your trend has been inside your range for " + days + " days."; },
  outRangeAbove: function (amt) { return "Your trend is " + amt + " above your range."; },
  outRangeBelow: function (amt) { return "Your trend is " + amt + " below your range."; },
  rangeLine: function (lo, hi) { return "Range: " + lo + " to " + hi; },

  // change card
  changeTitle: "Change in trend",
  change7: "7 days",
  change30: "30 days",
  change90: "90 days",
  changeStart: "Since start",
  notYet: "Not yet",

  // chart card
  chartTitle: "Chart",
  ranges: { "7": "7D", "30": "30D", "90": "90D", "365": "1Y" },
  legendScale: "Weigh-in",
  legendTrend: "Trend",
  legendSwing: "Normal swing",
  tipWeighin: "Weigh-in",
  tipTrend: "Trend",
  tipNoWeighin: "No weigh-in",

  // logbook
  logbookTitle: "Logbook",
  colDate: "Date", colWeighin: "Weight", colTrend: "Trend", colRate: "Weekly rate", colNote: "Notes",
  hasNote: "Has a note",
  edit: "Edit",
  del: "Delete",
  confirmDelete: function (day) { return "Delete the weigh-in from " + day + "?"; },
  deleted: "Weigh-in deleted.",
  showMore: "Show more",

  // predictions
  predictTitle: "Predictions",
  predWeight: "Weight",
  currentTrend: "Current trend",
  pace: "Pace",
  daysAway: function (d) { return d === 1 ? "1 day" : d + " days"; },
  inDays: function (d) { return "In " + d + " days"; },
  todayLabel: "Today",
  howLong: function (d) { return d < 14 ? d + (d === 1 ? " day" : " days") : d < 70 ? "about " + Math.round(d / 7) + " weeks" : "about " + Math.round(d / 30.4) + " months"; },
  predictHead: function (w, t) { return "At this pace you’ll reach " + w + " in " + t + "."; },
  currentRate: "Current",
  overallRate: "Overall",
  overallSoon: "Your overall rate shows after two weeks of weigh-ins.",
  predictLead: function (r) { return "At " + r + " a week, here’s when your trend gets there:"; },
  predictBasis: "Rate to predict with",
  atRate: function (r) { return "At " + r; },
  notToward: "At this rate your trend isn’t heading toward your goal yet, so there’s no date to show.",
  nextMilestone: "Next milestone",
  milestoneLabel: function (n) { return "Milestone " + n; },
  goalLabel: "Your goal",
  inWeeks: function (w) { var d = Math.round(w * 7); return d <= 1 ? "about a day" : d < 14 ? "in " + d + " days" : "in " + Math.round(w) + " weeks"; },
  predictNote: "Days to get there at your current pace. An estimate, not a promise.",
  predictNoteNoGoal: "Where your trend would be at your current pace. An estimate, not a promise. Set a goal to see milestones.",

  // the charts' text alternatives (aria-label), and the link from the local chart to the logbook
  // W3 (plan wording, A8)
  chartSummary: function (span, from, to, u, change, latest, latestDay) {
    return "Weight trend, last " + span + (span === 1 ? " day" : " days") + ": " + from + " to " + to + " " + u + ", " + change + ". Latest weigh-in " + latest + " on " + latestDay + ".";
  },
  // W3 (plan wording, A8)
  predictSummary: function (rate, in7, in30) { return "At " + rate + " a week: " + in7 + " in 7 days, " + in30 + " in 30 days."; },
  // W3 (plan wording, A8)
  seeAllWeighins: "See all weigh-ins",
  // W3: approved by the lead for Tony 2026-12-19 (A7 batch 3)
  exampleSummary: function (s) { return "Example chart, not your data. " + s; },

  // signed out: the landing's note under "Start tracking free", the way to try it without an account, and (saved on
  // this device) what browsers can do to the data. The four storageRisk parts read as one sentence:
  // storageRisk + " " + storageRiskSignIn + storageRiskOr + storageRiskExport + storageRiskEnd (the two links inline).
  // W6 (plan wording, A8)
  landCtaNoteFree: "Free · Sign in to keep it on every device",
  // W6 (plan wording, A8)
  tryLocal: "Or try it on this device first",
  // W6 (plan wording, A8)
  storageRisk: "Saved on this device only. Browsers can clear it (Safari after 7 days without a visit).",
  storageRiskSignIn: "Sign in to keep it",
  storageRiskOr: ", or ",
  storageRiskExport: "export a CSV",
  storageRiskEnd: ".",

  // export
  exportCsv: "Export CSV",
  exportEmpty: "Nothing to export yet.",
  // inside Instagram's or TikTok's browser (no downloads there): the export sheet copies the same CSV as text
  exportInApp: "Downloads don’t work inside Instagram or TikTok. Copy your weigh-ins as text, or open this page in Safari or Chrome to download a file.",   // W4 (plan wording, A8)
  copyAsText: "Copy as text",   // W4 (plan wording, A8)
  copiedN: function (n) { return n === 1 ? "Copied 1 weigh-in." : "Copied " + n + " weigh-ins."; },   // W4 (plan wording, A8); "1 weigh-in" is the same sentence for one
  copyFailed: "Couldn’t copy. Open this page in Safari or Chrome to download a file.",   // W4: approved by the lead for Tony 2026-12-19 (A7 batch 3)

  // units
  units: { lb: "lb", kg: "kg" }
};

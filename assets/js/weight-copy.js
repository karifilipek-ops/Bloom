// All the words on the Trending Weight Tracker, in one place, so they can be rewritten without touching the code.
// Entries that are functions fill in numbers; keep their arguments, change the words around them.
// Weights arrive already formatted with their unit (e.g. "182.4 lb").
window.BM_WEIGHT_COPY = {
  title: "Trending Weight Tracker",
  intro: "Your scale bounces a few pounds a day from water, salt, carbs and digestion. Log your weigh-ins and this shows your trend weight: the best estimate of what you actually weigh under the noise.",
  notAvailable: "This tool isn’t available yet.",
  seeCalculators: "See the calculators",

  // the landing page (signed out, nothing saved yet)
  landHook: "Up 2 lb overnight? You didn’t gain fat.",
  landIntro: "Water, salt and carbs swing the scale every day. This strips that out and shows your real weight, so you know if your diet is actually working, and how many days until you hit your goal.",
  landCta: "Create a profile",
  landCtaNote: "Sign in with Google. Your history stays in your profile.",
  landTry: "Or try it on this device first",
  landExample: "Example",
  landWhyTitle: "What it does",
  landPoints: [
    ["See your real weight.", "A trend line filters out the daily bounce, so one salty dinner doesn’t look like a setback."],
    ["Predictions.", "Where you’ll be in 7 and 30 days, and how many days until you hit your goal."],
    ["Know your pace.", "How many pounds a week you’re really losing or gaining, measured from your trend, not two random weigh-ins."],
    ["A logbook with notes.", "Jot down “late dinner” or “poor sleep” and see why a day jumped."],
    ["Bring your history.", "Add past weigh-ins or import a CSV, in lb or kg."],
    ["Private.", "Your weights and notes are never sent to analytics."]
  ],

  // demo (before any weigh-ins)
  demoLabel: "Example: 90 days of real-looking weigh-ins",
  demoScale: "Scale weight",
  demoTrend: "Trend",
  demoCaption: "The dots jump around. The trend line shows what’s really happening.",

  // where it's saved
  savedLocalSignIn: "Saved on this device only.",
  signInToKeep: "Sign in to keep it.",
  savedLocalOnly: "Saved on this device only.",
  inApp: function (app) { return "You’re in " + app + "’s browser. Weigh-ins saved here stay in " + app + " and won’t carry over. Open this page in Safari or Chrome instead."; },
  copyLink: "Copy link",
  linkCopied: "Link copied",
  uploaded: function (n) { return n === 1 ? "Your weigh-in from this device is now in your profile." : n + " weigh-ins from this device are now in your profile."; },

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
  futureDate: "That date is in the future.",
  saveFailed: "Couldn’t save just now. Try again.",
  notesNotice: "Notes are saved to your profile. Only you can see them, and you can delete them anytime.",

  // tags (keys are stored; labels can change freely)
  tags: {
    high_sodium: "High-sodium meal", late_dinner: "Late dinner", travel: "Travel", alcohol: "Alcohol",
    poor_sleep: "Poor sleep", hard_training: "Hard training", supplement_change: "Started or stopped a supplement",
    medication_change: "Started or stopped a medication", period: "Period"
  },

  // past weigh-ins and import
  pastTitle: "Add past weigh-ins or import a CSV",
  addRow: "Add another row",
  saveRows: "Save these",
  rowsSaved: function (n) { return n === 1 ? "1 weigh-in saved." : n + " weigh-ins saved."; },
  importTitle: "Import a CSV",
  importHelp: "A file with a date column and a weight column. Headers are optional. Dates like 2026-03-04 work best.",
  importPick: "Choose a CSV file",
  importOr: "or paste it here",
  importPreview: "Check before saving",
  importNew: "new",
  importReplaces: "replaces",
  importUnit: "These weights are in",
  importAmbiguous: "Some dates could be read two ways. Which comes first?",
  monthFirst: "Month first (03/04 = Mar 4)",
  dayFirst: "Day first (03/04 = 3 Apr)",
  importSkipped: function (n) { return n === 1 ? "1 line couldn’t be read and will be skipped." : n + " lines couldn’t be read and will be skipped."; },
  importSave: function (n) { return n === 1 ? "Import 1 weigh-in" : "Import " + n + " weigh-ins"; },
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
  modeLocked: function (label) { return "Set by your calorie goal (" + label + "). Change it in the TDEE calculator."; },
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

  // export
  exportCsv: "Export CSV",
  exportEmpty: "Nothing to export yet.",

  // units
  units: { lb: "lb", kg: "kg" }
};

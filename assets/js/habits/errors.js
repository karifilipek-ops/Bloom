// Bodymath Habits: what an error says to the person. errText(e, ctx) turns a Supabase / PostgREST / Auth error (or a
// network failure) into a short sentence. It never shows the raw server or auth text. Rules, in order (most specific
// first): auth error codes, auth messages, being offline, health consent (both from window.BMErrors.kind when the
// shared classifier is loaded, with a local fallback), the database's messages, a lost session, then HTTP status /
// network trouble, then a generic line.
// ctx (optional): {tzKeep: "<the account's time zone>"} on the paths that change the time zone and keep the old zone
// when the change is refused (the Progress picker and the time zone card). Without it the first-run copy is used.
// Loaded before app.js; installed as window.__habits.errText (Object.assign, so app.js's own hooks are kept), and as
// module.exports in Node (tests/habits/errors.test.js).
(function (root) {
  "use strict";

  var COPY = {
    codes: "Too many codes requested. Wait a minute and try again.",
    noAccount: "No account uses that email. Sign in with Google instead.",
    email: "Check the email address.",
    offline: "You’re offline. Not saved yet.",
    consent: "Habits needs your OK to store health info. Your habit wasn’t saved.",
    total: "You have 100 habits, counting archived ones. Delete an archived habit to add another.",
    active: "You can have 30 active habits. Archive one to add another.",
    fast: "You’re going a bit fast. Try again in a minute.",
    access: "Habits isn’t available on this account.",
    notOpen: "You changed time zone recently. You can check this day off in a few hours.",
    cooldown: "You can change your time zone again in a few hours.",
    tzFirstRun: "That time zone isn’t supported. We’ll use UTC; you can change it in Progress.",
    future: "You can check this off on the day.",
    futureWeek: "You can pause this week once it starts.",
    tooFar: "You can edit up to 400 days back.",
    beforeStart: "This habit hadn’t started yet on that day.",
    archived: "This habit is archived.",
    gone: "That habit is gone. It may have been deleted on another device.",
    undoToday: "You can only undo an archive on the same day. Start it again instead.",
    weekly: "Pick 1 to 7 days a week.",
    changed: "This habit changed on another device. Reload to see it.",
    complete: "It’s already done. Undo it first.",
    amount: "That amount doesn’t look right. Check it and try again.",
    pushOff: "Reminders aren’t available right now.",
    deviceGone: "This device isn’t set up for reminders. Turn reminders on again.",
    signIn: "You’re signed out. Sign in again to keep going.",
    history: "Couldn’t load all of your history. Try again.",
    connection: "Couldn’t save. Check your connection and try again.",
    generic: "Something went wrong. Try again."
  };

  // the zone's city name ("America/New_York" -> "New York"); the same rule as logic.js tzLabel
  function tzLabel(tz) { if (tz === "UTC") return "UTC"; var c = String(tz).split("/"); return c[c.length - 1].replace(/_/g, " "); }
  function tzKept(ctx) { return "That time zone isn’t supported. Your habits stay on " + tzLabel(ctx.tzKeep) + " time."; }

  // [test on the message, copy] in order; the first match wins. The time zone ceiling ('time zone changed recently: date
  // not open yet') comes before the cooldown ('time zone changed recently'), and the 100-habit total before the
  // 30-active limit ('too many habits'), because each later message is part of the earlier one.
  var AUTH_MESSAGES = [
    [/rate limit|only request this after/i, COPY.codes],
    [/signups? not allowed/i, COPY.noAccount],
    [/invalid.*email/i, COPY.email]
  ];
  var MESSAGES = [
    [/too many habits in total/, COPY.total],
    [/too many habits/, COPY.active],
    [/too many requests|too many test notifications/, COPY.fast],
    [/habits unavailable/, COPY.access],
    [/date not open yet/, COPY.notOpen],
    [/time zone changed recently/, COPY.cooldown],
    [/invalid time zone/, function (ctx) { return ctx && ctx.tzKeep ? tzKept(ctx) : COPY.tzFirstRun; }],
    [/future dates/, COPY.future],
    [/future weeks/, COPY.futureWeek],
    [/too far back/, COPY.tooFar],
    [/before this habit started/, COPY.beforeStart],
    [/habit is archived/, COPY.archived],
    [/habit not found/, COPY.gone],
    [/can only undo today/, COPY.undoToday],
    [/weekly target must be 1-7/, COPY.weekly],
    [/changed elsewhere/, COPY.changed],
    [/already complete/, COPY.complete],
    [/invalid amount/, COPY.amount],
    [/push disabled/, COPY.pushOff],
    [/this device is not connected/, COPY.deviceGone],
    [/not signed in/, COPY.signIn]
  ];
  var AUTH_CODES = {
    over_email_send_rate_limit: COPY.codes, over_request_rate_limit: COPY.codes,
    otp_disabled: COPY.noAccount, signup_disabled: COPY.noAccount,
    email_address_invalid: COPY.email
  };

  function isOffline(e) {
    if (e && e.offline) return true;
    try { return typeof navigator !== "undefined" && navigator.onLine === false; } catch (x) { return false; }
  }
  function isNetwork(e, m) {
    var s = e && typeof e.status === "number" ? e.status : null;
    if (s === 0 || s === 408 || (s != null && s >= 500)) return true;
    return (e && e.name === "TypeError") || /failed to fetch|networkerror|load failed|fetch failed|network request failed/i.test(m);
  }

  function errText(e, ctx) {
    if (!e) return COPY.generic;
    var m = typeof e === "string" ? e : String(e.message || e.error_description || e.msg || "");
    var code = typeof e === "object" && e.code != null ? String(e.code) : "";
    if (AUTH_CODES[code]) return AUTH_CODES[code];
    if (code === "history_too_large") return COPY.history;   // data.js: the history needs more requests than it may make
    for (var a = 0; a < AUTH_MESSAGES.length; a++) if (AUTH_MESSAGES[a][0].test(m)) return AUTH_MESSAGES[a][1];
    // the shared classifier (assets/js/sb-errors.js), when the page has it: offline and consent read the same everywhere
    var kind = null;
    try { kind = root.BMErrors && typeof root.BMErrors.kind === "function" ? root.BMErrors.kind(e) : null; } catch (x) { kind = null; }
    if (kind === "offline" || isOffline(e)) return COPY.offline;
    if (kind === "consent" || /consent_required/.test(m) || /consent_required/.test(String(e.hint || ""))) return COPY.consent;
    for (var i = 0; i < MESSAGES.length; i++) {
      if (MESSAGES[i][0].test(m)) return typeof MESSAGES[i][1] === "function" ? MESSAGES[i][1](ctx) : MESSAGES[i][1];
    }
    // signed out or the session expired: the shared classifier's 'auth' (after the messages above, because some of them,
    // such as 'habits unavailable', also carry 42501), or without it a 401 / PostgREST's JWT codes
    var status = typeof e === "object" && typeof e.status === "number" ? e.status : null;
    if (kind === "auth" || status === 401 || /^PGRST30[0-3]$/.test(code) || /jwt expired/i.test(m)) return COPY.signIn;
    if (isNetwork(e, m)) return COPY.connection;
    return COPY.generic;
  }

  var API = { errText: errText, COPY: COPY };
  if (typeof module === "object" && module.exports) module.exports = API;
  if (typeof window !== "undefined") window.__habits = Object.assign(window.__habits || {}, { errText: errText });
})(typeof globalThis !== "undefined" ? globalThis : this);

// Unit tests for assets/js/habits/errors.js: every server and auth error the Habits page can meet maps to its own short
// sentence, in the table's order, and no output ever carries raw server or auth text.
"use strict";
const { errText } = require("../../assets/js/habits/errors.js");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const outputs = [];
const is = (e, ctx, want, m) => { const got = errText(e, ctx); outputs.push(got); ok(got === want, m + (got === want ? "" : `  (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`)); };
const err = (message, extra) => Object.assign(new Error(message), extra || {});

const CODES = "Too many codes requested. Wait a minute and try again.";
console.log("Auth: codes first, then messages");
is({ code: "over_email_send_rate_limit", message: "For security purposes, you can only request this after 37 seconds.", status: 429 }, null, CODES, "OTP throttle by code (with Supabase's message and status 429)");
is({ code: "over_email_send_rate_limit", message: "For security purposes, you can only request this after 37 seconds." }, null, CODES, "OTP throttle by code");
is({ message: "For security purposes, you can only request this after 37 seconds." }, null, CODES, "OTP throttle by the 'only request this after' message, no code");
is({ code: "over_request_rate_limit", message: "Request rate limit reached" }, null, CODES, "request rate limit by code");
is(err("Email rate limit exceeded"), null, CODES, "'rate limit' message");
is({ code: "otp_disabled", message: "Signups not allowed for otp" }, null, "No account uses that email. Sign in with Google instead.", "otp_disabled code");
is({ code: "signup_disabled", message: "x" }, null, "No account uses that email. Sign in with Google instead.", "signup_disabled code");
is(err("Signups not allowed for this instance"), null, "No account uses that email. Sign in with Google instead.", "'signups not allowed' message");
is(err("Signup not allowed"), null, "No account uses that email. Sign in with Google instead.", "'signup not allowed' message");
is({ code: "email_address_invalid", message: "Email address \"x\" is invalid" }, null, "Check the email address.", "email_address_invalid code");
is(err("Invalid email address format"), null, "Check the email address.", "'invalid ... email' message");

console.log("Offline and consent");
is(err("Failed to fetch", { offline: true }), null, "You’re offline. Not saved yet.", "offline (the request never left)");
is({ message: "consent_required", code: "P0001" }, null, "Habits needs your OK to store health info. Your habit wasn’t saved.", "consent_required (P0001): the consent copy, not the generic line");
is({ message: "new row violates check", hint: "consent_required", code: "P0001" }, null, "Habits needs your OK to store health info. Your habit wasn’t saved.", "consent_required in the hint");

console.log("Server messages");
const TOTAL = "You have 100 habits, counting archived ones. Delete an archived habit to add another.", ACTIVE = "You can have 30 active habits. Archive one to add another.";
is({ message: "too many habits in total", code: "54000" }, null, TOTAL, "too many habits in total -> the 100-habit copy");
is({ message: "too many habits", code: "54000" }, null, ACTIVE, "too many habits -> the 30-active copy");
ok(errText({ message: "too many habits in total" }) !== errText({ message: "too many habits" }), "the total and the active limit read differently");
is({ message: "too many requests", code: "54000" }, null, "You’re going a bit fast. Try again in a minute.", "too many requests");
is({ message: "habits unavailable", code: "42501" }, null, "Habits isn’t available on this account.", "habits unavailable");
const NOT_OPEN = "You changed time zone recently. You can check this day off in a few hours.";
is({ message: "time zone changed recently: date not open yet", code: "22023" }, null, NOT_OPEN, "the time zone ceiling has its own copy");
ok(errText({ message: "time zone changed recently: date not open yet" }) !== "You can change your time zone again in a few hours." &&
   errText({ message: "time zone changed recently: date not open yet" }) !== "You can check this off on the day.", "the ceiling is neither the cooldown copy nor the future-date copy");
is({ message: "time zone changed recently", code: "22023" }, null, "You can change your time zone again in a few hours.", "time zone cooldown");
is({ message: "invalid time zone", code: "22023" }, { tzKeep: "America/New_York" }, "That time zone isn’t supported. Your habits stay on New York time.", "invalid time zone on a change path keeps the old zone (New York)");
is({ message: "invalid time zone", code: "22023" }, { tzKeep: "UTC" }, "That time zone isn’t supported. Your habits stay on UTC time.", "invalid time zone, kept zone UTC");
is({ message: "invalid time zone", code: "22023" }, null, "That time zone isn’t supported. We’ll use UTC; you can change it in Progress.", "invalid time zone on first run: the UTC copy");
is({ message: "invalid time zone" }, {}, "That time zone isn’t supported. We’ll use UTC; you can change it in Progress.", "invalid time zone with an empty context: the UTC copy");
is({ message: "future dates can't be logged yet", code: "22023" }, null, "You can check this off on the day.", "future date");
is({ message: "too far back", code: "22023" }, null, "You can edit up to 400 days back.", "too far back");
is({ message: "before this habit started", code: "22023" }, null, "This habit hadn’t started yet on that day.", "before this habit started");
is({ message: "habit is archived", code: "22023" }, null, "This habit is archived.", "habit is archived");
is({ message: "habit not found", code: "P0002" }, null, "That habit is gone. It may have been deleted on another device.", "habit not found");
is({ message: "can only undo today", code: "22023" }, null, "You can only undo an archive on the same day. Start it again instead.", "can only undo today");
is({ message: "weekly target must be 1-7", code: "22023" }, null, "Pick 1 to 7 days a week.", "weekly target must be 1-7");
is({ message: "habit changed elsewhere; reload", code: "40001" }, null, "This habit changed on another device. Reload to see it.", "changed elsewhere");
is({ message: "already complete; undo it first", code: "22023" }, null, "It’s already done. Undo it first.", "already complete (curly apostrophe)");
is({ message: "future weeks can't be paused yet", code: "22023" }, null, "You can pause this week once it starts.", "future week -> the pause copy, not the check-off copy");
ok(errText({ message: "future weeks can't be paused yet" }) !== errText({ message: "future dates can't be logged yet" }), "a future week and a future date read differently");
is({ message: "too many test notifications; wait a few minutes", code: "54000" }, null, "You’re going a bit fast. Try again in a minute.", "too many test notifications -> the going-fast copy");
is({ message: "invalid amount", code: "22023" }, null, "That amount doesn’t look right. Check it and try again.", "invalid amount");
is({ message: "push disabled", code: "42501" }, null, "Reminders aren’t available right now.", "push disabled");
is({ message: "this device is not connected", code: "P0002" }, null, "This device isn’t set up for reminders. Turn reminders on again.", "this device is not connected");
const SIGNIN = "You’re signed out. Sign in again to keep going.";
is({ message: "not signed in", code: "28000" }, null, SIGNIN, "not signed in -> the sign-in-again copy");

is({ code: "history_too_large", message: "Couldn’t load all of your history. Try again." }, null, "Couldn’t load all of your history. Try again.", "data.js's history_too_large (its own copy, not the generic line)");

console.log("Status, network and everything else");
const CONN = "Couldn’t save. Check your connection and try again.";
is({ status: 503, message: "upstream down" }, null, CONN, "503 'upstream down' -> the connection copy");
is({ status: 500, message: "internal error" }, null, CONN, "500 -> the connection copy");
is({ status: 0, message: "" }, null, CONN, "status 0 -> the connection copy");
is(new TypeError("Failed to fetch"), null, CONN, "a fetch TypeError (online) -> the connection copy");
is({ message: "new row for relation \"habits\" violates check constraint \"habits_name_check\"", code: "23514" }, null, "Something went wrong. Try again.", "a raw constraint message is never shown");
is({ message: "PGRST301 JWT expired", code: "PGRST301" }, null, SIGNIN, "an expired session (PGRST301) -> the sign-in-again copy, never the code");
is({ status: 401, message: "Unauthorized" }, null, SIGNIN, "a 401 without the shared classifier -> the sign-in-again copy");
is({ message: "short" }, null, "Something went wrong. Try again.", "an unknown short message is never shown");
is(null, null, "Something went wrong. Try again.", "no error object");
is("weird string", null, "Something went wrong. Try again.", "a bare string");

console.log("Curly apostrophes");
const { COPY } = require("../../assets/js/habits/errors.js");
ok(Object.keys(COPY).every((k) => !/'/.test(COPY[k])), "no copy line uses a straight apostrophe: " + Object.keys(COPY).filter((k) => /'/.test(COPY[k])).join(", "));

console.log("The shared classifier (window.BMErrors), when the page has it");
ok(typeof globalThis.BMErrors === "undefined", "without BMErrors the table above worked on its own");
const calls = [];
globalThis.BMErrors = { kind(e) { calls.push(e); return e && e.__kind || "network"; } };
is({ message: "x", __kind: "offline" }, null, "You’re offline. Not saved yet.", "BMErrors.kind 'offline' -> the offline copy (navigator online, no offline flag)");
is({ message: "something else", __kind: "consent" }, null, "Habits needs your OK to store health info. Your habit wasn’t saved.", "BMErrors.kind 'consent' -> the consent copy even without the hint text");
is({ message: "JWT has expired", status: 403, __kind: "auth" }, null, SIGNIN, "BMErrors.kind 'auth' -> the sign-in-again copy");
is({ message: "habits unavailable", code: "42501", __kind: "auth" }, null, "Habits isn’t available on this account.", "BMErrors.kind 'auth' on 'habits unavailable' (42501) keeps the access copy");
is({ message: "push disabled", code: "42501", __kind: "auth" }, null, "Reminders aren’t available right now.", "BMErrors.kind 'auth' on 'push disabled' keeps its own copy");
is({ message: "too far back", __kind: "validation" }, null, "You can edit up to 400 days back.", "a 'validation' kind still uses the Habits copy table");
ok(calls.length === 6, `BMErrors.kind was called for each error (${calls.length})`);
globalThis.BMErrors = { kind() { throw new Error("boom"); } };
is({ message: "too far back" }, null, "You can edit up to 400 days back.", "a throwing BMErrors.kind falls back to the local rules");
delete globalThis.BMErrors;
is({ message: "x", __kind: "offline" }, null, "Something went wrong. Try again.", "after BMErrors is gone its kind is no longer used");

const RAW = /error|exception|upstream|violates|PGRST|42501|22023|P0001|consent_required|security purposes/i;
ok(outputs.length > 40 && outputs.every((o) => typeof o === "string" && o.length && !RAW.test(o)), `no output (${outputs.length}) carries raw server or auth text`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

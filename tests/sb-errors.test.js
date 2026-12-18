// Tests for assets/js/sb-errors.js (BMErrors: one error classifier for every member page, CONTRACTS C27) and the
// status it attaches, plus the weigh-in wrapper on top of it (BMMembers.errKind / errText in members.js).
// Run: node tests/sb-errors.test.js   (no installs, no network)
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const E = require("../assets/js/sb-errors.js");
let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; console.log("  ok  ", msg); } else { fail++; console.log("  FAIL", msg); } }
const on = { online: true };

console.log("1. withStatus: the HTTP status travels with the error");
{
  const err = { message: "new row violates check constraint", code: "23514", details: null, hint: null };
  const r = { error: err, status: 400, data: null };
  const e = E.withStatus(r);
  ok(e === err && e.status === 400 && e.code === "23514", "returns r.error itself with .status 400 attached");
  ok(E.withStatus({ error: { message: "x" }, status: 0 }).status === 0, "status 0 (no answer) is kept as 0");
  const frozen = Object.freeze({ message: "frozen", code: "23514" });
  const f = E.withStatus({ error: frozen, status: 400 });
  ok(f.status === 400 && f.code === "23514" && f.message === "frozen", "a frozen error comes back as a copy with the status");
  ok(E.withStatus({ error: null, status: 200 }) === null, "no error: nothing to attach");
}

console.log("2. kind(): the order is consent, offline, auth, hint, limit, validation, network");
{
  const cases = [
    [{ message: "consent_required", code: "P0001", status: 400 }, "consent"],
    [{ message: "x", hint: "consent_required", code: "42501", status: 403 }, "consent"],
    [{ message: "TypeError: Failed to fetch", code: "", status: 0 }, "offline"],
    [{ message: "FetchError: request failed", status: 0 }, "offline"],
    [Object.assign(new TypeError("Failed to fetch")), "offline"],
    [{ message: "JWT expired", code: "PGRST301", status: 401 }, "auth"],
    [{ message: "permission denied", code: "42501", status: 403 }, "auth"],
    [{ message: "x", status: 401 }, "auth"],
    [{ message: "x", status: 403 }, "auth"],
    [{ message: "logged_on is in the future", code: "23514", hint: "logged_on_future", status: 400 }, "hint"],
    [{ message: "x", code: "P0001", hint: "photo_exists", status: 409 }, "hint"],
    [{ message: "x", code: "P0001", hint: "saved_results_limit", status: 400 }, "hint"],
    [{ message: "too many", code: "54000", status: 400 }, "limit"],
    [{ message: "slow down", status: 429 }, "limit"],
    [{ message: "x", code: "23514", status: 400 }, "validation"],
    [{ message: "x", code: "22008" }, "validation"],
    [{ message: "x", code: "22007" }, "validation"],
    [{ message: "x", code: "22P02" }, "validation"],
    [{ message: "ON CONFLICT DO UPDATE command cannot affect row a second time", code: "21000", status: 500 }, "validation"],
    [{ message: "x", code: "PGRST100", status: 400 }, "validation"],
    [{ message: "x", hint: "some_other_hint", status: 422 }, "validation"],
    [{ message: "down", status: 503 }, "network"],
    [{ message: "Simulated failure", code: "XX000", status: 500 }, "network"],
    [{ message: "AbortError: The operation was aborted", name: "AbortError" }, "network"],
    [new Error("storage"), "network"],
    [null, "network"],
    ["weird", "network"],
  ];
  cases.forEach(([e, want]) => { const got = E.kind(e, on); ok(got === want, JSON.stringify(e && e.message !== undefined ? { m: e.message, code: e.code, hint: e.hint, status: e.status } : e) + " -> " + want + (got === want ? "" : " (got " + got + ")")); });
  ok(E.kind({ message: "x", code: "23514", status: 400 }, { online: false }) === "offline", "browser offline: offline, whatever the error says");
  ok(E.kind({ message: "consent_required", status: 400 }, { online: false }) === "consent", "consent still wins while offline (the order)");
  ok(E.kind({ message: "x", code: "23514", status: 400 }) === "validation", "no env: navigator.onLine is used (absent in Node: online)");
  ok(E.HINTS.length === 8 && E.HINTS.indexOf("logged_on_future") >= 0, "the 8 known hints, logged_on_future among them");
}

console.log("3. members.js narrows it for weigh-ins (errKind) and picks the words (errText)");
{
  // run members.js's two functions in a sandbox with the real BMErrors and the real weight copy
  const src = fs.readFileSync(path.join(__dirname, "../assets/js/members.js"), "utf8");
  const a = src.indexOf("  function errKind(e) {"), b = src.indexOf("  // a typed weight:");
  ok(a > 0 && b > a, "members.js defines errKind and errText");
  const copySrc = fs.readFileSync(path.join(__dirname, "../assets/js/weight-copy.js"), "utf8");
  const sandbox = { window: {} };
  vm.runInNewContext(copySrc, sandbox);
  sandbox.window.BMErrors = { kind: (e) => E.kind(e, on), withStatus: E.withStatus };
  const fns = vm.runInNewContext("(function(){" + src.slice(a, b) + "; return { errKind: errKind, errText: errText }; })()", sandbox);
  const C = sandbox.window.BM_WEIGHT_COPY, NET = "This weigh-in hasn’t been saved. Check your connection and try again.";
  const k = (e) => fns.errKind(e), t = (e) => fns.errText(e, NET);
  ok(k({ code: "23514", hint: "logged_on_future", status: 400 }) === "future" && t({ code: "23514", hint: "logged_on_future", status: 400 }) === C.errFuture, "logged_on_future -> future: '" + C.errFuture + "'");
  ok(k({ code: "23514", status: 400 }) === "validation" && t({ code: "23514", status: 400 }) === C.errValidation, "23514 -> validation: '" + C.errValidation + "'");
  ok(k({ code: "21000", status: 500 }) === "validation", "21000 (a date twice in one write) -> validation");
  ok(k({ hint: "photo_exists", status: 409 }) === "validation", "another area's hint on a weigh-in -> validation");
  ok(k({ status: 503, message: "down" }) === "network" && t({ status: 503, message: "down" }) === NET, "503 -> network: the place's own connection message");
  ok(k({ message: "TypeError: Failed to fetch", status: 0 }) === "network", "offline -> network (the same connection message)");
  ok(k({ code: "54000", status: 400 }) === "network", "limit -> network");
  ok(k({ status: 401 }) === "auth" && t({ status: 401 }) === NET, "401 -> auth, with the connection message until auth has its own");
  ok(k({ message: "consent_required", status: 400 }) === "consent" && t({ message: "consent_required" }) === NET, "consent -> consent (X6's sheet takes over), connection message meanwhile");
  ok(![{ code: "23514", status: 400, message: "new row for relation \"weight_log\" violates check constraint" }].some((e) => /relation|constraint/.test(t(e))), "never the server's own text");
  delete sandbox.window.BMErrors;
  ok(k({ code: "23514", status: 400 }) === "network", "a page without sb-errors.js: network (the old message), never a throw");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

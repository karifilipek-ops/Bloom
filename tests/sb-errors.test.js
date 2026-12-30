// Tests for assets/js/sb-errors.js (BMErrors: one error classifier for every member page, CONTRACTS C27) and the
// status it attaches. (The weigh-in wrapper on top of it, BMMembers.errKind / errText, is tested with W2.)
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

console.log("3. Storage answers, every browser's failed fetch, and the browser global");
{
  const cases = [
    [{ statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy" }, "auth"],
    [{ statusCode: "413", message: "The object exceeded the maximum allowed size" }, "validation"],
    [{ statusCode: "500", message: "Internal" }, "network"],
    [{ message: "NetworkError when attempting to fetch resource." }, "offline"],
    [{ message: "Load failed" }, "offline"],
    [{ name: "TypeError", message: "x", status: 500 }, "network"],
  ];
  cases.forEach(([e, want]) => { const got = E.kind(e, on); ok(got === want, JSON.stringify(e) + " -> " + want + (got === want ? "" : " (got " + got + ")")); });
  ok(E.withStatus({ error: { message: "x", status: 404 }, status: 400 }).status === 404, "an error that already carries a status keeps it");
  // a page: window.BMErrors, and navigator.onLine read from that window
  const load = (onLine) => { const window = { navigator: { onLine } }; vm.runInContext(fs.readFileSync(path.join(__dirname, "../assets/js/sb-errors.js"), "utf8"), vm.createContext({ window })); return window; };
  const w = load(true), off = load(false);
  ok(w.BMErrors && typeof w.BMErrors.kind === "function" && typeof w.BMErrors.withStatus === "function", "in a page it is window.BMErrors");
  ok(off.BMErrors.kind({ message: "x", code: "XX000", status: 500 }) === "offline" && w.BMErrors.kind({ message: "x", code: "XX000", status: 500 }) === "network", "in a page, navigator.onLine false makes every failure offline");
  w.BMErrors.HINTS.push("x");
  ok(w.BMErrors.HINTS.length === 9 && load(true).BMErrors.HINTS.length === 8 && E.HINTS.length === 8, "HINTS is the page's own copy");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

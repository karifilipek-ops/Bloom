// One way to tell what kind of failure a Supabase call ended in, shared by every member page (profile, character,
// tracker, photos, measurements, Habits). Pure: it reads only the error (and whether the browser says it is online).
// Area mappers call BMErrors.kind(e) first and keep their own copy tables; no page shows the server's own text.
// Browser: window.BMErrors (a plain synchronous <script> before the area scripts). Node (tests): module.exports.
//   withStatus(r)   r is a supabase-js result { error, status }. Returns r.error itself with the HTTP status attached
//                   as .status (supabase-js leaves it off the error; an error that already carries one keeps it; a
//                   frozen error comes back as a copy). No error: returns it as it is (null). Call sites:
//                   if (r.error) throw BMErrors.withStatus(r)
//   kind(e, env)    the first that applies, in this order:
//                     "consent"     message or hint consent_required
//                     "offline"     the browser is offline, or the request never got an answer: no status, and a
//                                   fetch TypeError, or a message from a failed fetch (TypeError:, FetchError:,
//                                   "Failed to fetch", "NetworkError", Safari's "Load failed")
//                     "auth"        status 401/403, code 42501 or PGRST301
//                     "hint"        e.hint is one of HINTS (the database's own named refusals)
//                     "limit"       code 54000 or status 429
//                     "validation"  code 23514, 22008, 22007, 22P02 or 21000, or any other 4xx status
//                     "network"     everything else (5xx, timeouts, aborts, unknown)
//                   The status is e.status, or Storage's e.statusCode (a string). env.online overrides
//                   navigator.onLine (tests).
(function (root, factory) {
  var api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.BMErrors = api;
})(typeof window !== "undefined" ? window : null, function (root) {
  "use strict";
  // hints the database raises on purpose; each area has copy for its own
  var HINTS = ["logged_on_future", "photo_exists", "photo_session_limit", "photo_storage_limit", "photo_future_date",
    "measure_future_date", "saved_results_limit", "calculated_at_future"];
  var VALIDATION_CODES = ["23514", "22008", "22007", "22P02", "21000"];

  function withStatus(r) {
    var e = r && r.error;
    if (!e || typeof e !== "object") return e;
    if (r.status != null && e.status == null) {
      try { e.status = r.status; } catch (x) { e = Object.assign({}, e, { status: r.status }); }
    }
    return e;
  }

  function str(x) { return x == null ? "" : String(x); }
  function online(env) {
    if (env && typeof env.online === "boolean") return env.online;
    var n = root && root.navigator;
    return !(n && n.onLine === false);
  }
  function statusOf(err) {
    var s = typeof err.status === "number" ? err.status : +err.status || 0;
    if (!s && err.statusCode != null) s = +err.statusCode || 0;   // Storage answers carry statusCode as a string
    return s;
  }
  function kind(e, env) {
    var err = e && typeof e === "object" ? e : { message: str(e) };
    var status = statusOf(err);
    var code = str(err.code), hint = str(err.hint), msg = str(err.message);
    if (hint === "consent_required" || /\bconsent_required\b/.test(msg)) return "consent";
    if (!online(env)) return "offline";
    if (!status && (err.name === "TypeError" || /^(TypeError|FetchError)\b|Failed to fetch|NetworkError|Load failed/i.test(msg))) return "offline";
    if (status === 401 || status === 403 || code === "42501" || code === "PGRST301") return "auth";
    if (hint && HINTS.indexOf(hint) >= 0) return "hint";
    if (code === "54000" || status === 429) return "limit";
    if (VALIDATION_CODES.indexOf(code) >= 0 || (status >= 400 && status < 500)) return "validation";
    return "network";
  }

  return { withStatus: withStatus, kind: kind, HINTS: HINTS.slice() };
});

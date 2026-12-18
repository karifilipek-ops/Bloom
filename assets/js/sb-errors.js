// One way to tell what kind of failure a Supabase call ended in, shared by every member page (profile, character,
// tracker, photos, measurements, Habits). Pure: it reads only the error (and whether the browser says it is online).
// Browser: window.BMErrors (loaded by a plain <script> before the area scripts). Node (tests): module.exports.
//   - withStatus(r)   r is a Supabase result { error, status }. Returns r.error with the HTTP status attached as
//                     .status (supabase-js leaves it off the error). Every call site throws through it.
//   - kind(e, env)    the first that applies, in this order:
//                       "consent"     message or hint consent_required
//                       "offline"     the browser is offline, or the request never got an answer (a fetch TypeError)
//                       "auth"        status 401/403, code 42501 or PGRST301
//                       "hint"        e.hint is one of HINTS (the database's own named refusals)
//                       "limit"       code 54000 or status 429
//                       "validation"  code 23514, 22008, 22007, 22P02 or 21000, or any other 4xx status
//                       "network"     everything else (5xx, timeouts, unknown)
//                     env.online overrides navigator.onLine (tests).
// Area mappers call kind() first and keep their own words; none of them shows the server's own text.
(function (root) {
  "use strict";
  var HINTS = ["logged_on_future", "photo_exists", "photo_session_limit", "photo_storage_limit", "photo_future_date",
               "measure_future_date", "saved_results_limit", "calculated_at_future"];
  var VALIDATION_CODES = ["23514", "22008", "22007", "22P02", "21000"];

  function withStatus(r) {
    var e = r && r.error;
    if (!e || typeof e !== "object") return e;
    if (r.status != null) {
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
  function kind(e, env) {
    var err = e && typeof e === "object" ? e : { message: str(e) };
    var status = typeof err.status === "number" ? err.status : +err.status || 0;
    var code = str(err.code), hint = str(err.hint), msg = str(err.message);
    if (hint === "consent_required" || /\bconsent_required\b/.test(msg)) return "consent";
    if (!online(env)) return "offline";
    if (err.name === "TypeError" || (!status && /^(TypeError|FetchError)\b/.test(msg))) return "offline";
    if (status === 401 || status === 403 || code === "42501" || code === "PGRST301") return "auth";
    if (hint && HINTS.indexOf(hint) >= 0) return "hint";
    if (code === "54000" || status === 429) return "limit";
    if (VALIDATION_CODES.indexOf(code) >= 0 || (status >= 400 && status < 500)) return "validation";
    return "network";
  }

  var api = { withStatus: withStatus, kind: kind, HINTS: HINTS };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BMErrors = api;
})(this);

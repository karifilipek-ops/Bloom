// One error classifier for every member page. Area mappers call BMErrors.kind(e) first and keep their
// own copy tables; no page shows raw server text.
//   BMErrors.withStatus(r)  a supabase-js result's error with the HTTP status attached: throw BMErrors.withStatus(r)
//   BMErrors.kind(e)        'consent' | 'offline' | 'auth' | 'hint' | 'limit' | 'validation' | 'network', in that order
// Loaded synchronously before the area scripts that use it. UMD: window.BMErrors in the browser, module.exports in node.
(function (root, factory) {
  var api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.BMErrors = api;
})(typeof window !== "undefined" ? window : null, function (root) {
  // hints the database raises on purpose (P0001 with a hint); each area has copy for its own
  var HINTS = ["logged_on_future", "photo_exists", "photo_session_limit", "photo_storage_limit", "photo_future_date",
    "measure_future_date", "saved_results_limit", "calculated_at_future"];
  var VALIDATION = ["23514", "22008", "22007", "22P02", "21000"];

  function withStatus(r) {
    var e = (r && r.error) || new Error("request failed");
    if (r && r.status != null && e.status == null) e.status = r.status;
    return e;
  }
  function statusOf(e) {
    var s = Number(e.status);
    if (!s && e.statusCode != null) s = Number(e.statusCode);      // Storage answers carry statusCode as a string
    return s || 0;
  }
  function offline() {
    var nav = root && root.navigator;
    return !!(nav && nav.onLine === false);
  }
  function kind(e) {
    e = e || {};
    var msg = String(e.message || ""), hint = String(e.hint || ""), code = String(e.code || ""), st = statusOf(e);
    if (hint === "consent_required" || /consent_required/.test(msg)) return "consent";
    // offline, or the browser's fetch failed before any answer came back (no status)
    if (offline() || (!st && (e.name === "TypeError" || /^TypeError\b|Failed to fetch|NetworkError|Load failed/i.test(msg)))) return "offline";
    if (st === 401 || st === 403 || code === "42501" || code === "PGRST301") return "auth";
    if (HINTS.indexOf(hint) >= 0) return "hint";
    if (code === "54000" || st === 429) return "limit";
    if (VALIDATION.indexOf(code) >= 0 || (st >= 400 && st < 500)) return "validation";
    return "network";
  }
  return { withStatus: withStatus, kind: kind, HINTS: HINTS.slice() };
});

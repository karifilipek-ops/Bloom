// Bodymath error monitor. The FIRST <script> in the <head> of every page (tests/monitor-order.test.js checks it), so
// it is listening before any other script runs. It depends on nothing and is not affected by ?notrack: these are
// operational reports, not analytics, and they carry nothing about the person.
//
// What it catches:
//   - window 'error' (capture phase): uncaught exceptions; and a <script> that failed to load, only when that script
//     is on this site and nothing handles its failure (other resources, other sites' scripts and a script with its own
//     onerror handler, such as layout.js's optional /api/habits/env, are ignored; a required loader calls BMReport:
//     docs/ops.md, "Script loads and how their failures are reported", lists them)
//   - window 'unhandledrejection'
//   - document 'securitypolicyviolation' (kind "csp-dom")
//   - window.BMReport(name, detail): a known failure point (a save that failed, a sign-in that didn't finish)
//
// Payload: POST /api/monitor/report, Content-Type application/json, one JSON object per request, sent with
// navigator.sendBeacon (fetch keepalive when sendBeacon is missing or refuses). The server (api/monitor/report.mjs)
// validates exactly these fields; nothing else is sent:
//   kind       "error" | "rejection" | "csp-dom" | "report"
//   message    string, at most 200 characters, scrubbed (below), without the browser's "Uncaught " prefix. For kind "report" it is the failure name passed to
//              BMReport, e.g. "weight_save" (lower-case letters, digits and _ only, at most 40). For "csp-dom" it is
//              "<effectiveDirective> <blocked origin | inline | eval>".
//   source     string or null: the script's path when it is on this site ("/assets/js/auth.js"), or only the origin
//              of another site ("https://cdn.jsdelivr.net"); never a query or hash. null for kind "report".
//   line       integer or null
//   path       string: location.pathname only (no query, no hash)
//   area       string: the first path segment, lower-cased, other characters than a-z 0-9 - _ as "_", at most 40
//              ("profile", "habits", "trending-weight-tracker"), "home" for /. The server ignores it and recomputes it.
//   signed_in  boolean: a Supabase session key (localStorage sb-<ref>-auth-token) exists on this device. Never the
//              account id or email.
//   detail     object, kind "report" only and only when given: { stage?: string <= 40, status?: integer,
//              code?: string <= 40 }. Any other key, and any value that isn't a short scalar, is dropped.
// The server adds release, env and the browser family from its own request headers.
//
// Scrubbing (message and detail strings): email addresses (also URL-encoded, %40) -> "[email]"; UUIDs -> "[id]"; runs
// of more than 6 digits -> "[n]"; URLs keep only origin + path, and a relative path ("/rest/v1/x?a=b") only the path; long token-like strings (32+ letters/digits) -> "[token]"; cut to 200.
// No input values, habit names or user ids are ever read: only the error text the browser gives.
// Limits: at most 5 reports per page load; the same kind + message + source + line is sent once.
(function () {
  "use strict";
  if (window.BMReport) return;                                   // loaded twice: the first copy keeps listening
  var ENDPOINT = "/api/monitor/report", MAX = 5, sent = 0, seen = {};
  var ORIGIN = location.origin;

  function scrub(s, max) {
    s = String(s == null ? "" : s);
    s = s.replace(/%40/gi, "@");                                 // a URL-encoded email is still an email
    s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]");
    s = s.replace(/\b(https?:\/\/[^\s?#'"<>)]+)[?#][^\s'"<>)]*/g, "$1");
    s = s.replace(/(^|[\s'"(=:])(\/[^\s?#'"<>)]*)[?#][^\s'"<>)]*/g, "$1$2");   // a relative path keeps no query or hash
    s = s.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "[id]");
    s = s.replace(/[A-Za-z0-9_-]{32,}/g, function (t) { return /^[a-z_]+$/.test(t) ? t : "[token]"; });
    s = s.replace(/\d{7,}/g, "[n]");
    return s.slice(0, max || 200);
  }
  // A script URL reduced to this site's path, or another site's origin. Non-web schemes (browser extensions) -> false.
  function where(url) {
    if (!url) return null;
    try {
      var u = new URL(String(url), location.href);
      if (u.protocol !== "http:" && u.protocol !== "https:") return false;
      return u.origin === ORIGIN ? u.pathname : u.origin;
    } catch (e) { return null; }
  }
  function signedIn() {
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (/^sb-.+-auth-token$/.test(k || "") && localStorage.getItem(k)) return true;
      }
    } catch (e) {}
    return false;
  }
  // the first path segment, lower-cased, anything but a-z 0-9 - _ as "_", at most 40 (the server works it out again)
  function area() { var seg = location.pathname.split("/").filter(Boolean)[0]; return seg ? seg.toLowerCase().replace(/[^a-z0-9_-]/g, "_").slice(0, 40) : "home"; }
  function int(n) { n = Number(n); return isFinite(n) && n >= 0 ? Math.floor(n) : null; }

  function send(r) {
    if (sent >= MAX) return;
    var key = r.kind + "|" + r.message + "|" + r.source + "|" + r.line;
    if (seen[key]) return;
    seen[key] = 1; sent++;
    var body = { kind: r.kind, message: r.message, source: r.source, line: r.line,
                 path: location.pathname, area: area(), signed_in: signedIn() };
    if (r.detail) body.detail = r.detail;
    var json = JSON.stringify(body);
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, new Blob([json], { type: "application/json" }))) return;
    } catch (e) {}
    try {
      fetch(ENDPOINT, { method: "POST", keepalive: true, credentials: "omit", headers: { "content-type": "application/json" }, body: json })
        .catch(function () {});
    } catch (e) {}
  }
  function report(kind, message, url, line, detail) {
    var src = where(url);
    if (src === false) return;                                   // an extension's own error, not ours
    send({ kind: kind, message: scrub(message) || kind, source: src, line: int(line), detail: detail });
  }
  // the first file:line in a stack, for rejections (which carry no filename of their own)
  function frame(stack) {
    var m = /(https?:\/\/[^\s()]+?):(\d+)(?::\d+)?\)?(?:\s|$)/.exec(String(stack || ""));
    return m ? { url: m[1], line: m[2] } : { url: null, line: null };
  }

  window.addEventListener("error", function (e) {
    try {
      var t = e.target;
      if (t && t !== window && t.tagName) {                      // a resource failed to load: same-site scripts only
        if (String(t.tagName).toUpperCase() !== "SCRIPT" || !t.src || typeof t.onerror === "function") return;
        var s = where(t.src);
        if (!s || s.charAt(0) !== "/") return;
        report("error", "script failed to load", t.src, null);
        return;
      }
      var msg = String(e.message || (e.error && e.error.message) || "error").replace(/^Uncaught /, "");
      report("error", msg, e.filename || (e.error && frame(e.error.stack).url), e.lineno || (e.error && frame(e.error.stack).line));
    } catch (x) {}
  }, true);

  window.addEventListener("unhandledrejection", function (e) {
    try {
      var r = e.reason, msg, f = { url: null, line: null };
      if (r && typeof r === "object") { msg = (r.name && r.name !== "Error" ? r.name + ": " : "") + (r.message || ""); f = frame(r.stack); if (!r.message) msg = r.name || "rejection"; }
      else msg = r === undefined ? "rejection" : String(r);
      report("rejection", msg, f.url, f.line);
    } catch (x) {}
  });

  document.addEventListener("securitypolicyviolation", function (e) {
    try {
      var b = String(e.blockedURI || ""), blocked = b === "inline" || b === "eval" ? b : (where(b) || b.split(":")[0] || "unknown");
      if (blocked && blocked.charAt(0) === "/") blocked = ORIGIN;
      report("csp-dom", (e.effectiveDirective || e.violatedDirective || "csp") + " " + blocked, e.sourceFile, e.lineNumber);
    } catch (x) {}
  });

  // BMReport("weight_save", { stage: "save", status: 503 }): a known failure point. Call it guarded:
  //   window.BMReport && window.BMReport("weight_save", { stage: "save", status: e && e.status });
  window.BMReport = function (name, detail) {
    try {
      var n = String(name || "").toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 40) || "report";
      var d = null;
      if (detail && typeof detail === "object") {
        if (typeof detail.stage === "string" && detail.stage) (d = d || {}).stage = scrub(detail.stage, 40);
        if (detail.status != null && int(detail.status) !== null) (d = d || {}).status = int(detail.status);
        if ((typeof detail.code === "string" || typeof detail.code === "number") && String(detail.code)) (d = d || {}).code = scrub(detail.code, 40);
      }
      send({ kind: "report", message: n, source: null, line: null, detail: d });
    } catch (x) {}
  };
})();

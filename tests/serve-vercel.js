// A small static server for this repo that answers the way Vercel does with vercel.json: response headers from every
// matching `headers` rule in order (a later rule's value for the same key wins, keys compared case-insensitively),
// the first matching redirect, then a static file, then the first matching rewrite, then 404.html. Source patterns
// use path-to-regexp 6.3.0 (root devDependencies), the syntax Vercel's `source` uses; `has` / `missing` conditions on
// host, header, query and cookie are honoured. Browser suites use it to see real response headers (the CSP on
// /progress-photos/, for one); python's http.server sends none of them.
//
// It never proxies anywhere. /ingest/* (the PostHog rewrites) is answered here:
//   GET /ingest/static/array.js   serves tests/fixtures/posthog/array.js when that file exists, else 404
//   other /ingest/static/*.js and /ingest/array/*   204
//   any other /ingest/*                             200 with {}
// POST /api/monitor/csp (the CSP report endpoint) answers 204. Every /ingest and /api/monitor/csp request is logged:
// GET /__log returns the log as JSON ({ requests: [{ method, path, status, type, bytes, at }] }), DELETE /__log
// clears it. Other /api/* paths are functions, which this server doesn't run: they answer 404.
//
//   const { start } = require("./serve-vercel.js");
//   const srv = await start({ port: 8766 });   // srv.url, srv.log (the same array /__log returns), srv.close()
//   node tests/serve-vercel.js                 standalone: binds VERCEL_PORT (default PORT + 1, PORT default 8765)
"use strict";
const http = require("http"), fs = require("fs"), path = require("path");
const { pathToRegexp } = require("path-to-regexp");

const ROOT = path.join(__dirname, "..");
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".ico": "image/x-icon",
  ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml",
  ".wasm": "application/wasm", ".tflite": "application/octet-stream", ".webmanifest": "application/manifest+json", ".map": "application/json",
};

// a source pattern -> { re, keys }, compiled once
const cache = new Map();
function compile(source) {
  if (!cache.has(source)) { const keys = []; cache.set(source, { re: pathToRegexp(source, keys, { strict: true, sensitive: true }), keys }); /* as Vercel compiles sources: '/a' doesn't match '/a/', and case counts */ }
  return cache.get(source);
}
function matchSource(source, pathname) {
  const { re, keys } = compile(source);
  const m = re.exec(pathname);
  if (!m) return null;
  const named = {};
  keys.forEach((k, i) => { named[k.name] = m[i + 1] === undefined ? "" : m[i + 1]; });
  return { groups: m.slice(1).map((x) => (x === undefined ? "" : x)), named };
}
// Vercel matches a `has` value as a regular expression against the whole value
const full = (pattern, value) => { try { return new RegExp("^(?:" + pattern + ")$").test(value); } catch (e) { return pattern === value; } };
function condition(c, req, url) {
  let v;
  if (c.type === "host") v = String(req.headers.host || "").replace(/:\d+$/, "");
  else if (c.type === "header") v = req.headers[String(c.key).toLowerCase()];
  else if (c.type === "query") v = url.searchParams.has(c.key) ? url.searchParams.get(c.key) : undefined;
  else if (c.type === "cookie") {
    const m = String(req.headers.cookie || "").split(/;\s*/).map((s) => s.split("=")).find((kv) => kv[0] === c.key);
    v = m ? decodeURIComponent(m.slice(1).join("=")) : undefined;
  } else return false;
  if (v === undefined) return false;
  return c.value === undefined ? true : full(c.value, String(v));
}
function applies(rule, req, url) {
  const m = matchSource(rule.source, url.pathname);
  if (!m) return null;
  if ((rule.has || []).some((c) => !condition(c, req, url))) return null;
  if ((rule.missing || []).some((c) => condition(c, req, url))) return null;
  return m;
}
function substitute(dest, m) {
  return dest.replace(/\$(\d+)/g, (_, n) => m.groups[+n - 1] || "").replace(/:([A-Za-z_]\w*)[*+?]?/g, (s, name) => (name in m.named ? m.named[name] : s));
}

// the headers Vercel sends for a request: every matching rule in order, later same-key values win
function resolveHeaders(config, req, url) {
  const out = new Map();
  for (const rule of config.headers || []) {
    if (!applies(rule, req, url)) continue;
    for (const h of rule.headers || []) out.set(h.key.toLowerCase(), { key: h.key, value: h.value });
  }
  return [...out.values()];
}

function fileFor(pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch (e) { return null; }
  const abs = path.normalize(path.join(ROOT, rel));
  if (abs !== ROOT && !abs.startsWith(ROOT + path.sep)) return null;
  if (/(^|[\\/])\.(git|env)/.test(path.relative(ROOT, abs)) || /(^|[\\/])node_modules([\\/]|$)/.test(path.relative(ROOT, abs))) return null;
  for (const cand of [abs, path.join(abs, "index.html")]) {
    try { if (fs.statSync(cand).isFile()) return cand; } catch (e) {}
  }
  return null;
}

function start(o = {}) {
  const port = o.port != null ? +o.port : +(process.env.VERCEL_PORT || (+(process.env.PORT || 8765) + 1));
  const configPath = o.config || path.join(ROOT, "vercel.json");
  const fixture = o.posthogFixture || path.join(ROOT, "tests/fixtures/posthog/array.js");
  const log = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://" + (req.headers.host || "localhost"));
    const config = JSON.parse(fs.readFileSync(configPath, "utf8"));     // read per request: edits apply at once
    const send = (status, headers, body, type) => {
      for (const h of resolveHeaders(config, req, url)) res.setHeader(h.key, h.value);
      if (type) res.setHeader("Content-Type", type);
      for (const [k, v] of Object.entries(headers || {})) res.setHeader(k, v);
      res.writeHead(status);
      res.end(req.method === "HEAD" ? undefined : body);
    };
    const record = (status, extra) => log.push(Object.assign({ method: req.method, path: url.pathname + url.search, status, at: Date.now() }, extra || {}));

    // the test log
    if (url.pathname === "/__log") {
      if (req.method === "DELETE") { log.length = 0; res.writeHead(204); return res.end(); }
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      return res.end(JSON.stringify({ requests: log }));
    }
    // the CSP report endpoint: read the body, log it, 204
    if (url.pathname === "/api/monitor/csp") {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8");
        const status = req.method === "POST" ? 204 : 405;
        record(status, { type: req.headers["content-type"] || "", bytes: body.length, body: body.slice(0, 4000) });
        send(status, {}, "");
      });
      return;
    }
    // PostHog's paths: answered here, never proxied
    if (url.pathname === "/ingest" || url.pathname.startsWith("/ingest/")) {
      req.resume();
      if (url.pathname === "/ingest/static/array.js") {
        if (fs.existsSync(fixture)) { const b = fs.readFileSync(fixture); record(200, { bytes: b.length }); return send(200, {}, b, TYPES[".js"]); }
        record(404); return send(404, {}, "not found", "text/plain; charset=utf-8");
      }
      if ((url.pathname.startsWith("/ingest/static/") && url.pathname.endsWith(".js")) || url.pathname.startsWith("/ingest/array/")) { record(204); return send(204, {}, ""); }
      record(200); return send(200, {}, "{}", "application/json");
    }

    // redirects: the first match
    for (const r of config.redirects || []) {
      const m = applies(r, req, url);
      if (!m) continue;
      const status = r.statusCode || (r.permanent ? 308 : 307);
      return send(status, { Location: substitute(r.destination, m) }, "");
    }
    // a function path: not run here
    if (url.pathname.startsWith("/api/")) return send(404, {}, "not found", "text/plain; charset=utf-8");
    // the file system, then rewrites (the first match)
    let file = fileFor(url.pathname);
    if (!file) {
      for (const r of config.rewrites || []) {
        const m = applies(r, req, url);
        if (!m) continue;
        const dest = substitute(r.destination, m);
        if (/^https?:\/\//.test(dest)) return send(502, {}, "external rewrites are not proxied by tests/serve-vercel.js", "text/plain; charset=utf-8");
        file = fileFor(new URL(dest, "http://x").pathname);
        break;
      }
    }
    if (!file) {
      const nf = path.join(ROOT, "404.html");
      return send(404, {}, fs.existsSync(nf) ? fs.readFileSync(nf) : "not found", TYPES[".html"]);
    }
    send(200, { "Cache-Control": "no-cache" }, fs.readFileSync(file), TYPES[path.extname(file).toLowerCase()] || "application/octet-stream");
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, () => {
      const url = "http://localhost:" + server.address().port;
      resolve({ server, url, port: server.address().port, log, close: () => new Promise((r) => server.close(() => r())) });
    });
  });
}

module.exports = { start, resolveHeaders, matchSource };

if (require.main === module) {
  start().then((s) => console.log("tests/serve-vercel.js: serving " + ROOT + " with vercel.json on " + s.url), (e) => { console.log("FAIL: " + e.message); process.exit(1); });
}

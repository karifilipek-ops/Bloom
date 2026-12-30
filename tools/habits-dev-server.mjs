// Local server for the private Habits test (not deployed: tools/ is in .vercelignore).
//
//   node tools/habits-dev-server.mjs --demo     made-up data in this browser only; no account, no keys, no push
//   node tools/habits-dev-server.mjs            real STAGING project: reads .env.habits.local (git-ignored)
//
// Serves the site from the repo and runs /api/habits/* with the same code Vercel runs.
// Open http://localhost:8790/habits/  (PORT=... to change). localhost counts as a secure origin, so the service
// worker and push permission work in desktop Chrome, Edge and Firefox (not on an iPhone: use the hosted preview).
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = +process.env.PORT || 8790;
const DEMO = process.argv.includes("--demo");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".mjs": "application/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp", ".woff2": "font/woff2", ".ico": "image/x-icon" };

if (!DEMO) {
  const f = path.join(ROOT, ".env.habits.local");
  if (!existsSync(f)) { console.error("Missing .env.habits.local (see supabase/staging/habits/README.md), or run with --demo."); process.exit(1); }
  for (const line of readFileSync(f, "utf8").split("\n")) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !line.trim().startsWith("#")) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  process.env.HABITS_ALLOWED_HOSTS = [process.env.HABITS_ALLOWED_HOSTS, "localhost"].filter(Boolean).join(",");
}

const DEMO_ENV = 'window.BM_HABITS_ENV = {"enabled":true,"supabaseUrl":"demo","supabaseKey":"demo","vapidPublicKey":"demo","pushReady":true};\n';
const DEMO_HEAD = '<script>window.__HABITS_FAKE_CONF__ = {"user":"tester","tz":Intl.DateTimeFormat().resolvedOptions().timeZone,"seed":true,"push":"connected"};</script>\n  <script src="/assets/js/habits/demo-backend.js"></script>\n';

async function api(req, res, name) {
  const mod = await import(path.join(ROOT, "api", "habits", name + ".mjs"));
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : await new Promise((r) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => r(b)); });
  const request = new Request("http://" + req.headers.host + req.url, { method: req.method, headers: req.headers, body });
  const fn = mod[req.method];
  const out = fn ? await fn(request) : new Response("Method not allowed", { status: 405 });
  res.writeHead(out.status, Object.fromEntries(out.headers));
  res.end(Buffer.from(await out.arrayBuffer()));
}

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    const m = /^\/api\/habits\/(env|device|test|dispatch)$/.exec(url.pathname);
    if (m) {
      if (DEMO) { res.writeHead(m[1] === "env" ? 200 : 404, { "content-type": "application/javascript" }); res.end(m[1] === "env" ? DEMO_ENV : ""); return; }
      return await api(req, res, m[1]);
    }
    let p = path.normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
    let file = path.join(ROOT, p);
    if (!file.startsWith(ROOT) || /(^|\/)\.(env|git)/.test(p)) { res.writeHead(404); res.end(); return; }
    if ((await stat(file).catch(() => null))?.isDirectory()) file = path.join(file, "index.html");
    let data = await readFile(file).catch(() => null);
    if (!data) { res.writeHead(404, { "content-type": "text/plain" }); res.end("Not found"); return; }
    if (DEMO && p.replace(/\/+$/, "") === "/habits" || DEMO && p === "/habits/index.html") {
      data = Buffer.from(data.toString().replace('<script src="/assets/js/habits/logic.js"></script>', DEMO_HEAD + '  <script src="/assets/js/habits/logic.js"></script>'));
    }
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream", "cache-control": "no-store" });
    res.end(data);
  } catch (e) {
    res.writeHead(500, { "content-type": "text/plain" }); res.end("Server error");
  }
}).listen(PORT, () => console.log(`Habits ${DEMO ? "DEMO (fake data)" : "STAGING"}: http://localhost:${PORT}/habits/`));

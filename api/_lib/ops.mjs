// Shared server code for the ops endpoints (/api/monitor/report, /api/monitor/csp, /api/health).
// The database is reached only through the public service-role entry points (public.ops_report, public.ops_health)
// over /rest/v1/rpc with the secret key from projectConfig(); no Content-Profile header (only public is exposed).
import { projectConfig } from "./env.mjs";

// Overridable in tests.
export const deps = { fetch: (...a) => globalThis.fetch(...a), now: () => Date.now() };

export const PUBLIC_HOSTS = new Set(["bodymath.io", "www.bodymath.io", "trainbloom-calculators.vercel.app"]);

export async function opsRpc(fn, args, c = projectConfig()) {
  if (!c.url || !c.secret) throw Object.assign(new Error("not configured"), { status: 503 });
  const headers = { "content-type": "application/json", apikey: c.secret };
  if (!c.secret.startsWith("sb_secret_")) headers.authorization = "Bearer " + c.secret;   // legacy service_role JWT
  const r = await deps.fetch(c.url + "/rest/v1/rpc/" + fn, { method: "POST", headers, body: JSON.stringify(args || {}) });
  const text = await r.text();
  let body = null; try { body = text ? JSON.parse(text) : null; } catch { body = null; }
  if (!r.ok) throw Object.assign(new Error("database error " + r.status), { status: r.status, code: body && body.code });
  return body;
}

// The hosts a browser report may come from: the public site and the hosts listed in HABITS_ALLOWED_HOSTS (staging).
export function reportOriginAllowed(request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  let host;
  try { host = new URL(origin).host.toLowerCase().replace(/:\d+$/, ""); } catch { return false; }
  const extra = String(process.env.HABITS_ALLOWED_HOSTS || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  return PUBLIC_HOSTS.has(host) || extra.includes(host);
}

// Per-instance token bucket: `burst` requests at once, refilled at `perMinute`. Returns false when empty.
export function tokenBucket(burst, perMinute) {
  let tokens = burst, at = deps.now();
  return () => {
    const t = deps.now();
    tokens = Math.min(burst, tokens + ((t - at) / 60000) * perMinute); at = t;
    if (tokens < 1) return false;
    tokens -= 1; return true;
  };
}

export const empty = (status, headers = {}) => new Response(null, { status, headers: { "cache-control": "no-store", "x-robots-tag": "noindex", ...headers } });
export const json = (status, obj, headers = {}) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-robots-tag": "noindex", ...headers } });

// Reads at most max bytes of the body; null when larger (the caller answers 413).
export async function readLimited(request, max) {
  const len = Number(request.headers.get("content-length") || 0);
  if (len > max) return null;
  const buf = new Uint8Array(await request.arrayBuffer());
  if (buf.byteLength > max) return null;
  return new TextDecoder().decode(buf);
}

export const mediaType = (request) => (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();

// The things every stored report gets from the server, never from the browser.
export function serverFields(request) {
  const ua = request.headers.get("user-agent") || "";
  const ua_family = /Edg\//.test(ua) ? "edge" : /Firefox\//.test(ua) ? "firefox" : /(Chrome|CriOS)\//.test(ua) ? "chrome" : /Safari\//.test(ua) ? "safari" : ua ? "other" : null;
  return { release: (process.env.VERCEL_GIT_COMMIT_SHA || "").slice(0, 7) || null, env: process.env.VERCEL_ENV || null, ua_family };
}

// Scrubbing applied on the server as well as in the browser: emails (also URL-encoded, %40) and long digit runs never
// get stored, and a URL or a relative path inside a message keeps no query or hash ('/rest/v1/profiles?email=...').
export const scrub = (s, max) => String(s)
  .replace(/%40/gi, "@")
  .replace(/\b(https?:\/\/[^\s?#'"<>)]+)[?#][^\s'"<>)]*/g, "$1")
  .replace(/(^|[\s'"(=:])(\/[^\s?#'"<>)]*)[?#][^\s'"<>)]*/g, "$1$2")
  .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[email]")
  .replace(/\d{7,}/g, "[n]")
  .slice(0, max);

// A path without query or hash ('/x/' from '/x/?a=1#b'); null when it is not a path.
export function cleanPath(p) {
  if (typeof p !== "string" || !p.startsWith("/") || p.startsWith("//")) return null;
  return scrub(p.split(/[?#]/)[0], 200);
}
// The area is always worked out here from the cleaned path, never taken from the browser: the first path segment,
// lower-cased, with anything but a-z, 0-9, '-' and '_' replaced by '_', at most 40 characters; "home" for '/'.
export const areaOf = (path) => {
  const seg = typeof path === "string" ? path.split("/").filter(Boolean)[0] : "";
  return seg ? seg.toLowerCase().replace(/[^a-z0-9_-]/g, "_").slice(0, 40) : "home";
};

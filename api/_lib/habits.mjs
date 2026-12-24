// Bodymath Habits: shared server code for /api/habits/*.
//
// Configuration (Vercel -> Project -> Settings -> Environment Variables):
//   HABITS_MODE                       off | staging | live. off: every /api/habits/* answer is 404.
//                                     staging (Preview; also the value when unset): only hosts in HABITS_ALLOWED_HOSTS,
//                                     never the public hosts. live (Production): only bodymath.io and www.bodymath.io.
//                                     Any other value counts as off. Who may USE Habits is decided by the database
//                                     (habit_config.mode via habit_status/habit_me), never by this switch.
//   HABITS_ALLOWED_HOSTS              staging only: comma list of hosts allowed to serve Habits (the stable staging host).
//   SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY / SUPABASE_SECRET_KEY
//                                     the project's credentials, read through api/_lib/env.mjs projectConfig()
//                                     (legacy HABITS_SUPABASE_* names are still read as a fallback). The secret
//                                     (service_role) key is server only.
//   HABITS_VAPID_PUBLIC_KEY           Web Push public key: public by design
//   HABITS_VAPID_PRIVATE_KEY          Web Push private key: server only
//   HABITS_VAPID_SUBJECT              mailto: or https: contact for push services, e.g. mailto:you@example.com
//   HABITS_DISPATCH_SECRET            long random string; the scheduler sends it to /api/habits/dispatch
//   HABITS_DISPATCH_ENABLED           "1" to let the scheduler send reminders; anything else = off
// Nothing here is read by the browser except what /api/habits/env returns (on staging: the project URL and
// publishable key; on live: neither, the page uses the site's own production client; always the VAPID public key).
import { createHash, timingSafeEqual } from "node:crypto";
import webpushLib from "web-push";
import { projectConfig } from "./env.mjs";

// Overridable in tests.
export const deps = { fetch: (...a) => globalThis.fetch(...a), webpush: webpushLib, now: () => Date.now() };

const PRODUCTION_HOSTS = new Set(["bodymath.io", "www.bodymath.io", "trainbloom.com", "www.trainbloom.com", "trainbloom-calculators.vercel.app"]);
// HABITS_MODE=live answers only on the live site itself (a subset of the public hosts above).
const LIVE_HOSTS = new Set([...PRODUCTION_HOSTS].filter((h) => h === "bodymath.io" || h === "www.bodymath.io"));
const MODES = ["off", "staging", "live"];
const PUSH_HOSTS = [/^web\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/];

// HABITS_MODE: unset means staging (the Preview setup this code shipped with); an unknown value fails closed (off).
export function habitsMode(e = process.env) {
  const m = String(e.HABITS_MODE == null ? "" : e.HABITS_MODE).trim().toLowerCase();
  if (!m) return "staging";
  return MODES.includes(m) ? m : "off";
}

export function cfg() {
  const e = process.env, p = projectConfig(e);
  const list = (s) => String(s || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  return {
    mode: habitsMode(e),
    hosts: list(e.HABITS_ALLOWED_HOSTS),
    url: p.url,
    publishable: p.publishable,
    secret: p.secret,
    configError: p.error,                              // two names for one value disagree: treated as not configured
    vapidPublic: e.HABITS_VAPID_PUBLIC_KEY || "",
    vapidPrivate: e.HABITS_VAPID_PRIVATE_KEY || "",
    vapidSubject: e.HABITS_VAPID_SUBJECT || "",
    dispatchSecret: e.HABITS_DISPATCH_SECRET || "",
    dispatchEnabled: e.HABITS_DISPATCH_ENABLED === "1",
    // push reminders (device registration, test notifications) exist only where this is exactly '1': Preview
    // (staging, for testers). Never set on Production while Track A (D10-A) holds.
    pushEnabled: e.HABITS_PUSH_ENABLED === "1"
  };
}
// which of the settings are missing, by name (never values)
export function missing(c, need) {
  const names = { url: "SUPABASE_URL", publishable: "SUPABASE_PUBLISHABLE_KEY", secret: "SUPABASE_SECRET_KEY",
    vapidPublic: "HABITS_VAPID_PUBLIC_KEY", vapidPrivate: "HABITS_VAPID_PRIVATE_KEY", vapidSubject: "HABITS_VAPID_SUBJECT",
    dispatchSecret: "HABITS_DISPATCH_SECRET", hosts: "HABITS_ALLOWED_HOSTS" };
  const out = need.filter((k) => (Array.isArray(c[k]) ? !c[k].length : !c[k])).map((k) => names[k]);
  if (c.configError && need.some((k) => k === "url" || k === "publishable" || k === "secret")) out.push("SUPABASE_* (two names disagree)");
  return out;
}

export function json(status, obj, headers = {}) {
  return new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json", "cache-control": "no-store, private", "x-robots-tag": "noindex", ...headers } });
}

export function requestHost(request) {
  const h = request.headers.get("x-forwarded-host") || request.headers.get("host") || new URL(request.url).host;
  return h.split(",")[0].trim().toLowerCase().replace(/:\d+$/, "");
}
// Which hosts Habits answers on, by HABITS_MODE: off -> none; live -> bodymath.io and www.bodymath.io only;
// staging -> the hosts in HABITS_ALLOWED_HOSTS, and never a public host.
function hostOk(host, c) {
  if (c.mode === "live") return LIVE_HOSTS.has(host);
  if (c.mode === "staging") return !PRODUCTION_HOSTS.has(host) && c.hosts.includes(host);
  return false;
}
export function hostAllowed(request, c) {
  return hostOk(requestHost(request), c);
}
// Browser POSTs must come from the same host (or another allowed Habits host).
export function originAllowed(request, c) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  let host;
  try { host = new URL(origin).host.toLowerCase().replace(/:\d+$/, ""); } catch { return false; }
  return hostOk(host, c) && (host === requestHost(request) || hostOk(requestHost(request), c));
}

export async function readJson(request, max = 4096) {
  if (!(request.headers.get("content-type") || "").includes("application/json")) throw Object.assign(new Error("Expected JSON."), { status: 415 });
  const text = await request.text();
  if (text.length > max) throw Object.assign(new Error("Too large."), { status: 413 });
  try { return JSON.parse(text || "{}"); } catch { throw Object.assign(new Error("Invalid JSON."), { status: 400 }); }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s) => typeof s === "string" && UUID.test(s);

// The signed-in user, verified by the project's Supabase Auth server from the session's access token.
// Never trust a user id or email sent in the body.
export async function verifiedUser(request, c) {
  const m = /^Bearer\s+([A-Za-z0-9._-]{20,4096})$/.exec(request.headers.get("authorization") || "");
  if (!m) return null;
  const r = await deps.fetch(c.url + "/auth/v1/user", { headers: { apikey: c.publishable, authorization: "Bearer " + m[1] } }).catch(() => null);
  if (!r || !r.ok) return null;
  const u = await r.json().catch(() => null);
  return u && isUuid(u.id) ? { id: u.id } : null;
}

// Service-role call to one of the database functions. The service role bypasses RLS, so every function it
// calls re-checks access itself.
export async function rpc(c, fn, args) {
  const headers = { "content-type": "application/json", apikey: c.secret };
  if (!c.secret.startsWith("sb_secret_")) headers.authorization = "Bearer " + c.secret;   // legacy service_role JWT
  const r = await deps.fetch(c.url + "/rest/v1/rpc/" + fn, { method: "POST", headers, body: JSON.stringify(args || {}) });
  const text = await r.text();
  let body = null; try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  if (!r.ok) {
    const msg = (body && (body.message || body.error)) || ("database error " + r.status);
    throw Object.assign(new Error(msg), { status: r.status, code: body && body.code });
  }
  return body;
}

// Only real push services: no arbitrary URLs (the server must never be made to call somewhere else).
export function validSubscription(s) {
  if (!s || typeof s !== "object" || typeof s.endpoint !== "string" || s.endpoint.length > 1000) return false;
  let u; try { u = new URL(s.endpoint); } catch { return false; }
  if (u.protocol !== "https:" || u.port || !PUSH_HOSTS.some((re) => re.test(u.hostname))) return false;
  const k = s.keys || {};
  return typeof k.p256dh === "string" && /^[A-Za-z0-9_-]{40,200}={0,2}$/.test(k.p256dh) &&
         typeof k.auth === "string" && /^[A-Za-z0-9_-]{10,100}={0,2}$/.test(k.auth);
}

// Send one claimed row through the push service. Returns the outcome the database understands:
//   sent (accepted by the push service, not proof of display) | gone (404/410) | retry (temporary) | fail
export async function sendPush(c, row) {
  try { if (!validSubscription({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth_secret } })) return { outcome: "fail", error: "invalid subscription" }; }
  catch { return { outcome: "fail", error: "invalid subscription" }; }
  const payload = JSON.stringify({ title: row.title, body: row.body, url: row.url, tag: row.tag, kind: row.kind });
  const topic = createHash("sha256").update(String(row.tag)).digest("base64url").slice(0, 32);
  try {
    const res = await deps.webpush.sendNotification(
      { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth_secret } }, payload,
      { TTL: Math.max(60, Math.min(1800, row.ttl | 0)), urgency: "normal", topic, timeout: 10000,
        vapidDetails: { subject: c.vapidSubject, publicKey: c.vapidPublic, privateKey: c.vapidPrivate } });
    const code = res && res.statusCode;
    return code >= 200 && code < 300 ? { outcome: "sent", status: code } : { outcome: "retry", status: code, error: "status " + code };
  } catch (e) {
    const code = e && e.statusCode;
    if (code === 404 || code === 410) return { outcome: "gone", status: code, error: "subscription gone" };
    if (code === 429 || (code >= 500 && code < 600) || !code) return { outcome: "retry", status: code || 0, error: code ? "status " + code : "network error" };
    return { outcome: "fail", status: code, error: "status " + code + (e.body ? ": " + String(e.body).slice(0, 120) : "") };
  }
}

export function secretMatches(given, want) {
  if (!want || typeof given !== "string") return false;
  const a = createHash("sha256").update(given).digest(), b = createHash("sha256").update(want).digest();
  return timingSafeEqual(a, b);
}

// Small per-instance rate limiter. The authoritative per-account limits are in the database (habit_rate):
// habit creates, writes and test sends.
export function limiter(max, windowMs) {
  const hits = new Map();
  return (key) => {
    const t = deps.now(), list = (hits.get(key) || []).filter((x) => t - x < windowMs);
    if (list.length >= max) { hits.set(key, list); return false; }
    list.push(t); hits.set(key, list);
    if (hits.size > 5000) hits.clear();
    return true;
  };
}

// Map a database error to a status the page can act on (messages are written for people).
export function dbError(e) {
  const m = String(e && e.message || "");
  if (/not an approved|habits unavailable/.test(m)) return json(403, { error: "This account doesn't have access to Habits." });
  if (/not signed in/.test(m)) return json(401, { error: "Sign in again." });
  if (/not connected/.test(m)) return json(409, { error: "This device isn't connected yet.", code: "not_connected" });
  if (/too many/.test(m)) return json(429, { error: "Too many test notifications. Wait a few minutes and try again." });
  return json(502, { error: "Couldn't reach the Habits database. Try again." });
}

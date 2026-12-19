// The Habits part of GET /api/health (the site's only health endpoint, mounted by api/health.mjs).
//
// habitsHealth(cfg) or habitsHealth({ env, fetch }) asks the database for public.habit_ops_status() with the service key and reports:
//   { ok, reasons, habits: { projectRef, environment, mode, push_enabled, reasons, ...counts } }
// projectRef comes from the configured Supabase URL (which project this server reads); environment comes from
// bm_private.environment inside that database (which database answered). Production must read
// projectRef 'ibuoklisbfeomrtjedui' and environment 'production'. Counts and table sizes only: never personal data,
// keys or the full URL.
//
// createHealthHandler({ env, fetch, checks }) returns (request) => Response with the endpoint behaviour:
//   no bearer                                  200/503 with exactly { ok } (from a result at most 30 s old)
//   Authorization: Bearer <OPS_HEALTH_SECRET>  adds { reasons, habits } (and whatever the other checks add)
//   ?simulate=fail                             503 { ok:false, reasons:['simulated'] }, with or without the bearer, so a
//                                              header-less uptime monitor can test its alert
// `checks` (optional) is the rest of the site's health (X4): async () => ({ ok, reasons?, detail? }).
import { createHash, timingSafeEqual } from "node:crypto";
import { projectConfig } from "./env.mjs";

// The fields of habit_ops_status() passed through to the authenticated body (anything else is dropped).
const STATUS_FIELDS = ["mode", "push_enabled", "accounts_with_habits", "check_ins_24h", "table_rows", "cleanup", "push"];
const TIMEOUT_MS = 5000;

// The project ref, only from a real Supabase project host (https://<20 lowercase letters or digits>.supabase.co);
// anything else is null, which habitsHealth reports as 'config'.
const PROJECT_HOST = /^([a-z0-9]{20})\.supabase\.co$/;
export const PRODUCTION_REF = "ibuoklisbfeomrtjedui";
export function projectRefOf(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.port || u.username || u.password) return null;
    const m = PROJECT_HOST.exec(u.hostname);
    return m ? m[1] : null;
  } catch { return null; }
}

const uniq = (a) => [...new Set(a)];

// Two call shapes: habitsHealth(cfg) with the projectConfig() result that api/health.mjs already holds (X4 calls it
// this way), or habitsHealth({ env, fetch }) (the handler below and the tests). An optional second argument
// { fetch } overrides fetch for the first shape.
export async function habitsHealth(arg = {}, opts = {}) {
  const isCfg = arg && typeof arg === "object" && ("url" in arg || "secret" in arg);
  const env = isCfg ? process.env : arg.env || process.env;
  const fetch = (isCfg ? opts.fetch : arg.fetch) || globalThis.fetch;
  const c = isCfg ? arg : projectConfig(env);
  const projectRef = projectRefOf(c.url);
  const habits = { projectRef, environment: null, mode: null, push_enabled: null, reasons: [] };
  const fail = (reason) => {
    habits.reasons = uniq([...habits.reasons, reason]);
    return { ok: false, reasons: habits.reasons.slice(), habits };
  };
  if (c.error || !projectRef || !c.secret) return fail("config");

  let status;
  try {
    const ctl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), TIMEOUT_MS) : null;
    let res;
    try {
      res = await fetch(c.url + "/rest/v1/rpc/habit_ops_status", {
        method: "POST",
        headers: { apikey: c.secret, authorization: "Bearer " + c.secret, "content-type": "application/json", accept: "application/json" },
        body: "{}",
        signal: ctl ? ctl.signal : undefined,
      });
    } finally { if (timer) clearTimeout(timer); }
    if (!res || !res.ok) return fail("unreachable");
    status = await res.json();
  } catch { return fail("unreachable"); }
  if (!status || typeof status !== "object" || Array.isArray(status)) return fail("unreachable");

  habits.environment = typeof status.environment === "string" ? status.environment : null;
  for (const k of STATUS_FIELDS) if (k in status) habits[k] = status[k];
  const reasons = Array.isArray(status.reasons) ? status.reasons.filter((r) => typeof r === "string" && /^[a-z_]{1,40}$/.test(r)) : [];
  if (!habits.environment) reasons.push("environment_unmarked");
  // the production project must answer as the production database (a copied marker or a wrong key would not)
  else if (projectRef === PRODUCTION_REF && habits.environment !== "production") reasons.push("environment_mismatch");
  habits.reasons = uniq(reasons);
  return { ok: habits.reasons.length === 0, reasons: habits.reasons.slice(), habits };
}

// Constant-time comparison of the presented bearer with the secret (hashing first hides the length).
export function bearerMatches(header, secret) {
  if (!secret || typeof header !== "string") return false;
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!m) return false;
  const a = createHash("sha256").update(m[1]).digest();
  const b = createHash("sha256").update(String(secret)).digest();
  return timingSafeEqual(a, b);
}

function reply(status, obj, extra = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store, private", "x-robots-tag": "noindex", "x-content-type-options": "nosniff", ...extra },
  });
}

// A fixed-window counter: at most `limit` hits per `windowMs`.
function limiter(limit, windowMs, now) {
  let windowStart = 0, count = 0;
  return () => {
    const t = now();
    if (t - windowStart >= windowMs) { windowStart = t; count = 0; }
    return ++count <= limit;
  };
}

// Per-instance limits, checked after the bearer: unauthenticated requests share one bucket (`limit` per `windowMs`;
// beyond it 429 with only { ok:false }), and authenticated ones have their own, so anonymous traffic can never lock
// out the monitor. Unauthenticated requests are answered from the last result for `cacheMs` (one database call per
// instance per `cacheMs`, however many arrive); an authenticated request always asks the database and refreshes it.
export function createHealthHandler({ env = process.env, fetch = globalThis.fetch, checks = null, now = () => Date.now(), limit = 60, windowMs = 60000, cacheMs = 30000 } = {}) {
  const anonAllowed = limiter(limit, windowMs, now);
  const authedAllowed = limiter(limit, windowMs, now);
  let cached = null, cachedAt = 0, inflight = null;
  const evaluate = () => {
    if (inflight) return inflight;
    inflight = Promise.all([
      habitsHealth({ env, fetch }),
      checks ? Promise.resolve().then(checks).catch(() => ({ ok: false, reasons: ["ops"] })) : Promise.resolve(null),
    ]).then((res) => { cached = res; cachedAt = now(); return res; }).finally(() => { inflight = null; });
    return inflight;
  };
  return async function handle(request) {
    const authed = bearerMatches(request.headers.get("authorization"), env.OPS_HEALTH_SECRET);
    if (!(authed ? authedAllowed() : anonAllowed())) return reply(429, { ok: false }, { "retry-after": String(Math.ceil(windowMs / 1000)) });

    let simulate = false;
    try { simulate = new URL(request.url, "http://localhost").searchParams.get("simulate") === "fail"; } catch { /* ignore */ }
    if (simulate) return reply(503, { ok: false, reasons: ["simulated"] });

    const fresh = cached && now() - cachedAt < cacheMs;
    const [h, other] = !authed && fresh ? cached : await evaluate();
    const ok = h.ok && (!other || other.ok === true);
    const code = ok ? 200 : 503;
    if (!authed) return reply(code, { ok });
    const body = { ok, reasons: uniq([...(h.reasons || []), ...((other && Array.isArray(other.reasons)) ? other.reasons : [])]), habits: h.habits };
    if (other && other.detail !== undefined) body.ops_health = other.detail;
    return reply(code, body);
  };
}

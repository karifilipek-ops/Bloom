// The Habits part of GET /api/health (the site's only health endpoint, api/health.mjs). api/health.mjs loads this
// module, calls habitsHealth(cfg), puts the `habits` object under `habits` in its authenticated detail and adds the
// reasons to its own top-level reasons. Everything about the endpoint itself (bearer, ?simulate=fail, rate limit,
// caching) lives in api/health.mjs, not here.
//
// habitsHealth(cfg) or habitsHealth({ env, fetch }) asks the database for public.habit_ops_status() with the service key and reports:
//   { ok, reasons, habits: { projectRef, environment, mode, push_enabled, reasons, ...counts } }
// projectRef comes from the configured Supabase URL (which project this server reads); environment comes from
// bm_private.environment inside that database (which database answered). Production must read
// projectRef 'ibuoklisbfeomrtjedui' and environment 'production'. Counts and table sizes only: never personal data,
// keys or the full URL.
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
// this way), or habitsHealth({ env, fetch }) (the tests). An optional second argument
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

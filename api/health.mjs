// GET /api/health: the one health endpoint (for the ops watch workflow and an optional uptime monitor).
//   No bearer:                              {ok: true|false}, 200 or 503, Cache-Control max-age=30. Nothing else.
//   Authorization: Bearer OPS_HEALTH_SECRET  the public.ops_health() detail (counts, environment marker, open alerts,
//                                            the Habits section) plus projectRef; no-store.
//   ?simulate=fail                           503, no-store, changes nothing: {ok:false}, or with the bearer
//                                            {ok:false, reasons:['simulated']} (to test an uptime monitor's alert).
// ok is false when any reason is reported: 'config' (missing or conflicting project settings, or a project URL with
// no readable ref), 'database' (the health call failed), or the database's own reasons (environment_unmarked, an open
// alert, a Habits reason). Never personal data, keys or the full project URL.
import { projectConfig } from "./_lib/env.mjs";
import { secretMatches } from "./_lib/habits.mjs";
import { opsRpc, tokenBucket, json } from "./_lib/ops.mjs";

const allow = tokenBucket(30, 60);

export async function GET(request) {
  const url = new URL(request.url);
  const m = /^Bearer\s+(.+)$/.exec(request.headers.get("authorization") || "");
  const authed = !!m && secretMatches(m[1].trim(), process.env.OPS_HEALTH_SECRET || "");

  if (url.searchParams.get("simulate") === "fail") return json(503, authed ? { ok: false, reasons: ["simulated"] } : { ok: false });
  if (!allow()) return json(429, { ok: false }, { "retry-after": "30" });

  const c = projectConfig();
  const reasons = [];
  let detail = null;
  if (c.error || !c.url || !c.secret) reasons.push("config");
  let projectRef = null;
  try { projectRef = new URL(c.url).hostname.split(".")[0] || null; } catch { projectRef = null; }
  if (!projectRef) reasons.push("config");
  if (c.url && c.secret) {
    try { detail = await opsRpc("ops_health", {}, c); } catch { reasons.push("database"); }
  }
  if (detail && Array.isArray(detail.reasons)) reasons.push(...detail.reasons.map(String));
  const all = [...new Set(reasons)].sort();
  const ok = all.length === 0;

  if (!authed) return json(ok ? 200 : 503, { ok }, { "cache-control": "public, max-age=30" });
  const habits = detail && detail.habits && typeof detail.habits === "object" ? { ...detail.habits, projectRef } : { projectRef };
  return json(ok ? 200 : 503, { ...(detail || {}), ok, reasons: all, projectRef, habits });
}

export function POST() { return json(405, { error: "Use GET." }, { allow: "GET" }); }

// GET /api/health: the one health endpoint (for the ops watch workflow and an optional uptime monitor).
//   No bearer:                              {ok: true|false}, 200 or 503, Cache-Control max-age=30. Nothing else.
//   Authorization: Bearer OPS_HEALTH_SECRET  the public.ops_health() detail (counts, environment marker, open alerts,
//                                            top errors) plus projectRef, and the Habits section under 'habits';
//                                            no-store.
//   ?simulate=fail                           503, no-store, changes nothing: {ok:false}, or with the bearer
//                                            {ok:false, reasons:['simulated']} (to test an uptime monitor's alert).
// ok is false when any reason is reported: 'config' (missing or conflicting project settings, or a project URL with
// no readable ref), 'database' (the health call failed), the database's own ops reasons (environment_unmarked, an open
// alert), 'habits_unavailable' (Habits' module is installed but its check threw), or Habits' own reasons.
// Habits section: public.ops_health() is ops only. When Habits' module api/_lib/habits-health.mjs exists, its
// habitsHealth(cfg) -> {reasons: string[], habits: {...}} result goes under body.habits (Habits sets
// habits.projectRef there) and its reasons join the top-level reasons. Without the module there is no 'habits' key.
// projectRef at the top level is always computed here. Never personal data, keys or the full project URL.
import { projectConfig } from "./_lib/env.mjs";
import { secretMatches } from "./_lib/habits.mjs";
import { opsRpc, tokenBucket, json } from "./_lib/ops.mjs";

// Per-instance limits: one bucket for requests without a valid bearer (a wrong bearer counts here), and one for the
// monitor, used only once the bearer has matched.
const allowAnon = tokenBucket(30, 60);
const allowMonitor = tokenBucket(30, 60);

// Overridable in tests. Habits' module is optional: a failed import means "not installed", never an error.
export const deps = { loadHabitsHealth: () => import("./_lib/habits-health.mjs") };

async function habitsSection(c) {
  let mod;
  try { mod = await deps.loadHabitsHealth(); } catch { return null; }
  if (!mod || typeof mod.habitsHealth !== "function") return null;
  try {
    const r = await mod.habitsHealth(c);
    const reasons = r && Array.isArray(r.reasons) ? r.reasons.map(String) : [];
    const habits = r && r.habits && typeof r.habits === "object" && !Array.isArray(r.habits) ? r.habits : {};
    return { reasons, habits };
  } catch { return { reasons: ["habits_unavailable"], habits: { error: true } }; }
}

export async function GET(request) {
  const url = new URL(request.url);
  const m = /^Bearer\s+(.+)$/.exec(request.headers.get("authorization") || "");
  const authed = !!m && secretMatches(m[1].trim(), process.env.OPS_HEALTH_SECRET || "");

  if (url.searchParams.get("simulate") === "fail") return json(503, authed ? { ok: false, reasons: ["simulated"] } : { ok: false });
  if (!(authed ? allowMonitor() : allowAnon())) return json(429, { ok: false }, { "retry-after": "30" });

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
  const hs = await habitsSection(c);
  if (hs) reasons.push(...hs.reasons);
  const all = [...new Set(reasons)].sort();
  const ok = all.length === 0;

  if (!authed) return json(ok ? 200 : 503, { ok }, { "cache-control": "public, max-age=30" });
  return json(ok ? 200 : 503, { ...(detail || {}), ok, reasons: all, projectRef, ...(hs ? { habits: hs.habits } : {}) });
}

export function POST() { return json(405, { error: "Use GET." }, { allow: "GET" }); }

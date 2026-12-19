// POST /api/habits/dispatch: the scheduled sender. Supabase Cron calls it once a minute with
// "Authorization: Bearer <HABITS_DISPATCH_SECRET>" (and Vercel's automation-bypass header when the staging
// deployment is protected). It claims due reminders in bounded batches (the database re-checks the allowlist,
// the habit, the schedule and today's progress right before handing each one over), sends them, and records
// what the push service said. Off unless HABITS_DISPATCH_ENABLED=1.
import { cfg, hostAllowed, missing, json, rpc, sendPush, secretMatches, deps } from "../_lib/habits.mjs";

const BATCH = 50, MAX_BATCHES = 6, BUDGET_MS = 20000, CONCURRENCY = 8;

// Ops heartbeat (public.ops_heartbeat) after the secret check; refused calls only count in public.ops_unauth_hit.
// Neither can change this function's answer.
const beat = (c, ok, detail) => rpc(c, "ops_heartbeat", { p_name: "dispatch", p_ok: ok, p_detail: detail }).catch(() => {});

async function pool(items, n, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

export async function POST(request) {
  const c = cfg();
  if (!hostAllowed(request, c)) return json(404, { error: "Not found." });
  const m = /^Bearer\s+(.+)$/.exec(request.headers.get("authorization") || "");
  if (!m || !secretMatches(m[1], c.dispatchSecret)) { await rpc(c, "ops_unauth_hit", {}).catch(() => {}); return json(401, { error: "Unauthorized." }); }
  if (!c.dispatchEnabled) { await beat(c, true, { skipped: true }); return json(200, { ok: true, skipped: "HABITS_DISPATCH_ENABLED is off" }); }
  const need = missing(c, ["url", "secret", "vapidPublic", "vapidPrivate", "vapidSubject"]);
  if (need.length) return json(503, { error: "Not configured.", missing: need });

  const started = deps.now(), counts = { claimed: 0, sent: 0, gone: 0, retry: 0, fail: 0 };
  for (let b = 0; b < MAX_BATCHES && deps.now() - started < BUDGET_MS; b++) {
    let rows;
    try { rows = await rpc(c, "habit_dispatch_claim", { p_limit: BATCH, p_lease_seconds: 120 }); }
    catch (e) { await beat(c, false, { reason: "claim failed", counts }); return json(502, { error: "claim failed", counts }); }
    if (!Array.isArray(rows) || !rows.length) break;
    counts.claimed += rows.length;
    await pool(rows, CONCURRENCY, async (row) => {
      const res = await sendPush(c, row);
      counts[res.outcome] = (counts[res.outcome] || 0) + 1;
      try { await rpc(c, "habit_dispatch_result", { p_id: row.dispatch_id, p_outcome: res.outcome, p_error: res.error || null }); }
      catch { /* the lease runs out and the row is retried within its window */ }
    });
    if (rows.length < BATCH) break;
  }
  // Reminders were claimed, every attempt failed and none went out: record the run as failed so the heartbeat shows it.
  const allFailed = counts.claimed > 0 && counts.sent === 0 && counts.fail > 0;
  await beat(c, !allFailed, allFailed ? { reason: "send_failures", ...counts } : counts);
  return json(200, { ok: true, counts });
}

export function GET() { return json(405, { error: "Use POST." }, { allow: "POST" }); }

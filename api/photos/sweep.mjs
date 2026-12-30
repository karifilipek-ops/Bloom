// GET/POST /api/photos/sweep: the daily clean-up of progress photo files nobody owns any more (accounts deleted
// outside the app, and files no photo row points to after 24 hours). Called by Vercel Cron on production (GET, with
// "Authorization: Bearer <CRON_SECRET>") and by pg_cron on staging (supabase/ops/photos_sweep_enable.sql, POST).
// Loops: rpc photo_orphans(1000) with the service role, then one Storage DELETE of those full names, until a batch is
// empty (done: true) or the 8-second budget is spent (done: false; the next run carries on). Where Photos isn't live
// (PHOTOS_LIVE unset) it touches nothing. Answers 200 { removed, done } or 502 { error: 'sweep_failed', removed }.
// Logs carry counts and codes only.
import { cfg, configProblem, json, deps, photosLive, orphans, removePaths, logOutcome } from "../_lib/photos.mjs";
import { secretMatches } from "../_lib/habits.mjs";

export const BUDGET_MS = 8000;
// No single call may run past this point either (the function's maxDuration is 15 s, vercel.json): a slow listing or
// DELETE is cut off and the run ends with done: false, so it always answers. Mutable only for tests.
export const limits = { budget: BUDGET_MS, hard: 13000 };
const BATCH = 1000;

function authorized(request) {
  const m = /^Bearer\s+(\S+)$/.exec(request.headers.get("authorization") || "");
  return !!m && secretMatches(m[1], process.env.CRON_SECRET || "");
}

// runs one call with an abort signal that fires when the hard limit is reached
async function deadline(start, run) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.max(1, limits.hard - (deps.now() - start)));
  try { return await run(ctrl.signal); } finally { clearTimeout(timer); }
}

async function sweep(request) {
  if (!authorized(request)) return json(401, { error: "unauthorized" });
  const c = cfg();
  const bad = configProblem(c);
  if (bad) return bad;
  if (!photosLive()) {
    logOutcome("photos_sweep", { outcome: "photos_off", removed: 0 });
    return json(200, { removed: 0, done: true, skipped: "photos_off" });
  }
  const start = deps.now();
  let removed = 0, batches = 0;
  try {
    for (;;) {
      if (deps.now() - start >= limits.budget) {
        logOutcome("photos_sweep", { outcome: "budget", removed, batches });
        return json(200, { removed, done: false });
      }
      const names = await deadline(start, (signal) => orphans(c, BATCH, signal));
      if (!names.length) break;
      batches++;
      const n = await deadline(start, (signal) => removePaths(c, names, signal));
      // a batch that removes nothing would come back unchanged next time: stop instead of looping on it
      if (!n) throw Object.assign(new Error("no progress"), { stage: "no_progress", status: 0 });
      removed += n;
    }
  } catch (e) {
    if (e && e.timeout) {
      logOutcome("photos_sweep", { outcome: "budget", removed, batches, stage: e.stage || "unknown" });
      return json(200, { removed, done: false });
    }
    logOutcome("photos_sweep", { outcome: "sweep_failed", removed, batches, stage: e.stage || "unknown", status: e.status || 0 });
    return json(502, { error: "sweep_failed", removed });
  }
  logOutcome("photos_sweep", { outcome: "swept", removed, batches });
  return json(200, { removed, done: true });
}

export const GET = sweep;
export const POST = sweep;

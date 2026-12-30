// POST /api/photos/wipe: removes every progress photo file of the signed-in account from Storage (the D25-B
// deletion path and withdrawing photo consent). The account comes only from the verified token. Where Photos isn't
// live (PHOTOS_LIVE unset) there is nothing in Storage to remove: { removed: 0 } without a Storage call.
// Answers 200 { removed } or 502 { error: 'wipe_failed', removed }. Logs carry counts and codes only.
import { cfg, configProblem, json, verifiedUser, photosLive, wipeUser, logOutcome } from "../_lib/photos.mjs";

export async function POST(request) {
  const c = cfg();
  const bad = configProblem(c);
  if (bad) return bad;
  const user = await verifiedUser(request, c);
  if (!user) return json(401, { error: "unauthorized" });
  if (!photosLive()) { logOutcome("photos_wipe", { outcome: "photos_off", removed: 0 }); return json(200, { removed: 0 }); }
  try {
    const r = await wipeUser(c, user.id);
    logOutcome("photos_wipe", { outcome: "wiped", removed: r.removed });
    return json(200, { removed: r.removed });
  } catch (e) {
    logOutcome("photos_wipe", { outcome: "wipe_failed", removed: e.removed || 0, stage: e.stage, status: e.status });
    return json(502, { error: "wipe_failed", removed: e.removed || 0 });
  }
}

export function GET() { return json(405, { error: "method_not_allowed" }, { allow: "POST" }); }

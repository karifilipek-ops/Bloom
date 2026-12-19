// POST /api/account/delete: deletes the signed-in account and everything in it (D25-A). Order:
//   1. who: the account comes only from the caller's verified token (never the body); otherwise 401 unauthorized.
//   2. photos first, only where Photos is live (PHOTOS_LIVE=1): every file under the account's folder in Storage,
//      with the service role; on failure 502 wipe_failed (nothing else is called).
//   3. delete_my_account() with the caller's own token (cascades through every table). If it answers 'photos remain'
//      (55000: a photo arrived from another device meanwhile), wipe once more and try once more; otherwise 502
//      delete_failed.
//   4. Supabase Auth's admin delete (200, or 404 when step 3 already removed it); otherwise 502 auth_delete_failed.
//   5. 200 { deleted: true, removed }.
// Every answer carries removed (files removed so far), so the page can say exactly what happened. Retrying is safe:
// an empty folder makes step 2 a no-op. Logs carry counts and codes only.
import { cfg, configProblem, json, verifiedUser, bearer, photosLive, wipeUser, deleteAccountRow, deleteAuthUser, logOutcome } from "../_lib/photos.mjs";

export async function POST(request) {
  const c = cfg();
  const bad = configProblem(c);
  if (bad) { logOutcome("account_delete", { outcome: "not_configured" }); return bad; }
  const user = await verifiedUser(request, c);
  const token = bearer(request);
  if (!user || !token) return json(401, { error: "unauthorized" });
  let removed = 0;
  const live = photosLive();
  const wipe = async () => {
    if (!live) return null;
    try { removed += (await wipeUser(c, user.id)).removed; return null; }
    catch (e) { removed += e.removed || 0; return e; }
  };
  const done = (status, error, extra) => {
    logOutcome("account_delete", Object.assign({ outcome: error || "deleted", removed, photos: live }, extra || {}));
    return json(status, error ? { error, removed } : { deleted: true, removed });
  };

  let e = await wipe();
  if (e) return done(502, "wipe_failed", { stage: e.stage, status: e.status });
  let r = await deleteAccountRow(c, token);
  if (!r.ok && r.code === "55000") {
    e = await wipe();
    if (e) return done(502, "wipe_failed", { stage: e.stage, status: e.status, retry: true });
    r = await deleteAccountRow(c, token);
  }
  if (!r.ok) return done(502, "delete_failed", { status: r.status, code: r.code });
  const a = await deleteAuthUser(c, user.id);
  if (!a.ok) return done(502, "auth_delete_failed", { status: a.status });
  return done(200, null, { auth: a.status });
}

export function GET() { return json(405, { error: "method_not_allowed" }, { allow: "POST" }); }

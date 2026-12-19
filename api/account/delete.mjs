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
//
// Asking again after the account is gone (the page's first try timed out after the work was done): Supabase Auth now
// refuses the token, so the token is checked here instead (api/_lib/jwt.mjs: signature, exp, aud, iss), and only when
// it is genuine AND Auth's admin lookup says that account no longer exists is the answer 200
// { deleted: true, removed: 0, already: true }. Anything else stays 401. Two calls for one account at once on this
// instance run one after the other: the second answers already:true once the first has deleted the account.
import { cfg, configProblem, json, verifiedUser, bearer, photosLive, wipeUser, deleteAccountRow, deleteAuthUser, lookupAuthUser, logOutcome } from "../_lib/photos.mjs";
import { verifyAccessToken } from "../_lib/jwt.mjs";

const running = new Map();                              // account id -> Promise<status> of a deletion in progress here
const unauthorized = () => json(401, { error: "unauthorized" });
function already(why) {
  logOutcome("account_delete", { outcome: "already", removed: 0, via: why });
  return json(200, { deleted: true, removed: 0, already: true });
}

export async function POST(request) {
  const c = cfg();
  const bad = configProblem(c);
  if (bad) { logOutcome("account_delete", { outcome: "not_configured" }); return bad; }
  const token = bearer(request);
  if (!token) return unauthorized();
  const user = await verifiedUser(request, c);
  if (!user) return gone(c, token);
  // another deletion of this account in progress here: wait for it (no await between this check and running.set)
  while (running.has(user.id)) { if ((await running.get(user.id)) === 200) return already("overlap"); }
  const job = run(c, user, token);
  const status = job.then((r) => r.status, () => 500);
  running.set(user.id, status);
  try { return await job; } finally { if (running.get(user.id) === status) running.delete(user.id); }
}

// Auth refused the token: is it a genuine token for an account that no longer exists?
async function gone(c, token) {
  const v = await verifyAccessToken(c, token);
  if (!v) return unauthorized();
  while (running.has(v.sub)) { if ((await running.get(v.sub)) === 200) return already("overlap"); }
  const l = await lookupAuthUser(c, v.sub);
  if (l.found === false) return already("lookup");
  logOutcome("account_delete", { outcome: "unauthorized", lookup: l.found ? 200 : l.error });
  return unauthorized();
}

async function run(c, user, token) {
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

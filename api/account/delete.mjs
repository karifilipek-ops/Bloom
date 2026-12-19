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
// refuses the token. When Auth's answer is 403 (or 404) with error_code 'user_not_found', that alone settles it: Auth
// checks the token's signature before it looks the account up, so the token is genuine and its account is gone; the
// answer is 200 { deleted: true, removed: 0, already: true } (this works for every signing method, the legacy shared
// secret included, with no secret held here). For any other refusal the token is checked here instead (api/_lib/jwt.mjs: signature, exp, aud, iss), and only when
// it is genuine AND Auth's admin lookup says that account no longer exists is the answer 200
// { deleted: true, removed: 0, already: true }. Anything else stays 401. Two calls for one account at once on this
// instance run one after the other: the second answers already:true once the first has deleted the account.
import { cfg, configProblem, json, deps, bearer, photosLive, wipeUser, deleteAccountRow, deleteAuthUser, lookupAuthUser, logOutcome } from "../_lib/photos.mjs";
import { verifyAccessToken } from "../_lib/jwt.mjs";
import { isUuid } from "../_lib/habits.mjs";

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
  const a = await authUser(c, token);
  if (a.notFound) return goneForAuth(token);
  const user = a.user;
  if (!user) return gone(c, token);
  // another deletion of this account in progress here: wait for it (no await between this check and running.set)
  while (running.has(user.id)) { if ((await running.get(user.id)) === 200) return already("overlap"); }
  const job = run(c, user, token);
  const status = job.then((r) => r.status, () => 500);
  running.set(user.id, status);
  try { return await job; } finally { if (running.get(user.id) === status) running.delete(user.id); }
}

// GET /auth/v1/user with the caller's token (as habits.mjs verifiedUser does), keeping how Auth refused it:
// -> { user: { id } } | { notFound: true } (403/404 with error_code 'user_not_found') | {}
async function authUser(c, token) {
  const r = await deps.fetch(c.url + "/auth/v1/user", { headers: { apikey: c.publishable, authorization: "Bearer " + token } }).catch(() => null);
  if (!r) return {};
  const b = await r.json().catch(() => null);
  if (r.ok) return b && isUuid(b.id) ? { user: { id: b.id } } : {};
  // Auth's error body is { code: <status>, error_code, msg }, or { code: <error code>, message } on newer API versions
  if ((r.status === 403 || r.status === 404) && b && typeof b === "object" && (b.error_code === "user_not_found" || b.code === "user_not_found")) return { notFound: true };
  return {};
}

// Auth vouched that the token is genuine and its account is gone. A deletion of that account still running here
// (delete_my_account already removed the sign-in) is waited for first; the token's sub is read only to find it.
async function goneForAuth(token) {
  let sub = null;
  try { sub = JSON.parse(Buffer.from(token.split(".")[1] || "", "base64url").toString("utf8")).sub; } catch { /* no sub: nothing to wait for */ }
  if (isUuid(sub)) while (running.has(sub)) await running.get(sub);
  return already("auth");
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

// Server side of progress photos and account deletion: the project config, the service-role Storage wipe and the
// calls POST /api/account/delete makes. Shared by api/account/delete.mjs and api/photos/wipe.mjs.
// Logs carry counts and outcome codes only: never a token, a user id, a file name or a key.
import { deps, json, verifiedUser } from "./habits.mjs";
import { projectConfig, photosLive } from "./env.mjs";

export { deps, json, verifiedUser, photosLive };
export const BUCKET = "progress-photos";
const MAX_ROUNDS = 50;                                  // list calls per wipe (1,000 files each)

export function cfg() { return projectConfig(); }
// a 503 answer when this deployment can't reach its project, else null
export function configProblem(c) {
  if (c.error) return json(503, { error: "config" });
  if (!c.url || !c.publishable || !c.secret) return json(503, { error: "not_configured" });
  return null;
}
// the caller's access token, exactly as verifiedUser accepted it
export function bearer(request) {
  const m = /^Bearer\s+([A-Za-z0-9._-]{20,4096})$/.exec(request.headers.get("authorization") || "");
  return m ? m[1] : null;
}
// service role: the secret key as apikey (and as a bearer for a legacy service_role JWT), like habits.mjs rpc()
function service(c, extra) {
  const h = Object.assign({ apikey: c.secret }, extra || {});
  if (!c.secret.startsWith("sb_secret_")) h.authorization = "Bearer " + c.secret;
  return h;
}
async function body(r) { const t = await r.text().catch(() => ""); try { return t ? JSON.parse(t) : null; } catch { return t; } }
const fail = (removed, stage, status) => Object.assign(new Error("wipe " + stage + " failed"), { removed, stage, status: status || 0 });
const bucketMissing = (status, b) => status === 404 || status === 400 ? /bucket not found/i.test(String((b && (b.message || b.error)) || b || "")) : false;

// Removes every file under <uid>/ in the progress-photos bucket with the service role (so it works for accounts the
// members-only rules no longer admit). Lists 1,000 names at a time and deletes them by full path until a listing is
// empty; folders found under the prefix are emptied the same way. A missing bucket counts as nothing to remove.
// Resolves { removed }; rejects with { removed, stage, status } (removed = files already gone).
export async function wipeUser(c, uid) {
  let removed = 0, rounds = 0;
  const todo = [uid + "/"];
  while (todo.length) {
    const prefix = todo[todo.length - 1];
    if (++rounds > MAX_ROUNDS) throw fail(removed, "rounds");
    let r;
    try {
      r = await deps.fetch(c.url + "/storage/v1/object/list/" + BUCKET, { method: "POST", headers: service(c, { "content-type": "application/json" }),
        body: JSON.stringify({ prefix, limit: 1000, offset: 0, sortBy: { column: "name", order: "asc" } }) });
    } catch { throw fail(removed, "list"); }
    const list = await body(r);
    if (!r.ok) { if (bucketMissing(r.status, list)) return { removed }; throw fail(removed, "list", r.status); }
    const items = Array.isArray(list) ? list.filter((o) => o && typeof o.name === "string" && o.name) : [];
    const files = items.filter((o) => o.id != null).map((o) => prefix + o.name);
    if (!files.length) {
      todo.pop();
      // a folder (no id): emptied next, at most 4 levels below the account's folder
      if (prefix.split("/").length < 6) items.filter((o) => o.id == null).forEach((o) => todo.push(prefix + o.name + "/"));
      continue;
    }
    let d;
    try {
      d = await deps.fetch(c.url + "/storage/v1/object/" + BUCKET, { method: "DELETE", headers: service(c, { "content-type": "application/json" }), body: JSON.stringify({ prefixes: files }) });
    } catch { throw fail(removed, "delete"); }
    const gone = await body(d);
    if (!d.ok) { if (bucketMissing(d.status, gone)) return { removed }; throw fail(removed, "delete", d.status); }
    const n = Array.isArray(gone) ? gone.length : files.length;
    if (!n) throw fail(removed, "delete", d.status);    // nothing removed: never loop on the same names
    removed += n;
  }
  return { removed };
}

// rpc delete_my_account with the CALLER's token, so auth.uid() is the caller and the 'photos remain' guard applies.
// Resolves { ok, status, code }.
export async function deleteAccountRow(c, token) {
  let r;
  try {
    r = await deps.fetch(c.url + "/rest/v1/rpc/delete_my_account", { method: "POST",
      headers: { apikey: c.publishable, authorization: "Bearer " + token, "content-type": "application/json" }, body: "{}" });
  } catch { return { ok: false, status: 0, code: null }; }
  const b = await body(r);
  return { ok: r.ok, status: r.status, code: r.ok ? null : (b && b.code) || null };
}

// Supabase Auth's admin delete (sign-in identities and sessions); 404 means the account is already gone.
export async function deleteAuthUser(c, uid) {
  let r;
  try { r = await deps.fetch(c.url + "/auth/v1/admin/users/" + encodeURIComponent(uid), { method: "DELETE", headers: service(c) }); }
  catch { return { ok: false, status: 0 }; }
  await r.text().catch(() => "");
  return { ok: r.ok || r.status === 404, status: r.status };
}

// Supabase Auth's admin lookup: { found: true } (200), { found: false } (404: no such account), else { error: status }.
export async function lookupAuthUser(c, uid) {
  let r;
  try { r = await deps.fetch(c.url + "/auth/v1/admin/users/" + encodeURIComponent(uid), { method: "GET", headers: service(c) }); }
  catch { return { error: 0 }; }
  await r.text().catch(() => "");
  if (r.status === 404) return { found: false };
  return r.ok ? { found: true } : { error: r.status };
}

// one line per outcome: counts and codes only
export function logOutcome(what, o) {
  try { console.log(JSON.stringify(Object.assign({ event: what }, o))); } catch { /* logging never breaks a request */ }
}

// ---------- the daily sweep (api/photos/sweep.mjs) ----------
// rpc photo_orphans with the service role: up to `limit` full names in the progress-photos bucket that belong to no
// account or to no photo row (older than 24 h). Resolves an array of names; rejects with { stage: 'orphans', status }.
export async function orphans(c, limit, signal) {
  let r;
  try {
    r = await deps.fetch(c.url + "/rest/v1/rpc/photo_orphans", { method: "POST", headers: service(c, { "content-type": "application/json" }), body: JSON.stringify({ p_limit: limit }), signal });
  } catch (e) { throw Object.assign(new Error("orphans failed"), { stage: "orphans", status: 0, timeout: !!(signal && signal.aborted) }); }
  const b = await body(r);
  if (!r.ok) throw Object.assign(new Error("orphans failed"), { stage: "orphans", status: r.status });
  return Array.isArray(b) ? b.map((o) => (o && typeof o === "object" ? o.name : o)).filter((n) => typeof n === "string" && n) : [];
}
// Deletes these full names from the progress-photos bucket in one Storage call. Resolves the number removed;
// rejects with { stage: 'delete', status }.
export async function removePaths(c, names, signal) {
  if (!names.length) return 0;
  let d;
  try {
    d = await deps.fetch(c.url + "/storage/v1/object/" + BUCKET, { method: "DELETE", headers: service(c, { "content-type": "application/json" }), body: JSON.stringify({ prefixes: names }), signal });
  } catch (e) { throw Object.assign(new Error("remove failed"), { stage: "delete", status: 0, timeout: !!(signal && signal.aborted) }); }
  const gone = await body(d);
  if (!d.ok) throw Object.assign(new Error("remove failed"), { stage: "delete", status: d.status });
  return Array.isArray(gone) ? gone.length : names.length;
}

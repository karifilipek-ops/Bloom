// A small in-memory stand-in for a Supabase project (REST tables, auth, rpc stubs, Storage) and the site's two account
// endpoints, for Playwright tests. Only what the site's pages use. Tests only; never talks to a real project. Table
// reads and writes (filters, order, paging, the 1,000-row cap, upserts) go through tests/lib/postgrest-fake.js;
// install() routes a browser context to it, and handle() answers one request without a browser.
//
// makeDb(seed) options (the same names as tests/members-harness.js where both have them):
//   tables, files       seed rows and Storage objects ({ "<uid>/<name>": { type, body, created_at? } }; a seeded
//                       object without created_at is 30 days old, an uploaded one is stamped now)
//   maxRows             rows per read (default 1000, like Supabase's db-max-rows)
//   constraints         per-table row rules (see tests/lib/postgrest-fake.js)
//   member: false       not in the members beta, as the staging gate's restrictive "members only" policies (for all,
//                       using and with check is_member()) answer: rpc/member_me says so; members-only tables read []
//                       and refuse inserts and upserts with 403 42501, while an update or delete matches no rows and
//                       answers like one that matched none (no error); Storage lists [], refuses uploads with 403,
//                       signs nothing (Object not found) and deletes nothing ([], the files stay). save_progress_photo
//                       (an insert) answers 403 42501; delete_progress_photos and withdraw_photo_consent (SECURITY
//                       INVOKER deletes) find no rows and answer []; photo_usage and delete_my_account (SECURITY
//                       DEFINER) still answer. The service role (the secret key, as the site's endpoints send it)
//                       bypasses all of this, like the real one: it lists, signs and removes any account's files.
//                       db.member can be flipped between requests. tester: false makes member_me report tester false.
//                       With consent: false as well, membership answers first (403 42501, never consent_required, with
//                       or without consent rows), as the database's consent trigger steps aside for a non-member.
//   consent: false      the health-consent gate (C9): inserts into body_measurements, weight_log, saved_results,
//                       habits, progress_photo_sessions and progress_photos, save_progress_photo, and a profiles
//                       insert or update that sets weight_goal, goal_range_low or goal_range_high, answer 400 P0001
//                       consent_required while the account has no health_consents row (photo writes also need a
//                       photo_consents row). Inserts and edits (PATCH) both count, as the trigger's BEFORE INSERT OR
//                       UPDATE; a profiles write passes when its goal values are unchanged or cleared, and a saved
//                       result already stored (same client_id) passes. Default: consent given, nothing is checked,
//                       and a read of health_consents or photo_consents for an account without a row answers one
//                       current row ({ user_id, version: POLICY_VERSION from assets/js/legal.js }, not stored in
//                       db.tables), so BMAuth's health check and the photos page's consent check (F10) see consent
//                       given too, until the page writes that table (then it answers as stored: a withdrawal stays).
//   failNext            { key: n | { count, status, body } | { skip, fail, status, body } }. Keys: a table name,
//                       'rpc/<name>' (every rpc, member_me included: it answers 503 by default), 'storage' (any
//                       Storage request), 'storage-upload', 'storage-delete', 'storage-list', 'storage-sign',
//                       '/api/photos/wipe' and '/api/account/delete' (see below). A bare count answers the key's
//                       default failure (tables and rpcs 500 XX000, member_me 503, Storage 500, the endpoints 502).
//   delay               { key: ms | { ms, count, mode } }, same keys as failNext. mode 'respond-late' (default):
//                       wait, then apply the request and answer (it is applied even if the browser gave up);
//                       'store-then-respond' (Storage uploads) and 'commit-then-respond' (rpcs): apply first, then
//                       wait before answering. count: how many requests to delay (default: all).
//   usageSeq            photo_usage answers, one per call; the last one repeats. Without it photo_usage counts the
//                       caller's sessions, files and bytes against db.limits.
//   limits              { sessions, files, bytes } (default 1100, 10000, 5 GB, C36); uploads past files or bytes
//                       are refused like the Storage limit policy, a new date past sessions like the session guard.
//   photosLive: false   the real endpoints run as where Photos isn't live (PHOTOS_LIVE unset: no Storage calls)
// db.uploads lists every stored Storage upload { method, path, cacheControl, upsert, contentType } (the request's own
// cache-control, x-upsert and content-type headers, F4).
// db.log lists every request ("METHOD /path?query"); db.unanswered lists requests the browser abandoned before the
// answer arrived; await db.idle() waits for requests still being handled (delays). db.deleted turns true once the
// account is deleted (delete_my_account or the admin delete); db.apiPlan and db.apiLog: see install().
//
// rpc stubs with the real rules (F7, F10): save_progress_photo (photo_exists unless p_replace, or p_prior_paths holds
// the stored path; returns { session, photo, old }), delete_progress_photos (returns every file path of the deleted
// rows; the last angle takes its date with it), photo_usage, withdraw_photo_consent, member_me, and delete_my_account
// v3 (C31): 42501 without a signed-in caller, 'photos remain' (55000) while the caller's files are in Storage, else
// every row of the caller goes and the account with it (204). DELETE /auth/v1/admin/users/<uid> (the service role
// only) removes the account and its rows, and answers 404 once the account is gone; GET /auth/v1/user then answers
// 403 user_not_found for that account's token, as Supabase Auth does.
// The site's endpoints, two ways:
//   install(ctx, host, db, uid)            the REAL modules from api/ (POST /api/account/delete, /api/photos/wipe) run
//                                          against this stand-in (tests/lib/account-api.js), Photos live unless
//                                          db.photosLive is false; db.apiPlan: scripted answers used first; db.apiLog:
//                                          what the page sent and got. The page and the server are tested together.
//   install(ctx, host, db, uid, { site })  small stand-ins on the site's origin, for failure shapes: POST
//                                          /api/photos/wipe removes the files under the bearer token's account and
//                                          answers { removed }; POST /api/account/delete wipes them, clears that
//                                          account's rows, logs "admin-delete <uid>" and answers { deleted: true,
//                                          removed }. A failNext answer for /api/account/delete whose body is { error:
//                                          'delete_failed' } or { error: 'auth_delete_failed' } without removed first
//                                          does the stages before that failure (the wipe; for auth_delete_failed also
//                                          the rows) and reports removed; 'wipe_failed' changes nothing.
const PG = require("./lib/postgrest-fake"), { failurePlan } = PG;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function session(uid, email) {
  const now = Math.floor(Date.now() / 1000);
  const token = b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ sub: uid, exp: now + 3600, iat: now, role: "authenticated", aud: "authenticated" }) + ".sig";
  return { access_token: token, refresh_token: "r1", token_type: "bearer", expires_in: 3600, expires_at: now + 3600,
    user: { id: uid, aud: "authenticated", role: "authenticated", email, app_metadata: {}, user_metadata: { given_name: "Tony" }, created_at: new Date().toISOString() } };
}
// Unique keys per table, each table a list of keys, as the migrations declare them
// (supabase/migrations/20261202000000_saved_results.sql, 20261203120000_profiles_weight_log.sql and
// 20261220000400_progress_photos_measurements.sql; health_consents as C9 specifies it). A plain insert that repeats
// any key is 409 23505; an upsert with no on_conflict uses the primary key. The primary key is PRIMARY[t], default
// ["id"] (the fake's generated ids are unique, so "id" isn't listed as a key).
// body_measurements: one reading per kind, side and day, with a null side counted as one value (NULLS NOT DISTINCT, F9).
const UNIQUE = {
  body_measurements: [{ columns: ["user_id", "kind", "side", "measured_on"], nullsNotDistinct: true }],
  weight_log: [["user_id", "logged_on"]],
  saved_results: [["user_id", "client_id"]],
  progress_photo_sessions: [["user_id", "taken_on"], ["id", "user_id"]],
  progress_photos: [["session_id", "angle"]],
  profiles: [["user_id"]], photo_consents: [["user_id"]], health_consents: [["user_id"]],
};
const PRIMARY = { profiles: ["user_id"], photo_consents: ["user_id"], health_consents: ["user_id"] };
// Like PostgREST, on_conflict only matters with a Prefer: resolution header (merge-duplicates or ignore-duplicates;
// PostgREST's Plan.hs adds the ON CONFLICT clause only then, so without one it is a plain insert). With one, the target
// must name the columns of one of the table's unique keys or its primary key, in any order (PostgREST strips spaces
// around each name); any other target is Postgres's 400 42P10 and nothing is written. null when the target is fine.
function conflictTargetError(t, onConflict) {
  const want = onConflict.split(",").map((c) => c.trim()).sort().join();
  const keys = (UNIQUE[t] || []).map((k) => k.columns || k).concat([PRIMARY[t] || ["id"]]);
  if (keys.some((k) => k.slice().sort().join() === want)) return null;
  return pgErr(400, "42P10", "there is no unique or exclusion constraint matching the ON CONFLICT specification");
}
// tables behind the members-only policies (C2), and the tables the consent trigger guards (C9; photos need both rows)
const MEMBERS_ONLY = ["profiles", "weight_log", "saved_results", "body_measurements", "progress_photo_sessions", "progress_photos", "photo_consents"];
const CONSENTED = ["body_measurements", "weight_log", "saved_results", "habits", "progress_photo_sessions", "progress_photos"];
const PHOTO_TABLES = ["progress_photo_sessions", "progress_photos"];
// the consent records (C9, C29): each reads one current row by default (see consent above)
const CONSENT_TABLES = ["health_consents", "photo_consents"];
// profiles is gated only when a write sets a weight-goal column to a new non-null value (C9; the trigger's goal_cols)
const GOAL_COLUMNS = ["weight_goal", "weight_goal_unit", "goal_mode", "goal_start", "milestone_step", "goal_range_low", "goal_range_high"];
const LIMITS = { sessions: 1100, files: 10000, bytes: 5368709120 };
const BUCKET = "progress-photos";
// the policy version consent writes store (assets/js/legal.js)
const POLICY_VERSION = /POLICY_VERSION:\s*"([^"]+)"/.exec(require("fs").readFileSync(require("path").join(__dirname, "..", "assets/js/legal.js"), "utf8"))[1];
// The consent trigger's rule, in small (supabase/migrations/20261220000200_consent.sql): does writing these rows need
// consent? Health tables: every insert and every edit (PATCH), except an insert into saved_results of a client_id
// this account already has (an idempotent retry). profiles: only a weight-goal column set to a new non-null value
// (an unchanged value or clearing passes). rows: the table's current rows; uid: the caller.
function needsConsent(t, method, list, rows, uid) {
  const same = (a, b) => (a == null || b == null ? a == b : (isFinite(a) && isFinite(b) ? +a === +b : String(a) === String(b)));
  if (t === "profiles") {
    const cur = (rows || []).find((r) => r.user_id === uid) || {};
    return list.some((x) => x && GOAL_COLUMNS.some((k) => x[k] != null && !same(x[k], cur[k])));
  }
  if (!CONSENTED.includes(t)) return false;
  if (method === "POST" && t === "saved_results") return list.some((x) => !(x && x.client_id && (rows || []).some((r) => r.user_id === uid && r.client_id === x.client_id)));
  return true;
}
let seq = 0;
// an upload body: raw bytes, or (what supabase-js sends for a Blob) multipart form data with the file in one part
function fileFrom(ct, buf) {
  const m = /boundary=([^;]+)/.exec(ct);
  if (!m) return { type: ct || "application/octet-stream", body: buf };
  const sep = Buffer.from("--" + m[1]);
  let i = buf.indexOf(sep);
  while (i >= 0) {
    const next = buf.indexOf(sep, i + sep.length); if (next < 0) break;
    const part = buf.slice(i + sep.length + 2, next - 2), he = part.indexOf("\r\n\r\n");
    const headers = part.slice(0, he).toString(), body = part.slice(he + 4);
    const t = /content-type:\s*([^\r\n]+)/i.exec(headers);
    if (t && !/name="cacheControl"/.test(headers)) return { type: t[1].trim(), body };
    i = next;
  }
  return { type: "application/octet-stream", body: buf };
}
function makeDb(seed = {}) {
  const old = new Date(Date.now() - 30 * 86400000).toISOString(), files = {};
  Object.keys(seed.files || {}).forEach((k) => { files[k] = Object.assign({ created_at: old }, seed.files[k]); });
  const db = { tables: Object.assign({ body_measurements: [], weight_log: [], profiles: [], saved_results: [], progress_photo_sessions: [], progress_photos: [], photo_consents: [], health_consents: [] }, seed.tables || {}),
    files, xp: seed.xp || 100, failNext: Object.assign({}, seed.failNext || {}), delay: Object.assign({}, seed.delay || {}), log: [], unanswered: [],
    maxRows: seed.maxRows === undefined ? 1000 : seed.maxRows, constraints: seed.constraints || null, uploads: [],
    member: seed.member, tester: seed.tester, consent: seed.consent === false ? false : true, photosLive: seed.photosLive,
    usageSeq: seed.usageSeq ? seed.usageSeq.slice() : null, limits: Object.assign({}, LIMITS, seed.limits || {}), signSeq: 0, pending: new Set(), consentTouched: new Set() };
  db.idle = async () => { while (db.pending.size) await Promise.allSettled([...db.pending]); };
  return db;
}

// ---------- small helpers ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = (st, d, h) => ({ status: st, contentType: "application/json", headers: h, body: JSON.stringify(d) });
const pgErr = (status, code, message, hint) => json(status, { code, message, details: null, hint: hint || null });
const rls = (table) => pgErr(403, "42501", 'new row violates row-level security policy for table "' + table + '"');
const storageDenied = () => json(403, { statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy" });
const utcDay = (plus) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + (plus || 0)); return d.toISOString().slice(0, 10); };
const sizeOf = (f) => (f && f.body ? f.body.length : 0);
const mine = (db, uid) => Object.keys(db.files).filter((k) => k.startsWith(uid + "/"));
const has = (db, t, uid) => (db.tables[t] || []).some((r) => r.user_id === uid);
// the service role, as the site's endpoints send it: the secret key as apikey, or a legacy service_role JWT as bearer
function isService(headers) {
  if (/^sb_secret_/.test(String(headers.apikey || ""))) return true;
  const parts = String(headers.authorization || "").replace(/^Bearer\s+/i, "").split(".");
  if (parts.length !== 3) return false;
  try { return JSON.parse(Buffer.from(parts[1], "base64url").toString()).role === "service_role"; } catch (e) { return false; }
}
function bearerSub(headers) {
  const parts = String(headers.authorization || "").replace(/^Bearer\s+/i, "").split(".");
  if (parts.length !== 3) return null;
  try { const pl = JSON.parse(Buffer.from(parts[1], "base64url").toString()); return pl.sub && (!pl.exp || pl.exp * 1000 > Date.now()) ? pl.sub : null; } catch (e) { return null; }
}
// the request's route name, the key used by failNext and delay
function routeOf(m, p) {
  if (p.startsWith("/rest/v1/rpc/")) return "rpc/" + p.slice(13);
  if (p.startsWith("/rest/v1/")) return p.slice(9);
  if (p === "/api/photos/wipe" || p === "/api/account/delete") return p;
  const S = "/storage/v1/object";
  if (!p.startsWith(S)) return "auth";
  if (p.startsWith(S + "/sign/")) return m === "GET" ? "storage-download" : "storage-sign";
  if (p.startsWith(S + "/list/")) return "storage-list";
  if (m === "DELETE") return "storage-delete";
  return "storage-upload";
}
const DEFAULT_FAIL = {
  storage: { status: 500, body: { statusCode: "500", error: "fail", message: "Simulated failure" } },
  "rpc/member_me": { status: 503, body: { message: "upstream unavailable" } },
  api: { status: 502, body: { error: "wipe_failed", removed: 0 } },
  other: { status: 500, body: { message: "Simulated failure", code: "XX000" } },
};
function takeFail(db, key) {
  const d = key.startsWith("storage") ? DEFAULT_FAIL.storage : key.startsWith("/api/") ? DEFAULT_FAIL.api : DEFAULT_FAIL[key] || DEFAULT_FAIL.other;
  return failurePlan(db.failNext, d).take(key);
}
function takeDelay(db, key) {
  const e = db.delay && db.delay[key];
  if (e == null) return null;
  if (typeof e === "number") return { ms: e, mode: "respond-late" };
  if (e.count !== undefined) { if (e.count <= 0) return null; e.count--; }
  return { ms: e.ms || 0, mode: e.mode || "respond-late" };
}
// the consent trigger: null when the write may go ahead
function consentRefusal(db, uid, photos) {
  if (db.consent !== false) return null;
  if (has(db, "health_consents", uid) && (!photos || has(db, "photo_consents", uid))) return null;
  return pgErr(400, "P0001", "consent_required", "consent_required");
}
// every file path a photo row names
const pathsOf = (ph) => [ph.path, ph.thumb_path, ph.mask_path].filter(Boolean);
function dropSessions(db, uid, ids) {
  const T = db.tables, gone = new Set(ids), out = [];
  T.progress_photos = T.progress_photos.filter((ph) => { if (gone.has(ph.session_id) && ph.user_id === uid) { out.push(...pathsOf(ph)); return false; } return true; });
  T.progress_photo_sessions = T.progress_photo_sessions.filter((s) => !(gone.has(s.id) && s.user_id === uid));
  return out;
}
function wipeFiles(db, uid) { const ks = mine(db, uid); ks.forEach((k) => delete db.files[k]); return ks.length; }
function clearRows(db, uid) { Object.keys(db.tables).forEach((t) => { db.tables[t] = db.tables[t].filter((r) => r.user_id !== uid); }); }
// the account is gone: its rows (auth.users cascades through every user table), and db.deleted for the page's account
function dropAccount(db, uid, who) {
  clearRows(db, who);
  db.gone = db.gone || new Set(); db.gone.add(who);
  if (who === uid) db.deleted = true;
}

// ---------- rpc stubs ----------
const RPC = {
  // F7: one call saves a date and an angle; an existing photo is replaced only on request
  save_progress_photo(db, uid, a) {
    const refused = consentRefusal(db, uid, true); if (refused) return refused;
    if (!["front", "side", "back"].includes(a.p_angle)) return pgErr(400, "23514", 'new row for relation "progress_photos" violates check constraint "progress_photos_angle_check"');
    if ([a.p_path, a.p_thumb_path].some((x) => typeof x !== "string" || !x.startsWith(uid + "/"))) return rls("progress_photos");
    if (!a.p_taken_on || a.p_taken_on > utcDay(1)) return pgErr(400, "P0001", "That date is in the future", "photo_future_date");
    const T = db.tables, now = new Date().toISOString();
    let sess = T.progress_photo_sessions.find((s) => s.user_id === uid && s.taken_on === a.p_taken_on);
    if (!sess && T.progress_photo_sessions.filter((s) => s.user_id === uid).length >= db.limits.sessions) return pgErr(400, "P0001", "Photo date limit reached", "photo_session_limit");
    const o = sess && T.progress_photos.find((ph) => ph.session_id === sess.id && ph.angle === a.p_angle);
    const mayReplace = !!a.p_replace || !!(o && o.path && (a.p_prior_paths || []).includes(o.path));
    if (o && !mayReplace) return pgErr(400, "P0001", "A photo for this date and angle is already saved", "photo_exists");
    if (!sess) { sess = { id: "s" + (++seq) + "-rpc", user_id: uid, taken_on: a.p_taken_on, created_at: now }; T.progress_photo_sessions.push(sess); }
    const fields = { path: a.p_path, thumb_path: a.p_thumb_path, mask_path: null, width: a.p_width, height: a.p_height, adjust: {}, source: a.p_source, captured_at: a.p_captured_at == null ? null : a.p_captured_at };
    let row, old = [];
    if (o) { old = pathsOf(o); Object.assign(o, fields, { updated_at: now }); row = o; }
    else { row = Object.assign({ id: "ph" + (++seq) + "-rpc", user_id: uid, session_id: sess.id, angle: a.p_angle, created_at: now }, fields); T.progress_photos.push(row); }
    return json(200, { session: { id: sess.id, taken_on: sess.taken_on }, photo: Object.assign({}, row), old });
  },
  // F7: returns every file path of the deleted rows
  delete_progress_photos(db, uid, a) {
    const T = db.tables, sess = T.progress_photo_sessions.find((s) => s.id === a.p_session && s.user_id === uid);
    if (!sess) return json(200, []);
    if (a.p_angle == null) return json(200, dropSessions(db, uid, [sess.id]));
    const ph = T.progress_photos.find((x) => x.session_id === sess.id && x.angle === a.p_angle);
    if (!ph) return json(200, []);
    T.progress_photos = T.progress_photos.filter((x) => x !== ph);
    if (!T.progress_photos.some((x) => x.session_id === sess.id)) T.progress_photo_sessions = T.progress_photo_sessions.filter((s) => s !== sess);
    return json(200, pathsOf(ph));
  },
  // F5: the caller's usage and the limits
  photo_usage(db, uid) {
    if (db.usageSeq && db.usageSeq.length) return json(200, db.usageSeq.length > 1 ? db.usageSeq.shift() : db.usageSeq[0]);
    const ks = mine(db, uid);
    return json(200, { sessions: db.tables.progress_photo_sessions.filter((s) => s.user_id === uid).length, files: ks.length,
      bytes: ks.reduce((n, k) => n + sizeOf(db.files[k]), 0), limits: Object.assign({}, db.limits) });
  },
  // F10: deletes every date and photo row of the caller and the photo consent; returns their file paths
  withdraw_photo_consent(db, uid) {
    const out = dropSessions(db, uid, db.tables.progress_photo_sessions.filter((s) => s.user_id === uid).map((s) => s.id));
    db.tables.photo_consents = db.tables.photo_consents.filter((r) => r.user_id !== uid);
    return json(200, out);
  },
};
const PHOTO_RPCS = Object.keys(RPC);

// ---------- one request ----------
// One request to the stand-in project (or one of the site's photo endpoints), without a browser.
// req: { method, url, headers, body (Buffer or string or null) }. Returns what route.fulfill takes.
function handle(db, uid, req) {
  if (!db.pending) db.pending = new Set();
  const pr = answer(db, uid, req);
  db.pending.add(pr);
  pr.then(() => db.pending.delete(pr), () => db.pending.delete(pr));
  return pr;
}
async function answer(db, uid, req) {
  const url = new URL(req.url), m = String(req.method || "GET").toUpperCase(), p = decodeURIComponent(url.pathname);
  const headers = {}; Object.keys(req.headers || {}).forEach((k) => { headers[k.toLowerCase()] = req.headers[k]; });
  const raw = req.body == null ? null : Buffer.isBuffer(req.body) ? req.body : Buffer.from(String(req.body));
  db.log.push(m + " " + p + url.search);
  if (p.startsWith("/auth/v1/token")) return json(200, session(uid, "tester@example.com"));
  if (p.startsWith("/auth/v1/user")) {                  // as Supabase Auth: a deleted account's token gets 403 user_not_found
    const who = bearerSub(headers) || uid;
    if ((db.gone && db.gone.has(who)) || (db.deleted && who === uid)) return json(403, { code: 403, error_code: "user_not_found", msg: "User from sub claim in JWT does not exist" });
    return json(200, session(uid, "tester@example.com").user);
  }
  if (p.startsWith("/auth/v1/logout")) return { status: 204, body: "" };
  const key = routeOf(m, p);
  // the site's endpoints take their planned failure after the method and token checks (see route)
  const failed = key.startsWith("/api/") ? null : (key.startsWith("storage") && takeFail(db, "storage")) || takeFail(db, key);
  if (failed) return json(failed.status, failed.body, failed.headers);
  const delay = takeDelay(db, key);
  const run = () => route(db, uid, { url, m, p, key, headers, raw });
  if (!delay) return run();
  if (delay.mode === "store-then-respond" || delay.mode === "commit-then-respond") { const out = await run(); await sleep(delay.ms); return out; }
  await sleep(delay.ms);
  return run();
}
async function route(db, uid, r) {
  const { url, m, p, key, headers, raw } = r;
  const text = () => (raw ? raw.toString("utf8") : null);
  const denied = db.member === false, svc = isService(headers);
  // ---------- the site's photo endpoints (service role: membership doesn't matter) ----------
  if (key === "/api/photos/wipe" || key === "/api/account/delete") {
    if (m !== "POST") return json(405, { error: "method_not_allowed" });
    const sub = bearerSub(headers);
    if (!sub) return json(401, { error: "unauthorized" });
    const failed = takeFail(db, key);
    if (key === "/api/photos/wipe") return failed ? json(failed.status, failed.body) : json(200, { removed: wipeFiles(db, sub) });
    if (failed) {
      const body = Object.assign({}, failed.body);
      if (body.removed === undefined) {
        body.removed = 0;
        if (body.error === "delete_failed" || body.error === "auth_delete_failed") body.removed = wipeFiles(db, sub);
        if (body.error === "auth_delete_failed") clearRows(db, sub);
      }
      return json(failed.status, body);
    }
    const removed = wipeFiles(db, sub);
    clearRows(db, sub);
    db.log.push("admin-delete " + sub);
    return json(200, { deleted: true, removed });
  }
  // ---------- rpc ----------
  if (key === "rpc/habit_xp_state") return json(200, { total: db.xp });
  if (key === "rpc/member_me") return json(200, { member: db.member !== false, tester: db.tester !== false });   // invite-only members beta
  // delete_my_account v3 (C31), with the caller's own token (SECURITY DEFINER: membership doesn't matter)
  if (key === "rpc/delete_my_account") {
    const who = bearerSub(headers);
    if (!who) return pgErr(401, "42501", "Not signed in");
    if (mine(db, who).length) return pgErr(500, "55000", "photos remain");   // PostgREST answers class 55 with 500
    dropAccount(db, uid, who);
    return { status: 204, body: "" };
  }
  if (key.startsWith("rpc/") && RPC[key.slice(4)]) {
    const fn = key.slice(4);
    if (denied && fn === "save_progress_photo") return rls("progress_photo_sessions");
    if (denied && (fn === "delete_progress_photos" || fn === "withdraw_photo_consent")) return json(200, []);
    let args = {}; try { args = JSON.parse(text() || "{}") || {}; } catch (e) { return pgErr(400, "PGRST102", "Empty or invalid json"); }
    return RPC[fn](db, uid, args);
  }
  // ---------- Supabase Auth's admin delete (the service role only); 404 once the account is gone ----------
  if (p.startsWith("/auth/v1/admin/users/")) {
    if (m !== "DELETE") return json(405, { message: "method not allowed" });
    if (!svc) return json(403, { code: 403, error_code: "not_admin", msg: "User not allowed" });
    const who = p.slice("/auth/v1/admin/users/".length);
    if ((db.gone && db.gone.has(who)) || (db.deleted && who === uid)) return json(404, { message: "User not found" });
    dropAccount(db, uid, who);
    return json(200, {});
  }
  // ---------- Storage ----------
  const S = "/storage/v1/object";
  if (p.startsWith(S)) {
    // members mode: the members-only storage policy hides every object (list [], sign "not found", delete removes
    // nothing) and refuses uploads; a link signed earlier still downloads (it carries its own token)
    if (denied && !svc && key === "storage-upload") return storageDenied();
    const signed = (x) => "/object/sign/" + BUCKET + "/" + x + "?token=" + (++db.signSeq);
    const readable = (x) => !!db.files[x] && (svc || (!denied && x.startsWith(uid + "/")));
    if (m === "POST" && p === S + "/sign/" + BUCKET) {
      const body = JSON.parse(text() || "{}");
      return json(200, (body.paths || []).map((x) => readable(x) ? { path: x, signedURL: signed(x), error: null } : { path: x, signedURL: null, error: "Object not found" }));
    }
    if (m === "POST" && p.startsWith(S + "/sign/" + BUCKET + "/")) {
      const x = p.slice((S + "/sign/" + BUCKET + "/").length);
      return readable(x) ? json(200, { signedURL: signed(x) }) : json(400, { statusCode: "404", error: "not_found", message: "Object not found" });
    }
    if (m === "GET" && p.startsWith(S + "/sign/" + BUCKET + "/")) {
      const x = p.slice((S + "/sign/" + BUCKET + "/").length), f = db.files[x];
      return f ? { status: 200, contentType: f.type, body: f.body } : json(404, { message: "Object not found" });
    }
    if (m === "POST" && p.startsWith(S + "/list/" + BUCKET)) return json(200, svc ? list(db, null, JSON.parse(text() || "{}")) : denied ? [] : list(db, uid, JSON.parse(text() || "{}")));
    if (m === "DELETE" && p === S + "/" + BUCKET) {
      const body = JSON.parse(text() || "{}"), now = new Date().toISOString();
      const gone = (body.prefixes || []).filter((k) => readable(k));
      gone.forEach((k) => delete db.files[k]);
      return json(200, gone.map((k) => ({ name: k, bucket_id: BUCKET, updated_at: now })));
    }
    if ((m === "POST" || m === "PUT") && p.startsWith(S + "/" + BUCKET + "/")) {
      const x = p.slice((S + "/" + BUCKET + "/").length);
      if (!x.startsWith(uid + "/")) return storageDenied();
      if (db.files[x] && m === "POST" && headers["x-upsert"] !== "true") return json(400, { statusCode: "409", error: "Duplicate", message: "The resource already exists" });
      // the storage limit policy (F5): within the account's file count and byte total
      const ks = mine(db, uid);
      if (!db.files[x] && (ks.length >= db.limits.files || ks.reduce((n, k) => n + sizeOf(db.files[k]), 0) >= db.limits.bytes)) return storageDenied();
      db.files[x] = Object.assign(fileFrom(headers["content-type"] || "", raw || Buffer.alloc(0)), { created_at: new Date().toISOString() });
      db.uploads.push({ method: m, path: x, cacheControl: headers["cache-control"] || null, upsert: headers["x-upsert"] || null, contentType: headers["content-type"] || null });
      return json(200, { Key: BUCKET + "/" + x, Id: "id-" + (++seq) });
    }
    return json(404, { message: "not handled " + m + " " + p });
  }
  // ---------- REST tables: rows, filters, order, paging and upserts come from the shared PostgREST fake ----------
  const t = key;
  if (!db.tables[t]) return { status: 404, body: "" };
  if (m === "POST" && url.searchParams.has("on_conflict") && /resolution=(merge|ignore)-duplicates/i.test(String(headers.prefer || ""))) { const bad = conflictTargetError(t, url.searchParams.get("on_conflict")); if (bad) return bad; }
  // members mode: reads, updates and deletes see no rows (the restrictive policy's USING), inserts fail its WITH CHECK
  const hidden = denied && MEMBERS_ONLY.includes(t);
  if (hidden && m === "POST") return rls(t);
  let body = raw;
  // the consent trigger, in small (consent: false): a write that needsConsent() answers 400 P0001 consent_required
  // while the account has no health_consents row (photo rows: also no photo_consents row); null: it may go ahead
  const refuses = (list) => (needsConsent(t, m, list, db.tables[t], uid) ? consentRefusal(db, uid, PHOTO_TABLES.includes(t)) : null);
  if (m === "PATCH" && !hidden) {                         // members mode: the update matches no rows, so no trigger fires
    let patch; try { patch = JSON.parse(text() || "{}"); } catch (e) { patch = null; }
    const refused = patch && refuses([patch]); if (refused) return refused;
  }
  if (m === "POST") {
    // the policies, in small: a row is written for the signed-in account (user_id defaults to it), never for another
    let list; try { list = [].concat(JSON.parse(text() || "[]")); } catch (e) { list = null; }
    if (list) {
      for (const x of list) { if (x && x.user_id != null && x.user_id !== uid) return json(403, { message: "new row violates row-level security policy", code: "42501" }); }
      const refused = refuses(list); if (refused) return refused;
      body = JSON.stringify(list.map((x) => Object.assign({}, x, { user_id: (x && x.user_id) || uid })));
      // a body that named columns must name user_id too, now that every row has it
      if (url.searchParams.has("columns") && !/(^|,)"?user_id"?(,|$)/.test(url.searchParams.get("columns"))) url.searchParams.set("columns", url.searchParams.get("columns") + ',"user_id"');
    }
  }
  const now = () => new Date().toISOString();
  // consent given (the default): an account without a consent row reads one current row, never stored, until the
  // page writes that table itself (a record or a withdrawal: from then on the table answers as stored, so a withdrawal
  // stays withdrawn)
  if (m !== "GET" && m !== "HEAD" && CONSENT_TABLES.includes(t)) db.consentTouched.add(t + ":" + uid);
  const given = m === "GET" && CONSENT_TABLES.includes(t) && db.consent !== false && !hidden && !has(db, t, uid) && !db.consentTouched.has(t + ":" + uid);
  const rowsIn = given ? db.tables[t].concat([{ user_id: uid, version: POLICY_VERSION, consented_at: "2026-01-01T00:00:00.000Z" }]) : db.tables[t];
  const out = PG.handle({ method: m, url, headers, body }, rowsIn, {
    table: t, maxRows: db.maxRows, unique: UNIQUE[t] || [], constraints: db.constraints,
    visible: (row) => !hidden && row.user_id === uid,   // own rows only, for reads too (RLS)
    insertDefaults: () => ({ id: "r" + (++seq) + "-" + t, created_at: now(), updated_at: now() }),
    updateDefaults: () => ({ updated_at: now() }),
  });
  if (!given) db.tables[t] = out.rows;
  if (m === "DELETE" && out.status < 300 && t === "progress_photo_sessions") { const ids = new Set(db.tables[t].map((s) => s.id)); db.tables.progress_photos = db.tables.progress_photos.filter((ph) => ids.has(ph.session_id)); }
  return { status: out.status, headers: Object.assign({ "access-control-expose-headers": "Content-Range" }, out.headers), body: out.body };
}
// Storage list, like the real API: only the caller's own folder (RLS; uid null: the service role, every folder), names
// relative to the prefix, sub-folders as entries with id null, sortBy { column: name | created_at | updated_at, order },
// search, limit (default 100), offset.
function list(db, uid, body) {
  const pre = body.prefix ? String(body.prefix).replace(/\/?$/, "/") : "";
  const seen = new Set(), out = [];
  Object.keys(db.files).filter((k) => (uid == null || k.startsWith(uid + "/")) && k.startsWith(pre)).forEach((k) => {
    const rest = k.slice(pre.length), slash = rest.indexOf("/");
    if (slash >= 0) { const name = rest.slice(0, slash); if (!seen.has(name)) { seen.add(name); out.push({ name, id: null, updated_at: null, created_at: null, last_accessed_at: null, metadata: null }); } return; }
    const f = db.files[k];
    out.push({ name: rest, id: "obj-" + k, updated_at: f.created_at, created_at: f.created_at, last_accessed_at: f.created_at,
      metadata: { size: sizeOf(f), mimetype: f.type, cacheControl: "max-age=3600" } });
  });
  const search = body.search ? String(body.search).toLowerCase() : "";
  const sort = body.sortBy || {}, col = ["name", "created_at", "updated_at"].includes(sort.column) ? sort.column : "name", desc = String(sort.order || "asc").toLowerCase() === "desc";
  const v = (e) => (e[col] == null ? "" : e[col]);
  const sorted = out.filter((e) => !search || e.name.toLowerCase().startsWith(search))
    .sort((a, b) => (v(a) < v(b) ? -1 : v(a) > v(b) ? 1 : a.name < b.name ? -1 : 1) * (desc ? -1 : 1));
  const offset = Math.max(0, Number(body.offset) || 0), limit = body.limit == null ? 100 : Math.max(0, Number(body.limit));
  return sorted.slice(offset, offset + limit);
}
// Routes a browser context's requests for the project (host) to the stand-in, and the site's POST /api/account/delete
// and /api/photos/wipe: by default to the real modules (tests/lib/account-api.js), with opts.site to the stand-ins
// above. A request the browser gave up on (an abort, a closed page) is still applied; its path goes to db.unanswered.
async function install(ctx, host, db, uid, opts = {}) {
  const serve = async (rt) => {
    const r = rt.request();
    const out = await handle(db, uid, { method: r.method(), url: r.url(), headers: r.headers(), body: r.postDataBuffer() });
    try { await rt.fulfill(out); } catch (e) { db.unanswered.push(r.method() + " " + new URL(r.url()).pathname); }
  };
  await ctx.route(host + "/**", serve);
  if (opts.site) {
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    await ctx.route(new RegExp("^" + esc(opts.site.replace(/\/$/, "")) + "/api/(photos/wipe|account/delete)(\\?.*)?$"), serve);
    return;
  }
  db.apiPlan = db.apiPlan || []; db.apiLog = db.apiLog || [];
  await require("./lib/account-api.js").route(ctx, { plan: db.apiPlan, log: db.apiLog,
    env: { SUPABASE_URL: host, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test", SUPABASE_SECRET_KEY: "sb_secret_test_fake", PHOTOS_LIVE: db.photosLive === false ? "" : "1" },
    project: (req) => handle(db, uid, req) });
}
module.exports = { session, makeDb, install, handle, UNIQUE, PRIMARY, MEMBERS_ONLY, CONSENTED, LIMITS, POLICY_VERSION };

// A small in-memory stand-in for a Supabase project (REST tables, auth, an XP rpc, Storage), for Playwright tests.
// Only what the site's pages use. Tests only; never talks to a real project. Table reads and writes (filters,
// order, paging, the 1,000-row cap, upserts) go through tests/lib/postgrest-fake.js; install() routes a browser
// context to it, and handle() answers one request without a browser.
const PG = require("./lib/postgrest-fake"), { failurePlan } = PG;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function session(uid, email) {
  const now = Math.floor(Date.now() / 1000);
  const token = b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ sub: uid, exp: now + 3600, iat: now, role: "authenticated", aud: "authenticated" }) + ".sig";
  return { access_token: token, refresh_token: "r1", token_type: "bearer", expires_in: 3600, expires_at: now + 3600,
    user: { id: uid, aud: "authenticated", role: "authenticated", email, app_metadata: {}, user_metadata: { given_name: "Tony" }, created_at: new Date().toISOString() } };
}
// unique keys per table (the real tables' constraints); upserts use on_conflict, or these when it is absent
// the policy version consent writes store (assets/js/legal.js), and the consent trigger's health tables
const POLICY_VERSION = /POLICY_VERSION:\s*"([^"]+)"/.exec(require("fs").readFileSync(require("path").join(__dirname, "..", "assets/js/legal.js"), "utf8"))[1];
const HEALTH = ["saved_results", "weight_log", "body_measurements", "progress_photo_sessions", "progress_photos", "habits"], GOAL_COLS = ["weight_goal", "weight_goal_unit", "goal_mode", "goal_start", "milestone_step", "goal_range_low", "goal_range_high"];
// The consent trigger's rule, in small (supabase/migrations/20261220000200_consent.sql): does writing these rows need
// consent? Health tables: every insert and every edit (PATCH), except an insert into saved_results of a client_id
// this account already has (an idempotent retry). profiles: only a weight-goal column set to a new non-null value
// (an unchanged value or clearing passes). rows: the table's current rows; uid: the caller.
function needsConsent(t, method, list, rows, uid) {
  const same = (a, b) => (a == null || b == null ? a == b : (isFinite(a) && isFinite(b) ? +a === +b : String(a) === String(b)));
  if (t === "profiles") {
    const cur = (rows || []).find((r) => r.user_id === uid) || {};
    return list.some((x) => x && GOAL_COLS.some((k) => x[k] != null && !same(x[k], cur[k])));
  }
  if (!HEALTH.includes(t)) return false;
  if (method === "POST" && t === "saved_results") return list.some((x) => !(x && x.client_id && (rows || []).some((r) => r.user_id === uid && r.client_id === x.client_id)));
  return true;
}
const UNIQUE = { health_consents: ["user_id"], body_measurements: ["user_id", "kind", "measured_on"], weight_log: ["user_id", "logged_on"], progress_photo_sessions: ["user_id", "taken_on"], progress_photos: ["user_id", "session_id", "angle"], profiles: ["user_id"] };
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
// seed: { tables, files, xp, maxRows (rows per read, default 1000 like Supabase), failNext, constraints (see tests/lib/postgrest-fake.js),
//   consent (default true: the signed-in account gets a health_consents row at the current policy version on its first
//   request; false: no row, and while it has none, health-table writes answer 400 consent_required like the trigger) }
function makeDb(seed = {}) {
  return { tables: Object.assign({ body_measurements: [], weight_log: [], profiles: [], saved_results: [], progress_photo_sessions: [], progress_photos: [], health_consents: [] }, seed.tables || {}),
    files: Object.assign({}, seed.files || {}), xp: seed.xp || 100, failNext: Object.assign({}, seed.failNext || {}), log: [],
    maxRows: seed.maxRows === undefined ? 1000 : seed.maxRows, constraints: seed.constraints || null, consent: seed.consent !== false };
}
// One request to the stand-in project, without a browser. req: { method, url, headers, body (Buffer or string or null) }.
// Returns what route.fulfill takes: { status, contentType?, headers?, body }.
async function handle(db, uid, req) {
  const url = new URL(req.url), m = String(req.method || "GET").toUpperCase(), p = decodeURIComponent(url.pathname);
  const headers = {}; Object.keys(req.headers || {}).forEach((k) => { headers[k.toLowerCase()] = req.headers[k]; });
  const raw = req.body == null ? null : Buffer.isBuffer(req.body) ? req.body : Buffer.from(String(req.body));
  const text = () => (raw ? raw.toString("utf8") : null);
  const json = (st, d, h) => ({ status: st, contentType: "application/json", headers: h, body: JSON.stringify(d) });
  db.log.push(m + " " + p + url.search);
  if (p.startsWith("/auth/v1/token")) return json(200, session(uid, "tester@example.com"));
  if (p.startsWith("/auth/v1/user")) return json(200, session(uid, "tester@example.com").user);
  if (p.startsWith("/auth/v1/logout")) return { status: 204, body: "" };
  if (p === "/rest/v1/rpc/habit_xp_state") return json(200, { total: db.xp });
  if (p === "/rest/v1/rpc/member_me") return json(200, { member: true, tester: true });   // an invited account (invite-only members beta)
  if (p === "/rest/v1/rpc/delete_my_account") { Object.keys(db.tables).forEach((t) => (db.tables[t] = [])); return json(200, null); }
  // ---------- Storage ----------
  const S = "/storage/v1/object";
  if (p.startsWith(S)) {
    if (db.failNext.storage) { db.failNext.storage--; return json(500, { statusCode: "500", error: "fail", message: "Simulated failure" }); }
    if (m === "POST" && p.startsWith(S + "/sign/progress-photos") && p === S + "/sign/progress-photos") {
      const body = JSON.parse(text() || "{}");
      return json(200, (body.paths || []).map((x) => db.files[x] ? { path: x, signedURL: "/object/sign/progress-photos/" + x + "?token=t", error: null } : { path: x, signedURL: null, error: "Object not found" }));
    }
    if (m === "POST" && p.startsWith(S + "/sign/progress-photos/")) {
      const x = p.slice((S + "/sign/progress-photos/").length);
      return db.files[x] ? json(200, { signedURL: "/object/sign/progress-photos/" + x + "?token=t" }) : json(400, { statusCode: "404", error: "not_found", message: "Object not found" });
    }
    if (m === "GET" && p.startsWith(S + "/sign/progress-photos/")) {
      const x = p.slice((S + "/sign/progress-photos/").length), f = db.files[x];
      return f ? { status: 200, contentType: f.type, body: f.body } : json(404, { message: "Object not found" });
    }
    if (m === "POST" && p.startsWith(S + "/list/progress-photos")) {
      const body = JSON.parse(text() || "{}"), pre = (body.prefix || "").replace(/\/?$/, "/");
      return json(200, Object.keys(db.files).filter((k) => k.startsWith(pre)).map((k) => ({ name: k.slice(pre.length), id: k })));
    }
    if (m === "DELETE" && p === S + "/progress-photos") {
      const body = JSON.parse(text() || "{}"); (body.prefixes || []).forEach((k) => delete db.files[k]);
      return json(200, (body.prefixes || []).map((k) => ({ name: k })));
    }
    if ((m === "POST" || m === "PUT") && p.startsWith(S + "/progress-photos/")) {
      const x = p.slice((S + "/progress-photos/").length);
      if (!x.startsWith(uid + "/")) return json(403, { statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy" });
      if (db.files[x] && m === "POST" && headers["x-upsert"] !== "true") return json(400, { statusCode: "409", error: "Duplicate", message: "The resource already exists" });
      db.files[x] = fileFrom(headers["content-type"] || "", raw || Buffer.alloc(0));
      return json(200, { Key: "progress-photos/" + x, Id: "id-" + (++seq) });
    }
    return json(404, { message: "not handled " + m + " " + p });
  }
  // ---------- REST tables: rows, filters, order, paging and upserts come from the shared PostgREST fake ----------
  const t = p.replace("/rest/v1/", "");
  if (!db.tables[t]) return { status: 404, body: "" };
  if (db.consent && !db.consentSeeded) {                 // consent given by default (once: a withdrawal stays withdrawn)
    db.consentSeeded = true;
    if (!db.tables.health_consents.some((x) => x.user_id === uid)) db.tables.health_consents.push({ id: "hc-" + uid, user_id: uid, version: POLICY_VERSION, consented_at: new Date().toISOString() });
  }
  const failed = failurePlan(db.failNext).take(t);
  if (failed) return json(failed.status, failed.body, failed.headers);
  let body = raw;
  // the consent trigger, in small (consent: false): new or edited health rows need a health_consents row of any
  // version, and photo rows also a photo_consents row when that table exists
  const refuses = (list) => {
    const photo = /^progress_photo/.test(t), has = (tb) => (db.tables[tb] || []).some((x) => x.user_id === uid);
    return !db.consent && needsConsent(t, m, list, db.tables[t], uid) && (!has("health_consents") || (photo && db.tables.photo_consents && !has("photo_consents")));
  };
  const CONSENT = { code: "P0001", message: "consent_required", details: null, hint: null };
  if (m === "PATCH") { let patch; try { patch = JSON.parse(text() || "{}"); } catch (e) { patch = null; } if (patch && refuses([patch])) return json(400, CONSENT); }
  if (m === "POST") {
    // the policies, in small: a row is written for the signed-in account (user_id defaults to it), never for another
    let list; try { list = [].concat(JSON.parse(text() || "[]")); } catch (e) { list = null; }
    if (list) {
      for (const x of list) { if (x && x.user_id != null && x.user_id !== uid) return json(403, { message: "new row violates row-level security policy", code: "42501" }); }
      body = JSON.stringify(list.map((x) => Object.assign({}, x, { user_id: (x && x.user_id) || uid })));
      if (refuses(list)) return json(400, CONSENT);
      // a body that named columns must name user_id too, now that every row has it
      if (url.searchParams.has("columns") && !/(^|,)"?user_id"?(,|$)/.test(url.searchParams.get("columns"))) url.searchParams.set("columns", url.searchParams.get("columns") + ',"user_id"');
    }
  }
  const now = () => new Date().toISOString();
  const out = PG.handle({ method: m, url, headers, body }, db.tables[t], {
    table: t, maxRows: db.maxRows, unique: UNIQUE[t] ? [UNIQUE[t]] : [], constraints: db.constraints,
    visible: (row, method) => method === "GET" || method === "HEAD" || row.user_id === uid,
    insertDefaults: () => ({ id: "r" + (++seq) + "-" + t, created_at: now(), updated_at: now() }),
    updateDefaults: () => ({ updated_at: now() }),
  });
  db.tables[t] = out.rows;
  if (m === "DELETE" && out.status < 300 && t === "progress_photo_sessions") { const ids = new Set(db.tables[t].map((s) => s.id)); db.tables.progress_photos = db.tables.progress_photos.filter((ph) => ids.has(ph.session_id)); }
  return { status: out.status, headers: Object.assign({ "access-control-expose-headers": "Content-Range" }, out.headers), body: out.body };
}
async function install(ctx, host, db, uid) {
  await ctx.route(host + "/**", async (route) => {
    const r = route.request();
    return route.fulfill(await handle(db, uid, { method: r.method(), url: r.url(), headers: r.headers(), body: r.postDataBuffer() }));
  });
}
module.exports = { session, makeDb, install, handle, UNIQUE, POLICY_VERSION };

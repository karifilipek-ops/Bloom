// A small in-memory stand-in for a Supabase project (REST tables, auth, an XP rpc, Storage), for Playwright tests.
// Only what the site's pages use. Tests only; never talks to a real project.
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function session(uid, email) {
  const now = Math.floor(Date.now() / 1000);
  const token = b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ sub: uid, exp: now + 3600, iat: now, role: "authenticated", aud: "authenticated" }) + ".sig";
  return { access_token: token, refresh_token: "r1", token_type: "bearer", expires_in: 3600, expires_at: now + 3600,
    user: { id: uid, aud: "authenticated", role: "authenticated", email, app_metadata: {}, user_metadata: { given_name: "Tony" }, created_at: new Date().toISOString() } };
}
const UNIQUE = { body_measurements: ["kind", "measured_on"], weight_log: ["logged_on"], progress_photo_sessions: ["taken_on"], progress_photos: ["session_id", "angle"], profiles: [] };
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
  return { tables: Object.assign({ body_measurements: [], weight_log: [], profiles: [], saved_results: [], progress_photo_sessions: [], progress_photos: [] }, seed.tables || {}),
    files: Object.assign({}, seed.files || {}), xp: seed.xp || 100, failNext: {}, log: [] };
}
// parse PostgREST filters we use: col=eq.x, col=in.(a,b)
function filters(url) {
  const out = [];
  url.searchParams.forEach((v, k) => {
    if (["select", "order", "limit", "on_conflict", "offset"].includes(k)) return;
    const m = /^(eq|in|gte|lte)\.(.*)$/.exec(v); if (!m) return;
    out.push({ col: k, op: m[1], val: m[1] === "in" ? m[2].replace(/^\(|\)$/g, "").split(",").map((x) => x.replace(/"/g, "")) : m[2] });
  });
  return out;
}
function match(row, fs) {
  return fs.every((f) => f.op === "eq" ? String(row[f.col]) === f.val : f.op === "in" ? f.val.includes(String(row[f.col])) : f.op === "gte" ? row[f.col] >= f.val : row[f.col] <= f.val);
}
async function install(ctx, host, db, uid) {
  await ctx.route(host + "/**", async (route) => {
    const r = route.request(), url = new URL(r.url()), m = r.method(), p = decodeURIComponent(url.pathname);
    const json = (st, d, h) => route.fulfill({ status: st, contentType: "application/json", headers: h, body: JSON.stringify(d) });
    db.log.push(m + " " + p + url.search);
    if (p.startsWith("/auth/v1/token")) return json(200, session(uid, "tester@example.com"));
    if (p.startsWith("/auth/v1/user")) return json(200, session(uid, "tester@example.com").user);
    if (p.startsWith("/auth/v1/logout")) return route.fulfill({ status: 204, body: "" });
    if (p === "/rest/v1/rpc/habit_xp_state") return json(200, { total: db.xp });
    if (p === "/rest/v1/rpc/member_me") return json(200, { member: true, tester: true });   // an invited account (invite-only members beta)
    if (p === "/rest/v1/rpc/delete_my_account") { Object.keys(db.tables).forEach((t) => (db.tables[t] = [])); return json(200, null); }
    // ---------- Storage ----------
    const S = "/storage/v1/object";
    if (p.startsWith(S)) {
      if (db.failNext.storage) { db.failNext.storage--; return json(500, { statusCode: "500", error: "fail", message: "Simulated failure" }); }
      if (m === "POST" && p.startsWith(S + "/sign/progress-photos") && p === S + "/sign/progress-photos") {
        const body = JSON.parse(r.postData() || "{}");
        return json(200, (body.paths || []).map((x) => db.files[x] ? { path: x, signedURL: "/object/sign/progress-photos/" + x + "?token=t", error: null } : { path: x, signedURL: null, error: "Object not found" }));
      }
      if (m === "POST" && p.startsWith(S + "/sign/progress-photos/")) {
        const x = p.slice((S + "/sign/progress-photos/").length);
        return db.files[x] ? json(200, { signedURL: "/object/sign/progress-photos/" + x + "?token=t" }) : json(400, { statusCode: "404", error: "not_found", message: "Object not found" });
      }
      if (m === "GET" && p.startsWith(S + "/sign/progress-photos/")) {
        const x = p.slice((S + "/sign/progress-photos/").length), f = db.files[x];
        return f ? route.fulfill({ status: 200, contentType: f.type, body: f.body }) : json(404, { message: "Object not found" });
      }
      if (m === "POST" && p.startsWith(S + "/list/progress-photos")) {
        const body = JSON.parse(r.postData() || "{}"), pre = (body.prefix || "").replace(/\/?$/, "/");
        return json(200, Object.keys(db.files).filter((k) => k.startsWith(pre)).map((k) => ({ name: k.slice(pre.length), id: k })));
      }
      if (m === "DELETE" && p === S + "/progress-photos") {
        const body = JSON.parse(r.postData() || "{}"); (body.prefixes || []).forEach((k) => delete db.files[k]);
        return json(200, (body.prefixes || []).map((k) => ({ name: k })));
      }
      if ((m === "POST" || m === "PUT") && p.startsWith(S + "/progress-photos/")) {
        const x = p.slice((S + "/progress-photos/").length);
        if (!x.startsWith(uid + "/")) return json(403, { statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy" });
        if (db.files[x] && m === "POST" && r.headers()["x-upsert"] !== "true") return json(400, { statusCode: "409", error: "Duplicate", message: "The resource already exists" });
        db.files[x] = fileFrom(r.headers()["content-type"] || "", r.postDataBuffer());
        return json(200, { Key: "progress-photos/" + x, Id: "id-" + (++seq) });
      }
      return json(404, { message: "not handled " + m + " " + p });
    }
    // ---------- REST tables ----------
    const t = p.replace("/rest/v1/", "");
    if (!db.tables[t]) return route.fulfill({ status: 404, body: "" });
    if (db.failNext[t]) { db.failNext[t]--; return json(500, { message: "Simulated failure", code: "XX000" }); }
    const fs = filters(url), wantObj = /vnd\.pgrst\.object/.test(r.headers()["accept"] || "");
    if (m === "GET") {
      let rows = db.tables[t].filter((x) => match(x, fs));
      const ord = url.searchParams.get("order");
      if (ord) { const [c, dir] = ord.split("."); rows = rows.slice().sort((a, b) => (a[c] < b[c] ? -1 : a[c] > b[c] ? 1 : 0) * (dir === "desc" ? -1 : 1)); }
      if (wantObj) return rows.length ? json(200, rows[0]) : json(406, { message: "no rows" });
      return json(200, rows);
    }
    if (m === "POST") {
      const list = [].concat(JSON.parse(r.postData() || "[]")), upsert = /merge-duplicates/.test(r.headers()["prefer"] || ""), keys = UNIQUE[t] || [];
      const out = [];
      for (const x of list) {
        const row = Object.assign({}, x); row.user_id = row.user_id || uid;
        if (row.user_id !== uid) return json(403, { message: "new row violates row-level security policy", code: "42501" });
        const old = keys.length ? db.tables[t].find((y) => keys.every((k) => y[k] === row[k]) && y.user_id === uid) : t === "profiles" ? db.tables[t].find((y) => y.user_id === uid) : null;
        if (old && !upsert) return json(409, { message: "duplicate key value violates unique constraint", code: "23505" });
        if (old) { Object.assign(old, row, { updated_at: new Date().toISOString() }); out.push(old); continue; }
        const rec = Object.assign({ id: row.id || "r" + (++seq) + "-" + t, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }, row);
        db.tables[t].push(rec); out.push(rec);
      }
      return json(201, out);
    }
    if (m === "PATCH") {
      const patch = JSON.parse(r.postData() || "{}"), rows = db.tables[t].filter((x) => match(x, fs) && x.user_id === uid);
      rows.forEach((x) => Object.assign(x, patch, { updated_at: new Date().toISOString() }));
      return json(200, rows);
    }
    if (m === "DELETE") {
      const before = db.tables[t].length;
      db.tables[t] = db.tables[t].filter((x) => !(match(x, fs) && x.user_id === uid));
      if (t === "progress_photo_sessions") { const ids = new Set(db.tables[t].map((s) => s.id)); db.tables.progress_photos = db.tables.progress_photos.filter((ph) => ids.has(ph.session_id)); }
      return route.fulfill({ status: 204, body: "", headers: { "content-range": "*/" + (before - db.tables[t].length) } });
    }
    return route.fulfill({ status: 405, body: "" });
  });
}
module.exports = { session, makeDb, install };

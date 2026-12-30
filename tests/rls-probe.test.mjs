// Tests for tools/photos/rls-probe.mjs: an in-memory Supabase (and a stub preview deployment) answers every request
// the probe makes, so no database and no network are needed. One model denies the way the real project should; the
// leaky one lets account B (and a signed-out visitor) through. The probe's RPC argument names are checked against the
// SQL that defines them.
//   node tests/rls-probe.test.mjs
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { main, RPC_SIGNATURES, PRODUCTION_REF } from "../tools/photos/rls-probe.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };

const SECRET = "sb_secret_test_rlsprobe";
const PUBLISHABLE = "sb_publishable_test_probe";
const BYPASS = "bypass-RECOGNISABLE-9d2e";
const URL_OK = "https://abcdefghij0123456789.supabase.co";
const PREVIEW = "https://bodymath-git-photos.vercel.app";
const ENV = { SUPABASE_URL: URL_OK, SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE, SUPABASE_SECRET_KEY: SECRET };
const BUCKET = "progress-photos";

// ---------- the in-memory Supabase ----------
// leaky: B and no-token callers are let through everywhere; email: the Email provider's state; previewHtml: the
// preview answers with a login page (Deployment Protection); throwOn(req): return an Error to make that fetch throw.
// anonGrant: a signed-out caller may EXECUTE the photo functions, which then raise 28000 'sign in first' (403);
// override(req, ctx): return a response to answer that request instead (ctx.foreign(req): B, a revoked account or a
// signed-out caller reaching for something that isn't theirs); dropCreate: admin create makes the user, then the
// response is lost; listUsers: false makes the admin users list fail.
function model({ leaky = false, email = true, previewHtml = false, throwOn = () => null, anonGrant = false, override = () => null, listUsers = true } = {}) {
  const users = new Map();           // id -> { email, password }
  const tokens = new Map();          // access token -> id
  const invites = new Map();         // email -> active
  const tables = { progress_photos: [], progress_photo_sessions: [], photo_consents: [], health_consents: [], body_measurements: [] };
  const files = new Set();           // object names in the bucket
  const log = [], passwords = [], issued = [];
  let n = 0;
  const id = () => `0000000${++n}-aaaa-4000-8000-${String(n).padStart(12, "0")}`;
  const member = (uid) => !!uid && users.has(uid) && invites.get(users.get(uid).email) === true;
  const own = (uid, p) => typeof p === "string" && p.startsWith(uid + "/");
  const sees = (uid, p) => leaky || (member(uid) && own(uid, p));
  const J = (status, json) => ({ status, json });
  const denied = (status = 403) => J(status, { code: "42501", message: "permission denied" });
  const storageMiss = () => J(400, { statusCode: "404", error: "not_found", message: "Object not found" });
  const rlsStorage = () => J(400, { statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy" });
  const wipe = (uid) => { let k = 0; for (const f of [...files]) if (own(uid, f)) { files.delete(f); k++; } return k; };
  const dropUser = (uid) => {
    for (const t of Object.keys(tables)) tables[t] = tables[t].filter((r) => r.user_id !== uid);
    const u = users.get(uid); if (u) invites.delete(u.email);
    users.delete(uid);
  };
  function savePhoto(uid, a) {
    let s = tables.progress_photo_sessions.find((x) => x.user_id === uid && x.taken_on === a.p_taken_on);
    if (!s) { s = { id: id(), user_id: uid, taken_on: a.p_taken_on }; tables.progress_photo_sessions.push(s); }
    const photo = { id: id(), user_id: uid, session_id: s.id, angle: a.p_angle, path: a.p_path, thumb_path: a.p_thumb_path };
    tables.progress_photos.push(photo);
    return J(200, { session: { id: s.id, taken_on: s.taken_on }, photo, old: [] });
  }

  // a request by B (or a signed-out or revoked caller) that targets another account's folder, rows or functions
  const uidsIn = (v) => (JSON.stringify(v || "").match(/0000000\d+-aaaa-4000-8000-\d{12}/g) || []);
  const foreign = (req) => {
    if (req.as === "service") return false;
    if (req.as === "anon") return req.path.startsWith("/rest/v1/rpc/");
    if (!member(req.as)) return req.path.startsWith("/rest/v1/") || req.path.startsWith("/storage/");
    const named = [...uidsIn(req.path), ...uidsIn(req.query.get("user_id")), ...uidsIn(req.body)];
    return named.some((x) => x !== req.as && users.has(x));
  };
  const ctx = { foreign, member };

  function handle(method, url, headers, body) {
    const u = new URL(url);
    const h = Object.fromEntries(Object.entries(headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    const bearer = (h.authorization || "").replace(/^Bearer /, "");
    const service = h.apikey === SECRET;
    const uid = !service && bearer ? tokens.get(bearer) || "bad" : null;
    const as = service ? "service" : uid ? uid : "anon";
    const json = typeof body === "string" ? JSON.parse(body) : undefined;
    const req = { method, origin: u.origin, path: u.pathname, query: u.searchParams, as, body: json, headers: h };
    log.push(req);
    const boom = throwOn(req, ctx);
    if (boom) throw boom;
    const over = override(req, ctx);
    if (over) return over;

    // the preview deployment
    if (u.origin === PREVIEW) {
      if (u.pathname !== "/api/account/delete" || method !== "POST") return J(404, { error: "not_found" });
      if (previewHtml) return { status: 401, ctype: "text/html; charset=utf-8", text: "<!doctype html><html><title>Login - Vercel</title></html>" };
      const who = tokens.get(bearer);
      if (!who || !users.has(who)) return J(401, { error: "unauthorized" });
      const removed = wipe(who);
      dropUser(who);
      return J(200, { deleted: true, removed });
    }
    if (u.origin !== URL_OK) return J(404, {});

    const p = u.pathname;
    if (p === "/auth/v1/settings" && method === "GET") return J(200, { external: { email, google: true }, disable_signup: false });
    if (p === "/auth/v1/admin/users" && method === "GET") {
      if (!service) return J(401, {});
      if (!listUsers) return J(500, { msg: "Database error finding users" });
      const per = Number(u.searchParams.get("per_page") || 50), page = Number(u.searchParams.get("page") || 1);
      const all = [...users.entries()].map(([uid, x]) => ({ id: uid, email: x.email }));
      return J(200, { users: all.slice((page - 1) * per, page * per), aud: "authenticated" });
    }
    if (p === "/auth/v1/admin/users" && method === "POST") {
      if (!service) return J(401, { msg: "not admin" });
      const nid = id();
      users.set(nid, { email: json.email, password: json.password });
      passwords.push(json.password);
      return J(200, { id: nid, email: json.email });
    }
    let m = p.match(/^\/auth\/v1\/admin\/users\/([\w-]+)$/);
    if (m) {
      if (!service) return J(401, {});
      if (!users.has(m[1])) return J(404, { code: "user_not_found" });
      if (method === "GET") return J(200, { id: m[1] });
      if (method === "DELETE") { dropUser(m[1]); return J(200, {}); }
    }
    if (p === "/auth/v1/token" && method === "POST" && u.searchParams.get("grant_type") === "password") {
      const found = [...users.entries()].find(([, x]) => x.email === json.email && x.password === json.password);
      if (!found) return J(400, { error_code: "invalid_credentials" });
      const t = `tok-RECOGNISABLE-${found[0]}-${issued.length}`;
      const rt = `refresh-RECOGNISABLE-${issued.length}`;
      issued.push(t, rt); tokens.set(t, found[0]);
      return J(200, { access_token: t, refresh_token: rt, token_type: "bearer" });
    }

    m = p.match(/^\/rest\/v1\/rpc\/(\w+)$/);
    if (m && method === "POST") {
      const fn = m[1];
      if (fn === "member_invite" || fn === "member_revoke") {
        if (!service) return denied(as === "anon" ? 401 : 403);
        if (fn === "member_invite") { invites.set(json.p_email, true); return J(200, json.p_email); }
        const was = invites.get(json.p_email) === true; invites.set(json.p_email, false); return J(200, was ? 1 : 0);
      }
      if (!["save_progress_photo", "photo_usage", "delete_progress_photos"].includes(fn)) return J(404, { code: "PGRST202" });
      if (as === "anon") {
        if (anonGrant) return J(403, { code: "28000", message: "sign in first" });
        if (!leaky) return denied(401);
        return fn === "save_progress_photo" ? J(400, { code: "28000", message: "sign in first" }) : J(200, fn === "photo_usage" ? { files: 0 } : []);
      }
      if (fn === "save_progress_photo") {
        if (!leaky && !member(uid)) return denied();
        if (!leaky && (!own(uid, json.p_path) || !own(uid, json.p_thumb_path))) return J(400, { code: "23514", message: "check constraint progress_photos_paths_own" });
        return savePhoto(uid, json);
      }
      return J(200, fn === "photo_usage" ? { files: 0 } : []);
    }
    m = p.match(/^\/rest\/v1\/(\w+)$/);
    if (m && tables[m[1]]) {
      const t = m[1];
      if (method === "GET") {
        const f = (u.searchParams.get("user_id") || "").replace(/^eq\./, "");
        const rows = tables[t].filter((r) => !f || r.user_id === f);
        if (service) return J(200, rows.map((r) => ({ user_id: r.user_id, id: r.id })));
        if (as === "anon") return denied(401);
        return J(200, rows.filter((r) => leaky || (member(uid) && r.user_id === uid)).map((r) => ({ id: r.id, user_id: r.user_id })));
      }
      if (method === "POST") {
        if (as === "anon" || uid === "bad") return denied(401);
        const row = Object.assign({ user_id: uid }, json);
        if (!leaky) {
          const gated = t !== "health_consents";
          if ((gated && !member(uid)) || row.user_id !== uid) return denied();
          if (t === "progress_photos") {
            const s = tables.progress_photo_sessions.find((x) => x.id === row.session_id);
            if (!s || s.user_id !== uid) return J(409, { code: "23503", message: "foreign key" });
            if (!own(uid, row.path) || !own(uid, row.thumb_path)) return J(400, { code: "23514", message: "check constraint" });
          }
        }
        tables[t].push(Object.assign({ id: id() }, row));
        return J(201, null);
      }
    }

    // Storage
    if (p === `/storage/v1/object/list/${BUCKET}` && method === "POST") {
      const prefix = json.prefix || "";
      const names = [...files].filter((f) => f.startsWith(prefix)).filter((f) => service || sees(uid, f)).map((f) => ({ name: f.slice(prefix.length), id: "obj-" + f.length }));
      return J(200, names);
    }
    m = p.match(new RegExp(`^/storage/v1/object/sign/${BUCKET}/(.+)$`));
    if (m && method === "POST") {
      const f = m[1].split("/").map(decodeURIComponent).join("/");
      if (!files.has(f) || !(service || sees(uid, f))) return storageMiss();
      return J(200, { signedURL: `/object/sign/${BUCKET}/${f}?token=signed` });
    }
    m = p.match(new RegExp(`^/storage/v1/object/authenticated/${BUCKET}/(.+)$`));
    if (m && method === "GET") {
      const f = m[1].split("/").map(decodeURIComponent).join("/");
      if (!files.has(f) || !(service || sees(uid, f))) return storageMiss();
      return { status: 200, ctype: "image/jpeg", text: "\xff\xd8" };
    }
    if (p === `/storage/v1/object/${BUCKET}` && method === "DELETE") {
      const gone = (json.prefixes || []).filter((f) => files.has(f) && (service || sees(uid, f)));
      gone.forEach((f) => files.delete(f));
      return J(200, gone.map((name) => ({ name })));
    }
    m = p.match(new RegExp(`^/storage/v1/object/${BUCKET}/(.+)$`));
    if (m && method === "POST") {
      const f = m[1].split("/").map(decodeURIComponent).join("/");
      if (as === "anon" || uid === "bad") return rlsStorage();
      if (!leaky && !(member(uid) && own(uid, f))) return rlsStorage();
      if (files.has(f)) return J(400, { statusCode: "409", error: "Duplicate" });
      files.add(f);
      return J(200, { Key: `${BUCKET}/${f}` });
    }
    return J(404, { message: "no route " + method + " " + p });
  }

  const fetch = async (url, init = {}) => {
    const r = handle(init.method || "GET", String(url), init.headers || {}, init.body);
    const text = r.text !== undefined ? r.text : r.json === null || r.json === undefined ? "" : JSON.stringify(r.json);
    const ctype = r.ctype || "application/json";
    return { status: r.status, headers: { get: (k) => (k.toLowerCase() === "content-type" ? ctype : null) }, text: async () => text };
  };
  return { fetch, log, users, files, tables, invites, passwords, issued };
}

async function run(argv, env, m) {
  const out = [];
  const code = await main(argv, env, { fetch: m ? m.fetch : async () => { throw new Error("no request expected"); }, print: (l) => out.push(String(l)) });
  return { code, out, last: out[out.length - 1] };
}
const leaked = (out, m, extra = []) => {
  const values = [SECRET, ...extra, ...(m ? [...m.passwords, ...m.issued] : [])].filter(Boolean);
  return values.filter((v) => out.some((l) => l.includes(v)));
};

// ---------- 1. refusals: no request is made ----------
{
  let calls = 0;
  const counting = async () => { calls++; throw new Error("no request expected"); };
  for (const url of [`https://${PRODUCTION_REF}.supabase.co`, `https://${PRODUCTION_REF}.supabase.co/`, `HTTPS://${PRODUCTION_REF.toUpperCase()}.SUPABASE.CO`]) {
    const out = [];
    const code = await main([], Object.assign({}, ENV, { SUPABASE_URL: url }), { fetch: counting, print: (l) => out.push(l) });
    ok(code === 2 && /production/i.test(out.join("\n")) && calls === 0, `refuses the production ref (${url.slice(0, 20)}...): exit 2, says production, no request made`);
  }
  const out = [];
  const code = await main(["--allow-host", `${PRODUCTION_REF}.supabase.co`], Object.assign({}, ENV, { SUPABASE_URL: `https://${PRODUCTION_REF}.supabase.co` }), { fetch: counting, print: (l) => out.push(l) });
  ok(code === 2 && calls === 0, "refuses the production ref even when it is passed to --allow-host");
  for (const url of ["http://abcdefghij0123456789.supabase.co", "https://example.com", "http://localhost:54321", "https://abcdefghij0123456789.supabase.co.evil.test"]) {
    const o = [];
    const c = await main([], Object.assign({}, ENV, { SUPABASE_URL: url }), { fetch: counting, print: (l) => o.push(l) });
    ok(c === 2 && calls === 0, `refuses a URL that isn't https://<ref>.supabase.co without --allow-host (${url})`);
  }
  const o2 = [];
  const c2 = await main([], { SUPABASE_URL: URL_OK, SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE }, { fetch: counting, print: (l) => o2.push(l) });
  ok(c2 === 2 && calls === 0 && /SUPABASE_SECRET_KEY/.test(o2.join("\n")), "refuses to run without SUPABASE_SECRET_KEY, naming it");
  const o3 = [];
  const c3 = await main(["--delete-check"], ENV, { fetch: counting, print: (l) => o3.push(l) });
  ok(c3 === 2 && calls === 0 && /PREVIEW_URL/.test(o3.join("\n")), "--delete-check refuses to run without PREVIEW_URL");
  const o4 = [];
  const c4 = await main(["--delete-check"], Object.assign({ PREVIEW_URL: "https://bodymath.io" }, ENV), { fetch: counting, print: (l) => o4.push(l) });
  ok(c4 === 2 && calls === 0, "--delete-check refuses the production site as PREVIEW_URL");
}

// ---------- 2. a local stack through --allow-host ----------
{
  const m = model();
  const LOCAL = "http://127.0.0.1:54321";
  const local = Object.assign({}, m, { fetch: (url, init) => m.fetch(String(url).replace(LOCAL, URL_OK), init) });
  const r = await run(["--allow-host", "127.0.0.1:54321"], Object.assign({}, ENV, { SUPABASE_URL: LOCAL }), local);
  ok(r.code === 0 && r.last === "cleaned up", "with --allow-host <host>, a local http stack is probed");
}

// ---------- 3. the Email provider is off ----------
{
  const m = model({ email: false });
  const r = await run([], ENV, m);
  const creates = m.log.filter((q) => q.path === "/auth/v1/admin/users" && q.method === "POST").length;
  ok(r.code === 1 && /^FAIL .*Email provider is off/.test(r.last) && creates === 0 && m.log.length === 1,
    "the Email provider being off FAILs clearly before any account is created");
}

// ---------- 4. a project that denies everything ----------
{
  const m = model();
  const r = await run([], ENV, m);
  const passes = r.out.filter((l) => l.startsWith("PASS ")), fails = r.out.filter((l) => l.startsWith("FAIL"));
  ok(r.code === 0 && fails.length === 0 && r.last === "cleaned up", `a denying project: every check PASSes, exit 0, last line 'cleaned up' [${passes.length} PASS]`);
  const expected = ["B can't list A's files", "B can't sign A's file", "B can't download A's file", "B can't remove A's file",
    "B can't upload into A's folder", "B can't insert a photo row pointing at A's path", "B can't save_progress_photo with A's path",
    "no token can't execute save_progress_photo", "no token can't execute photo_usage", "no token can't execute delete_progress_photos",
    "revoked B can't read its own photo rows", "revoked B can't list its own files", "revoked B can't download its own file"];
  const missing = expected.filter((e) => !passes.some((l) => l === "PASS " + e || l.startsWith("PASS " + e + " (")));
  ok(missing.length === 0, "prints PASS for every check in the plan: B's file and row attempts, no-token RPCs, and revoked B's own rows and files" + (missing.length ? " missing: " + missing.join(", ") : ""));

  // order: create x2, invite x2, the checks, revoke, then file removal and admin delete for both
  const L = m.log;
  const idx = (f, from = 0) => { for (let i = from; i < L.length; i++) if (f(L[i])) return i; return -1; };
  const all = (f) => L.map((q, i) => (f(q) ? i : -1)).filter((i) => i >= 0);
  const creates = all((q) => q.path === "/auth/v1/admin/users" && q.method === "POST");
  const invitesAt = all((q) => q.path === "/rest/v1/rpc/member_invite");
  const ids = [...new Set(L.filter((q) => /^\/auth\/v1\/admin\/users\/[\w-]+$/.test(q.path) && q.method === "DELETE").map((q) => q.path.split("/").pop()))];
  const [A, B] = ids;
  const firstCheck = idx((q) => q.as === B && q.path === `/storage/v1/object/list/${BUCKET}` && q.body && q.body.prefix === A + "/");
  const lastAnon = Math.max(...all((q) => q.as === "anon" && q.path.startsWith("/rest/v1/rpc/")));
  const revoke = idx((q) => q.path === "/rest/v1/rpc/member_revoke");
  const removeA = idx((q) => q.as === "service" && q.method === "DELETE" && q.path === `/storage/v1/object/${BUCKET}` && q.body.prefixes.every((f) => f.startsWith(A + "/")), revoke);
  const removeB = idx((q) => q.as === "service" && q.method === "DELETE" && q.path === `/storage/v1/object/${BUCKET}` && q.body.prefixes.every((f) => f.startsWith(B + "/")), revoke);
  const delA = idx((q) => q.method === "DELETE" && q.path === `/auth/v1/admin/users/${A}`);
  const delB = idx((q) => q.method === "DELETE" && q.path === `/auth/v1/admin/users/${B}`);
  ok(creates.length === 2 && invitesAt.length === 2 && creates[1] < invitesAt[0] && invitesAt[1] < firstCheck && firstCheck < lastAnon && lastAnon < revoke
    && revoke < removeA && revoke < removeB && Math.max(removeA, removeB) < Math.min(delA, delB) && ids.length === 2,
    "calls admin create twice, member_invite twice, the checks, member_revoke, then file removal and admin delete for both accounts, in that order");
  ok(m.users.size === 0 && m.files.size === 0 && Object.values(m.tables).every((t) => t.length === 0), "after the run the project holds no probe account, file or row");
  const created = L.filter((q) => q.path === "/auth/v1/admin/users" && q.method === "POST").map((q) => q.body);
  ok(created.length === 2 && created.every((b) => /^probe-[ab]-[0-9a-f]{12}@example\.invalid$/.test(b.email) && b.email_confirm === true && typeof b.password === "string" && b.password.length === 32)
    && created[0].email.startsWith("probe-a-") && created[1].email.startsWith("probe-b-") && created[0].password !== created[1].password,
    "throwaway accounts: probe-a-/probe-b-<random>@example.invalid, email_confirm true, distinct random 32-character passwords");
  const version = /POLICY_VERSION\s*:\s*"([^"]+)"/.exec(readFileSync(path.join(ROOT, "assets/js/legal.js"), "utf8"))[1];
  const consents = L.filter((q) => q.method === "POST" && (q.path === "/rest/v1/health_consents" || q.path === "/rest/v1/photo_consents"));
  ok(consents.length === 4 && consents.every((q) => q.body.version === version && q.as === q.body.user_id), `each account writes its own health and photo consent with BMLegal.POLICY_VERSION (${version})`);
  const serviceOnly = L.filter((q) => /^\/auth\/v1\/admin\//.test(q.path) || /member_(invite|revoke)$/.test(q.path));
  ok(serviceOnly.every((q) => q.as === "service"), "admin calls, member_invite and member_revoke use the service role");
  ok(leaked(r.out, m).length === 0, "no printed line holds the secret key, a token or a password (denying project)");
}

// ---------- 5. a leaky project ----------
{
  const m = model({ leaky: true });
  const r = await run([], ENV, m);
  const fails = r.out.filter((l) => l.startsWith("FAIL "));
  const want = ["B can't list A's files", "B can't sign A's file", "B can't download A's file", "B can't remove A's file", "B can't upload into A's folder",
    "B can't save_progress_photo with A's path", "no token can't execute photo_usage", "revoked B can't read its own photo rows", "revoked B can't list its own files"];
  const missing = want.filter((w) => !fails.some((l) => l.startsWith("FAIL " + w)));
  ok(r.code === 1 && missing.length === 0, `a leaky project yields FAIL lines and exit code 1 [${fails.length} FAIL]` + (missing.length ? " missing: " + missing.join(", ") : ""));
  ok(r.last === "cleaned up" && m.users.size === 0 && m.files.size === 0, "a leaky project is still cleaned up, last line 'cleaned up'");
  ok(leaked(r.out, m).length === 0, "no printed line holds the secret key, a token or a password (leaky project)");
}

// ---------- 6. a check throws midway ----------
{
  let tok = null;
  const m = model({ throwOn: (q) => {
    if (q.as !== "service" && q.headers.authorization && !tok) tok = q.headers.authorization.replace("Bearer ", "");
    return q.path.startsWith(`/storage/v1/object/sign/${BUCKET}/`) ? new Error(`socket hang up ${SECRET} ${tok}`) : null;
  } });
  const r = await run([], ENV, m);
  ok(r.code === 1 && r.out.some((l) => /^FAIL probe stopped/.test(l)) && r.last === "cleaned up" && m.users.size === 0 && m.files.size === 0,
    "when a check throws midway, cleanup still runs, exit 1, and the last line is 'cleaned up'");
  ok(leaked(r.out, m, [tok]).length === 0 && r.out.some((l) => l.includes("[hidden]")), "an error message carrying the secret key or a token is printed with them hidden");
}

// ---------- 7. a failed cleanup ----------
{
  const m = model({ throwOn: (q) => (q.method === "DELETE" && /^\/auth\/v1\/admin\/users\//.test(q.path) && q.path.endsWith("2") ? new Error("down") : null) });
  const r = await run([], ENV, m);
  const left = [...m.users.keys()];
  ok(r.code === 1 && left.length === 1 && r.last === `CLEANUP FAILED: ${left[0]}`, "a failed account delete prints 'CLEANUP FAILED: <user id>' and exits 1");
}

// ---------- 8. a setup failure after the accounts exist ----------
{
  const m = model({ throwOn: () => null });
  const orig = m.fetch;
  const f = async (url, init) => (String(url).endsWith("/rest/v1/rpc/member_invite") ? { status: 404, headers: { get: () => "application/json" }, text: async () => JSON.stringify({ code: "PGRST202" }) } : orig(url, init));
  const r = await run([], ENV, Object.assign({}, m, { fetch: f }));
  ok(r.code === 1 && r.out.some((l) => /^FAIL setup: member_invite is not in this project/.test(l)) && r.last === "cleaned up" && m.users.size === 0,
    "no member_invite (not the staging project): FAIL setup, and both accounts are still deleted");
}

// ---------- 9. --delete-check ----------
{
  const m = model();
  const env = Object.assign({ PREVIEW_URL: PREVIEW, VERCEL_BYPASS: BYPASS }, ENV);
  const r = await run(["--delete-check"], env, m);
  const has = (s) => r.out.some((l) => l === "PASS " + s || l.startsWith("PASS " + s + " ("));
  ok(r.code === 0 && has("removed 4 files") && has("no rows for C") && has("auth user gone") && r.last === "cleaned up",
    "--delete-check against a stub preview: PASS 'removed 4 files', 'no rows for C', 'auth user gone', then 'cleaned up'");
  const call = m.log.find((q) => q.origin === PREVIEW);
  const creates = m.log.filter((q) => q.path === "/auth/v1/admin/users" && q.method === "POST").length;
  const saves = m.log.filter((q) => q.path === "/rest/v1/rpc/save_progress_photo").length;
  const uploads = m.log.filter((q) => q.method === "POST" && q.path.startsWith(`/storage/v1/object/${BUCKET}/`)).length;
  ok(call && call.headers["x-vercel-protection-bypass"] === BYPASS && /^Bearer tok-RECOGNISABLE-/.test(call.headers.authorization) && creates === 1 && saves === 2 && uploads === 4,
    "--delete-check: one invited account C, 4 uploads and 2 saves, then POST /api/account/delete with C's token and the bypass header");
  ok(leaked(r.out, m, [BYPASS]).length === 0, "--delete-check prints no key, token, password or bypass secret");
}
{
  const m = model();
  const env = Object.assign({ PREVIEW_URL: PREVIEW }, ENV);
  const r = await run(["--delete-check"], env, Object.assign({}, m, { fetch: async (url, init) => {
    if (String(url).startsWith(PREVIEW)) return { status: 200, headers: { get: () => "application/json" }, text: async () => JSON.stringify({ deleted: true, removed: 0 }) };
    return m.fetch(url, init);
  } }));
  ok(r.code === 1 && r.out.some((l) => l.startsWith("FAIL removed 4 files")) && r.out.some((l) => l.startsWith("FAIL auth user gone")) && r.last === "cleaned up" && m.users.size === 0,
    "--delete-check: a preview that deletes nothing gets FAIL lines, and C is still cleaned up");
}
{
  const m = model({ previewHtml: true });
  const r = await run(["--delete-check"], Object.assign({ PREVIEW_URL: PREVIEW }, ENV), m);
  ok(r.code === 1 && r.out.some((l) => /^FAIL .*Deployment Protection/.test(l)) && r.last === "cleaned up" && m.users.size === 0 && m.files.size === 0,
    "--delete-check: an HTML answer from the preview FAILs naming Vercel Deployment Protection, and C is cleaned up");
}

// ---------- 11. a leaked EXECUTE grant: 'sign in first' (28000, 403) is not a denial ----------
{
  const m = model({ anonGrant: true });
  const r = await run([], ENV, m);
  const names = ["save_progress_photo", "photo_usage", "delete_progress_photos"];
  const failing = names.filter((n) => r.out.some((l) => l.startsWith(`FAIL no token can't execute ${n}`)));
  ok(r.code === 1 && failing.length === 3 && r.last === "cleaned up",
    "a signed-out caller answered 403 28000 'sign in first' FAILs every 'no token can't execute' check: only 42501 proves the grant is revoked" + (failing.length < 3 ? ` (FAILed: ${failing.join(", ") || "none"})` : ""));
}

// ---------- 12. errors that prove nothing are inconclusive, never a PASS ----------
{
  const DENIALS = ["B can't list A's files", "B can't sign A's file", "B can't download A's file", "B can't remove A's file",
    "B can't upload into A's folder", "B can't insert a photo row pointing at A's path", "B can't save_progress_photo with A's path",
    "B can't read A's photo rows", "no token can't execute save_progress_photo", "no token can't execute photo_usage",
    "no token can't execute delete_progress_photos", "revoked B can't read its own photo rows", "revoked B can't read its own photo dates",
    "revoked B can't read its own photo consent", "revoked B can't list its own files", "revoked B can't download its own file"];
  const answers = {
    "502 HTML": () => ({ status: 502, ctype: "text/html", text: "<!doctype html><title>502 Bad Gateway</title>" }),
    "503": () => ({ status: 503, json: { message: "upstream unavailable" } }),
    "429": () => ({ status: 429, json: { message: "too many requests" } })
  };
  for (const [what, answer] of Object.entries(answers)) {
    const m = model({ leaky: true, override: (req, ctx) => (ctx.foreign(req) ? answer() : null) });
    const r = await run([], ENV, m);
    const bad = DENIALS.filter((d) => !r.out.some((l) => l.startsWith(`FAIL ${d} (inconclusive (`)));
    ok(r.code === 1 && bad.length === 0 && !r.out.some((l) => DENIALS.some((d) => l.startsWith("PASS " + d))) && r.last === "cleaned up",
      `a leaky project answering ${what} on the denial routes: every denial check FAILs as inconclusive, none PASSes` + (bad.length ? " not inconclusive: " + bad.join(", ") : ""));
  }
  const m = model({ leaky: true, throwOn: (req, ctx) => (ctx.foreign(req) ? new Error("connection reset") : null) });
  const r = await run([], ENV, m);
  const bad = DENIALS.filter((d) => !r.out.some((l) => l.startsWith(`FAIL ${d} (inconclusive (network error`)));
  ok(r.code === 1 && bad.length === 0 && r.last === "cleaned up", "a network error on a denial route FAILs that check as inconclusive (network error), and the run goes on" + (bad.length ? " not inconclusive: " + bad.join(", ") : ""));
}

// ---------- 13. hostname tricks don't get past the production refusal ----------
{
  let calls = 0;
  const counting = async () => { calls++; throw new Error("no request expected"); };
  const full = [...PRODUCTION_REF].map((c) => String.fromCodePoint(c.codePointAt(0) + 0xfee0)).join("");
  const tricks = [`https://${PRODUCTION_REF}.supabase.co.`, `https://%69${PRODUCTION_REF.slice(1)}.supabase.co`, `https://${full}.supabase.co`,
    `https://${PRODUCTION_REF.toUpperCase()}.Supabase.Co`, `https://${PRODUCTION_REF.slice(0, 5)}%${PRODUCTION_REF.charCodeAt(5).toString(16)}${PRODUCTION_REF.slice(6)}.supabase.co/`];
  for (const url of tricks) {
    const out = []; calls = 0;
    const code = await main([], Object.assign({}, ENV, { SUPABASE_URL: url }), { fetch: counting, print: (l) => out.push(l) });
    ok(code === 2 && /production/i.test(out.join("\n")) && calls === 0, `refuses a disguised production URL (${url.replace(PRODUCTION_REF, "<ref>")}): exit 2, says production, no request made`);
  }
  for (const h of [`%69${PRODUCTION_REF.slice(1)}.supabase.co`, `${full}.supabase.co`, `${PRODUCTION_REF}.supabase.co.`]) {
    const out = []; calls = 0;
    const code = await main(["--allow-host", h], Object.assign({}, ENV, { SUPABASE_URL: "http://127.0.0.1:54321" }), { fetch: counting, print: (l) => out.push(l) });
    ok(code === 2 && /production/i.test(out.join("\n")) && calls === 0, `refuses a disguised production host passed to --allow-host (${h.replace(PRODUCTION_REF, "<ref>").replace(full, "<fullwidth ref>")})`);
  }
  for (const site of ["https://bodymath.io.", "https://WWW.BODYMATH.IO", "https://%62odymath.io", "https://trainbloom-calculators.vercel.app", "https://trainbloom-calculators.vercel.app."]) {
    const out = []; calls = 0;
    const code = await main(["--delete-check"], Object.assign({ PREVIEW_URL: site }, ENV), { fetch: counting, print: (l) => out.push(l) });
    ok(code === 2 && /production site/i.test(out.join("\n")) && calls === 0, `--delete-check refuses a production site as PREVIEW_URL (${site})`);
  }
}

// ---------- 14. an account whose create response is lost is still found and deleted ----------
{
  const m = model();
  let dropped = 0;
  const f = async (url, init = {}) => {
    const res = await m.fetch(url, init);
    if (String(url) === URL_OK + "/auth/v1/admin/users" && init.method === "POST" && dropped++ === 1) throw new Error("socket hang up");
    return res;
  };
  const r = await run([], ENV, Object.assign({}, m, { fetch: f }));
  const looked = m.log.some((q) => q.method === "GET" && q.path === "/auth/v1/admin/users" && q.as === "service");
  ok(r.code === 1 && m.users.size === 0 && looked && r.last === "cleaned up",
    "an account whose admin-create response was lost (B) is found in the admin users list by email and deleted: no account left, 'cleaned up'");
}
{
  const m = model({ listUsers: false });
  let dropped = 0;
  const f = async (url, init = {}) => {
    const res = await m.fetch(url, init);
    if (String(url) === URL_OK + "/auth/v1/admin/users" && init.method === "POST" && dropped++ === 0) return { status: 200, headers: { get: () => "application/json" }, text: async () => "{}" };
    return res;
  };
  const r = await run([], ENV, Object.assign({}, m, { fetch: f }));
  const email = [...m.users.values()].map((x) => x.email)[0];
  ok(r.code === 1 && m.users.size === 1 && /^probe-a-[0-9a-f]{12}@example\.invalid$/.test(email) && r.last === `CLEANUP FAILED: ${email}`,
    "a 2xx create without an id, when the users list can't be read: 'CLEANUP FAILED: <email>' and exit 1");
}

// ---------- 15. Storage controls: the owner's own reads must work, or the denials prove nothing ----------
{
  const m = model({ override: (req) => (req.as !== "service" && req.path.startsWith(`/storage/v1/object/sign/${BUCKET}/`) ? { status: 400, json: { statusCode: "404", error: "not_found", message: "Object not found" } } : null) });
  const r = await run([], ENV, m);
  ok(r.code === 1 && r.out.some((l) => l.startsWith("FAIL A signs its own file (control)")) && !r.out.some((l) => l.startsWith("PASS B can't sign A's file"))
    && r.out.some((l) => /^FAIL probe stopped: inconclusive/.test(l)) && r.last === "cleaned up",
    "a sign route broken for everyone FAILs A's own-file control and stops as inconclusive; 'B can't sign A's file' never PASSes");
}
{
  const m = model({ override: (req, ctx) => (req.as !== "service" && req.as !== "anon" && ctx.member(req.as) && req.path === `/storage/v1/object/list/${BUCKET}` && req.body.prefix === req.as + "/"
    && m.log.some((q) => q.path === "/rest/v1/rpc/delete_progress_photos" && q.as === "anon") ? { status: 200, json: [] } : null) });
  const r = await run([], ENV, m);
  ok(r.code === 1 && r.out.some((l) => l.startsWith("FAIL B lists its own file before the revoke (control)")) && !r.out.some((l) => l.startsWith("PASS revoked B can't list its own files"))
    && r.last === "cleaned up", "B's own list failing before the revoke FAILs B's control and 'revoked B can't list its own files' never PASSes");
}

// ---------- 10. the probe's RPC argument names match the SQL ----------
{
  const sql = [
    ...readdirSync(path.join(ROOT, "supabase/migrations")).filter((f) => f.endsWith(".sql")).map((f) => path.join(ROOT, "supabase/migrations", f)),
    path.join(ROOT, "supabase/staging/overlay/010_staging_gate.sql")
  ].map((f) => readFileSync(f, "utf8")).join("\n");
  const bad = [];
  for (const [name, args] of Object.entries(RPC_SIGNATURES)) {
    const m = new RegExp(`create or replace function public\\.${name}\\s*\\(([^)]*)\\)`, "i").exec(sql);
    if (!m) { bad.push(name + " (not found)"); continue; }
    const real = m[1].split(",").map((s) => s.trim().split(/\s+/)[0]).filter(Boolean);
    if (real.join(",") !== args.join(",")) bad.push(`${name}(${real.join(", ")})`);
  }
  ok(bad.length === 0, "every RPC the probe calls exists with exactly the argument names it sends" + (bad.length ? ": " + bad.join("; ") : ""));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

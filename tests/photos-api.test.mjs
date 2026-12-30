// POST /api/account/delete (D25-A), POST /api/photos/wipe and GET/POST /api/photos/sweep, with a stubbed fetch standing in for Supabase Auth,
// PostgREST and Storage (nothing leaves this machine), plus api/_lib/env.mjs projectConfig().
//   node tests/photos-api.test.mjs
const ENV0 = { ...process.env };
const URL0 = "https://proj.supabase.test", PUB = "sb_publishable_test", SECRET = "sb_secret_test_value_never_public";
const A = "11111111-1111-1111-1111-111111111111", B = "22222222-2222-2222-2222-222222222222";
const TOK_A = "tok-a-aaaaaaaaaaaaaaaaaaaaaaaaaaaa", TOK_B = "tok-b-bbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const TOKENS = { [TOK_A]: A, [TOK_B]: B };
// real signed access tokens for the local check (api/_lib/jwt.mjs): the project's ES256 signing key (published as JWKS)
// and its legacy HS256 JWT secret; a second EC key stands in for a forger who reuses the project's kid
const { generateKeyPairSync, createHmac, sign: signWith } = await import("node:crypto");
const KID = "kid-project-1", JWT_SECRET = "jwt-secret-for-tests-only-32-chars-long!";
const EC = generateKeyPairSync("ec", { namedCurve: "P-256" }), FORGER = generateKeyPairSync("ec", { namedCurve: "P-256" });
const RSA = generateKeyPairSync("rsa", { modulusLength: 2048 }), KID_RSA = "kid-project-rsa";
const JWKS = [Object.assign(EC.publicKey.export({ format: "jwk" }), { kid: KID, alg: "ES256", use: "sig" }),
  Object.assign(RSA.publicKey.export({ format: "jwk" }), { kid: KID_RSA, alg: "RS256", use: "sig" })];
const b64 = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
function jwt(claims = {}, o = {}) {
  const now = Math.floor(Date.now() / 1000), alg = o.alg || "ES256";
  const head = Object.assign({ alg, typ: "JWT" }, alg === "ES256" ? { kid: KID } : alg === "RS256" ? { kid: KID_RSA } : {}, o.head || {});
  const body = Object.assign({ sub: A, aud: "authenticated", role: "authenticated", iss: URL0 + "/auth/v1", iat: now, exp: now + 3600 }, claims);
  const input = b64(head) + "." + b64(body);
  let sig = "";
  if (alg === "ES256") sig = signWith("sha256", Buffer.from(input), { key: (o.key || EC).privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url");
  else if (alg === "RS256") sig = signWith("sha256", Buffer.from(input), (o.key || RSA).privateKey).toString("base64url");
  else if (alg === "HS256" || alg === "HS512") sig = createHmac(alg === "HS256" ? "sha256" : "sha512", o.secret || JWT_SECRET).update(input).digest("base64url");
  else if (alg === "none") sig = o.sig || "";
  return input + "." + (sig || "x");
}
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const setEnv = (o) => { for (const k of Object.keys(process.env)) if (/SUPABASE_|^PHOTOS_LIVE$/.test(k)) delete process.env[k]; Object.assign(process.env, o); };
const LIVE = { SUPABASE_URL: URL0, SUPABASE_PUBLISHABLE_KEY: PUB, SUPABASE_SECRET_KEY: SECRET, PHOTOS_LIVE: "1" };

const lib = await import("../api/_lib/photos.mjs");
const env = await import("../api/_lib/env.mjs");
const del = await import("../api/account/delete.mjs");
const wipe = await import("../api/photos/wipe.mjs");
const jwtLib = await import("../api/_lib/jwt.mjs");
const sweep = await import("../api/photos/sweep.mjs").catch((e) => { console.log("  (api/photos/sweep.mjs did not load: " + e.message + ")"); return null; });
const CRON = "cron-secret-value-never-logged-0123456789";

// ---------- the stand-in project ----------
// files: full names in the progress-photos bucket; plan: per-step answers ({ list: [...], delete: [...], rpc: [...], admin: [...] },
// each a queue of { status, body } used before the normal answer); calls: every request, in order
function project(o = {}) {
  const p = { files: new Set(o.files || []), users: new Set([A, B]), plan: o.plan || {}, calls: [], bucket: o.bucket !== false, orphans: new Set(o.orphans || []), onFetch: o.onFetch || null };
  const res = (status, b) => new Response(b == null ? null : typeof b === "string" ? b : JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
  const next = (k) => (p.plan[k] && p.plan[k].length ? p.plan[k].shift() : null);
  lib.deps.fetch = async (url, init = {}) => {
    const u = new URL(url), m = (init.method || "GET").toUpperCase(), h = init.headers || {}, body = init.body ? JSON.parse(init.body) : null;
    const call = { m, path: u.pathname, apikey: h.apikey, auth: h.authorization || null, body };
    p.calls.push(call);
    if (p.onFetch) p.onFetch(call);
    if (u.origin !== URL0) return res(599, { message: "wrong host" });
    if (u.pathname === "/auth/v1/user") {
      call.user = true;                                  // not a kind: the order checks above list Storage, RPC and admin calls
      const n = next("user"); if (n) return res(n.status, n.body);
      const t = (h.authorization || "").replace("Bearer ", ""); return TOKENS[t] && p.users.has(TOKENS[t]) ? res(200, { id: TOKENS[t], email: "x@example.test" }) : res(401, { message: "invalid JWT" });
    }
    if (u.pathname === "/auth/v1/.well-known/jwks.json") { call.kind = "jwks"; return res(200, { keys: JWKS }); }
    if (u.pathname.startsWith("/auth/v1/admin/users/") && m === "GET") {
      call.kind = "lookup";
      const n = next("lookup"); if (n) return res(n.status, n.body);
      if (h.apikey !== SECRET) return res(401, { message: "not admin" });
      return p.users.has(decodeURIComponent(u.pathname.split("/").pop())) ? res(200, { id: "x" }) : res(404, { message: "User not found" });
    }
    if (u.pathname === "/storage/v1/object/list/progress-photos") {
      call.kind = "list";
      const n = next("list"); if (n) return res(n.status, n.body);
      if (!p.bucket) return res(400, { statusCode: "404", error: "Bucket not found", message: "Bucket not found" });
      const under = [...p.files].filter((f) => f.startsWith(body.prefix)).sort();
      const names = []; const folders = new Set();
      for (const f of under) { const rest = f.slice(body.prefix.length); if (rest.includes("/")) folders.add(rest.split("/")[0]); else names.push(rest); }
      const items = [...[...folders].map((f) => ({ name: f, id: null })), ...names.map((x) => ({ name: x, id: "id-" + x }))];
      return res(200, items.slice(body.offset || 0, (body.offset || 0) + body.limit));
    }
    if (u.pathname === "/storage/v1/object/progress-photos" && m === "DELETE") {
      call.kind = "delete";
      const n = next("delete"); if (n) return res(n.status, n.body);
      const gone = body.prefixes.filter((x) => p.files.delete(x));
      return res(200, gone.map((x) => ({ name: x })));
    }
    if (u.pathname === "/rest/v1/rpc/delete_my_account") {
      call.kind = "rpc";
      const n = next("rpc"); if (n) return res(n.status, n.body);
      const t = (h.authorization || "").replace("Bearer ", ""), uid = TOKENS[t];
      if (h.apikey !== PUB || !uid) return res(401, { code: "PGRST301", message: "bad jwt" });
      if ([...p.files].some((f) => f.startsWith(uid + "/"))) return res(400, { code: "55000", message: "photos remain" });
      p.users.delete(uid); return res(204, null);
    }
    if (u.pathname === "/rest/v1/rpc/photo_orphans") {
      call.kind = "orphans";
      const n = next("orphans"); if (n) return res(n.status, n.body);
      if (h.apikey !== SECRET) return res(401, { message: "service role only" });
      // like the SQL: still-present orphan files, ordered by name, at most p_limit
      return res(200, [...p.orphans].filter((f) => p.files.has(f)).sort().slice(0, body.p_limit).map((name) => ({ name })));
    }
    if (u.pathname.startsWith("/auth/v1/admin/users/") && m === "DELETE") {
      call.kind = "admin";
      const n = next("admin"); if (n) return res(n.status, n.body);
      if (h.apikey !== SECRET) return res(401, { message: "not admin" });
      const uid = decodeURIComponent(u.pathname.split("/").pop());
      if (!p.users.has(uid)) return res(404, { message: "User not found" });
      p.users.delete(uid); return res(200, {});
    }
    return res(404, { message: "unhandled " + m + " " + u.pathname });
  };
  return p;
}
const req = (path, o = {}) => new Request("https://site.example.test" + path, { method: o.method || "POST", headers: Object.assign({ "content-type": "application/json" }, o.token ? { authorization: "Bearer " + o.token } : {}, o.headers || {}), body: o.body === undefined ? (o.method === "GET" ? undefined : "{}") : o.body });
const call = async (mod, o) => { const r = await (o && o.method === "GET" ? mod.GET(req("/x", o)) : mod.POST(req("/x", o))); return { status: r.status, body: await r.json().catch(() => null), type: r.headers.get("content-type") }; };
const filesOf = (uid, n, pre = "") => Array.from({ length: n }, (_, i) => uid + "/" + pre + "s" + String(i).padStart(5, "0") + "_front.jpg");
const kinds = (p) => p.calls.map((c) => c.kind).filter(Boolean);
// capture the endpoint's log lines
const logs = []; const log0 = console.log;
const quiet = async (fn) => { console.log = (...a) => logs.push(a.join(" ")); try { return await fn(); } finally { console.log = log0; } };

console.log("1. projectConfig: shared names first, older names as fallback, two different values refused");
{
  const c1 = env.projectConfig({ SUPABASE_URL: URL0 + "/", SUPABASE_PUBLISHABLE_KEY: PUB, SUPABASE_SECRET_KEY: SECRET });
  ok(c1.url === URL0 && c1.publishable === PUB && c1.secret === SECRET && !c1.error, "SUPABASE_* are read (trailing slash dropped)");
  const c2 = env.projectConfig({ HABITS_SUPABASE_URL: URL0, HABITS_SUPABASE_PUBLISHABLE_KEY: PUB, HABITS_SUPABASE_SECRET_KEY: SECRET });
  ok(c2.url === URL0 && c2.secret === SECRET && !c2.error, "HABITS_SUPABASE_* are the fallback");
  const c3 = env.projectConfig({ PHOTOS_SUPABASE_URL: URL0 });
  ok(c3.url === URL0 && !c3.secret && !c3.error, "PHOTOS_SUPABASE_* last");
  const c4 = env.projectConfig({ SUPABASE_URL: URL0, HABITS_SUPABASE_URL: URL0 + "/", SUPABASE_SECRET_KEY: SECRET, HABITS_SUPABASE_SECRET_KEY: "sb_secret_test_other" });
  ok(c4.error === "config" && c4.conflicts.length === 1 && /SUPABASE_SECRET_KEY \/ HABITS_SUPABASE_SECRET_KEY/.test(c4.conflicts[0]) && !JSON.stringify(c4.conflicts).includes(SECRET),
    "the same URL under two names is fine; two different secret keys give error 'config', named without values");
  ok(env.photosLive({ PHOTOS_LIVE: "1" }) && !env.photosLive({}) && !env.photosLive({ PHOTOS_LIVE: "true" }), "PHOTOS_LIVE is on only when it is exactly '1'");
}

console.log("2. account/delete: who may call it");
{
  setEnv(LIVE); const p = project({ files: filesOf(A, 2) });
  const r0 = await quiet(() => call(del, {}));
  ok(r0.status === 401 && r0.body && r0.body.error === "unauthorized" && /json/.test(r0.type), "no token: 401 JSON {error:'unauthorized'}");
  const r1 = await quiet(() => call(del, { token: "tok-nobody-xxxxxxxxxxxxxxxxxxxxxxx" }));
  ok(r1.status === 401 && r1.body.error === "unauthorized", "an invalid token: 401 JSON {error:'unauthorized'}");
  ok(!kinds(p).length && p.files.size === 2, "and nothing was listed, removed or deleted");
  const g = await call(del, { method: "GET", token: TOK_A });
  ok(g.status === 405 && g.body.error === "method_not_allowed", "GET: 405");
  setEnv({ PHOTOS_LIVE: "1" }); project();
  const r2 = await quiet(() => call(del, { token: TOK_A }));
  ok(r2.status === 503 && r2.body.error === "not_configured", "no project config: 503 JSON {error:'not_configured'}");
  setEnv(Object.assign({}, LIVE, { HABITS_SUPABASE_URL: "https://other.supabase.test" })); const p2 = project();
  const r3 = await quiet(() => call(del, { token: TOK_A }));
  ok(r3.status === 503 && r3.body.error === "config" && !p2.calls.length, "two different project URLs configured: 503 {error:'config'}, no request made");
}

console.log("3. account/delete: photos first, then the account, then the sign-in");
{
  setEnv(LIVE); const p = project({ files: [...filesOf(A, 3), ...filesOf(B, 2)] });
  const r = await quiet(() => call(del, { token: TOK_A, body: JSON.stringify({ uid: B, user_id: B, prefix: B + "/" }) }));
  ok(r.status === 200 && r.body.deleted === true && r.body.removed === 3, "200 {deleted:true, removed:3}: " + JSON.stringify(r.body));
  ok(kinds(p).join(",") === "list,delete,list,rpc,admin", "order: Storage list and delete until empty, then rpc/delete_my_account, then the admin delete (" + kinds(p).join(",") + ")");
  const st = p.calls.filter((c) => c.kind === "list" || c.kind === "delete");
  ok(st.every((c) => c.kind === "list" ? c.body.prefix === A + "/" : c.body.prefixes.every((x) => x.startsWith(A + "/"))), "every list and DELETE uses only the verified account's folder, though the body named another account");
  ok([...p.files].filter((f) => f.startsWith(B + "/")).length === 2 && !p.users.has(A) && p.users.has(B), "B's files and account are untouched; A is gone");
  ok(st.every((c) => c.apikey === SECRET), "Storage calls use the secret key");
  const rpc = p.calls.find((c) => c.kind === "rpc"), adm = p.calls.find((c) => c.kind === "admin");
  ok(rpc.auth === "Bearer " + TOK_A && rpc.apikey === PUB, "the RPC carries the caller's own token and the publishable key (not the secret)");
  ok(adm.apikey === SECRET && adm.path === "/auth/v1/admin/users/" + A, "the admin delete carries the secret key and the verified id");
}
{
  setEnv(LIVE); const p = project({ files: filesOf(A, 2500) });
  const r = await quiet(() => call(del, { token: TOK_A }));
  const dels = p.calls.filter((c) => c.kind === "delete");
  ok(r.status === 200 && r.body.removed === 2500 && dels.length === 3 && dels.every((c) => c.body.prefixes.length <= 1000), "2,500 files: 3 delete rounds of at most 1,000, removed 2500");
}
{
  setEnv(LIVE); const p = project({ files: [A + "/top.jpg", A + "/old/a.jpg", A + "/old/deep/b.jpg"] });
  const r = await quiet(() => call(del, { token: TOK_A }));
  ok(r.status === 200 && r.body.removed === 3 && !p.files.size, "files in folders under the account's folder are removed too (removed 3)");
}
{
  setEnv(LIVE); const p = project({ bucket: false });
  const r = await quiet(() => call(del, { token: TOK_A }));
  ok(r.status === 200 && r.body.removed === 0 && kinds(p).join(",") === "list,rpc,admin", "'Bucket not found' counts as 0 removed and the deletion goes on");
}
{
  setEnv(LIVE); const p = project({ files: filesOf(A, 1), plan: { admin: [{ status: 404, body: { message: "User not found" } }] } });
  const r = await quiet(() => call(del, { token: TOK_A }));
  ok(r.status === 200 && r.body.deleted === true, "admin delete answering 404 (already gone): still 200");
}

console.log("4. account/delete: every failure says what happened");
{
  setEnv(LIVE); const p = project({ files: filesOf(A, 4), plan: { list: [{ status: 200, body: [{ name: "x1", id: 1 }, { name: "x2", id: 2 }] }], delete: [{ status: 200, body: [{}, {}] }, { status: 500, body: { message: "boom" } }] } });
  const r = await quiet(() => call(del, { token: TOK_A }));
  ok(r.status === 502 && r.body.error === "wipe_failed" && r.body.removed === 2, "Storage 500 after 2 removals: 502 {error:'wipe_failed', removed:2} (" + JSON.stringify(r.body) + ")");
  ok(!kinds(p).includes("rpc") && !kinds(p).includes("admin") && p.users.has(A), "and neither the RPC nor the admin delete is called");
}
{
  setEnv(LIVE); const p = project({ plan: { list: [{ status: 500, body: { message: "down" } }] } });
  const r = await quiet(() => call(del, { token: TOK_A }));
  ok(r.status === 502 && r.body.error === "wipe_failed" && r.body.removed === 0, "Storage down at once: 502 {error:'wipe_failed', removed:0}");
}
{
  setEnv(LIVE); const p = project({ files: filesOf(A, 2), plan: { rpc: [{ status: 400, body: { code: "55000", message: "photos remain" } }] } });
  const r = await quiet(() => call(del, { token: TOK_A }));
  ok(r.status === 200 && r.body.removed === 2 && kinds(p).join(",") === "list,delete,list,rpc,list,rpc,admin", "'photos remain' (55000) once: exactly one more wipe and one retry, then 200 (" + kinds(p).join(",") + ")");
}
{
  setEnv(LIVE); const p = project({ files: filesOf(A, 2), plan: { rpc: [{ status: 400, body: { code: "55000", message: "photos remain" } }, { status: 400, body: { code: "55000", message: "photos remain" } }] } });
  const r = await quiet(() => call(del, { token: TOK_A }));
  ok(r.status === 502 && r.body.error === "delete_failed" && r.body.removed === 2 && kinds(p).filter((k) => k === "rpc").length === 2 && !kinds(p).includes("admin"), "55000 twice: 502 {error:'delete_failed', removed:2}, no third try, no admin delete");
}
{
  setEnv(LIVE); const p = project({ files: filesOf(A, 3), plan: { rpc: [{ status: 500, body: { message: "db down" } }] } });
  const r = await quiet(() => call(del, { token: TOK_A }));
  ok(r.status === 502 && r.body.error === "delete_failed" && r.body.removed === 3 && !kinds(p).includes("admin") && p.users.has(A), "RPC 500 after 3 removals: 502 {error:'delete_failed', removed:3}, the account is still there");
  const again = await quiet(() => call(del, { token: TOK_A }));
  ok(again.status === 200 && again.body.removed === 0 && !p.users.has(A), "a retry runs the same steps (an empty folder: removed 0) and completes");
}
{
  setEnv(LIVE); const p = project({ plan: { admin: [{ status: 500, body: { message: "auth down" } }] } });
  const r = await quiet(() => call(del, { token: TOK_A }));
  ok(r.status === 502 && r.body.error === "auth_delete_failed" && r.body.removed === 0, "admin delete 500: 502 {error:'auth_delete_failed', removed:0}");
}

console.log("5. account/delete with Photos off (PHOTOS_LIVE unset): Storage is never touched");
{
  setEnv({ SUPABASE_URL: URL0, SUPABASE_PUBLISHABLE_KEY: PUB, SUPABASE_SECRET_KEY: SECRET }); const p = project();
  const r = await quiet(() => call(del, { token: TOK_A }));
  ok(r.status === 200 && r.body.removed === 0 && !p.calls.some((c) => c.path.startsWith("/storage/")) && kinds(p).join(",") === "rpc,admin", "zero Storage calls; the RPC and the admin delete still run (" + kinds(p).join(",") + ")");
}

console.log("6. photos/wipe");
{
  setEnv(LIVE); project();
  const r0 = await quiet(() => call(wipe, {})), r1 = await quiet(() => call(wipe, { token: "tok-nobody-xxxxxxxxxxxxxxxxxxxxxxx" }));
  ok(r0.status === 401 && r0.body.error === "unauthorized" && r1.status === 401 && r1.body.error === "unauthorized", "401 JSON without a token and with an invalid token");
  setEnv({ PHOTOS_LIVE: "1" }); project();
  ok((await quiet(() => call(wipe, { token: TOK_A }))).status === 503, "503 when the config is missing");
  setEnv(LIVE); const p = project({ files: [...filesOf(A, 2500), ...filesOf(B, 3)] });
  const r = await quiet(() => call(wipe, { token: TOK_A, body: JSON.stringify({ uid: B }) }));
  ok(r.status === 200 && r.body.removed === 2500 && p.calls.filter((c) => c.kind === "delete").length === 3, "pages through 2,500 files (3 rounds), removed 2500");
  ok(p.calls.filter((c) => c.kind === "delete").every((c) => c.body.prefixes.every((x) => x.startsWith(A + "/"))) && [...p.files].length === 3, "every DELETE path starts with the verified id; B's 3 files remain");
  setEnv(LIVE); project({ bucket: false });
  const nb = await quiet(() => call(wipe, { token: TOK_A }));
  ok(nb.status === 200 && nb.body.removed === 0, "'Bucket not found': removed 0");
  setEnv(LIVE); project({ files: filesOf(A, 2), plan: { delete: [{ status: 500, body: {} }] } });
  const f = await quiet(() => call(wipe, { token: TOK_A }));
  ok(f.status === 502 && f.body.error === "wipe_failed" && f.body.removed === 0, "a Storage 500: 502 {error:'wipe_failed', removed:0}");
  setEnv({ SUPABASE_URL: URL0, SUPABASE_PUBLISHABLE_KEY: PUB, SUPABASE_SECRET_KEY: SECRET }); const off = project({ files: filesOf(A, 2) });
  const o = await quiet(() => call(wipe, { token: TOK_A }));
  ok(o.status === 200 && o.body.removed === 0 && !off.calls.some((c) => c.path.startsWith("/storage/")), "Photos off: {removed:0}, no Storage call");
}

console.log("7. account/delete: asking again after the account is gone (the first answer never reached the page)");
const JWTS = [];
const tokenFor = (claims, o) => { const t = jwt(claims, o); TOKENS[t] = (claims && claims.sub) || A; JWTS.push(t); return t; };
const silent = (p) => !kinds(p).some((k) => ["lookup", "list", "delete", "rpc", "admin"].includes(k));
{
  // a genuine ES256 token, account already deleted: Auth refuses it, the local check passes, the admin lookup says 404
  setEnv(LIVE); const p = project({ files: filesOf(B, 1) }); p.users.delete(A); jwtLib.clearJwksCache();
  const t = tokenFor();
  const r = await quiet(() => call(del, { token: t }));
  ok(r.status === 200 && r.body.deleted === true && r.body.removed === 0 && r.body.already === true, "already deleted (valid ES256 token, admin lookup 404): 200 {deleted:true, removed:0, already:true} (" + JSON.stringify(r.body) + ")");
  ok(p.calls[0].user && kinds(p).join(",") === "jwks,lookup", "  checked against Auth, the project's JWKS, then the admin lookup; no Storage, RPC or admin delete (" + kinds(p).join(",") + ")");
  const lk = p.calls.find((c) => c.kind === "lookup") || {};
  ok(lk.path === "/auth/v1/admin/users/" + A && lk.apikey === SECRET, "  the lookup is for the token's verified sub, with the secret key");
}
{
  // a legacy HS256 token can't be checked locally (no shared secret is held, C13): the caller stays 401, nothing looked up
  setEnv(Object.assign({ SUPABASE_JWT_SECRET: JWT_SECRET }, LIVE)); const p = project(); p.users.delete(A);
  ok(!("jwtSecret" in env.projectConfig()), "projectConfig() reads no JWT secret, even when SUPABASE_JWT_SECRET is set");
  const r = await quiet(() => call(del, { token: tokenFor({}, { alg: "HS256" }) }));
  ok(r.status === 401 && kinds(p).filter((k) => k !== "user").length === 0, "legacy HS256 token on an already-deleted account: 401, no JWKS fetch, lookup or deletion (" + kinds(p).join(",") + ")");
}
{
  // The same three cases for a legacy HS256 session token and an ES256 one, side by side. GoTrue checks a token's
  // signature before it looks the account up, so its "user_not_found" answer means a genuinely signed token whose
  // account is gone; the local check (HS256 refused) is used only after Auth refuses, never on the primary path.
  const NF = { status: 403, body: { code: 403, error_code: "user_not_found", msg: "User from sub claim in JWT does not exist" } };
  for (const alg of ["HS256", "ES256"]) {
    {
      setEnv(LIVE); const p = project({ files: [...filesOf(A, 2), ...filesOf(B, 1)] });
      const r = await quiet(() => call(del, { token: tokenFor({}, { alg }) }));
      ok(r.status === 200 && r.body.deleted === true && r.body.removed === 2 && !r.body.already && kinds(p).join(",") === "list,delete,list,rpc,admin" && !p.users.has(A) && p.users.has(B),
        alg + " (1) valid session (Auth answers 200): deletion proceeds, wipe, rpc and admin delete as usual (" + kinds(p).join(",") + ", " + JSON.stringify(r.body) + ")");
    }
    {
      setEnv(LIVE); const p = project({ files: filesOf(A, 1), plan: { user: [{ status: 401, body: { code: 401, error_code: "bad_jwt", msg: "invalid JWT: signature is invalid" } }] } });
      const t = alg === "HS256" ? tokenFor({}, { alg, secret: "not-the-project-secret-xxxxxxxxxxxxxxx" }) : tokenFor({}, { key: FORGER });
      const r = await quiet(() => call(del, { token: t }));
      ok(r.status === 401 && r.body.error === "unauthorized" && silent(p) && p.files.size === 1 && p.users.has(A),
        alg + " (2) bad signature (Auth answers 401 bad_jwt): 401, nothing touched, no Storage, RPC, lookup or admin delete (" + kinds(p).join(",") + ")");
    }
    {
      setEnv(LIVE); const p = project({ files: filesOf(B, 1), plan: { user: [Object.assign({}, NF)] } }); p.users.delete(A);
      const r = await quiet(() => call(del, { token: tokenFor({}, { alg }) }));
      ok(r.status === 200 && r.body.deleted === true && r.body.removed === 0 && r.body.already === true && kinds(p).length === 0 && p.files.size === 1 && p.users.has(B),
        alg + " (3) Auth answers 403 user_not_found: 200 {deleted:true, removed:0, already:true}, no JWKS, lookup, Storage, RPC or admin delete (" + kinds(p).join(",") + ", " + JSON.stringify(r.body) + ")");
    }
  }
  {
    setEnv(LIVE); const p = project({ plan: { user: [{ status: 404, body: { code: 404, error_code: "user_not_found", msg: "User not found" } }] } }); p.users.delete(A);
    const r = await quiet(() => call(del, { token: tokenFor({}, { alg: "HS256" }) }));
    ok(r.status === 200 && r.body.already === true && kinds(p).length === 0, "HS256, Auth answers 404 user_not_found (older Auth): 200 already:true, nothing else called");
  }
  {
    setEnv(LIVE); const p = project({ plan: { user: [{ status: 403, body: { code: "user_not_found", message: "User from sub claim in JWT does not exist" } }] } }); p.users.delete(A);
    const r = await quiet(() => call(del, { token: tokenFor({}, { alg: "HS256" }) }));
    ok(r.status === 200 && r.body.already === true && kinds(p).length === 0, "HS256, Auth answers 403 {code:'user_not_found', message} (newer error format): 200 already:true, nothing else called");
  }
  // any other refusal is not proof: an HS256 token stays 401
  for (const [what, plan] of [
    ["403 session_not_found", { status: 403, body: { code: 403, error_code: "session_not_found", msg: "Session not found" } }],
    ["403 with no error_code", { status: 403, body: { msg: "user_not_found" } }],
    ["500 user_not_found", { status: 500, body: { error_code: "user_not_found" } }],
    ["401 user_not_found", { status: 401, body: { error_code: "user_not_found" } }],
    ["403 user_not_found as plain text", { status: 403, body: "user_not_found" }],
  ]) {
    setEnv(LIVE); const p = project({ files: filesOf(A, 1), plan: { user: [plan] } }); p.users.delete(A);
    const r = await quiet(() => call(del, { token: tokenFor({}, { alg: "HS256" }) }));
    ok(r.status === 401 && r.body.error === "unauthorized" && silent(p) && p.files.size === 1, "HS256 token, Auth answers " + what + ": 401, nothing touched (" + kinds(p).join(",") + ")");
  }
  // overlap: a second call arriving while the first is deleting (Auth already says user_not_found, because
  // delete_my_account removed the sign-in) waits for the first and answers already:true; the work runs once
  setEnv(LIVE); const p = project({ files: filesOf(A, 2) });
  const t = tokenFor({}, { alg: "HS256" });
  const f0 = lib.deps.fetch; let second = null;
  lib.deps.fetch = async (url, init) => {
    const r = await f0(url, init);
    if (!second && String(url).endsWith("/rest/v1/rpc/delete_my_account")) {
      p.plan.user = [Object.assign({}, NF)];
      second = call(del, { token: t });
      await new Promise((res) => setTimeout(res, 20));
    }
    return r;
  };
  const r1 = await quiet(() => call(del, { token: t }));
  const r2 = await quiet(() => second);
  lib.deps.fetch = f0;
  ok(r1.status === 200 && r1.body.removed === 2 && !r1.body.already && r2 && r2.status === 200 && r2.body.already === true && r2.body.removed === 0, "user_not_found during a running deletion: the first answers removed 2, the second already:true (" + JSON.stringify([r1.body, r2 && r2.body]) + ")");
  ok(kinds(p).filter((k) => k === "rpc").length === 1 && kinds(p).filter((k) => k === "admin").length === 1 && !p.users.has(A), "  delete_my_account and the admin delete ran once");
}
{
  // a genuine token whose account still exists, but Auth refuses it (signed out elsewhere): still 401, nothing deleted
  setEnv(LIVE); const p = project({ files: filesOf(A, 2), plan: { user: [{ status: 403, body: { message: "session_not_found" } }] } });
  const r = await quiet(() => call(del, { token: tokenFor() }));
  ok(r.status === 401 && r.body.error === "unauthorized" && p.users.has(A) && p.files.size === 2 && !kinds(p).some((k) => ["list", "delete", "rpc", "admin"].includes(k)), "valid token, account still there, Auth refuses it: 401 and nothing touched (" + kinds(p).join(",") + ")");
}
{
  const now = Math.floor(Date.now() / 1000);
  const bad = [
    ["forged (signed with another key under the project's kid)", tokenFor({}, { key: FORGER })],
    ["expired", tokenFor({ iat: now - 7200, exp: now - 10 })],
    ["no exp", tokenFor({ exp: undefined })],
    ["alg none", tokenFor({}, { alg: "none" })],
    ["alg none with a copied signature", (() => { const g = jwt(); const parts = g.split("."); const t = b64({ alg: "none", typ: "JWT" }) + "." + parts[1] + "." + parts[2]; TOKENS[t] = A; JWTS.push(t); return t; })()],
    ["alg 'None' (case games)", tokenFor({}, { alg: "none", head: { alg: "None" } })],
    ["HS512 (not allowed)", tokenFor({}, { alg: "HS512" })],
    ["HS256 signed with the public JWKS as the secret (alg confusion)", tokenFor({}, { alg: "HS256", secret: JSON.stringify(JWKS[0]) })],
    ["HS256 (refused: only the public-key algorithms are checked)", tokenFor({}, { alg: "HS256" })],
    ["wrong audience", tokenFor({ aud: "anon" })],
    ["another project's issuer", tokenFor({ iss: "https://other.supabase.test/auth/v1" })],
    ["role anon", tokenFor({ role: "anon" })],
    ["sub not a UUID", tokenFor({ sub: "not-a-uuid" })],
    ["payload edited after signing (sub swapped)", (() => { const g = jwt(); const parts = g.split("."); const t = parts[0] + "." + b64(Object.assign(JSON.parse(Buffer.from(parts[1], "base64url")), { sub: B })) + "." + parts[2]; TOKENS[t] = B; JWTS.push(t); return t; })()],
    ["unknown kid", tokenFor({}, { head: { kid: "kid-unknown" } })],
    ["a crit header", tokenFor({}, { head: { crit: ["exp"] } })],
    ["not a JWT at all", "tok-nobody-xxxxxxxxxxxxxxxxxxxxxxx"],
  ];
  for (const [what, t] of bad) {
    setEnv(LIVE); const p = project(); p.users.delete(A); p.users.delete(B);
    const r = await quiet(() => call(del, { token: t }));
    ok(r.status === 401 && r.body.error === "unauthorized" && silent(p), what + ": 401 {error:'unauthorized'}, no lookup or deletion (" + kinds(p).join(",") + ")");
  }
}
{
  // the admin lookup can't answer, or says the account exists: 401, never already:true
  for (const [what, plan] of [["lookup 500", { status: 500, body: {} }], ["lookup 200", { status: 200, body: { id: A } }]]) {
    setEnv(LIVE); const p = project({ plan: { lookup: [plan] } }); p.users.delete(A);
    const r = await quiet(() => call(del, { token: tokenFor() }));
    ok(r.status === 401 && !r.body.already, "valid token, Auth refuses it, " + what + ": 401, not already (" + JSON.stringify(r.body) + ")");
  }
}
{
  // two calls for one account at once: one deletes (removed 3), the other answers already:true (removed 0); no error,
  // the files are counted once and the database and admin deletes run once
  setEnv(LIVE); const p = project({ files: [...filesOf(A, 3), ...filesOf(B, 1)] });
  const t = tokenFor();
  const [r1, r2] = await quiet(() => Promise.all([call(del, { token: t }), call(del, { token: t })]));
  const both = [r1, r2], first = both.find((r) => !r.body.already), second = both.find((r) => r.body.already);
  ok(both.every((r) => r.status === 200 && r.body.deleted === true), "overlapping calls: both 200 {deleted:true} (" + JSON.stringify(both.map((r) => r.body)) + ")");
  ok(first && second && first.body.removed === 3 && second.body.removed === 0 && r1.body.removed + r2.body.removed === 3, "  one deleted (removed 3), the other already:true (removed 0): the files are counted once");
  ok(kinds(p).filter((k) => k === "rpc").length === 1 && kinds(p).filter((k) => k === "admin").length === 1 && !p.users.has(A) && p.users.has(B) && p.files.size === 1, "  delete_my_account and the admin delete ran once; B untouched");
  // and the retry that comes after the first finished (the page's first answer timed out): already:true
  const r3 = await quiet(() => call(del, { token: t }));
  ok(r3.status === 200 && r3.body.already === true && r3.body.removed === 0 && kinds(p).filter((k) => k === "rpc").length === 1, "  a third call afterwards: 200 already:true, nothing run again (" + JSON.stringify(r3.body) + ")");
}
{
  // the overlap check is per account: B's deletion is not held up or answered by A's
  setEnv(LIVE); const p = project({ files: [...filesOf(A, 1), ...filesOf(B, 2)] });
  const [ra, rb] = await quiet(() => Promise.all([call(del, { token: TOK_A }), call(del, { token: TOK_B })]));
  ok(!ra.body.already && !rb.body.already && ra.body.removed === 1 && rb.body.removed === 2 && !p.users.size, "two different accounts at once: both really deleted (removed 1 and 2)");
}

console.log("7b. the local token check: more claims, RS256, and how often the signing keys are fetched again");
{
  const now = Math.floor(Date.now() / 1000);
  for (const [what, claims, o, want] of [
    ["nbf in the future (beyond the 30 s skew)", { nbf: now + 120 }, {}, 401],
    ["iat in the future (beyond the 30 s skew)", { iat: now + 120 }, {}, 401],
    ["a valid RS256 token", {}, { alg: "RS256" }, 200],
    ["aud as an array containing 'authenticated' (kept: Auth may emit arrays)", { aud: ["authenticated", "other"] }, {}, 200],
    ["aud as an array without 'authenticated'", { aud: ["anon", "other"] }, {}, 401],
  ]) {
    setEnv(LIVE); const p = project(); p.users.delete(A); jwtLib.clearJwksCache();
    const r = await quiet(() => call(del, { token: tokenFor(claims, o) }));
    ok(r.status === want && (want === 200 ? r.body.already === true && kinds(p).includes("lookup") : silent(p)),
      what + ", Auth refuses it, admin lookup 404: " + want + (want === 200 ? " already:true" : "") + " (" + JSON.stringify(r.body) + ")");
  }
}
{
  // a token naming a kid the cached keys don't have makes the keys be fetched again, but at most once a minute
  setEnv(LIVE); jwtLib.clearJwksCache();
  const now0 = lib.deps.now; let shift = 0; lib.deps.now = () => Date.now() + shift;
  const jwksCalls = (p) => kinds(p).filter((k) => k === "jwks").length;
  let p = project(); p.users.delete(A);
  await quiet(() => call(del, { token: tokenFor({}, { head: { kid: "kid-unknown-1" } }) }));
  const first = jwksCalls(p);
  p = project(); p.users.delete(A); shift = 5000;
  const r2 = await quiet(() => call(del, { token: tokenFor({}, { head: { kid: "kid-unknown-2" } }) }));
  ok(first === 2 && jwksCalls(p) === 0 && r2.status === 401, "two unknown-kid tokens within 60 s: one forced refetch (first " + first + " fetches incl. the initial load, then " + jwksCalls(p) + ")");
  p = project(); p.users.delete(A); shift = 61000;
  await quiet(() => call(del, { token: tokenFor({}, { head: { kid: "kid-unknown-3" } }) }));
  ok(jwksCalls(p) === 1, "  after 60 s another unknown kid may refetch once (" + jwksCalls(p) + ")");
  p = project(); p.users.delete(A); shift = 62000;
  const r4 = await quiet(() => call(del, { token: tokenFor() }));
  ok(r4.status === 200 && r4.body.already === true && jwksCalls(p) === 0, "  a known kid still verifies from the cache (" + JSON.stringify(r4.body) + ")");
  lib.deps.now = now0;
}

console.log("7c. photos/sweep: the daily clean-up (CRON_SECRET bearer, 8-second budget)");
{
  ok(!!sweep && typeof sweep.GET === "function" && typeof sweep.POST === "function", "api/photos/sweep.mjs answers GET and POST");
  const S = sweep || { GET: async () => new Response("{}", { status: 404 }), POST: async () => new Response("{}", { status: 404 }) };
  const cron = (o = {}) => { const r = req("/api/photos/sweep", { method: o.method || "GET", headers: o.secret === undefined ? {} : { authorization: "Bearer " + o.secret } }); return (o.method === "POST" ? S.POST(r) : S.GET(r)).then(async (x) => ({ status: x.status, body: await x.json().catch(() => null), type: x.headers.get("content-type") })); };
  const ghost = "99999999-9999-9999-9999-999999999999";
  const ghostFiles = (n) => Array.from({ length: n }, (_, i) => ghost + "/s" + String(i).padStart(5, "0") + "_front.jpg");

  // who may call it
  setEnv(LIVE); process.env.CRON_SECRET = CRON;
  for (const method of ["GET", "POST"]) {
    const p = project({ files: ghostFiles(3), orphans: ghostFiles(3) });
    const none = await quiet(() => cron({ method }));
    const wrong = await quiet(() => cron({ method, secret: "not-the-cron-secret-0000000000000000" }));
    ok(none.status === 401 && none.body && none.body.error === "unauthorized" && /json/.test(none.type || ""), method + " without a bearer: 401 JSON {error:'unauthorized'}");
    ok(wrong.status === 401 && wrong.body && wrong.body.error === "unauthorized", method + " with a wrong CRON_SECRET: 401 JSON {error:'unauthorized'}");
    ok(!p.calls.length && p.files.size === 3, method + ": and no request was made, nothing removed");
  }
  {
    delete process.env.CRON_SECRET; const p = project({ files: ghostFiles(2), orphans: ghostFiles(2) });
    const a = await quiet(() => cron({ secret: CRON })), b = await quiet(() => cron({ method: "POST", secret: "" })), c = await quiet(() => cron({ method: "POST", secret: "undefined" }));
    ok(a.status === 401 && b.status === 401 && c.status === 401 && a.body.error === "unauthorized" && !p.calls.length, "CRON_SECRET unset: every bearer gets 401, no request made");
    process.env.CRON_SECRET = CRON;
  }
  {
    setEnv({ PHOTOS_LIVE: "1" }); const p = project();
    const r = await quiet(() => cron({ secret: CRON }));
    ok(r.status === 503 && r.body && r.body.error === "not_configured" && !p.calls.length, "no project config: 503 JSON {error:'not_configured'}, no request made");
  }
  {
    setEnv({ SUPABASE_URL: URL0, SUPABASE_PUBLISHABLE_KEY: PUB, SUPABASE_SECRET_KEY: SECRET }); const p = project({ files: ghostFiles(2), orphans: ghostFiles(2) });
    const r = await quiet(() => cron({ secret: CRON }));
    ok(r.status === 200 && r.body && r.body.removed === 0 && r.body.done === true && r.body.skipped === "photos_off" && p.calls.length === 0 && p.files.size === 2,
      "Photos off (PHOTOS_LIVE unset): 200 {removed:0, done:true, skipped:'photos_off'} with zero fetch calls (" + JSON.stringify(r.body) + ")");
  }
  // two batches, then an empty one
  {
    setEnv(LIVE); const keep = [...filesOf(A, 4)], orph = [...ghostFiles(1200), A + "/old_unreferenced.jpg"];
    const p = project({ files: [...keep, ...orph], orphans: orph });
    const r = await quiet(() => cron({ secret: CRON }));
    const rpcs = p.calls.filter((c) => c.kind === "orphans"), dels = p.calls.filter((c) => c.kind === "delete");
    ok(r.status === 200 && r.body && r.body.done === true && r.body.removed === 1201, "1,201 orphans: 200 {removed:1201, done:true} (" + JSON.stringify(r.body) + ")");
    ok(kinds(p).join(",") === "orphans,delete,orphans,delete,orphans", "two batches, then an empty one: orphans,delete,orphans,delete,orphans (" + kinds(p).join(",") + ")");
    ok(rpcs.length === 3 && rpcs.every((c) => c.m === "POST" && c.path === "/rest/v1/rpc/photo_orphans" && c.body && c.body.p_limit === 1000 && c.apikey === SECRET), "each batch is POST rpc/photo_orphans {p_limit:1000} with the secret key");
    ok(dels.length === 2 && dels.every((c) => c.apikey === SECRET && c.path === "/storage/v1/object/progress-photos") && dels[0].body.prefixes.length === 1000 && dels[1].body.prefixes.length === 201, "one Storage DELETE per batch (1000, then 201), with the secret key");
    const sorted = [...orph].sort();
    ok(dels.length === 2 && JSON.stringify(dels[0].body.prefixes) === JSON.stringify(sorted.slice(0, 1000)) && JSON.stringify(dels[1].body.prefixes) === JSON.stringify(sorted.slice(1000)), "the DELETE bodies are exactly the full names photo_orphans returned");
    ok(keep.every((f) => p.files.has(f)) && p.files.size === keep.length, "the files photo rows still point to are untouched");
  }
  {
    setEnv(LIVE); const p = project({ files: ghostFiles(2), orphans: ghostFiles(2) });
    const r = await quiet(() => cron({ method: "POST", secret: CRON }));
    ok(r.status === 200 && r.body.removed === 2 && r.body.done === true && !p.files.size, "POST (the staging scheduler) works the same: removed 2, done");
    const again = await quiet(() => cron({ secret: CRON }));
    ok(again.status === 200 && again.body.removed === 0 && again.body.done === true, "nothing left: 200 {removed:0, done:true}");
  }
  // the time budget
  {
    setEnv(LIVE); const now0 = lib.deps.now; let t = 1_000_000;
    lib.deps.now = () => t;
    const orph = ghostFiles(5000);
    const p = project({ files: orph, orphans: orph, onFetch: (c) => { if (c.path === "/rest/v1/rpc/photo_orphans") t += 3000; } });
    try {
      const r = await quiet(() => cron({ secret: CRON }));
      const n = p.calls.filter((c) => c.kind === "orphans").length;
      ok(r.status === 200 && r.body.done === false && r.body.removed === 3000 && n === 3, "each batch takes 3 s: it stops after the 8-second budget with {done:false, removed:3000}, 3 batches (" + JSON.stringify(r.body) + ", " + n + " batches)");
      ok(p.files.size === 2000, "the rest waits for the next run (2000 files left)");
    } finally { lib.deps.now = now0; }
  }
  // a call that hangs is cut off before the function's 15 s limit, so the run always answers
  {
    setEnv(LIVE); const L = (sweep && sweep.limits) || {}; const f0 = lib.deps.fetch, hard0 = L.hard; L.hard = 300;
    const keep = setTimeout(() => {}, 5000);   // without a limit the call would hang forever: keep the test process alive meanwhile
    let aborted = false;
    lib.deps.fetch = async (url, o = {}) => {
      if (String(url).includes("/rpc/photo_orphans")) return new Response(JSON.stringify([{ name: A + "/x.jpg" }]), { status: 200, headers: { "content-type": "application/json" } });
      return new Promise((res, rej) => { if (o.signal) o.signal.addEventListener("abort", () => { aborted = true; rej(o.signal.reason || new Error("aborted")); }); });
    };
    try {
      const t0 = Date.now(); const r = await quiet(() => cron({ secret: CRON })); const ms = Date.now() - t0;
      ok(r.status === 200 && r.body && r.body.done === false && r.body.removed === 0 && aborted && ms < 3000,
        "a Storage DELETE that hangs is cut off at the hard limit: 200 {done:false} instead of running past maxDuration (" + JSON.stringify(r.body) + ", " + ms + " ms)");
    } finally { lib.deps.fetch = f0; L.hard = hard0; clearTimeout(keep); }
  }
  // failures
  {
    setEnv(LIVE); const p = project({ files: ghostFiles(3), orphans: ghostFiles(3), plan: { orphans: [{ status: 500, body: { message: "db down" } }] } });
    const r = await quiet(() => cron({ secret: CRON }));
    ok(r.status === 502 && r.body && r.body.error === "sweep_failed" && r.body.removed === 0 && !p.calls.some((c) => c.kind === "delete"), "photo_orphans fails: 502 {error:'sweep_failed', removed:0}, nothing deleted");
  }
  {
    setEnv(LIVE); const orph = ghostFiles(1500);
    const p = project({ files: orph, orphans: orph, plan: { delete: [{ status: 200, body: Array.from({ length: 1000 }, () => ({})) }, { status: 500, body: { message: "storage down" } }] } });
    const r = await quiet(() => cron({ secret: CRON }));
    ok(r.status === 502 && r.body.error === "sweep_failed" && r.body.removed === 1000, "Storage fails on the second batch: 502 {error:'sweep_failed', removed:1000}");
  }
  {
    setEnv(LIVE); const p = project({ files: ghostFiles(2), orphans: ghostFiles(2), plan: { delete: [{ status: 200, body: [] }, { status: 200, body: [] }, { status: 200, body: [] }] } });
    const r = await quiet(() => cron({ secret: CRON }));
    const n = p.calls.filter((c) => c.kind === "orphans").length;
    ok(r.status === 502 && r.body.error === "sweep_failed" && r.body.removed === 0 && n === 1, "a batch whose DELETE removes nothing: 502 after that one batch, never a loop (" + n + " batch)");
  }
  delete process.env.CRON_SECRET;
}

console.log("8. logs: counts and codes only");
{
  const all = logs.join("\n");
  ok(logs.length > 10 && logs.every((l) => { try { return !!JSON.parse(l).event; } catch { return false; } }), "every log line is one JSON object with an event (" + logs.length + " lines)");
  ok(![TOK_A, TOK_B, A, B, SECRET, PUB, "_front.jpg", "x@example.test"].some((s) => all.includes(s)), "no token, account id, key, file name or email in any log line");
  ok(JWTS.length > 10 && !JWTS.some((t) => all.includes(t.split(".")[2] || t)) && !all.includes(JWT_SECRET), "no signed token, signature or JWT secret in any log line");
  const sw = logs.filter((l) => { try { return JSON.parse(l).event === "photos_sweep"; } catch { return false; } });
  ok(sw.length >= 6 && ![CRON, SECRET, PUB, "99999999-", "_front.jpg", "old_unreferenced", "Bearer"].some((s) => sw.join("\n").includes(s)) && sw.every((l) => Object.keys(JSON.parse(l)).every((k) => ["event", "outcome", "removed", "batches", "stage", "status"].includes(k))),
    "sweep logs: counts and codes only, no CRON_SECRET, key, account id or file name (" + sw.length + " lines)");
}

console.log("9. vercel.json: the production schedule and the function limits");
{
  const { readFileSync, existsSync } = await import("node:fs");
  const root = new URL("..", import.meta.url);
  const v = JSON.parse(readFileSync(new URL("vercel.json", root), "utf8"));
  const crons = (v.crons || []).filter((c) => c.path === "/api/photos/sweep");
  ok(crons.length === 1 && crons[0].schedule === "17 4 * * *", "vercel.json crons calls /api/photos/sweep daily at 17 4 * * * (Vercel Cron, production)");
  ok(["api/account/delete.mjs", "api/photos/wipe.mjs", "api/photos/sweep.mjs"].every((f) => v.functions && v.functions[f] && v.functions[f].maxDuration === 15 && existsSync(new URL(f, root))),
    "functions: api/account/delete.mjs, api/photos/wipe.mjs and api/photos/sweep.mjs exist and have maxDuration 15 (the sweep's 8-second budget fits)");
}

process.env = ENV0;
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail || !pass ? 1 : 0);

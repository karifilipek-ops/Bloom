// POST /api/account/delete (D25-A), POST /api/photos/wipe and GET/POST /api/photos/sweep, with a stubbed fetch standing in for Supabase Auth,
// PostgREST and Storage (nothing leaves this machine), plus api/_lib/env.mjs projectConfig().
//   node tests/photos-api.test.mjs
const ENV0 = { ...process.env };
const URL0 = "https://proj.supabase.test", PUB = "sb_publishable_test", SECRET = "sb_secret_test_value_never_public";
const A = "11111111-1111-1111-1111-111111111111", B = "22222222-2222-2222-2222-222222222222";
const TOK_A = "tok-a-aaaaaaaaaaaaaaaaaaaaaaaaaaaa", TOK_B = "tok-b-bbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const TOKENS = { [TOK_A]: A, [TOK_B]: B };
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const setEnv = (o) => { for (const k of Object.keys(process.env)) if (/SUPABASE_|^PHOTOS_LIVE$/.test(k)) delete process.env[k]; Object.assign(process.env, o); };
const LIVE = { SUPABASE_URL: URL0, SUPABASE_PUBLISHABLE_KEY: PUB, SUPABASE_SECRET_KEY: SECRET, PHOTOS_LIVE: "1" };

const lib = await import("../api/_lib/photos.mjs");
const env = await import("../api/_lib/env.mjs");
const del = await import("../api/account/delete.mjs");
const wipe = await import("../api/photos/wipe.mjs");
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
    if (u.pathname === "/auth/v1/user") { const t = (h.authorization || "").replace("Bearer ", ""); return TOKENS[t] && p.users.has(TOKENS[t]) ? res(200, { id: TOKENS[t], email: "x@example.test" }) : res(401, { message: "invalid JWT" }); }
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

console.log("7. photos/sweep: the daily clean-up (CRON_SECRET bearer, 8-second budget)");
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

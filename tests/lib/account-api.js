// The account endpoints (POST /api/account/delete, POST /api/photos/wipe) for browser tests: the REAL modules from
// api/, run in this Node process against a stand-in project (fake-supabase.js or members-harness.js), so a page test
// covers the page and the server together. The static test server can't run them, so the browser context routes them here.
//   route(ctx, { project, env, plan, log })
//     project(req) -> { status, contentType?, headers?, body }   answers the endpoint's own Supabase calls
//     env          the endpoint's environment (SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY, PHOTOS_LIVE)
//     plan         optional queue: { path?, status, body } answers given instead of running the module (failure copy tests);
//                  { text, contentType } instead of body answers raw text (a gateway's HTML timeout page); { abort: true } no answer;
//                  with run: true the real module runs first (its work is done) and the page still gets the planned answer
//     log          array: one { path, status, body, auth } per call, in order
"use strict";
const path = require("path");
let mods = null;
const load = async () => mods || (mods = {
  lib: await import(path.join(__dirname, "../../api/_lib/photos.mjs")),
  del: await import(path.join(__dirname, "../../api/account/delete.mjs")),
  wipe: await import(path.join(__dirname, "../../api/photos/wipe.mjs")),
});
let chain = Promise.resolve();   // one call at a time: the modules read process.env and share one fetch stand-in
async function run(o, which, req) {
  const m = await load();
  const keep = {}; const names = ["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY", "SUPABASE_JWT_SECRET", "PHOTOS_LIVE", "HABITS_SUPABASE_URL", "HABITS_SUPABASE_PUBLISHABLE_KEY", "HABITS_SUPABASE_SECRET_KEY"];
  names.forEach((k) => { keep[k] = process.env[k]; delete process.env[k]; });
  Object.assign(process.env, o.env || {});
  const fetch0 = m.lib.deps.fetch, log0 = console.log;
  m.lib.deps.fetch = async (url, init = {}) => {
    const h = {}; Object.entries(init.headers || {}).forEach(([k, v]) => { h[k.toLowerCase()] = v; });
    const r = await o.project({ method: init.method || "GET", url: String(url), headers: h, body: init.body == null ? null : String(init.body) });
    const st = r.status || 200, nobody = st === 204 || st === 304;
    return new Response(nobody ? null : r.body == null ? "" : r.body, { status: st, headers: Object.assign({ "content-type": r.contentType || "application/json" }, r.headers || {}) });
  };
  console.log = () => {};
  try {
    const res = await (which === "wipe" ? m.wipe : m.del).POST(new Request(req.url(), { method: "POST", headers: req.headers(), body: req.postData() || "{}" }));
    return { status: res.status, body: await res.text() };
  } finally {
    m.lib.deps.fetch = fetch0; console.log = log0;
    names.forEach((k) => { if (keep[k] === undefined) delete process.env[k]; else process.env[k] = keep[k]; });
  }
}
async function route(ctx, o) {
  o.log = o.log || [];
  for (const [glob, which] of [["**/api/account/delete", "delete"], ["**/api/photos/wipe", "wipe"]]) {
    await ctx.route(glob, (rt) => {
      const req = rt.request(), p = new URL(req.url()).pathname;
      const go = chain.then(async () => {
        if (req.method() !== "POST") return { status: 405, body: '{"error":"method_not_allowed"}' };
        const i = (o.plan || []).findIndex((x) => !x.path || x.path === p);
        if (i >= 0) { const x = o.plan.splice(i, 1)[0]; if (x.run) await run(o, which, req); if (x.abort) return { abort: true }; return { status: x.status, body: x.text != null ? x.text : JSON.stringify(x.body || {}), contentType: x.contentType }; }
        return run(o, which, req);
      });
      chain = go.catch(() => {});
      return go.then((r) => {
        o.log.push({ path: p, status: r.abort ? 0 : r.status, body: r.body || "", auth: req.headers().authorization || null });
        return r.abort ? rt.abort("internetdisconnected") : rt.fulfill({ status: r.status, contentType: r.contentType || "application/json", body: r.body });
      }, (e) => { o.log.push({ path: p, status: 500, error: String(e) }); return rt.fulfill({ status: 500, contentType: "application/json", body: '{"error":"test_harness"}' }); });
    });
  }
  return o;
}
module.exports = { route };

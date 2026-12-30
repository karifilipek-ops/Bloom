// Tests only: a PostgREST-like /rest/v1/rpc/<fn> handler backed by a REAL local Postgres database, with only the
// public schema exposed, as on the Supabase projects (no Content-Profile header is ever honoured).
//   - A function that does not exist in schema public answers 404 {code:'PGRST202'}, exactly like PostgREST with
//     only public exposed: ops.ops_check() is unreachable even though it exists.
//   - Otherwise it runs public.<fn>(name => value, ...) schema-qualified, as service_role, and answers its JSON
//     (set-returning functions as an array, void as null), or 400 with the database's message and SQLSTATE code
//     (403 for 42501 permission denied).
//   - The request must carry the expected secret key in the apikey header (401 otherwise).
// Every Node API test (habits api, ops api, photos api) routes its server rpc() calls through this.
//
//   import { pgrstRpc } from "../lib/pgrst-rpc.mjs";
//   const rpc = pgrstRpc({ psql: (sqlText) => stdout, secret: "sb_secret_test_..." });
//   lib.deps.fetch = async (url, init) => (await rpc(url, init)) || new Response("not found", { status: 404 });
// psql(sqlText) must run the text in the test database (with ON_ERROR_STOP, tuples only, unaligned) and return its
// stdout, throwing on error with the psql stderr in err.stderr.

const lit = (v) => {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v))) return String(v);
  const s = typeof v === "object" ? JSON.stringify(v) : String(v);
  return `'${s.replace(/'/g, "''")}'`;
};

export function pgrstRpc({ psql, secret, role = "service_role" }) {
  if (typeof psql !== "function") throw new Error("pgrstRpc needs psql(sqlText)");
  const calls = [];
  const reply = (status, obj) => new Response(obj === undefined ? "" : JSON.stringify(obj), { status, headers: { "content-type": "application/json" } });
  const handler = async (url, init = {}) => {
    const u = new URL(url);
    const m = /^\/rest\/v1\/rpc\/([^/]+)$/.exec(u.pathname);
    if (!m) return null;
    const h = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    if (secret !== undefined && h.apikey !== secret) return reply(401, { message: "Invalid API key" });
    const fn = decodeURIComponent(m[1]);
    calls.push(fn);
    if ((init.method || "GET").toUpperCase() !== "POST") return reply(405, { message: "Use POST" });
    if (!/^[a-z_][a-z0-9_]*$/.test(fn)) return reply(404, { code: "PGRST202", message: "Could not find the function public." + fn + " in the schema cache" });
    const meta = psql(`select p.proretset::text || '|' || (p.prorettype = 'void'::regtype)::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = '${fn}' limit 1;`).trim();
    if (!meta) return reply(404, { code: "PGRST202", message: "Could not find the function public." + fn + " in the schema cache", hint: null, details: null });
    const [retset, isVoid] = meta.split("|").map((x) => x === "true");
    let args;
    try { args = JSON.parse(init.body || "{}"); } catch { return reply(400, { code: "PGRST102", message: "Empty or invalid json" }); }
    if (!args || typeof args !== "object" || Array.isArray(args)) return reply(400, { code: "PGRST102", message: "Expected an object" });
    for (const k of Object.keys(args)) if (!/^[a-z_][a-z0-9_]*$/.test(k)) return reply(404, { code: "PGRST202", message: "Unknown argument " + k });
    const list = Object.entries(args).map(([k, v]) => `${k} => ${lit(v)}`).join(", ");
    const call = `public.${fn}(${list})`;
    const q = retset ? `select coalesce(jsonb_agg(t), '[]'::jsonb) from ${call} t;` : isVoid ? `select ${call}; select 'null';` : `select to_jsonb(${call});`;
    try {
      const out = psql(`\\set VERBOSITY verbose\nset role ${role};\n${q}`).trim().split("\n").pop();
      return new Response(out === "" ? "null" : out, { status: 200, headers: { "content-type": "application/json" } });
    } catch (e) {
      const err = String(e.stderr || e.message);
      const mm = /ERROR:\s+([0-9A-Z]{5}):\s+(.*)/.exec(err) || [null, "XX000", (/ERROR:\s+(.*)/.exec(err) || [null, "error"])[1]];
      if (mm[1] === "42883") return reply(404, { code: "PGRST202", message: "Could not find the function public." + fn + " with those arguments" });
      return reply(mm[1] === "42501" ? 403 : 400, { code: mm[1], message: mm[2] });
    }
  };
  handler.calls = calls;
  return handler;
}

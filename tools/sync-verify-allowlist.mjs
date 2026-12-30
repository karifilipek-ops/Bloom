// Keeps the function allowlists in supabase/ops/verify_production.sql equal to their one source, so there is never a
// second hand-kept list (decision C12: the Habits closing grants block is the source, verify_production.sql's lists
// are generated from it):
//   client   the closing grants block of supabase/migrations/20261220000900_habits_ops.sql, between
//            "-- BEGIN client_functions" and "-- END client_functions" (what authenticated may call among habit_*)
//   anon     the anon_list of that same block (what anon may call)
//   other    every "grant execute on function public.X(...) to ... authenticated" in supabase/migrations outside the
//            habit_* functions (delete_my_account, is_member, the photo functions)
//   staging  the same grants in supabase/staging/overlay (member_me): expected only by the staging variant
// SQL can't read files, so the lists are written into verify_production.sql, one signature per line in the
// canonical regprocedure spelling (integer, timestamp with time zone), sorted, between these marker lines:
//   -- BEGIN client_functions / -- END client_functions     client + other (what role authenticated may call)
//   -- BEGIN anon_functions / -- END anon_functions         anon
//   -- BEGIN staging_functions / -- END staging_functions   staging
// and the body public.is_member_id() must have on each target, copied verbatim (prosrc is compared with whitespace
// normalised), between "-- BEGIN is_member_id_bodies" and "-- END is_member_id_bodies":
//   production  the last definition in supabase/migrations (20261220000300_members.sql)
//   staging     the last definition in supabase/staging/overlay (010_staging_gate.sql)
//   node tools/sync-verify-allowlist.mjs           rewrites those blocks
//   node tools/sync-verify-allowlist.mjs --check   exit 1 if a block is out of date (run by tests/ci/static.sh)
//   node tools/sync-verify-allowlist.mjs --json    prints the lists, and the blocks as written, as JSON (tests use it)
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const HABITS = "supabase/migrations/20261220000900_habits_ops.sql";
const TARGET = "supabase/ops/verify_production.sql";

// the regprocedure spelling of a type name, so "int" in a grant and "integer" in pg_proc read the same
const TYPES = { int: "integer", int4: "integer", int8: "bigint", int2: "smallint", bool: "boolean", float8: "double precision", float4: "real",
  timestamptz: "timestamp with time zone", timestamp: "timestamp without time zone", timetz: "time with time zone", varchar: "character varying" };
const canonType = (t) => { const m = /^(.*?)((\[\])*)$/.exec(t.trim().replace(/\s+/g, " ").toLowerCase()); return (TYPES[m[1]] || m[1]) + m[2]; };
const canon = (f) => {
  const m = /^\s*([\w.]+)\s*\(([^)]*)\)\s*$/.exec(f);
  if (!m) return f.trim();
  const args = m[2].trim() ? m[2].split(",").map(canonType) : [];
  return m[1] + "(" + args.join(", ") + ")";
};
const quoted = (s) => [...s.matchAll(/'([^']+)'/g)].map((m) => canon(m[1]));
const fail = (m) => { console.log("sync-verify-allowlist: " + m); process.exit(1); };

const habits = read(HABITS);
const block = (habits.match(/-- BEGIN client_functions([\s\S]*?)-- END client_functions/) || [])[1];
if (!block) fail(HABITS + " has no BEGIN/END client_functions block");
const anonSrc = (habits.match(/anon_list text\[\] := array\[([^\]]*)\]/) || [])[1];
if (anonSrc == null) fail(HABITS + " has no anon_list");

// "grant execute on function a(x), b() to r1, authenticated;" -> [a(x), b()] when authenticated is a grantee
const grantsIn = (files) => {
  const out = [];
  for (const p of files) {
    const sql = read(p).replace(/--[^\n]*/g, "");
    for (const m of sql.matchAll(/grant\s+execute\s+on\s+function\s+([\s\S]+?)\s+to\s+([^;]+);/gi)) {
      if (!/\bauthenticated\b/i.test(m[2])) continue;
      let depth = 0, cur = "";
      for (const ch of m[1]) { if (ch === "(") depth++; if (ch === ")") depth--; if (ch === "," && depth === 0) { out.push(cur); cur = ""; } else cur += ch; }
      out.push(cur);
    }
  }
  return [...new Set(out.map(canon).filter((f) => /^public\.\w+\(/.test(f) && !/^public\.habit_/.test(f)))].sort();
};
const sqlIn = (dir) => readdirSync(join(root, dir)).filter((f) => f.endsWith(".sql")).sort().map((f) => dir + "/" + f);

const lists = {
  client: quoted(block),
  anon: quoted(anonSrc),
  other: grantsIn(sqlIn("supabase/migrations")),
  staging: grantsIn(sqlIn("supabase/staging/overlay").filter((p) => !/_down\.sql$|preflight\.sql$/.test(p))),
};
if (!lists.client.length || !lists.anon.length) fail("empty client or anon list");
// the body of the last "create or replace function public.is_member_id(p_user uuid) ... as $$<body>$$" in the files
const BODY_TAG = "$is_member_id_body$";
const bodyIn = (files) => {
  let body = null;
  for (const p of files) for (const m of read(p).matchAll(/create\s+or\s+replace\s+function\s+public\.is_member_id\s*\(\s*p_user\s+uuid\s*\)[\s\S]*?\bas\s+\$\$([\s\S]*?)\$\$/gi)) body = m[1];
  if (body == null) fail("no public.is_member_id(p_user uuid) definition in " + files[0].replace(/\/[^/]*$/, ""));
  if (body.includes(BODY_TAG)) fail("is_member_id's body contains " + BODY_TAG);
  return body;
};
const bodies = { production: bodyIn(sqlIn("supabase/migrations")), staging: bodyIn(sqlIn("supabase/staging/overlay").filter((p) => !/_down\.sql$|preflight\.sql$/.test(p))) };
const sorted = (a) => [...new Set(a)].sort();
const blocks = {
  client_functions: sorted(lists.client.concat(lists.other)),
  anon_functions: sorted(lists.anon),
  staging_functions: sorted(lists.staging),
};

const bodyLines = [`  ('production', ${BODY_TAG}${bodies.production}${BODY_TAG}),`, `  ('staging', ${BODY_TAG}${bodies.staging}${BODY_TAG})`];
const cur = read(TARGET);
// the text between the "-- BEGIN <name>" line and the "-- END <name>" line (both kept)
const re = (name) => new RegExp("(^-- BEGIN " + name + "\\n)([\\s\\S]*?)(^-- END " + name + "$)", "m");
const parsed = {};
let next = cur;
for (const [name, lines] of Object.entries(blocks)) {
  const m = re(name).exec(cur);
  if (!m) fail(TARGET + " has no '-- BEGIN " + name + "' / '-- END " + name + "' lines");
  parsed[name] = m[2].split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("--"));
  next = next.replace(re(name), (_, a, __, c) => a + lines.map((l) => l + "\n").join("") + c);
}
{
  const m = re("is_member_id_bodies").exec(cur);
  if (!m) fail(TARGET + " has no '-- BEGIN is_member_id_bodies' / '-- END is_member_id_bodies' lines");
  parsed.is_member_id_bodies = m[2];
  next = next.replace(re("is_member_id_bodies"), (_, a, __, c) => a + bodyLines.join("\n") + "\n" + c);
}
if (process.argv.includes("--json")) { console.log(JSON.stringify({ ...lists, blocks, bodies, inFile: parsed }, null, 2)); process.exit(0); }
const counts = Object.entries(blocks).map(([k, v]) => k + " " + v.length).join(", ");
if (process.argv.includes("--check")) {
  if (next !== cur) {
    const stale = Object.keys(blocks).filter((k) => JSON.stringify(parsed[k]) !== JSON.stringify(blocks[k]));
    if (parsed.is_member_id_bodies !== bodyLines.join("\n") + "\n") { stale.push("is_member_id_bodies"); console.log("  is_member_id_bodies: differ from the bodies in supabase/migrations and supabase/staging/overlay"); }
    for (const k of stale.filter((x) => blocks[x])) {
      const extra = parsed[k].filter((f) => !blocks[k].includes(f)), missing = blocks[k].filter((f) => !parsed[k].includes(f));
      console.log(`  ${k}: in the file but not in the source: ${extra.join(", ") || "none"}; in the source but not in the file: ${missing.join(", ") || "none"}`);
    }
    fail(TARGET + " allowlist is out of date (" + stale.join(", ") + "): run node tools/sync-verify-allowlist.mjs");
  }
  console.log(`verify_production.sql allowlist is up to date (${counts})`);
  process.exit(0);
}
writeFileSync(join(root, TARGET), next);
console.log(`wrote the allowlists into ${TARGET} (${counts})`);

// Turns Tony's raw production schema dump (public schema only, schema only: no data) into the committed fixture
// tests/fixtures/prod-schema.sql, which tests/migrations.test.js case (2) and the launch rehearsal restore with
// `psql -v ON_ERROR_STOP=1` on a project that already has Supabase's own roles, auth and storage. The raw dump never
// enters the repo.
//   node tools/normalize-prod-schema.mjs <raw-dump.sql> [out.sql]     (out defaults to tests/fixtures/prod-schema.sql)
// Rules, each counted and printed:
//   create-schema-public   CREATE SCHEMA public;  ->  CREATE SCHEMA IF NOT EXISTS public;
//   comment-schema-public  drops the COMMENT ON SCHEMA public statement
//   restrict-lines         drops every \restrict and \unrestrict line (pg_dump 16.10+, 17.6+)
//   supabase-roles         drops every whole statement that names a role the CI stub and a fresh project's restore
//                          don't own: supabase_admin, supabase_auth_admin, supabase_storage_admin, dashboard_user and
//                          the pgsodium roles (e.g. ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin ...)
// Refuses (exit 1, writes nothing) when the dump holds data (an INSERT or COPY statement) or creates the auth or
// storage schema: that is the wrong dump (it must be `pg_dump --schema-only --schema=public`).
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROLE = /(^|[^\w])"?(supabase_admin|supabase_auth_admin|supabase_storage_admin|dashboard_user|pgsodium_key(holder|iduser|maker))"?([^\w]|$)/;

// Splits SQL into chunks, each ending after a statement's ";" (or at a psql \ line), keeping comments and blank lines
// with the statement that follows them. Single quotes, double quotes, dollar quotes and -- comments are respected.
export function split(sql) {
  const out = [];
  let cur = "", i = 0, atStart = true;
  while (i < sql.length) {
    const c = sql[i];
    if (atStart && c === "\\" && /^\s*$/.test(cur.split("\n").pop())) {   // a psql meta line: its own chunk
      const end = sql.indexOf("\n", i); const line = sql.slice(i, end < 0 ? sql.length : end + 1);
      if (cur) out.push({ text: cur, meta: false, pre: true }); cur = "";
      out.push({ text: line, meta: true }); i += line.length; continue;
    }
    if (c === "-" && sql[i + 1] === "-") { const end = sql.indexOf("\n", i); const s = sql.slice(i, end < 0 ? sql.length : end + 1); cur += s; i += s.length; continue; }
    if (c === "'" || c === '"') { let j = i + 1; while (j < sql.length) { if (sql[j] === c) { if (sql[j + 1] === c) { j += 2; continue; } break; } j++; } cur += sql.slice(i, j + 1); i = j + 1; atStart = false; continue; }
    if (c === "$") {
      const m = sql.slice(i).match(/^\$([A-Za-z_][A-Za-z0-9_]*)?\$/);
      if (m) { const end = sql.indexOf(m[0], i + m[0].length); const j = end < 0 ? sql.length : end + m[0].length; cur += sql.slice(i, j); i = j; atStart = false; continue; }
    }
    cur += c; i++;
    if (c === ";") { out.push({ text: cur, meta: false }); cur = ""; atStart = true; continue; }
    if (!/\s/.test(c)) atStart = false;
  }
  if (cur) out.push({ text: cur, meta: false, pre: true });
  return out;
}
// the statement's code without its leading comments and blank lines
const code = (t) => t.replace(/^(\s*--[^\n]*\n|\s+)*/, "");
// the statement without comments, string literals and dollar-quoted bodies (a role named only in there doesn't count)
const bare = (t) => t.replace(/--[^\n]*/g, "").replace(/\$([A-Za-z_][A-Za-z0-9_]*)?\$[\s\S]*?\$\1\$/g, "$$$$").replace(/'(?:[^']|'')*'/g, "''");

export function normalize(raw) {
  const counts = { "create-schema-public": 0, "comment-schema-public": 0, "restrict-lines": 0, "supabase-roles": 0 };
  const refused = [];
  let out = "";
  for (const chunk of split(raw)) {
    if (chunk.meta) {
      if (/^\\(un)?restrict\b/.test(chunk.text)) { counts["restrict-lines"]++; continue; }
      out += chunk.text; continue;
    }
    const c = code(chunk.text);
    if (!c.trim()) { out += chunk.text; continue; }
    if (/^(INSERT\s+INTO|COPY)\s/i.test(c)) { refused.push("data: " + c.split("\n")[0].slice(0, 80)); continue; }
    if (/^CREATE\s+SCHEMA\s+(IF\s+NOT\s+EXISTS\s+)?"?(auth|storage)"?\s*;/i.test(c)) { refused.push("schema: " + c.split("\n")[0].slice(0, 80)); continue; }
    if (/^CREATE\s+SCHEMA\s+public\s*;/i.test(c)) { counts["create-schema-public"]++; out += chunk.text.replace(/CREATE\s+SCHEMA\s+public\s*;/i, "CREATE SCHEMA IF NOT EXISTS public;"); continue; }
    if (/^COMMENT\s+ON\s+SCHEMA\s+"?public"?\s/i.test(c)) { counts["comment-schema-public"]++; continue; }
    if (ROLE.test(bare(c))) { counts["supabase-roles"]++; continue; }
    out += chunk.text;
  }
  return { out, counts, refused };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [input, outPath = join(dirname(fileURLToPath(import.meta.url)), "..", "tests/fixtures/prod-schema.sql")] = process.argv.slice(2);
  if (!input) { console.log("usage: node tools/normalize-prod-schema.mjs <raw-dump.sql> [out.sql]"); process.exit(2); }
  const { out, counts, refused } = normalize(readFileSync(input, "utf8"));
  for (const [rule, n] of Object.entries(counts)) console.log(`${rule}: ${n}`);
  if (refused.length) {
    refused.forEach((r) => console.log("REFUSED " + r));
    console.log("Refused: the dump holds data or the auth/storage schema. Make it with pg_dump --schema-only --schema=public. Nothing written.");
    process.exit(1);
  }
  writeFileSync(outPath, out);
  console.log(`wrote ${outPath} (${out.length} bytes)`);
}

// tools/normalize-prod-schema.mjs on a synthetic raw dump (tests/fixtures/normalize/raw-dump.sql, written like
// pg_dump 17 output, with every rule's case and traps inside a function body and a string default), plus the
// refusals (data, auth/storage schemas) through the command line: exit 1 and nothing written.
// Run: node tests/normalize-prod-schema.test.js (no database needed)
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { pathToFileURL } = require("url");

const ROOT = path.join(__dirname, "..");
const TOOL = path.join(ROOT, "tools/normalize-prod-schema.mjs");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else fail++; console.log((c ? "  ok   " : "  FAIL ") + m); };

(async () => {
  const { normalize, split } = await import(pathToFileURL(TOOL).href);
  const raw = fs.readFileSync(path.join(ROOT, "tests/fixtures/normalize/raw-dump.sql"), "utf8");
  const { out, counts, refused } = normalize(raw);

  ok(!refused.length, "the synthetic dump is accepted (INSERT, COPY and CREATE SCHEMA auth inside a function body and a string don't count)" + (refused.length ? " (" + refused.join("; ") + ")" : ""));
  ok(counts["create-schema-public"] === 1 && /^CREATE SCHEMA IF NOT EXISTS public;$/m.test(out) && !/^CREATE SCHEMA public;/m.test(out), "CREATE SCHEMA public; becomes CREATE SCHEMA IF NOT EXISTS public; (count 1)");
  ok(counts["comment-schema-public"] === 1 && !/COMMENT ON SCHEMA public/.test(out), "COMMENT ON SCHEMA public is dropped (count 1)");
  ok(counts["restrict-lines"] === 2 && !/^\\(un)?restrict/m.test(out), "the \\restrict and \\unrestrict lines are dropped (count 2)");
  ok(counts["supabase-roles"] === 9, `every statement naming a Supabase-only role is dropped (count ${counts["supabase-roles"]}, want 9: supabase_admin x3, dashboard_user, supabase_auth_admin, supabase_storage_admin, three pgsodium roles)`);
  const outsideBodies = out.replace(/\$\$[\s\S]*?\$\$/g, "").replace(/'(?:[^']|'')*'/g, "''");
  ok(!/supabase_admin|supabase_auth_admin|supabase_storage_admin|dashboard_user|pgsodium_key/.test(outsideBodies), "no statement outside function bodies and strings names any of those roles");
  ok(/ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES\n\s*TO anon;/.test(raw) && !/GRANT ALL ON SEQUENCES\s+TO anon;/.test(out), "a statement split over two lines is dropped whole");
  ok(/ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon;/.test(out), "a default-privileges statement for postgres is kept");
  ok(/GRANT USAGE ON SCHEMA public TO anon;/.test(out) && /GRANT ALL ON TABLE public\.profiles TO service_role;/.test(out), "grants to anon, authenticated and service_role are kept");
  ok(/insert into public\.audit_note \(note\) values \('it''s; fine'\);\n  delete from auth\.users where id = auth\.uid\(\);\nend;\n\$\$;/.test(out), "a function body with semicolons, quotes and trap words is kept whole");
  ok(/note text DEFAULT 'COPY; INSERT INTO; "supabase_admin"'::text/.test(out), "a table whose string default holds trap words is kept whole");
  ok(/CREATE POLICY "Users can read their own profile"/.test(out) && /ALTER TABLE public\.profiles ENABLE ROW LEVEL SECURITY;/.test(out), "policies and RLS statements are kept");
  ok(/SELECT pg_catalog\.set_config\('search_path', '', false\);/.test(out) && /-- PostgreSQL database dump complete/.test(out), "the dump header, settings and trailer are kept");
  ok(normalize(out).out === out && Object.values(normalize(out).counts).every((n) => n === 0), "normalising the output again changes nothing (every count 0)");
  ok(split("select 1; select $a$ ; $a$; select ';'; -- ; \nselect 2;").filter((c) => !c.meta && c.text.trim()).length === 4, "the splitter respects dollar quotes, strings and comments");

  // the command line: counts printed per rule, the file written
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "normalize-"));
  const outFile = path.join(tmp, "prod-schema.sql");
  const run = (input, dest = outFile) => { fs.writeFileSync(path.join(tmp, "in.sql"), input); return spawnSync(process.execPath, [TOOL, path.join(tmp, "in.sql"), dest], { encoding: "utf8" }); };
  const r = run(raw);
  ok(r.status === 0 && fs.readFileSync(outFile, "utf8") === out, "the command line writes the normalised file (exit 0)");
  ok(/create-schema-public: 1/.test(r.stdout) && /comment-schema-public: 1/.test(r.stdout) && /restrict-lines: 2/.test(r.stdout) && /supabase-roles: 9/.test(r.stdout), "it prints a count per rule");
  const refusals = [
    ["an INSERT statement", raw + "\nINSERT INTO public.profiles (user_id) VALUES ('00000000-0000-0000-0000-000000000001');\n"],
    ["a COPY statement", raw + "\nCOPY public.profiles (user_id, display_name) FROM stdin;\n\\.\n"],
    ["CREATE SCHEMA auth", raw + "\nCREATE SCHEMA auth;\n"],
    ["CREATE SCHEMA storage", raw + "\nCREATE SCHEMA IF NOT EXISTS storage;\n"],
  ];
  for (const [name, input] of refusals) {
    const dest = path.join(tmp, "refused.sql");
    const x = run(input, dest);
    ok(x.status === 1 && !fs.existsSync(dest) && /REFUSED/.test(x.stdout), `it refuses ${name}: exit 1, nothing written`);
  }
  ok(spawnSync(process.execPath, [TOOL], { encoding: "utf8" }).status === 2, "without an input file it prints the usage (exit 2)");
  fs.rmSync(tmp, { recursive: true, force: true });

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail || !pass ? 1 : 0);
})().catch((e) => { console.log("FAIL " + (e.stack || e)); process.exit(1); });

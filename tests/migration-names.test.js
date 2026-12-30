// The production migration folder's rules (no database needed):
//   - every file in supabase/migrations is named ^[0-9]{14}_[a-z0-9_]+\.sql$ (and nothing else is in the folder but
//     README.md); the 14-digit prefixes (Supabase's version numbers) are unique, and a duplicate names both files;
//   - the sorted file list equals the manifest table in supabase/migrations/README.md (version, file, owner part);
//   - no migration calls cron.schedule (schedulers live in supabase/ops, never in migrations);
//   - every migration after the consent migration that creates a table in the consent health-table list (the one
//     constant, bm_private.health_tables() in the consent migration) ends with the guarded attach block;
//   - tests/fixtures/prod-schema.sql, once committed, has no ^CREATE SCHEMA public;, COMMENT ON SCHEMA public or
//     \restrict / \unrestrict line (until then this check is PENDING, listed by name, not a pass).
// Run: node tests/migration-names.test.js
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const DIR = path.join(ROOT, "supabase/migrations");
let pass = 0, fail = 0; const pending = [];
const ok = (c, m) => { if (c) pass++; else fail++; console.log((c ? "  ok   " : "  FAIL ") + m); };
const read = (f) => fs.readFileSync(path.join(DIR, f), "utf8");

const all = fs.readdirSync(DIR).sort();
const files = all.filter((f) => f.endsWith(".sql"));
const others = all.filter((f) => !f.endsWith(".sql") && f !== "README.md");
ok(!others.length, "supabase/migrations holds only .sql files and README.md" + (others.length ? " (also: " + others.join(", ") + ")" : ""));
const NAME = /^[0-9]{14}_[a-z0-9_]+\.sql$/;
const badNames = files.filter((f) => !NAME.test(f));
ok(files.length > 0 && !badNames.length, `every migration name matches ^[0-9]{14}_[a-z0-9_]+\\.sql$ (${files.length} files)` + (badNames.length ? " (not: " + badNames.join(", ") + ")" : ""));

const byPrefix = new Map();
for (const f of files) { const p = f.slice(0, 14); byPrefix.set(p, [...(byPrefix.get(p) || []), f]); }
const dups = [...byPrefix].filter(([, fs]) => fs.length > 1);
ok(!dups.length, "the 14-digit version prefixes are unique" + dups.map(([p, fs]) => ` (duplicate ${p}: ${fs.join(" and ")})`).join(""));

// the manifest table in the README: | version | file | owner part | purpose |
const readme = fs.readFileSync(path.join(DIR, "README.md"), "utf8");
const table = readme.split("\n").filter((l) => /^\|\s*\d{14}\s*\|/.test(l)).map((l) => l.split("|").slice(1, -1).map((c) => c.trim()));
ok(table.length > 0 && table.every((r) => r.length >= 4), `the README manifest table has ${table.length} rows of version, file, owner part and purpose`);
const listed = table.map((r) => r[1]);
ok(JSON.stringify(listed) === JSON.stringify(files), "the sorted file list equals the README table, in order" + (JSON.stringify(listed) === JSON.stringify(files) ? "" :
  ` (missing from README: ${files.filter((f) => !listed.includes(f)).join(", ") || "none"}; listed but absent: ${listed.filter((f) => !files.includes(f)).join(", ") || "none"}; order README: ${listed.join(", ")})`));
const badVer = table.filter((r) => r[0] !== r[1].slice(0, 14)).map((r) => r[1]);
ok(!badVer.length, "each README row's version is its file's 14-digit prefix" + (badVer.length ? " (not: " + badVer.join(", ") + ")" : ""));
const noOwner = table.filter((r) => !r[2] || !r[3]).map((r) => r[1]);
ok(!noOwner.length, "each README row names an owner part and a purpose" + (noOwner.length ? " (missing: " + noOwner.join(", ") + ")" : ""));

const cron = files.filter((f) => /cron\s*\.\s*schedule/i.test(read(f)));
ok(!cron.length, "no migration contains cron.schedule" + (cron.length ? " (found in: " + cron.join(", ") + ")" : ""));

// consent: the health-table list, and the guarded attach block at the end of every later file creating one of them
const CONSENT = files.find((f) => /_consent\.sql$/.test(f));
ok(!!CONSENT, "the consent migration is in the folder (" + CONSENT + ")");
const listSrc = CONSENT ? (read(CONSENT).match(/function bm_private\.health_tables\(\)[\s\S]*?array\[([^\]]*)\]/) || [, ""])[1] : "";
const HEALTH = [...listSrc.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
ok(HEALTH.length >= 7 && ["saved_results", "weight_log", "habits", "profiles"].every((t) => HEALTH.includes(t)), `read the consent health-table list from bm_private.health_tables() (${HEALTH.join(", ")})`);
const GUARDED = "do $$ begin if to_regprocedure('bm_private.attach_health_consent()') is not null then perform bm_private.attach_health_consent(); end if; end $$;";
const lastStatement = (sql) => sql.replace(/--[^\n]*/g, "").trim().replace(/\s+/g, " ");
const creators = files.filter((f) => CONSENT && f > CONSENT).map((f) => [f, HEALTH.filter((t) => new RegExp(`create\\s+table\\s+(if\\s+not\\s+exists\\s+)?(public\\.)?"?${t}"?[\\s(]`, "i").test(read(f)))]).filter(([, ts]) => ts.length);
const unguarded = creators.filter(([f]) => !lastStatement(read(f)).endsWith(GUARDED)).map(([f, ts]) => `${f} (${ts.join(", ")})`);
ok(creators.length > 0 && !unguarded.length, `every later migration creating a health table ends with the guarded attach block (${creators.map(([f, ts]) => f.slice(0, 14) + ": " + ts.join("/")).join("; ")})` + (unguarded.length ? " (does not: " + unguarded.join("; ") + ")" : ""));

// the normalised production schema snapshot, once Tony's dump is committed
const FIX = path.join(ROOT, "tests/fixtures/prod-schema.sql");
if (fs.existsSync(FIX)) {
  const text = fs.readFileSync(FIX, "utf8");
  const found = [[/^CREATE SCHEMA public;/m, "CREATE SCHEMA public;"], [/^COMMENT ON SCHEMA public/m, "COMMENT ON SCHEMA public"], [/^\\(un)?restrict\b/m, "\\restrict / \\unrestrict"]].filter(([re]) => re.test(text)).map(([, n]) => n);
  ok(!found.length, "tests/fixtures/prod-schema.sql has no ^CREATE SCHEMA public;, COMMENT ON SCHEMA public or \\restrict line" + (found.length ? " (found: " + found.join(", ") + "; run tools/normalize-prod-schema.mjs)" : ""));
} else {
  pending.push("prod-schema.sql lint");
  console.log("  PENDING tests/fixtures/prod-schema.sql is not committed yet (Tony's S17 dump): its lint did NOT run");
}

console.log(`\n${pass} passed, ${fail} failed` + (pending.length ? `, ${pending.length} pending (not passes): ${pending.join("; ")}` : ""));
process.exit(fail || !pass ? 1 : 0);

// Health-data consent in a real database (supabase/migrations/20261220000200_consent.sql): the health_consents table
// and its rules, the consent trigger on every health table (direct writes and security definer RPCs), the
// exemptions (service_role, no JWT), photos needing photo consent too, retries, cross-account writes and account
// deletion. On throwaway LOCAL Postgres databases built as BOTH shapes (tests/lib/schema-shapes.js): production
// (stub + supabase/migrations) and staging (stub + mark + the --list files). Never a Supabase project.
// Run: node tests/consent/db.test.js (skips when there's no local Postgres; with CI, REQUIRE_PG or REQUIRE_DB set, a
// missing Postgres fails with "FAIL: Postgres required"). Database names end with this process's pid.
"use strict";
const { execFileSync } = require("child_process");
const shapes = require("../lib/schema-shapes.js");
const { read } = shapes;
const asPg = (args, input) => { const cmd = process.getuid && process.getuid() === 0 ? ["su", ["postgres", "-c", args.map((a) => `'${a.replace(/'/g, "'\\''")}'`).join(" ")]] : [args[0], args.slice(1)]; return execFileSync(cmd[0], cmd[1], { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }); };
try { asPg(["psql", "-tAc", "select 1"]); } catch (e) { if (process.env.CI || process.env.REQUIRE_PG || process.env.REQUIRE_DB) { console.log("FAIL: Postgres required"); process.exit(1); } console.log("SKIP: no local Postgres"); process.exit(0); }

let pass = 0, fail = 0; const report = (ok, m) => { if (ok) pass++; else fail++; console.log((ok ? "  ok   " : "  FAIL ") + m); };
const psql = (db, sql) => asPg(["psql", "-q", "-X", "-tA", "-F", "|", "-v", "ON_ERROR_STOP=1", db], sql);
const q1 = (db, sql) => asPg(["psql", "-tAX", db, "-c", sql]).trim();
const MIG = "supabase/migrations/20261220000200_consent.sql";
const HEALTH = ["saved_results", "weight_log", "body_measurements", "progress_photo_sessions", "progress_photos", "habits", "profiles"];
// the health tables carrying the trigger, and those that exist, in this database
const ATTACHED = "select coalesce(string_agg(c.relname::text, ',' order by c.relname collate \"C\"), '') from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and t.tgname = 'bm_10_health_consent'";
const PRESENT = "select coalesce(string_agg(t, ',' order by t collate \"C\"), '') from unnest(array[" + HEALTH.map((t) => "'" + t + "'").join(",") + "]) t where to_regclass('public.' || t) is not null";
const SHAPES = [
  ["production", () => shapes.production() + "\ninsert into bm_private.environment values (true, 'production');", "bm_consent_" + process.pid],
  ["staging", () => shapes.staging(), "bm_consent_staging_" + process.pid],
];
// the C9 guarded attach block, word for word
const ATTACH_BLOCK = "do $$ begin if to_regprocedure('bm_private.attach_health_consent()') is not null then perform bm_private.attach_health_consent(); end if; end $$;";

report(shapes.migrationFiles().includes(MIG), "the consent migration is in supabase/migrations (production shape)");
report(shapes.stagingFiles().includes(MIG), "and in the staging build's parts list (setup-all.sql)");
report(read("supabase/staging/setup-all.sql").includes(read(MIG).trim()), "setup-all.sql contains the consent migration, as generated");
report(read("supabase/migrations/README.md").includes("| 20261220000200 | 20261220000200_consent.sql | X6 |"), "the migrations README lists it (manifest order)");
report(read(MIG).trim().endsWith(ATTACH_BLOCK), "the migration ends with the guarded attach call");
{ // every production migration after the consent one that creates a health table ends with the guarded attach block
  const later = shapes.migrationFiles().filter((f) => f > MIG);
  const creators = later.filter((f) => HEALTH.some((t) => new RegExp("create table (if not exists )?public\\." + t + "\\s*\\(", "i").test(read(f))));
  const bad = creators.filter((f) => !read(f).trim().endsWith(ATTACH_BLOCK));
  report(creators.some((f) => /_habits\.sql$/.test(f)) && creators.some((f) => /_progress_photos_measurements\.sql$/.test(f)) && !bad.length,
    "every later migration that creates a health table ends with the guarded attach block (" + creators.map((f) => f.replace(/^.*\//, "")).join(", ") + (bad.length ? "; missing: " + bad.join(", ") : "") + ")");
}
report(!/cron\.schedule|^\s*(begin|commit)\s*;/im.test(read(MIG)), "the migration schedules nothing and leaves the transaction to the runner");
report(!/current_user|session_user/i.test(read(MIG).replace(/--.*$/gm, "")), "the exemption never looks at current_user or session_user");
{ // the one list equals the inventory's 'health: yes' database tables (docs/data-inventory.md)
  const inv = require("../lib/data-inventory.js").parse(require("path").join(shapes.root, "docs", "data-inventory.md"))
    .filter((r) => r.health === "yes" && /^public\./.test(r.table_or_place)).map((r) => r.table_or_place.replace(/^public\.(\w+).*$/s, "$1")).sort();
  const list = (/array\[([^\]]*)\]::text\[\]/.exec(read(MIG)) || [])[1] || "";
  const inMig = list.split(",").map((x) => x.trim().replace(/'/g, "")).sort();
  report(inv.join(",") === HEALTH.slice().sort().join(",") && inMig.join(",") === inv.join(","),
    "the migration's health-table list equals the data inventory's 'health: yes' tables (" + inMig.join(", ") + ")");
}
{ // the profiles columns the trigger gates equal the inventory's 'Weight goal' row (its public.profiles columns)
  const row = require("../lib/data-inventory.js").parse(require("path").join(shapes.root, "docs", "data-inventory.md")).find((r) => r.item === "Weight goal");
  const inv = row ? row.table_or_place.replace(/^public\.profiles:\s*/, "").split(",").map((x) => x.trim()).sort() : [];
  const cols = (((/goal_cols constant text\[\] := array\[([^\]]*)\]/.exec(read(MIG)) || [])[1]) || "").split(",").map((x) => x.trim().replace(/'/g, "")).sort();
  report(inv.length >= 6 && cols.join(",") === inv.join(","), "the profiles columns the trigger gates equal the inventory's Weight goal row (" + cols.join(", ") + ")");
}
const overlay = shapes.stagingFiles().filter((f) => f.startsWith("supabase/staging/overlay/"));
const lastOverlay = overlay.length ? read(overlay[overlay.length - 1]).replace(/\s*commit;\s*$/i, "").trim() : "";
report(overlay.length > 0 && lastOverlay.endsWith(ATTACH_BLOCK), "the last staging overlay file ends with the guarded attach call (" + (overlay[overlay.length - 1] || "none") + ")");

for (const [name, build, DB] of SHAPES) {
  console.log(name + " shape (" + DB + ")");
  try { asPg(["dropdb", "--if-exists", DB]); } catch (e) {}
  try {
    asPg(["createdb", DB]);
    psql(DB, build());
    const present = q1(DB, PRESENT), attached = q1(DB, ATTACHED);
    report(present.length > 0 && attached === present, name + ": the consent trigger is on every existing health table (" + attached + ")");
    // both shapes now have all seven: production gets habits from 20261220000600_habits.sql (its last block attaches)
    if (name === "staging") {   // the consent trigger lets a non-member's row on a 'members only' table through to row-level security, so no security definer function may write one
      const gatedT = q1(DB, "select coalesce(string_agg(c.relname::text, ',' order by c.relname::text collate \"C\"), '') from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and p.polname = 'members only' and not p.polpermissive");
      const writers = gatedT ? q1(DB, "select coalesce(string_agg(distinct p.proname || ' -> ' || t, ', '), '') from pg_proc p join pg_namespace n on n.oid = p.pronamespace, unnest(string_to_array('" + gatedT + "', ',')) t where n.nspname = 'public' and p.prosecdef and p.prosrc ~* ('(insert\\s+into|update)\\s+(only\\s+)?(\"?public\"?\\.)?\"?' || t || '\"?([^a-z0-9_]|$)')") : "";
      report(gatedT.split(",").includes("weight_log") && writers === "", name + ": no security definer function in public inserts into or updates a table with the restrictive 'members only' policy (" + gatedT + ")" + (writers ? "; writes: " + writers : ""));
    }
    report(attached === HEALTH.slice().sort().join(","), name + ": the " + name + " build has all seven health tables, every one with the trigger (habits and the photo tables included)");
    psql(DB, read(MIG) + "\n" + read(MIG));
    report(q1(DB, ATTACHED) === present && q1(DB, "select count(*) from pg_trigger where tgname = 'bm_10_health_consent'") === String(present.split(",").length),
      name + ": the migration runs twice more safely, still one trigger per table");
    const out = psql(DB, read("tests/lib/consent-helper.sql") + read("tests/consent/db.test.sql") + "\nselect 'R|' || (case when ok then 't' else 'f' end) || '|' || msg from t_results order by n;");
    const rows = out.trim().split("\n").filter((l) => l.startsWith("R|"));
    rows.forEach((l) => report(l.slice(2, 3) === "t", name + ": " + l.slice(4)));
    report(rows.length === 121, name + ": every check in db.test.sql ran (" + rows.length + ")");   // both shapes have the real habits table now
  } catch (e) { report(false, name + ": error: " + String(e.stderr || e.message).slice(0, 800)); }
  finally { try { asPg(["dropdb", "--if-exists", DB]); } catch (e) {} }
}
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

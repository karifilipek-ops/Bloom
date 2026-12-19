// The two schema shapes every DB test harness builds (no harness hard-codes staging file names):
//   production(): tests/habits/supabase-stub.sql, then supabase/migrations/*.sql sorted.
//   staging():    tests/habits/supabase-stub.sql, then tests/lib/mark-staging.sql, then the files printed by
//                 `node tools/build-staging-setup.mjs --list` (the same files setup-all.sql holds, after its guard).
// stagingFiles() is that list; upgrade-path cases cut it at the part they test (partIndex) to load data in between.
"use strict";
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..", "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
let cached;
const stagingFiles = () => cached || (cached = JSON.parse(execFileSync(process.execPath, [path.join(root, "tools/build-staging-setup.mjs"), "--list"], { encoding: "utf8" })));
const migrationFiles = () => fs.readdirSync(path.join(root, "supabase/migrations")).filter((f) => f.endsWith(".sql")).sort().map((f) => "supabase/migrations/" + f);
const join = (files) => files.map(read).join("\n");
const STUB = () => read("tests/habits/supabase-stub.sql");
const MARK = () => read("tests/lib/mark-staging.sql");

module.exports = {
  root, read, stagingFiles, migrationFiles, join,
  stub: STUB, markStaging: MARK,
  production: () => STUB() + join(migrationFiles()),
  staging: () => STUB() + MARK() + join(stagingFiles()),
  // index of the first --list part whose path matches re (throws if none), e.g. partIndex(/_xp\.sql$/)
  partIndex: (re) => { const i = stagingFiles().findIndex((f) => re.test(f)); if (i < 0) throw new Error("no --list part matches " + re); return i; },
};

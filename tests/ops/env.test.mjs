// api/_lib/env.mjs projectConfig(): one place for the project URL and keys (SUPABASE_* first, then the legacy
// HABITS_SUPABASE_* and PHOTOS_SUPABASE_* names), with error 'config' when two names for one value disagree.
//   node tests/ops/env.test.mjs
import { projectConfig } from "../../api/_lib/env.mjs";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok   " + m); } else { fail++; console.log("  FAIL " + m); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

ok(projectConfig({ SUPABASE_JWT_SECRET: "jwt-secret" }).jwtSecret === "jwt-secret", "SUPABASE_JWT_SECRET is read as jwtSecret (P7: local token check after a timed-out deletion)");
ok(same(projectConfig({}), { url: "", publishable: "", secret: "", jwtSecret: "", error: null, conflicts: [] }), "nothing set: empty values, no error");
ok(same(projectConfig({ SUPABASE_URL: "https://a.supabase.co/", SUPABASE_PUBLISHABLE_KEY: "pk", SUPABASE_SECRET_KEY: "sk" }),
  { url: "https://a.supabase.co", publishable: "pk", secret: "sk", jwtSecret: "", error: null, conflicts: [] }), "SUPABASE_* names are read (trailing slash trimmed)");
ok(same(projectConfig({ HABITS_SUPABASE_URL: "https://h.supabase.co", HABITS_SUPABASE_PUBLISHABLE_KEY: "hp", HABITS_SUPABASE_SECRET_KEY: "hs" }),
  { url: "https://h.supabase.co", publishable: "hp", secret: "hs", jwtSecret: "", error: null, conflicts: [] }), "falls back to HABITS_SUPABASE_*");
ok(same(projectConfig({ PHOTOS_SUPABASE_URL: "https://p.supabase.co", PHOTOS_SUPABASE_PUBLISHABLE_KEY: "pp", PHOTOS_SUPABASE_SECRET_KEY: "ps" }),
  { url: "https://p.supabase.co", publishable: "pp", secret: "ps", jwtSecret: "", error: null, conflicts: [] }), "then to PHOTOS_SUPABASE_*");
ok(projectConfig({ SUPABASE_SECRET_KEY: "a", HABITS_SUPABASE_SECRET_KEY: "b" }).secret === "a", "SUPABASE_* wins over HABITS_SUPABASE_*");
ok(projectConfig({ HABITS_SUPABASE_URL: "https://h.supabase.co", PHOTOS_SUPABASE_URL: "https://p.supabase.co" }).url === "https://h.supabase.co", "HABITS_SUPABASE_* wins over PHOTOS_SUPABASE_*");
ok(projectConfig({ SUPABASE_URL: "https://a.supabase.co", HABITS_SUPABASE_URL: "https://a.supabase.co/" }).error === null, "the same value under two names (modulo a trailing slash) is not an error");
ok(projectConfig({ SUPABASE_SECRET_KEY: "a", HABITS_SUPABASE_SECRET_KEY: "b" }).error === "config", "two names for the secret key with different values: error 'config'");
ok(projectConfig({ SUPABASE_URL: "https://a.supabase.co", PHOTOS_SUPABASE_URL: "https://b.supabase.co" }).error === "config", "two different URLs (SUPABASE_URL vs PHOTOS_SUPABASE_URL): error 'config'");
ok(projectConfig({ HABITS_SUPABASE_PUBLISHABLE_KEY: "x", PHOTOS_SUPABASE_PUBLISHABLE_KEY: "y" }).error === "config", "two legacy names that disagree: error 'config'");
ok(projectConfig({ SUPABASE_SECRET_KEY: "", HABITS_SUPABASE_SECRET_KEY: "b" }).secret === "b" && projectConfig({ SUPABASE_SECRET_KEY: "", HABITS_SUPABASE_SECRET_KEY: "b" }).error === null, "an empty name counts as unset");
{
  const saved = { ...process.env };
  process.env.SUPABASE_URL = "https://env.supabase.co"; delete process.env.HABITS_SUPABASE_URL; delete process.env.PHOTOS_SUPABASE_URL;
  ok(projectConfig().url === "https://env.supabase.co", "reads process.env by default");
  for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
  Object.assign(process.env, saved);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

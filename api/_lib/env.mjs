// The Supabase project this deployment talks to, read in ONE place. Server code never reads these env vars itself.
//   SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY   the names to set (Preview: staging; Production: production)
//   HABITS_SUPABASE_*, PHOTOS_SUPABASE_*                          older names, read only when the shared name is unset
//   SUPABASE_JWT_SECRET                                           the project's JWT secret (HS256 tokens), used only to check a
//                                                                 token locally when Supabase Auth refuses it (api/_lib/jwt.mjs)
// If two names for the same value are set to different values, the configuration is refused (error 'config'), so a
// deployment can never mix two projects. Values are never logged or returned; conflicts are reported by name.
// PHOTOS_LIVE ('1'): only then do account deletion, the photo wipe and the sweep touch Storage.
const NAMES = {
  url: ["SUPABASE_URL", "HABITS_SUPABASE_URL", "PHOTOS_SUPABASE_URL"],
  publishable: ["SUPABASE_PUBLISHABLE_KEY", "HABITS_SUPABASE_PUBLISHABLE_KEY", "PHOTOS_SUPABASE_PUBLISHABLE_KEY"],
  secret: ["SUPABASE_SECRET_KEY", "HABITS_SUPABASE_SECRET_KEY", "PHOTOS_SUPABASE_SECRET_KEY"],
  jwtSecret: ["SUPABASE_JWT_SECRET"],
};

export function projectConfig(env = process.env) {
  const out = { url: "", publishable: "", secret: "", jwtSecret: "", error: null, conflicts: [] };
  for (const [k, names] of Object.entries(NAMES)) {
    const set = names.filter((n) => String(env[n] || "").trim());
    const norm = (n) => { const v = String(env[n]).trim(); return k === "url" ? v.replace(/\/+$/, "") : v; };
    if (new Set(set.map(norm)).size > 1) { out.error = "config"; out.conflicts.push(set.join(" / ")); }
    out[k] = set.length ? norm(set[0]) : "";
  }
  return out;
}

export function photosLive(env = process.env) { return env.PHOTOS_LIVE === "1"; }

export const PROJECT_ENV_NAMES = NAMES;

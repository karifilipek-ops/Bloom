// Server-side project credentials, read in one place for every function (habits, photos, ops, health).
//
//   projectConfig() -> { url, publishable, secret, error }
//
// Names, in order of preference (the first one that is set wins):
//   url          SUPABASE_URL              HABITS_SUPABASE_URL              PHOTOS_SUPABASE_URL
//   publishable  SUPABASE_PUBLISHABLE_KEY  HABITS_SUPABASE_PUBLISHABLE_KEY  PHOTOS_SUPABASE_PUBLISHABLE_KEY
//   secret       SUPABASE_SECRET_KEY       HABITS_SUPABASE_SECRET_KEY       PHOTOS_SUPABASE_SECRET_KEY
// Production sets only the SUPABASE_* names. The area names are legacy aliases that keep older settings working.
// If two names for the same value are set to DIFFERENT values, error is 'config' (the health endpoint reports it)
// and the first value is still returned. Values are never logged or returned to a browser by this module.

const NAMES = {
  url: ["SUPABASE_URL", "HABITS_SUPABASE_URL", "PHOTOS_SUPABASE_URL"],
  publishable: ["SUPABASE_PUBLISHABLE_KEY", "HABITS_SUPABASE_PUBLISHABLE_KEY", "PHOTOS_SUPABASE_PUBLISHABLE_KEY"],
  secret: ["SUPABASE_SECRET_KEY", "HABITS_SUPABASE_SECRET_KEY", "PHOTOS_SUPABASE_SECRET_KEY"]
};

export function projectConfig(env = process.env) {
  const out = { url: "", publishable: "", secret: "", error: null };
  for (const [key, names] of Object.entries(NAMES)) {
    let norm = (v) => String(v).trim();
    if (key === "url") norm = (v) => String(v).trim().replace(/\/+$/, "");
    const set = names.map((n) => env[n]).filter((v) => v !== undefined && v !== null && String(v).trim() !== "").map(norm);
    out[key] = set[0] || "";
    if (set.some((v) => v !== set[0])) out.error = "config";
  }
  return out;
}

export const PROJECT_ENV_NAMES = NAMES;

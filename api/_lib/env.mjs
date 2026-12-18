// Project credentials for server code: the ONE place that reads the Supabase settings from the environment.
//   projectConfig() -> { url, publishable, secret, error, conflicts }
// It reads the shared names first (SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY), then the legacy
// HABITS_SUPABASE_* names, then PHOTOS_SUPABASE_*. When two names for the same value are both set and differ, the
// result carries error: "config" and the names involved (never the values), and callers treat it as not configured.
const NAMES = {
  url: ["SUPABASE_URL", "HABITS_SUPABASE_URL", "PHOTOS_SUPABASE_URL"],
  publishable: ["SUPABASE_PUBLISHABLE_KEY", "HABITS_SUPABASE_PUBLISHABLE_KEY", "PHOTOS_SUPABASE_PUBLISHABLE_KEY"],
  secret: ["SUPABASE_SECRET_KEY", "HABITS_SUPABASE_SECRET_KEY", "PHOTOS_SUPABASE_SECRET_KEY"]
};

export function projectConfig(env = process.env) {
  const out = { url: "", publishable: "", secret: "", error: null, conflicts: [] };
  for (const [field, names] of Object.entries(NAMES)) {
    const set = names.map((n) => [n, String(env[n] || "").trim()]).filter(([, v]) => v);
    const norm = (v) => (field === "url" ? v.replace(/\/+$/, "") : v);
    const first = set.length ? norm(set[0][1]) : "";
    if (set.some(([, v]) => norm(v) !== first)) { out.error = "config"; out.conflicts.push(...set.map(([n]) => n)); }
    out[field] = first;
  }
  return out;
}

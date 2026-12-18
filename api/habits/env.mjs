// GET /api/habits/env: the public, per-environment settings the Habits page needs, as a tiny script
// (<script src="/api/habits/env"> runs before layout.js so the account system starts on the staging project).
// Only public values: the staging Supabase URL and publishable key, and the Web Push public key.
// On the live site, or on any host not listed in HABITS_ALLOWED_HOSTS, Habits is reported as off.
import { cfg, hostAllowed, missing } from "../_lib/habits.mjs";

function script(obj) {
  return new Response("window.BM_HABITS_ENV = " + JSON.stringify(obj).replace(/</g, "\\u003c") + ";\n", {
    status: 200,
    headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-store, private", "x-robots-tag": "noindex", "x-content-type-options": "nosniff" }
  });
}

export function GET(request) {
  const c = cfg();
  if (!hostAllowed(request, c)) return script({ enabled: false, reason: "host" });
  const need = missing(c, ["url", "publishable"]);
  if (need.length) return script({ enabled: false, reason: "config", missing: need });
  return script({
    enabled: true,
    supabaseUrl: c.url,
    supabaseKey: c.publishable,
    vapidPublicKey: c.vapidPublic || null,            // null = reminders can't be set up yet (page says so)
    pushReady: !missing(c, ["secret", "vapidPublic", "vapidPrivate", "vapidSubject"]).length,
    // members beta: set HABITS_MEMBERS_RULE=required once the staging gate (supabase/staging/overlay) is on this project. From then on the
    // site never falls back to "member" when the membership check is missing: it shows "couldn't check" instead.
    membersRule: process.env.HABITS_MEMBERS_RULE === "required"
  });
}

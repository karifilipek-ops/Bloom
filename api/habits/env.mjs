// GET /api/habits/env: the public, per-environment settings the Habits page needs, as a tiny script
// (<script src="/api/habits/env"> runs before layout.js so the account system knows which project to use).
//   HABITS_MODE=off      404 (the page then says Habits isn't available).
//   HABITS_MODE=staging  on the hosts in HABITS_ALLOWED_HOSTS: the staging project's URL and publishable key and the
//                        Web Push public key; on any other host (the public hosts included) Habits is reported as off.
//   HABITS_MODE=live     on bodymath.io and www.bodymath.io: {enabled, live, vapidPublicKey, pushReady}, never a URL or
//                        key (the page uses the site's production client). enabled only says the server side is
//                        configured; whether Habits is open comes from the database (habit_status / habit_me).
import { cfg, hostAllowed, missing, json } from "../_lib/habits.mjs";

function script(obj) {
  return new Response("window.BM_HABITS_ENV = " + JSON.stringify(obj).replace(/</g, "\\u003c") + ";\n", {
    status: 200,
    headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-store, private", "x-robots-tag": "noindex", "x-content-type-options": "nosniff" }
  });
}

export function GET(request) {
  const c = cfg();
  if (c.mode === "off") return json(404, { error: "Not found." });
  if (!hostAllowed(request, c)) return script({ enabled: false, reason: "host" });
  const need = missing(c, ["url", "publishable"]);
  if (need.length) return script({ enabled: false, reason: "config", missing: need });
  const vapidPublicKey = c.vapidPublic || null;            // null = reminders can't be set up yet (page says so)
  const pushReady = c.pushEnabled && !missing(c, ["secret", "vapidPublic", "vapidPrivate", "vapidSubject"]).length;
  if (c.mode === "live") return script({ enabled: true, live: true, vapidPublicKey, pushReady });
  return script({
    enabled: true,
    supabaseUrl: c.url,
    supabaseKey: c.publishable,
    vapidPublicKey,
    pushReady,
    // members beta: set HABITS_MEMBERS_RULE=required once the staging gate (supabase/staging/overlay) is on this project. From then on the
    // site never falls back to "member" when the membership check is missing: it shows "couldn't check" instead.
    membersRule: process.env.HABITS_MEMBERS_RULE === "required"
  });
}

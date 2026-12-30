// POST /api/habits/device: connect, turn off or forget this installation's push subscription.
//   {action: "register", installation_id, subscription: {endpoint, keys: {p256dh, auth}}, label}
//   {action: "off", installation_id}        Turn off on this device (kept, disabled)
//   {action: "forget", installation_id}     sign-out / account switch: detach this installation
// The user comes from the verified session token; the database re-checks access.
import { cfg, hostAllowed, originAllowed, missing, json, readJson, verifiedUser, rpc, validSubscription, isUuid, limiter, dbError } from "../_lib/habits.mjs";

const limit = limiter(20, 10 * 60 * 1000);

export async function POST(request) {
  const c = cfg();
  // push off (HABITS_PUSH_ENABLED is not '1'): the endpoint doesn't exist, in every HABITS_MODE, before the body or
  // the session is read
  if (!c.pushEnabled) return json(404, { error: "Not found." });
  if (!hostAllowed(request, c)) return json(404, { error: "Not found." });
  if (missing(c, ["url", "publishable", "secret"]).length) return json(503, { error: "Reminders aren't set up yet.", code: "not_configured" });
  if (!originAllowed(request, c)) return json(403, { error: "Forbidden." });
  let body;
  try { body = await readJson(request); } catch (e) { return json(e.status || 400, { error: e.message }); }
  const user = await verifiedUser(request, c);
  if (!user) return json(401, { error: "Sign in again.", code: "signed_out" });
  if (!limit(user.id)) return json(429, { error: "Too many requests. Try again in a few minutes." });
  if (!isUuid(body.installation_id)) return json(422, { error: "Missing installation id." });

  try {
    if (body.action === "register") {
      if (missing(c, ["vapidPublic", "vapidPrivate", "vapidSubject"]).length) return json(503, { error: "Reminders aren't set up yet.", code: "not_configured" });
      if (!validSubscription(body.subscription)) return json(422, { error: "That subscription isn't from a supported push service." });
      const label = typeof body.label === "string" ? body.label.replace(/[^\w .()-]/g, "").slice(0, 60) : null;
      const r = await rpc(c, "habit_device_register", { p_user: user.id, p_installation: body.installation_id,
        p_endpoint: body.subscription.endpoint, p_p256dh: body.subscription.keys.p256dh, p_auth: body.subscription.keys.auth, p_label: label });
      return json(200, { ok: true, endpoint_hash: r && r.endpoint_hash });
    }
    if (body.action === "off" || body.action === "forget") {
      const n = await rpc(c, "habit_device_remove", { p_user: user.id, p_installation: body.installation_id, p_forget: body.action === "forget" });
      return json(200, { ok: true, changed: n });
    }
    return json(422, { error: "Unknown action." });
  } catch (e) {
    return dbError(e);
  }
}

export function GET() { return json(405, { error: "Use POST." }, { allow: "POST" }); }

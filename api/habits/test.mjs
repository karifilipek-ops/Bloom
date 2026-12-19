// POST /api/habits/test {installation_id}: send a real test notification to this installation through the same
// sender and stored subscription as scheduled reminders. "accepted" means the push service accepted it, not that
// the phone showed it; the page asks the person whether it arrived.
import { cfg, hostAllowed, originAllowed, missing, json, readJson, verifiedUser, rpc, sendPush, isUuid, limiter, dbError } from "../_lib/habits.mjs";

const limit = limiter(10, 10 * 60 * 1000);

export async function POST(request) {
  const c = cfg();
  // push off (HABITS_PUSH_ENABLED is not '1'): the endpoint doesn't exist, in every HABITS_MODE, before the body or
  // the session is read
  if (!c.pushEnabled) return json(404, { error: "Not found." });
  if (!hostAllowed(request, c)) return json(404, { error: "Not found." });
  if (missing(c, ["url", "publishable", "secret", "vapidPublic", "vapidPrivate", "vapidSubject"]).length) {
    return json(503, { error: "Reminders aren't set up yet.", code: "not_configured" });
  }
  if (!originAllowed(request, c)) return json(403, { error: "Forbidden." });
  let body;
  try { body = await readJson(request); } catch (e) { return json(e.status || 400, { error: e.message }); }
  const user = await verifiedUser(request, c);
  if (!user) return json(401, { error: "Sign in again.", code: "signed_out" });
  if (!limit(user.id)) return json(429, { error: "Too many test notifications. Wait a few minutes and try again." });
  if (!isUuid(body.installation_id)) return json(422, { error: "Missing installation id." });

  let rows;
  try { rows = await rpc(c, "habit_test_claim", { p_user: user.id, p_installation: body.installation_id }); }
  catch (e) { return dbError(e); }
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row) return json(409, { error: "This device isn't connected yet.", code: "not_connected" });

  const res = await sendPush(c, row);
  try { await rpc(c, "habit_dispatch_result", { p_id: row.dispatch_id, p_outcome: res.outcome, p_error: res.error || null }); } catch { /* recorded best-effort */ }
  if (res.outcome === "sent") return json(200, { accepted: true });
  if (res.outcome === "gone") return json(200, { accepted: false, code: "subscription_gone", error: "This device's subscription has expired. Reconnect reminders." });
  return json(200, { accepted: false, code: res.outcome, error: "The push service didn't accept the test. Try again in a minute." });
}

export function GET() { return json(405, { error: "Use POST." }, { allow: "POST" }); }

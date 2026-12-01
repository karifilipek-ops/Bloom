// POST /api/supplement-check/submit — "Can't find your supplement?" and "Report a problem" (Vercel Function).
//
// Submissions become issues in a private GitHub repository, which is the review queue: nothing is published
// on the site from a submission. Configure in Vercel → Project → Settings → Environment Variables:
//   SC_SUBMISSIONS_REPO   owner/name of a PRIVATE repo for the queue (e.g. karifilipek-ops/supplement-check-queue)
//   SC_SUBMISSIONS_TOKEN  fine-grained GitHub token with Issues: read & write on that repo only
// Without them the endpoint answers 503 and the page tells the visitor submissions aren't switched on.
// No IP address or cookie is stored; the IP is hashed in memory for rate limiting only.
import { createHash } from "node:crypto";
import { validateSubmission, issueFor, createRateLimiter } from "../_lib/submission.mjs";

const limit = createRateLimiter({ max: 5, windowMs: 3600_000 });
const json = (status, obj, headers = {}) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });

export async function POST(request) {
  const repo = process.env.SC_SUBMISSIONS_REPO, token = process.env.SC_SUBMISSIONS_TOKEN;
  if (!repo || !token || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return json(503, { error: "Submissions are not configured." });

  // Browsers send Origin on cross-site POSTs; accept only the site's own hosts (the custom domain is proxied, so
  // the request host can differ from the page host). Extra hosts: SC_ALLOWED_ORIGINS="a.com,b.com".
  const origin = request.headers.get("origin");
  if (origin) {
    let host = "";
    try { host = new URL(origin).host; } catch { return json(403, { error: "Forbidden." }); }
    const allowed = new Set(["www.trainbloom.com", "trainbloom.com", "www.bodymath.io", "bodymath.io", new URL(request.url).host,
      ...(process.env.SC_ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean)]);
    if (!allowed.has(host) && !host.endsWith(".vercel.app")) return json(403, { error: "Forbidden." });
  }
  if (!(request.headers.get("content-type") || "").includes("application/json")) return json(415, { error: "Expected JSON." });
  const len = +request.headers.get("content-length") || 0;
  if (len > 8192) return json(413, { error: "Too large." });

  const ip = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  const key = createHash("sha256").update(ip + (process.env.SC_RATE_SALT || "sc")).digest("hex").slice(0, 16);
  if (!limit(key)) return json(429, { error: "Too many submissions. Please try again later." }, { "retry-after": "3600" });

  let body;
  try { const text = await request.text(); if (text.length > 8192) return json(413, { error: "Too large." }); body = JSON.parse(text); }
  catch { return json(400, { error: "Invalid JSON." }); }
  const v = validateSubmission(body);
  if (v.spam) return json(200, { ok: true });            // don't tell bots they were caught
  if (!v.ok) return json(422, { error: v.errors.join(" ") });

  const issue = issueFor(v.value, new Date().toISOString());
  const r = await fetch(`https://api.github.com/repos/${repo}/issues`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "content-type": "application/json", "user-agent": "supplement-check-submissions" },
    body: JSON.stringify(issue)
  }).catch(() => null);
  if (!r || !r.ok) return json(502, { error: "We couldn't save that right now. Please try again later." });
  return json(201, { ok: true });
}

export function GET() {
  return json(405, { error: "Use POST." }, { allow: "POST" });
}

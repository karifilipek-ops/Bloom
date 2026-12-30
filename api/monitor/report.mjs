// POST /api/monitor/report: the browser error beacon (assets/js/monitor.js and window.BMReport).
// Body (at most 4 KB, application/json or text/plain from sendBeacon fallbacks):
//   {kind, message, source, line, path, area, signed_in, detail?}   (area is ignored: recomputed from path)
//   kind: error | rejection | csp-dom | report;  detail: a small object of scalars (stage, status, code).
// The server adds release (VERCEL_GIT_COMMIT_SHA, 7 characters), env (VERCEL_ENV) and the browser family, scrubs
// again, and stores it through public.ops_report with the server-only secret key (projectConfig()).
// Answers: 403 foreign Origin, 413 too large, 415 wrong content type, otherwise always 204 (stored or ignored);
// nothing is ever echoed back.
import { opsRpc, reportOriginAllowed, tokenBucket, empty, readLimited, mediaType, serverFields, scrub, cleanPath, areaOf, PUBLIC_HOSTS } from "../_lib/ops.mjs";

const MAX = 4096;
const KINDS = new Set(["error", "rejection", "csp-dom", "report"]);
const DETAIL_KEYS = new Set(["stage", "status", "code"]);
const allow = tokenBucket(60, 120);

// A script URL reduced to a same-site path, or to its origin for any other site.
function cleanSource(s) {
  if (typeof s !== "string" || !s) return null;
  if (s.startsWith("/") && !s.startsWith("//")) return cleanPath(s);
  try {
    const u = new URL(s);
    if (!/^https?:$/.test(u.protocol)) return u.protocol;
    const extra = String(process.env.HABITS_ALLOWED_HOSTS || "").split(",").map((x) => x.trim().toLowerCase());
    return PUBLIC_HOSTS.has(u.hostname) || extra.includes(u.hostname) ? cleanPath(u.pathname) : u.origin;
  } catch { return null; }
}

function cleanDetail(d) {
  if (d === undefined || d === null) return null;
  if (typeof d !== "object" || Array.isArray(d)) return undefined;
  const out = {};
  for (const [k, v] of Object.entries(d)) {
    if (!DETAIL_KEYS.has(k)) return undefined;
    if (typeof v === "string") out[k] = scrub(v, 60);
    else if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
    else if (typeof v === "boolean" || v === null) out[k] = v;
    else return undefined;
  }
  return out;
}

// The validated report, or null when any field is out of shape (then it is ignored).
export function validReport(b) {
  if (!b || typeof b !== "object" || Array.isArray(b)) return null;
  const allowed = new Set(["kind", "message", "source", "line", "path", "area", "signed_in", "detail"]);
  if (Object.keys(b).some((k) => !allowed.has(k))) return null;
  if (!KINDS.has(b.kind) || typeof b.message !== "string" || b.message.length > 1000) return null;
  if (b.source !== undefined && b.source !== null && (typeof b.source !== "string" || b.source.length > 2000)) return null;
  if (b.line !== undefined && b.line !== null && !(Number.isInteger(b.line) && b.line >= 0 && b.line < 1e7)) return null;
  if (b.path !== undefined && b.path !== null && (typeof b.path !== "string" || b.path.length > 2000)) return null;
  // b.area is accepted in any shape and ignored: the area comes from the cleaned path (areaOf), so a report is never
  // lost over it and a page can't file its errors under another area.
  if (b.signed_in !== undefined && typeof b.signed_in !== "boolean") return null;
  const detail = cleanDetail(b.detail);
  if (detail === undefined) return null;
  const path = cleanPath(b.path) || null;
  return {
    kind: b.kind, message: scrub(b.message, 200), source: cleanSource(b.source), line: Number.isInteger(b.line) ? b.line : null,
    path, area: areaOf(path), detail: { ...(detail || {}), signed_in: b.signed_in === true }
  };
}

export async function POST(request) {
  if (!reportOriginAllowed(request)) return empty(403);
  const type = mediaType(request);
  if (type !== "application/json" && type !== "text/plain") return empty(415);
  const text = await readLimited(request, MAX);
  if (text === null) return empty(413);
  if (!allow()) return empty(204);
  let body; try { body = JSON.parse(text); } catch { return empty(204); }
  const r = validReport(body);
  if (!r) return empty(204);
  const s = serverFields(request);
  try {
    await opsRpc("ops_report", { p_kind: r.kind, p_message: r.message, p_source: r.source, p_line: r.line, p_path: r.path,
      p_area: r.area, p_release: s.release, p_env: s.env, p_ua_family: s.ua_family, p_detail: r.detail });
  } catch { /* monitoring never fails the page */ }
  return empty(204);
}

export function GET() { return empty(405, { allow: "POST" }); }

// POST /api/monitor/csp: Content-Security-Policy violation reports sent by browsers.
//   application/csp-report    {"csp-report": {"document-uri", "effective-directive", "violated-directive", "blocked-uri", ...}}
//   application/reports+json  [{type: "csp-violation", body: {documentURL, effectiveDirective, blockedURL, ...}}, ...]
// At most 8 KB. No Origin requirement (browsers often omit it for reports); rate-limited per instance.
// Each report becomes kind 'csp' with message '<effectiveDirective> <blocked origin | inline | eval>' and the page
// path without its query, stored through public.ops_report. Always 204, except 413 (too large) and 415 (type).
import { opsRpc, tokenBucket, empty, readLimited, mediaType, serverFields, cleanPath, areaOf } from "../_lib/ops.mjs";

const MAX = 8192, PER_REQUEST = 5;
const allow = tokenBucket(60, 120);

function blockedOf(v) {
  const s = String(v || "").trim().toLowerCase();
  if (!s || s === "inline") return "inline";
  if (s === "eval" || s === "wasm-eval" || s === "trusted-types-sink" || s === "trusted-types-policy") return s;
  if (/^(data|blob|filesystem|about|chrome-extension|moz-extension|safari-extension|safari-web-extension):?/.test(s)) return s.split(":")[0] + ":";
  try { const u = new URL(s); return /^(https?|wss?):$/.test(u.protocol) ? u.origin : u.protocol; } catch { return "other"; }
}
function pathOf(v) {
  try { return cleanPath(new URL(String(v || "")).pathname); } catch { return null; }
}

// One browser report in either format -> the fields we keep, or null.
export function normalise(r) {
  if (!r || typeof r !== "object") return null;
  const directive = String(r["effective-directive"] || r.effectiveDirective || String(r["violated-directive"] || r.violatedDirective || "").split(" ")[0] || "").toLowerCase();
  if (!/^[a-z-]{1,40}$/.test(directive)) return null;
  const blocked = blockedOf(r["blocked-uri"] !== undefined ? r["blocked-uri"] : r.blockedURL);
  const path = pathOf(r["document-uri"] || r.documentURL);
  return { kind: "csp", message: (directive + " " + blocked).slice(0, 200), path, area: areaOf(path) };
}

export function reportsOf(type, body) {
  if (type === "application/csp-report") return body && typeof body === "object" && body["csp-report"] ? [body["csp-report"]] : [];
  if (type === "application/reports+json") return Array.isArray(body) ? body.filter((x) => x && x.type === "csp-violation").map((x) => x.body) : [];
  return [];
}

export async function POST(request) {
  const type = mediaType(request);
  if (type !== "application/csp-report" && type !== "application/reports+json") return empty(415);
  const text = await readLimited(request, MAX);
  if (text === null) return empty(413);
  let body; try { body = JSON.parse(text); } catch { return empty(204); }
  const s = serverFields(request);
  const seen = new Set();
  for (const raw of reportsOf(type, body).slice(0, PER_REQUEST)) {
    const r = normalise(raw);
    if (!r || seen.has(r.message + r.path)) continue;
    seen.add(r.message + r.path);
    if (!allow()) break;
    try {
      await opsRpc("ops_report", { p_kind: "csp", p_message: r.message, p_source: null, p_line: null, p_path: r.path, p_area: r.area,
        p_release: s.release, p_env: s.env, p_ua_family: s.ua_family, p_detail: null });
    } catch { /* never fails the page */ }
  }
  return empty(204);
}

export function GET() { return empty(405, { allow: "POST" }); }

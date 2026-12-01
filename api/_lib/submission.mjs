// Validation for "Can't find your supplement?" / "Report a problem" submissions. Pure functions, no I/O,
// shared by the API route and the tests. (Files under api/_lib are not deployed as routes.)

export const LIMITS = { brand: 120, product: 200, productUrl: 500, upc: 20, evidenceUrl: 500, email: 200 };
export const MIN_ELAPSED_MS = 2500;      // humans take longer than this to fill the form

const CONTROL = new RegExp("[\\u0000-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u2028\\u2029\\u202a-\\u202e\\u2066-\\u2069]", "g");
const clean = (s, max) => String(s ?? "").replace(CONTROL, " ").replace(/\s+/g, " ").trim().slice(0, max);

// Only plain public http(s) links: no credentials, no local or private hosts, no odd ports.
export function safePublicUrl(raw) {
  if (!raw) return { ok: true, value: "" };
  let u;
  try { u = new URL(String(raw).trim()); } catch { return { ok: false }; }
  if (!["http:", "https:"].includes(u.protocol) || u.username || u.password) return { ok: false };
  const h = u.hostname.toLowerCase();
  if (!h.includes(".") || h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return { ok: false };
  if (/^(\d+\.){3}\d+$/.test(h) || h.startsWith("[")) return { ok: false };      // raw IPs
  if (u.port && !["80", "443"].includes(u.port)) return { ok: false };
  u.hash = "";
  return { ok: true, value: u.toString().slice(0, LIMITS.productUrl) };
}

export function validateSubmission(body) {
  const errors = [];
  if (!body || typeof body !== "object") return { ok: false, errors: ["invalid request"] };
  if (body.website) return { ok: false, spam: true, errors: ["rejected"] };             // honeypot
  if (typeof body.elapsedMs === "number" && body.elapsedMs < MIN_ELAPSED_MS) return { ok: false, spam: true, errors: ["rejected"] };
  const v = {
    kind: body.kind === "correction" ? "correction" : "missing",
    brand: clean(body.brand, LIMITS.brand),
    product: clean(body.product, LIMITS.product),
    upc: clean(body.upc, LIMITS.upc).replace(/[^\d]/g, ""),
    email: clean(body.email, LIMITS.email),
    page: clean(body.page, 300).startsWith("/supplement-check/") ? clean(body.page, 300) : ""
  };
  if (!v.brand) errors.push("Add the brand.");
  if (!v.product) errors.push("Add the product name.");
  if (v.upc && (v.upc.length < 8 || v.upc.length > 14)) errors.push("The barcode should be 8 to 14 digits.");
  if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) errors.push("Check the email address, or leave it empty.");
  for (const k of ["productUrl", "evidenceUrl"]) {
    const r = safePublicUrl(body[k]);
    if (!r.ok) errors.push("Links need to be public http(s) web addresses.");
    else v[k] = r.value;
  }
  // links-only spam: product name that is itself a URL
  if (/https?:\/\//i.test(v.brand + v.product)) errors.push("Put links in the link fields.");
  return errors.length ? { ok: false, errors: [...new Set(errors)] } : { ok: true, value: v };
}

// Markdown for the review issue. User text is quoted inside code spans so it can't inject markup or mentions.
export function issueFor(v, receivedAt) {
  const code = (s) => (s ? "`" + String(s).replace(/`/g, "'") + "`" : "—");
  const title = `[Supplement Check] ${v.kind === "correction" ? "Correction" : "Missing"}: ${v.brand} – ${v.product}`.replace(/[@#]/g, "").slice(0, 200);
  const body = [
    `| Field | Value |`, `|---|---|`,
    `| Type | ${v.kind === "correction" ? "Problem report / new evidence" : "Missing product"} |`,
    `| Brand | ${code(v.brand)} |`, `| Product | ${code(v.product)} |`, `| UPC | ${code(v.upc)} |`,
    `| Product page | ${code(v.productUrl)} |`, `| Evidence | ${code(v.evidenceUrl)} |`,
    `| Reply to | ${v.email ? code(v.email) : "— (no reply requested)"} |`, `| From page | ${code(v.page)} |`,
    `| Received | ${receivedAt} |`, "",
    "Unverified user submission. Do not publish anything from it until a reviewer has checked the evidence with its original source.",
    "", "<!-- sc-submission " + JSON.stringify({ kind: v.kind, brand: v.brand, product: v.product, upc: v.upc, productUrl: v.productUrl, evidenceUrl: v.evidenceUrl }) + " -->"
  ].join("\n");
  return { title, body, labels: ["supplement-check", v.kind === "correction" ? "correction" : "missing-product"] };
}

// Best-effort per-instance rate limit (serverless instances are short-lived; pair with the host's firewall rules).
export function createRateLimiter({ max = 5, windowMs = 3600_000 } = {}) {
  const hits = new Map();
  return (key, now = Date.now()) => {
    const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (list.length >= max) { hits.set(key, list); return false; }
    list.push(now);
    hits.set(key, list);
    if (hits.size > 5000) for (const [k, l] of hits) if (!l.some((t) => now - t < windowMs)) hits.delete(k);
    return true;
  };
}

// Laboratory reports reviewed by BodyMath (manual import; one JSON file per report in state/lab-reports/).
//
// A report reaches "Independent lab report verified" only when its authenticity was confirmed with the issuing
// laboratory (lab_confirmed) or through the lab's own verification portal (lab_portal_verified). A report that
// was only read, not authenticated, is kept on file but does not change a product's status.
// Measured values are shown exactly as reported (value, unit, LOD/LOQ, limit and the limit's source); nothing
// is converted, inferred or scored.
//
// {
//   "id": "2026-001",
//   "product": { "productId": "n12345" } | { "gtin": "…" } | { "brand": "…", "name": "…" },
//   "lab": { "name": "…", "accreditation": "ISO/IEC 17025 certificate #…", "accreditationBody": "A2LA", "url": "https://…" },
//   "report": { "url": "https://…", "number": "…", "date": "2026-10-01", "lot": "…",
//               "sampleSource": "retail_purchase|manufacturer_supplied|unknown",
//               "commissionedBy": "manufacturer|bodymath|third_party|unknown" },
//   "authentication": { "method": "lab_confirmed|lab_portal_verified|document_review", "by": "…", "on": "2026-10-05", "notes": "…" },
//   "results": [{ "analyte": "Lead", "scope": "heavy_metals", "value": "<0.01", "unit": "ppm", "lod": "0.005",
//                 "loq": "0.01", "limit": "0.5", "limitSource": "USP <2232>", "outcome": "pass|fail|info", "note": "" }]
// }
import { readJson, listJson, paths } from "../lib/state.mjs";
import { normGtin } from "../../../assets/js/sc/normalize.mjs";
import { SCOPE } from "../../../assets/js/sc/status.mjs";

const AUTH_OK = new Set(["lab_confirmed", "lab_portal_verified"]);
const SCOPE_IDS = new Set(SCOPE.map((s) => s.id));

export function validateLabReport(r) {
  const e = [];
  if (!r || typeof r !== "object") return ["not an object"];
  if (!r.id) e.push("missing id");
  if (!r.product || !(r.product.productId || r.product.gtin || (r.product.brand && r.product.name))) e.push("product must give productId, gtin, or brand + name");
  if (r.product && r.product.gtin && !normGtin(r.product.gtin)) e.push("invalid GTIN");
  if (!r.lab || !r.lab.name) e.push("missing lab.name");
  if (!r.report || !/^\d{4}-\d{2}-\d{2}$/.test(r.report.date || "")) e.push("report.date must be YYYY-MM-DD");
  if (r.report && r.report.url && !/^https?:\/\//.test(r.report.url)) e.push("report.url must be http(s)");
  if (!r.authentication || !["lab_confirmed", "lab_portal_verified", "document_review"].includes(r.authentication.method)) e.push("authentication.method must be lab_confirmed, lab_portal_verified or document_review");
  if (r.authentication && (!r.authentication.by || !r.authentication.on)) e.push("authentication.by and authentication.on are required");
  for (const [i, x] of (r.results || []).entries()) {
    if (!x.analyte) e.push(`results[${i}]: missing analyte`);
    if (x.scope && !SCOPE_IDS.has(x.scope)) e.push(`results[${i}]: unknown scope "${x.scope}"`);
    if (x.value != null && x.unit == null) e.push(`results[${i}]: value without unit`);
  }
  return e;
}

export function loadLabReports(dir = paths.labReports()) {
  const reports = [], errors = [];
  for (const f of listJson(dir)) {
    const r = readJson(f);
    const e = validateLabReport(r);
    if (e.length) errors.push({ file: f, errors: e });
    else reports.push({ ...r, authenticated: AUTH_OK.has(r.authentication.method) });
  }
  return { reports, errors };
}

// Resolve the product a report is about: exact id, exact GTIN, or exact brand + name. Never fuzzy.
export function resolveLabReportProduct(r, catalog) {
  if (r.product.productId) return catalog.product(r.product.productId) ? r.product.productId : null;
  if (r.product.gtin) {
    const hits = catalog.byGtin(normGtin(r.product.gtin));
    return hits.length === 1 ? hits[0].id : null;
  }
  const hits = catalog.byBrandNorm(catalog.normBrand(r.product.brand)).filter((p) => p.norm_name === catalog.normText(r.product.name));
  return hits.length === 1 ? hits[0].id : null;
}

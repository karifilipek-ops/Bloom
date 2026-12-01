// Certification feed adapter: the single entry point for certification data from any registry.
//
// None of the certification registries currently offers an authorized API or export (see
// docs/source-availability.md), so nothing is fetched automatically. When a registry grants access, its export
// is converted to the BodyMath Certification Feed format below (or a small mapping is added here) and run
// through `node cli.mjs import <source> <file>`. Approved manual imports use the same path.
//
// BodyMath Certification Feed v1 (JSON):
// {
//   "feed": "bodymath-certification-feed", "version": 1,
//   "source": "nsf-sport",                       // id from registry/sources.json
//   "generatedAt": "2026-12-01T00:00:00Z",       // when the source produced the data
//   "authorization": "Data-sharing agreement with NSF dated …",   // required: what permits this import
//   "records": [{
//     "id": "1840284",                           // the source's own stable listing id (required)
//     "brand": "…", "product": "…",              // required
//     "program": "nsf-certified-for-sport",      // program id from registry/programs.json (required)
//     "status": "active",                        // active | expired | withdrawn | suspended (required)
//     "url": "https://…",                        // official listing to verify against (required)
//     "flavor": "…", "form": "softgel", "size": "60 softgels",
//     "markets": ["US"], "gtins": ["00012345678905"],
//     "certifiedOn": "2025-01-01", "expiresOn": null,
//     "lots": [{ "lot": "C2600929", "testedOn": "2025-11-02", "result": "pass", "reportUrl": "https://…" }]
//   }]
// }
// CSV with the same field names is accepted too (gtins/markets separated by "|", lots as "LOT;date;result|LOT2;…").
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { parseCsv } from "../lib/csv.mjs";
import { normGtin, normLot } from "../../../assets/js/sc/normalize.mjs";

const STATUSES = new Set(["active", "expired", "withdrawn", "suspended"]);
const FORMS = new Set(["capsule", "softgel", "tablet", "powder", "liquid", "gummy", "lozenge", "bar", "other"]);

export function readFeedFile(path) {
  const text = readFileSync(path, "utf8");
  if (/\.json$/i.test(path) || /^\s*[{[]/.test(text)) {
    const j = JSON.parse(text);
    return { meta: { source: j.source, generatedAt: j.generatedAt, authorization: j.authorization, version: j.version }, rows: j.records || [] };
  }
  const rows = [...parseCsv(text)].map((r) => ({
    ...r,
    gtins: r.gtins ? r.gtins.split("|") : [],
    markets: r.markets ? r.markets.split("|") : [],
    lots: r.lots ? r.lots.split("|").map((x) => { const [lot, testedOn, result, reportUrl] = x.split(";"); return { lot, testedOn, result, reportUrl }; }) : []
  }));
  return { meta: {}, rows };
}

const isHttpUrl = (u) => { try { const x = new URL(u); return x.protocol === "https:" || x.protocol === "http:"; } catch { return false; } };
const isDate = (d) => d == null || d === "" || /^\d{4}-\d{2}-\d{2}/.test(d);

// Validate and normalize. Returns { records, errors } — bad rows are reported, never silently dropped.
export function normalizeFeed(rows, { sourceId, allowedPrograms }) {
  const records = [], errors = [];
  const seen = new Set();
  rows.forEach((r, i) => {
    const e = [];
    const id = String(r.id ?? "").trim();
    if (!id) e.push("missing id");
    if (seen.has(id)) e.push("duplicate id " + id);
    if (!String(r.brand || "").trim()) e.push("missing brand");
    if (!String(r.product || "").trim()) e.push("missing product");
    if (!allowedPrograms.includes(r.program)) e.push(`program "${r.program}" is not one of ${allowedPrograms.join(", ")}`);
    if (!STATUSES.has(r.status)) e.push(`status "${r.status}" must be active, expired, withdrawn or suspended`);
    if (!isHttpUrl(r.url)) e.push("url must be an http(s) link to the official listing");
    if (r.form && !FORMS.has(r.form)) e.push(`form "${r.form}" not recognised`);
    if (!isDate(r.certifiedOn) || !isDate(r.expiresOn)) e.push("dates must be YYYY-MM-DD");
    const gtins = [];
    for (const g of r.gtins || []) {
      const n = normGtin(g);
      if (n) gtins.push(n); else e.push(`invalid GTIN "${g}" (bad length or check digit)`);
    }
    const lots = [];
    for (const l of r.lots || []) {
      if (!l || !normLot(l.lot)) { e.push("lot without a lot number"); continue; }
      if (l.reportUrl && !isHttpUrl(l.reportUrl)) e.push(`lot ${l.lot}: reportUrl must be http(s)`);
      lots.push({ lot: String(l.lot).trim(), testedOn: l.testedOn || null, result: l.result || null, reportUrl: l.reportUrl || null });
    }
    if (e.length) { errors.push({ row: i + 1, id, errors: e }); return; }
    seen.add(id);
    records.push({
      sourceId, key: id,
      brand: String(r.brand).trim(), name: String(r.product).trim(),
      program: r.program, status: r.status, url: r.url,
      flavor: r.flavor ? String(r.flavor).trim() : null, form: r.form || null, size: r.size || null,
      markets: (r.markets || []).map((m) => String(m).trim().toUpperCase()).filter(Boolean),
      gtins: [...new Set(gtins)].sort(),
      certifiedOn: r.certifiedOn || null, expiresOn: r.expiresOn || null,
      lots: lots.sort((a, b) => (a.lot < b.lot ? -1 : 1))
    });
  });
  return { records, errors };
}

export function recordHash(rec) {
  return createHash("sha1").update(JSON.stringify(rec)).digest("hex").slice(0, 16);
}

// Merge a validated pull into the previous snapshot. Pure function: (prev, records, now) -> { next, diff, blocked }.
//
// Guardrails (a bad export must never erase certifications):
//   • more than 2% invalid rows                       -> blocked, snapshot unchanged
//   • fewer than 80% of the previously listed records  -> blocked (looks partial) unless allowShrink
// Records that disappear are not treated as revoked: they become "missing" and stay displayed as current;
// only after missing from 2+ successful pulls spanning 14+ days do they become "not_listed", which the site
// shows as "previously certified — no longer listed by the source (not necessarily revoked)".
export const GUARD = { maxInvalidRatio: 0.02, minRetainedRatio: 0.8, notListedAfterRuns: 2, notListedAfterDays: 14 };

export function mergeSnapshot(prev, { records, errors, total }, { now, allowShrink = false, meta = {} }) {
  const prevRecords = (prev && prev.records) || {};
  const prevListed = Object.values(prevRecords).filter((r) => r.sourceStatus !== "not_listed").length;
  const invalidRatio = total ? errors.length / total : 0;
  if (invalidRatio > GUARD.maxInvalidRatio) return { blocked: `${errors.length} of ${total} rows invalid (limit ${GUARD.maxInvalidRatio * 100}%)` };
  if (!allowShrink && prevListed >= 20 && records.length < prevListed * GUARD.minRetainedRatio) {
    return { blocked: `pull has ${records.length} records, previous snapshot listed ${prevListed}; looks partial (use --allow-shrink after checking)` };
  }

  const next = {};
  const diff = { added: [], changed: [], unchanged: 0, missing: [], notListed: [], returned: [] };
  for (const rec of records) {
    const hash = recordHash(rec);
    const old = prevRecords[rec.key];
    if (!old) diff.added.push(rec.key);
    else if (old.sourceStatus !== "listed") diff.returned.push(rec.key);
    else if (old.hash !== hash) diff.changed.push(rec.key);
    else diff.unchanged++;
    next[rec.key] = {
      data: rec, hash,
      firstSeen: old ? old.firstSeen : now,
      lastSeen: now,
      sourceStatus: "listed", missingSince: null, missingRuns: 0,
      history: old && old.hash !== hash ? [...(old.history || []).slice(-9), { at: now, previousHash: old.hash, previousStatus: old.data.status }] : (old && old.history) || []
    };
  }
  for (const [key, old] of Object.entries(prevRecords)) {
    if (next[key]) continue;
    const missingSince = old.missingSince || now;
    const missingRuns = (old.missingRuns || 0) + (old.sourceStatus === "not_listed" ? 0 : 1);
    const longEnough = (Date.parse(now) - Date.parse(missingSince)) / 86400000 >= GUARD.notListedAfterDays;
    const sourceStatus = old.sourceStatus === "not_listed" || (missingRuns >= GUARD.notListedAfterRuns && longEnough) ? "not_listed" : "missing";
    if (sourceStatus === "not_listed" && old.sourceStatus !== "not_listed") diff.notListed.push(key);
    else if (sourceStatus === "missing") diff.missing.push(key);
    next[key] = { ...old, sourceStatus, missingSince, missingRuns };
  }
  return {
    next: { source: prev ? prev.source : meta.source, schema: 1, lastSuccess: now, generatedAt: meta.generatedAt || null, authorization: meta.authorization || (prev && prev.authorization) || null, records: next },
    diff
  };
}

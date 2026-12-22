// Builds where-do-you-rank/data/<metric>.json from the Bodymath percentile package. No dependencies.
// Run: node tools/rank/build-data.mjs <package dir>
//
// Values are copied from the package, never retyped or rounded: JSON.parse then JSON.stringify keeps every
// double exactly, and the script re-reads each file it wrote and compares it with the package before it exits.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const METRICS = ["bench_press", "squat", "deadlift", "overhead_press", "push_ups", "pull_ups", "plank",
  "grip_strength", "vo2_max", "resting_heart_rate", "one_mile", "run_5k", "run_10k", "marathon", "height",
  "ffmi", "arm_circumference", "waist_circumference", "lean_body_mass"];
const REF_FIELDS = ["ref_id", "metric", "protocol_id", "cohort_id", "group_label", "group", "unit", "direction",
  "years", "country", "population_type", "source_ids", "proxy", "proxy_reason", "footnote", "default", "kind",
  "resolution", "n", "methods", "confidence", "status", "valid_range"];
const OPTIONAL_FIELDS = ["model"];   // only on rep counts
const EVIDENCE_FIELDS = ["kind", "observed_min", "observed_max", "lower_anchor", "upper_anchor"];
const SOURCE_FIELDS = ["source_id", "title", "url_or_doi", "attribution"];
const PROTOCOL_FIELDS = ["protocol_id", "metric", "setup", "range_of_motion", "equipment", "invalid_if", "user_instruction"];
// These files are public. The package's working notes (status reasons, rights notes, source limitations) stay in the
// package; what visitors read about each group is written in assets/js/rank-tests.js (ABOUT).

const pkg = process.argv[2];
if (!pkg) { console.error("Usage: node tools/rank/build-data.mjs <package dir>"); process.exit(1); }
const outDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../where-do-you-rank/data");

function die(msg) { console.error("ERROR: " + msg); process.exit(1); }
function readJson(...parts) { return JSON.parse(fs.readFileSync(path.join(pkg, ...parts), "utf8")); }
function pick(obj, fields, where) {
  const out = {};
  for (const f of fields) {
    if (obj[f] === undefined) die(`${where} has no "${f}"`);
    out[f] = obj[f];
  }
  return out;
}

// RFC 4180: quoted fields can hold commas, line breaks and doubled quotes.
function parseCsv(text) {
  const rows = [[]];
  let cell = "", quoted = false;
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") { rows.at(-1).push(cell); cell = ""; }
    else if (c === "\n") { rows.at(-1).push(cell); cell = ""; rows.push([]); }
    else if (c !== "\r") cell += c;
  }
  if (cell || rows.at(-1).length) rows.at(-1).push(cell); else rows.pop();
  const head = rows.shift();
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

const tail = (t) => ({ lam: t.lam, s: t.s });
function shrinkSensitivity(t) {
  if (t.family && t.family !== "boxcox_probit") { const { label, ...model } = t; return model; }   // counts: a whole model
  const out = {};
  if (t.lower_tail) out.lower_tail = tail(t.lower_tail);
  if (t.upper_tail) out.upper_tail = tail(t.upper_tail);
  return out;
}

function shrinkReference(r) {
  const out = pick(r, REF_FIELDS, r.ref_id);
  for (const f of OPTIONAL_FIELDS) if (r[f] !== undefined) out[f] = r[f];
  out.evidence = pick(r.evidence, EVIDENCE_FIELDS, r.ref_id + " evidence");
  if (r.kind === "continuous") {
    out.knots = pick(r.knots, ["x", "z", "dzdx"], r.ref_id + " knots");
    for (const t of ["lower_tail", "upper_tail"]) {
      if (r[t].family !== "boxcox_probit") die(`${r.ref_id}: unknown tail family ${r[t].family}`);
      out[t] = tail(r[t]);
    }
  } else if (r.kind !== "count" || !r.model) die(`${r.ref_id}: unknown kind ${r.kind}`);
  out.sensitivity_tails = r.sensitivity_tails.map(shrinkSensitivity);
  return out;
}

// Every value in `small` must be present and identical in `big`.
function assertCopied(small, big, where) {
  if (small !== null && typeof small === "object") {
    if (Array.isArray(small) && small.length !== big?.length) die(`${where}: length differs`);
    for (const k of Object.keys(small)) assertCopied(small[k], big?.[k], `${where}.${k}`);
  } else if (!Object.is(small, big)) die(`${where}: ${small} is not ${big}`);
}

// Some url cells hold the researcher's notes ("null: results site not opened"): keep the link itself, or nothing.
const link = (cell) => /^https:\/\/\S+/.exec(cell)?.[0] ?? null;
const sources = new Map(parseCsv(fs.readFileSync(path.join(pkg, "sources.csv"), "utf8")).map((s) => [s.source_id, { ...s, url_or_doi: link(s.url_or_doi) }]));
const protocols = new Map(readJson("data", "protocols.json").protocols.map((p) => [p.protocol_id, p]));
fs.mkdirSync(outDir, { recursive: true });

let total = 0, groups = 0;
for (const metric of METRICS) {
  const refs = [];
  let version = null;
  for (const folder of ["approved", "provisional"]) {
    if (!fs.existsSync(path.join(pkg, "data", folder, metric + ".json"))) continue;
    const doc = readJson("data", folder, metric + ".json");
    if (doc.schema !== "bodymath-reference/1.0") die(`${folder}/${metric}: unknown schema ${doc.schema}`);
    if (version && version !== doc.version) die(`${metric}: two package versions`);
    version = doc.version;
    refs.push(...doc.references);
  }
  if (!refs.length) die(`no references for ${metric}`);
  if (new Set(refs.map((r) => r.ref_id)).size !== refs.length) die(`${metric}: repeated ref_id`);

  const protocolIds = [...new Set(refs.map((r) => r.protocol_id))];
  const sourceIds = [...new Set(refs.flatMap((r) => r.source_ids).concat(protocolIds.flatMap((id) => protocols.get(id)?.source_ids ?? [])))];
  for (const id of protocolIds) if (!protocols.has(id)) die(`${metric}: no protocol ${id}`);
  for (const id of sourceIds) if (!sources.has(id)) die(`${metric}: no source ${id}`);

  const file = path.join(outDir, metric + ".json");
  fs.writeFileSync(file, JSON.stringify({
    version, metric,
    protocols: protocolIds.map((id) => pick(protocols.get(id), PROTOCOL_FIELDS, id)),
    sources: sourceIds.map((id) => pick(sources.get(id), SOURCE_FIELDS, id)),
    references: refs.map(shrinkReference)
  }));

  const back = JSON.parse(fs.readFileSync(file, "utf8"));
  back.references.forEach((r, i) => assertCopied(r, refs[i], r.ref_id));
  back.protocols.forEach((p) => assertCopied(p, protocols.get(p.protocol_id), p.protocol_id));
  back.sources.forEach((s) => assertCopied(s, sources.get(s.source_id), s.source_id));
  const size = fs.statSync(file).size;
  total += size; groups += refs.length;
  console.log(`${metric.padEnd(20)} ${String(refs.length).padStart(3)} groups ${String(size).padStart(7)} bytes`);
}
console.log(`${METRICS.length} metrics, ${groups} groups, ${total} bytes; every value matches the package`);

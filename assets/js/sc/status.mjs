// Supplement Check: verification status and testing scope. Shared by the pipeline (which stores a status per
// product at build time) and the page (which re-applies it against today's date, so records that have gone
// stale since the last build are labelled stale even if the sync job stopped running).
//
// The statuses are deliberately not a yes/no. A product is never called unsafe, fraudulent, contaminated or
// untested because it is missing from the sources BodyMath can read.

export const STATUS = {
  CERTIFIED: "certified",
  LAB_VERIFIED: "lab_verified",
  PREVIOUSLY: "previously_certified",
  CLAIM: "manufacturer_claim",
  NONE: "none_found",
  UNAVAILABLE: "unavailable"
};

// rank: how much independent evidence the status represents (used to order results, highest first).
export const STATUS_META = {
  certified:            { rank: 6, label: "Independently certified", short: "Certified",
    blurb: "A current, product-specific certification was confirmed with the certifying organization." },
  lab_verified:         { rank: 5, label: "Independent lab report verified", short: "Lab report verified",
    blurb: "A product- or batch-specific lab report was reviewed and authenticated. A lab report is a snapshot, not ongoing certification." },
  previously_certified: { rank: 4, label: "Previously certified", short: "Previously certified",
    blurb: "Certification evidence exists, but current certification can't be confirmed right now, or the source lists it as expired or withdrawn." },
  manufacturer_claim:   { rank: 3, label: "Manufacturer claims testing", short: "Claims testing",
    blurb: "The label or manufacturer claims third-party testing, but BodyMath hasn't confirmed it with an independent source." },
  none_found:           { rank: 2, label: "No verified testing found", short: "None found",
    blurb: "No independent testing evidence was found in the sources BodyMath checks. This does not mean the product has never been tested." },
  unavailable:          { rank: 1, label: "Verification unavailable", short: "Unavailable",
    blurb: "The certification sources that would cover this product aren't connected, or their data is out of date, so no conclusion can be drawn." }
};

// Codes used in the compact search index (one character each).
export const STATUS_CODE = { certified: "C", lab_verified: "L", previously_certified: "P", manufacturer_claim: "M", none_found: "N", unavailable: "U" };
export const STATUS_FROM_CODE = Object.fromEntries(Object.entries(STATUS_CODE).map(([k, v]) => [v, k]));

const DAY = 86400000;
const days = (from, to) => (to - from) / DAY;

// How old a source's last successful sync is, judged against its own refresh schedule.
//   fresh    within staleAfterDays
//   stale    older, but within hardLimitDays: still shown, clearly labelled
//   expired  beyond hardLimitDays: certification can no longer be confirmed from this data
//   none     never synced / not integrated
export function sourceHealth(source, now) {
  if (!source || !source.integrated || !source.lastSuccess) return "none";
  const age = days(Date.parse(source.lastSuccess), now);
  if (age > (source.hardLimitDays ?? 90)) return "expired";
  if (age > (source.staleAfterDays ?? 14)) return "stale";
  return "fresh";
}

// Does an integrated source cover this kind of product? (A fish-oil-only registry says nothing about creatine.)
export function sourceApplies(source, product) {
  const cats = source.appliesTo && source.appliesTo.categories;
  if (cats && cats !== "*" && !cats.includes(product.category)) return false;
  const markets = source.appliesTo && source.appliesTo.markets;
  if (markets && markets !== "*" && product.market && !markets.includes(product.market)) return false;
  return true;
}

// product: { category, market, certs: [...], labs: [...], claims: [...] }
//   cert:  { programId, sourceId, status: active|expired|withdrawn|suspended|not_listed, firstSeen, lastSeen, expiresOn }
//   lab:   { authenticated: bool, reportDate }
//   claim: { kind: "testing" | "certification_mark" | "usp_reference" | "gmp" | "other" }
// ctx: { now (ms), sources: { [id]: {integrated, lastSuccess, staleAfterDays, hardLimitDays, appliesTo} },
//        programs: { [id]: { countsAsCertification } } }
export function computeStatus(product, ctx) {
  const now = ctx.now ?? Date.now();
  const sources = ctx.sources || {};
  const programs = ctx.programs || {};
  const reasons = [];
  let stale = false;

  const certs = (product.certs || []).filter((c) => {
    const p = programs[c.programId];
    return p && p.countsAsCertification;            // facility GMP registration, ingredient certs etc. never count
  });

  const current = [], historical = [];
  for (const c of certs) {
    const health = sourceHealth(sources[c.sourceId], now);
    const expiredByDate = c.expiresOn && Date.parse(c.expiresOn) < now;
    if (c.status === "active" && !expiredByDate && (health === "fresh" || health === "stale")) {
      current.push(c);
      if (health === "stale") stale = true;
    } else {
      historical.push({ ...c, why: c.status !== "active" ? c.status : expiredByDate ? "expired" : "unconfirmable" });
    }
  }

  if (current.length) {
    if (stale) reasons.push("stale_source");
    return { status: STATUS.CERTIFIED, stale, reasons, current, historical };
  }

  const labs = (product.labs || []).filter((l) => l.authenticated);
  if (labs.length) return { status: STATUS.LAB_VERIFIED, stale: false, reasons, current: [], historical, labs };

  if (historical.length) {
    for (const h of historical) reasons.push(h.why);
    return { status: STATUS.PREVIOUSLY, stale: false, reasons: [...new Set(reasons)], current: [], historical };
  }

  const testingClaims = (product.claims || []).filter((c) => c.kind === "testing" || c.kind === "certification_mark");
  if (testingClaims.length) return { status: STATUS.CLAIM, stale: false, reasons, current: [], historical };

  // Nothing found. Whether that is a finding depends on whether anything relevant was actually checked.
  const checked = [], unchecked = [];
  for (const [id, s] of Object.entries(sources)) {
    if (!s.certificationSource || !sourceApplies(s, product)) continue;
    const h = sourceHealth(s, now);
    (h === "fresh" || h === "stale" ? checked : unchecked).push(id);
  }
  if (!checked.length) return { status: STATUS.UNAVAILABLE, stale: false, reasons: ["no_connected_sources"], current: [], historical, checked, unchecked };
  return { status: STATUS.NONE, stale: false, reasons, current: [], historical, checked, unchecked };
}

// ---- Testing scope -------------------------------------------------------------------------------------

export const SCOPE = [
  { id: "identity",              label: "Ingredient identity" },
  { id: "label_accuracy",        label: "Label accuracy" },
  { id: "potency",               label: "Active ingredient potency" },
  { id: "heavy_metals",          label: "Heavy metals" },
  { id: "microbial",             label: "Microbial contaminants" },
  { id: "other_contaminants",    label: "Other contaminants" },
  { id: "prohibited_substances", label: "Prohibited sporting substances" },
  { id: "manufacturing_quality", label: "Manufacturing quality (GMP)" },
  { id: "dissolution",           label: "Dissolution / disintegration", forms: ["capsule", "tablet", "softgel"] },
  { id: "oxidation",             label: "Oxidation / freshness", categories: ["fish-oil"] },
  { id: "batch_specific",        label: "Every batch tested" }
];

export const SCOPE_STATE_LABEL = {
  covered: "Confirmed within the documented testing scope",
  not_covered: "Not covered by the documented testing scope",
  unknown: "Unknown or not publicly disclosed",
  na: "Not applicable to this product"
};

// Which scope rows apply to a product (dissolution only for solid doses, oxidation only for oils).
export function applicableScope(product) {
  return SCOPE.filter((s) => {
    if (s.forms && product.form && !s.forms.includes(product.form)) return false;
    if (s.categories && !s.categories.includes(product.category)) return false;
    return true;
  });
}

// Combine the documented scope of the programs a product currently holds. A row is "covered" when at least one
// current program documents it, "not_covered" only when every current program's documented scope leaves it
// out, and "unknown" otherwise (including when no program is current). Unknown is never a failure.
export function combineScope(product, currentProgramIds, programs) {
  const rows = [];
  for (const s of applicableScope(product)) {
    const by = [];
    let allNot = currentProgramIds.length > 0;
    for (const pid of currentProgramIds) {
      const entry = programs[pid] && programs[pid].scope && programs[pid].scope[s.id];
      const st = entry ? entry.state : "unknown";
      if (st === "covered") by.push(pid);
      if (st !== "not_covered") allNot = false;
    }
    rows.push({ id: s.id, label: s.label, state: by.length ? "covered" : allNot ? "not_covered" : "unknown", by });
  }
  return rows;
}

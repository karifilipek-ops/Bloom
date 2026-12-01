// Entity resolution: attach a certification record to a catalog product only when the evidence is exact.
//
//   1. A prior human decision for this exact source record wins (match, reject, or keep separate).
//   2. GTIN/UPC exact match (valid check digit) with an agreeing brand and no flavour conflict.
//   3. Same brand + identical normalized product name (flavour included) + compatible form.
// Anything else is at most a *candidate* for the review queue. Until a person confirms it, the certification
// stays on its own product record (named as the certifier names it), so it is still findable but is never
// transferred to a different flavour, formulation, size, market or brand-mate by guesswork.
import { normBrand, normText, tokens, jaccard, slugify } from "../../../assets/js/sc/normalize.mjs";

export const AUTO_THRESHOLD = 0.95;     // exact identifier or exact name: may be applied without review
export const CANDIDATE_THRESHOLD = 0.5; // token similarity at which a product is shown to reviewers

const FLAVOR_WORDS = new Set(("chocolate vanilla strawberry banana cookies cream mint peanut butter caramel mocha coffee " +
  "berry blueberry raspberry blue cherry lime lemon lemonade orange grape fruit punch tropical mango pineapple watermelon " +
  "apple peach cinnamon birthday cake unflavored unflavoured natural citrus coconut salted pumpkin spice honey matcha " +
  "rainbow sherbet sour candy cola gummy cotton kiwi pomegranate passion guava cucumber tea").split(" "));

export function flavorTokens(s) {
  return tokens(s).filter((t) => FLAVOR_WORDS.has(t));
}

// Two descriptions disagree on flavour when both name one and they share none.
export function flavorConflict(a, b) {
  const fa = new Set(flavorTokens(a)), fb = new Set(flavorTokens(b));
  if (!fa.size || !fb.size) return false;
  for (const t of fa) if (fb.has(t)) return false;
  return true;
}

export function brandsAgree(a, b) {
  const na = normBrand(a), nb = normBrand(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  return jaccard(na.split(" "), nb.split(" ")) >= 0.5 || na.startsWith(nb + " ") || nb.startsWith(na + " ");
}

// A capsule and a tablet of the "same" product are different formulations; only an unknown form is lenient.
function formsCompatible(a, b) {
  return !a || !b || a === b;
}

// record: { sourceId, key, brand, name, flavor, form, gtins }
// catalog: { byGtin(gtin) -> [product], byBrandNorm(norm) -> [product], product(id) -> product|null }
//   product: { id, brand, norm_name, form }
// decisions: Map("sourceId|key" -> latest decision)
export function matchRecord(record, catalog, decisions) {
  const fullName = record.flavor && !normText(record.name).includes(normText(record.flavor)) ? record.name + " " + record.flavor : record.name;
  const prior = decisions.get(record.sourceId + "|" + record.key);
  if (prior && prior.decision !== "auto_match") {
    if (prior.decision === "manual_match") {
      if (catalog.product(prior.product_id)) return { decision: "manual_match", productId: prior.product_id, confidence: 1, method: "manual", reasons: ["reviewed by " + prior.decided_by] };
      return review(record, catalog, fullName, ["previously matched product no longer exists"]);
    }
    return { decision: prior.decision, productId: null, confidence: null, method: "manual", reasons: ["reviewed by " + prior.decided_by] };
  }

  // 2. GTIN
  const gtinHits = new Map();
  for (const g of record.gtins || []) for (const p of catalog.byGtin(g)) gtinHits.set(p.id, p);
  if (gtinHits.size === 1) {
    const p = [...gtinHits.values()][0];
    const reasons = [];
    if (!brandsAgree(record.brand, p.brand)) reasons.push("GTIN matches but brand differs");
    if (flavorConflict(fullName, p.norm_name)) reasons.push("GTIN matches but flavour differs");
    if (!reasons.length) return { decision: "auto_match", productId: p.id, confidence: 0.99, method: "gtin", reasons: ["GTIN " + (record.gtins || []).join(", ")] };
    return review(record, catalog, fullName, reasons, [...gtinHits.values()]);
  }
  if (gtinHits.size > 1) return review(record, catalog, fullName, ["GTIN shared by several catalog products"], [...gtinHits.values()]);

  // 3. exact name within the brand
  const brandProducts = catalog.byBrandNorm(normBrand(record.brand));
  const target = normText(fullName);
  const exact = brandProducts.filter((p) => p.norm_name === target && formsCompatible(record.form, p.form));
  if (exact.length === 1) return { decision: "auto_match", productId: exact[0].id, confidence: AUTO_THRESHOLD, method: "exact_name", reasons: ["same brand and identical product name"] };
  if (exact.length > 1) return review(record, catalog, fullName, ["several catalog products share this exact name"], exact);

  return review(record, catalog, fullName, []);
}

function review(record, catalog, fullName, reasons, forced) {
  const t = tokens(fullName);
  const pool = forced || catalog.byBrandNorm(normBrand(record.brand));
  const candidates = pool
    .map((p) => {
      const why = [];
      const score = forced ? 1 : jaccard(t, tokens(p.norm_name));
      if (flavorConflict(fullName, p.norm_name)) why.push("flavour differs");
      if (record.flavor && !flavorTokens(p.norm_name).length) why.push("catalog name has no flavour");
      if (record.form && p.form && record.form !== p.form) why.push(`form ${record.form} vs ${p.form}`);
      return { productId: p.id, name: p.name || p.norm_name, score: Math.round(score * 100) / 100, notes: why };
    })
    .filter((c) => c.score >= CANDIDATE_THRESHOLD)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  if (!candidates.length && !reasons.length) return { decision: "new_product", productId: null, confidence: null, method: "no_candidate", reasons: ["no catalog product from this brand is similar"] };
  return { decision: "needs_review", productId: null, confidence: candidates[0] ? candidates[0].score : null, method: "fuzzy", reasons, candidates };
}

// Id for a product that exists only because a certifier lists it (no NIH record, or not yet matched).
export function certOnlyProductId(sourceId, key) {
  return "c-" + sourceId + "-" + slugify(String(key)).slice(0, 40);
}

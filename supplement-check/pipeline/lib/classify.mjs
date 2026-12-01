// Category assignment and label-claim extraction for NIH DSLD records.
import { readFileSync } from "node:fs";
import { normText } from "../../../assets/js/sc/normalize.mjs";

const CATS = JSON.parse(readFileSync(new URL("../registry/categories.json", import.meta.url))).categories
  .map((c) => ({
    ...c,
    nameRes: (c.name || []).map((p) => new RegExp(p)),
    excludeRes: (c.exclude || []).map((p) => new RegExp(p))
  }));

export const CATEGORY_IDS = CATS.map((c) => c.id);
export const CATEGORY_LABELS = Object.fromEntries(CATS.map((c) => [c.id, c.label]));

// DSLD "Supplement Form [LanguaL]" -> form code.
const FORMS = { E0159: "capsule", E0161: "softgel", E0155: "tablet", E0162: "powder", E0165: "liquid", E0176: "gummy", E0174: "lozenge", E0164: "bar", E0172: "other" };
export function formFromDsld(s) {
  const m = /\[(E\d{4})\]/.exec(s || "");
  return m ? FORMS[m[1]] || null : null;
}
export function dsldTypeCode(s) {
  const m = /\[(A\d{4})\]/.exec(s || "");
  return m ? m[1] : null;
}

// product: { name, dsldType, ingredients: [{ name, category }] }  (ingredients in label order)
export function classify(product) {
  const n = normText(product.name);
  const first = (product.ingredients || []).find((i) => !MACRO.test(normText(i.name)));
  const firstName = first ? normText(first.name) : "";
  const ingCats = new Set((product.ingredients || []).map((i) => (i.category || "").toLowerCase()));
  for (const c of CATS) {
    if (c.excludeRes.some((r) => r.test(n))) continue;
    if (c.nameRes.some((r) => r.test(n))) return c.id;
  }
  for (const c of CATS) {
    if (c.dsldTypes && product.dsldType && c.dsldTypes.includes(product.dsldType)) {
      if (c.excludeRes.some((r) => r.test(n))) continue;
      return c.id;
    }
    if (c.firstIngredient && firstName && c.firstIngredient.some((w) => firstName.startsWith(w))) return c.id;
    if (c.ingredientCategory && c.ingredientCategory.some((k) => ingCats.has(k)) && (product.ingredients || []).length <= 3) return c.id;
  }
  return "other";
}

// Nutrition-facts rows that say nothing about what the supplement is.
export const MACRO = /^(calories|total calories|calories from fat|total fat|saturated fat|trans fat|polyunsaturated fat|monounsaturated fat|cholesterol|sodium|potassium|total carbohydrates?|carbohydrates?|dietary fiber|soluble fiber|insoluble fiber|total sugars?|sugars?|added sugars?|sugar alcohols?|protein)$/;

// ---- Label claims -----------------------------------------------------------------------------------
// Statement types that never carry a testing claim (directions, warnings, lot codes).
const SKIP_TYPES = new Set(["Suggested Use", "Precautions", "Product/Version Code"]);

const MARKS = [
  { hint: "nsf-certified-for-sport", re: /certified for sport/ },
  { hint: "nsf-gmp-registration", re: /\bnsf\b.{0,40}\b(gmp|good manufacturing)|\b(gmp|good manufacturing practices?)\b.{0,40}\bnsf\b|\bnsf registered\b|\bnsf\b.{0,25}\b(facility|facilities|plant|manufacturer|manufacturing)\b/, kind: "gmp" },
  { hint: "nsf-contents-certified", re: /\bnsf\b.{0,20}\b(contents? (tested|certified)|ansi 173|173)\b|\bnsf certified\b(?! (for sport|facility|facilities|plant|manufactur|gmp|lab))/ },
  { hint: "informed-sport", re: /\binformed sport\b|\binformed sports\b|informedsport/ },
  { hint: "informed-choice", re: /\binformed choice\b|informedchoice|imformed choice/ },
  { hint: "informed-protein", re: /\binformed protein\b/ },
  { hint: "usp-verified", re: /\busp verified\b|\bverified by usp\b/ },
  { hint: "bscg-certified-drug-free", re: /\bbscg\b.{0,60}\bdrug free\b|\bcertified drug free\b.{0,60}\bbscg\b/ },
  { hint: "bscg-certified-quality", re: /\bbscg\b.{0,60}\bcertified quality\b/ },
  { hint: "bscg", re: /\bbscg\b|banned substances control group/ },
  { hint: "ifos", re: /\bifos\b|international fish oil standards/ },
  { hint: "ikos", re: /\bikos\b|international krill oil standards/ },
  { hint: "iaos", re: /\biaos\b|international algal oil standards/ },
  { hint: "ipro", re: /\bipro\b.{0,40}\b(certified|probiotic|standards?)\b|international probiotic standards/ },
  { hint: "nutrastrong", re: /\bnutrastrong\b/ },
  { hint: "consumerlab-review", re: /consumerlab|\bcl approved\b/ },
  { hint: "labdoor-ranking", re: /\blabdoor\b/ }
];
const TESTING = /\bthird party (tested|testing|lab|laboratory|verified|certified|analy[sz]ed|analysis)|\bindependently (tested|verified|certified|lab tested)|\bindependent (lab|laboratory|third party|testing)|\btested by an? independent|\b(lab|laboratory) tested\b|\btested for (purity|potency|heavy metals|contaminants|banned|identity)|\bbanned substances? (tested|free|screened)|\bpurity tested\b|\bbatch tested\b|\bevery (batch|lot) (is )?tested\b/;
const USP_REF = /\busp\b/;
const GMP = /\bc?gmp\b|good manufacturing practices?|\bfda registered (facility|lab)/;

// Returns [{ kind, hint, text }] for one label statement.
export function claimsFromStatement(type, text) {
  if (!text || SKIP_TYPES.has(type)) return [];
  const n = normText(text);
  if (!n) return [];
  const out = [];
  const seen = new Set();
  for (const m of MARKS) {
    if (m.re.test(n) && !seen.has(m.hint)) {
      // "bscg" generic only when no specific BSCG program matched
      if (m.hint === "bscg" && (seen.has("bscg-certified-drug-free") || seen.has("bscg-certified-quality"))) continue;
      // a Certified for Sport mark also reads "NSF certified"; a GMP registration is not a contents certification
      if (m.hint === "nsf-contents-certified" && (seen.has("nsf-certified-for-sport") || (seen.has("nsf-gmp-registration") && !/contents?/.test(n)))) continue;
      seen.add(m.hint);
      out.push({ kind: m.kind || "certification_mark", hint: m.hint });
    }
  }
  if (TESTING.test(n)) out.push({ kind: "testing", hint: null });
  if (USP_REF.test(n) && !seen.has("usp-verified")) out.push({ kind: "usp_reference", hint: null });
  if (GMP.test(n) && !seen.has("nsf-gmp-registration")) out.push({ kind: "gmp", hint: null });
  return out.map((c) => ({ ...c, text: excerpt(text, c) }));
}

// Keep the stored text short: the sentence around the match, max ~220 chars.
function excerpt(text, claim) {
  const t = String(text).replace(/\s+/g, " ").trim();
  if (t.length <= 220) return t;
  const keys = { "certification_mark": /certif|nsf|informed|usp|bscg|ifos|ikos|iaos|ipro|labdoor|consumerlab|nutrastrong/i, testing: /tested|testing|independent|third/i, usp_reference: /usp/i, gmp: /gmp|good manufacturing|registered/i };
  const re = keys[claim.kind] || /./;
  const m = re.exec(t);
  const at = m ? m.index : 0;
  const start = Math.max(0, at - 90);
  return (start > 0 ? "…" : "") + t.slice(start, start + 220).trim() + (start + 220 < t.length ? "…" : "");
}

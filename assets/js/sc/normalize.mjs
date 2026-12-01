// Supplement Check: text normalization shared by the data pipeline (Node) and the search page (browser).
// The build writes search shards keyed by these tokens and the page tokenizes queries with the same code,
// so the two can never drift apart. No dependencies; plain ES module.

// Words that never narrow a supplement search. Dropped from both the index and queries.
export const STOP = new Set((
  "a an and the of with for by in on to or from plus per x " +
  "mg mcg ug g kg iu oz fl lb lbs ml l ct count pk pack " +
  "capsule capsules caps cap vcaps vcap veggie softgel softgels tablet tablets tabs tab caplet caplets " +
  "serving servings dietary supplement supplements formula product"
).split(" "));

// Phrases written several ways on labels and in searches, folded into one token before splitting.
const COMPOUNDS = [
  [/\bpre\s*-?\s*workouts?\b/g, "preworkout"],
  [/\bpost\s*-?\s*workouts?\b/g, "postworkout"],
  [/\bomega\s*-?\s*(\d)s?\b/g, "omega$1"],
  [/\bco\s*-?\s*q\s*-?\s*10\b/g, "coq10"],
  [/\b(b|d|k)\s+(\d{1,2})\b/g, "$1$2"],
  // "vitamin c" -> "vitaminc", "vitamin d3" -> "vitamind3 d3": one selective word instead of a one-letter one
  [/\bvitamin\s+([a-k])(?:\s*-?\s*(\d{1,2}))?\b/g, (m, l, d) => "vitamin" + l + (d || "") + (d ? " " + l + d : "")],
  [/\bmulti\s*-?\s*vitamins?\b/g, "multivitamin"],
  [/\bmulti\s*-?\s*minerals?\b/g, "multimineral"],
  [/\bbeta\s*-?\s*alanine\b/g, "betaalanine"],
  [/\bl\s+(carnitine|glutamine|theanine|citrulline|arginine|leucine|tyrosine|lysine|glycine)\b/g, "$1"],
  [/\bhydroxymethylbutyrate\b/g, "hmb"],
  [/\be\s*-?\s*lytes?\b/g, "electrolyte"]
];

const LEGAL_SUFFIX = /\b(inc|incorporated|llc|l l c|ltd|limited|co|corp|corporation|company|gmbh|plc|pty|s a|srl|bv|ag)\b/g;

// Lowercase ASCII text: accents stripped, trademark marks removed, "&" read as "and",
// apostrophes dropped (nature's -> natures), everything else non-alphanumeric becomes a space.
export function normText(s) {
  if (s == null) return "";
  let t = String(s).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
  t = t.replace(/[®™©℠]|\((r|tm|c)\)/g, " ").replace(/&/g, " and ").replace(/['’‘`´]/g, "");
  t = t.replace(/[^a-z0-9]+/g, " ").trim();
  for (const [re, to] of COMPOUNDS) t = t.replace(re, to);
  return t.replace(/\s+/g, " ").trim();
}

// Searchable tokens of a string, in order, de-duplicated. Stopwords, single letters and bare numbers are dropped:
// "Creatine Monohydrate 5000 mg" -> ["creatine", "monohydrate"]. Tokens like "d3", "b12", "omega3" stay.
export function tokens(s) {
  const out = [];
  const seen = new Set();
  for (const w of normText(s).split(" ")) {
    if (!w || w.length < 2 || STOP.has(w) || /^\d+$/.test(w) || seen.has(w)) continue;
    seen.add(w);
    out.push(w);
  }
  return out;
}

// Brand names compared across sources: "Thorne Research, Inc." and "THORNE RESEARCH" agree.
export function normBrand(s) {
  let t = normText(s).replace(LEGAL_SUFFIX, " ").replace(/^the\s+/, "");
  return t.replace(/\s+/g, " ").trim();
}

export function slugify(s) {
  return normText(s).replace(/\s+/g, "-").slice(0, 80) || "x";
}

// GTIN / UPC / EAN: digits only, validated by check digit, returned as GTIN-14 (zero-padded) or null.
export function normGtin(s) {
  if (s == null) return null;
  const d = String(s).replace(/\D/g, "");
  if (![8, 12, 13, 14].includes(d.length)) return null;
  const g = d.padStart(14, "0");
  return gtinCheckOk(g) ? g : null;
}
export function gtinCheckOk(g14) {
  let sum = 0;
  for (let i = 0; i < 13; i++) sum += (+g14[i]) * (i % 2 === 0 ? 3 : 1);
  return (10 - (sum % 10)) % 10 === +g14[13];
}
// A query that is a barcode: 8, 12, 13 or 14 digits once spaces and dashes are removed.
export function looksLikeGtin(q) {
  const d = String(q || "").replace(/[\s-]/g, "");
  return /^\d+$/.test(d) && [8, 12, 13, 14].includes(d.length);
}

// Lot / batch numbers as printed ("Lot: C2600929", "c 260-0929") compared case- and punctuation-insensitively.
export function normLot(s) {
  return String(s || "").toUpperCase().replace(/^\s*(LOT|BATCH)\s*(NO\.?|NUMBER|#)?\s*[:#]?\s*/, "").replace(/[^A-Z0-9]/g, "");
}

// 32-bit FNV-1a. Picks the detail shard a product lives in, identically in Node and the browser.
export function fnv1a(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
export const DETAIL_BUCKETS = 512;
export function detailBucket(productId) {
  return (fnv1a(productId) % DETAIL_BUCKETS).toString(36).padStart(2, "0");
}
export function upcBucket(gtin14) { return gtin14.slice(-2); }

// The shard holding a token: the longest key in the manifest that is a prefix of it.
// Returns null when the token is shorter than every key that would cover it (keep typing).
export function shardFor(token, keys) {
  for (let n = Math.min(token.length, 12); n >= 1; n--) {
    const k = token.slice(0, n);
    if (keys.has(k)) return k;
  }
  return null;
}

// Optimal string alignment distance, capped: returns max+1 as soon as it is exceeded.
export function editDistance(a, b, max = 2) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const m = a.length, n = b.length;
  let prev2 = null, prev = new Array(n + 1), cur = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    let best = cur[0];
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev2 = prev; prev = cur; cur = new Array(n + 1);
  }
  return prev[n];
}

// Token-set similarity used by the matcher to *propose* candidates (never to assign certification).
export function jaccard(aTokens, bTokens) {
  const a = new Set(aTokens), b = new Set(bTokens);
  if (!a.size && !b.size) return 1;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

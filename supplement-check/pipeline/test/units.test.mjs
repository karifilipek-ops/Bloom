// Unit tests: normalization, statuses, testing scope, label claims, categories, CSV, submissions.
// All fixtures are synthetic and clearly fictional.
import { test } from "node:test";
import assert from "node:assert/strict";
import { normText, tokens, normBrand, normGtin, normLot, editDistance, shardFor, looksLikeGtin, detailBucket } from "../../../assets/js/sc/normalize.mjs";
import { computeStatus, sourceHealth, combineScope, applicableScope, STATUS } from "../../../assets/js/sc/status.mjs";
import { claimsFromStatement, classify } from "../lib/classify.mjs";
import { parseCsv } from "../lib/csv.mjs";
import { validateSubmission, issueFor, safePublicUrl, createRateLimiter } from "../../../api/_lib/submission.mjs";
import { readFileSync } from "node:fs";

const programs = JSON.parse(readFileSync(new URL("../registry/programs.json", import.meta.url))).programs;
const DAY = 86400000;
const NOW = Date.parse("2026-12-01T00:00:00Z");
const iso = (ms) => new Date(ms).toISOString();

// ---------------------------------------------------------------- normalization
test("normText folds marks, accents, apostrophes and common compounds", () => {
  assert.equal(normText("Nature’s Bounty® Crème"), "natures bounty creme");
  assert.equal(normText("Pre-Workout"), "preworkout");
  assert.equal(normText("Omega-3 Fish Oil"), "omega3 fish oil");
  assert.equal(normText("CoQ-10"), "coq10");
  assert.equal(normText("L-Glutamine"), "glutamine");
});
test("tokens drop stopwords, numbers and single letters; vitamins fold", () => {
  assert.deepEqual(tokens("Creatine Monohydrate 5000 mg Capsules"), ["creatine", "monohydrate"]);
  assert.deepEqual(tokens("Vitamin C 1000 mg"), ["vitaminc"]);
  assert.deepEqual(tokens("Vitamin D-3 5000 IU"), ["vitamind3", "d3"]);
  assert.deepEqual(tokens("vitamin b complex"), ["vitaminb", "complex"]);
});
test("normBrand ignores legal suffixes and leading 'the'", () => {
  assert.equal(normBrand("Testbrand Labs, Inc."), "testbrand labs");
  assert.equal(normBrand("The Fixture Company LLC"), "fixture");
});
test("normGtin validates check digits and pads to GTIN-14", () => {
  assert.equal(normGtin("0 74312 02100 8"), "00074312021008");
  assert.equal(normGtin("074312021009"), null);           // wrong check digit
  assert.equal(normGtin("12345"), null);
  assert.ok(looksLikeGtin("0 74312 02100 8"));
  assert.ok(!looksLikeGtin("creatine 5000"));
});
test("normLot strips labels and punctuation", () => {
  assert.equal(normLot("Lot: c26-009 29"), "C2600929");
  assert.equal(normLot("BATCH # A1"), "A1");
});
test("editDistance handles transpositions and caps", () => {
  assert.equal(editDistance("creatine", "craetine", 2), 1);
  assert.equal(editDistance("magnesium", "magnesuim", 2), 1);
  assert.equal(editDistance("protein", "zinc", 2), 3);
});
test("shardFor picks the longest manifest key", () => {
  const keys = new Set(["cr", "cre", "crea", "pr"]);
  assert.equal(shardFor("creatine", keys), "crea");
  assert.equal(shardFor("pro", keys), "pr");
  assert.equal(shardFor("zz", keys), null);
});
test("detailBucket is stable", () => {
  assert.equal(detailBucket("n1001"), detailBucket("n1001"));
  assert.match(detailBucket("n1001"), /^[0-9a-z]{2}$/);
});

// ---------------------------------------------------------------- statuses
const fresh = { integrated: true, certificationSource: true, lastSuccess: iso(NOW - 2 * DAY), staleAfterDays: 21, hardLimitDays: 90, appliesTo: { categories: "*" } };
const ctx = (sources) => ({ now: NOW, sources, programs: Object.fromEntries(Object.entries(programs).map(([k, p]) => [k, { countsAsCertification: p.countsAsCertification }])) });
const cert = (over = {}) => ({ programId: "nsf-certified-for-sport", sourceId: "nsf-sport", status: "active", ...over });

test("current certification from a fresh source -> certified", () => {
  const r = computeStatus({ category: "creatine", certs: [cert()] }, ctx({ "nsf-sport": fresh }));
  assert.equal(r.status, STATUS.CERTIFIED);
  assert.equal(r.stale, false);
});
test("stale source keeps certification but flags it; beyond the hard limit it becomes previously certified", () => {
  const stale = { ...fresh, lastSuccess: iso(NOW - 30 * DAY) };
  const r1 = computeStatus({ category: "creatine", certs: [cert()] }, ctx({ "nsf-sport": stale }));
  assert.equal(r1.status, STATUS.CERTIFIED);
  assert.equal(r1.stale, true);
  const old = { ...fresh, lastSuccess: iso(NOW - 120 * DAY) };
  const r2 = computeStatus({ category: "creatine", certs: [cert()] }, ctx({ "nsf-sport": old }));
  assert.equal(r2.status, STATUS.PREVIOUSLY);
  assert.deepEqual(r2.reasons, ["unconfirmable"]);
});
test("expired, withdrawn and no-longer-listed records are previously certified, never 'failed'", () => {
  for (const status of ["expired", "withdrawn", "not_listed", "suspended"]) {
    const r = computeStatus({ category: "creatine", certs: [cert({ status })] }, ctx({ "nsf-sport": fresh }));
    assert.equal(r.status, STATUS.PREVIOUSLY, status);
  }
  const past = computeStatus({ category: "creatine", certs: [cert({ expiresOn: "2026-01-01" })] }, ctx({ "nsf-sport": fresh }));
  assert.equal(past.status, STATUS.PREVIOUSLY);
});
test("facility GMP registration never counts as product certification", () => {
  const r = computeStatus({ category: "creatine", certs: [cert({ programId: "nsf-gmp-registration" })] }, ctx({ "nsf-sport": fresh }));
  assert.notEqual(r.status, STATUS.CERTIFIED);
  assert.notEqual(r.status, STATUS.PREVIOUSLY);
});
test("authenticated lab report -> lab verified; unauthenticated does nothing", () => {
  assert.equal(computeStatus({ labs: [{ authenticated: true }] }, ctx({})).status, STATUS.LAB_VERIFIED);
  assert.equal(computeStatus({ labs: [{ authenticated: false }] }, ctx({})).status, STATUS.UNAVAILABLE);
});
test("label marks and testing claims -> manufacturer claim; GMP or USP-grade mentions alone do not", () => {
  assert.equal(computeStatus({ claims: [{ kind: "certification_mark" }] }, ctx({})).status, STATUS.CLAIM);
  assert.equal(computeStatus({ claims: [{ kind: "testing" }] }, ctx({})).status, STATUS.CLAIM);
  assert.equal(computeStatus({ claims: [{ kind: "gmp" }, { kind: "usp_reference" }] }, ctx({})).status, STATUS.UNAVAILABLE);
});
test("nothing found is 'none found' only when a relevant connected source was actually checked", () => {
  assert.equal(computeStatus({ category: "creatine" }, ctx({})).status, STATUS.UNAVAILABLE);
  assert.equal(computeStatus({ category: "creatine" }, ctx({ "nsf-sport": { ...fresh, integrated: false } })).status, STATUS.UNAVAILABLE);
  assert.equal(computeStatus({ category: "creatine" }, ctx({ "nsf-sport": fresh })).status, STATUS.NONE);
  const fishOnly = { ...fresh, appliesTo: { categories: ["fish-oil"] } };
  assert.equal(computeStatus({ category: "creatine" }, ctx({ ifos: fishOnly })).status, STATUS.UNAVAILABLE);
  const expired = { ...fresh, lastSuccess: iso(NOW - 200 * DAY) };
  assert.equal(computeStatus({ category: "creatine" }, ctx({ "nsf-sport": expired })).status, STATUS.UNAVAILABLE);
});
test("sourceHealth thresholds", () => {
  assert.equal(sourceHealth(fresh, NOW), "fresh");
  assert.equal(sourceHealth({ ...fresh, lastSuccess: iso(NOW - 25 * DAY) }, NOW), "stale");
  assert.equal(sourceHealth({ ...fresh, lastSuccess: iso(NOW - 95 * DAY) }, NOW), "expired");
  assert.equal(sourceHealth({ ...fresh, integrated: false }, NOW), "none");
});

// ---------------------------------------------------------------- testing scope
test("Informed Sport covers prohibited substances and every batch, not heavy metals or label accuracy", () => {
  const rows = Object.fromEntries(combineScope({ category: "protein", form: "powder" }, ["informed-sport"], programs).map((r) => [r.id, r.state]));
  assert.equal(rows.prohibited_substances, "covered");
  assert.equal(rows.batch_specific, "covered");
  assert.equal(rows.heavy_metals, "not_covered");
  assert.equal(rows.label_accuracy, "not_covered");
  assert.equal(rows.dissolution, undefined);   // not applicable to powders
});
test("combined scope: covered if any program documents it; unknown stays unknown", () => {
  const rows = Object.fromEntries(combineScope({ category: "fish-oil", form: "softgel" }, ["informed-sport", "usp-verified"], programs).map((r) => [r.id, r.state]));
  assert.equal(rows.heavy_metals, "covered");          // USP
  assert.equal(rows.prohibited_substances, "covered"); // Informed Sport
  assert.equal(rows.microbial, "unknown");             // USP unknown, Informed Sport not covered -> unknown
  assert.equal(rows.oxidation, "unknown");
});
test("no current program -> every row unknown, never not-covered", () => {
  assert.ok(combineScope({ category: "creatine", form: "powder" }, [], programs).every((r) => r.state === "unknown"));
});
test("oxidation applies to oils only; dissolution to solid doses only", () => {
  const ids = (p) => applicableScope(p).map((s) => s.id);
  assert.ok(ids({ category: "fish-oil", form: "softgel" }).includes("oxidation"));
  assert.ok(!ids({ category: "creatine", form: "powder" }).includes("oxidation"));
  assert.ok(!ids({ category: "creatine", form: "powder" }).includes("dissolution"));
  assert.ok(ids({ category: "magnesium", form: "capsule" }).includes("dissolution"));
});
test("every reviewed program cites a dated source for each covered row", () => {
  for (const [id, p] of Object.entries(programs)) {
    if (p.reviewStatus !== "reviewed") continue;
    assert.ok(p.sources.every((s) => s.url && s.retrieved), id);
    for (const [k, v] of Object.entries(p.scope)) assert.ok(["covered", "not_covered", "unknown"].includes(v.state), `${id}.${k}`);
  }
});

// ---------------------------------------------------------------- label claims & categories
const kinds = (t) => claimsFromStatement("Seals/Symbols", t).map((c) => c.kind + ":" + (c.hint || ""));
test("certification marks on labels are recognised by program", () => {
  assert.deepEqual(kinds("NSF(R) Certified for Sport(R)"), ["certification_mark:nsf-certified-for-sport"]);
  assert.deepEqual(kinds("Tested & Certified INFORMED SPORT.COM"), ["certification_mark:informed-sport"]);
  assert.deepEqual(kinds("Informed Choice"), ["certification_mark:informed-choice"]);
  assert.deepEqual(kinds("USP Verified Dietary Supplement"), ["certification_mark:usp-verified"]);
  assert.deepEqual(kinds("IFOS 5 star certified"), ["certification_mark:ifos"]);
});
test("facility statements are GMP, not product certification", () => {
  assert.deepEqual(kinds("MADE IN A cGMP AND NSF(R) CERTIFIED FACILITY"), ["gmp:nsf-gmp-registration"]);
  assert.deepEqual(kinds("Made in an NSF registered facility"), ["gmp:nsf-gmp-registration"]);
  assert.deepEqual(kinds("Manufactured following Good Manufacturing Practices"), ["gmp:"]);
});
test("'USP grade' is a USP reference, not USP Verified", () => {
  assert.deepEqual(kinds("Made with USP grade ingredients"), ["usp_reference:"]);
});
test("generic testing claims", () => {
  assert.deepEqual(kinds("Third-party tested for purity and potency"), ["testing:"]);
  assert.deepEqual(kinds("Clinically studied ingredient"), []);
  assert.deepEqual(claimsFromStatement("Precautions", "Third party tested"), []);   // directions/warnings ignored
});
test("categories: first matching rule wins, combinations land sensibly", () => {
  const c = (name, extra = {}) => classify({ name, dsldType: null, ingredients: [], ...extra });
  assert.equal(c("Pre-Workout Blast with Creatine"), "pre-workout");
  assert.equal(c("Creatine Monohydrate"), "creatine");
  assert.equal(c("Whey Isolate Chocolate"), "protein");
  assert.equal(c("Collagen Protein Bar"), "other");
  assert.equal(c("Prenatal Multivitamin with DHA"), "multivitamin");
  assert.equal(c("Calcium Magnesium Zinc with D3"), "other");
  assert.equal(c("Vitamin D3 5000 IU"), "vitamin-d");
  assert.equal(c("Zinc Amino Acid Chelate"), "other");
  assert.equal(c("Skin Hydration Complex"), "other");
  assert.equal(c("Stress Formula", { ingredients: [{ name: "Creatine monohydrate", category: "non-nutrient/non-botanical" }] }), "creatine");
});

// ---------------------------------------------------------------- CSV
test("CSV parser handles quotes, embedded newlines, CRLF and empty fields", () => {
  const rows = [...parseCsv('a,b,c\r\n1,"x, ""y""",\r\n2,"multi\nline",z\n')];
  assert.deepEqual(rows, [{ a: "1", b: 'x, "y"', c: "" }, { a: "2", b: "multi\nline", c: "z" }]);
});

// ---------------------------------------------------------------- submissions
test("submission validation: required fields, safe links, spam traps", () => {
  const ok = validateSubmission({ brand: "Fixture Nutrition", product: "Creatine", productUrl: "https://example.com/p", upc: "0 74312 02100 8", elapsedMs: 9000 });
  assert.ok(ok.ok);
  assert.equal(ok.value.upc, "074312021008");
  assert.ok(!validateSubmission({ brand: "", product: "x", elapsedMs: 9000 }).ok);
  assert.ok(validateSubmission({ brand: "a", product: "b", website: "spam", elapsedMs: 9000 }).spam);
  assert.ok(validateSubmission({ brand: "a", product: "b", elapsedMs: 300 }).spam);
  for (const bad of ["javascript:alert(1)", "http://localhost/x", "http://10.0.0.1/", "https://user:pw@example.com/", "http://example.com:8080/", "ftp://example.com/"]) {
    assert.equal(safePublicUrl(bad).ok, false, bad);
  }
  assert.ok(!validateSubmission({ brand: "a", product: "b", evidenceUrl: "javascript:alert(1)", elapsedMs: 9000 }).ok);
});
test("review issue text can't inject markup or mentions", () => {
  const v = validateSubmission({ brand: "@someone `x`", product: "<img src=x>", elapsedMs: 9000 }).value;
  const issue = issueFor(v, "2026-12-01T00:00:00Z");
  assert.ok(!issue.title.includes("@"));
  assert.ok(issue.body.includes("`@someone 'x'`"));
  assert.ok(issue.body.includes("`<img src=x>`"));
});
test("rate limiter allows a few, then blocks within the window", () => {
  const lim = createRateLimiter({ max: 2, windowMs: 1000 });
  assert.ok(lim("k", 0)); assert.ok(lim("k", 10)); assert.ok(!lim("k", 20)); assert.ok(lim("k", 2000));
});

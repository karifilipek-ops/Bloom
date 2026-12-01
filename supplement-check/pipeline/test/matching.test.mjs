// Entity resolution and sync guardrails. Synthetic data only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchRecord, flavorConflict } from "../lib/match.mjs";
import { normalizeFeed, mergeSnapshot } from "../adapters/feed.mjs";
import { normBrand, normText } from "../../../assets/js/sc/normalize.mjs";
import { GTIN } from "./fixtures/make.mjs";

const P = [
  { id: "n1", brand: "Fixture Nutrition", name: "Whey Isolate Chocolate", form: "powder" },
  { id: "n2", brand: "Fixture Nutrition", name: "Whey Isolate Vanilla", form: "powder" },
  { id: "n3", brand: "Fixture Nutrition", name: "Creatine Monohydrate", form: "powder" },
  { id: "n4", brand: "Fixture Nutrition", name: "Creatine Monohydrate", form: "capsule" },
  { id: "n5", brand: "Other Brand", name: "Creatine Monohydrate", form: "powder" },
  { id: "n6", brand: "Fixture Nutrition", name: "Creatine Monohydrate Plus", form: "powder" }
].map((p) => ({ ...p, norm_name: normText(p.name) }));
const gt = { [GTIN.creatine300.padStart(14, "0")]: ["n3"], [GTIN.wheyVan.padStart(14, "0")]: ["n2"], "00000000000017": ["n3", "n5"] };
const catalog = {
  product: (id) => P.find((p) => p.id === id) || null,
  byGtin: (g) => (gt[g] || []).map((id) => P.find((p) => p.id === id)),
  byBrandNorm: (n) => P.filter((p) => normBrand(p.brand) === n)
};
const rec = (o) => ({ sourceId: "nsf-sport", key: "k", brand: "Fixture Nutrition", name: "x", flavor: null, form: null, gtins: [], ...o });
const none = new Map();

test("exact GTIN + agreeing brand -> automatic match", () => {
  const m = matchRecord(rec({ name: "Creatine", gtins: [GTIN.creatine300.padStart(14, "0")] }), catalog, none);
  assert.equal(m.decision, "auto_match"); assert.equal(m.productId, "n3"); assert.equal(m.method, "gtin");
});
test("GTIN with a different brand goes to review", () => {
  const m = matchRecord(rec({ brand: "Someone Else", name: "Creatine", gtins: [GTIN.creatine300.padStart(14, "0")] }), catalog, none);
  assert.equal(m.decision, "needs_review"); assert.equal(m.productId, null);
});
test("GTIN whose product is a different flavour goes to review", () => {
  const m = matchRecord(rec({ name: "Whey Isolate", flavor: "Chocolate", gtins: [GTIN.wheyVan.padStart(14, "0")] }), catalog, none);
  assert.equal(m.decision, "needs_review");
});
test("GTIN shared by several products goes to review", () => {
  assert.equal(matchRecord(rec({ gtins: ["00000000000017"] }), catalog, none).decision, "needs_review");
});
test("exact name including flavour -> that flavour only", () => {
  const m = matchRecord(rec({ name: "Whey Isolate", flavor: "Chocolate" }), catalog, none);
  assert.equal(m.decision, "auto_match"); assert.equal(m.productId, "n1");
});
test("same name but different form is never auto-matched", () => {
  const m = matchRecord(rec({ name: "Creatine Monohydrate", form: "capsule" }), catalog, none);
  assert.equal(m.productId, "n4");
  const both = matchRecord(rec({ name: "Creatine Monohydrate" }), catalog, none);   // form unknown: two candidates
  assert.equal(both.decision, "needs_review");
});
test("similar names are candidates for a person, never an automatic match", () => {
  const m = matchRecord(rec({ name: "Creatine Monohydrate Powder Unflavored", form: "powder" }), catalog, none);
  assert.equal(m.decision, "needs_review"); assert.equal(m.productId, null);
  assert.ok(m.candidates.some((c) => c.productId === "n3"));
});
test("a brand-mate's product is not a match for another product", () => {
  const m = matchRecord(rec({ name: "Whey Isolate Strawberry" }), catalog, none);
  assert.notEqual(m.decision, "auto_match");
  assert.ok(m.candidates.every((c) => c.notes.includes("flavour differs") || c.score < 1));
});
test("no similar product from the brand -> kept as its own product", () => {
  const m = matchRecord(rec({ brand: "Unlisted Co", name: "Mystery Protein" }), catalog, none);
  assert.equal(m.decision, "new_product");
});
test("recorded human decisions win and are reopened if the product disappears", () => {
  const d = new Map([["nsf-sport|k", { decision: "manual_match", product_id: "n6", decided_by: "reviewer" }]]);
  assert.equal(matchRecord(rec({ name: "anything" }), catalog, d).productId, "n6");
  const gone = new Map([["nsf-sport|k", { decision: "manual_match", product_id: "n999", decided_by: "reviewer" }]]);
  assert.equal(matchRecord(rec({ name: "Creatine Monohydrate Plus" }), catalog, gone).decision, "needs_review");
  const rej = new Map([["nsf-sport|k", { decision: "reject", decided_by: "reviewer" }]]);
  assert.equal(matchRecord(rec({ name: "Creatine Monohydrate", form: "powder" }), catalog, rej).productId, null);
});
test("flavour conflict detection", () => {
  assert.ok(flavorConflict("whey chocolate", "whey vanilla"));
  assert.ok(!flavorConflict("whey chocolate", "whey"));
  assert.ok(!flavorConflict("whey cookies and cream", "whey cookies cream"));
});

// ---------------------------------------------------------------- feed validation & snapshots
const allowed = { sourceId: "nsf-sport", allowedPrograms: ["nsf-certified-for-sport"] };
const row = (i, o = {}) => ({ id: "R" + i, brand: "Fixture Nutrition", product: "Product " + i, program: "nsf-certified-for-sport", status: "active", url: "https://example.org/" + i, ...o });

test("feed validation reports bad rows instead of dropping them silently", () => {
  const { records, errors } = normalizeFeed([row(1), row(2, { gtins: ["123"] }), row(3, { program: "made-up" }), row(4, { url: "javascript:x" }), row(1)], allowed);
  assert.equal(records.length, 1);
  assert.equal(errors.length, 4);
});
const pull = (n, now, extra = {}) => {
  const { records, errors } = normalizeFeed(Array.from({ length: n }, (_, i) => row(i, extra[i] || {})), allowed);
  return { records, errors, total: n };
};
test("merge: add, change, unchanged; idempotent on identical input", () => {
  const a = mergeSnapshot(null, pull(30), { now: "2026-11-01T00:00:00Z" });
  assert.equal(a.diff.added.length, 30);
  const b = mergeSnapshot(a.next, pull(30), { now: "2026-11-08T00:00:00Z" });
  assert.equal(b.diff.unchanged, 30);
  assert.equal(b.next.records.R0.firstSeen, "2026-11-01T00:00:00Z");
  assert.equal(b.next.records.R0.lastSeen, "2026-11-08T00:00:00Z");
  const c = mergeSnapshot(b.next, pull(30, null, { 3: { status: "withdrawn" } }), { now: "2026-11-15T00:00:00Z" });
  assert.deepEqual(c.diff.changed, ["R3"]);
  assert.equal(c.next.records.R3.data.status, "withdrawn");
  assert.equal(c.next.records.R3.history.length, 1);
});
test("a partial pull is blocked and nothing changes", () => {
  const a = mergeSnapshot(null, pull(30), { now: "2026-11-01T00:00:00Z" });
  const b = mergeSnapshot(a.next, pull(10), { now: "2026-11-08T00:00:00Z" });
  assert.ok(b.blocked);
  assert.equal(b.next, undefined);
  const forced = mergeSnapshot(a.next, pull(10), { now: "2026-11-08T00:00:00Z", allowShrink: true });
  assert.ok(forced.next);
});
test("a pull with too many invalid rows is blocked", () => {
  const p = normalizeFeed([row(1), row(2, { url: "nope" }), row(3, { url: "nope" })], allowed);
  assert.ok(mergeSnapshot(null, { ...p, total: 3 }, { now: "2026-11-01T00:00:00Z" }).blocked);
});
test("disappearing records: missing first, 'not listed' only after 2 pulls and 14 days, never deleted", () => {
  let s = mergeSnapshot(null, pull(30), { now: "2026-11-01T00:00:00Z" }).next;
  const without = (now) => mergeSnapshot(s, { ...pull(29), total: 29 }, { now });
  let r = without("2026-11-02T00:00:00Z"); s = r.next;
  assert.equal(s.records.R29.sourceStatus, "missing");
  r = without("2026-11-05T00:00:00Z"); s = r.next;
  assert.equal(s.records.R29.sourceStatus, "missing");          // 2 pulls but only 3 days
  r = without("2026-11-20T00:00:00Z"); s = r.next;
  assert.equal(s.records.R29.sourceStatus, "not_listed");
  assert.deepEqual(r.diff.notListed, ["R29"]);
  assert.ok(s.records.R29.data);                                 // original record kept
  r = mergeSnapshot(s, pull(30), { now: "2026-11-27T00:00:00Z" });
  assert.equal(r.next.records.R29.sourceStatus, "listed");
  assert.deepEqual(r.diff.returned, ["R29"]);
});

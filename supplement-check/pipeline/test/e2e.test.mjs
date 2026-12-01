// End to end: synthetic NIH export + synthetic certification feed -> CLI import & build -> search the output
// with the same engine the page uses. Runs entirely in a temp directory; touches no real state or data.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, cpSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { dsldZip, nsfFeed, GTIN } from "./fixtures/make.mjs";
import { createSearch } from "../../../assets/js/sc/search.mjs";
import { computeStatus } from "../../../assets/js/sc/status.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, "..", "cli.mjs");
const T = mkdtempSync(join(tmpdir(), "sc-e2e-"));
const env = { ...process.env, SC_STATE_DIR: join(T, "state"), SC_CACHE_DIR: join(T, "cache"), SC_DATA_DIR: join(T, "out", "data"), SC_REGISTRY_DIR: join(T, "registry") };
const cli = (...args) => {
  try { return { code: 0, out: execFileSync(process.execPath, ["--no-warnings", CLI, ...args], { env, encoding: "utf8" }) }; }
  catch (e) { return { code: e.status, out: (e.stdout || "") + (e.stderr || "") }; }
};
const readJ = (p) => JSON.parse(readFileSync(p, "utf8"));

let S;
before(() => {
  for (const d of ["state", "cache", "registry", "out"]) mkdirSync(join(T, d), { recursive: true });
  cpSync(join(HERE, "..", "registry"), join(T, "registry"), { recursive: true });
  // Simulate a registry that has granted an authorized feed (test only).
  const sources = readJ(join(T, "registry", "sources.json"));
  sources.sources["nsf-sport"].integration = { status: "integrated", method: "authorized_feed", adapter: "feed" };
  writeFileSync(join(T, "registry", "sources.json"), JSON.stringify(sources));
  writeFileSync(join(T, "cache", "dsld-csv.zip"), dsldZip());
  writeFileSync(join(T, "state", "dsld.json"), JSON.stringify({ labels: 10, onMarket: 9, lastSuccess: new Date().toISOString(), remote: { lastModified: "test" } }));
  writeFileSync(join(T, "feed.json"), JSON.stringify(nsfFeed()));
  const imp = cli("import", "nsf-sport", join(T, "feed.json"));
  assert.equal(imp.code, 0, imp.out);
  S = createSearch({ base: join(T, "out", "data") + "/", fetchJson: async (p) => { if (!existsSync(p)) { const e = new Error("404"); e.status = 404; throw e; } return readJ(p); } });
});

test("feed import refuses data without a stated authorization", () => {
  const f = nsfFeed(); delete f.authorization;
  writeFileSync(join(T, "noauth.json"), JSON.stringify(f));
  const r = cli("import", "nsf-sport", join(T, "noauth.json"), "--dry-run");
  assert.notEqual(r.code, 0);
  assert.match(r.out, /authoriz/);
});

test("currently certified product, matched by barcode, with its tested batch", async () => {
  const d = await S.product("n1001");
  assert.equal(d.s, "C");
  assert.equal(d.ce[0].pr, "nsf-certified-for-sport");
  assert.equal(d.ce[0].mm, "gtin");
  assert.deepEqual(d.ce[0].lots.map((l) => l.lot), ["FX-1001-A"]);
  assert.equal(d.v.length, 2, "both label versions (300 g and 600 g) belong to the product");
});

test("different flavour of the same product is not certified", async () => {
  assert.equal((await S.product("n1003")).s, "C");                       // chocolate: certified
  const r = await S.search("fixture whey vanilla");
  const van = r.results.find((x) => x.id === "n1004");
  assert.ok(van);
  assert.equal(van.status, "none_found");                                // checked, not found — not "uncertified"
});

test("different formulation (capsules) is not certified", async () => {
  const r = await S.search("fixture creatine");
  const caps = r.results.find((x) => x.id === "n1010");
  assert.equal(caps.status, "none_found");
  assert.equal(r.results.find((x) => x.id === "n1001").status, "certified");
});

test("brand with certified and uncertified products shows each product's own status", async () => {
  const b = await S.brandProducts("fixture-nutrition");
  const st = Object.fromEntries(b.products.map((p) => [p.id, p.status]));
  assert.equal(st.n1001, "certified");
  assert.equal(st.n1003, "certified");
  assert.equal(st.n1004, "none_found");
  assert.equal(st.n1010, "none_found");
  assert.equal(st.n1008, undefined, "off-market labels are not in the catalog");
});

test("uncertain match stays separate and goes to review; label mark stays a claim", async () => {
  const q = readJ(join(T, "state", "review-queue.json"));
  const item = q.items.find((i) => i.key === "F3");
  assert.ok(item, "F3 queued for review");
  assert.ok(item.candidates.some((c) => c.productId === "n1006"));
  const fish = await S.product("n1006");
  assert.equal(fish.s, "M", "label shows the NSF mark but the certification is not transferred");
  const own = await S.product("c-nsf-sport-f3");
  assert.equal(own.s, "C", "the certification is still findable under the certifier's name");
});

test("certification with no NIH record is preserved and searchable", async () => {
  const r = await S.search("mystery protein");
  assert.equal(r.results[0].id, "c-nsf-sport-f4");
  assert.equal(r.results[0].status, "certified");
});

test("expired certification -> previously certified", async () => {
  assert.equal((await S.product("n1005")).s, "P");
});

test("label claims: facility GMP is not a certification claim; USP mention is not USP Verified", async () => {
  const whey = await S.product("n1003");
  assert.ok(whey.cl.some((c) => c[0] === "gmp" && c[1] === "nsf-gmp-registration"));
  assert.ok(!whey.cl.some((c) => c[0] === "certification_mark"));
  const d3 = await S.product("n1009");
  assert.ok(d3.cl.some((c) => c[0] === "usp_reference"));
  assert.ok(!d3.cl.some((c) => c[1] === "usp-verified"));
});

test("barcode lookup finds the product from either label version", async () => {
  for (const g of [GTIN.creatine300, GTIN.creatine600]) {
    const r = await S.search(g);
    assert.equal(r.kind, "gtin");
    assert.deepEqual(r.results.map((x) => x.id), ["n1001"]);
  }
  assert.equal((await S.search("999990000019")).valid, false, "bad check digit");
});

test("tested lot lookup", async () => {
  assert.deepEqual((await S.lotLookup("fx 1001 a")).map((x) => x[0]), ["n1001"]);
  assert.deepEqual(await S.lotLookup("NOPE123"), []);
});

test("misspellings and categories", async () => {
  const r = await S.search("createne");
  assert.ok(r.corrections.length);
  assert.ok(r.results.some((x) => x.id === "n1001"));
  assert.equal(r.category.id, "creatine");
  const browse = await S.browse("creatine");
  assert.ok(browse.some((x) => x.id === "n1001" && x.status === "certified"));
  assert.ok(!browse.some((x) => x.status === "none_found" || x.status === "unavailable"));
  assert.equal((await S.search("pre workout")).results[0].category, "pre-workout");
});

test("statuses go stale with time even if no rebuild happens", async () => {
  const meta = readJ(join(T, "out", "data", "meta.json"));
  const programs = readJ(join(T, "out", "data", "programs.json")).programs;
  const d = await S.product("n1001");
  const certs = d.ce.map((c) => ({ programId: c.pr, sourceId: c.so, status: c.st }));
  const ctx = (days) => ({ now: Date.parse(meta.sources["nsf-sport"].lastSuccess) + days * 86400000, sources: meta.sources, programs });
  assert.equal(computeStatus({ category: "creatine", certs }, ctx(1)).status, "certified");
  assert.equal(computeStatus({ category: "creatine", certs }, ctx(30)).stale, true);
  assert.equal(computeStatus({ category: "creatine", certs }, ctx(120)).status, "previously_certified");
});

test("a failed or partial import keeps the last good data", async () => {
  const before = readFileSync(join(T, "state", "certifications", "nsf-sport.json"), "utf8");
  writeFileSync(join(T, "bad.json"), JSON.stringify({ ...nsfFeed(), records: nsfFeed().records.map((r) => ({ ...r, url: "not a url" })) }));
  const r = cli("import", "nsf-sport", join(T, "bad.json"));
  assert.notEqual(r.code, 0);
  assert.equal(readFileSync(join(T, "state", "certifications", "nsf-sport.json"), "utf8"), before);
  const runs = readFileSync(join(T, "state", "sync-runs.ndjson"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(runs.at(-1).status, "blocked");
});

test("dry run changes nothing", () => {
  const before = readFileSync(join(T, "state", "certifications", "nsf-sport.json"), "utf8");
  writeFileSync(join(T, "fewer.json"), JSON.stringify(nsfFeed({ drop: ["F2"] })));
  const r = cli("import", "nsf-sport", join(T, "fewer.json"), "--dry-run");
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /"missing":1/);
  assert.equal(readFileSync(join(T, "state", "certifications", "nsf-sport.json"), "utf8"), before);
});

test("a disappearing record is not treated as revoked", async () => {
  writeFileSync(join(T, "fewer.json"), JSON.stringify(nsfFeed({ drop: ["F2"] })));
  assert.equal(cli("import", "nsf-sport", join(T, "fewer.json")).code, 0);
  const d = await (createSearch({ base: join(T, "out", "data") + "/", fetchJson: async (p) => readJ(p) })).product("n1003");
  assert.equal(d.s, "C", "still shown as current while it is only 'missing'");
  assert.equal(d.ce[0].ss, "missing");
});

test("matching decisions are logged; sitemap lists only pages with evidence", () => {
  const log = readFileSync(join(T, "state", "match-decisions.ndjson"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.ok(log.some((d) => d.source_key === "F1" && d.decision === "auto_match" && d.method === "gtin"));
  const sm = readFileSync(join(T, "out", "sitemap.xml"), "utf8");
  assert.match(sm, /\?p=n1001/);
  assert.doesNotMatch(sm, /\?p=n1004/);
});

test("check command validates registries, snapshots and lab reports", () => {
  const r = cli("check");
  assert.equal(r.code, 0, r.out);
});

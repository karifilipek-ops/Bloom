// Build: rebuild the working database from the NIH export + committed state, resolve certification records to
// products, compute every product's verification status, and write the static files the search page reads.
//
// Output (supplement-check/data/, served as static files by the existing host; no server, no per-keystroke API):
//   meta.json          sources, their health and dates; counts; attribution
//   programs.json      methodology registry (what each certification covers, with citations)
//   lex.json           brands, categories, spelling vocabulary, search-shard manifest, synonyms
//   s/<prefix>.json    search shards: products with an indexed word starting with <prefix>
//   d/<bucket>.json    product detail for products that carry any evidence (claims, certifications, lab reports)
//   u/<nn>.json        barcode (GTIN-14) -> products
//   b/<prefix>.json    tested lot numbers -> products (only when a source publishes lots)
//   c/<category>.json  products with independent evidence, per category (for browsing)
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { openDb, tx } from "./db.mjs";
import { CACHE_DIR, DATA_DIR, STATE_DIR, paths, readJson, readNdjson, appendNdjson, writeJsonAtomic, isoNow, registry } from "./state.mjs";
import { parseDsld, loadDsld } from "../adapters/dsld.mjs";
import { loadLabReports, resolveLabReportProduct } from "../adapters/lab-reports.mjs";
import { matchRecord, certOnlyProductId } from "./match.mjs";
import { classify, CATEGORY_LABELS, MACRO } from "./classify.mjs";
import { tokens, normText, normBrand, slugify, detailBucket, upcBucket, normLot } from "../../../assets/js/sc/normalize.mjs";
import { computeStatus, STATUS_CODE, STATUS_META, combineScope } from "../../../assets/js/sc/status.mjs";

export const SITE_ORIGIN = process.env.SC_SITE_ORIGIN || "https://www.trainbloom.com";
const MAX_SHARD_DOCS = 900;    // split a prefix shard further once it would list more products than this
const MAX_DEPTH = 8;           // longest shard prefix
const TOKEN_CAP = 800;         // a word on more products than this ("calcium", "extract") indexes only its top 800 by evidence
const VOCAB_SIZE = 9000;
// Ingredient words that say nothing on their own ("root extract powder"): not indexed from ingredient lists.
const ING_GENERIC = new Set("extract root leaf leaves seed seeds fruit flower bark herb whole powder oil juice concentrate standardized complex blend proprietary natural organic hcl acid as from aerial parts rhizome berry stem stems".split(" "));

export async function build({ now = new Date(), log = console.log, dbPath = join(CACHE_DIR, "supplement-check.db"), outDir = DATA_DIR, zipPath = join(CACHE_DIR, "dsld-csv.zip") } = {}) {
  const nowIso = isoNow(now);
  const nowMs = now.getTime();
  mkdirSync(CACHE_DIR, { recursive: true });
  for (const s of ["", "-wal", "-shm"]) rmSync(dbPath + s, { force: true });
  const db = openDb(dbPath);

  const sourcesReg = registry.sources();
  const progReg = registry.programs();
  const syn = registry.synonyms();
  const dsldMeta = readJson(paths.dsldMeta());

  // registries -> tables
  tx(db, () => {
    const o = db.prepare("INSERT INTO cert_orgs (id, name, url) VALUES (?, ?, ?)");
    for (const [id, x] of Object.entries(progReg.orgs)) o.run(id, x.name, x.url);
    const p = db.prepare("INSERT INTO cert_programs (id, org_id, name, level, counts_as_certification, methodology_json) VALUES (?, ?, ?, ?, ?, ?)");
    for (const [id, x] of Object.entries(progReg.programs)) p.run(id, x.org, x.name, x.level, x.countsAsCertification ? 1 : 0, JSON.stringify(x));
  });

  // 1. catalog from NIH DSLD
  if (!existsSync(zipPath)) throw new Error("No NIH DSLD export in the cache. Run `node cli.mjs sync dsld` first.");
  const { labels } = parseDsld(zipPath, { log });
  const dsldStats = tx(db, () => loadDsld(db, labels));
  log(`build: ${dsldStats.products} products from ${labels.size} on-market NIH labels, ${dsldStats.brands} brands`);

  // in-memory catalog view for the matcher
  const brandRows = db.prepare("SELECT id, name, norm, slug FROM brands").all();
  const brandById = new Map(brandRows.map((b) => [b.id, b]));
  const brandByNorm = new Map(brandRows.map((b) => [b.norm, b]));
  const productRows = db.prepare("SELECT id, brand_id, name, norm_name, form, category, origin FROM products").all();
  const products = new Map();
  const byBrand = new Map();
  for (const p of productRows) {
    const prod = { ...p, brand: brandById.get(p.brand_id).name };
    products.set(p.id, prod);
    if (!byBrand.has(p.brand_id)) byBrand.set(p.brand_id, []);
    byBrand.get(p.brand_id).push(prod);
  }
  const gtinIdx = new Map();
  for (const r of db.prepare("SELECT value, product_id FROM product_identifiers WHERE kind = 'gtin'").all()) {
    if (!gtinIdx.has(r.value)) gtinIdx.set(r.value, []);
    gtinIdx.get(r.value).push(r.product_id);
  }
  const catalog = {
    product: (id) => products.get(id) || null,
    byGtin: (g) => (gtinIdx.get(g) || []).map((id) => products.get(id)).filter(Boolean),
    byBrandNorm: (n) => { const b = brandByNorm.get(n); return b ? byBrand.get(b.id) || [] : []; },
    normBrand, normText
  };

  // 2. certification sources (committed snapshots of authorized feeds / approved imports)
  const decisionsLog = readNdjson(paths.decisions());
  const decisions = new Map();
  for (const d of decisionsLog) decisions.set(d.source_id + "|" + d.source_key, d);
  const newDecisions = [];
  const reviewItems = [];
  const sourceHealthInput = {};
  const insBrand = db.prepare("INSERT INTO brands (name, norm, slug) VALUES (?, ?, ?)");
  const insProduct = db.prepare("INSERT INTO products (id, brand_id, name, norm_name, form, flavor, category, market, origin) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
  const insSource = db.prepare("INSERT INTO sources (id, name, integration_status, last_success, registry_json) VALUES (?, ?, ?, ?, ?)");
  const insRec = db.prepare("INSERT INTO source_records (source_id, source_key, url, record_json, record_hash, first_seen, last_seen, last_retrieved, source_status, missing_since) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  const insCert = db.prepare("INSERT INTO product_certifications (product_id, source_record_id, program_id, status, covered_flavors, covered_markets, certified_on, expires_on, verified_on, verification_url, verification_method, match_confidence, match_method) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  const insLot = db.prepare("INSERT INTO tested_batches (certification_id, lot, lot_norm, tested_on, result, report_url) VALUES (?, ?, ?, ?, ?, ?)");
  const insIdent = db.prepare("INSERT OR IGNORE INTO product_identifiers (kind, value, product_id) VALUES (?, ?, ?)");

  let certCount = 0;
  tx(db, () => {
    for (const [sid, s] of Object.entries(sourcesReg)) {
      const snap = s.certificationSource ? readJson(paths.snapshot(sid)) : null;
      const integrated = s.integration.status === "integrated" && (!s.certificationSource || !!snap);
      const lastSuccess = sid === "nih-dsld" ? (dsldMeta && dsldMeta.lastSuccess) : snap ? snap.lastSuccess : null;
      insSource.run(sid, s.name, s.integration.status, lastSuccess || null, JSON.stringify(s));
      sourceHealthInput[sid] = {
        integrated, lastSuccess, certificationSource: !!s.certificationSource,
        staleAfterDays: s.refresh.staleAfterDays, hardLimitDays: s.refresh.hardLimitDays,
        appliesTo: s.appliesTo || { categories: "*", markets: "*" }
      };
      if (!snap) continue;
      if (s.integration.status !== "integrated") log(`build: WARNING snapshot present for ${sid} but registry says ${s.integration.status}; it is loaded but the source is shown as not integrated`);
      for (const [key, entry] of Object.entries(snap.records)) {
        const rec = entry.data;
        const m = matchRecord({ ...rec, sourceId: sid, key }, catalog, decisions);
        let pid = m.productId;
        if (!pid) {
          pid = certOnlyProductId(sid, key);
          if (!products.has(pid)) {
            const nb = normBrand(rec.brand);
            let b = brandByNorm.get(nb);
            if (!b) {
              const r = insBrand.run(rec.brand, nb, slugify(nb) + (brandRows.some((x) => x.slug === slugify(nb)) ? "-" + sid : ""));
              b = { id: Number(r.lastInsertRowid), name: rec.brand, norm: nb, slug: slugify(nb) };
              brandByNorm.set(nb, b); brandById.set(b.id, b);
            }
            const fullName = rec.flavor && !normText(rec.name).includes(normText(rec.flavor)) ? rec.name + " " + rec.flavor : rec.name;
            const category = classify({ name: fullName, dsldType: null, ingredients: [] });
            insProduct.run(pid, b.id, fullName, normText(fullName), rec.form, rec.flavor, category, (rec.markets && rec.markets[0]) || "US", sid);
            const prod = { id: pid, brand_id: b.id, name: fullName, norm_name: normText(fullName), form: rec.form, category, origin: sid, brand: b.name };
            products.set(pid, prod);
            for (const g of rec.gtins || []) insIdent.run("gtin", g, pid);
          }
        }
        insIdent.run(sid, key, pid);
        const r = insRec.run(sid, key, rec.url, JSON.stringify(rec), entry.hash, entry.firstSeen, entry.lastSeen, snap.lastSuccess, entry.sourceStatus, entry.missingSince || null);
        const status = entry.sourceStatus === "not_listed" ? "not_listed" : rec.status;
        const c = insCert.run(pid, Number(r.lastInsertRowid), rec.program, status, rec.flavor ? JSON.stringify([rec.flavor]) : null, JSON.stringify(rec.markets || []), rec.certifiedOn, rec.expiresOn, entry.lastSeen, rec.url, "authorized_feed", m.confidence ?? 1, m.method);
        for (const l of rec.lots || []) insLot.run(Number(c.lastInsertRowid), l.lot, normLot(l.lot), l.testedOn, l.result, l.reportUrl);
        certCount++;
        const last = decisions.get(sid + "|" + key);
        if (m.decision === "needs_review") {
          reviewItems.push({ id: "match:" + sid + ":" + key, kind: "match", source: sid, key, record: { brand: rec.brand, product: rec.name, flavor: rec.flavor, form: rec.form, gtins: rec.gtins, url: rec.url, program: rec.program }, reasons: m.reasons, candidates: m.candidates, shownAs: pid, since: (last && last.decision === "needs_review" && last.decided_at) || nowIso });
        }
        if (!last || last.decision !== m.decision || (last.product_id || null) !== (m.productId || null)) {
          if (m.method !== "manual") newDecisions.push({ id: sid + ":" + key + ":" + nowIso, source_id: sid, source_key: key, product_id: m.productId || null, decision: m.decision, confidence: m.confidence ?? null, method: m.method, reasons: m.reasons, decided_by: "pipeline", decided_at: nowIso });
        }
      }
    }
  });
  if (certCount) log(`build: ${certCount} certification records loaded, ${reviewItems.length} need review`);

  // 3. lab reports reviewed by BodyMath
  const { reports, errors: labErrors } = loadLabReports();
  for (const e of labErrors) log(`build: lab report ${e.file} rejected: ${e.errors.join("; ")}`);
  const labsByProduct = new Map();
  for (const r of reports) {
    const pid = resolveLabReportProduct(r, catalog);
    if (!pid) { reviewItems.push({ id: "lab:" + r.id, kind: "lab_report", reasons: ["product could not be resolved exactly"], record: r.product }); continue; }
    if (!labsByProduct.has(pid)) labsByProduct.set(pid, []);
    labsByProduct.get(pid).push(r);
  }

  // 4. evidence per product + status
  const certRows = db.prepare(`SELECT pc.*, sr.source_id, sr.source_key, sr.first_seen, sr.last_seen, sr.source_status, sr.missing_since FROM product_certifications pc JOIN source_records sr ON sr.id = pc.source_record_id`).all();
  const lotRows = db.prepare("SELECT * FROM tested_batches").all();
  const lotsByCert = new Map();
  for (const l of lotRows) { if (!lotsByCert.has(l.certification_id)) lotsByCert.set(l.certification_id, []); lotsByCert.get(l.certification_id).push(l); }
  const certsByProduct = new Map();
  for (const c of certRows) {
    if (!certsByProduct.has(c.product_id)) certsByProduct.set(c.product_id, []);
    certsByProduct.get(c.product_id).push(c);
  }
  const claimsByProduct = new Map();
  for (const c of db.prepare("SELECT product_id, dsld_id, kind, program_hint, text, label_date FROM label_claims ORDER BY label_date DESC, dsld_id DESC").all()) {
    if (!claimsByProduct.has(c.product_id)) claimsByProduct.set(c.product_id, []);
    claimsByProduct.get(c.product_id).push(c);
  }
  const variants = new Map();
  for (const v of db.prepare("SELECT product_id, dsld_id, net_contents, gtin, upc_raw, entry_date FROM product_variants ORDER BY entry_date DESC, dsld_id DESC").all()) {
    if (!variants.has(v.product_id)) variants.set(v.product_id, []);
    variants.get(v.product_id).push(v);
  }
  const ingredients = new Map();
  const ingCount = new Map();
  for (const i of db.prepare("SELECT product_id, name, category FROM product_ingredients ORDER BY product_id, ord").all()) {
    if (!ingredients.has(i.product_id)) ingredients.set(i.product_id, []);
    if (!MACRO.test(normText(i.name))) ingCount.set(i.product_id, (ingCount.get(i.product_id) || 0) + 1);
    const list = ingredients.get(i.product_id);
    if (list.length < 3 && !MACRO.test(normText(i.name)) && (i.category || "") !== "blend") list.push(i.name);
  }
  const mfrs = new Map();
  for (const m of db.prepare("SELECT pm.product_id, m.name FROM product_manufacturers pm JOIN manufacturers m ON m.id = pm.manufacturer_id").all()) {
    if (!mfrs.has(m.product_id)) mfrs.set(m.product_id, []);
    if (mfrs.get(m.product_id).length < 2) mfrs.get(m.product_id).push(m.name);
  }

  const programsCtx = Object.fromEntries(Object.entries(progReg.programs).map(([id, p]) => [id, { countsAsCertification: p.countsAsCertification }]));
  const ctx = { now: nowMs, sources: sourceHealthInput, programs: programsCtx };
  const programIds = Object.keys(progReg.programs);
  const progIndex = new Map(programIds.map((id, i) => [id, i]));

  const out = [];
  for (const p of products.values()) {
    const certs = (certsByProduct.get(p.id) || []).map((c) => ({
      programId: c.program_id, sourceId: c.source_id, status: c.status, firstSeen: c.first_seen, lastSeen: c.last_seen,
      expiresOn: c.expires_on, certifiedOn: c.certified_on, url: c.verification_url, sourceStatus: c.source_status,
      missingSince: c.missing_since, matchMethod: c.match_method, matchConfidence: c.match_confidence,
      flavors: c.covered_flavors ? JSON.parse(c.covered_flavors) : null, markets: c.covered_markets ? JSON.parse(c.covered_markets) : null,
      lots: (lotsByCert.get(c.id) || []).map((l) => ({ lot: l.lot, testedOn: l.tested_on, result: l.result, reportUrl: l.report_url }))
    }));
    const claims = claimsByProduct.get(p.id) || [];
    const labs = labsByProduct.get(p.id) || [];
    const st = computeStatus({ category: p.category, market: "US", certs, labs: labs.map((l) => ({ authenticated: l.authenticated, reportDate: l.report.date })), claims }, ctx);
    out.push({ p, certs, claims, labs, st });
  }

  // 5. write outputs to a fresh directory, then swap it in (a failed build never leaves half-written data)
  const tmp = outDir + ".next";
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  const write = (rel, obj) => { const f = join(tmp, rel); mkdirSync(join(f, ".."), { recursive: true }); writeFileSync(f, JSON.stringify(obj)); };

  const brandList = [...brandById.values()].sort((a, b) => a.norm.localeCompare(b.norm));
  const brandIdx = new Map(brandList.map((b, i) => [b.id, i]));
  const catIds = Object.keys(CATEGORY_LABELS);
  const catIdx = new Map(catIds.map((c, i) => [c, i]));
  const brandCounts = new Map(), brandEvidence = new Map(), catCounts = new Map(), catVerified = new Map();
  const statusCounts = {};
  const vocab = new Map();
  const shardDocs = new Map();     // token -> Set(doc index)
  const docs = [];
  const docPrio = [];
  const upc = new Map();
  const lots = new Map();
  const detail = new Map();
  const browse = new Map();

  for (const { p, certs, claims, labs, st } of out) {
    const code = STATUS_CODE[st.status];
    statusCounts[st.status] = (statusCounts[st.status] || 0) + 1;
    brandCounts.set(p.brand_id, (brandCounts.get(p.brand_id) || 0) + 1);
    catCounts.set(p.category, (catCounts.get(p.category) || 0) + 1);
    const evidence = ["C", "L", "P"].includes(code);
    if (evidence) {
      brandEvidence.set(p.brand_id, (brandEvidence.get(p.brand_id) || 0) + 1);
      catVerified.set(p.category, (catVerified.get(p.category) || 0) + 1);
    }
    const vs = variants.get(p.id) || [];
    const progs = [...new Set(st.current.map((c) => progIndex.get(c.programId)))].sort((a, b) => a - b);
    let flags = 0;
    if (vs.some((v) => v.gtin)) flags |= 1;
    if (claims.some((c) => c.kind === "testing" || c.kind === "certification_mark")) flags |= 2;
    if (st.stale) flags |= 4;
    if (p.origin !== "dsld") flags |= 8;
    if (certs.some((c) => c.lots.length)) flags |= 16;

    const brand = brandById.get(p.brand_id);
    const nameT = tokens(p.name), brandT = tokens(brand.name);
    const extra = new Set();
    // The first listed ingredient describes what a product is ("Stress Formula" whose first ingredient is
    // ashwagandha); deeper ingredients of multi-ingredient products mostly add noise ("vitamin c" in every multi).
    const ings = ingredients.get(p.id) || [];
    if (ings.length && (ingCount.get(p.id) || 0) <= 4) for (const t of tokens(ings[0])) if (!ING_GENERIC.has(t) && t.length >= 3 && extra.size < 3) extra.add(t);
    if (p.category !== "other") for (const t of tokens(CATEGORY_LABELS[p.category])) extra.add(t);
    if (p.category === "fish-oil") extra.add("omega3");
    const all = new Set([...nameT, ...brandT, ...extra]);
    for (const t of nameT) extra.delete(t);
    for (const t of brandT) extra.delete(t);
    for (const t of all) vocab.set(t, (vocab.get(t) || 0) + 1);

    const di = docs.length;
    // "id|name|brand index|category index|status code|flags|program indexes|extra tokens"
    docs.push([p.id, p.name.replace(/\|/g, "/"), brandIdx.get(p.brand_id), catIdx.get(p.category), code, flags, progs.join(","), [...extra].join(" ")].join("|"));
    docPrio.push(STATUS_META_RANK(code) * 1e6 + (flags & 2 ? 5e5 : 0) + Math.min(vs.length, 50) * 1e3 - Math.min(p.name.length, 999));
    for (const t of all) {
      if (!shardDocs.has(t)) shardDocs.set(t, []);
      shardDocs.get(t).push(di);
    }

    for (const v of vs) if (v.gtin) {
      const k = upcBucket(v.gtin);
      if (!upc.has(k)) upc.set(k, {});
      const m = upc.get(k);
      if (!m[v.gtin]) m[v.gtin] = p.id;
      else if (!String(m[v.gtin]).split(" ").includes(p.id)) m[v.gtin] += " " + p.id;
    }
    for (const c of certs) for (const l of c.lots) {
      const ln = normLot(l.lot);
      const k = ln.slice(0, 2);
      if (!lots.has(k)) lots.set(k, {});
      (lots.get(k)[ln] ||= []).push([p.id, c.programId, l.lot, l.testedOn]);
    }

    // Products with no evidence at all get no detail record: the page shows their NIH label live and computes
    // their status from the source list (keeps the published data small).
    const hasDetail = certs.length || labs.length || claims.some((c) => c.kind !== "gmp") || p.origin !== "dsld";
    if (hasDetail) {
      const b = detailBucket(p.id);
      if (!detail.has(b)) detail.set(b, {});
      detail.get(b)[p.id] = {
        n: p.name, b: brand.name, bs: brand.slug, c: p.category, f: p.form || null, o: p.origin,
        s: code, ...(st.stale ? { stale: 1 } : {}),
        v: vs.slice(0, 12).map((v) => [v.dsld_id, v.net_contents, v.gtin, v.entry_date]),
        ...(mfrs.get(p.id) ? { mf: mfrs.get(p.id) } : {}),
        ...(claims.length ? { cl: claims.slice(0, 12).map((c) => [c.kind, c.program_hint, c.kind === "gmp" ? "" : c.kind === "usp_reference" ? c.text.slice(0, 160) : c.text, c.dsld_id, c.label_date]) } : {}),
        ...(certs.length ? { ce: certs.map((c) => ({ pr: c.programId, so: c.sourceId, st: c.status, ss: c.sourceStatus, fs: c.firstSeen, ls: c.lastSeen, ms: c.missingSince, co: c.certifiedOn, ex: c.expiresOn, url: c.url, mm: c.matchMethod, fl: c.flavors, mk: c.markets, lots: c.lots })) } : {}),
        ...(labs.length ? { lr: labs.map((l) => ({ id: l.id, lab: l.lab, report: l.report, auth: { method: l.authentication.method, on: l.authentication.on }, ok: l.authenticated, results: l.results || [] })) } : {})
      };
    }
    if (code !== "U" && code !== "N") {
      if (!browse.has(p.category)) browse.set(p.category, []);
      browse.get(p.category).push([p.id, p.name, brandIdx.get(p.brand_id), code, progs.join(","), flags]);
    }
  }

  // certified alternatives: same category, independently certified, never the product itself
  const certifiedByCat = new Map();
  for (const { p, st } of out) if (st.status === "certified") {
    if (!certifiedByCat.has(p.category)) certifiedByCat.set(p.category, []);
    certifiedByCat.get(p.category).push(p.id);
  }
  for (const bucket of detail.values()) for (const [pid, d] of Object.entries(bucket)) {
    const alts = (certifiedByCat.get(d.c) || []).filter((x) => x !== pid).slice(0, 6);
    if (alts.length && d.c !== "other") d.alt = alts;
  }

  // search shards: adaptive prefixes so no shard lists more than MAX_SHARD_DOCS products.
  // keys[prefix] = n  -> complete shard: every product with a word starting with prefix (n products)
  // keys[prefix] = -n -> exact shard: only words exactly equal to prefix (n products); longer words are deeper
  const trunc = {};
  for (const [t, list] of shardDocs) {
    if (list.length <= TOKEN_CAP) continue;
    trunc[t] = list.length;
    shardDocs.set(t, list.sort((a, b) => docPrio[b] - docPrio[a]).slice(0, TOKEN_CAP));
  }
  const keys = {};
  const tokenList = [...shardDocs.keys()].sort();
  const docsOf = (toks) => { const set = new Set(); for (const t of toks) for (const d of shardDocs.get(t)) set.add(d); return [...set].sort((a, b) => a - b); };
  function assign(prefix, toks) {
    const all = docsOf(toks);
    const deeper = toks.filter((t) => t.length > prefix.length);
    if (all.length <= MAX_SHARD_DOCS || prefix.length >= MAX_DEPTH || !deeper.length) {
      keys[prefix] = all.length;
      write(`s/${prefix}.json`, { k: prefix, d: all.map((i) => docs[i]) });
      return;
    }
    const exact = docsOf(toks.filter((t) => t.length === prefix.length));
    keys[prefix] = -exact.length;
    if (exact.length) write(`s/${prefix}.json`, { k: prefix, exact: 1, d: exact.map((i) => docs[i]) });
    const groups = new Map();
    for (const t of deeper) { const k = t.slice(0, prefix.length + 1); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); }
    for (const [k, ts] of groups) assign(k, ts);
  }
  const top = new Map();
  for (const t of tokenList) { const k = t.slice(0, 2); if (!top.has(k)) top.set(k, []); top.get(k).push(t); }
  for (const [k, ts] of top) assign(k, ts);

  for (const [k, m] of upc) write(`u/${k}.json`, m);
  for (const [k, m] of lots) write(`b/${k}.json`, m);
  for (const [k, m] of detail) write(`d/${k}.json`, m);
  for (const c of catIds) {
    const list = (browse.get(c) || []).sort((a, b) => STATUS_META_RANK(b[3]) - STATUS_META_RANK(a[3]) || a[1].localeCompare(b[1]));
    write(`c/${c}.json`, list);
  }

  const vocabList = [...vocab.entries()].filter(([t]) => t.length >= 3 && !/^\d/.test(t)).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, VOCAB_SIZE).map(([t]) => t);
  write("lex.json", {
    v: 1,
    brands: brandList.map((b) => [b.name, b.slug, brandCounts.get(b.id) || 0, brandEvidence.get(b.id) || 0]),
    cats: catIds.map((c) => [c, CATEGORY_LABELS[c], catCounts.get(c) || 0, catVerified.get(c) || 0]),
    programs: programIds,
    keys,
    trunc,
    vocab: vocabList,
    syn: { misspellings: syn.misspellings, categoryWords: syn.categoryWords }
  });

  write("programs.json", {
    orgs: progReg.orgs,
    programs: Object.fromEntries(Object.entries(progReg.programs).map(([id, p]) => [id, {
      org: p.org, name: p.name, level: p.level, countsAsCertification: p.countsAsCertification, reviewStatus: p.reviewStatus, reviewed: p.reviewed,
      verificationMethod: p.verificationMethod, batchModel: p.batchModel || null, sources: p.sources, scope: p.scope, means: p.means, doesNotMean: p.doesNotMean
    }]))
  });

  const syncRuns = readNdjson(paths.syncRuns());
  const lastRun = (sid) => [...syncRuns].reverse().find((r) => r.source_id === sid) || null;
  write("meta.json", {
    v: 1,
    generatedAt: nowIso,
    siteOrigin: SITE_ORIGIN,
    counts: { products: out.length, brands: brandList.length, byStatus: statusCounts, withGtin: [...upc.values()].reduce((n, m) => n + Object.keys(m).length, 0) },
    dsld: dsldMeta ? { exportLastModified: dsldMeta.remote && dsldMeta.remote.lastModified, labels: dsldMeta.labels, onMarket: dsldMeta.onMarket, lastSuccess: dsldMeta.lastSuccess, lastChecked: dsldMeta.lastChecked } : null,
    attribution: sourcesReg["nih-dsld"].access.attribution,
    sources: Object.fromEntries(Object.entries(sourcesReg).map(([id, s]) => {
      const run = lastRun(id);
      return [id, {
        name: s.name, org: s.org || null, role: s.role || (s.certificationSource ? "certification" : "other"),
        certificationSource: !!s.certificationSource, integration: s.integration.status, reason: s.integration.reason || null,
        integrated: sourceHealthInput[id].integrated, lastSuccess: sourceHealthInput[id].lastSuccess || null,
        lastRun: run ? { at: run.finished_at || run.started_at, status: run.status } : null,
        staleAfterDays: s.refresh.staleAfterDays, hardLimitDays: s.refresh.hardLimitDays, expectedDays: s.refresh.expectedDays,
        appliesTo: sourceHealthInput[id].appliesTo, programs: s.programs || [],
        homeUrl: s.homeUrl || null, searchUrl: s.searchUrl || null,
        productLevel: !!(s.data && s.data.productLevel), batchLevel: s.data ? s.data.batchLevel : null
      }];
    }))
  });

  rmSync(outDir, { recursive: true, force: true });
  renameSync(tmp, outDir);

  // Sitemap: only pages with independent evidence (no thin "nothing found" pages). Products with a current
  // certification, a verified lab report or a past certification; categories with 3+ verified products;
  // brands with any verified product.
  const urls = [`${SITE_ORIGIN}/supplement-check/`, `${SITE_ORIGIN}/supplement-check/methodology/`];
  for (const c of catIds) if ((catVerified.get(c) || 0) >= 3) urls.push(`${SITE_ORIGIN}/supplement-check/?c=${c}`);
  for (const b of brandList) if (brandEvidence.get(b.id)) urls.push(`${SITE_ORIGIN}/supplement-check/?b=${encodeURIComponent(b.slug)}`);
  for (const { p, st } of out) if (["certified", "lab_verified", "previously_certified"].includes(st.status)) urls.push(`${SITE_ORIGIN}/supplement-check/?p=${encodeURIComponent(p.id)}`);
  const xmlEsc = (u) => u.replace(/&/g, "&amp;");
  writeFileSync(join(outDir, "..", "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.slice(0, 50000).map((u) => `  <url><loc>${xmlEsc(u)}</loc></url>`).join("\n")}\n</urlset>\n`);

  writeJsonAtomic(paths.reviewQueue(), { generatedAt: nowIso, items: reviewItems });
  appendNdjson(paths.decisions(), newDecisions);
  db.close();
  const size = dirSize(outDir);
  log(`build: wrote ${size.files} files, ${(size.bytes / 1e6).toFixed(1)} MB to ${outDir}`);
  log(`build: statuses ${JSON.stringify(statusCounts)}`);
  return { statusCounts, files: size.files, bytes: size.bytes, review: reviewItems.length };
}

function STATUS_META_RANK(code) {
  const map = { C: "certified", L: "lab_verified", P: "previously_certified", M: "manufacturer_claim", N: "none_found", U: "unavailable" };
  return STATUS_META[map[code]].rank;
}

function dirSize(dir) {
  let files = 0, bytes = 0;
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    const s = statSync(p);
    if (s.isDirectory()) { const r = dirSize(p); files += r.files; bytes += r.bytes; } else { files++; bytes += s.size; }
  }
  return { files, bytes };
}

export { combineScope };

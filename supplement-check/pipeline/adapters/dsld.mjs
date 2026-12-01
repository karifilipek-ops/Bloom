// NIH Dietary Supplement Label Database adapter (integrated).
// Source: the public-domain (CC0) bulk CSV export. Checked weekly by ETag; downloaded only when NIH publishes a
// new file. The export is the product catalog: it never establishes testing or certification on its own.
import { createWriteStream, existsSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { join } from "node:path";
import { openZip } from "../lib/zip.mjs";
import { parseCsv, csvHeader } from "../lib/csv.mjs";
import { normBrand, normText, normGtin, slugify } from "../../../assets/js/sc/normalize.mjs";
import { classify, claimsFromStatement, dsldTypeCode, formFromDsld } from "../lib/classify.mjs";

export const DSLD_CSV_URL = "https://api.ods.od.nih.gov/dsld/s3/data/DSLD-full-database-CSV.zip";
export const DSLD_LABEL_URL = (id) => "https://dsld.od.nih.gov/label/" + id;

const REQUIRED = {
  ProductOverview: ["DSLD ID", "Product Name", "Brand Name", "Bar Code", "Net Contents", "Serving Size", "Product Type [LanguaL]", "Supplement Form [LanguaL]", "Date Entered into DSLD", "Market Status"],
  DietarySupplementFacts: ["DSLD ID", "Ingredient", "DSLD Ingredient Categories", "Amount Per Serving", "Amount Per Serving Unit"],
  LabelStatements: ["DSLD ID", "Statement Type", "Statement"],
  CompanyInformation: ["DSLD ID", "Company Name", "City", "State", "Country", "Manufacturer"]
};

// Step 1: make sure .cache holds the current export. Returns { zipPath, remote, changed }.
export async function fetchDsld({ cacheDir, prevMeta, force = false, log = console.log }) {
  const head = await fetch(DSLD_CSV_URL, { method: "HEAD" });
  if (!head.ok) throw new Error("DSLD HEAD failed: HTTP " + head.status);
  const remote = {
    etag: head.headers.get("etag"),
    lastModified: head.headers.get("last-modified"),
    bytes: +head.headers.get("content-length") || null
  };
  const zipPath = join(cacheDir, "dsld-csv.zip");
  const cacheMetaPath = join(cacheDir, "dsld-csv.meta.json");
  const cached = existsSync(cacheMetaPath) && existsSync(zipPath) ? JSON.parse(readFileSync(cacheMetaPath, "utf8")) : null;
  const changed = !prevMeta || prevMeta.etag !== remote.etag;
  if (cached && cached.etag === remote.etag && !force) {
    log(`dsld: cached export is current (${remote.lastModified})`);
    return { zipPath, remote, changed };
  }
  log(`dsld: downloading export (${remote.bytes ? (remote.bytes / 1e6).toFixed(0) + " MB" : "size unknown"}, ${remote.lastModified})`);
  const part = zipPath + ".part";
  const res = await fetch(DSLD_CSV_URL);
  if (!res.ok || !res.body) throw new Error("DSLD download failed: HTTP " + res.status);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(part));
  const got = statSync(part).size;
  if (remote.bytes && got !== remote.bytes) {
    unlinkSync(part);
    throw new Error(`DSLD download incomplete: ${got} of ${remote.bytes} bytes`);
  }
  renameSync(part, zipPath);
  writeFileSync(cacheMetaPath, JSON.stringify(remote, null, 2));
  return { zipPath, remote, changed };
}

// Step 2: parse the export (validating its structure) into plain JS structures. Pure apart from reading the zip.
export function parseDsld(zipPath, { log = console.log } = {}) {
  const zip = openZip(zipPath);
  const files = (prefix) => zip.entries.filter((e) => e.name.split("/").pop().startsWith(prefix + "_") && e.name.endsWith(".csv"));
  const read = (e) => zip.read(e).toString("utf8");

  for (const [prefix, cols] of Object.entries(REQUIRED)) {
    const fs = files(prefix);
    if (!fs.length) throw new Error(`DSLD export is missing ${prefix}_*.csv`);
    const header = csvHeader(read(fs[0]).slice(0, 4000));
    const missing = cols.filter((c) => !header.includes(c));
    if (missing.length) throw new Error(`DSLD ${prefix} columns changed; missing: ${missing.join(", ")}`);
  }

  const labels = new Map();      // dsldId -> label (on market only)
  let total = 0;
  for (const e of files("ProductOverview")) {
    for (const r of parseCsv(read(e))) {
      total++;
      if (r["Market Status"] !== "On Market") continue;
      const id = +r["DSLD ID"];
      if (!id || !r["Product Name"] || !r["Brand Name"]) continue;
      labels.set(id, {
        id,
        name: r["Product Name"].trim(),
        brand: r["Brand Name"].trim(),
        upcRaw: (r["Bar Code"] || "").trim(),
        netContents: (r["Net Contents"] || "").trim(),
        servingSize: (r["Serving Size"] || "").trim(),
        dsldType: dsldTypeCode(r["Product Type [LanguaL]"]),
        form: formFromDsld(r["Supplement Form [LanguaL]"]),
        entryDate: (r["Date Entered into DSLD"] || "").trim(),
        ingredients: [],
        claims: [],
        versionCode: null,
        manufacturers: []
      });
    }
  }
  log(`dsld: ${total} labels, ${labels.size} on market`);

  for (const e of files("DietarySupplementFacts")) {
    for (const r of parseCsv(read(e))) {
      const l = labels.get(+r["DSLD ID"]);
      if (!l || l.ingredients.length >= 40) continue;
      const name = (r["Ingredient"] || "").trim();
      if (!name || l.ingredients.some((i) => i.name === name)) continue;
      l.ingredients.push({ name, category: (r["DSLD Ingredient Categories"] || "").trim(), amount: (r["Amount Per Serving"] || "").trim(), unit: (r["Amount Per Serving Unit"] || "").trim() });
    }
  }

  let claimCount = 0;
  for (const e of files("LabelStatements")) {
    for (const r of parseCsv(read(e))) {
      const l = labels.get(+r["DSLD ID"]);
      if (!l) continue;
      const type = r["Statement Type"] || "";
      if (type === "Product/Version Code" && !l.versionCode) l.versionCode = (r["Statement"] || "").slice(0, 80);
      for (const c of claimsFromStatement(type, r["Statement"])) {
        if (l.claims.some((x) => x.kind === c.kind && x.hint === c.hint)) continue;
        l.claims.push({ ...c, statementType: type || null });
        claimCount++;
      }
    }
  }
  log(`dsld: ${claimCount} testing/certification/GMP statements found on on-market labels`);

  for (const e of files("CompanyInformation")) {
    for (const r of parseCsv(read(e))) {
      const l = labels.get(+r["DSLD ID"]);
      if (!l || r["Manufacturer"] !== "yes" || !r["Company Name"]) continue;
      if (l.manufacturers.length < 3) l.manufacturers.push({ name: r["Company Name"].trim(), city: r["City"] || "", state: r["State"] || "", country: r["Country"] || "" });
    }
  }
  return { total, labels };
}

// Step 3: group label versions into products and write them to the database.
// A product = brand + exact normalized name + form. Different flavours, formulations or forms stay separate.
export function loadDsld(db, labels) {
  const groups = new Map();
  for (const l of labels.values()) {
    const key = normBrand(l.brand) + "|" + normText(l.name) + "|" + (l.form || "");
    if (!normBrand(l.brand) || !normText(l.name)) continue;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = []));
    g.push(l);
  }

  const brandIds = new Map();
  const brandSpellings = new Map();
  for (const l of labels.values()) {
    const nb = normBrand(l.brand);
    if (!nb) continue;
    const m = brandSpellings.get(nb) || new Map();
    m.set(l.brand, (m.get(l.brand) || 0) + 1);
    brandSpellings.set(nb, m);
  }
  const insBrand = db.prepare("INSERT INTO brands (name, norm, slug) VALUES (?, ?, ?)");
  const usedSlugs = new Set();
  for (const [nb, spellings] of brandSpellings) {
    const name = [...spellings.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
    let slug = slugify(nb), k = 2;
    while (usedSlugs.has(slug)) slug = slugify(nb) + "-" + k++;
    usedSlugs.add(slug);
    const r = insBrand.run(name, nb, slug);
    brandIds.set(nb, Number(r.lastInsertRowid));
  }

  const insProduct = db.prepare("INSERT INTO products (id, brand_id, name, norm_name, form, flavor, category, market, origin) VALUES (?, ?, ?, ?, ?, NULL, ?, 'US', 'dsld')");
  const insVariant = db.prepare("INSERT INTO product_variants (product_id, dsld_id, net_contents, serving_size, upc_raw, gtin, market_status, entry_date, version_code) VALUES (?, ?, ?, ?, ?, ?, 'On Market', ?, ?)");
  const insIdent = db.prepare("INSERT OR IGNORE INTO product_identifiers (kind, value, product_id) VALUES (?, ?, ?)");
  const insIng = db.prepare("INSERT INTO product_ingredients (product_id, ord, name, category, amount, unit) VALUES (?, ?, ?, ?, ?, ?)");
  const insClaim = db.prepare("INSERT INTO label_claims (product_id, dsld_id, kind, program_hint, statement_type, text, label_date) VALUES (?, ?, ?, ?, ?, ?, ?)");
  const insMfr = db.prepare("INSERT INTO manufacturers (name, norm, city, state, country) VALUES (?, ?, ?, ?, ?) ON CONFLICT (norm, city, state, country) DO UPDATE SET name = name RETURNING id");
  const insPM = db.prepare("INSERT OR IGNORE INTO product_manufacturers (product_id, manufacturer_id, role) VALUES (?, ?, 'manufacturer')");

  let products = 0, gtins = 0;
  for (const g of groups.values()) {
    g.sort((a, b) => a.id - b.id);
    const latest = g.reduce((a, b) => (b.entryDate > a.entryDate || (b.entryDate === a.entryDate && b.id > a.id) ? b : a));
    const pid = "n" + g[0].id;
    const nb = normBrand(latest.brand);
    const category = classify({ name: latest.name, dsldType: latest.dsldType, ingredients: latest.ingredients });
    insProduct.run(pid, brandIds.get(nb), latest.name, normText(latest.name), latest.form, category);
    products++;
    for (const l of g) {
      const gtin = normGtin(l.upcRaw);
      insVariant.run(pid, l.id, l.netContents || null, l.servingSize || null, l.upcRaw || null, gtin, l.entryDate || null, l.versionCode);
      insIdent.run("dsld", String(l.id), pid);
      if (gtin) { insIdent.run("gtin", gtin, pid); gtins++; }
      const seen = new Set();
      for (const c of l.claims) {
        const k = c.kind + "|" + (c.hint || "") + "|" + c.text;
        if (seen.has(k)) continue;
        seen.add(k);
        insClaim.run(pid, l.id, c.kind, c.hint, c.statementType, c.text, l.entryDate || null);
      }
      for (const m of l.manufacturers) {
        const row = insMfr.get(m.name, normBrand(m.name), m.city, m.state, m.country);
        insPM.run(pid, row.id);
      }
    }
    latest.ingredients.forEach((i, ord) => insIng.run(pid, ord, i.name, i.category || null, i.amount || null, i.unit || null));
  }
  return { products, gtins, brands: brandIds.size };
}

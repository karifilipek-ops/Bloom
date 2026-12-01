// Synthetic fixtures for tests only: a tiny NIH-DSLD-shaped CSV export and a certification feed.
// Every brand, product, barcode and lot here is fictional ("Fixture Nutrition", "Testbrand Labs", …).
import { crc32 } from "node:zlib";
import { toCsv } from "../../lib/csv.mjs";

export function upc(eleven) {          // append the UPC-A check digit
  const d = String(eleven).split("").map(Number);
  let s = 0;
  d.forEach((x, i) => (s += x * (i % 2 === 0 ? 3 : 1)));
  return String(eleven) + ((10 - (s % 10)) % 10);
}

// Minimal "stored" ZIP writer, so the real zip reader is exercised.
export function makeZip(files) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const { name, data } of files) {
    const nameBuf = Buffer.from(name), body = Buffer.from(data), crc = crc32(body);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(body.length, 22); lh.writeUInt16LE(nameBuf.length, 26);
    locals.push(lh, nameBuf, body);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(body.length, 24); ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    centrals.push(ch, nameBuf);
    offset += 30 + nameBuf.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

export const GTIN = {
  creatine300: upc("99999000001"),
  creatine600: upc("99999000002"),
  wheyChoc: upc("99999000003"),
  wheyVan: upc("99999000004"),
  fishOil: upc("99999000006"),
  caps: upc("99999000010")
};

const LABELS = [
  // id, name, brand, upc, net, form, type, date, status
  [1001, "Creatine Monohydrate", "Fixture Nutrition", GTIN.creatine300, "300 g", "Powder [E0162]", "Non-Nutrient/Non-Botanical [A1309]", "2024-01-10", "On Market"],
  [1002, "Creatine Monohydrate", "Fixture Nutrition", GTIN.creatine600, "600 g", "Powder [E0162]", "Non-Nutrient/Non-Botanical [A1309]", "2025-03-02", "On Market"],
  [1003, "Whey Isolate Chocolate", "Fixture Nutrition", GTIN.wheyChoc, "2 lb", "Powder [E0162]", "Amino acid/Protein [A1305]", "2024-05-01", "On Market"],
  [1004, "Whey Isolate Vanilla", "Fixture Nutrition", GTIN.wheyVan, "2 lb", "Powder [E0162]", "Amino acid/Protein [A1305]", "2024-05-01", "On Market"],
  [1005, "Magnesium Glycinate", "Testbrand Labs", "", "90 Capsule(s)", "Capsule [E0159]", "Mineral [A1299]", "2023-02-01", "On Market"],
  [1006, "Omega-3 Fish Oil", "Testbrand Labs", GTIN.fishOil, "120 Softgel(s)", "Softgel Capsule [E0161]", "Fat/Fatty Acid [A1310]", "2023-06-01", "On Market"],
  [1007, "Pre-Workout Blast", "Testbrand Labs", "", "30 servings", "Powder [E0162]", "Other Combinations [A1325]", "2024-09-01", "On Market"],
  [1008, "Old Formula Creatine", "Fixture Nutrition", "", "200 g", "Powder [E0162]", "Non-Nutrient/Non-Botanical [A1309]", "2015-01-01", "Off Market"],
  [1009, "Vitamin D3 5000 IU", "Example Wellness Inc.", "", "120 Softgel(s)", "Softgel Capsule [E0161]", "Vitamin [A1302]", "2022-01-01", "On Market"],
  [1010, "Creatine Monohydrate", "Fixture Nutrition", GTIN.caps, "120 Capsule(s)", "Capsule [E0159]", "Non-Nutrient/Non-Botanical [A1309]", "2024-02-02", "On Market"]
];
const FACTS = [[1001, "Creatine Monohydrate", "non-nutrient/non-botanical", "5", "Gram(s)"], [1002, "Creatine Monohydrate", "non-nutrient/non-botanical", "5", "Gram(s)"],
  [1003, "Protein", "protein", "25", "Gram(s)"], [1004, "Protein", "protein", "25", "Gram(s)"], [1005, "Magnesium", "mineral", "200", "mg"],
  [1006, "Fish Oil", "fat", "1000", "mg"], [1007, "Caffeine", "non-nutrient/non-botanical", "200", "mg"], [1007, "Creatine Monohydrate", "non-nutrient/non-botanical", "3", "Gram(s)"],
  [1009, "Vitamin D3", "vitamin", "125", "mcg"], [1010, "Creatine Monohydrate", "non-nutrient/non-botanical", "750", "mg"]];
const STATEMENTS = [[1005, "Other", "Third-party tested for purity."], [1006, "Seals/Symbols", "NSF(R) Certified for Sport(R)"],
  [1009, "Other", "Meets USP standards for dissolution."], [1003, "Seals/Symbols", "MADE IN A cGMP AND NSF(R) CERTIFIED FACILITY"]];

export function dsldZip() {
  const url = (id) => "https://dsld.od.nih.gov/label/" + id;
  const po = toCsv(LABELS.map(([id, name, brand, u, net, form, type, date, status]) => ({ URL: url(id), "DSLD ID": id, "Product Name": name, "Brand Name": brand, "Bar Code": u, "Net Contents": net, "Serving Size": "1 serving", "Product Type [LanguaL]": type, "Supplement Form [LanguaL]": form, "Date Entered into DSLD": date, "Market Status": status, "Suggested Use": "" })),
    ["URL", "DSLD ID", "Product Name", "Brand Name", "Bar Code", "Net Contents", "Serving Size", "Product Type [LanguaL]", "Supplement Form [LanguaL]", "Date Entered into DSLD", "Market Status", "Suggested Use"]);
  const sf = toCsv(FACTS.map(([id, ing, cat, a, u]) => ({ URL: url(id), "DSLD ID": id, "Product Name": "", "Serving Size": "", Ingredient: ing, "DSLD Ingredient Categories": cat, "Amount Per Serving": a, "Amount Per Serving Unit": u, "% Daily Value per Serving": "", "Daily Value Target Group": "" })),
    ["URL", "DSLD ID", "Product Name", "Serving Size", "Ingredient", "DSLD Ingredient Categories", "Amount Per Serving", "Amount Per Serving Unit", "% Daily Value per Serving", "Daily Value Target Group"]);
  const ls = toCsv(STATEMENTS.map(([id, t, s]) => ({ URL: url(id), "DSLD ID": id, "Product Name": "", "Statement Type": t, Statement: s })), ["URL", "DSLD ID", "Product Name", "Statement Type", "Statement"]);
  const ci = toCsv(LABELS.map(([id, , brand]) => ({ URL: url(id), "DSLD ID": id, "Product Name": "", "Company Name": brand, Address: "", City: "Testville", State: "TS", ZIP: "", Country: "U.S.A.", Manufacturer: "yes", Distributor: "no", Packager: "no", Reseller: "no", Other: "no" })),
    ["URL", "DSLD ID", "Product Name", "Company Name", "Address", "City", "State", "ZIP", "Country", "Manufacturer", "Distributor", "Packager", "Reseller", "Other"]);
  return makeZip([
    { name: "DSLD-full-database-CSV/ProductOverview_1.csv", data: po },
    { name: "DSLD-full-database-CSV/DietarySupplementFacts_1.csv", data: sf },
    { name: "DSLD-full-database-CSV/LabelStatements_1.csv", data: ls },
    { name: "DSLD-full-database-CSV/CompanyInformation_1.csv", data: ci }
  ]);
}

export function nsfFeed(overrides = {}) {
  return {
    feed: "bodymath-certification-feed", version: 1, source: "nsf-sport", generatedAt: "2026-11-30T00:00:00Z",
    authorization: "TEST FIXTURE ONLY — synthetic data",
    records: [
      { id: "F1", brand: "Fixture Nutrition", product: "Creatine Monohydrate", program: "nsf-certified-for-sport", status: "active", url: "https://example.org/listing/F1", form: "powder", gtins: [GTIN.creatine300], markets: ["US"], lots: [{ lot: "FX-1001-A", testedOn: "2026-10-01", result: "pass" }] },
      { id: "F2", brand: "Fixture Nutrition", product: "Whey Isolate", flavor: "Chocolate", program: "nsf-certified-for-sport", status: "active", url: "https://example.org/listing/F2", form: "powder", markets: ["US"] },
      { id: "F3", brand: "Testbrand Labs", product: "Omega 3 Fish Oil Softgels", program: "nsf-certified-for-sport", status: "active", url: "https://example.org/listing/F3", form: "softgel" },
      { id: "F4", brand: "Unlisted Co", product: "Mystery Protein", program: "nsf-certified-for-sport", status: "active", url: "https://example.org/listing/F4", form: "powder" },
      { id: "F5", brand: "Testbrand Labs", product: "Magnesium Glycinate", program: "nsf-certified-for-sport", status: "expired", url: "https://example.org/listing/F5", form: "capsule" },
      ...(overrides.extra || [])
    ].filter((r) => !(overrides.drop || []).includes(r.id))
  };
}

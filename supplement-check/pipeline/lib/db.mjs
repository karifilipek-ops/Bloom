// Working database for the pipeline (SQLite via Node's built-in node:sqlite; no dependencies).
//
// It is rebuilt on every run from two inputs, so it never needs backing up:
//   1. the NIH DSLD bulk export (cached in .cache/, re-downloaded only when NIH publishes a new file)
//   2. the committed state in pipeline/state/: certification snapshots, lab reports, match decisions,
//      sync history. That is the durable, reviewable record; the database is a derived view of it.
// The same schema runs unchanged on a hosted SQLite (e.g. Cloudflare D1) or ports directly to Postgres
// if search ever moves server-side.
import { DatabaseSync } from "node:sqlite";

export const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = OFF;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS brands (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  norm TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS brand_aliases (
  alias_norm TEXT PRIMARY KEY,
  brand_id INTEGER NOT NULL REFERENCES brands(id),
  source TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS manufacturers (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  norm TEXT NOT NULL,
  city TEXT, state TEXT, country TEXT,
  UNIQUE (norm, city, state, country)
);

-- A product is one formulation of one brand in one form (flavours are separate products).
-- Package sizes and label versions are variants. Products exist with or without an NIH record.
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  brand_id INTEGER NOT NULL REFERENCES brands(id),
  name TEXT NOT NULL,
  norm_name TEXT NOT NULL,
  form TEXT,                      -- capsule | tablet | softgel | powder | liquid | gummy | lozenge | bar | other
  flavor TEXT,
  category TEXT NOT NULL,
  market TEXT NOT NULL DEFAULT 'US',
  origin TEXT NOT NULL            -- 'dsld' or the certification source that introduced it
);
CREATE INDEX IF NOT EXISTS products_brand ON products (brand_id);
CREATE INDEX IF NOT EXISTS products_category ON products (category);
CREATE INDEX IF NOT EXISTS products_norm ON products (norm_name);

CREATE TABLE IF NOT EXISTS product_variants (
  id INTEGER PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  dsld_id INTEGER UNIQUE,
  net_contents TEXT,
  serving_size TEXT,
  upc_raw TEXT,
  gtin TEXT,
  market_status TEXT,
  entry_date TEXT,
  version_code TEXT
);
CREATE INDEX IF NOT EXISTS variants_product ON product_variants (product_id);

CREATE TABLE IF NOT EXISTS product_identifiers (
  kind TEXT NOT NULL,             -- gtin | dsld | <source>:<listing id>
  value TEXT NOT NULL,
  product_id TEXT NOT NULL REFERENCES products(id),
  PRIMARY KEY (kind, value, product_id)
);
CREATE INDEX IF NOT EXISTS identifiers_product ON product_identifiers (product_id);

CREATE TABLE IF NOT EXISTS product_aliases (
  product_id TEXT NOT NULL REFERENCES products(id),
  alias TEXT NOT NULL,
  source TEXT NOT NULL,
  PRIMARY KEY (product_id, alias)
);

CREATE TABLE IF NOT EXISTS product_manufacturers (
  product_id TEXT NOT NULL REFERENCES products(id),
  manufacturer_id INTEGER NOT NULL REFERENCES manufacturers(id),
  role TEXT NOT NULL,
  PRIMARY KEY (product_id, manufacturer_id, role)
);

CREATE TABLE IF NOT EXISTS product_ingredients (
  product_id TEXT NOT NULL REFERENCES products(id),
  ord INTEGER NOT NULL,
  name TEXT NOT NULL,
  category TEXT,
  amount TEXT,
  unit TEXT,
  PRIMARY KEY (product_id, ord)
);

-- Statements printed on labels that mention testing, certification marks, USP or GMP (from NIH DSLD).
CREATE TABLE IF NOT EXISTS label_claims (
  id INTEGER PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  dsld_id INTEGER NOT NULL,
  kind TEXT NOT NULL,             -- testing | certification_mark | usp_reference | gmp | other
  program_hint TEXT,              -- e.g. nsf-certified-for-sport when the label shows that mark
  statement_type TEXT,
  text TEXT NOT NULL,
  label_date TEXT
);
CREATE INDEX IF NOT EXISTS claims_product ON label_claims (product_id);

-- Certification side ------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cert_orgs (id TEXT PRIMARY KEY, name TEXT NOT NULL, url TEXT);
CREATE TABLE IF NOT EXISTS cert_programs (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES cert_orgs(id),
  name TEXT NOT NULL,
  level TEXT NOT NULL,            -- finished_product | facility | ingredient | commercial_review
  counts_as_certification INTEGER NOT NULL,
  methodology_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  integration_status TEXT NOT NULL,
  last_success TEXT,
  registry_json TEXT NOT NULL
);

-- One row per record as published by a source (original data kept where the licence allows).
CREATE TABLE IF NOT EXISTS source_records (
  id INTEGER PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES sources(id),
  source_key TEXT NOT NULL,
  url TEXT,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  last_retrieved TEXT NOT NULL,
  source_status TEXT NOT NULL,    -- listed | missing (not in the latest successful pull) | not_listed (confirmed gone)
  missing_since TEXT,
  UNIQUE (source_id, source_key)
);

CREATE TABLE IF NOT EXISTS product_certifications (
  id INTEGER PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  source_record_id INTEGER NOT NULL REFERENCES source_records(id),
  program_id TEXT NOT NULL REFERENCES cert_programs(id),
  status TEXT NOT NULL,           -- active | expired | withdrawn | suspended | not_listed
  covered_flavors TEXT,           -- JSON array, when the source lists them
  covered_markets TEXT,           -- JSON array of ISO country codes
  certified_on TEXT,
  expires_on TEXT,
  verified_on TEXT NOT NULL,      -- last successful retrieval confirming the status
  verification_url TEXT,
  verification_method TEXT NOT NULL, -- authorized_feed | manual_import
  match_confidence REAL NOT NULL,
  match_method TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS certs_product ON product_certifications (product_id);

CREATE TABLE IF NOT EXISTS tested_batches (
  id INTEGER PRIMARY KEY,
  certification_id INTEGER NOT NULL REFERENCES product_certifications(id),
  lot TEXT NOT NULL,
  lot_norm TEXT NOT NULL,
  tested_on TEXT,
  result TEXT,
  report_url TEXT
);
CREATE INDEX IF NOT EXISTS batches_lot ON tested_batches (lot_norm);

CREATE TABLE IF NOT EXISTS lab_reports (
  id TEXT PRIMARY KEY,
  product_id TEXT REFERENCES products(id),
  lab_name TEXT NOT NULL,
  lab_accreditation TEXT,
  report_url TEXT,
  report_date TEXT NOT NULL,
  lot TEXT,
  sample_source TEXT,
  commissioned_by TEXT,
  authenticated INTEGER NOT NULL,
  authentication_json TEXT NOT NULL,
  record_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS test_results (
  id INTEGER PRIMARY KEY,
  lab_report_id TEXT NOT NULL REFERENCES lab_reports(id),
  analyte TEXT NOT NULL,
  scope_category TEXT,
  value TEXT, unit TEXT, lod TEXT, loq TEXT, limit_value TEXT, limit_source TEXT,
  outcome TEXT, note TEXT
);

-- Process and audit ----------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS match_decisions (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  source_key TEXT NOT NULL,
  product_id TEXT,
  decision TEXT NOT NULL,         -- auto_match | manual_match | reject | new_product
  confidence REAL,
  method TEXT,
  reasons_json TEXT,
  decided_by TEXT NOT NULL,
  decided_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS decisions_record ON match_decisions (source_id, source_key);

CREATE TABLE IF NOT EXISTS review_items (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,             -- match | lab_report | submission
  ref TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL,           -- open | resolved
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_runs (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  mode TEXT NOT NULL,             -- apply | dry-run
  started_at TEXT NOT NULL,
  finished_at TEXT,
  status TEXT NOT NULL,           -- ok | unchanged | blocked | failed
  stats_json TEXT,
  error TEXT
);

CREATE TABLE IF NOT EXISTS user_submissions (
  id TEXT PRIMARY KEY,
  received_at TEXT NOT NULL,
  brand TEXT, product TEXT, product_url TEXT, upc TEXT, evidence_url TEXT,
  status TEXT NOT NULL
);
`;

export function openDb(path) {
  const db = new DatabaseSync(path);
  db.exec(SCHEMA);
  return db;
}

// Run fn inside one transaction (orders of magnitude faster for bulk inserts).
export function tx(db, fn) {
  db.exec("BEGIN");
  try {
    const r = fn();
    db.exec("COMMIT");
    return r;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

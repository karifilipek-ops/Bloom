// Durable pipeline state lives in pipeline/state/ and is committed, so every change to certification data,
// every matching decision and every sync run is reviewable in git history.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, appendFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const PIPELINE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
export const STATE_DIR = process.env.SC_STATE_DIR || join(PIPELINE_DIR, "state");
export const CACHE_DIR = process.env.SC_CACHE_DIR || join(PIPELINE_DIR, ".cache");
export const REGISTRY_DIR = process.env.SC_REGISTRY_DIR || join(PIPELINE_DIR, "registry");
export const SITE_DIR = join(PIPELINE_DIR, "..", "..");
export const DATA_DIR = process.env.SC_DATA_DIR || join(PIPELINE_DIR, "..", "data");

export function readJson(path, fallback = null) {
  if (!existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, "utf8"));
}

// Write via a temp file + rename so a crash never leaves a half-written state file.
export function writeJsonAtomic(path, value, { pretty = true } = {}) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = path + ".tmp";
  writeFileSync(tmp, (pretty ? JSON.stringify(value, null, 2) : JSON.stringify(value)) + (pretty ? "\n" : ""));
  renameSync(tmp, path);
}

export function readNdjson(path) {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}
export function appendNdjson(path, rows) {
  if (!rows.length) return;
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
}

export function listJson(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith(".json")).sort().map((f) => join(dir, f));
}

export const registry = {
  sources: () => readJson(join(REGISTRY_DIR, "sources.json")).sources,
  programs: () => readJson(join(REGISTRY_DIR, "programs.json")),
  synonyms: () => readJson(join(REGISTRY_DIR, "synonyms.json")),
  categories: () => readJson(join(REGISTRY_DIR, "categories.json")).categories
};

export const paths = {
  snapshot: (sourceId) => join(STATE_DIR, "certifications", sourceId + ".json"),
  decisions: () => join(STATE_DIR, "match-decisions.ndjson"),
  syncRuns: () => join(STATE_DIR, "sync-runs.ndjson"),
  reviewQueue: () => join(STATE_DIR, "review-queue.json"),
  dsldMeta: () => join(STATE_DIR, "dsld.json"),
  labReports: () => join(STATE_DIR, "lab-reports")
};

export function isoNow(d = new Date()) {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}
export function runId(sourceId, d = new Date()) {
  return sourceId + "-" + d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

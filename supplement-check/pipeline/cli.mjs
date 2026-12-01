#!/usr/bin/env node
// Supplement Check data pipeline. Run from supplement-check/pipeline/ (see README.md).
//
//   node cli.mjs sync [all|dsld|<source>] [--dry-run] [--force]   pull sources that have an authorized automated route
//   node cli.mjs import <source> <file> [--dry-run] [--allow-shrink] approved manual import / authorized export file
//   node cli.mjs build                                              rebuild the static search data
//   node cli.mjs review [list]                                      show the matching review queue
//   node cli.mjs review match <item> <productId> --by <name>        confirm a match
//   node cli.mjs review separate <item> --by <name>                 keep it as its own product (not the same)
//   node cli.mjs submissions                                        most-requested missing products (review queue)
//   node cli.mjs status                                             sources, freshness, last runs
//   node cli.mjs check                                              validate registries, snapshots and lab reports
import { mkdirSync, existsSync } from "node:fs";
import { CACHE_DIR, paths, readJson, readNdjson, writeJsonAtomic, appendNdjson, isoNow, runId, registry } from "./lib/state.mjs";
import { fetchDsld, parseDsld } from "./adapters/dsld.mjs";
import { readFeedFile, normalizeFeed, mergeSnapshot } from "./adapters/feed.mjs";
import { loadLabReports } from "./adapters/lab-reports.mjs";
import { build } from "./lib/build.mjs";
import { sourceHealth } from "../../assets/js/sc/status.mjs";

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const opt = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : null; };
const VALUE_OPTS = ["--by", "--note", "--authorization"];
const positional = args.filter((a, i) => !a.startsWith("--") && !(i > 0 && VALUE_OPTS.includes(args[i - 1])));
const log = (...m) => console.log(...m);

function logRun(run) {
  appendNdjson(paths.syncRuns(), [run]);
  log(`[${run.source_id}] ${run.mode} ${run.status}${run.error ? ": " + run.error : ""}`);
}

async function syncDsld({ dryRun, force }) {
  const started = new Date();
  const run = { id: runId("nih-dsld", started), source_id: "nih-dsld", mode: dryRun ? "dry-run" : "apply", started_at: isoNow(started) };
  const prev = readJson(paths.dsldMeta());
  try {
    mkdirSync(CACHE_DIR, { recursive: true });
    const { zipPath, remote, changed } = await fetchDsld({ cacheDir: CACHE_DIR, prevMeta: prev, force, log });
    const { total, labels } = parseDsld(zipPath, { log });
    // Guardrail: a sudden drop means a broken or partial export; keep the last good one.
    if (prev && prev.labels && total < prev.labels * 0.9) {
      throw Object.assign(new Error(`export has ${total} labels, previous had ${prev.labels}; refusing (check the NIH file)`), { blocked: true });
    }
    const meta = { remote, labels: total, onMarket: labels.size, lastSuccess: isoNow(), lastChecked: isoNow(), importedEtag: remote.etag };
    if (!dryRun) writeJsonAtomic(paths.dsldMeta(), meta);
    logRun({ ...run, finished_at: isoNow(), status: changed ? "ok" : "unchanged", stats: { labels: total, onMarket: labels.size, exportLastModified: remote.lastModified } });
    return true;
  } catch (e) {
    if (!dryRun && prev) writeJsonAtomic(paths.dsldMeta(), { ...prev, lastChecked: isoNow(), lastError: e.message });
    logRun({ ...run, finished_at: isoNow(), status: e.blocked ? "blocked" : "failed", error: e.message });
    return false;
  }
}

function importFeed(sourceId, file, { dryRun, allowShrink }) {
  const sources = registry.sources();
  const s = sources[sourceId];
  if (!s || !s.certificationSource) throw new Error(`unknown certification source "${sourceId}" (see registry/sources.json)`);
  const started = new Date();
  const run = { id: runId(sourceId, started), source_id: sourceId, mode: dryRun ? "dry-run" : "apply", started_at: isoNow(started), file };
  const { meta, rows } = readFeedFile(file);
  if (meta.source && meta.source !== sourceId) throw new Error(`file is for source "${meta.source}", not "${sourceId}"`);
  if (!meta.authorization && !opt("--authorization")) {
    throw new Error("the feed must say what authorizes this import (\"authorization\" field, or --authorization \"…\"). Publicly visible is not authorized.");
  }
  const { records, errors } = normalizeFeed(rows, { sourceId, allowedPrograms: s.programs });
  for (const e of errors.slice(0, 20)) log(`  row ${e.row} (${e.id || "no id"}): ${e.errors.join("; ")}`);
  if (errors.length > 20) log(`  … ${errors.length - 20} more invalid rows`);
  const prev = readJson(paths.snapshot(sourceId));
  const merged = mergeSnapshot(prev, { records, errors, total: rows.length }, { now: isoNow(), allowShrink, meta: { ...meta, source: sourceId, authorization: meta.authorization || opt("--authorization") } });
  if (merged.blocked) {
    logRun({ ...run, finished_at: isoNow(), status: "blocked", error: merged.blocked, stats: { rows: rows.length, valid: records.length, invalid: errors.length } });
    return false;
  }
  const d = merged.diff;
  const stats = { rows: rows.length, valid: records.length, invalid: errors.length, added: d.added.length, changed: d.changed.length, unchanged: d.unchanged, returned: d.returned.length, missing: d.missing.length, notListed: d.notListed.length };
  log(`  ${JSON.stringify(stats)}`);
  if (!dryRun) writeJsonAtomic(paths.snapshot(sourceId), merged.next);
  logRun({ ...run, finished_at: isoNow(), status: "ok", stats });
  return true;
}

function reviewCmd() {
  const q = readJson(paths.reviewQueue(), { items: [] });
  const sub = positional[1] || "list";
  if (sub === "list") {
    if (!q.items.length) return log("Review queue is empty.");
    for (const it of q.items) {
      log(`\n${it.id}  (${it.kind})`);
      log(`  record: ${JSON.stringify(it.record)}`);
      if (it.reasons && it.reasons.length) log(`  why: ${it.reasons.join("; ")}`);
      for (const c of it.candidates || []) log(`  candidate ${c.productId}  ${c.score}  ${c.name}${c.notes.length ? "  [" + c.notes.join(", ") + "]" : ""}`);
    }
    return;
  }
  const item = q.items.find((x) => x.id === positional[2]);
  if (!item) throw new Error(`no review item "${positional[2]}" (run: node cli.mjs review list)`);
  const by = opt("--by");
  if (!by) throw new Error("--by <your name> is required: every decision is recorded with who made it");
  const decision = sub === "match" ? "manual_match" : sub === "separate" ? "new_product" : sub === "reject" ? "reject" : null;
  if (!decision) throw new Error("review subcommands: list | match <item> <productId> | separate <item> | reject <item>");
  const productId = sub === "match" ? positional[3] : null;
  if (sub === "match" && !productId) throw new Error("review match needs the product id to match to");
  appendNdjson(paths.decisions(), [{ id: `${item.source}:${item.key}:${isoNow()}`, source_id: item.source, source_key: item.key, product_id: productId, decision, confidence: 1, method: "manual", reasons: [opt("--note") || "manual review"], decided_by: by, decided_at: isoNow() }]);
  log(`Recorded ${decision} for ${item.id}. Run \`node cli.mjs build\` to apply.`);
}

// Submissions live as issues in a private repo (see api/supplement-check/submit.mjs). This groups the open ones
// so the most-requested products, and the sites people cite as evidence, rise to the top of the review queue.
async function submissions() {
  const repo = process.env.SC_SUBMISSIONS_REPO, token = process.env.SC_SUBMISSIONS_TOKEN || process.env.GITHUB_TOKEN;
  if (!repo || !token) throw new Error("set SC_SUBMISSIONS_REPO and SC_SUBMISSIONS_TOKEN (read access to the submissions repo)");
  const { normBrand, normText } = await import("../../assets/js/sc/normalize.mjs");
  const groups = new Map(), domains = new Map();
  for (let page = 1; page <= 20; page++) {
    const r = await fetch(`https://api.github.com/repos/${repo}/issues?state=open&labels=supplement-check&per_page=100&page=${page}`, { headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "supplement-check-cli" } });
    if (!r.ok) throw new Error("GitHub API: HTTP " + r.status);
    const list = await r.json();
    for (const it of list) {
      const m = /<!-- sc-submission (\{.*\}) -->/.exec(it.body || "");
      if (!m) continue;
      let s; try { s = JSON.parse(m[1]); } catch { continue; }
      const key = normBrand(s.brand) + " | " + normText(s.product);
      const g = groups.get(key) || { brand: s.brand, product: s.product, count: 0, issues: [], corrections: 0, upcs: new Set() };
      g.count++; g.issues.push(it.number); if (s.kind === "correction") g.corrections++; if (s.upc) g.upcs.add(s.upc);
      groups.set(key, g);
      for (const u of [s.evidenceUrl, s.productUrl].filter(Boolean)) { try { const h = new URL(u).hostname.replace(/^www\./, ""); domains.set(h, (domains.get(h) || 0) + 1); } catch {} }
    }
    if (list.length < 100) break;
  }
  const top = [...groups.values()].sort((a, b) => b.count - a.count).slice(0, 40);
  log(`${groups.size} distinct products requested`);
  for (const g of top) log(`${String(g.count).padStart(4)}  ${g.brand} – ${g.product}${g.corrections ? `  (${g.corrections} corrections)` : ""}${g.upcs.size ? "  UPC " + [...g.upcs].join(",") : ""}  #${g.issues.slice(0, 5).join(" #")}`);
  log("\nEvidence/product sites cited most (candidate sources to evaluate):");
  for (const [h, n] of [...domains].sort((a, b) => b[1] - a[1]).slice(0, 15)) log(`${String(n).padStart(4)}  ${h}`);
}

function status() {
  const sources = registry.sources();
  const dsld = readJson(paths.dsldMeta());
  const runs = readNdjson(paths.syncRuns());
  for (const [id, s] of Object.entries(sources)) {
    const snap = s.certificationSource ? readJson(paths.snapshot(id)) : null;
    const lastSuccess = id === "nih-dsld" ? dsld && dsld.lastSuccess : snap && snap.lastSuccess;
    const health = sourceHealth({ integrated: s.integration.status === "integrated", lastSuccess, staleAfterDays: s.refresh.staleAfterDays, hardLimitDays: s.refresh.hardLimitDays }, Date.now());
    const last = [...runs].reverse().find((r) => r.source_id === id);
    log(`${id.padEnd(22)} ${s.integration.status.padEnd(15)} ${(s.integration.reason || "").padEnd(30)} health=${health.padEnd(7)} last success=${lastSuccess || "never"}${last ? `  last run=${last.status} ${last.finished_at}` : ""}`);
  }
}

function check() {
  let bad = 0;
  const sources = registry.sources();
  const programs = registry.programs().programs;
  for (const [id, s] of Object.entries(sources)) for (const p of s.programs || []) if (!programs[p]) { bad++; log(`sources.${id}: unknown program ${p}`); }
  for (const [id, p] of Object.entries(programs)) {
    for (const [k, v] of Object.entries(p.scope || {})) if (!["covered", "not_covered", "unknown"].includes(v.state)) { bad++; log(`programs.${id}.${k}: bad state ${v.state}`); }
    if (p.reviewStatus === "reviewed" && !(p.sources || []).every((s) => s.url && s.retrieved)) { bad++; log(`programs.${id}: reviewed without dated sources`); }
  }
  for (const [id, s] of Object.entries(sources)) {
    if (!s.certificationSource) continue;
    const snap = readJson(paths.snapshot(id));
    if (snap && s.integration.status !== "integrated") log(`note: ${id} has a snapshot but is not marked integrated`);
    if (s.integration.status === "integrated" && !snap) { bad++; log(`sources.${id}: marked integrated but has no snapshot`); }
  }
  const { errors } = loadLabReports();
  for (const e of errors) { bad++; log(`${e.file}: ${e.errors.join("; ")}`); }
  log(bad ? `${bad} problem(s)` : "registries, snapshots and lab reports look valid");
  return bad === 0;
}

async function main() {
  const cmd = positional[0];
  const dryRun = flag("--dry-run");
  if (cmd === "sync") {
    const which = positional[1] || "all";
    let ok = true;
    if (which === "all" || which === "dsld" || which === "nih-dsld") ok = (await syncDsld({ dryRun, force: flag("--force") })) && ok;
    const sources = registry.sources();
    for (const [id, s] of Object.entries(sources)) {
      if (!s.certificationSource || (which !== "all" && which !== id)) continue;
      // No certification registry currently provides an authorized automated feed. When one does, add its
      // fetcher in adapters/<id>.mjs, call importFeed() with what it downloads, and mark it integrated.
      if (s.integration.status !== "integrated" || s.integration.method === "manual_import") {
        log(`[${id}] skipped: ${s.integration.status}${s.integration.reason ? " (" + s.integration.reason + ")" : ""}; users are linked to ${s.homeUrl}`);
      }
    }
    if (!dryRun && !flag("--no-build")) await build({ log });
    process.exitCode = ok ? 0 : 1;
  } else if (cmd === "import") {
    const [, source, file] = positional;
    if (!source || !file || !existsSync(file)) throw new Error("usage: node cli.mjs import <source> <file> [--dry-run] [--allow-shrink]");
    const ok = importFeed(source, file, { dryRun, allowShrink: flag("--allow-shrink") });
    if (ok && !dryRun && !flag("--no-build")) await build({ log });
    process.exitCode = ok ? 0 : 1;
  } else if (cmd === "build") {
    await build({ log });
  } else if (cmd === "review") {
    reviewCmd();
  } else if (cmd === "submissions") {
    await submissions();
  } else if (cmd === "status") {
    status();
  } else if (cmd === "check") {
    process.exitCode = check() ? 0 : 1;
  } else {
    log("usage: node cli.mjs <sync|import|build|review|submissions|status|check> …  (see README.md)");
    process.exitCode = 2;
  }
}

main().catch((e) => { console.error(e.message); process.exitCode = 1; });

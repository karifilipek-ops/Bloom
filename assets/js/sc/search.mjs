// Supplement Check search engine (browser; also importable in Node for tests).
//
// Everything is static files on the site's own CDN: one small lexicon (brands, categories, vocabulary, shard
// manifest) and prefix shards fetched on demand. A keystroke never calls an external API. For each query only
// the shard of its most selective word is fetched (plus at most three completions of a half-typed word);
// every other word is checked against the products in that shard.
import { normText, tokens, shardFor, editDistance, looksLikeGtin, normGtin, upcBucket, detailBucket, normLot } from "./normalize.mjs";
import { STATUS_FROM_CODE, STATUS_META } from "./status.mjs";

export function createSearch({ base = "/supplement-check/data/", fetchJson } = {}) {
  const fetcher = fetchJson || ((url) => fetch(url).then((r) => {
    if (!r.ok) { const e = new Error("HTTP " + r.status); e.status = r.status; throw e; }
    return r.json();
  }));
  const cache = new Map();
  function get(path) {
    if (!cache.has(path)) cache.set(path, fetcher(base + path).catch((e) => { cache.delete(path); throw e; }));
    return cache.get(path);
  }
  async function getOptional(path) {
    try { return await get(path); } catch (e) { if (e.status === 404) return null; throw e; }
  }

  let lex = null, brands = null, vocab = null, keys = null, cats = null, ready = null;
  function init() {
    if (!ready) ready = Promise.all([get("lex.json"), get("meta.json"), get("programs.json")]).then(([l, meta, programs]) => {
      lex = l;
      keys = l.keys;
      vocab = l.vocab;
      brands = l.brands.map(([name, slug, count, evidence], i) => ({ i, name, slug, count, evidence, norm: normText(name), toks: tokens(name) }));
      cats = l.cats.map(([id, label, count, verified]) => ({ id, label, count, verified, toks: tokens(label) }));
      return { lex, meta, programs };
    });
    return ready;
  }

  // "id|name|brand|cat|status|flags|programs|extra" -> object
  function parseDoc(s) {
    const f = s.split("|");
    const b = brands[+f[2]];
    const status = STATUS_FROM_CODE[f[4]];
    return {
      id: f[0], name: f[1], brand: b ? b.name : "", brandSlug: b ? b.slug : "", brandIdx: +f[2],
      category: cats[+f[3]] ? cats[+f[3]].id : "other", status, flags: +f[5],
      programs: f[6] ? f[6].split(",").map((i) => lex.programs[+i]) : [],
      toks: new Set([...tokens(f[1]), ...(b ? b.toks : []), ...(f[7] ? f[7].split(" ") : [])])
    };
  }

  // Shards to fetch for one query word, and a size estimate (smaller = more selective).
  function plan(t) {
    const k = shardFor(t, { has: (x) => x in keys });
    if (k == null) return { files: [], est: 0, complete: true };
    const v = keys[k];
    // a capped common word ("nutrition") is only as selective as its real product count
    if (v >= 0) return { files: [k], est: Math.max(v, (lex.trunc && lex.trunc[t]) || 0), complete: true };
    if (t.length > k.length) return { files: [], est: 0, complete: true };   // no word in the index starts with t
    // An exact-only shard: t itself, plus the most common longer words starting with t.
    const files = v < 0 && -v > 0 ? [k] : [];
    let est = Math.max(-v, (lex.trunc && lex.trunc[t]) || 0);
    for (const c of completions(t, 3)) {
      const p = plan(c);
      for (const f of p.files) if (!files.includes(f)) files.push(f);
      est += p.est;
    }
    return { files, est, complete: false };
  }

  function completions(prefix, n) {
    const out = [];
    for (const w of vocab) {            // vocabulary is ordered by how many products use the word
      if (w.length > prefix.length && w.startsWith(prefix)) { out.push(w); if (out.length >= n) break; }
    }
    return out;
  }

  // Closest vocabulary word for a word that matches nothing ("createne" -> "creatine").
  function correct(t) {
    if (t.length < 4 || /\d/.test(t)) return null;
    const max = t.length >= 7 ? 2 : 1;
    let best = null, bestD = max + 1;
    for (const w of vocab) {
      if (Math.abs(w.length - t.length) > max || w[0] !== t[0] && t.length < 6) continue;
      const d = editDistance(t, w, max);
      if (d < bestD) { best = w; bestD = d; if (d === 1) break; }
    }
    return best;
  }

  function matchScore(qt, docToks, isLast) {
    if (docToks.has(qt)) return 3;
    let best = 0;
    for (const dt of docToks) {
      if (dt.startsWith(qt)) { best = Math.max(best, isLast ? 2.5 : 2); }
      else if (qt.length >= 5 && dt.length >= 5 && Math.abs(dt.length - qt.length) <= 1 && editDistance(qt, dt, 1) <= 1) best = Math.max(best, 1);
    }
    return best;
  }

  // Main entry: returns { kind, results, total, corrections, truncated, brand, category, ... }
  async function search(raw, { limit = 400 } = {}) {
    await init();
    const q = String(raw || "").trim();
    if (!q) return { kind: "empty", results: [], total: 0 };
    if (looksLikeGtin(q)) return gtinLookup(q);
    if (/^[\d\s-]{6,}$/.test(q)) return { kind: "gtin", query: q, valid: false, digits: q.replace(/\D/g, ""), results: [], total: 0 };

    const syn = lex.syn || {};
    const corrections = [];
    let qtoks = tokens(q).map((t) => {
      const fixed = syn.misspellings && syn.misspellings[t];
      if (fixed) { corrections.push([t, fixed]); return tokens(fixed); }
      return [t];
    }).flat();
    if (!qtoks.length) return { kind: "empty", results: [], total: 0 };
    const endsWithSpace = /\s$/.test(String(raw));

    let plans = qtoks.map((t) => ({ t, ...plan(t) }));
    // spelling: words that match nothing in the index
    plans = plans.map((p) => {
      if (p.files.length || p.est > 0) return p;
      const c = correct(p.t);
      if (!c) return p;
      corrections.push([p.t, c]);
      return { t: c, ...plan(c) };
    });
    qtoks = plans.map((p) => p.t);

    const usable = plans.filter((p) => p.files.length);
    if (!usable.length) return { kind: "results", query: q, tokens: qtoks, results: [], total: 0, corrections, brand: null, category: categoryFor(qtoks) };
    const anchor = usable.reduce((a, b) => (b.complete && !a.complete) || (b.complete === a.complete && b.est < a.est) ? b : a);
    const shards = await Promise.all(anchor.files.map((f) => getOptional(`s/${f}.json`)));
    const seen = new Set();
    const cand = [];
    for (const sh of shards) if (sh) for (const s of sh.d) {
      const id = s.slice(0, s.indexOf("|"));
      if (seen.has(id)) continue;
      seen.add(id);
      cand.push(parseDoc(s));
    }

    const scored = [];
    let partial = false;
    for (const d of cand) {
      let sum = 0, all = true;
      qtoks.forEach((t, i) => {
        const s = matchScore(t, d.toks, i === qtoks.length - 1 && !endsWithSpace);
        if (!s) all = false;
        sum += s;
      });
      if (all) scored.push({ d, score: sum });
    }
    if (!scored.length && qtoks.length > 1) {           // nothing has every word: show the closest partial matches
      partial = true;
      for (const d of cand) {
        let sum = 0, hits = 0;
        qtoks.forEach((t, i) => { const s = matchScore(t, d.toks, i === qtoks.length - 1); if (s) { hits++; sum += s; } });
        if (hits) scored.push({ d, score: sum + hits * 10 });
      }
    }
    const firstTok = qtoks[0];
    for (const x of scored) {
      const nameToks = tokens(x.d.name);
      if (nameToks[0] && nameToks[0].startsWith(firstTok)) x.score += 0.5;
      if (brandMatches(x.d.brandIdx, qtoks)) x.score += 1;
      x.score -= Math.min(nameToks.length, 12) * 0.05;   // tighter names first
    }
    scored.sort((a, b) => b.score - a.score || STATUS_META[b.d.status].rank - STATUS_META[a.d.status].rank || a.d.name.length - b.d.name.length || a.d.name.localeCompare(b.d.name));

    const truncated = qtoks.filter((t) => lex.trunc && lex.trunc[t] && anchor.t === t).map((t) => [t, lex.trunc[t]]);
    return {
      kind: "results", query: q, tokens: qtoks, corrections, partial,
      results: scored.slice(0, limit).map((x) => x.d), total: scored.length,
      truncated, incompletePrefix: !anchor.complete,
      brand: brandFor(qtoks), category: categoryFor(qtoks)
    };
  }

  function brandMatches(bi, qtoks) {
    const b = brands[bi];
    return b && b.toks.length && b.toks.every((t) => qtoks.includes(t));
  }
  function brandFor(qtoks) {
    const exact = brands.filter((b) => b.toks.length && b.toks.length <= qtoks.length && b.toks.every((t) => qtoks.includes(t)));
    exact.sort((a, b) => b.toks.length - a.toks.length || b.count - a.count);
    return exact[0] || null;
  }
  function categoryFor(qtoks) {
    const words = (lex.syn && lex.syn.categoryWords) || {};
    for (const t of qtoks) if (words[t]) return cats.find((c) => c.id === words[t]) || null;
    return null;
  }

  async function gtinLookup(q) {
    const g = normGtin(q);
    const digits = q.replace(/[\s-]/g, "");
    if (!g) return { kind: "gtin", query: q, valid: false, results: [], total: 0 };
    const m = await getOptional(`u/${upcBucket(g)}.json`);
    const ids = m && m[g] ? String(m[g]).split(" ") : [];
    const results = [];
    for (const id of ids) { const d = await product(id); if (d) results.push(d); }
    return { kind: "gtin", query: q, digits, gtin: g, valid: true, results, total: results.length };
  }

  // Quick suggestions while typing: categories, brands, then products.
  async function suggest(raw, n = 6) {
    await init();
    const q = normText(raw);
    if (!q || looksLikeGtin(raw)) return { items: [], result: null };
    const out = [];
    const qt = tokens(q);
    const last = qt[qt.length - 1] || q;
    for (const c of cats) if (c.id !== "other" && (normText(c.label).startsWith(q) || c.toks.some((t) => t.startsWith(last) && qt.length === 1))) out.push({ type: "category", id: c.id, label: c.label, count: c.count, verified: c.verified });
    const bm = brands.filter((b) => b.norm.startsWith(q) || (qt.length === 1 && b.toks.some((t) => t.startsWith(q)))).sort((a, b) => (b.norm.startsWith(q) - a.norm.startsWith(q)) || b.evidence - a.evidence || b.count - a.count).slice(0, 2);
    for (const b of bm) out.push({ type: "brand", slug: b.slug, label: b.name, count: b.count, evidence: b.evidence });
    const r = await search(raw, { limit: n });
    for (const d of r.results) { if (out.length >= n + 2) break; out.push({ type: "product", doc: d }); }
    return { items: out.slice(0, n + 2), result: r };
  }

  // Product detail record (or null when the product has no evidence and therefore no record).
  async function product(id) {
    await init();
    const bucket = await getOptional(`d/${detailBucket(id)}.json`);
    return bucket && bucket[id] ? { id, ...bucket[id] } : null;
  }

  async function browse(category) {
    await init();
    const list = (await getOptional(`c/${category}.json`)) || [];
    return list.map(([id, name, bi, code, progs, flags]) => ({
      id, name, brand: brands[bi] ? brands[bi].name : "", brandSlug: brands[bi] ? brands[bi].slug : "", brandIdx: bi,
      status: STATUS_FROM_CODE[code], programs: progs ? progs.split(",").map((i) => lex.programs[+i]) : [], flags, category
    }));
  }

  async function brandProducts(slug) {
    await init();
    const b = brands.find((x) => x.slug === slug);
    if (!b) return null;
    // the brand's most selective word holds all of its products (or its top ones, for very large brands)
    const r = await search(b.toks.join(" "), { limit: 5000 });
    const list = r.results.filter((d) => d.brandIdx === b.i);
    list.sort((a, c) => STATUS_META[c.status].rank - STATUS_META[a.status].rank || a.name.localeCompare(c.name));
    return { brand: b, products: list, truncated: r.truncated.length > 0 };
  }

  async function lotLookup(lot) {
    const n = normLot(lot);
    if (n.length < 2) return [];
    const m = await getOptional(`b/${n.slice(0, 2)}.json`);
    return (m && m[n]) || [];
  }

  return { init, search, suggest, product, browse, brandProducts, lotLookup, parseDoc, get: getOptional, get lex() { return lex; }, get brands() { return brands; }, get cats() { return cats; } };
}

// Supplement Check page controller: routing, search box, and the results / product / brand / category views.
// URLs are shareable: ?q=<search>  ?p=<product>  ?b=<brand>  ?c=<category>[&st=&org=&prog=&cov=&batch=&brand=]
import { createSearch } from "./search.mjs";
import { computeStatus, sourceHealth, STATUS_META, SCOPE, SCOPE_STATE_LABEL, applicableScope, combineScope } from "./status.mjs";
import { normLot, normText, looksLikeGtin } from "./normalize.mjs";

const S = createSearch();
const $ = (id) => document.getElementById(id);
const view = $("sc-view");
const input = $("sc-q");
const listbox = $("sc-suggest");
const SITE = "https://www.trainbloom.com";
const PAGE = "/supplement-check/";
const NIH_API = "https://api.ods.od.nih.gov/dsld/v9/label/";
const NIH_LABEL = "https://dsld.od.nih.gov/label/";
const NIH_PDF = "https://api.ods.od.nih.gov/dsld/s3/pdf/";
const SUBMIT_URL = "/api/supplement-check/submit";
// Private preview: unlinked from the site and kept out of search engines. Set to false at launch (docs/launch.md).
const PREVIEW = true;

let META = null, PROGRAMS = null, programSource = {};

// ---------- helpers ----------
const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ESC[c]);
function safeUrl(u) {
  try { const x = new URL(u, location.href); return x.protocol === "https:" || x.protocol === "http:" ? x.href : null; } catch { return null; }
}
function ext(url, text, cls = "") {
  const u = safeUrl(url);
  return u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer"${cls ? ` class="${cls}"` : ""}>${text} <span aria-hidden="true">↗</span><span class="sr-only">(opens in a new tab)</span></a>` : text;
}
function fmtDate(iso) {
  if (!iso) return "";
  const d = new Date(String(iso).length === 10 ? iso + "T12:00:00Z" : iso);
  return isNaN(d) ? esc(iso) : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}
const plural = (n, one, many) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many || one + "s"}`;
const href = (params) => PAGE + (params && Object.keys(params).length ? "?" + new URLSearchParams(params).toString() : "");
const catLabel = (id) => (S.cats && (S.cats.find((c) => c.id === id) || {}).label) || "Supplement";
const FORMS = { capsule: "Capsule", softgel: "Softgel", tablet: "Tablet", powder: "Powder", liquid: "Liquid", gummy: "Gummy", lozenge: "Lozenge", bar: "Bar", other: "Other form" };

function statusChip(status, { big = false, stale = false } = {}) {
  const m = STATUS_META[status] || STATUS_META.unavailable;
  return `<span class="sc-st ${status}${big ? " big" : ""}"><i aria-hidden="true"></i>${esc(big ? m.label : m.short)}</span>${stale ? '<span class="sc-stale">· data may be out of date</span>' : ""}`;
}
const programName = (id) => (PROGRAMS && PROGRAMS.programs[id] ? PROGRAMS.programs[id].name : id);
const orgOf = (pid) => (PROGRAMS && PROGRAMS.programs[pid] ? PROGRAMS.programs[pid].org : null);
const orgName = (oid) => (PROGRAMS && PROGRAMS.orgs[oid] ? PROGRAMS.orgs[oid].name : oid);

function statusCtx() {
  const sources = {};
  for (const [id, s] of Object.entries(META.sources)) sources[id] = { integrated: s.integrated, lastSuccess: s.lastSuccess, staleAfterDays: s.staleAfterDays, hardLimitDays: s.hardLimitDays, certificationSource: s.certificationSource, appliesTo: s.appliesTo };
  const programs = Object.fromEntries(Object.entries(PROGRAMS.programs).map(([id, p]) => [id, { countsAsCertification: p.countsAsCertification }]));
  return { now: Date.now(), sources, programs };
}
// The status stored in the index was computed at build time; re-check certifications against today's date so
// a stalled sync can't keep showing out-of-date certifications as current.
function liveStatus(doc) {
  if (doc.status !== "certified" || !doc.programs.length) return { status: doc.status, stale: !!(doc.flags & 4) };
  const now = Date.now();
  let anyOk = false, stale = false;
  for (const p of doc.programs) {
    const sid = programSource[p];
    const h = sid ? sourceHealth(META.sources[sid], now) : "none";
    if (h === "fresh" || h === "stale") anyOk = true;
    if (h === "stale") stale = true;
  }
  return anyOk ? { status: "certified", stale } : { status: "previously_certified", stale: false };
}

function setMeta({ title, description, robots, canonical }) {
  document.title = title ? `${title} | Supplement Check | Bodymath.io` : "SUPPLEMENT CHECK: Is Your Supplement Third-Party Tested? | Bodymath.io";
  let m = document.querySelector('meta[name="robots"]');
  if (PREVIEW) robots = "noindex, nofollow";
  if (robots) { if (!m) { m = document.createElement("meta"); m.name = "robots"; document.head.appendChild(m); } m.content = robots; }
  else if (m) m.remove();
  const d = document.querySelector('meta[name="description"]');
  if (description && d) d.content = description;
  const c = document.querySelector('link[rel="canonical"]');
  if (c) c.href = canonical || SITE + PAGE;
}

function loading(rows = 3) {
  view.innerHTML = `<div class="sc-list" aria-busy="true">${'<div class="sc-skel"></div>'.repeat(rows)}</div>`;
}
function failure(err) {
  console.error(err);
  view.innerHTML = `<div class="sc-callout warn"><p><b>Something went wrong loading the data.</b> Check your connection and try again.</p><p><button class="sc-btn ghost" type="button" data-retry>Try again</button></p></div>`;
}

// ---------- routing ----------
function navigate(params, { replace = false, state = null } = {}) {
  const url = href(params);
  if (replace) history.replaceState(state, "", url); else history.pushState(state, "", url);
  route();
}
let routeToken = 0;
async function route({ focus = true, scroll = true } = {}) {
  const token = ++routeToken;
  const p = new URLSearchParams(location.search);
  closeSuggest();
  try {
    await S.init();
    if (token !== routeToken) return;
    if (p.get("p")) await showProduct(p.get("p"), token);
    else if (p.get("b")) await showBrand(p.get("b"), token);
    else if (p.get("c")) await showCategory(p.get("c"), p, token);
    else if (p.get("q")) { input.value = p.get("q"); await showResults(p.get("q"), +(p.get("n") || 30), token); }
    else { view.innerHTML = ""; input.value = ""; setMeta({}); }
    markCategory(p.get("c"));
    if ((p.get("p") || p.get("b") || p.get("c") || p.get("q")) && token === routeToken) {
      const h = view.querySelector("h2, h1");
      if (focus && h) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true }); }
      // bring the answer into view (on phones it sits below the search box and categories)
      const top = view.getBoundingClientRect().top + scrollY - 12;
      if (scroll && (focus || top > innerHeight * 0.6)) scrollTo({ top: Math.max(0, top), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches || !focus ? "auto" : "smooth" });
    }
  } catch (e) {
    if (token === routeToken) failure(e);
  }
}

// ---------- search box & suggestions ----------
let sugItems = [], sugIndex = -1, sugTimer = 0, sugSeq = 0;
function closeSuggest() {
  clearTimeout(sugTimer); sugSeq++;          // drop any suggestion request still in flight
  listbox.hidden = true; listbox.innerHTML = ""; sugItems = []; sugIndex = -1;
  input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant");
}
function renderSuggest(items, q, total) {
  sugItems = items.map((it) => it.type === "product" ? { ...it, href: href({ p: it.doc.id }) } : it.type === "brand" ? { ...it, href: href({ b: it.slug }) } : it.type === "category" ? { ...it, href: href({ c: it.id }) } : it);
  sugItems.push({ type: "all", href: href({ q }), label: total ? `See all ${total > 399 ? "400+" : total} results for “${q}”` : `Search for “${q}”` });
  listbox.innerHTML = sugItems.map((it, i) => {
    const id = "sug-" + i;
    if (it.type === "category") return `<li id="${id}" role="option" aria-selected="false" data-i="${i}"><span class="k">category</span><span class="t">${esc(it.label)} <small>· ${plural(it.count, "product")}</small></span></li>`;
    if (it.type === "brand") return `<li id="${id}" role="option" aria-selected="false" data-i="${i}"><span class="k">brand</span><span class="t">${esc(it.label)} <small>· ${plural(it.count, "product")}</small></span></li>`;
    if (it.type === "product") { const st = liveStatus(it.doc).status; return `<li id="${id}" role="option" aria-selected="false" data-i="${i}"><span class="k">product</span><span class="t">${esc(it.doc.name)} <small>· ${esc(it.doc.brand)}</small></span>${statusChip(st)}</li>`; }
    return `<li id="${id}" role="option" aria-selected="false" data-i="${i}" class="all"><span class="k">search</span><span class="t">${esc(it.label)}</span></li>`;
  }).join("");
  listbox.hidden = false; sugIndex = -1;
  input.setAttribute("aria-expanded", "true");
}
input.addEventListener("input", () => {
  clearTimeout(sugTimer);
  const q = input.value.trim();
  if (!q) { closeSuggest(); return; }
  sugTimer = setTimeout(async () => {
    const seq = ++sugSeq;
    try {
      if (looksLikeGtin(q)) { if (seq === sugSeq) renderSuggest([], q, 0); return; }
      const r = await S.suggest(input.value, 5);
      if (seq !== sugSeq || input.value.trim() !== q || document.activeElement !== input) return;
      renderSuggest(r.items, q, r.result ? r.result.total : 0);
    } catch (e) { console.error(e); }
  }, 70);
});
input.addEventListener("focus", () => { S.init().catch(() => {}); });
input.addEventListener("keydown", (e) => {
  if (listbox.hidden) return;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    const n = sugItems.length;   // -1 = back in the text box
    sugIndex = e.key === "ArrowDown" ? (sugIndex + 1 >= n ? -1 : sugIndex + 1) : (sugIndex - 1 < -1 ? n - 1 : sugIndex - 1);
    [...listbox.children].forEach((li, i) => li.setAttribute("aria-selected", i === sugIndex ? "true" : "false"));
    if (sugIndex >= 0) { input.setAttribute("aria-activedescendant", "sug-" + sugIndex); listbox.children[sugIndex].scrollIntoView({ block: "nearest" }); }
    else input.removeAttribute("aria-activedescendant");
  } else if (e.key === "Escape") { closeSuggest(); }
  else if (e.key === "Enter" && sugIndex >= 0) {
    e.preventDefault();
    go(sugItems[sugIndex]);
  }
});
listbox.addEventListener("mousedown", (e) => e.preventDefault());
listbox.addEventListener("click", (e) => { const li = e.target.closest("li[data-i]"); if (li) go(sugItems[+li.dataset.i]); });
document.addEventListener("click", (e) => { if (!e.target.closest("#sc-form")) closeSuggest(); });
function go(it) {
  closeSuggest();
  const u = new URL(it.href, location.href);
  navigate(Object.fromEntries(u.searchParams), { state: it.type === "product" ? { doc: { ...it.doc, toks: null } } : null });
}
$("sc-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = input.value.trim();
  if (!q) return;
  input.blur();
  navigate({ q });
});

// in-page links
document.addEventListener("click", (e) => {
  const a = e.target.closest("a[data-nav]");
  if (a && !e.metaKey && !e.ctrlKey && !e.shiftKey && a.origin === location.origin) {
    e.preventDefault();
    const u = new URL(a.href);
    navigate(Object.fromEntries(u.searchParams), { state: a.dataset.doc ? { doc: JSON.parse(a.dataset.doc) } : null });
  }
  if (e.target.closest("[data-retry]")) route();
});
addEventListener("popstate", () => route());

// ---------- result list ----------
function resultItem(doc) {
  const { status, stale } = liveStatus(doc);
  const orgs = [...new Set(doc.programs.map(orgOf).filter(Boolean))].map(orgName);
  const lean = { id: doc.id, name: doc.name, brand: doc.brand, brandSlug: doc.brandSlug, category: doc.category, status: doc.status, flags: doc.flags, programs: doc.programs };
  return `<li class="sc-item"><a href="${href({ p: doc.id })}" data-nav data-doc="${esc(JSON.stringify(lean))}">
    <span class="sc-name">${esc(doc.name)}</span>${statusChip(status, { stale })}
    <span class="sc-sub"><span class="b">${esc(doc.brand)}</span><span>${esc(catLabel(doc.category))}</span>${orgs.length ? `<span class="sc-orgs">${esc(orgs.join(" · "))}</span>` : ""}${doc.flags & 2 && status === "manufacturer_claim" ? "<span>label shows a testing claim</span>" : ""}<span>checked ${fmtDate(META.generatedAt)}</span></span>
  </a></li>`;
}

async function showResults(q, n, token) {
  loading();
  const r = await S.search(q, { limit: 400 });
  if (token !== routeToken) return;
  setMeta({ title: `“${q}”`, robots: "noindex, follow" });
  if (r.kind === "gtin") return showGtin(r, token);
  const parts = [];
  const corr = (r.corrections || []).filter(([a, b]) => a !== b);
  parts.push(`<div class="sc-results-head"><h2>${r.total >= 400 ? "400+ results" : r.total ? plural(r.total, "result") : "No matches"} for “${esc(q)}”</h2>
    <p class="sc-meta">Statuses as of ${fmtDate(META.generatedAt)}</p></div>`);
  if (corr.length) parts.push(`<p class="sc-meta">Showing results for <b>${esc(r.tokens.join(" "))}</b> (you typed ${esc(corr.map((c) => c[0]).join(", "))}).</p>`);
  if (r.brand) parts.push(`<div class="sc-callout"><p><b>${esc(r.brand.name)}</b> has ${plural(r.brand.count, "product")} in our catalog. Testing status belongs to each product, not to the brand. <a href="${href({ b: r.brand.slug })}" data-nav>See every ${esc(r.brand.name)} product</a></p></div>`);
  if (r.category) parts.push(`<div class="sc-callout"><p><b>Shopping for ${esc(r.category.label.toLowerCase())}?</b> ${r.category.verified ? `${plural(r.category.verified, "product")} with independent evidence. ` : ""}<a href="${href({ c: r.category.id })}" data-nav>Browse ${esc(r.category.label.toLowerCase())} by verification status</a></p></div>`);
  if (/\b(nsf|usp|informed|bscg|ifos|certified|tested|third party|lab tested)\b/i.test(q)) parts.push(certTip());
  if (r.truncated && r.truncated.length) parts.push(`<p class="sc-meta">“${esc(r.truncated[0][0])}” appears on ${plural(r.truncated[0][1], "product")}; showing the ones with the most evidence first. Add a brand or product name to narrow it down.</p>`);
  if (r.partial) parts.push(`<p class="sc-meta">Nothing matched every word, so these match some of them.</p>`);
  if (r.incompletePrefix && r.total) parts.push(`<p class="sc-meta">Keep typing to see more matches for the last word.</p>`);
  if (r.results.length) {
    parts.push(`<ul class="sc-list">${r.results.slice(0, n).map(resultItem).join("")}</ul>`);
    if (r.results.length > n) parts.push(`<div class="sc-more"><a class="sc-btn ghost" href="${href({ q, n: n + 30 })}" data-nav data-keep>Show more</a></div>`);
  } else {
    parts.push(`<div class="sc-panel"><p class="sc-note">Nothing matched. Try fewer words, just the brand, or the barcode on the bottle. Our catalog is the NIH Dietary Supplement Label Database (on-market labels), which doesn't include every product.</p><p><button class="sc-btn ghost" type="button" data-submit-open data-brand="" data-product="${esc(q)}">Suggest this product</button></p></div>`);
  }
  view.innerHTML = parts.join("");
}

function certTip() {
  const links = Object.entries(META.sources).filter(([, s]) => s.certificationSource && s.homeUrl).map(([, s]) => ext(s.homeUrl, esc(s.name))).join(" · ");
  return `<div class="sc-callout"><p><b>Looking for certified products?</b> Search by product, brand or category; each result shows its own verification status. Certification registries that aren't connected yet can be searched directly: ${links}</p></div>`;
}

async function showGtin(r, token) {
  if (!r.valid) {
    view.innerHTML = `<div class="sc-panel"><h2>That doesn't look like a valid barcode</h2><p class="sc-note">UPC barcodes have 12 digits (EAN 13, GTIN 14), and the last digit is a check digit. You entered ${plural((r.digits || r.query.replace(/\D/g, "")).length, "digit")}. Check the number under the barcode, or search by product name.</p></div>`;
    return;
  }
  if (r.results.length === 1) return navigate({ p: r.results[0].id }, { replace: true });
  if (!r.results.length) {
    // products without any evidence have no detail record; look the barcode up again through the index
    const ids = await S.get(`u/${r.gtin.slice(-2)}.json`).then((m) => (m && m[r.gtin] ? String(m[r.gtin]).split(" ") : []));
    if (token !== routeToken) return;
    if (ids.length === 1) return navigate({ p: ids[0] }, { replace: true });
    if (ids.length > 1) {
      view.innerHTML = `<div class="sc-results-head"><h2>Barcode ${esc(r.digits)}</h2></div><ul class="sc-list">${ids.map((id) => `<li class="sc-item"><a href="${href({ p: id })}" data-nav><span class="sc-name">Product ${esc(id)}</span></a></li>`).join("")}</ul>`;
      return;
    }
    view.innerHTML = `<div class="sc-panel"><h2>No product with barcode ${esc(r.digits)}</h2><p class="sc-note">It isn't on an on-market label in the NIH Dietary Supplement Label Database. Many products aren't, and different sizes often have different barcodes. Try searching by the product name.</p><p><button class="sc-btn ghost" type="button" data-submit-open data-upc="${esc(r.digits)}">Suggest this product</button></p></div>`;
    return;
  }
  view.innerHTML = `<div class="sc-results-head"><h2>Barcode ${esc(r.digits)}</h2></div><ul class="sc-list">${r.results.map((d) => `<li class="sc-item"><a href="${href({ p: d.id })}" data-nav><span class="sc-name">${esc(d.n)}</span>${statusChip(STATUS_FROM(d.s))}<span class="sc-sub"><span class="b">${esc(d.b)}</span></span></a></li>`).join("")}</ul>`;
}
const STATUS_FROM = (c) => ({ C: "certified", L: "lab_verified", P: "previously_certified", M: "manufacturer_claim", N: "none_found", U: "unavailable" })[c] || "unavailable";

// ---------- product ----------
async function showProduct(pid, token) {
  loading(4);
  let d = await S.product(pid);
  if (token !== routeToken) return;
  let doc = history.state && history.state.doc && history.state.doc.id === pid ? history.state.doc : null;
  let label = null;
  const dsldId = /^n\d+$/.test(pid) ? pid.slice(1) : d && d.v && d.v[0] ? d.v[0][0] : null;
  if (!d) {
    if (!dsldId) { view.innerHTML = `<div class="sc-panel"><h2>Product not found</h2><p class="sc-note">This link may be out of date. Try searching for the product instead.</p></div>`; setMeta({ title: "Product not found", robots: "noindex" }); return; }
    // No evidence anywhere: build the page from the live NIH label, and find its index entry for the category.
    label = await fetchLabel(dsldId);
    if (token !== routeToken) return;
    if (!label) { view.innerHTML = `<div class="sc-panel"><h2>Product not found</h2><p class="sc-note">We couldn't load this label from NIH right now. ${ext(NIH_LABEL + dsldId, "View it on the NIH database")}</p></div>`; return; }
    if (!doc) {
      const r = await S.search(`${label.brandName || ""} ${label.fullName || ""}`, { limit: 50 });
      doc = r.results.find((x) => x.id === pid) || null;
    }
    d = { n: label.fullName, b: label.brandName, bs: doc ? doc.brandSlug : null, c: doc ? doc.category : "other", f: null, o: "dsld", s: doc ? ({ manufacturer_claim: "M", unavailable: "U", none_found: "N" })[doc.status] || "U" : "U", v: [[+dsldId, (label.netContents || []).map((x) => x.display).join(", "), null, label.entryDate]] };
  }
  if (token !== routeToken) return;

  const certs = (d.ce || []).map((c) => ({ programId: c.pr, sourceId: c.so, status: c.st, firstSeen: c.fs, lastSeen: c.ls, expiresOn: c.ex, certifiedOn: c.co, url: c.url, sourceStatus: c.ss, missingSince: c.ms, matchMethod: c.mm, flavors: c.fl, markets: c.mk, lots: c.lots || [] }));
  const claims = (d.cl || []).map(([kind, hint, text, dsld, date]) => ({ kind, hint, text, dsld, date }));
  const labs = d.lr || [];
  const product = { category: d.c, market: "US", form: d.f, certs, labs: labs.map((l) => ({ authenticated: l.ok, reportDate: l.report.date })), claims };
  const st = computeStatus(product, statusCtx());
  const meta = STATUS_META[st.status];
  const indexable = ["certified", "lab_verified", "previously_certified"].includes(st.status);
  setMeta({
    title: `${d.n} by ${d.b}: testing status`,
    description: `${meta.label}: what independent testing evidence exists for ${d.n} by ${d.b}, who tested it and what for.`,
    robots: indexable ? null : "noindex, follow",
    canonical: indexable ? `${SITE}${PAGE}?p=${encodeURIComponent(pid)}` : null
  });

  const sizes = [...new Set((d.v || []).map((v) => v[1]).filter(Boolean))];
  const gtins = [...new Set((d.v || []).map((v) => v[2]).filter(Boolean))];
  const lastChecked = META.generatedAt;
  const out = [];
  out.push(`<a class="sc-back" href="${history.length > 1 ? "#" : PAGE}" data-back>← Back</a>`);
  out.push(`<article class="sc-panel" aria-labelledby="sc-ptitle">
    <h2 class="sc-title" id="sc-ptitle">${esc(d.n)}</h2>
    <p class="sc-byline"><span>${d.bs ? `<a href="${href({ b: d.bs })}" data-nav>${esc(d.b)}</a>` : esc(d.b)}</span><span>${esc(catLabel(d.c))}</span>${d.f ? `<span>${esc(FORMS[d.f] || d.f)}</span>` : ""}${sizes.length ? `<span>${esc(sizes.slice(0, 3).join(" · "))}</span>` : ""}</p>
    <div class="sc-status-card">
      <div>${statusChip(st.status, { big: true, stale: st.stale })}</div>
      <p>${esc(statusExplanation(st, d, certs, claims))}</p>
      <p class="sc-meta">Last checked ${fmtDate(lastChecked)} against ${connectedSummary()}.</p>
    </div>
    <div class="sc-row" style="margin-top:12px"><button class="sc-btn ghost" type="button" data-share>Share</button><button class="sc-btn ghost" type="button" data-submit-open data-brand="${esc(d.b)}" data-product="${esc(d.n)}" data-kind="correction">Report a problem or send evidence</button></div>
  </article>`);

  // who tested it
  if (certs.length || labs.length) {
    out.push(`<section class="sc-panel" aria-labelledby="sc-who"><h2 id="sc-who">Who tested it</h2><div class="sc-cards">${certs.map(certCard).join("")}${labs.map(labCard).join("")}</div></section>`);
  }

  // what it was tested for
  const currentProgs = [...new Set(st.current.map((c) => c.programId))];
  out.push(scopeSection(product, currentProgs, labs));

  // batch
  out.push(batchSection(certs, claims));

  // label claims
  if (claims.length) out.push(claimsSection(claims));

  // registries
  out.push(registrySection(d, certs, claims));

  // label (live from NIH)
  if (dsldId) out.push(`<section class="sc-panel" aria-labelledby="sc-label-h"><h2 id="sc-label-h">Label information</h2><div id="sc-label"><div class="sc-skel"></div></div>
    <p class="sc-disclaimer">Label data from the NIH Office of Dietary Supplements' Dietary Supplement Label Database (DSLD). A label listing is not evidence of testing, certification, FDA approval or label accuracy. No NIH endorsement implied.${gtins.length ? ` Barcodes on file: ${esc(gtins.map((g) => g.replace(/^0+(?=\d{12})/, "")).join(", "))}.` : ""}</p></section>`);

  // alternatives
  out.push(await alternativesSection(d, pid));
  if (token !== routeToken) return;
  view.innerHTML = out.join("");
  if (dsldId) renderLabel(dsldId, label);
  bindBatch(certs);
}

function connectedSummary() {
  const certSources = Object.values(META.sources).filter((s) => s.certificationSource);
  const on = certSources.filter((s) => s.integrated).length;
  return on ? `${on} of ${certSources.length} certification registries` : `the NIH label database (no certification registries are connected yet)`;
}

function statusExplanation(st, d, certs, claims) {
  const m = STATUS_META[st.status];
  if (st.status === "certified") {
    const names = [...new Set(st.current.map((c) => programName(c.programId)))].join(", ");
    return `Currently certified under ${names}. ${st.stale ? "The certifier's data we hold is older than usual; confirm on the official listing." : ""}`.trim();
  }
  if (st.status === "previously_certified") {
    const h = st.historical[0];
    const why = h.why === "not_listed" ? "is no longer listed by the certifier (that doesn't necessarily mean it was revoked)" : h.why === "expired" ? "has expired" : h.why === "withdrawn" ? "was withdrawn by the certifier" : h.why === "suspended" ? "is suspended" : "can't be confirmed from current data";
    return `It was certified under ${programName(h.programId)}, but that certification ${why}.`;
  }
  if (st.status === "manufacturer_claim") {
    const marks = claims.filter((c) => c.kind === "certification_mark" && c.hint).map((c) => programName(c.hint));
    return marks.length
      ? `The label shows ${[...new Set(marks)].join(", ")}. A mark on a label is the manufacturer's claim; we haven't confirmed it with the certifier. Check the registry links below.`
      : `The label claims third-party or independent testing, but no certifier or lab report confirming it is available to us.`;
  }
  if (st.status === "none_found") return m.blurb;
  return `We can't confirm independent testing either way: the certification registries that would cover this product aren't connected to BodyMath yet. Use the official registry links below to check.`;
}

function certCard(c) {
  const p = PROGRAMS.programs[c.programId] || {};
  const stText = c.status === "active" ? (c.sourceStatus === "missing" ? "Current (missing from the certifier's latest list since " + fmtDate(c.missingSince) + "; being confirmed)" : "Current")
    : c.status === "not_listed" ? "No longer listed by the certifier since " + fmtDate(c.missingSince) + " (not necessarily revoked)"
    : c.status === "expired" ? "Expired" : c.status === "withdrawn" ? "Withdrawn by the certifier" : c.status === "suspended" ? "Suspended" : esc(c.status);
  const match = { gtin: "matched to this product by barcode", exact_name: "matched by identical brand and product name", manual: "match confirmed by a BodyMath reviewer", no_candidate: "listed by the certifier; no NIH label matched", fuzzy: "listed by the certifier; possible NIH label match awaiting review" }[c.matchMethod] || "";
  const covered = SCOPE.filter((s) => p.scope && p.scope[s.id] && p.scope[s.id].state === "covered").map((s) => s.label.toLowerCase());
  const lots = c.lots || [];
  return `<div class="sc-card"><h4>${esc(p.name || c.programId)} <span class="small">· ${esc(orgName(p.org))}</span></h4>
    <p><b>${stText}</b>. Confirmed ${fmtDate(c.lastSeen)}; first seen ${fmtDate(c.firstSeen)}${c.certifiedOn ? "; certified " + fmtDate(c.certifiedOn) : ""}${c.expiresOn ? "; expires " + fmtDate(c.expiresOn) : ""}.</p>
    ${c.flavors && c.flavors.length ? `<p>Covers: ${esc(c.flavors.join(", "))}${c.markets && c.markets.length ? " · " + esc(c.markets.join(", ")) : ""}</p>` : c.markets && c.markets.length ? `<p>Market: ${esc(c.markets.join(", "))}</p>` : ""}
    ${covered.length ? `<p>Documented scope: ${esc(covered.join(", "))}.</p>` : ""}
    ${lots.length ? `<p>${plural(lots.length, "tested batch", "tested batches")} listed, latest ${esc(lots.slice().sort((a, b) => String(b.testedOn).localeCompare(String(a.testedOn)))[0].lot)}.</p>` : ""}
    <p class="small">${esc(match)}</p>
    <p>${ext(c.url, "Verify on the official listing")}</p></div>`;
}

function labCard(l) {
  const rows = (l.results || []).map((x) => `<tr><th scope="row">${esc(x.analyte)}</th><td>${esc(x.value ?? "")} ${esc(x.unit ?? "")}</td><td>${x.lod ? "LOD " + esc(x.lod) : ""}${x.loq ? " LOQ " + esc(x.loq) : ""}</td><td>${x.limit ? esc(x.limit) + " " + esc(x.unit || "") + (x.limitSource ? " (" + esc(x.limitSource) + ")" : "") : ""}</td><td>${esc(x.outcome || "")}</td></tr>`).join("");
  return `<div class="sc-card"><h4>Lab report · ${esc(l.lab.name)}</h4>
    <p>${l.ok ? "<b>Authenticated</b> with the lab" : "<b>Not authenticated</b> (kept on file; doesn't change the status)"} · report ${fmtDate(l.report.date)}${l.report.lot ? " · lot " + esc(l.report.lot) : ""}${l.lab.accreditation ? " · " + esc(l.lab.accreditation) : ""}</p>
    <p class="small">Sample: ${esc((l.report.sampleSource || "unknown").replace(/_/g, " "))} · commissioned by ${esc(l.report.commissionedBy || "unknown")}</p>
    ${rows ? `<div class="sc-scope-wrap"><table class="sc-ings"><thead><tr><th>Analyte</th><th>Result</th><th>Detection</th><th>Limit</th><th>Outcome</th></tr></thead><tbody>${rows}</tbody></table></div>` : ""}
    <p class="small">Values are shown exactly as reported. A lab report is a snapshot of one sample, not ongoing certification.</p>
    ${l.report.url ? `<p>${ext(l.report.url, "View the report")}</p>` : ""}</div>`;
}

function scopeSection(product, currentProgs, labs) {
  if (!currentProgs.length) {
    return `<section class="sc-panel" aria-labelledby="sc-what"><h2 id="sc-what">What was it tested for?</h2>
      <p class="sc-note">Unknown. With no current certification confirmed, we can't say what this product was tested for. Testing scope differs a lot between programs: some screen only for substances banned in sport, others check label accuracy, heavy metals or microbes. <a href="/supplement-check/methodology/#programs">Compare what each program covers</a>.</p></section>`;
  }
  const rows = combineScope(product, currentProgs, PROGRAMS.programs);
  const cell = (state) => `<span class="sc-cov ${state}"><b aria-hidden="true">${state === "covered" ? "✓" : state === "not_covered" ? "–" : "?"}</b><span>${state === "covered" ? "Confirmed in scope" : state === "not_covered" ? "Not in scope" : "Unknown"}</span></span>`;
  const head = currentProgs.length > 1 ? `<th scope="col">All current</th>${currentProgs.map((p) => `<th scope="col">${esc(programName(p))}</th>`).join("")}` : `<th scope="col">${esc(programName(currentProgs[0]))}</th>`;
  const body = rows.map((r) => {
    const per = currentProgs.length > 1 ? currentProgs.map((p) => `<td>${cell(((PROGRAMS.programs[p].scope || {})[r.id] || {}).state || "unknown")}</td>`).join("") : "";
    return `<tr><th scope="row">${esc(r.label)}</th><td>${cell(r.state)}</td>${per}</tr>`;
  }).join("");
  return `<section class="sc-panel" aria-labelledby="sc-what"><h2 id="sc-what">What it was tested for</h2>
    <p class="sc-meta">From each program's published methodology. “Confirmed in scope” means the program covers it; it isn't a lab result.${labs.some((l) => l.ok && (l.results || []).length) ? " Measured values are in the lab report above." : " No measured values are published for this product."}</p>
    <div class="sc-scope-wrap"><table class="sc-scope"><thead><tr><th scope="col">Testing area</th>${head}</tr></thead><tbody>${body}</tbody></table></div>
    <div class="sc-legend"><span>✓ ${esc(SCOPE_STATE_LABEL.covered)}</span><span>– ${esc(SCOPE_STATE_LABEL.not_covered)}</span><span>? ${esc(SCOPE_STATE_LABEL.unknown)} (never a failure)</span></div></section>`;
}

const BATCH_SOURCES = ["informed-sport", "nsf-sport", "bscg", "nutrasource"];
function batchSection(certs, claims) {
  const lots = certs.flatMap((c) => (c.lots || []).map((l) => ({ ...l, programId: c.programId, url: c.url })));
  const batchPrograms = certs.filter((c) => c.status === "active" && ((PROGRAMS.programs[c.programId] || {}).scope || {}).batch_specific && PROGRAMS.programs[c.programId].scope.batch_specific.state === "covered");
  let intro;
  if (lots.length) intro = `Enter the lot or batch number printed on your container. We'll check it against the ${plural(lots.length, "tested batch", "tested batches")} the certifier lists for this product.`;
  else if (batchPrograms.length) intro = `This product's certification tests batches, but the certifier's batch list isn't available to us. Check your lot number on the certifier's site.`;
  else intro = `Batch information isn't available for this product in the sources we can access.`;
  const links = BATCH_SOURCES.filter((id) => META.sources[id]).map((id) => ext(META.sources[id].homeUrl, esc(META.sources[id].name.split(" (")[0])));
  return `<section class="sc-panel" aria-labelledby="sc-batch-h"><h2 id="sc-batch-h">Check your batch</h2>
    <p class="sc-note">${esc(intro)}</p>
    ${lots.length ? `<form class="sc-row" id="sc-lot-form"><label class="sr-only" for="sc-lot">Lot or batch number</label><input class="sc-input" id="sc-lot" placeholder="Lot / batch number" maxlength="40" autocomplete="off" spellcheck="false" autocapitalize="characters"><button class="sc-btn" type="submit">Check batch</button></form><p class="sc-msg" id="sc-lot-msg" role="status"></p>` : ""}
    <p class="sc-meta">Registries that publish tested batches: ${links.join(" · ")}</p></section>`;
}
function bindBatch(certs) {
  const f = $("sc-lot-form");
  if (!f) return;
  const lots = certs.flatMap((c) => (c.lots || []).map((l) => ({ ...l, programId: c.programId, url: c.url })));
  f.addEventListener("submit", (e) => {
    e.preventDefault();
    const n = normLot($("sc-lot").value);
    const msg = $("sc-lot-msg");
    if (!n) { msg.className = "sc-msg err"; msg.textContent = "Enter the lot or batch number from your container."; return; }
    const hit = lots.find((l) => normLot(l.lot) === n);
    if (hit) { msg.className = "sc-msg ok"; msg.innerHTML = `<b>Verified batch.</b> Lot ${esc(hit.lot)} is listed as tested under ${esc(programName(hit.programId))}${hit.testedOn ? " on " + fmtDate(hit.testedOn) : ""}. ${ext(hit.reportUrl || hit.url, "Official record")}`; }
    else { msg.className = "sc-msg"; msg.innerHTML = `<b>Batch not found</b> in the records we can access. That doesn't mean it failed: the list may not include the newest batches. Check the number, or confirm on the certifier's own site.`; }
  });
}

function claimsSection(claims) {
  const items = claims.map((c) => {
    let title, note;
    if (c.kind === "certification_mark" && c.hint) {
      const p = PROGRAMS.programs[c.hint];
      title = `Label shows: ${programName(c.hint)}`;
      note = p && !p.countsAsCertification ? "This is a commercial review or ranking, not a certification." : "A mark on a label is the manufacturer's claim until confirmed with the certifier.";
    } else if (c.kind === "testing") { title = "Label claims third-party / independent testing"; note = "No details of who tested it or for what are available to us."; }
    else if (c.kind === "usp_reference") { title = "Label mentions USP"; note = "Phrases like “USP grade” or “meets USP standards” are manufacturer statements. They are not the USP Verified mark, which requires USP's own audits and testing."; }
    else if (c.kind === "gmp") { title = c.hint === "nsf-gmp-registration" ? "Label shows NSF GMP registration" : "Label mentions GMP manufacturing"; note = "Good Manufacturing Practice applies to the facility. It isn't a test of this product."; }
    else { title = "Other label statement"; note = ""; }
    return `<div class="sc-card"><h4>${esc(title)}</h4>${c.text ? `<span class="q">“${esc(c.text)}”</span>` : ""}<p>${esc(note)}</p><p class="small">From the label version NIH entered ${fmtDate(c.date)} · ${ext(NIH_LABEL + c.dsld, "view that label")}</p></div>`;
  });
  return `<section class="sc-panel" aria-labelledby="sc-claims-h"><h2 id="sc-claims-h">What the label says about testing</h2><div class="sc-cards">${items.join("")}</div></section>`;
}

function registrySection(d, certs, claims) {
  const markHints = new Set(claims.filter((c) => c.kind === "certification_mark").map((c) => c.hint));
  const rows = Object.entries(META.sources).filter(([, s]) => s.certificationSource).map(([id, s]) => {
    const mine = certs.filter((c) => c.sourceId === id);
    const health = sourceHealth(s, Date.now());
    const hot = (s.programs || []).some((p) => markHints.has(p));
    const q = encodeURIComponent(d.b || d.n);
    const url = s.searchUrl ? s.searchUrl.replace("{q}", q) : s.homeUrl;
    let ic = "", line;
    if (!s.integrated) line = `Not connected to BodyMath. ${ext(url, s.searchUrl ? `Search it for “${esc(d.b)}”` : "Open the official list")}`;
    else if (mine.length) { ic = "found"; line = `Listed (checked ${fmtDate(s.lastSuccess)}).`; }
    else if (health === "expired") line = `Our copy is out of date (last updated ${fmtDate(s.lastSuccess)}). ${ext(url, "Check the official list")}`;
    else { ic = "notfound"; line = `Not listed as of ${fmtDate(s.lastSuccess)}${health === "stale" ? " (data older than usual)" : ""}. ${ext(url, "Double-check")}`; }
    return { hot, html: `<li class="${hot ? "hot" : ""}"><span class="ic ${ic}" aria-hidden="true"></span><span class="n">${esc(s.name)}${hot ? " · this mark is on the label" : ""}</span><span class="d">${line}</span></li>` };
  }).sort((a, b) => b.hot - a.hot);
  return `<section class="sc-panel" aria-labelledby="sc-reg-h"><h2 id="sc-reg-h">Check the official registries</h2>
    <p class="sc-meta">The certifier's own listing is the final word. Certification is per product: look for this exact product, flavor and size.</p>
    <ul class="sc-reg">${rows.map((r) => r.html).join("")}</ul></section>`;
}

async function alternativesSection(d, pid) {
  const alts = (d.alt || []).filter((x) => x !== pid);
  const cat = catLabel(d.c);
  if (!alts.length) {
    if (d.c === "other") return "";
    return `<section class="sc-panel" aria-labelledby="sc-alt-h"><h2 id="sc-alt-h">Independently certified alternatives</h2><p class="sc-note">No ${esc(cat.toLowerCase())} products have certification confirmed by a connected source yet. <a href="${href({ c: d.c })}" data-nav>Browse ${esc(cat.toLowerCase())}</a> or use the registry links above.</p></section>`;
  }
  const docs = (await Promise.all(alts.map((a) => S.product(a)))).filter(Boolean);
  return `<section class="sc-panel" aria-labelledby="sc-alt-h"><h2 id="sc-alt-h">Independently certified alternatives</h2><p class="sc-meta">Same category, sorted by name. Not sponsored, not ranked by us.</p>
    <ul class="sc-list">${docs.sort((a, b) => a.n.localeCompare(b.n)).map((x) => `<li class="sc-item"><a href="${href({ p: x.id })}" data-nav><span class="sc-name">${esc(x.n)}</span>${statusChip(STATUS_FROM(x.s))}<span class="sc-sub"><span class="b">${esc(x.b)}</span>${(x.ce || []).filter((c) => c.st === "active").map((c) => `<span class="sc-orgs">${esc(programName(c.pr))}</span>`).join("")}</span></a></li>`).join("")}</ul></section>`;
}

const labelCache = new Map();
async function fetchLabel(id) {
  if (labelCache.has(id)) return labelCache.get(id);
  const p = fetch(NIH_API + encodeURIComponent(id), { headers: { Accept: "application/json" } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  labelCache.set(id, p);
  const v = await p;
  if (!v) labelCache.delete(id);
  return v;
}
async function renderLabel(id, pre) {
  const box = $("sc-label");
  if (!box) return;
  const l = pre || (await fetchLabel(id));
  if (!$("sc-label")) return;
  if (!l) { box.innerHTML = `<p class="sc-note">Couldn't load the label from NIH right now. ${ext(NIH_LABEL + id, "View it on the NIH database")}</p>`; return; }
  const serving = (l.servingSizes || []).map((s) => `${s.minQuantity}${s.maxQuantity && s.maxQuantity !== s.minQuantity ? "–" + s.maxQuantity : ""} ${s.unit}`).join(", ");
  const amt = (q) => { const x = (q || [])[0]; return x && x.quantity != null ? `${x.operator && x.operator !== "=" ? esc(x.operator) + " " : ""}${esc(x.quantity)} ${esc(x.unit || "")}` : ""; };
  const dv = (q) => { const x = (q || [])[0]; const g = x && (x.dailyValueTargetGroup || [])[0]; return g && g.percent != null ? esc(g.percent) + "%" : ""; };
  const rows = [];
  (function walk(list, depth) { for (const r of list || []) { if (rows.length >= 40) return; rows.push(`<tr><td style="padding-left:${8 + depth * 14}px">${esc(r.name)}</td><td class="amt">${amt(r.quantity)}</td><td class="amt">${dv(r.quantity)}</td></tr>`); walk(r.nestedRows, depth + 1); } })(l.ingredientRows, 0);
  const other = l.otheringredients && (l.otheringredients.text || (l.otheringredients.ingredients || []).map((x) => x.name).join(", "));
  box.innerHTML = `<div class="sc-facts">
      <div class="sc-fact"><span class="k">Serving size</span><span class="v">${esc(serving || "—")}</span></div>
      <div class="sc-fact"><span class="k">Servings</span><span class="v">${esc(l.servingsPerContainer ?? "—")}</span></div>
      <div class="sc-fact"><span class="k">Net contents</span><span class="v">${esc((l.netContents || []).map((x) => x.display).join(", ") || "—")}</span></div>
      <div class="sc-fact"><span class="k">Form</span><span class="v">${esc((l.physicalState || {}).langualCodeDescription || "—")}</span></div>
      <div class="sc-fact"><span class="k">Market status</span><span class="v">${l.offMarket ? "Off market" : "On market"} (per NIH)</span></div>
      <div class="sc-fact"><span class="k">Label entered</span><span class="v">${fmtDate(l.entryDate)}</span></div>
    </div>
    ${rows.length ? `<h3 class="sc-h3">Supplement Facts (as labelled)</h3><div class="sc-scope-wrap"><table class="sc-ings"><thead><tr><th>Ingredient</th><th class="amt">Amount</th><th class="amt">% DV</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>` : ""}
    ${other ? `<p class="sc-note" style="margin-top:10px"><b>Other ingredients:</b> ${esc(other)}</p>` : ""}
    <p class="sc-meta" style="margin-top:10px">${ext(NIH_LABEL + id, "Full label on NIH DSLD")} · ${ext(NIH_PDF + id + ".pdf", "Label image (PDF)")}</p>`;
}

// ---------- brand ----------
async function showBrand(slug, token) {
  loading();
  const r = await S.brandProducts(slug);
  if (token !== routeToken) return;
  if (!r) { view.innerHTML = `<div class="sc-panel"><h2>Brand not found</h2></div>`; setMeta({ title: "Brand not found", robots: "noindex" }); return; }
  const counts = {};
  const items = r.products.map((d) => { const s = liveStatus(d).status; counts[s] = (counts[s] || 0) + 1; return d; });
  const evidence = (counts.certified || 0) + (counts.lab_verified || 0);
  setMeta({ title: `${r.brand.name} supplements: testing status by product`, robots: evidence ? null : "noindex, follow", canonical: evidence ? `${SITE}${PAGE}?b=${encodeURIComponent(slug)}` : null });
  view.innerHTML = `<a class="sc-back" href="#" data-back>← Back</a>
    <div class="sc-results-head"><h2>${esc(r.brand.name)}</h2><p class="sc-meta">${plural(r.brand.count, "product")} · statuses as of ${fmtDate(META.generatedAt)}</p></div>
    <div class="sc-callout"><p>Certification is earned by individual products, not brands. ${Object.entries(counts).sort((a, b) => STATUS_META[b[0]].rank - STATUS_META[a[0]].rank).map(([s, n]) => `${plural(n, "product")} ${esc(STATUS_META[s].label.toLowerCase())}`).join(" · ")}.</p></div>
    ${r.truncated ? `<p class="sc-meta">This brand has more products than we can list here; search for a specific product to find it.</p>` : ""}
    <ul class="sc-list">${items.slice(0, 300).map(resultItem).join("")}</ul>`;
}

// ---------- category ----------
function markCategory(c) {
  for (const a of document.querySelectorAll("#sc-cats a")) a.setAttribute("aria-current", a.dataset.c === c ? "true" : "false");
}
async function showCategory(cat, p, token) {
  loading();
  const all = await S.browse(cat);
  if (token !== routeToken) return;
  const c = S.cats.find((x) => x.id === cat);
  if (!c) { view.innerHTML = `<div class="sc-panel"><h2>Category not found</h2></div>`; return; }
  const want = new Set((p.get("st") || "certified,lab_verified,previously_certified").split(","));
  const org = p.get("org") || "", prog = p.get("prog") || "", cov = p.get("cov") || "", batch = p.get("batch") === "1", brandQ = normText(p.get("brand") || "");
  const docs = all.map((d) => ({ ...d, live: liveStatus({ ...d, flags: d.flags }) }));
  const filtered = docs.filter((d) => want.has(d.live.status)
    && (!org || d.programs.some((x) => orgOf(x) === org))
    && (!prog || d.programs.includes(prog))
    && (!cov || d.programs.some((x) => (((PROGRAMS.programs[x] || {}).scope || {})[cov] || {}).state === "covered"))
    && (!batch || d.flags & 16)
    && (!brandQ || normText(d.brand).includes(brandQ)));
  const verified = docs.filter((d) => ["certified", "lab_verified"].includes(d.live.status)).length;
  const claimCount = docs.filter((d) => d.live.status === "manufacturer_claim").length;
  setMeta({ title: `${c.label}: independently tested products`, description: `Browse ${c.label.toLowerCase()} by independent testing evidence: certifications, lab reports, and what each one actually covers.`, robots: verified >= 3 ? null : "noindex, follow", canonical: verified >= 3 ? `${SITE}${PAGE}?c=${cat}` : null });
  const orgsPresent = [...new Set(docs.flatMap((d) => d.programs.map(orgOf)).filter(Boolean))];
  const progsPresent = [...new Set(docs.flatMap((d) => d.programs))];
  const setParam = (k, v) => { const q = new URLSearchParams(location.search); if (v) q.set(k, v); else q.delete(k); return Object.fromEntries(q); };
  const n = +(p.get("n") || 50);
  const registryLinks = Object.values(META.sources).filter((s) => s.certificationSource).map((s) => ext(s.searchUrl ? s.searchUrl.replace("{q}", encodeURIComponent(c.label.split(" ")[0])) : s.homeUrl, esc(s.name.split(" (")[0]))).join(" · ");
  view.innerHTML = `<a class="sc-back" href="${PAGE}" data-nav>← All supplements</a>
    <div class="sc-results-head"><h2>${esc(c.label)}</h2><p class="sc-meta">${plural(c.count, "product")} in our catalog · ${plural(verified, "with independent evidence", "with independent evidence")}</p></div>
    <form class="sc-panel" id="sc-filter" aria-label="Filter">
      <div class="sc-checks" role="group" aria-label="Status">
        ${["certified", "lab_verified", "previously_certified", "manufacturer_claim"].map((s) => `<label><input type="checkbox" name="st" value="${s}"${want.has(s) ? " checked" : ""}> ${esc(STATUS_META[s].label)}</label>`).join("")}
      </div>
      <div class="sc-filters">
        <label>Organization<select name="org"><option value="">Any</option>${orgsPresent.map((o) => `<option value="${esc(o)}"${o === org ? " selected" : ""}>${esc(orgName(o))}</option>`).join("")}</select></label>
        <label>Program<select name="prog"><option value="">Any</option>${progsPresent.map((x) => `<option value="${esc(x)}"${x === prog ? " selected" : ""}>${esc(programName(x))}</option>`).join("")}</select></label>
        <label>Tested for<select name="cov"><option value="">Anything</option>${SCOPE.map((s) => `<option value="${s.id}"${s.id === cov ? " selected" : ""}>${esc(s.label)}</option>`).join("")}</select></label>
        <label>Brand<input type="text" name="brand" value="${esc(p.get("brand") || "")}" placeholder="Any brand" autocomplete="off"></label>
      </div>
      <div class="sc-checks"><label><input type="checkbox" name="batch" value="1"${batch ? " checked" : ""}> Batch-level testing records only</label></div>
      <p class="sc-meta" style="margin:0">Sorted by strength of evidence, then name. No sponsored placements or affiliate rankings.</p>
    </form>
    ${filtered.length ? `<ul class="sc-list">${filtered.slice(0, n).map(resultItem).join("")}</ul>${filtered.length > n ? `<div class="sc-more"><a class="sc-btn ghost" href="${href(setParam("n", n + 50))}" data-nav>Show more</a></div>` : ""}`
      : `<div class="sc-panel"><p class="sc-note">${verified ? "No products match these filters." : `No ${esc(c.label.toLowerCase())} products have independent certification confirmed by a connected source yet. Certification registries aren't connected to BodyMath yet (we've asked for access), so search them directly: ${registryLinks}`}</p>
        ${!want.has("manufacturer_claim") && claimCount ? `<p><a class="sc-btn ghost" href="${href(setParam("st", [...want, "manufacturer_claim"].join(",")))}" data-nav>Show ${plural(claimCount, "product")} whose labels claim testing (unverified)</a></p>` : ""}</div>`}`;
  const f = $("sc-filter");
  f.addEventListener("change", () => applyFilter(f, cat));
  f.brand.addEventListener("input", debounce(() => applyFilter(f, cat), 300));
  f.addEventListener("submit", (e) => { e.preventDefault(); applyFilter(f, cat); });
}
function applyFilter(f, cat) {
  const st = [...f.querySelectorAll('input[name="st"]:checked')].map((x) => x.value).join(",") || "certified";
  const q = { c: cat, st };
  for (const k of ["org", "prog", "cov"]) if (f[k].value) q[k] = f[k].value;
  if (f.brand.value.trim()) q.brand = f.brand.value.trim();
  if (f.batch.checked) q.batch = "1";
  const active = document.activeElement && document.activeElement.name;
  history.replaceState(null, "", href(q));
  route({ focus: false, scroll: false }).then(() => { if (active) { const el = $("sc-filter") && $("sc-filter").elements[active]; if (el && el.focus) { el.focus(); if (el.setSelectionRange && el.type === "text") el.setSelectionRange(el.value.length, el.value.length); } } });
}
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

// ---------- back / share ----------
document.addEventListener("click", async (e) => {
  if (e.target.closest("[data-back]")) {
    e.preventDefault();
    if (history.length > 1) history.back(); else navigate({});
  }
  const sh = e.target.closest("[data-share]");
  if (sh) {
    const data = { title: document.title, url: location.href };
    try {
      if (navigator.share) await navigator.share(data);
      else { await navigator.clipboard.writeText(location.href); sh.textContent = "Link copied"; setTimeout(() => (sh.textContent = "Share"), 1800); }
    } catch { /* cancelled */ }
  }
});

// ---------- suggest-a-product dialog ----------
const dlg = $("sc-submit");
const sform = $("sc-submit-form");
let openedAt = 0, submitKind = "missing";
function openSubmit({ brand = "", product = "", upc = "", kind = "missing" } = {}) {
  sform.reset();
  submitKind = kind;
  sform.brand.value = brand; sform.product.value = product; sform.upc.value = upc;
  $("sc-submit-h").textContent = kind === "correction" ? "Report a problem or send evidence" : "Suggest a product";
  $("f-msg").textContent = ""; $("f-msg").className = "sc-msg";
  $("f-send").disabled = false;
  openedAt = Date.now();
  if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", "");
  (brand ? sform.product : sform.brand).focus();
}
$("sc-open-submit").addEventListener("click", () => openSubmit({ product: input.value.trim() }));
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-submit-open]");
  if (b) openSubmit({ brand: b.dataset.brand || "", product: b.dataset.product || "", upc: b.dataset.upc || "", kind: b.dataset.kind || "missing" });
  if (e.target.closest("[data-close]")) dlg.close ? dlg.close() : dlg.removeAttribute("open");
});
sform.addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = $("f-msg");
  const fd = Object.fromEntries(new FormData(sform));
  const bad = !fd.brand.trim() ? "Add the brand." : !fd.product.trim() ? "Add the product name." :
    [fd.productUrl, fd.evidenceUrl].some((u) => u && !/^https?:\/\/[^\s]+\.[^\s]+/i.test(u)) ? "Links need to start with http:// or https://" :
    fd.upc && !/^[\d\s-]{6,20}$/.test(fd.upc) ? "The barcode should be digits only." :
    fd.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fd.email) ? "Check the email address, or leave it empty." : "";
  if (bad) { msg.className = "sc-msg err"; msg.textContent = bad; return; }
  $("f-send").disabled = true;
  msg.className = "sc-msg"; msg.textContent = "Sending…";
  try {
    const r = await fetch(SUBMIT_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...fd, kind: submitKind, page: location.pathname + location.search, elapsedMs: Date.now() - openedAt }) });
    const j = await r.json().catch(() => ({}));
    if (r.ok) { msg.className = "sc-msg ok"; msg.textContent = "Thanks, it's in our review queue."; setTimeout(() => dlg.close && dlg.close(), 1600); }
    else if (r.status === 429) { msg.className = "sc-msg err"; msg.textContent = "Too many submissions from your connection. Please try again later."; $("f-send").disabled = false; }
    else if (r.status === 404 || r.status === 503) { msg.className = "sc-msg err"; msg.textContent = "Submissions aren't switched on yet on this site. Please try again later."; $("f-send").disabled = false; }
    else { msg.className = "sc-msg err"; msg.textContent = j.error || "That didn't go through. Please try again."; $("f-send").disabled = false; }
  } catch { msg.className = "sc-msg err"; msg.textContent = "Couldn't reach the server. Check your connection and try again."; $("f-send").disabled = false; }
});

// ---------- barcode scanning (where the browser supports it; typing the UPC always works) ----------
const scanBtn = $("sc-scan");
if ("BarcodeDetector" in window && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
  window.BarcodeDetector.getSupportedFormats().then((f) => { if (f.some((x) => ["upc_a", "ean_13", "upc_e", "ean_8"].includes(x))) scanBtn.hidden = false; }).catch(() => {});
}
scanBtn.addEventListener("click", async () => {
  const wrap = document.createElement("div");
  wrap.className = "sc-scanner";
  wrap.setAttribute("role", "dialog"); wrap.setAttribute("aria-label", "Barcode scanner");
  wrap.innerHTML = `<div><video playsinline muted></video><p>Point your camera at the barcode.</p><p><button class="sc-btn ghost" type="button">Cancel</button></p></div>`;
  document.body.appendChild(wrap);
  let stream, stop = false;
  const end = () => { stop = true; if (stream) stream.getTracks().forEach((t) => t.stop()); wrap.remove(); scanBtn.focus(); };
  wrap.querySelector("button").addEventListener("click", end);
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
    const video = wrap.querySelector("video");
    video.srcObject = stream; await video.play();
    const det = new window.BarcodeDetector({ formats: ["upc_a", "ean_13", "upc_e", "ean_8"] });
    const tick = async () => {
      if (stop) return;
      try {
        const codes = await det.detect(video);
        const c = codes.find((x) => /^\d{8,14}$/.test(x.rawValue));
        if (c) { end(); input.value = c.rawValue; navigate({ q: c.rawValue }); return; }
      } catch { /* keep trying */ }
      requestAnimationFrame(tick);
    };
    tick();
  } catch {
    wrap.querySelector("p").textContent = "Camera unavailable. You can type the barcode number into the search box instead.";
  }
});

// ---------- boot ----------
S.init().then(({ meta, programs }) => {
  META = meta; PROGRAMS = programs;
  for (const [sid, s] of Object.entries(meta.sources)) for (const p of s.programs || []) programSource[p] = sid;
  $("sc-cats").innerHTML = S.cats.map((c) => `<a class="sc-chip" href="${href({ c: c.id })}" data-nav data-c="${c.id}">${esc(c.label)}</a>`).join("");
  const certSources = Object.values(meta.sources).filter((s) => s.certificationSource);
  $("sc-sources").innerHTML = `<h3 class="sc-h3">Sources</h3><div class="sc-sources">
    ${Object.values(meta.sources).filter((s) => s.role === "catalog" || s.certificationSource).map((s) => `<span class="sc-src${s.integrated ? " on" : ""}"><i aria-hidden="true"></i>${esc(s.name.split(" (")[0])} · ${s.integrated ? "connected" : "not connected yet"}</span>`).join("")}
    </div><p class="sc-meta" style="margin-top:8px">Catalog: ${plural(meta.counts.products, "product")} from NIH label data (export ${fmtDate(meta.dsld && meta.dsld.exportLastModified)}). Certification registries connected: ${certSources.filter((s) => s.integrated).length} of ${certSources.length}. Updated ${fmtDate(meta.generatedAt)}.</p>`;
  route({ focus: false });
}).catch(failure);

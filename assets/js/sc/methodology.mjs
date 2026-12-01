// Methodology page: renders the live source list and the program comparison from the same data the search uses.
import { SCOPE, sourceHealth } from "./status.mjs";

const BASE = "/supplement-check/data/";
const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ESC[c]);
const fmt = (iso) => (iso ? new Date(String(iso).length === 10 ? iso + "T12:00:00Z" : iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "—");
const link = (u, t) => (/^https?:\/\//.test(u || "") ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${t} <span aria-hidden="true">↗</span></a>` : t);
const REASON = { permission_required: "Needs permission (no authorized API or export)", paywalled_commercial: "Paywalled commercial content", terms_prohibit_commercial_use: "Terms prohibit commercial use" };

Promise.all([fetch(BASE + "meta.json").then((r) => r.json()), fetch(BASE + "programs.json").then((r) => r.json())]).then(([meta, prog]) => {
  const rows = Object.entries(meta.sources).filter(([, s]) => s.role === "catalog" || s.certificationSource || s.integration === "integrated").map(([, s]) => {
    const h = sourceHealth(s, Date.now());
    const state = s.integrated ? `Connected · ${h === "fresh" ? "up to date" : h === "stale" ? "older than usual" : h === "expired" ? "out of date" : ""}` : REASON[s.reason] || "Not connected";
    return `<tr><th scope="row">${link(s.homeUrl, esc(s.name))}</th><td>${esc(state)}</td><td>${s.lastSuccess ? fmt(s.lastSuccess) : "—"}</td><td>${s.batchLevel === true ? "Product + batch" : s.productLevel ? "Product" : "—"}</td></tr>`;
  }).join("");
  document.getElementById("m-source-table").innerHTML = `<div class="sc-scope-wrap" style="margin-top:12px"><table class="sc-scope"><thead><tr><th scope="col">Source</th><th scope="col">Status</th><th scope="col">Last updated</th><th scope="col">Detail available</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="sc-meta" style="margin-top:8px">Catalog: ${Number(meta.counts.products).toLocaleString("en-US")} products from the NIH export dated ${fmt(meta.dsld && meta.dsld.exportLastModified)}. Data built ${fmt(meta.generatedAt)}. ${esc(meta.attribution)}</p>`;

  const ids = Object.entries(prog.programs).filter(([, p]) => p.level === "finished_product");
  const cell = (st) => `<span class="sc-cov ${st}"><b aria-hidden="true">${st === "covered" ? "✓" : st === "not_covered" ? "–" : "?"}</b><span class="sr-only">${st === "covered" ? "confirmed in scope" : st === "not_covered" ? "not in scope" : "unknown"}</span></span>`;
  const matrix = `<div class="sc-scope-wrap" style="margin-top:12px"><table class="sc-scope"><thead><tr><th scope="col">Program</th>${SCOPE.map((s) => `<th scope="col" title="${esc(s.label)}">${esc(s.label)}</th>`).join("")}</tr></thead><tbody>
    ${ids.map(([id, p]) => `<tr><th scope="row">${esc(p.name)}</th>${SCOPE.map((s) => `<td>${cell(((p.scope || {})[s.id] || {}).state || "unknown")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  const cards = Object.entries(prog.programs).map(([id, p]) => `<div class="sc-card" id="p-${esc(id)}"><h4>${esc(p.name)} <span class="small">· ${esc((prog.orgs[p.org] || {}).name || p.org)}${p.level !== "finished_product" ? " · " + esc(p.level.replace(/_/g, " ")) + " (not a finished-product certification)" : ""}</span></h4>
      <p>${esc(p.verificationMethod)}</p>${p.batchModel ? `<p><b>Batches:</b> ${esc(p.batchModel)}</p>` : ""}
      ${(p.means || []).length ? `<p><b>Means:</b> ${esc(p.means.join(" "))}</p>` : ""}
      ${(p.doesNotMean || []).length ? `<p><b>Doesn't mean:</b> ${esc(p.doesNotMean.join(" "))}</p>` : ""}
      <p class="small">${p.reviewStatus === "reviewed" ? "Methodology reviewed " + fmt(p.reviewed) : p.reviewStatus === "partial" ? "Partly reviewed " + fmt(p.reviewed) + "; unlisted areas shown as unknown" : "Not yet reviewed; shown as unknown"} · ${(p.sources || []).map((s) => link(s.url, "source")).join(" · ")}</p></div>`).join("");
  document.getElementById("m-programs").innerHTML = matrix + `<div class="sc-cards" style="margin-top:14px">${cards}</div>`;
}).catch(() => {
  for (const id of ["m-source-table", "m-programs"]) document.getElementById(id).innerHTML = `<p class="sc-meta">Couldn't load this table right now.</p>`;
});

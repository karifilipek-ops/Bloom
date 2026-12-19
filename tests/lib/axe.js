// Scoped axe-core runs (CONTRACTS C22): WCAG 2.2 AA tags, a list of scopes, and the known-gaps file.
//   const { axe } = require("./lib/axe");
//   const v = await axe(page, [".bm-acct", "dialog[open]"]);   // -> violations not listed in tests/a11y-known-gaps.json
// Each violation is { id, impact, help, targets: [selector...] }. axe-core comes from node_modules (C18); no network.
// A scope that isn't on the page is an error, so a check can't pass by looking at nothing.
"use strict";
const fs = require("fs"), path = require("path");
const SRC = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const GAPS = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "a11y-known-gaps.json"), "utf8")).entries || [];
async function axe(page, scopes, o = {}) {
  if (!(await page.evaluate(() => !!window.axe))) await page.addScriptTag({ content: SRC });
  const list = Array.isArray(scopes) ? scopes : [scopes];
  for (const s of list) if (!(await page.$(s))) throw new Error("axe: scope not on the page: " + s);
  const res = await page.evaluate(({ ctx, tags }) => window.axe.run(ctx, { runOnly: { type: "tag", values: tags }, resultTypes: ["violations"] }),
    { ctx: { include: list.map((s) => [s]), exclude: (o.exclude || []).map((s) => [s]) }, tags: TAGS });
  const out = [];
  for (const v of res.violations) {
    const targets = v.nodes.map((n) => n.target.join(" ")).filter((t) => !GAPS.some((g) => g.id === v.id && (!g.target || g.target === t)));
    if (targets.length) out.push({ id: v.id, impact: v.impact, help: v.help, targets });
  }
  return out;
}
module.exports = { axe, TAGS };

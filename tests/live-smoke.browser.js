// Live smoke checks: run by hand (or by the ops watch) AFTER a deploy, never in CI or a browser shard.
//   npm run test:live                              checks https://www.bodymath.io
//   LIVE_BASE=https://<preview>.vercel.app npm run test:live
//   LIVE_ACCOUNTS=1|0                              overrides the launch switch read from assets/js/layout.js
// Read-only: it sends GET requests and reads response headers. It never signs in or writes anything.
// Sections are added by the areas that own them; each section is self-contained.
const fs = require("fs"), path = require("path");
const { request } = require("playwright");
const LIVE = (process.env.LIVE_BASE || "https://www.bodymath.io").replace(/\/+$/, "");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };

// The launch switch: LIVE_ACCOUNTS (1/true or 0/false) when given, else ACCOUNTS_LIVE in assets/js/layout.js.
function accountsLive() {
  const env = process.env.LIVE_ACCOUNTS;
  if (env != null && env !== "") return /^(1|true|yes|on)$/i.test(env);
  const src = fs.readFileSync(path.join(__dirname, "..", "assets", "js", "layout.js"), "utf8");
  const m = src.match(/\bvar\s+ACCOUNTS_LIVE\s*=\s*(true|false)\s*;/);
  if (!m) throw new Error("live smoke: ACCOUNTS_LIVE not found in assets/js/layout.js (set LIVE_ACCOUNTS=1|0)");
  return m[1] === "true";
}
// vercel.json sends the member pages to / on the public hosts until launch; a preview host serves them as usual.
const PUBLIC_HOST = /^((www\.)?bodymath\.io|trainbloom-calculators\.vercel\.app)$/;

(async () => {
  const launched = accountsLive();
  const host = new URL(LIVE).hostname;
  const gated = !launched && PUBLIC_HOST.test(host);
  const api = await request.newContext({ maxRedirects: 0, ignoreHTTPSErrors: false });
  console.log("Live smoke against " + LIVE + " (accounts " + (launched ? "launched" : "not launched") + (gated ? ": member pages redirect to /" : "") + ")");

  const get = async (p) => { try { return { res: await api.get(LIVE + p, { timeout: 20000 }) }; } catch (e) { return { err: String(e.message || e).split("\n")[0] }; } };
  const frameHeaders = (label, h) => {   // header names are lower-case
    ok(h["x-frame-options"] === "DENY", label + ": X-Frame-Options DENY (" + h["x-frame-options"] + ")");
    const csp = [h["content-security-policy"], h["content-security-policy-report-only"]].filter(Boolean);
    ok(csp.length > 0 && csp.every((v) => /frame-ancestors\s+'none'/.test(v)),
      label + ": a CSP header (report-only or enforced) with frame-ancestors 'none' (" + (csp.join(" | ") || "none") + ")");
  };

  console.log("P8. Member pages can't be framed and keep the referrer on the site");
  if (gated) {
    const home = await get("/");
    if (!home.res) ok(false, "/: answered (" + home.err + ")");
    else { ok(home.res.status() === 200, "/: 200 (" + home.res.status() + ")"); frameHeaders("/", home.res.headers()); }
  }
  for (const p of ["/profile/", "/trending-weight-tracker/"]) {
    const { res, err } = await get(p);
    if (!res) { ok(false, p + ": answered (" + err + ")"); continue; }
    const h = res.headers();
    if (gated) {
      const loc = h["location"] || "";
      ok([302, 307].includes(res.status()) && /^(https?:\/\/[^/]+)?\/$/.test(loc), p + ": before launch, a temporary redirect to / (" + res.status() + " " + loc + ")");
      frameHeaders(p + " (redirect)", h);
    } else {
      ok(res.status() === 200, p + ": 200 (" + res.status() + ")");
      frameHeaders(p, h);
      ok(h["referrer-policy"] === "same-origin", p + ": Referrer-Policy same-origin (" + h["referrer-policy"] + ")");
    }
  }

  await api.dispose();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();

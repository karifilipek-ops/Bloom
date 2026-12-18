// Live smoke checks: run by hand (or by the ops watch) AFTER a deploy, never in CI or a browser shard.
//   npm run test:live                              checks https://www.bodymath.io
//   LIVE_BASE=https://<preview>.vercel.app npm run test:live
// Read-only: it sends GET requests and reads response headers. It never signs in or writes anything.
// Sections are added by the areas that own them; each section is self-contained.
const { request } = require("playwright");
const LIVE = (process.env.LIVE_BASE || "https://www.bodymath.io").replace(/\/+$/, "");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };

(async () => {
  const api = await request.newContext({ maxRedirects: 0, ignoreHTTPSErrors: false });
  console.log("Live smoke against " + LIVE);

  console.log("P8. Member pages can't be framed and keep the referrer on the site");
  for (const path of ["/profile/", "/trending-weight-tracker/"]) {
    let res = null, err = "";
    try { res = await api.get(LIVE + path, { timeout: 20000 }); } catch (e) { err = String(e.message || e).split("\n")[0]; }
    if (!res) { ok(false, path + ": answered (" + err + ")"); continue; }
    const h = res.headers();   // header names are lower-case
    ok(res.status() === 200, path + ": 200 (" + res.status() + ")");
    ok(h["x-frame-options"] === "DENY", path + ": X-Frame-Options DENY (" + h["x-frame-options"] + ")");
    ok(h["referrer-policy"] === "same-origin", path + ": Referrer-Policy same-origin (" + h["referrer-policy"] + ")");
    const csp = [h["content-security-policy"], h["content-security-policy-report-only"]].filter(Boolean);
    ok(csp.length > 0 && csp.every((v) => /frame-ancestors\s+'none'/.test(v)),
      path + ": a CSP header (report-only or enforced) with frame-ancestors 'none' (" + (csp.join(" | ") || "none") + ")");
  }

  await api.dispose();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();

// The no-network guard (tests/lib/no-network.js, F12) and its reach: a page's request to a host that isn't local is
// aborted before it leaves the machine and turns the suite's network check red; the fake project, localhost and hosts
// the launch maps to 127.0.0.1 pass; browser.newPage() is covered too. Then, by reading the files: every photo browser
// suite runs under the guard and prints its check, and none sends a request on to the network with route.continue().
// Off-host URLs use the reserved .invalid domain, so even a guard that failed open could not reach a real host.
//   BASE=http://localhost:8765 node tests/no-network.browser.js
"use strict";
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const NN = require("./lib/no-network.js");
const F = require("./fake-supabase.js");
NN.guard(chromium);
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const BASE = process.env.BASE || "http://localhost:8765", PORT = +(new URL(BASE).port || 80);
const STG = "https://stagingtestref.supabase.co", UID = "11111111-2222-3333-4444-555555555555";
const OFF = "https://photos.offhost.invalid/x.jpg";
// what report() would print, without counting it in this suite's totals
const verdict = () => { let r = null; NN.report((c, m) => { r = { c, m }; }); return r; };
const reset = () => { NN.blocked.length = 0; };
// a fetch from the page: "ok <status>" or "error"
const get = (p, url) => p.evaluate((u) => fetch(u).then((r) => "ok " + r.status, () => "error"), url);

(async () => {
  const b = await chromium.launch();
  try {
    console.log("1. An off-host request is stopped and reported");
    reset();
    let ctx = await b.newContext(); let p = await ctx.newPage();
    await p.goto(BASE + "/privacy/");
    ok(NN.blocked.length === 0 && verdict().c === true, "a page on localhost: nothing blocked, the network check passes");
    const r = await get(p, OFF);
    await p.evaluate((u) => new Promise((res) => { const im = new Image(); im.onload = im.onerror = res; im.src = u + "?img"; }), OFF);
    const v = verdict();
    ok(r === "error" && NN.blocked.length === 2 && NN.blocked.every((x) => x.endsWith(OFF)), "a fetch and an image from another host are aborted and recorded (" + NN.blocked.join(", ") + ")");
    ok(v.c === false && /photos\.offhost\.invalid/.test(v.m), "...and the suite's network check fails, naming the host [" + v.m + "]");
    await ctx.close();

    console.log("2. What stays on this machine passes");
    reset();
    ctx = await b.newContext(); const db = F.makeDb(); await F.install(ctx, STG, db, UID);
    p = await ctx.newPage(); await p.goto(BASE + "/privacy/");
    const fake = await get(p, STG + "/rest/v1/rpc/member_me");
    ok(fake === "ok 200" && NN.blocked.length === 0, "the fake project's host (a route the suite added after the guard) answers and is not blocked");
    const lo = await p.goto("http://127.0.0.1:" + PORT + "/privacy/");
    ok(lo && lo.status() === 200 && NN.blocked.length === 0, "127.0.0.1 is local");
    await ctx.close();
    const pg = await b.newPage();
    await pg.goto(BASE + "/privacy/");
    ok((await get(pg, OFF)) === "error" && NN.blocked.length === 1, "browser.newPage() gets the guard too");
    await pg.close(); reset();

    console.log("3. Hosts the launch maps to this machine");
    const lb = await chromium.launch({ args: ["--host-resolver-rules=MAP mapped.bodymath.invalid 127.0.0.1:" + PORT] });
    ctx = await lb.newContext(); p = await ctx.newPage();
    await p.goto("http://mapped.bodymath.invalid/privacy/");
    ok(/privacy/i.test(await p.title()) && NN.blocked.length === 0, "a host --host-resolver-rules maps to 127.0.0.1 loads from the local server and is not blocked");
    ok((await get(p, OFF)) === "error" && NN.blocked.length === 1, "...while other hosts are still stopped in that browser");
    await lb.close(); reset();
    ok(NN.mappedHosts(["--host-resolver-rules=MAP a.test 127.0.0.1:" + PORT + ", MAP b.test 10.0.0.5:80"]).has("a.test") && !NN.mappedHosts(["--host-resolver-rules=MAP b.test 10.0.0.5:80"]).has("b.test"),
      "only hosts mapped to a loopback address count as local");

    console.log("4. Every photo browser suite runs under the guard");
    const T = path.join(__dirname);
    const suites = fs.readdirSync(T).filter((f) => /^photos-.*\.browser\.js$/.test(f)).concat(["body.browser.js", "privacy.browser.js"]);
    const read = (f) => fs.readFileSync(path.join(T, f), "utf8");
    const harness = read("photos-harness.js");
    ok(/NN\.guard\(chromium\)/.test(harness) && /t\.done = \(\) => \{ NN\.report\(t\.ok\);/.test(harness), "photos-harness.js turns the guard on when required and prints the check from counter().done()");
    const unguarded = suites.filter((f) => { const s = read(f); return !(/require\("\.\/photos-harness(\.js)?"\)/.test(s) && /\bt\.done\(\)/.test(s)) && !(/NN\.guard\(chromium\)/.test(s) && /NN\.report\(ok\)/.test(s)); });
    ok(suites.length > 15 && unguarded.length === 0, "each photo browser suite uses the harness (and t.done) or calls NN.guard and NN.report itself (" + suites.length + " suites" + (unguarded.length ? "; not: " + unguarded.join(", ") : "") + ")");
    const cont = suites.concat(["photos-harness.js", "fake-supabase.js", "lib/account-api.js"]).filter((f) => /\.continue\(/.test(read(f)));
    ok(cont.length === 0, "no photo suite or helper passes a request on to the network with route.continue()" + (cont.length ? " (" + cont.join(", ") + ")" : ""));
  } catch (e) { ok(false, "suite crashed: " + ((e && e.stack) || e)); }
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail || !pass ? 1 : 0);
})();

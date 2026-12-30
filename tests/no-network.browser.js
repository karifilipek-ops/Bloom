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
// a fetch from the page: "ok <status>", "error", or "timeout" after 8 s
const get = (p, url) => p.evaluate((u) => Promise.race([fetch(u).then((r) => "ok " + r.status, () => "error"), new Promise((r) => setTimeout(() => r("timeout"), 8000))]), url);

// an error thrown inside a route handler (a request that got out and failed) is a failure here, not a crash
process.on("unhandledRejection", (e) => ok(false, "no unhandled error from a route handler: " + String((e && e.message) || e).split("\n")[0].slice(0, 160)));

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

    console.log("4. Requests a suite's own code sends: route.continue, route.fetch, APIRequestContext, WebSockets");
    reset();
    // (a continue may change the URL but not its scheme, so the off-host target here is http like the page)
    ctx = await b.newContext(); await ctx.route("**/privacy/**", (r) => r.continue({ url: OFF.replace("https:", "http:") + "?continue-override" }).catch(() => {}));
    p = await ctx.newPage(); await p.goto(BASE + "/privacy/").catch(() => {});
    ok(NN.blocked.some((x) => /offhost\.invalid\/x\.jpg \(route\.continue\)$/.test(x)), "route.continue({ url }) pointing off this machine is aborted and recorded (" + NN.blocked.join(", ") + ")");
    await ctx.close(); reset();
    ctx = await b.newContext(); await ctx.route(OFF + "**", (r) => r.continue());
    p = await ctx.newPage(); await p.goto(BASE + "/privacy/");
    ok((await get(p, OFF)) === "error" && NN.blocked.length === 1 && /\(route\.continue\)$/.test(NN.blocked[0]), "a suite route that continues an off-host request to the network is aborted and recorded");
    await ctx.close(); reset();
    ctx = await b.newContext(); await ctx.route(OFF + "**", async (r) => { const res = await r.fetch(); return r.fulfill({ status: res.status(), body: "stub" }); });
    p = await ctx.newPage(); await p.goto(BASE + "/privacy/");
    const viaFetch = await get(p, OFF);
    ok(viaFetch === "error" || /^ok/.test(viaFetch), "route.fetch() of an off-host request doesn't stall the page (" + viaFetch + ")");
    ok(NN.blocked.length === 1 && /\(route\.fetch\)$/.test(NN.blocked[0]) && verdict().c === false, "route.fetch() of an off-host URL sends nothing, is recorded and turns the check red (" + NN.blocked.join(", ") + ")");
    reset();
    const lr = await ctx.request.get(OFF + "?api");
    const pr = await (await require("playwright").request.newContext()).get(OFF + "?standalone");
    ok(lr.status() === 599 && pr.status() === 599 && NN.blocked.length === 2 && NN.blocked.every((x) => /\(APIRequestContext\)$/.test(x)), "context.request and playwright.request calls to another host send nothing, answer 599 and are recorded");
    reset();
    const local = await ctx.request.get(BASE + "/privacy/");
    const viaRoute = await (async () => { let st = null; await ctx.route("**/terms-probe/**", async (r) => { const res = await r.fetch({ url: BASE + "/privacy/" }); st = res.status(); return r.fulfill({ response: res }); }); await p.goto(BASE + "/terms-probe/x"); return st; })();
    ok(local.status() === 200 && viaRoute === 200 && NN.blocked.length === 0, "the same calls to the local server go through (" + local.status() + ", " + viaRoute + ")");
    await ctx.close(); reset();
    ctx = await b.newContext(); p = await ctx.newPage(); await p.goto(BASE + "/privacy/");
    await p.evaluate(() => new Promise((r) => { const w = new WebSocket("wss://socket.offhost.invalid/live"); w.onclose = w.onerror = () => r(); setTimeout(r, 3000); }));
    ok(NN.blocked.length === 1 && /^WEBSOCKET wss:\/\/socket\.offhost\.invalid\/live/.test(NN.blocked[0]), "a WebSocket to another host is closed without connecting and recorded (" + NN.blocked.join(", ") + ")");
    ok(NN.isLocal("ws://localhost/x") && NN.isLocal("wss://127.0.0.1/x") && !NN.isLocal("ws://socket.offhost.invalid/x") && !NN.isLocal("relative/path") && NN.isLocal("data:text/plain,x"),
      "ws and wss hosts are checked like http; a relative URL is not known to be local");
    await ctx.close(); reset();
    const pc = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(require("os").tmpdir(), "bm-nn-")));
    p = await pc.newPage(); await p.goto(BASE + "/privacy/");
    ok((await get(p, OFF)) === "error" && NN.blocked.length === 1, "chromium.launchPersistentContext() gets the guard too");
    await pc.close(); reset();
    NN.note("curl " + OFF);
    ok(verdict().c === false && /NODE curl/.test(verdict().m), "a download the suite's Node code makes (NN.note) turns the check red");
    reset();

    console.log("5. Every test:photos browser suite runs under the guard");
    const T = path.join(__dirname);
    const files = (/--files (\S+)/.exec(require("../package.json").scripts["test:photos"]) || [, ""])[1].split(",").filter(Boolean);
    // this file is the guard's own test (it checks report() without counting it), so it is left out
    const suites = files.map((f) => f.replace(/^tests\//, "")).filter((f) => f !== "no-network.browser.js");
    const read = (f) => fs.readFileSync(path.join(T, f), "utf8");
    const harness = read("photos-harness.js");
    ok(/NN\.guard\(chromium\)/.test(harness) && /t\.done = \(\) => \{ NN\.report\(t\.ok\);/.test(harness), "photos-harness.js turns the guard on when required and prints the check from counter().done()");
    const viaHarness = (s) => /require\("\.\/photos-harness(\.js)?"\)/.test(s) && /\bt\.done\(\)/.test(s);
    const unguarded = suites.filter((f) => { const s = read(f); return !viaHarness(s) && !(/NN\.guard\(chromium\)/.test(s) && /NN\.report\(ok\)/.test(s)); });
    ok(suites.length >= 21 && suites.includes("members.browser.js") && unguarded.length === 0,
      "each photo browser suite uses the harness (and t.done) or calls NN.guard and NN.report itself (" + suites.length + " suites from test:photos" + (unguarded.length ? "; not: " + unguarded.join(", ") : "") + ")");
    // the guard wraps launches made after it is installed: nothing may launch a browser before guard() runs
    const early = suites.filter((f) => {
      const s = read(f).replace(/^\s*\/\/.*$/gm, ""), on = viaHarness(s) ? s.search(/require\("\.\/photos-harness/) : s.search(/NN\.guard\(chromium\)/);
      const launch = s.search(/\.(launch|launchPersistentContext)\(/);
      return on < 0 || (launch >= 0 && launch < on);
    });
    ok(early.length === 0, "no test:photos suite launches a browser before the guard is on" + (early.length ? " (" + early.join(", ") + ")" : ""));
    // the runtime hooks cover these, and each use is listed here with why it is local, so a new one is looked at
    const RISKY = /\.(continue|fetch)\(|launchPersistentContext|request\.newContext|\.request\.(get|post|put|patch|delete|head|fetch)\(|routeWebSocket|connectToServer/;
    const ALLOW = [
      ["photos-access.browser.js", "r.fetch({ url: BASE + u.pathname + u.search })"],   // the vercel.app alias, answered by the local server
      ["members-harness.js", "route.fetch({ url: BASE + u.pathname + u.search })"],     // the same, for the members suites
      ["staging-site.browser.js", "route.fetch({ url: BASE + url.pathname + url.search })"],
      ["members.browser.js", 'route("**/assets/js/weight-tracker.js", async (route) => { const r = await route.fetch();'],   // a local asset
      ["members.browser.js", "route.fetch({ url: BASE + u.pathname + u.search })"],   // www.bodymath.io answered by the local server
      ["members-2.browser.js", "(await p.request.get(m.BASE + u)).status()"],   // P6: the legal pages, from the local server (m.BASE)
    ];
    const hits = [];
    suites.concat(["photos-harness.js", "fake-supabase.js", "members-harness.js", "lib/account-api.js"]).forEach((f) => read(f).split("\n").forEach((l, i) => {
      if (/^\s*\/\//.test(l) || !RISKY.test(l.replace(/\bp\.evaluate\(.*$/, ""))) return;
      if (!ALLOW.some(([af, snip]) => af === f && l.includes(snip))) hits.push(f + ":" + (i + 1) + ": " + l.trim().slice(0, 100));
    }));
    ok(hits.length === 0, "every route.continue, route.fetch, APIRequestContext, launchPersistentContext and WebSocket-route use in the test:photos suites and their helpers is on the local allowlist" + (hits.length ? ":\n         " + hits.join("\n         ") : ""));
  } catch (e) { ok(false, "suite crashed: " + ((e && e.stack) || e)); }
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail || !pass ? 1 : 0);
})();

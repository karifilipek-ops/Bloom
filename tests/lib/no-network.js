// No network for the browser suites (F12): every request a page makes must stay on this machine. guard(chromium) wraps
// chromium.launch so that each context the suite opens (browser.newContext, browser.newPage) gets one catch-all route,
// registered before any of the suite's own routes: a request to a host that isn't local and that no later route
// answers (the fake Supabase project, the suite's own stubs) is aborted and recorded. Local means localhost, 127.0.0.1,
// [::1], or a host the launch's --host-resolver-rules MAP to one of those (the emulated live hosts). data:, blob: and
// other non-http(s) URLs never leave the machine and aren't routed. A suite that wants a request to reach the network
// would have to route.continue() it itself; none does (tests/no-network.test.js checks the photo suites for that).
//   const NN = require("./lib/no-network"); NN.guard(chromium);   // before the first chromium.launch
//   ...
//   NN.report(ok);   // one named check: "network: no request left this machine (...)", red with the hosts it saw
// The check is printed by report() so a suite's pass count includes it; tests/photos-harness.js calls guard() when it
// is required and report() from counter().done().
"use strict";
const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const blocked = [];
let installed = false;

// hosts a launch's --host-resolver-rules send to this machine ("MAP host 127.0.0.1:8765, MAP other 127.0.0.1:8765")
function mappedHosts(args) {
  const out = new Set();
  (args || []).forEach((a) => {
    const m = /^--host-resolver-rules=(.*)$/.exec(String(a)); if (!m) return;
    m[1].split(",").forEach((rule) => {
      const r = /^\s*MAP\s+(\S+)\s+(\S+)\s*$/.exec(rule); if (!r) return;
      const to = r[2].replace(/:\d+$/, "");
      if (LOCAL.has(to)) out.add(r[1].toLowerCase());
    });
  });
  return out;
}
const isLocal = (u, mapped) => !/^https?:$/.test(u.protocol) || LOCAL.has(u.hostname) || mapped.has(u.hostname.toLowerCase());

async function protect(ctx, mapped) {
  if (ctx.__bmNoNetwork) return ctx;
  ctx.__bmNoNetwork = true;
  await ctx.route((u) => !isLocal(u, mapped), (route) => {
    const r = route.request();
    blocked.push(r.method() + " " + r.url().split("?")[0]);
    return route.abort("blockedbyclient").catch(() => {});
  });
  return ctx;
}
function guard(chromium) {
  if (installed || chromium.__bmNoNetwork) return;
  installed = true; chromium.__bmNoNetwork = true;
  const launch = chromium.launch.bind(chromium);
  chromium.launch = async (opts) => {
    const b = await launch(opts), mapped = mappedHosts(opts && opts.args);
    const newContext = b.newContext.bind(b);
    // Playwright's browser.newPage() opens its context through this.newContext, so it is covered too
    b.newContext = async (o) => protect(await newContext(o), mapped);
    return b;
  };
}
// one named check for the suite's log; returns the blocked requests
function report(ok) {
  const hosts = [...new Set(blocked.map((x) => { try { return new URL(x.split(" ")[1]).host; } catch (e) { return x; } }))];
  ok(installed && blocked.length === 0, "network: no request left this machine (only localhost, the fake project and hosts mapped to 127.0.0.1)" + (blocked.length ? " [" + blocked.length + " blocked: " + hosts.join(", ") + "; first " + blocked[0] + "]" : ""));
  return blocked.slice();
}
module.exports = { guard, report, blocked, mappedHosts, isLocal };

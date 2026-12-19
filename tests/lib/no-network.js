// No network for the browser suites (F12): every request a suite makes must stay on this machine.
//   const NN = require("./lib/no-network"); NN.guard(chromium);   // before the suite's first launch
//   ...
//   NN.report(ok);   // one named check: "network: no request left this machine (...)", red with what it blocked
// guard(chromium) wraps chromium.launch and chromium.launchPersistentContext. Every context they open
// (browser.newContext, browser.newPage, the persistent context) gets, before any of the suite's own routes:
//   - a catch-all route: a page request (fetch, image, beacon, popup, iframe, worker, a route.fallback({ url })
//     override) to a host that isn't local and that no later route answers is aborted and recorded;
//   - a catch-all WebSocket route: a ws:// or wss:// socket to a host that isn't local is closed without connecting.
// The first guarded launch also patches Playwright's own Route and APIRequestContext classes (once per process), so
// the ways a suite's code can send a request itself are held to the same rule:
//   - route.continue() / the network fallback: the final URL (an overridden url included) must be local, else the
//     request is aborted and recorded;
//   - route.fetch(), context.request.* and playwright.request.newContext().*: the URL must be local, else nothing is
//     sent, the call is recorded and answers a stand-in response with status 599 and an empty body.
// Local means localhost, 127.0.0.1, [::1], or a host the launch's --host-resolver-rules MAP to one of those (the
// emulated live hosts). data:, blob:, about: and other non-network URLs are local. A browser launched before
// guard() is not wrapped; tests/no-network.browser.js checks that no photo suite does that, and that none uses
// routeWebSocket or connectToServer (which could open a socket past the catch-all).
// note(what) records a request made outside the browser (a download by the suite's own Node code), so the check
// fails for it too.
"use strict";
const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const NET = /^(https?|wss?):$/;
const blocked = [];
let installed = false, patched = false;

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
// u: a URL object or a string; a string that isn't an absolute URL (a relative one) is not known to be local
function isLocal(u, mapped) {
  let url = u;
  if (!(u instanceof URL)) { try { url = new URL(String(u)); } catch (e) { return false; } }
  return !NET.test(url.protocol) || LOCAL.has(url.hostname) || (!!mapped && mapped.has(url.hostname.toLowerCase()));
}
const short = (u) => String(u).split("?")[0];

// Playwright's Route and APIRequestContext classes, patched once. Route: the network continue (route.continue, and
// the last fallback) goes through _innerContinue; APIRequestContext: route.fetch, context.request and
// playwright.request all go through _innerFetch (playwright-core 1.63.0, pinned in package.json; the self-test fails
// if these hooks stop being reached).
function patchClasses(routeProto, apiProto) {
  if (patched) return;
  patched = true;
  const cont = routeProto._innerContinue;
  routeProto._innerContinue = async function (isFallback) {
    const req = this.request(), o = req._fallbackOverridesForContinue() || {}, url = o.url || req.url();
    const mapped = this._context && this._context.__bmMapped;
    if (!isLocal(url, mapped)) {
      blocked.push((o.method || req.method()) + " " + short(url) + " (route.continue)");
      return await this._raceWithTargetClose(this._channel.abort({ errorCode: "blockedbyclient" }, { signal: undefined, timeout: 0 }));
    }
    return cont.call(this, isFallback);
  };
  const inner = apiProto._innerFetch;
  apiProto._innerFetch = async function (options = {}) {
    const url = options.url !== undefined ? options.url : options.request && options.request.url();
    if (!isLocal(url, this.__bmMapped)) {
      const method = options.method || (options.request && options.request.method()) || "GET";
      blocked.push(method + " " + short(url) + " (" + (options.request ? "route.fetch" : "APIRequestContext") + ")");
      return blockedResponse(url);
    }
    return inner.call(this, options);
  };
}
// what a blocked route.fetch or APIRequestContext call gets instead of a response: status 599, empty body (throwing
// instead would stall the page's request inside the suite's route handler). route.fulfill({ response }) with it
// answers an empty 200, since it isn't a real APIResponse; either way the request is recorded and the check is red.
function blockedResponse(url) {
  const why = "blocked by tests/lib/no-network.js: " + short(url) + " is not on this machine";
  return { status: () => 599, statusText: () => why, ok: () => false, url: () => String(url), headers: () => ({}), headersArray: () => [],
    allHeaders: async () => ({}), body: async () => Buffer.alloc(0), text: async () => "", json: async () => { throw new Error(why); }, dispose: async () => {} };
}
// the classes' prototypes, from a throwaway context: a context's request object, and one routed request
async function probe(ctx) {
  let routeProto = null;
  await ctx.route("http://no-network-probe.invalid/", (r) => { routeProto = Object.getPrototypeOf(r); return r.fulfill({ body: "probe" }); });
  const p = await ctx.newPage();
  await p.goto("http://no-network-probe.invalid/");
  await p.close();
  if (!routeProto || typeof routeProto._innerContinue !== "function" || typeof Object.getPrototypeOf(ctx.request)._innerFetch !== "function") throw new Error("no-network: Playwright's Route or APIRequestContext no longer has the hooks this guard patches");
  patchClasses(routeProto, Object.getPrototypeOf(ctx.request));
}

async function protect(ctx, mapped) {
  if (ctx.__bmNoNetwork) return ctx;
  ctx.__bmNoNetwork = true; ctx.__bmMapped = mapped; ctx.request.__bmMapped = mapped;
  await ctx.route((u) => !isLocal(u, mapped), (route) => {
    const r = route.request();
    blocked.push(r.method() + " " + short(r.url()));
    return route.abort("blockedbyclient").catch(() => {});
  });
  await ctx.routeWebSocket((u) => !isLocal(u, mapped), (ws) => {
    blocked.push("WEBSOCKET " + short(ws.url()));
    ws.close({ code: 1008, reason: "no-network" }).catch(() => {});
  });
  return ctx;
}
function guard(chromium) {
  if (installed || chromium.__bmNoNetwork) return;
  installed = true; chromium.__bmNoNetwork = true;
  const launch = chromium.launch.bind(chromium), persistent = chromium.launchPersistentContext.bind(chromium);
  chromium.launch = async (opts) => {
    const b = await launch(opts), mapped = mappedHosts(opts && opts.args);
    const newContext = b.newContext.bind(b);
    if (!patched) { const c = await newContext(); try { await probe(c); } finally { await c.close(); } }
    // Playwright's browser.newPage() opens its context through this.newContext, so it is covered too
    b.newContext = async (o) => protect(await newContext(o), mapped);
    return b;
  };
  chromium.launchPersistentContext = async (dir, opts) => {
    const ctx = await persistent(dir, opts);
    await protect(ctx, mappedHosts(opts && opts.args));
    if (!patched) await probe(ctx);
    return ctx;
  };
}
// a request made outside the browser by the suite's own code (e.g. a download with curl)
function note(what) { blocked.push("NODE " + what); }
// A suite that crashes (a blocked route.fetch throws inside its route handler) never reaches report(): print the
// check's FAIL line on the way out so the log still names what was blocked.
let reported = false;
process.on("exit", () => {
  if (installed && !reported && blocked.length) console.log("  FAIL network: no request left this machine (only localhost, the fake project and hosts mapped to 127.0.0.1) [" + blocked.length + " blocked or made before the suite stopped; first " + blocked[0] + "]");
});
// one named check for the suite's log; returns what was blocked or noted
function report(ok) {
  reported = true;
  const hosts = [...new Set(blocked.map((x) => { const m = /(\w+:\/\/[^/\s]+)/.exec(x); return m ? m[1] : x; }))];
  ok(installed && patched && blocked.length === 0, "network: no request left this machine (only localhost, the fake project and hosts mapped to 127.0.0.1)" + (blocked.length ? " [" + blocked.length + " blocked or made: " + hosts.join(", ") + "; first " + blocked[0] + "]" : "") + (installed && !patched ? " [the guard never launched a browser]" : ""));
  return blocked.slice();
}
module.exports = { guard, report, note, blocked, mappedHosts, isLocal };

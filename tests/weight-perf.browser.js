// Weight tracker speed (W12): ten years of daily weigh-ins (3,650 rows) on a phone-sized page with the CPU slowed 4x
// (CDP Emulation.setCPUThrottlingRate), the database's 1,000-row read cap in place. Thresholds: the Weight tab's chart
// within 2,500 ms of navigation start, a 1Y range tap painted within 150 ms, the logbook within 1,000 ms, at most 5
// weight_log reads, no request URL over 8 KB, the right count and the latest day; a 3,650-row CSV import done within
// 15 s with 'Importing… n of N' on screen; and a 3,650-entry move from this device with every request URL under 8 KB.
// Timings are measured in the page (performance.now(), whose zero is navigation start). Synthetic data on the
// in-memory stand-in (tests/members-harness.js); never contacts a real project.
// Needs the site served on BASE (default http://localhost:8765). Run: node tests/weight-perf.browser.js
const { chromium } = require("playwright");
const { member, day, SEEDS, BASE } = require("./members-harness");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
// a block that throws (a timeout, a missing element) counts as one failure and the run goes on
const step = async (fn) => { try { await fn(); } catch (e) { ok(false, "threw: " + String(e && e.message || e).split("\n")[0]); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const N = 3650, RATE = 4, URL_MAX = 8192;
const LIMIT = { chart: 2500, range: 150, book: 1000, gets: 5, importMs: 15000 };
const today = () => day(0);
// n daily weigh-ins ending today, trending down from 230 lb to 180 lb
const longLog = (n) => { const w = []; for (let k = n - 1; k >= 0; k--) w.push({ id: "w" + k, user_id: "U", logged_on: day(k), weight: +(180 + 50 * k / n + Math.sin(k) * 0.8).toFixed(1), unit: "lb", note: null, tags: [], updated_at: new Date().toISOString() }); return w; };
const seedLong = () => { const s = SEEDS.established(); s.weight_log = longLog(N); return s; };
const weightGets = (m) => m.log.filter((x) => x.m === "GET" && x.path === "/rest/v1/weight_log");
const ms = (v) => (v == null ? "never" : Math.round(v) + " ms");

// the page with the CPU slowed, every request URL it makes recorded, and the moment each watched selector first
// appears (a MutationObserver started before any page script, so the time is the page's own, not the test's polling)
async function slowPage(m, watch) {
  const cdp = await m.ctx.newCDPSession(m.page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: RATE });
  const urls = []; m.page.on("request", (r) => urls.push(r.url()));
  await m.ctx.addInitScript((sels) => {
    window.__bmSeen = {};
    const look = () => { for (const k in sels) if (window.__bmSeen[k] == null && document.querySelector(sels[k])) window.__bmSeen[k] = performance.now(); };
    new MutationObserver(look).observe(document, { childList: true, subtree: true });
  }, watch);
  return { cdp, urls };
}
const longUrls = (urls) => urls.filter((u) => Buffer.byteLength(u) > URL_MAX);
const longest = (urls) => Math.max.apply(null, urls.map((u) => Buffer.byteLength(u)).concat([0]));

(async () => {
  const b = await chromium.launch();
  const report = {};

  console.log("1. The Weight tab with 3,650 daily weigh-ins, CPU slowed " + RATE + "x");
  await step(async () => {
    const m = await member(b, { seed: seedLong, maxRows: 1000 }); const p = m.page;
    const { urls } = await slowPage(m, { chart: "#mb-wchart svg" });
    await p.goto(m.BASE + "/trending-weight-tracker/");
    await p.waitForSelector("#mb-wchart svg", { timeout: 20000 });
    const chart = await p.evaluate(() => window.__bmSeen.chart);
    report.chart = chart;
    ok(chart != null && chart < LIMIT.chart, "navigation start to '#mb-wchart svg': " + ms(chart) + " (under " + LIMIT.chart + " ms)");
    const gets = weightGets(m);
    ok(gets.length >= 4 && gets.length <= LIMIT.gets, "weight_log reads: " + gets.length + " (at most " + LIMIT.gets + ")");
    const st = await p.evaluate(() => { const e = window.BMWeightStore.entries; return { n: e.length, last: e.length ? e[e.length - 1].date : null }; });
    ok(st.n === N && st.last === today(), "all " + N.toLocaleString("en-US") + " weigh-ins are in the store and the latest is today's (" + st.n + ", " + st.last + ")");
    ok(/logged today/.test(await p.textContent(".mb-loggedtop").catch(() => "")), "the header says logged today");
    // the grow-in has finished; then a 1Y tap: from the click to the frame after the next paint
    await sleep(3500);
    await p.evaluate(() => { const T = window.BMTrend, orig = T.compute; window.__bmComputes = 0; T.compute = function () { window.__bmComputes++; return orig.apply(this, arguments); }; });
    const tap = await p.evaluate(() => new Promise((res) => {
      const btn = document.querySelector("#mb-wchart [data-range='365']"); if (!btn) return res(null);
      const t0 = performance.now(); btn.click();
      requestAnimationFrame(() => requestAnimationFrame(() => res(performance.now() - t0)));
    }));
    report.range = tap;
    const pressed = await p.getAttribute("#mb-wchart [data-range='365']", "aria-pressed").catch(() => null);
    ok(tap != null && tap < LIMIT.range && pressed === "true", "a 1Y range tap to the next paint: " + ms(tap) + " (under " + LIMIT.range + " ms), 1Y pressed (" + pressed + ")");
    // the weigh-ins didn't change, so the tap redrew without working out the trend again; a save does work it out again
    const c1 = await p.evaluate(() => window.__bmComputes);
    ok(c1 === 0, "the range tap reused the trend: BMTrend.compute ran " + c1 + " times (0)");
    await p.evaluate(() => window.BMWeightStore.upsert({ date: window.BMWeightStore.entries[window.BMWeightStore.entries.length - 1].date, weight: 170.4, unit: "lb" }));
    await p.click("#mb-wchart [data-range='90']");
    const c2 = await p.evaluate(() => window.__bmComputes), top = await p.textContent(".mb-loggedtop").catch(() => "");
    ok(c2 === 1 && /170\.4 lb logged today/.test(top), "after a save the next redraw works the trend out again once (" + c2 + ") and shows the new weigh-in ('" + top.trim() + "')");
    ok(!longUrls(urls).length, "no request URL over 8 KB (" + urls.length + " requests, longest " + longest(urls) + " bytes)");
    ok(!m.errors.length, "Weight tab: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });

  console.log("2. The logbook with 3,650 daily weigh-ins, CPU slowed " + RATE + "x");
  await step(async () => {
    const m = await member(b, { seed: seedLong, maxRows: 1000 }); const p = m.page;
    const { urls } = await slowPage(m, { book: ".mb-book [data-act=edit][data-date]" });
    await p.goto(m.BASE + "/trending-weight-tracker/?view=logbook");
    await p.waitForSelector(".mb-book [data-act=edit][data-date]", { timeout: 20000 });
    const book = await p.evaluate(() => window.__bmSeen.book);
    report.book = book;
    ok(book != null && book < LIMIT.book, "navigation start to the logbook's first row: " + ms(book) + " (under " + LIMIT.book + " ms)");
    const first = await p.getAttribute(".mb-book [data-act=edit][data-date]", "data-date").catch(() => null);
    const n = await p.evaluate(() => window.BMWeightStore.entries.length);
    ok(first === today() && n === N, "the logbook's first row is today and it holds all " + N.toLocaleString("en-US") + " (" + first + ", " + n + ")");
    ok(weightGets(m).length <= LIMIT.gets, "logbook: weight_log reads " + weightGets(m).length + " (at most " + LIMIT.gets + ")");
    ok(!longUrls(urls).length, "logbook: no request URL over 8 KB (longest " + longest(urls) + " bytes)");
    ok(!m.errors.length, "logbook: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });

  console.log("3. A 3,650-row CSV import, CPU slowed " + RATE + "x");
  await step(async () => {
    const m = await member(b, { seed: "empty", maxRows: 1000 }); const p = m.page;
    const { urls } = await slowPage(m, {});
    // weight_log writes the stand-in refused, with its answer
    const bad = []; p.on("response", async (r) => { if (r.status() >= 400 && /\/rest\/v1\/weight_log/.test(r.url())) bad.push(r.status() + " " + (await r.text().catch(() => "")).slice(0, 200)); });
    await p.goto(m.BASE + "/trending-weight-tracker/?view=logbook");
    await p.waitForSelector("[data-act=past-toggle]", { timeout: 20000 });
    await p.click("[data-act=past-toggle]");
    await p.waitForSelector("#wt-file", { state: "attached", timeout: 10000 });
    let csv = "Date,Weight\n"; for (let k = N - 1; k >= 0; k--) csv += day(k) + "," + (200 - k / 100).toFixed(1) + "\n";
    await p.setInputFiles("#wt-file", { name: "weights.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    await p.waitForSelector(".wt-preview [data-act=import]", { timeout: 20000 });
    ok(/Import 3650 weigh-ins/.test(await p.textContent(".wt-preview").catch(() => "")), "the preview offers 'Import 3650 weigh-ins'");
    const seen = [];
    const t0 = Date.now();
    await p.click("[data-act=import]");
    // the progress line, read while it saves; a part that fails ends the import with the page's 'Saved n of N' note,
    // so the wait stops there and the failure names what the page said and what the stand-in answered
    let note = null;
    while (Date.now() - t0 < 20000) {
      const t = await p.evaluate(() => { const e = document.querySelector(".wt-impprog"); return e ? e.textContent.trim() : null; });
      if (t == null && m.db.weight_log.length === N) break;
      note = await p.evaluate(() => { const e = document.querySelector(".wt-impnote"); return e ? e.textContent.trim() : null; });
      if (t == null && note) break;
      if (t && seen[seen.length - 1] !== t) seen.push(t);
      await sleep(40);
    }
    const took = Date.now() - t0;
    report.importMs = took;
    ok(m.db.weight_log.length === N && took < LIMIT.importMs, "3,650 rows imported in " + took + " ms (under " + LIMIT.importMs + "), " + m.db.weight_log.length + " in the database" +
      (note ? "; the page said '" + note + "' after " + (bad.length ? bad.join(", ") : "no failed write") : ""));
    ok(seen.length >= 2 && seen.every((t) => /^Importing… [\d,]+ of 3,650$/.test(t)), "the progress line showed while saving (" + seen.join(" | ") + ")");
    const n = await p.evaluate(() => window.BMWeightStore.entries.length);
    ok(n === N && await p.getAttribute(".mb-book [data-act=edit][data-date]", "data-date").catch(() => null) === today(), "after the import the screen holds " + n + " and the logbook starts today");
    ok(!longUrls(urls).length, "import: no request URL over 8 KB (" + urls.length + " requests, longest " + longest(urls) + " bytes)");
    ok(!m.errors.length, "import: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });

  console.log("4. Moving 3,650 weigh-ins from this device into the account: every request URL under 8 KB");
  await step(async () => {
    // 1,100 of the dates are already in the account (more than one 1,000-row read)
    const now = Date.now(), H = 3600e3;
    const local = []; for (let k = N; k >= 1; k--) local.push({ date: day(k), weight: 150 + (k % 40) / 10, unit: "lb", note: "", tags: [], edited: new Date(now - 24 * H).toISOString() });
    const overlap = local.slice(0, 1100).map((e) => e.date);
    const seed = () => ({ profiles: [SEEDS.empty().profiles[0]], saved_results: [], weight_log: overlap.map((d, i) => ({ id: "s" + i, user_id: "U", logged_on: d, weight: 111.1, unit: "lb", note: null, tags: [], updated_at: new Date(now - 48 * H).toISOString() })) });
    const m = await member(b, { seed, local, maxRows: 1000 }); const p = m.page;
    const { urls } = await slowPage(m, {});
    await p.goto(m.BASE + "/trending-weight-tracker/");
    await p.waitForSelector("[data-act=local-add]", { timeout: 20000 });
    await p.click("[data-act=local-add]");
    await p.waitForFunction(() => !document.querySelector(".mb-import"), null, { timeout: 60000 });
    await sleep(500);
    ok(m.db.weight_log.length === N, "every date is in the account once (" + m.db.weight_log.length + ")");
    const sb = urls.filter((u) => /supabase\.co\//.test(u));
    ok(sb.length > 0 && !longUrls(urls).length, "every request URL is under 8 KB: " + urls.length + " requests (" + sb.length + " to the database), longest " + longest(urls) + " bytes");
    ok(!m.errors.length, "move: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  });

  console.log("timings: " + JSON.stringify({ chart: Math.round(report.chart), range: Math.round(report.range), book: Math.round(report.book), importMs: report.importMs }));
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();

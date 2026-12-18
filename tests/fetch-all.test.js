// The shared pager (assets/js/fetch-all.js, window.BMFetchAll) against the shared PostgREST fake
// (tests/lib/postgrest-fake.js) with Supabase's max-rows cap, through the real supabase-js query builder, so the
// URLs it sends (order, limit, gt and the two-key or=(...) cursor) are exactly what a browser sends.
// No browser, no network, no database. Run: node tests/fetch-all.test.js
"use strict";
const path = require("path");
const PG = require("./lib/postgrest-fake");
const { createClient } = require("@supabase/supabase-js");
const BMFetchAll = require(path.join(__dirname, "..", "assets/js/fetch-all.js"));

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };

const U = "11111111-2222-3333-4444-555555555555";
const day = (i) => new Date(Date.UTC(2016, 0, 1) + i * 86400000).toISOString().slice(0, 10);
const uuid = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");

// A supabase-js client whose requests are answered by the PostgREST fake. tables: { name: rows }.
// options: maxRows (default 1000), fail(table, method, req, n) for a failure plan. Every request URL is logged.
function client(tables, options) {
  options = options || {};
  const log = [];
  const fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input.url);
    const method = (init && init.method) || "GET";
    const headers = {};
    const h = (init && init.headers) || {};
    if (typeof h.forEach === "function") h.forEach((v, k) => { headers[k.toLowerCase()] = v; }); else Object.keys(h).forEach((k) => { headers[k.toLowerCase()] = h[k]; });
    const table = url.pathname.replace(/^\/rest\/v1\//, "");
    log.push({ method, table, url, headers });
    const n = log.filter((x) => x.table === table).length;
    const out = PG.handle({ method, url, headers, body: init && init.body }, tables[table] || [], {
      table, maxRows: options.maxRows === undefined ? 1000 : options.maxRows,
      fail: options.fail ? (t, m) => options.fail(t, m, n) : null,
    });
    tables[table] = out.rows;
    return new Response(out.body === "" ? null : out.body, { status: out.status, headers: out.headers });
  };
  const c = createClient("https://fetchall.supabase.co", "sb_publishable_test", { global: { fetch }, auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  return { c, log };
}
const weights = (n) => { const r = []; for (let i = 0; i < n; i++) r.push({ id: uuid(i + 1), user_id: U, logged_on: day(i), weight: 150 + (i % 40) / 2, unit: "lb" }); return r; };
// rows are seeded out of order, the way a real table fills up after edits and imports
const shuffle = (rows) => rows.map((r, i) => [r, (i * 7919) % rows.length]).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
const inOrder = (rows, keys) => rows.every((r, i) => i === 0 || keys.map((k) => String(rows[i - 1][k])).join("\u0000") < keys.map((k) => String(r[k])).join("\u0000"));
const pages = (log) => log.filter((x) => x.method === "GET");
const noOffset = (log) => pages(log).every((x) => !x.url.searchParams.has("offset") && !x.headers.range);

(async () => {
  console.log("1. One key (weight_log, ['logged_on']) under the 1,000-row cap");
  for (const [n, want] of [[1200, 3], [3650, 5], [1000, 2], [0, 1], [1, 2]]) {
    const t = { weight_log: shuffle(weights(n)) };
    const { c, log } = client(t);
    const rows = await BMFetchAll(() => c.from("weight_log").select("logged_on, weight, unit"), ["logged_on"]);
    const dates = new Set(rows.map((r) => r.logged_on));
    ok(rows.length === n && dates.size === n && inOrder(rows, ["logged_on"]), n + " rows: all " + n + " come back once, oldest first (got " + rows.length + ", " + dates.size + " distinct)");
    ok(pages(log).length === want, n + " rows: " + want + " requests (data pages plus the empty stop page), saw " + pages(log).length);
    if (n) ok(rows[rows.length - 1].logged_on === day(n - 1), n + " rows: the newest weigh-in (" + day(n - 1) + ") is last");
  }
  {
    const { c, log } = client({ weight_log: weights(1200) });
    await BMFetchAll(() => c.from("weight_log").select("logged_on"), ["logged_on"]);
    const u = pages(log).map((x) => decodeURIComponent(x.url.search));
    ok(u.every((s) => /order=logged_on\.asc/.test(s) && /limit=1000/.test(s)), "every request orders by the key ascending with limit=1000: " + u[0]);
    ok(!/logged_on=gt/.test(u[0]) && /logged_on=gt\.2018-09-26/.test(u[1]) && /logged_on=gt\.2019-04-14/.test(u[2]), "keyset cursor: page 2 continues after the 1,000th date, page 3 after the last");
    ok(noOffset(log), "no request uses offset or a Range header");
  }

  console.log("2. A max-rows below the page size still returns everything");
  for (const max of [300, 1]) {
    const n = max === 1 ? 25 : 1200;
    const { c, log } = client({ weight_log: weights(n) }, { maxRows: max });
    const rows = await BMFetchAll(() => c.from("weight_log").select("logged_on"), ["logged_on"]);
    ok(rows.length === n && new Set(rows.map((r) => r.logged_on)).size === n, "max-rows " + max + ", pageSize 1000, " + n + " rows: all come back (" + rows.length + ")");
    ok(pages(log).length === Math.ceil(n / max) + 1, "max-rows " + max + ": " + (Math.ceil(n / max) + 1) + " requests (short pages are not taken as the end), saw " + pages(log).length);
  }

  console.log("3. Two keys (['measured_on', 'id']): ties on the first key");
  for (const [n, perDay, max] of [[2500, 50, 1000], [2500, 7, 500], [1300, 3, 500]]) {
    const ms = [];
    for (let i = 0; i < n; i++) ms.push({ id: uuid(100000 + ((i * 7919) % n)), user_id: U, kind: "waist", measured_on: day(Math.floor(i / perDay)), value: 80 + (i % 9), unit: "cm" });
    const { c, log } = client({ body_measurements: shuffle(ms) }, { maxRows: max });
    const rows = await BMFetchAll(() => c.from("body_measurements").select("id, kind, measured_on, value, unit"), ["measured_on", "id"]);
    ok(rows.length === n && new Set(rows.map((r) => r.id)).size === n, n + " rows, " + perDay + " per date, max-rows " + max + ": every row exactly once (" + rows.length + ")");
    ok(inOrder(rows, ["measured_on", "id"]), n + " rows: in (measured_on, id) order");
    const u = pages(log).map((x) => decodeURIComponent(x.url.search));
    ok(u.length === Math.ceil(n / max) + 1 && /order=measured_on\.asc,id\.asc/.test(u[0]) && /or=\(measured_on\.gt\.\d{4}-\d\d-\d\d,and\(measured_on\.eq\.\d{4}-\d\d-\d\d,id\.gt\.[0-9a-f-]{36}\)\)/.test(u[1]),
      n + " rows: " + u.length + " requests, ordered on both keys, cursor or=(measured_on.gt.D,and(measured_on.eq.D,id.gt.ID))");
    ok(noOffset(log), n + " rows: no offset or Range paging");
  }
  {
    // photo sessions (['taken_on', 'id']) and photos (['id']), the other two users
    const s = [], p = [];
    for (let i = 0; i < 1205; i++) s.push({ id: uuid(200000 + i), user_id: U, taken_on: day(i) });
    for (let i = 0; i < 3600; i++) p.push({ id: uuid(300000 + i), user_id: U, session_id: s[i % 1205].id, angle: ["front", "side", "back"][i % 3] });
    const { c } = client({ progress_photo_sessions: shuffle(s), progress_photos: shuffle(p) }, { maxRows: 500 });
    const ss = await BMFetchAll(() => c.from("progress_photo_sessions").select("id, taken_on"), ["taken_on", "id"]);
    const pp = await BMFetchAll(() => c.from("progress_photos").select("id, session_id, angle"), ["id"]);
    ok(ss.length === 1205 && ss[1204].taken_on === day(1204) && pp.length === 3600 && new Set(pp.map((x) => x.id)).size === 3600, "1,205 sessions and 3,600 photos at max-rows 500: all of them");
  }
  {
    // the cursor keeps extra filters from makeQuery (Habits' window)
    const e = [];
    for (let d = 0; d < 400; d++) for (let h = 1; h <= 5; h++) e.push({ habit_id: uuid(h), user_id: U, local_date: day(d), value: 1 });
    const { c } = client({ habit_entries: shuffle(e) });
    const rows = await BMFetchAll(() => c.from("habit_entries").select("*").gte("local_date", day(100)), ["habit_id", "local_date"], { maxPages: 50 });
    ok(rows.length === 1500 && rows.every((r) => r.local_date >= day(100)) && inOrder(rows, ["habit_id", "local_date"]), "a makeQuery filter (local_date >= window start) applies on every page: 1,500 of 2,000 rows");
  }

  console.log("4. Refusals");
  const reject = async (label, fn, test) => {
    try { const r = await fn(); ok(false, label + " (resolved with " + (r && r.length) + " rows)"); } catch (e) { ok(test(e), label + ": " + (e.code || "") + " " + e.message + (e.status ? " (status " + e.status + ")" : "")); }
  };
  {
    const t = { body_measurements: [{ id: "a,b", measured_on: "2026-01-01" }, { id: uuid(2), measured_on: "2026-01-02" }] };
    const { c } = client(t);
    await reject("a cursor value containing ',' rejects", () => BMFetchAll(() => c.from("body_measurements").select("id, measured_on"), ["id"]), (e) => e.code === "bad_cursor");
    const t2 = { body_measurements: [{ id: "x)", measured_on: "2026-01-01" }] };
    const k = client(t2);
    await reject("a cursor value containing ')' rejects", () => BMFetchAll(() => k.c.from("body_measurements").select("id, measured_on"), ["measured_on", "id"]), (e) => e.code === "bad_cursor");
    const t3 = { weight_log: weights(3) };
    const m = client(t3);
    await reject("a row without the key column rejects (select left it out)", () => BMFetchAll(() => m.c.from("weight_log").select("weight"), ["logged_on"]), (e) => e.code === "missing_key");
  }
  {
    const { c, log } = client({ weight_log: weights(1200) }, { fail: (t, m, n) => (n === 2 ? { status: 500, body: { message: "upstream unavailable", code: "XX000" } } : null) });
    await reject("an error on page 2 rejects, with the status attached", () => BMFetchAll(() => c.from("weight_log").select("logged_on"), ["logged_on"]), (e) => e.status === 500 && /upstream/.test(e.message));
    ok(pages(log).length === 2, "nothing is requested after the failed page (" + pages(log).length + " requests)");
  }
  {
    const { c } = client({ weight_log: weights(1) }, { fail: () => ({ status: 401, body: { message: "JWT expired", code: "PGRST301" } }) });
    await reject("an error on page 1 rejects with its status and code", () => BMFetchAll(() => c.from("weight_log").select("logged_on"), ["logged_on"]), (e) => e.status === 401 && e.code === "PGRST301");
  }
  {
    const { c, log } = client({ weight_log: weights(1200) });
    await reject("the maxPages guard rejects (pageSize 100, maxPages 5, 1,200 rows)", () => BMFetchAll(() => c.from("weight_log").select("logged_on"), ["logged_on"], { pageSize: 100, maxPages: 5 }), (e) => e.code === "too_many_pages");
    ok(pages(log).length === 5, "the guard stops after 5 requests (" + pages(log).length + ")");
    const k = client({ weight_log: weights(1200) });
    const rows = await BMFetchAll(() => k.c.from("weight_log").select("logged_on"), ["logged_on"], { maxPages: 3 });
    ok(rows.length === 1200, "maxPages counts the empty stop page: 1,200 rows fit in maxPages 3");
  }
  {
    const { c } = client({ weight_log: weights(2) });
    await reject("keys must be an array (a string is refused)", () => BMFetchAll(() => c.from("weight_log").select("logged_on"), "logged_on"), (e) => e.code === "bad_args");
    await reject("more than two keys are refused", () => BMFetchAll(() => c.from("weight_log").select("*"), ["a", "b", "c"]), (e) => e.code === "bad_args");
    await reject("a key that is not a plain column name is refused", () => BMFetchAll(() => c.from("weight_log").select("*"), ["logged_on.desc"]), (e) => e.code === "bad_args");
  }

  console.log("5. Browser global");
  {
    const vm = require("vm"), fs = require("fs");
    const win = {}; win.globalThis = win;
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "assets/js/fetch-all.js"), "utf8"), { globalThis: win, Promise, Error, String, Object, Array });
    ok(typeof win.BMFetchAll === "function", "loaded with a <script> tag it defines window.BMFetchAll");
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("  FAIL the suite crashed: " + (e && e.stack || e)); console.log(`\n${pass} passed, ${fail + 1} failed`); process.exit(1); });

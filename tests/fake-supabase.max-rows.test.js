// The shared PostgREST fake (tests/lib/postgrest-fake.js) behaves like PostgREST where the site's data code depends
// on it: the 1,000-row cap, paging, Content-Range, multi-key order with nulls, or/and cursors, filters, upserts,
// the constraints hook and the failure plan. Run against the module itself, its HTTP server, and the request
// handlers of both browser stand-ins (tests/fake-supabase.js and tests/members-harness.js). No browser, no network.
const assert = require("assert");
const PG = require("./lib/postgrest-fake");
const { start } = require("./lib/postgrest-server");
const F = require("./fake-supabase");
const M = require("./members-harness");

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };

const U = "11111111-2222-3333-4444-555555555555", OTHER = "99999999-0000-0000-0000-000000000009";
const N = 1500;
const date = (i) => { const d = new Date(Date.UTC(2020, 0, 1) + i * 86400000); return d.toISOString().slice(0, 10); };
const TAGS = ["a", "b", "c", "d", "e"];
// 1,500 weigh-ins: unique dates, a tag column with ties and nulls, a created_at column with nulls
function seedRows() {
  const rows = [];
  for (let i = 0; i < N; i++) {
    rows.push({ id: "w" + String(i).padStart(4, "0"), user_id: U, logged_on: date(i), weight: 150 + (i % 40) / 2, unit: "lb",
      tag: i % 11 === 0 ? null : TAGS[(i * 7) % 5], created_at: i % 13 === 0 ? null : "2026-01-01T00:00:" + String(i % 60).padStart(2, "0") + "Z", note: null });
  }
  return rows;
}
// a plain reference sort, written separately from the fake's
function refSort(rows, terms) {
  const val = (v) => (v === null || v === undefined ? null : v);
  return rows.slice().sort((a, b) => {
    for (const [col, desc, nullsFirst] of terms) {
      const x = val(a[col]), y = val(b[col]);
      if (x === null && y === null) continue;
      if (x === null) return nullsFirst ? -1 : 1;
      if (y === null) return nullsFirst ? 1 : -1;
      if (x < y) return desc ? 1 : -1;
      if (x > y) return desc ? -1 : 1;
    }
    return 0;
  });
}
const ids = (list) => (list || []).map((r) => r.id).join(",");

// ---------- the four targets, behind one request function ----------
// conf: { maxRows, constraints, extraRows }. Each target returns { req(method, query, headers, body), rows() }.
const TARGETS = {
  core: async (conf) => {
    let rows = seedRows().concat(conf.extraRows || []);
    const opts = () => ({ table: "weight_log", maxRows: conf.maxRows, unique: [["user_id", "logged_on"]], constraints: conf.constraints, fail: conf.fail,
      visible: (r) => r.user_id === U });
    return {
      req: async (method, q, headers, body) => { const out = PG.handle({ method, url: "/rest/v1/weight_log" + q, headers: headers || {}, body }, rows, opts()); rows = out.rows; return { status: out.status, header: (k) => out.headers[k], json: out.json }; },
      rows: () => rows,
    };
  },
  server: async (conf) => {
    const srv = await start({ tables: { weight_log: seedRows().concat(conf.extraRows || []) },
      options: { maxRows: conf.maxRows, unique: [["user_id", "logged_on"]], constraints: conf.constraints, fail: conf.fail, visible: (r) => r.user_id === U } });
    return {
      req: async (method, q, headers, body) => {
        const res = await fetch(srv.url + "/rest/v1/weight_log" + q, { method, headers: Object.assign({ "content-type": "application/json" }, headers || {}), body: body == null ? undefined : JSON.stringify(body) });
        const text = await res.text();
        return { status: res.status, header: (k) => res.headers.get(k), json: text ? JSON.parse(text) : undefined };
      },
      rows: () => srv.tables.weight_log, close: srv.close,
    };
  },
  "fake-supabase": async (conf) => {
    const db = F.makeDb({ tables: { weight_log: seedRows().concat(conf.extraRows || []) }, maxRows: conf.maxRows, constraints: conf.constraints });
    if (conf.failNext) Object.assign(db.failNext, conf.failNext);
    return {
      req: async (method, q, headers, body) => {
        const out = await F.handle(db, U, { method, url: "https://stg.supabase.co/rest/v1/weight_log" + q, headers: Object.assign({ "content-type": "application/json" }, headers || {}), body: body == null ? null : JSON.stringify(body) });
        const h = {}; Object.keys(out.headers || {}).forEach((k) => { h[k.toLowerCase()] = out.headers[k]; });
        return { status: out.status, header: (k) => h[k], json: out.body ? JSON.parse(out.body) : undefined };
      },
      rows: () => db.tables.weight_log, db,
    };
  },
  "members-harness": async (conf) => {
    const sb = M.standIn({ uid: U, seed: () => ({ profiles: [], saved_results: [], weight_log: seedRows().concat(conf.extraRows || []) }), maxRows: conf.maxRows, constraints: conf.constraints, failNext: conf.membersFail, member: conf.member });
    return {
      req: async (method, q, headers, body) => {
        const out = await sb.handle({ method, url: "https://bmreview.supabase.co/rest/v1/weight_log" + q, headers: Object.assign({ authorization: "Bearer " + sb.session.access_token, "content-type": "application/json" }, headers || {}), body: body == null ? null : JSON.stringify(body) });
        const h = {}; Object.keys(out.headers || {}).forEach((k) => { h[k.toLowerCase()] = out.headers[k]; });
        return { status: out.status, header: (k) => h[k], json: out.body ? JSON.parse(out.body) : undefined };
      },
      rows: () => sb.db.weight_log, sb,
    };
  },
};

async function checks(name) {
  const make = TARGETS[name];
  console.log("\n" + name);
  // rows of another account sit in the same table where reads see only the caller's rows (fake-supabase's reads
  // have never been filtered by account; its write rules are checked below)
  const extraRows = name === "fake-supabase" ? [] : [{ id: "x1", user_id: OTHER, logged_on: date(0), weight: 99, unit: "lb", tag: "a", created_at: null, note: null }];
  let t = await make({ extraRows });
  const all = seedRows();

  // the 1,000-row cap and paging
  let r = await t.req("GET", "");
  ok(r.status === 200 && r.json.length === 1000 && r.header("content-range") === "0-999/*", name + ": GET without limit returns 1,000 rows, content-range 0-999/* (" + r.status + " " + (r.json || []).length + " " + r.header("content-range") + ")");
  r = await t.req("GET", "?offset=1000");
  ok(r.json.length === 500 && r.header("content-range") === "1000-1499/*" && ids(r.json) === ids(all.slice(1000)), name + ": offset=1000 returns the last 500 (" + r.header("content-range") + ")");
  r = await t.req("GET", "?limit=10&offset=20");
  ok(r.json.length === 10 && ids(r.json) === ids(all.slice(20, 30)) && r.header("content-range") === "20-29/*", name + ": limit and offset");
  r = await t.req("GET", "", { Range: "1000-1499", "Range-Unit": "items" });
  ok(r.json.length === 500 && r.header("content-range") === "1000-1499/*" && ids(r.json) === ids(all.slice(1000)), name + ": Range 1000-1499 returns 500 with content-range 1000-1499/* (" + r.header("content-range") + ")");
  r = await t.req("GET", "", { Range: "0-1499" });
  ok(r.json.length === 1000 && r.header("content-range") === "0-999/*", name + ": a Range wider than max-rows is still capped at 1,000");
  r = await t.req("GET", "?limit=5000");
  ok(r.json.length === 1000, name + ": limit=5000 is capped at 1,000");
  r = await t.req("GET", "", { Prefer: "count=exact" });
  ok(r.status === 206 && r.json.length === 1000 && r.header("content-range") === "0-999/1500", name + ": Prefer count=exact gives 0-999/1500 and 206 (" + r.status + " " + r.header("content-range") + ")");
  r = await t.req("GET", "?offset=1000", { Prefer: "count=exact" });
  ok(r.header("content-range") === "1000-1499/1500", name + ": the second page with a count is 1000-1499/1500");
  r = await t.req("GET", "?offset=2000", { Prefer: "count=exact" });
  ok(r.status === 416 && r.json && r.json.code === "PGRST103", name + ": an offset past the end with a count answers 416 PGRST103");
  r = await t.req("GET", "?logged_on=eq.1999-01-01", { Prefer: "count=exact" });
  ok(r.status === 200 && r.json.length === 0 && r.header("content-range") === "*/0", name + ": an empty result with a count is */0");
  r = await t.req("GET", "?logged_on=eq.1999-01-01");
  ok(r.json.length === 0 && r.header("content-range") === "*/*", name + ": an empty result without a count is */*");

  // order on two keys, nulls first and last
  const orders = [
    ["tag.desc.nullslast,logged_on.asc", [["tag", true, false], ["logged_on", false, false]]],
    ["tag.asc.nullsfirst,logged_on.desc", [["tag", false, true], ["logged_on", true, false]]],
    ["tag.desc,created_at.asc", [["tag", true, true], ["created_at", false, false]]],          // PostgREST defaults: desc nulls first, asc nulls last
    ["created_at.desc.nullslast,id.desc", [["created_at", true, false], ["id", true, false]]],
  ];
  for (const [q, terms] of orders) {
    r = await t.req("GET", "?order=" + q + "&limit=1000&offset=500");
    ok(ids(r.json) === ids(refSort(all, terms).slice(500, 1500)), name + ": order=" + q + " sorts on both keys with nulls placed right");
  }

  // or=(...) with a nested and(...): the keyset cursor a paging helper sends
  const sorted = refSort(all, [["created_at", false, false], ["id", false, false]]);
  const cur = sorted[700];
  r = await t.req("GET", "?order=created_at.asc,id.asc&limit=1000&or=(created_at.gt." + cur.created_at + ",and(created_at.eq." + cur.created_at + ",id.gt." + cur.id + "))");
  const expectAfter = all.filter((x) => x.created_at !== null && (x.created_at > cur.created_at || (x.created_at === cur.created_at && x.id > cur.id)));
  ok(r.json.length === expectAfter.length && ids(r.json) === ids(refSort(expectAfter, [["created_at", false, false], ["id", false, false]])), name + ": or=(a.gt.x,and(a.eq.x,b.gt.y)) returns exactly the rows after the cursor (" + (r.json || []).length + ")");
  r = await t.req("GET", "?or=(logged_on.lt." + date(3) + ",and(tag.is.null,logged_on.gte." + date(1490) + "))");
  const exp2 = all.filter((x) => x.logged_on < date(3) || (x.tag === null && x.logged_on >= date(1490)));
  ok(ids(r.json) === ids(exp2), name + ": or with an and group using is.null and gte");
  r = await t.req("GET", "?not.or=(tag.eq.a,tag.is.null)&limit=1500");
  ok(r.json.length === Math.min(1000, all.filter((x) => x.tag !== null && x.tag !== "a").length) && r.json.every((x) => x.tag && x.tag !== "a"), name + ": not.or excludes both branches");

  // filters
  r = await t.req("GET", "?logged_on=eq." + date(42));
  ok(r.json.length === 1 && r.json[0].id === "w0042", name + ": eq");
  r = await t.req("GET", "?logged_on=in.(" + date(1) + "," + date(2) + ',"' + date(3) + '")');
  ok(ids(r.json) === "w0001,w0002,w0003", name + ": in.(...) with a quoted value");
  r = await t.req("GET", "?tag=is.null&limit=1500");
  ok(r.json.length === all.filter((x) => x.tag === null).length && r.json.every((x) => x.tag === null), name + ": is.null");
  r = await t.req("GET", "?tag=not.is.null", { Prefer: "count=exact" });
  ok(r.header("content-range") === "0-999/" + all.filter((x) => x.tag !== null).length, name + ": not.is.null with a count");
  r = await t.req("GET", "?logged_on=gte." + date(1400));
  ok(r.json.length === 100 && r.json.every((x) => x.logged_on >= date(1400)), name + ": gte on dates");
  r = await t.req("GET", "?weight=gt.169&weight=lte.169.5");
  ok(r.json.length > 0 && r.json.every((x) => x.weight > 169 && x.weight <= 169.5), name + ": gt and lte on numbers, two filters on one column");
  r = await t.req("GET", "?tag=neq.a&logged_on=lt." + date(30));
  ok(ids(r.json) === ids(all.filter((x) => x.logged_on < date(30) && x.tag !== null && x.tag !== "a")), name + ": neq leaves nulls out, like SQL");
  r = await t.req("GET", "?weight=eq.150");
  ok(r.json.length && r.json.every((x) => x.weight === 150), name + ": eq on a number column");
  r = await t.req("GET", "?logged_on=cs.{x}");
  ok(r.status === 400 && r.json.code === "PGRST100", name + ": an operator the fake doesn't know answers 400, not every row");
  r = await t.req("GET", "?select=id,logged_on&logged_on=eq." + date(5));
  ok(JSON.stringify(r.json) === JSON.stringify([{ id: "w0005", logged_on: date(5) }]), name + ": select= returns only the named columns");

  // one object
  r = await t.req("GET", "?logged_on=eq." + date(7), { Accept: "application/vnd.pgrst.object+json" });
  ok(r.status === 200 && r.json && r.json.id === "w0007", name + ": single object for exactly one row");
  r = await t.req("GET", "?logged_on=eq.1999-01-01", { Accept: "application/vnd.pgrst.object+json" });
  ok(r.status === 406 && r.json.code === "PGRST116", name + ": no row for a single object is 406 PGRST116");
  r = await t.req("GET", "?logged_on=lt." + date(3), { Accept: "application/vnd.pgrst.object+json" });
  ok(r.status === 406 && r.json.code === "PGRST116", name + ": several rows for a single object is 406 PGRST116");

  // upserts on on_conflict keys
  const n0 = t.rows().length;
  r = await t.req("POST", "?on_conflict=user_id,logged_on&select=id,weight", { Prefer: "resolution=merge-duplicates,return=representation" }, [{ user_id: U, logged_on: date(10), weight: 201.5, unit: "lb" }, { user_id: U, logged_on: "2031-01-01", weight: 202, unit: "lb" }]);
  const merged = t.rows().find((x) => x.user_id === U && x.logged_on === date(10));
  ok(r.status === 201 && r.json.length === 2 && merged.weight === 201.5 && merged.id === "w0010" && t.rows().length === n0 + 1, name + ": merge-duplicates updates the existing date in place and inserts the new one");
  r = await t.req("POST", "?on_conflict=user_id,logged_on", { Prefer: "resolution=ignore-duplicates" }, [{ user_id: U, logged_on: date(11), weight: 1, unit: "lb" }]);
  ok(r.status === 201 && t.rows().find((x) => x.user_id === U && x.logged_on === date(11)).weight !== 1 && t.rows().length === n0 + 1, name + ": ignore-duplicates keeps the stored row");
  r = await t.req("POST", "", {}, [{ user_id: U, logged_on: date(12), weight: 1, unit: "lb" }]);
  ok(r.status === 409 && r.json.code === "23505" && t.rows().length === n0 + 1, name + ": a plain insert on a taken date is 409 23505");
  r = await t.req("POST", "?on_conflict=user_id,logged_on", { Prefer: "resolution=merge-duplicates" }, [{ user_id: U, logged_on: date(13), weight: 180, unit: "lb" }, { user_id: U, logged_on: date(13), weight: 181, unit: "lb" }]);
  ok(r.status === 400 && r.json.code === "21000" && t.rows().find((x) => x.user_id === U && x.logged_on === date(13)).weight !== 181, name + ": the same date twice in one merge is 400 21000 and writes nothing");
  r = await t.req("POST", "?on_conflict=user_id,logged_on", { Prefer: "resolution=merge-duplicates" }, [{ user_id: U, logged_on: "2032-01-01", weight: 180, unit: "lb" }, { user_id: U, logged_on: "2032-01-01", weight: 181, unit: "lb" }]);
  ok(r.status === 400 && r.json.code === "21000" && !t.rows().some((x) => x.logged_on === "2032-01-01"), name + ": a new date twice in one merge is 400 21000 and writes nothing");
  r = await t.req("POST", "", {}, [{ user_id: U, logged_on: "2032-01-02", weight: 180, unit: "lb" }, { user_id: U, logged_on: "2032-01-02", weight: 181, unit: "lb" }]);
  ok(r.status === 409 && r.json.code === "23505" && !t.rows().some((x) => x.logged_on === "2032-01-02"), name + ": a new date twice in one plain insert is 409 23505 and writes nothing");
  r = await t.req("POST", "?on_conflict=user_id,logged_on", { Prefer: "resolution=merge-duplicates" }, { user_id: U, logged_on: date(14), weight: 177 });
  ok(r.status === 201 && r.json === undefined, name + ": without return=representation a write answers 201 with no body");

  // PATCH and DELETE with filters
  r = await t.req("PATCH", "?logged_on=eq." + date(20) + "&select=weight", { Prefer: "return=representation" }, { weight: 170.5 });
  ok(r.status === 200 && r.json.length === 1 && r.json[0].weight === 170.5 && t.rows().find((x) => x.id === "w0020").weight === 170.5, name + ": PATCH with a filter updates that row");
  r = await t.req("DELETE", "?logged_on=in.(" + date(21) + "," + date(22) + ")", { Prefer: "count=exact" });
  ok(r.status === 204 && r.header("content-range") === "*/2" && !t.rows().some((x) => x.id === "w0021" || x.id === "w0022"), name + ": DELETE with a filter removes those rows");
  if (t.close) await t.close();

  // max-rows 50
  t = await make({ maxRows: 50 });
  r = await t.req("GET", "");
  ok(r.json.length === 50 && r.header("content-range") === "0-49/*", name + ": maxRows:50 caps a read at 50 (0-49/*)");
  r = await t.req("GET", "?offset=1480", { Prefer: "count=exact" });
  ok(r.json.length === 20 && r.header("content-range") === "1480-1499/1500", name + ": maxRows:50 with an offset near the end");
  if (t.close) await t.close();

  // the constraints hook rejects the whole request
  const rule = (row, op, ctx) => (op !== "delete" && !(row.weight > 0 && row.weight < 1500) ? { status: 400, code: "23514", message: 'new row violates check constraint "weight_log_weight_check"', hint: "weight" + (ctx && ctx.table ? ":" + ctx.table : "") } : null);
  t = await make({ constraints: { weight_log: rule } });
  const n1 = t.rows().length;
  r = await t.req("POST", "?on_conflict=user_id,logged_on", { Prefer: "resolution=merge-duplicates" }, [{ user_id: U, logged_on: "2032-01-01", weight: 180 }, { user_id: U, logged_on: "2032-01-02", weight: -5 }]);
  ok(r.status === 400 && r.json.code === "23514" && r.json.hint === "weight:weight_log" && t.rows().length === n1, name + ": the constraints hook rejects a batch with one bad row, and nothing is written");
  r = await t.req("PATCH", "?logged_on=eq." + date(30), {}, { weight: 0 });
  ok(r.status === 400 && t.rows().find((x) => x.id === "w0030").weight > 0, name + ": the constraints hook sees updates too");
  r = await t.req("POST", "?on_conflict=user_id,logged_on", { Prefer: "resolution=merge-duplicates" }, [{ user_id: U, logged_on: "2032-01-01", weight: 180 }]);
  ok(r.status === 201 && t.rows().length === n1 + 1, name + ": a good row passes the constraints hook");
  if (t.close) await t.close();
}

async function failureChecks() {
  console.log("\nfailure plans");
  // the core's hook
  let t = await TARGETS.core({ fail: (table, method) => (table === "weight_log" && method === "POST" ? { status: 503, body: { message: "down" } } : null) });
  let r = await t.req("POST", "", {}, [{ user_id: U, logged_on: "2033-01-01", weight: 180 }]);
  ok(r.status === 503 && r.json.message === "down" && !t.rows().some((x) => x.logged_on === "2033-01-01"), "core: the failure hook answers instead of the table, and nothing is written");
  r = await t.req("GET", "?limit=1");
  ok(r.status === 200, "core: the failure hook lets other requests through");
  // the server, with the shared failure plan (let one through, fail the next)
  const plan = { "weight_log:POST": { skip: 1, fail: 1, status: 500 } }, fp = PG.failurePlan(plan);
  t = await TARGETS.server({ fail: (table, method) => fp.take(table + ":" + method) });
  const statuses = [];
  for (let i = 0; i < 3; i++) statuses.push((await t.req("POST", "", {}, [{ user_id: U, logged_on: "2034-01-0" + (i + 1), weight: 180 }])).status);
  ok(statuses.join() === "201,500,201", "server: failure plan {skip:1, fail:1} lets the first POST through, fails the second (" + statuses.join() + ")");
  await t.close();
  // fake-supabase: failNext as a count and as {count, status, body}
  t = await TARGETS["fake-supabase"]({ failNext: { weight_log: 1 } });
  const a = await t.req("GET", "?limit=1"), b = await t.req("GET", "?limit=1");
  ok(a.status === 500 && a.json.code === "XX000" && b.status === 200, "fake-supabase: failNext.weight_log = 1 fails one request with 500");
  t.db.failNext.weight_log = { count: 1, status: 403, body: { code: "42501", message: "denied" } };
  r = await t.req("POST", "", {}, [{ logged_on: "2035-01-01", weight: 180 }]);
  ok(r.status === 403 && r.json.code === "42501" && !t.rows().some((x) => x.logged_on === "2035-01-01"), "fake-supabase: failNext {count, status, body} answers that status and body");
  // members-harness: failNext (alias of fail) with a skip
  t = await TARGETS["members-harness"]({ membersFail: { "weight_log:POST": { skip: 1, fail: 1 } } });
  const s2 = [];
  for (let i = 0; i < 3; i++) s2.push((await t.req("POST", "?on_conflict=user_id,logged_on", { Prefer: "resolution=merge-duplicates" }, [{ logged_on: "2036-01-0" + (i + 1), weight: 180 }])).status);
  ok(s2.join() === "201,503,201", "members-harness: failNext {skip:1, fail:1} lets one through, then answers 503 (" + s2.join() + ")");
  t.sb.setFail({ "weight_log:GET": 2 });
  const g = [];
  for (let i = 0; i < 3; i++) g.push((await t.req("GET", "?limit=1")).status);
  ok(g.join() === "503,503,200", "members-harness: setFail with a count still works (" + g.join() + ")");
}

async function standInRules() {
  console.log("\nstand-in row rules");
  // members-harness: own rows only, and member gating on private tables
  let t = await TARGETS["members-harness"]({ extraRows: [{ id: "x1", user_id: OTHER, logged_on: date(0), weight: 99 }] });
  let r = await t.req("GET", "?logged_on=eq." + date(0));
  ok(r.json.length === 1 && r.json[0].user_id === U, "members-harness: another account's rows are not returned");
  r = await t.req("DELETE", "?logged_on=eq." + date(0));
  ok(t.rows().some((x) => x.id === "x1") && !t.rows().some((x) => x.id === "w0000"), "members-harness: DELETE removes only the caller's rows");
  r = await t.req("POST", "", { Prefer: "return=representation" }, [{ logged_on: "2037-01-01", weight: 180 }]);
  ok(r.status === 201 && r.json[0].user_id === U, "members-harness: a new row is written for the caller");
  // new ids are uuids like gen_random_uuid(), never a short random draw: two draws that coincide must not make
  // a later row's insert collide with an earlier one's id (a 409 that stopped a long import part-way)
  const rnd = Math.random; Math.random = () => 0.123456789;
  try {
    r = await t.req("POST", "?on_conflict=user_id,logged_on", { Prefer: "resolution=merge-duplicates,return=representation" }, [{ logged_on: "2037-02-01", weight: 180 }]);
    const r2 = await t.req("POST", "?on_conflict=user_id,logged_on", { Prefer: "resolution=merge-duplicates,return=representation" }, [{ logged_on: "2037-02-02", weight: 181 }]);
    const ids = [r.json && r.json[0] && r.json[0].id, r2.json && r2.json[0] && r2.json[0].id];
    ok(r.status === 201 && r2.status === 201 && ids[0] !== ids[1] && ids.every((x) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)),
      "members-harness: new rows get distinct uuid ids even when Math.random repeats (" + r.status + ", " + r2.status + ", " + ids.join(", ") + ")");
  } finally { Math.random = rnd; }
  t = await TARGETS["members-harness"]({ member: false });
  r = await t.req("GET", "");
  ok(r.status === 200 && Array.isArray(r.json) && r.json.length === 0, "members-harness: a non-member reads [] from a private table");
  r = await t.req("POST", "", {}, [{ logged_on: "2037-01-02", weight: 180 }]);
  ok(r.status === 403 && r.json.code === "42501", "members-harness: a non-member write is 403 42501");
  // fake-supabase: a row for another account is refused, PATCH and DELETE touch only the caller's rows
  t = await TARGETS["fake-supabase"]({ extraRows: [{ id: "x1", user_id: OTHER, logged_on: date(0), weight: 99 }] });
  r = await t.req("POST", "", {}, [{ user_id: OTHER, logged_on: "2038-01-01", weight: 180 }]);
  ok(r.status === 403 && r.json.code === "42501", "fake-supabase: a row for another account is 403 42501");
  r = await t.req("PATCH", "?logged_on=eq." + date(0), {}, { weight: 111 });
  ok(t.rows().find((x) => x.id === "x1").weight === 99 && t.rows().find((x) => x.id === "w0000").weight === 111, "fake-supabase: PATCH changes only the caller's rows");
  r = await t.req("POST", "?columns=%22logged_on%22,%22weight%22", { Prefer: "return=representation" }, [{ logged_on: "2038-01-02", weight: 180 }]);
  ok(r.status === 201 && r.json[0].user_id === U, "fake-supabase: an insert that names its columns still gets the caller's user_id");
}

// a 500-row merge into 3,000 stored rows (half the dates taken, half new) gives PostgREST's answer, and quickly:
// the key lookups are indexed like a unique index, so a ten-year import is not slowed by the stand-in itself
function upsertAtSize() {
  console.log("upsert at size");
  let rows = []; for (let i = 0; i < 3000; i++) rows.push({ id: "s" + i, user_id: U, logged_on: date(i), weight: 150, unit: "lb" });
  const part = []; for (let i = 2750; i < 3250; i++) part.push({ user_id: U, logged_on: date(i), weight: 160, unit: "lb" });
  const t = process.hrtime.bigint();
  const out = PG.handle({ method: "POST", url: "/rest/v1/weight_log?on_conflict=user_id,logged_on&select=id,logged_on,weight", headers: { Prefer: "resolution=merge-duplicates,return=representation" }, body: JSON.stringify(part) },
    rows, { table: "weight_log", unique: [["user_id", "logged_on"]], insertDefaults: () => ({ id: "n" + Math.random().toString(36).slice(2, 10) }) });
  const took = Number(process.hrtime.bigint() - t) / 1e6;
  rows = out.rows;
  const kept = rows.filter((r) => r.id.startsWith("s")), dates = new Set(rows.map((r) => r.logged_on));
  ok(out.status === 201 && out.json.length === 500 && rows.length === 3250 && dates.size === 3250, "500-row merge into 3,000 rows: 250 updated in place, 250 added, no date twice (" + rows.length + ")");
  ok(kept.length === 3000 && kept.filter((r) => r.weight === 160).length === 250 && out.json.filter((r) => r.id.startsWith("s")).length === 250, "the 250 taken dates keep their ids and take the new weight");
  ok(took < 250, "the 500-row merge took " + Math.round(took) + " ms (under 250)");
}

(async () => {
  try {
    assert.strictEqual(seedRows().length, N);
    for (const name of Object.keys(TARGETS)) await checks(name);
    await failureChecks();
    await standInRules();
    upsertAtSize();
  } catch (e) { fail++; console.log("  FAIL crashed:", e && e.stack || e); }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();

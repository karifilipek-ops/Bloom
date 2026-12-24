// An in-memory stand-in for one PostgREST table endpoint (/rest/v1/<table>), shared by the test stand-ins
// (tests/fake-supabase.js, tests/members-harness.js) and tests/lib/postgrest-server.js. Tests only. No I/O.
//
// API
//   const pg = require("./lib/postgrest-fake");
//   const res = pg.handle(req, rows, options);
//     req     { method, url, headers, body }   url: string or URL (only the query string and last path segment
//             are read); headers: plain object, any case; body: string, Buffer, object/array, or null.
//     rows    the table's current rows (an array of plain objects). Writes act on this array the way the
//             stand-ins always did: inserted rows are pushed onto it and merged or patched rows are updated
//             in place; DELETE returns a new array. Always store res.rows back as the table.
//     returns { status, headers, body, json, rows }   body: string ("" when empty); json: parsed body or
//             undefined; headers: lower-case names (content-type, content-range when PostgREST sends one).
//
//   options (all optional)
//     table          name used in hooks and error texts (default: the last path segment of url)
//     maxRows        cap on rows returned by a read, applied after order, offset, limit and Range like
//                    PostgREST's db-max-rows (default 1000; null or Infinity for no cap)
//     primaryKey     upsert target when the request has no on_conflict (default ["id"])
//     unique         unique keys: ["a","b"] or [["a","b"], ["c"]]. Plain inserts that collide with an existing
//                    (or earlier, same-request) row on any of them, or on the primary key, answer 409 23505.
//                    As in SQL, a key containing null or undefined never collides, unless the key is given as
//                    { columns: ["a","b"], nullsNotDistinct: true } (UNIQUE NULLS NOT DISTINCT: nulls compare equal,
//                    for collisions and for an on_conflict target naming exactly those columns).
//     visible(row, method)   row-level filter, like an RLS USING clause (GET/HEAD/PATCH/DELETE see only rows
//                    for which it returns true). Default: every row.
//     constraints    (row, op, ctx) => null | { status, code, message, details, hint }, or an object of such
//                    functions keyed by table name. op is "insert", "update" or "delete". ctx = { table,
//                    method, rows (the table before the write), batch (all rows of this request), index,
//                    existing (the stored row for an update or delete), upsert ("merge"|"ignore"|null),
//                    onConflict (array of columns) }. Any error rejects the whole request; nothing is written.
//     fail(table, method, req) => null | { status, body, headers }   failure-plan hook, asked first; a non-null
//                    answer is returned as is and nothing is read or written. See failurePlan() below.
//     insertDefaults(row, table)   values for a new row's missing columns (id, created_at, ...)
//     updateDefaults(row, table)   values merged into a row on every update (updated_at, ...)
//     project        apply ?select= column lists to returned rows (default true). Lists with embedded
//                    resources, JSON paths or "*" return whole rows.
//
// Request features
//   Filters  col=eq|neq|gt|gte|lt|lte.v, in.(a,"b,c"), is.null|true|false|unknown, like/ilike (* or %
//            as wildcard), each optionally prefixed with not.; or=(...) and and=(...) with nested and(...),
//            or(...), not.and(...), not.or(...). Unknown operators answer 400 PGRST100 instead of being ignored.
//   Order    order=a.desc,b.asc.nullsfirst (defaults as PostgREST: asc nulls last, desc nulls first).
//   Paging   limit, offset, the Range request header (Range-Unit: items) and maxRows. The response carries
//            Content-Range "0-999/*", or "0-999/1500" with Prefer: count=exact (206 when that is a part of
//            the total, 416 PGRST103 past the end); an empty result is "*/*", or "*/0" with a count.
//   Single   Accept: application/vnd.pgrst.object+json answers one object, or 406 PGRST116 unless exactly
//            one row matched (writes are then not applied).
//   Writes   POST inserts (object or array; ?columns= honoured, absent listed columns become null unless
//            Prefer: missing=default); Prefer: resolution=merge-duplicates|ignore-duplicates with on_conflict
//            (or the primary key) upserts; a merge that would touch one stored row twice answers 400 21000.
//            PATCH and DELETE act on the filtered, visible rows. Prefer: return=representation returns the
//            written rows (projected by select=); otherwise POST answers 201 and PATCH/DELETE 204 with no body.
//
// Helpers also exported: failurePlan(plan, defaults), parseFilter, parseLogic, parseOrder, sortRows,
// matchRow, selectRows (the read pipeline without HTTP).
"use strict";

const RESERVED = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);

class FakeError extends Error {
  constructor(status, code, message, details, hint) { super(message); this.status = status; this.body = { code, message, details: details == null ? null : details, hint: hint == null ? null : hint }; }
}
const bad = (msg, details) => new FakeError(400, "PGRST100", msg, details || "unsupported by the test fake");

function lowerHeaders(h) {
  const out = {};
  if (!h) return out;
  if (typeof h.forEach === "function" && !Array.isArray(h) && typeof h.get === "function") { h.forEach((v, k) => { out[k.toLowerCase()] = v; }); return out; }
  Object.keys(h).forEach((k) => { out[k.toLowerCase()] = Array.isArray(h[k]) ? h[k].join(", ") : String(h[k]); });
  return out;
}
function prefer(headers) {
  const out = {};
  String(headers.prefer || "").split(/[,;]/).forEach((p) => { const m = /^\s*([a-z-]+)\s*=\s*([^\s]+)\s*$/i.exec(p); if (m) out[m[1].toLowerCase()] = m[2].toLowerCase(); });
  return out;
}

// ---------- values ----------
function unquote(s) {
  s = String(s);
  if (s.length >= 2 && s[0] === '"' && s[s.length - 1] === '"') return s.slice(1, -1).replace(/\\(.)/g, "$1");
  return s;
}
// split on commas that are outside parentheses and double quotes
function splitTop(s) {
  const out = []; let depth = 0, q = false, cur = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { cur += c; if (c === "\\" && i + 1 < s.length) { cur += s[++i]; continue; } if (c === '"') q = false; continue; }
    if (c === '"') { q = true; cur += c; continue; }
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (c === "," && depth === 0) { out.push(cur); cur = ""; continue; }
    cur += c;
  }
  if (depth !== 0 || q) throw bad("unbalanced parentheses or quotes in " + JSON.stringify(s));
  out.push(cur);
  return out;
}
function isNum(v) { return typeof v === "number" && isFinite(v); }
// compare a stored value with a value from the URL; returns -1/0/1, or null when SQL would give NULL
function cmpVal(stored, raw) {
  if (stored === null || stored === undefined) return null;
  if (isNum(stored)) { const n = Number(raw); if (raw === "" || !isFinite(n)) return String(stored) < raw ? -1 : String(stored) > raw ? 1 : 0; return stored < n ? -1 : stored > n ? 1 : 0; }
  if (typeof stored === "boolean") { const b = raw === "true" || raw === "t"; return stored === b ? 0 : stored ? 1 : -1; }
  const s = typeof stored === "object" ? JSON.stringify(stored) : String(stored);
  return s < raw ? -1 : s > raw ? 1 : 0;
}
function likeRe(pattern, flags) {
  const re = String(pattern).replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/[*%]/g, ".*").replace(/_/g, ".");
  return new RegExp("^" + re + "$", flags);
}

// ---------- filters ----------
// parseFilter("gte.2026-01-01") -> { op, value, not }
function parseFilter(expr) {
  let s = String(expr), not = false;
  if (s.startsWith("not.")) { not = true; s = s.slice(4); }
  const dot = s.indexOf(".");
  if (dot < 0) throw bad("bad filter " + JSON.stringify(expr));
  const op = s.slice(0, dot), raw = s.slice(dot + 1);
  if (op === "in") {
    if (!/^\(.*\)$/.test(raw)) throw bad("in. needs a list in parentheses: " + JSON.stringify(expr));
    const inner = raw.slice(1, -1);
    return { op, not, value: inner === "" ? [] : splitTop(inner).map((x) => unquote(x.trim())) };
  }
  if (op === "is") {
    const v = raw.toLowerCase();
    if (!["null", "true", "false", "unknown"].includes(v)) throw bad("is. takes null, true, false or unknown: " + JSON.stringify(expr));
    return { op, not, value: v };
  }
  if (["eq", "neq", "gt", "gte", "lt", "lte", "like", "ilike"].includes(op)) return { op, not, value: unquote(raw) };
  throw bad("filter operator " + JSON.stringify(op) + " is not implemented in the test fake");
}
function testFilter(row, col, f) {
  const v = row[col];
  let r;
  switch (f.op) {
    case "is": r = f.value === "null" || f.value === "unknown" ? v === null || v === undefined : v === (f.value === "true"); break;
    case "in": r = v === null || v === undefined ? null : f.value.some((x) => cmpVal(v, x) === 0); break;
    case "like": case "ilike": r = v === null || v === undefined ? null : likeRe(f.value, f.op === "ilike" ? "i" : "").test(String(v)); break;
    default: {
      const c = cmpVal(v, f.value);
      if (c === null) r = null;
      else r = f.op === "eq" ? c === 0 : f.op === "neq" ? c !== 0 : f.op === "gt" ? c > 0 : f.op === "gte" ? c >= 0 : f.op === "lt" ? c < 0 : c <= 0;
    }
  }
  if (r === null) return false;          // NULL never passes, negated or not
  return f.not ? !r : r;
}
// parseLogic("and", "(a.gt.1,or(b.eq.2,c.is.null))", false) -> tree
function parseLogic(kind, text, not) {
  const t = String(text).trim();
  if (!/^\(.*\)$/.test(t)) throw bad(kind + "= needs a list in parentheses: " + JSON.stringify(text));
  const items = splitTop(t.slice(1, -1)).map((x) => x.trim()).filter(Boolean).map((item) => {
    const g = /^(not\.)?(and|or)(\(.*\))$/.exec(item);
    if (g) return parseLogic(g[2], g[3], !!g[1]);
    const dot = item.indexOf(".");
    if (dot < 0) throw bad("bad condition " + JSON.stringify(item));
    return { col: item.slice(0, dot), f: parseFilter(item.slice(dot + 1)) };
  });
  return { kind, not: !!not, items };
}
function testLogic(row, node) {
  const r = node.kind === "and" ? node.items.every((it) => (it.kind ? testLogic(row, it) : testFilter(row, it.col, it.f)))
    : node.items.some((it) => (it.kind ? testLogic(row, it) : testFilter(row, it.col, it.f)));
  return node.not ? !r : r;
}
// the query's filters as one and-tree
function queryTree(params) {
  const items = [];
  params.forEach((v, k) => {
    if (RESERVED.has(k)) return;
    const g = /^(not\.)?(and|or)$/.exec(k);
    if (g) { items.push(parseLogic(g[2], v, !!g[1])); return; }
    items.push({ col: k, f: parseFilter(v) });
  });
  return { kind: "and", not: false, items };
}
function matchRow(row, params) { return testLogic(row, queryTree(params instanceof URLSearchParams ? params : new URLSearchParams(params))); }

// ---------- order ----------
// parseOrder("a.desc,b.asc.nullsfirst") -> [{ col, desc, nullsFirst }]
function parseOrder(s) {
  if (!s) return [];
  return splitTop(s).map((x) => x.trim()).filter(Boolean).map((item) => {
    const parts = item.split(".");
    const col = parts[0]; let desc = false, nulls = null;
    parts.slice(1).forEach((p) => {
      if (p === "asc") desc = false; else if (p === "desc") desc = true;
      else if (p === "nullsfirst") nulls = true; else if (p === "nullslast") nulls = false;
      else throw bad("bad order term " + JSON.stringify(item));
    });
    return { col, desc, nullsFirst: nulls === null ? desc : nulls };
  });
}
function cmpStored(a, b) {
  if (isNum(a) && isNum(b)) return a < b ? -1 : a > b ? 1 : 0;
  if (typeof a === "boolean" && typeof b === "boolean") return a === b ? 0 : a ? 1 : -1;
  const x = typeof a === "object" ? JSON.stringify(a) : String(a), y = typeof b === "object" ? JSON.stringify(b) : String(b);
  return x < y ? -1 : x > y ? 1 : 0;
}
function sortRows(rows, terms) {
  if (!terms || !terms.length) return rows.slice();
  return rows.map((r, i) => [r, i]).sort((A, B) => {
    for (const t of terms) {
      const a = A[0][t.col], b = B[0][t.col], an = a === null || a === undefined, bn = b === null || b === undefined;
      if (an || bn) { if (an && bn) continue; return (an ? -1 : 1) * (t.nullsFirst ? 1 : -1); }
      const c = cmpStored(a, b);
      if (c) return t.desc ? -c : c;
    }
    return A[1] - B[1];
  }).map((p) => p[0]);
}

// ---------- select projection ----------
function projector(select, enabled) {
  if (!enabled || select == null) return (r) => r;
  const s = String(select).replace(/\s+/g, "");
  if (s === "" || s === "*" || /[()>]|(^|,)\*(,|$)/.test(s)) return (r) => r;
  const cols = splitTop(s).map((c) => { let name = c.split("::")[0], alias = name; const m = /^([^:]+):([^:]+)$/.exec(name); if (m) { alias = m[1]; name = m[2]; } return { name: unquote(name), alias: unquote(alias) }; });
  return (r) => { const o = {}; cols.forEach((c) => { o[c.alias] = r[c.name] === undefined ? null : r[c.name]; }); return o; };
}

// ---------- reads ----------
// selectRows(rows, url, headers, options) -> { rows (the page), total, from, status, contentRange }
function selectRows(rows, url, headers, options) {
  options = options || {};
  const u = url instanceof URL ? url : new URL(String(url), "http://fake.local");
  const h = lowerHeaders(headers), pref = prefer(h), p = u.searchParams;
  const tree = queryTree(p), visible = options.visible, method = "GET";
  let list = rows.filter((r) => (!visible || visible(r, method)) && testLogic(r, tree));
  list = sortRows(list, parseOrder(p.get("order")));
  const total = list.length, counted = !!pref.count;
  // the requested range: limit/offset intersected with the Range header, then capped at maxRows
  let from = 0, to = Infinity;
  if (p.has("offset")) { const o = Number(p.get("offset")); if (!Number.isInteger(o) || o < 0) throw bad("bad offset " + p.get("offset")); from = o; }
  if (p.has("limit")) { const l = Number(p.get("limit")); if (!Number.isInteger(l) || l < 0) throw bad("bad limit " + p.get("limit")); to = from + l - 1; }
  if (h.range && (!h["range-unit"] || h["range-unit"] === "items")) {
    const m = /^\s*(?:items=)?(\d+)-(\d*)\s*$/.exec(h.range);
    if (!m) throw bad("bad Range header " + JSON.stringify(h.range));
    const rf = Number(m[1]), rt = m[2] === "" ? Infinity : Number(m[2]);
    if (rt < rf) throw new FakeError(416, "PGRST103", "Requested range not satisfiable", "The lower boundary must be lower than or equal to the upper boundary in the Range header.");
    from = Math.max(from, rf); to = Math.min(to, rt);
  }
  const max = options.maxRows === undefined ? 1000 : options.maxRows;
  if (max != null && isFinite(max)) to = Math.min(to, from + max - 1);
  const page = to < from ? [] : list.slice(from, to === Infinity ? undefined : to + 1);
  const upper = from + page.length - 1;
  const totalTxt = counted ? String(total) : "*";
  const contentRange = (page.length ? from + "-" + upper : "*") + "/" + totalTxt;
  let status = 200;
  if (counted) {
    if (from > total) throw new FakeError(416, "PGRST103", "Requested range not satisfiable", "An offset of " + from + " was requested, but there are only " + total + " rows.");
    if (page.length < total) status = 206;
  }
  return { rows: page, total, from, status, contentRange };
}

// ---------- failure plan ----------
// failurePlan(plan, defaults) -> { take(key) }   plan: an object (or a function returning the current one) of
// key -> n (fail the next n requests), { count, status, body } (fail the next count requests with that answer),
// or { skip, fail, status, body } (let skip requests through, then fail the next fail ones). Counters are
// decremented in the plan object itself, so a test can read or refill them. take(key) returns
// { status, body } for a request that must fail, else null. defaults: { status, body } for entries without them.
function failurePlan(plan, defaults) {
  const d = Object.assign({ status: 500, body: { message: "Simulated failure", code: "XX000" } }, defaults || {});
  const get = typeof plan === "function" ? plan : () => plan;
  return {
    take(key) {
      const p = get(); if (!p) return null;
      const e = p[key];
      if (typeof e === "number") { if (e > 0) { p[key] = e - 1; return { status: d.status, body: d.body }; } return null; }
      if (!e || typeof e !== "object") return null;
      if (e.skip > 0) { e.skip--; return null; }
      const n = "fail" in e ? "fail" : "count";
      const left = e[n] === undefined ? 1 : e[n];
      if (left > 0) { e[n] = left - 1; return { status: e.status || d.status, body: "body" in e ? e.body : d.body, headers: e.headers }; }
      return null;
    },
  };
}

// ---------- writes ----------
// each key is an array of column names; a NULLS NOT DISTINCT key carries .nnd = true
function keysOf(options) {
  const u = options.unique || [];
  const list = (u.length && typeof u[0] === "string" ? [u] : u.slice()).map((k) => {
    if (Array.isArray(k)) return k;
    const cols = k.columns.slice(); if (k.nullsNotDistinct) cols.nnd = true; return cols;
  });
  const pk = options.primaryKey || ["id"];
  if (!list.some((k) => k.join() === pk.join())) list.unshift(pk);
  return list;
}
function keyVal(row, cols) {
  const vals = cols.map((c) => row[c]);
  if (!cols.nnd && vals.some((v) => v === null || v === undefined)) return null;
  return JSON.stringify(vals.map((v) => (v === null || v === undefined ? null : isNum(v) ? v : String(v))));
}
function dupError(table, cols, row) {
  return new FakeError(409, "23505", 'duplicate key value violates unique constraint "' + table + "_" + cols.join("_") + '_key"',
    "Key (" + cols.join(", ") + ")=(" + cols.map((c) => row[c]).join(", ") + ") already exists.");
}
function constraintFn(options, table) {
  const c = options.constraints;
  if (!c) return null;
  if (typeof c === "function") return c;
  return typeof c[table] === "function" ? c[table] : null;
}
function check(fn, row, op, ctx) {
  if (!fn) return;
  const e = fn(row, op, ctx);
  if (e) throw new FakeError(e.status || 400, e.code || "23514", e.message || "constraint violated", e.details, e.hint);
}
function parseBody(body) {
  if (body == null || body === "") return null;
  if (Buffer.isBuffer(body)) body = body.toString("utf8");
  if (typeof body === "string") { try { return JSON.parse(body); } catch (e) { throw new FakeError(400, "PGRST102", "Empty or invalid json"); } }
  return body;
}

function handle(req, rows, options) {
  options = options || {};
  rows = rows || [];
  const method = String(req.method || "GET").toUpperCase();
  const u = req.url instanceof URL ? req.url : new URL(String(req.url), "http://fake.local");
  const table = options.table || decodeURIComponent(u.pathname.split("/").filter(Boolean).pop() || "");
  const h = lowerHeaders(req.headers), pref = prefer(h), p = u.searchParams;
  const single = /application\/vnd\.pgrst\.object/.test(h.accept || "");
  const ctype = single ? "application/vnd.pgrst.object+json; charset=utf-8" : "application/json; charset=utf-8";
  const reply = (status, data, extra, state) => {
    const body = data === undefined || method === "HEAD" ? "" : JSON.stringify(data);
    return { status, headers: Object.assign({ "content-type": ctype }, extra || {}), body, json: data, rows: state || rows };
  };
  const errReply = (e) => ({ status: e.status, headers: { "content-type": "application/json; charset=utf-8" }, body: JSON.stringify(e.body), json: e.body, rows });
  if (options.fail) {
    const f = options.fail(table, method, req);
    if (f) { const b = f.body === undefined ? { message: "Simulated failure", code: "XX000" } : f.body; return { status: f.status || 500, headers: Object.assign({ "content-type": "application/json; charset=utf-8" }, f.headers || {}), body: typeof b === "string" ? b : JSON.stringify(b), json: b, rows }; }
  }
  try {
    const project = projector(p.get("select"), options.project !== false);
    const oneOrNone = (list) => {
      if (list.length !== 1) throw new FakeError(406, "PGRST116", "JSON object requested, multiple (or no) rows returned", "The result contains " + list.length + " rows");
    };
    if (method === "GET" || method === "HEAD") {
      const r = selectRows(rows, u, h, options);
      if (single) { oneOrNone(r.rows); return reply(200, project(r.rows[0]), { "content-range": r.contentRange }); }
      return reply(r.status, r.rows.map(project), { "content-range": r.contentRange });
    }
    const counted = !!pref.count, wantRows = pref.return === "representation";
    const fn = constraintFn(options, table), visible = options.visible;
    const finish = (status, written, state) => {
      if (single) oneOrNone(written);
      const cr = { "content-range": "*/" + (counted ? written.length : "*") };
      if (!wantRows) return reply(status === 201 ? 201 : 204, undefined, cr, state);
      return reply(status, single ? project(written[0]) : written.map(project), cr, state);
    };
    if (method === "POST") {
      const data = parseBody(req.body);
      if (data == null || typeof data !== "object") throw new FakeError(400, "PGRST102", "Empty or invalid json");
      const cols = p.has("columns") ? splitTop(p.get("columns")).map((c) => unquote(c.trim())) : null;
      const batch = (Array.isArray(data) ? data : [data]).map((x) => {
        if (!cols) return Object.assign({}, x);
        const o = {}; cols.forEach((c) => { if (c in x) o[c] = x[c]; else if (pref.missing !== "default") o[c] = null; }); return o;
      });
      const upsert = pref.resolution === "merge-duplicates" ? "merge" : pref.resolution === "ignore-duplicates" ? "ignore" : null;
      const target = p.has("on_conflict") ? p.get("on_conflict").split(",").map((c) => c.trim()) : (options.primaryKey || ["id"]).slice();
      const keys = keysOf(options);
      // an on_conflict target that names a NULLS NOT DISTINCT key matches nulls too
      if (keys.some((k) => k.nnd && k.slice().sort().join() === target.slice().sort().join())) target.nnd = true;
      // plan the whole request first, so a failure writes nothing. Key lookups go through indexes built once per
      // request (as a unique index would), so a 500-row upsert into thousands of rows stays quick
      const plan = [], added = [], touched = new Set();
      const indexBy = (cols) => { const by = new Map(); rows.forEach((r) => { const kv = keyVal(r, cols); if (kv !== null) { if (!by.has(kv)) by.set(kv, []); by.get(kv).push(r); } }); return by; };
      const stored = keys.map(indexBy), fresh = keys.map(() => new Map());
      const byTarget = upsert ? indexBy(target) : null, addedByTarget = new Map();
      batch.forEach((x, index) => {
        const ctx = { table, method, rows, batch, index, upsert, onConflict: target };
        const tk = upsert ? keyVal(x, target) : null;
        const hit = tk === null ? null : (byTarget.get(tk) || [])[0] || addedByTarget.get(tk);
        if (hit && upsert === "ignore") return;
        if (hit) {
          if (touched.has(hit) || added.includes(hit)) throw new FakeError(400, "21000", "ON CONFLICT DO UPDATE command cannot affect row a second time", null, "Ensure that no rows proposed for insertion within the same command have duplicate constrained values.");
          touched.add(hit);
          const patch = Object.assign({}, x, options.updateDefaults ? options.updateDefaults(hit, table) : {});
          const next = Object.assign({}, hit, patch);
          keys.forEach((k, i) => { const kv = keyVal(next, k); if (kv !== null && (stored[i].get(kv) || []).some((r) => r !== hit)) throw dupError(table, k, next); });
          check(fn, next, "update", Object.assign(ctx, { existing: hit }));
          plan.push({ kind: "update", hit, patch });
          return;
        }
        const rec = Object.assign({}, options.insertDefaults ? options.insertDefaults(x, table) : {}, x);
        let ignored = false;
        keys.forEach((k, i) => {
          const kv = keyVal(rec, k); if (kv === null || ignored) return;
          if (stored[i].has(kv) || fresh[i].has(kv)) {
            if (upsert === "ignore") { ignored = true; return; }
            throw dupError(table, k, rec);
          }
        });
        if (ignored) return;
        check(fn, rec, "insert", Object.assign(ctx, { existing: null }));
        added.push(rec); plan.push({ kind: "insert", rec });
        keys.forEach((k, i) => { const kv = keyVal(rec, k); if (kv !== null && !fresh[i].has(kv)) fresh[i].set(kv, rec); });
        if (byTarget) { const kv = keyVal(rec, target); if (kv !== null && !addedByTarget.has(kv)) addedByTarget.set(kv, rec); }
      });
      const written = plan.map((s) => (s.kind === "insert" ? s.rec : s.hit));
      if (single) oneOrNone(written);
      plan.forEach((s) => { if (s.kind === "insert") rows.push(s.rec); else Object.assign(s.hit, s.patch); });
      return finish(201, written, rows);
    }
    const tree = queryTree(p);
    const hits = rows.filter((r) => (!visible || visible(r, method)) && testLogic(r, tree));
    if (method === "PATCH") {
      const patch = parseBody(req.body);
      if (patch == null || typeof patch !== "object" || Array.isArray(patch)) throw new FakeError(400, "PGRST102", "Empty or invalid json");
      const keys = keysOf(options);
      const next = hits.map((r, index) => {
        const extra = options.updateDefaults ? options.updateDefaults(r, table) : {};
        const n = Object.assign({}, r, patch, extra);
        keys.forEach((k) => { const kv = keyVal(n, k); if (kv !== null && rows.some((o) => !hits.includes(o) && keyVal(o, k) === kv)) throw dupError(table, k, n); });
        check(fn, n, "update", { table, method, rows, batch: [patch], index, upsert: null, onConflict: null, existing: r });
        return Object.assign({}, patch, extra);
      });
      if (single) oneOrNone(hits);
      hits.forEach((r, i) => Object.assign(r, next[i]));
      return finish(200, hits, rows);
    }
    if (method === "DELETE") {
      hits.forEach((r, index) => check(fn, r, "delete", { table, method, rows, batch: [], index, upsert: null, onConflict: null, existing: r }));
      if (single) oneOrNone(hits);
      const state = rows.filter((r) => !hits.includes(r));
      return finish(200, hits, state);
    }
    return errReply(new FakeError(405, "PGRST117", "Unsupported HTTP method: " + method));
  } catch (e) {
    if (e instanceof FakeError) return errReply(e);
    throw e;
  }
}

module.exports = { handle, selectRows, failurePlan, parseFilter, parseLogic, parseOrder, sortRows, matchRow };

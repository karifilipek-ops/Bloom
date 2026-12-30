// BMFetchAll: the one pager for every member read that can return more than one page of rows (weigh-ins,
// measurements, progress photo sessions and photos, Habits history). Supabase answers at most max-rows rows
// (1,000) per request, silently, so one capped query loses the newest rows. This reads every row.
//
//   BMFetchAll(makeQuery, keys, opts) -> Promise<rows>
//     makeQuery()  returns a fresh query, c.from(table).select(cols) plus any extra filters (never order or limit)
//     keys         ALWAYS an array: one unique column (['logged_on'], ['id']) or a unique pair
//                  (['measured_on', 'id'], ['taken_on', 'id']). Rows come back in ascending order of the keys.
//     opts         { pageSize: 1000, maxPages: 100 }
//
// Keyset paging: each request orders by every key ascending and asks for pageSize rows; after the first page it
// continues after the last row it saw (.gt(k, v), or for a pair .or('k1.gt.v1,and(k1.eq.v1,k2.gt.v2)')). It
// stops only when a page comes back EMPTY, so it is exact for any max-rows of 1 or more (a short page is not
// taken as the end). It rejects with the PostgREST error, its HTTP status attached as .status, when any page
// fails; when a cursor value is not a plain date, number or id; when a row lacks a key column; and when maxPages
// requests (the empty stop page included) were not enough (code 'too_many_pages').
//
// Loaded with a plain <script> before any script that uses it; also a CommonJS module for Node tests.
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.BMFetchAll = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  var COLUMN = /^[a-z_][a-z0-9_]*$/;
  var VALUE = /^[0-9A-Za-z:.+_-]+$/;            // dates, timestamps, integers, uuids: nothing PostgREST would parse

  function error(message, code) { var e = new Error(message); e.code = code; return e; }
  function cursorValue(row, key) {
    var v = row == null ? null : row[key];
    if (v === null || v === undefined) throw error("fetch-all: a row has no value for " + key, "missing_key");
    var s = String(v);
    if (!VALUE.test(s)) throw error("fetch-all: the value of " + key + " can't be used as a cursor", "bad_cursor");
    return s;
  }
  function pageError(r) {
    var e = r.error;
    if (!e || typeof e !== "object") e = new Error(String(e || "fetch-all: the request failed"));
    if (e.status == null && r.status != null) {
      try { e.status = r.status; } catch (x) { e = Object.assign(new Error(e.message), e, { status: r.status }); }
    }
    return e;
  }

  function BMFetchAll(makeQuery, keys, opts) {
    try {
      if (typeof makeQuery !== "function") throw error("fetch-all: makeQuery must be a function", "bad_args");
      if (!Array.isArray(keys) || keys.length < 1 || keys.length > 2 || !keys.every(function (k) { return typeof k === "string" && COLUMN.test(k); }) || keys[0] === keys[1]) {
        throw error("fetch-all: keys must be an array of one unique column or a unique pair", "bad_args");
      }
    } catch (e) { return Promise.reject(e); }
    opts = opts || {};
    var pageSize = opts.pageSize == null ? 1000 : opts.pageSize, maxPages = opts.maxPages == null ? 100 : opts.maxPages;
    if (!(pageSize >= 1) || !(maxPages >= 1)) return Promise.reject(error("fetch-all: pageSize and maxPages must be 1 or more", "bad_args"));
    var rows = [], cursor = null, requests = 0;

    function next() {
      if (requests >= maxPages) return Promise.reject(error("fetch-all: more than " + maxPages + " pages", "too_many_pages"));
      requests++;
      var q = makeQuery();
      if (cursor) {
        q = keys.length === 1 ? q.gt(keys[0], cursor[0])
          : q.or(keys[0] + ".gt." + cursor[0] + ",and(" + keys[0] + ".eq." + cursor[0] + "," + keys[1] + ".gt." + cursor[1] + ")");
      }
      keys.forEach(function (k) { q = q.order(k, { ascending: true }); });
      return Promise.resolve(q.limit(pageSize)).then(function (r) {
        if (!r || r.error) throw pageError(r || { error: null });
        var page = r.data || [];
        if (!page.length) return rows;
        page.forEach(function (row) { keys.forEach(function (k) { if (row == null || row[k] === null || row[k] === undefined) throw error("fetch-all: a row has no value for " + k, "missing_key"); }); });
        var last = page[page.length - 1];
        cursor = keys.map(function (k) { return cursorValue(last, k); });
        for (var i = 0; i < page.length; i++) rows.push(page[i]);
        return next();
      });
    }
    return next();
  }
  return BMFetchAll;
});

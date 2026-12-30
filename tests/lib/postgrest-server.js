// A tiny HTTP server around tests/lib/postgrest-fake.js, for Node-level tests. Tests only.
//
//   const { start } = require("./lib/postgrest-server");
//   const srv = await start({ tables: { weight_log: [...] }, options: { maxRows: 1000 }, tableOptions: { weight_log: { unique: [["user_id", "logged_on"]] } } });
//   await fetch(srv.url + "/rest/v1/weight_log?order=logged_on.desc");   // or srv.url + "/weight_log"
//   srv.tables.weight_log   // the live table state
//   await srv.close();
//
// It listens on 127.0.0.1, port 0 (a free port). An unknown table answers 404 PGRST205. options are passed
// to postgrest-fake's handle() for every table; tableOptions.<table> are merged over them for that table.
"use strict";
const http = require("http");
const fake = require("./postgrest-fake");

function start(conf) {
  conf = conf || {};
  const tables = conf.tables || {};
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const u = new URL(req.url, "http://127.0.0.1");
      const t = decodeURIComponent(u.pathname.replace(/^\/rest\/v1\//, "/").replace(/^\/+|\/+$/g, ""));
      const send = (status, headers, body) => { res.writeHead(status, headers); res.end(body); };
      if (!t || t.includes("/") || !Array.isArray(tables[t])) {
        return send(404, { "content-type": "application/json; charset=utf-8" }, JSON.stringify({ code: "PGRST205", message: "Could not find the table 'public." + t + "' in the schema cache", details: null, hint: null }));
      }
      try {
        const opts = Object.assign({}, conf.options || {}, (conf.tableOptions || {})[t] || {}, { table: t });
        const out = fake.handle({ method: req.method, url: u, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : null }, tables[t], opts);
        tables[t] = out.rows;
        send(out.status, out.headers, out.body);
      } catch (e) {
        send(500, { "content-type": "application/json; charset=utf-8" }, JSON.stringify({ code: "XX000", message: String(e && e.message || e), details: null, hint: null }));
      }
    });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ url: "http://127.0.0.1:" + port, port, tables, server, close: () => new Promise((r) => { server.close(() => r()); if (server.closeAllConnections) server.closeAllConnections(); }) });
    });
  });
}

module.exports = { start };

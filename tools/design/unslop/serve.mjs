// The site with some proposals applied, without touching a file:  node tools/design/unslop/serve.mjs 8790 01A 03 07   (no ids: the site as it is)
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, resolve, dirname, extname, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { load, patch } from "./apply.mjs";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../.."), [port, ...ids] = process.argv.slice(2), all = await load();
const over = patch(ids.map((i) => { if (!all[i]) throw new Error("No such proposal: " + i); return all[i]; }), (p) => existsSync(join(ROOT, p)) ? readFileSync(join(ROOT, p), "utf8") : null);
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2", ".csv": "text/csv", ".ico": "image/x-icon", ".jpg": "image/jpeg" };
createServer((q, r) => {
  let p = normalize(decodeURIComponent(q.url.split("?")[0])).replace(/^\/+/, "");
  if (!(p in over) && existsSync(join(ROOT, p)) && statSync(join(ROOT, p)).isDirectory()) p = join(p, "index.html");
  const missing = !(p in over) && !existsSync(join(ROOT, p));
  if (missing) p = "404.html";
  r.writeHead(missing ? 404 : 200, { "content-type": TYPES[extname(p)] || "application/octet-stream", "cache-control": "no-store" });
  r.end(p in over ? over[p] : readFileSync(join(ROOT, p)));
}).listen(+port, () => console.log("http://localhost:" + port, ids.join(" ") || "as it is", "·", Object.keys(over).length, "files changed"));

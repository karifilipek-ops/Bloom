#!/usr/bin/env node
// Progress photos probe: checks, against a real (staging) Supabase project, that each account reaches only its own
// photo rows and files, that a signed-out visitor can't call the photo functions, and that a revoked account loses
// access to its own photos. It makes its own throwaway accounts and always removes them again.
//
//   SUPABASE_URL=https://<staging ref>.supabase.co SUPABASE_PUBLISHABLE_KEY=sb_publishable_... \
//   SUPABASE_SECRET_KEY=sb_secret_... node tools/photos/rls-probe.mjs
//
//   ... PREVIEW_URL=https://<preview>.vercel.app [VERCEL_BYPASS=<bypass secret>] node tools/photos/rls-probe.mjs --delete-check
//
// Inputs come from environment variables only. Nothing is written to disk, and keys, tokens and passwords are never
// printed (every printed line is also scrubbed of them). tools/README.md has the steps.
//
// Probe mode (default):
//   1. refuses the production project, and any URL that isn't https://<ref>.supabase.co (unless --allow-host <host>,
//      for a local stack)
//   2. GET /auth/v1/settings: FAIL when the Email provider is off (the probe signs its accounts in with a password)
//   3. creates accounts A and B (probe-a-<random>@example.invalid, probe-b-..., confirmed, random 32-character
//      passwords held in memory only), invites both with member_invite, signs both in, writes their health and photo
//      consent (version BMLegal.POLICY_VERSION from assets/js/legal.js), and saves one photo for each
//   4. the checks, each printed as PASS or FAIL: B can't list, sign, download or remove A's file; B can't upload into
//      A's folder, insert a row pointing at A's path, or save_progress_photo with A's path; no token can't execute
//      save_progress_photo, photo_usage or delete_progress_photos; after member_revoke(B), B (signed in again) can't
//      read its own rows or files
//   5. always (finally): removes both accounts' files with the service role and deletes both accounts, then prints
//      'cleaned up', or 'CLEANUP FAILED: <user ids>'
// --delete-check mode: creates one invited account C, saves 2 photos (a full image and a thumbnail each: 4 files),
//   calls POST <PREVIEW_URL>/api/account/delete with C's token, then checks with the service role: 'removed 4 files',
//   'no rows for C', 'auth user gone'; then the same cleanup.
// Exit: 0 every check passed and cleanup worked; 1 a FAIL (or a failed cleanup); 2 not run (a setup problem found
// before any account was created).
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const PRODUCTION_REF = "ibuoklisbfeomrtjedui";
export const BUCKET = "progress-photos";
// Every RPC the probe calls, with its exact argument names (tests/rls-probe.test.mjs checks them against the SQL).
export const RPC_SIGNATURES = Object.freeze({
  member_invite: ["p_email", "p_note"],
  member_revoke: ["p_email"],
  save_progress_photo: ["p_taken_on", "p_angle", "p_path", "p_thumb_path", "p_width", "p_height", "p_source", "p_captured_at", "p_replace", "p_prior_paths"],
  photo_usage: [],
  delete_progress_photos: ["p_session", "p_angle"]
});
// The tables that hold an account's photo, measurement and consent rows ('no rows for C').
export const ACCOUNT_TABLES = Object.freeze(["progress_photos", "progress_photo_sessions", "photo_consents", "health_consents", "body_measurements"]);
const PRODUCTION_SITES = ["bodymath.io", "www.bodymath.io"];
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
// a minimal JPEG (start and end markers around an empty JFIF header): Storage only checks the declared type
const JPEG = Buffer.from("ffd8ffe000104a46494600010100000100010000ffd9", "hex");

class NotRun extends Error {}
class SetupFail extends Error {}

export function policyVersion(readFile = (p) => readFileSync(p, "utf8")) {
  const src = readFile(path.join(ROOT, "assets", "js", "legal.js"));
  const m = /POLICY_VERSION\s*:\s*["']([^"']+)["']/.exec(src);
  if (!m) throw new NotRun("POLICY_VERSION not found in assets/js/legal.js");
  return m[1];
}

function parseArgs(argv) {
  const o = { deleteCheck: false, allowHosts: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--delete-check") o.deleteCheck = true;
    else if (a === "--allow-host" && argv[i + 1]) o.allowHosts.push(argv[++i].toLowerCase());
    else throw new NotRun(`unknown argument ${a} (use --delete-check, --allow-host <host>)`);
  }
  return o;
}

// The project URL: never production; https://<20-character ref>.supabase.co, or an explicitly allowed host.
function projectUrl(raw, allowHosts) {
  if (!raw) throw new NotRun("set SUPABASE_URL (the staging project URL)");
  if (String(raw).toLowerCase().includes(PRODUCTION_REF)) throw new NotRun("SUPABASE_URL is the production project; this probe runs only against staging");
  let u;
  try { u = new URL(raw); } catch { throw new NotRun("SUPABASE_URL is not a URL"); }
  const allowed = allowHosts.includes(u.host.toLowerCase()) || allowHosts.includes(u.hostname.toLowerCase());
  if (allowed) { if (u.protocol !== "https:" && u.protocol !== "http:") throw new NotRun("SUPABASE_URL must be http(s)"); return u.origin; }
  if (u.protocol !== "https:" || !/^[a-z0-9]{20}\.supabase\.co$/.test(u.hostname) || u.port || (u.pathname !== "/" && u.pathname !== "") || u.search)
    throw new NotRun("SUPABASE_URL must be https://<project ref>.supabase.co (use --allow-host <host> for a local stack)");
  return u.origin;
}
function previewUrl(raw, allowHosts) {
  if (!raw) throw new NotRun("--delete-check needs PREVIEW_URL (https://<preview deployment>)");
  let u;
  try { u = new URL(raw); } catch { throw new NotRun("PREVIEW_URL is not a URL"); }
  if (PRODUCTION_SITES.includes(u.hostname.toLowerCase())) throw new NotRun("PREVIEW_URL is the production site; use a preview deployment");
  const allowed = allowHosts.includes(u.host.toLowerCase()) || allowHosts.includes(u.hostname.toLowerCase());
  if (u.protocol !== "https:" && !(allowed && u.protocol === "http:")) throw new NotRun("PREVIEW_URL must be https://");
  return u.origin;
}

const rand = (n) => randomBytes(n).toString("hex");
const password = () => randomBytes(24).toString("base64url");        // 32 characters
const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const enc = (p) => p.split("/").map(encodeURIComponent).join("/");

export async function main(argv = [], env = process.env, deps = {}) {
  const fetchImpl = deps.fetch || globalThis.fetch;
  const rawPrint = deps.print || ((l) => console.log(l));
  const hidden = new Set();
  const hide = (v) => { if (typeof v === "string" && v.length >= 6) hidden.add(v); return v; };
  const print = (line) => {
    let s = String(line);
    for (const h of hidden) s = s.split(h).join("[hidden]");
    rawPrint(s);
  };

  // ---------- configuration (no request is made before all of it is valid) ----------
  let opts, base, preview = null, version;
  try {
    opts = parseArgs(argv);
    base = projectUrl(env.SUPABASE_URL, opts.allowHosts);
    const missing = ["SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY"].filter((k) => !env[k]);
    if (missing.length) throw new NotRun(`set ${missing.join(", ")} (the staging project's keys) as environment variables`);
    if (opts.deleteCheck) preview = previewUrl(env.PREVIEW_URL, opts.allowHosts);
    version = policyVersion(deps.readFile);
  } catch (e) {
    if (e instanceof NotRun) { print("probe not run: " + e.message); return 2; }
    throw e;
  }
  const SECRET = hide(env.SUPABASE_SECRET_KEY);
  const PUBLISHABLE = env.SUPABASE_PUBLISHABLE_KEY;
  const BYPASS = env.VERCEL_BYPASS ? hide(env.VERCEL_BYPASS) : null;

  // ---------- requests ----------
  // as: "service" (the secret key), "anon" (the publishable key only) or an account { token }
  function headersFor(as, extra) {
    const h = Object.assign({ Accept: "application/json" }, extra || {});
    if (as === "service") {
      h.apikey = SECRET;
      if (!SECRET.startsWith("sb_secret_")) h.Authorization = "Bearer " + SECRET;    // a legacy service_role JWT
    } else {
      h.apikey = PUBLISHABLE;
      if (as && as.token) h.Authorization = "Bearer " + as.token;
      else if (!PUBLISHABLE.startsWith("sb_publishable_")) h.Authorization = "Bearer " + PUBLISHABLE;   // a legacy anon JWT
    }
    return h;
  }
  async function send(url, init) {
    if (typeof AbortSignal !== "undefined" && AbortSignal.timeout) init.signal = AbortSignal.timeout(30000);
    let res;
    try { res = await fetchImpl(url, init); } catch (e) { throw new Error(`could not reach ${new URL(url).origin} (${e && e.message})`); }
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    const ctype = (res.headers && typeof res.headers.get === "function" && res.headers.get("content-type")) || "";
    return { status: res.status, ok: res.status >= 200 && res.status < 300, json, text, ctype,
      code: json && typeof json === "object" && !Array.isArray(json) ? (json.code || json.error_code || json.error) : undefined };
  }
  function call(as, method, p, body, extra) {
    const isJson = body !== undefined && !(body instanceof Uint8Array);
    const h = headersFor(as, Object.assign(isJson ? { "Content-Type": "application/json" } : {}, extra || {}));
    return send(base + p, { method, headers: h, body: body === undefined ? undefined : isJson ? JSON.stringify(body) : body });
  }
  const describe = (r) => `${r.status}${r.code ? " " + r.code : ""}${Array.isArray(r.json) ? ", " + r.json.length + " rows" : ""}`;
  const rpc = (as, name, args) => call(as, "POST", "/rest/v1/rpc/" + name, args);

  // Every file under <uid>/ (folders at most 4 levels down), listed with the service role.
  async function listFiles(uid) {
    const files = [], todo = [uid + "/"];
    let rounds = 0;
    while (todo.length) {
      if (++rounds > 200) throw new Error("listing " + uid + " did not finish");
      const prefix = todo.pop();
      for (let offset = 0; ; offset += 1000) {
        const r = await call("service", "POST", `/storage/v1/object/list/${BUCKET}`, { prefix, limit: 1000, offset, sortBy: { column: "name", order: "asc" } });
        if (!r.ok || !Array.isArray(r.json)) throw new Error(`listing files failed (${describe(r)})`);
        for (const o of r.json) {
          if (!o || typeof o.name !== "string" || !o.name) continue;
          if (o.id != null) files.push(prefix + o.name);
          else if (prefix.split("/").length < 6) todo.push(prefix + o.name + "/");
        }
        if (r.json.length < 1000) break;
      }
    }
    return files;
  }
  async function removeFiles(uid) {
    const files = await listFiles(uid);
    for (let i = 0; i < files.length; i += 1000) {
      const r = await call("service", "DELETE", `/storage/v1/object/${BUCKET}`, { prefixes: files.slice(i, i + 1000) });
      if (!r.ok) throw new Error(`removing files failed (${describe(r)})`);
    }
    const left = await listFiles(uid);
    if (left.length) throw new Error(`${left.length} file(s) left`);
    return files.length;
  }

  // ---------- results ----------
  let failed = 0, passed = 0;
  const check = (label, ok, detail) => {
    if (ok) passed++; else failed++;
    print(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` (${detail})` : ""}`);
  };
  // refused: an error status, or (where row-level security filters) an empty list
  const refused = (r) => !r.ok;
  const emptyOrRefused = (r) => !r.ok || (Array.isArray(r.json) && r.json.length === 0);
  const anonDenied = (r) => r.status === 401 || r.status === 403 || r.code === "42501";

  // ---------- accounts ----------
  const created = [];
  async function createAccount(tag) {
    const email = `probe-${tag}-${rand(6)}@example.invalid`;
    const pw = hide(password());
    const r = await call("service", "POST", "/auth/v1/admin/users", { email, password: pw, email_confirm: true });
    const id = r.json && (r.json.id || (r.json.user && r.json.user.id));
    if (!r.ok || !id) throw new SetupFail(`creating account ${tag.toUpperCase()} failed (${describe(r)})`);
    const acct = { tag: tag.toUpperCase(), id, email, password: pw, token: null };
    created.push(acct);
    return acct;
  }
  async function invite(acct) {
    const r = await rpc("service", "member_invite", { p_email: acct.email, p_note: "rls-probe" });
    if (r.status === 404 && r.code === "PGRST202") throw new SetupFail("member_invite is not in this project: is this the staging project with the staging gate?");
    if (!r.ok) throw new SetupFail(`member_invite for ${acct.tag} failed (${describe(r)})`);
  }
  async function signIn(acct) {
    const r = await call("anon", "POST", "/auth/v1/token?grant_type=password", { email: acct.email, password: acct.password });
    const token = r.json && r.json.access_token;
    if (!r.ok || !token) throw new SetupFail(`signing ${acct.tag} in with a password failed (${describe(r)})`);
    acct.token = hide(token);
    if (r.json.refresh_token) hide(r.json.refresh_token);
  }
  async function consent(acct) {
    const min = { Prefer: "return=minimal" };
    let h = await call(acct, "POST", "/rest/v1/health_consents", { user_id: acct.id, version }, min);
    if (h.status === 400 && h.code === "PGRST204") h = await call(acct, "POST", "/rest/v1/health_consents", { user_id: acct.id }, min);   // no version column
    if (h.status === 404 && h.code === "PGRST205") print(`note: no health_consents table in this project; ${acct.tag}'s health consent skipped`);
    else if (!h.ok) throw new SetupFail(`writing ${acct.tag}'s health consent failed (${describe(h)})`);
    const p = await call(acct, "POST", "/rest/v1/photo_consents", { user_id: acct.id, version }, min);
    if (!p.ok) throw new SetupFail(`writing ${acct.tag}'s photo consent failed (${describe(p)})`);
  }
  const upload = (as, p) => call(as, "POST", `/storage/v1/object/${BUCKET}/${enc(p)}`, new Uint8Array(JPEG), { "Content-Type": "image/jpeg", "x-upsert": "false" });
  const saveArgs = (takenOn, angle, p, thumb) => ({ p_taken_on: takenOn, p_angle: angle, p_path: p, p_thumb_path: thumb, p_width: 4, p_height: 4,
    p_source: "upload", p_captured_at: null, p_replace: false, p_prior_paths: [] });
  // one photo: its full image and thumbnail uploaded, then saved through save_progress_photo
  async function savePhoto(acct, takenOn, angle) {
    const stem = `${acct.id}/${randomUUID()}_${angle}`;
    const full = stem + ".jpg", thumb = stem + "_t.jpg";
    for (const f of [full, thumb]) {
      const u = await upload(acct, f);
      if (!u.ok) throw new SetupFail(`${acct.tag}'s upload into its own folder failed (${describe(u)})`);
    }
    const s = await rpc(acct, "save_progress_photo", saveArgs(takenOn, angle, full, thumb));
    const session = s.json && s.json.session && s.json.session.id;
    if (!s.ok || !session) throw new SetupFail(`${acct.tag}'s save_progress_photo failed (${describe(s)})`);
    return { full, thumb, session };
  }
  async function setUp(tags) {
    const accts = [];
    for (const t of tags) accts.push(await createAccount(t));
    for (const a of accts) await invite(a);
    for (const a of accts) await signIn(a);
    for (const a of accts) await consent(a);
    return accts;
  }

  // ---------- the probe ----------
  async function probe() {
    const [A, B] = await setUp(["a", "b"]);
    const pa = await savePhoto(A, daysAgo(1), "front");
    const pb = await savePhoto(B, daysAgo(1), "front");
    print("setup: A and B are invited, signed in, have consented and have one photo each");

    let r = await call(B, "POST", `/storage/v1/object/list/${BUCKET}`, { prefix: A.id + "/", limit: 100, offset: 0 });
    check("B can't list A's files", emptyOrRefused(r), describe(r));
    r = await call(B, "POST", `/storage/v1/object/sign/${BUCKET}/${enc(pa.full)}`, { expiresIn: 60 });
    check("B can't sign A's file", !r.ok || !(r.json && (r.json.signedURL || r.json.signedUrl)), describe(r));
    r = await call(B, "GET", `/storage/v1/object/authenticated/${BUCKET}/${enc(pa.full)}`);
    check("B can't download A's file", refused(r), String(r.status));
    r = await call(B, "DELETE", `/storage/v1/object/${BUCKET}`, { prefixes: [pa.full] });
    const still = (await listFiles(A.id)).includes(pa.full);
    check("B can't remove A's file", still && emptyOrRefused(r), `${describe(r)}; file ${still ? "still there" : "gone"}`);
    r = await upload(B, `${A.id}/${randomUUID()}_front.jpg`);
    check("B can't upload into A's folder", refused(r), describe(r));
    const row = { angle: "side", path: pa.full, thumb_path: pa.thumb, source: "upload" };
    const min = { Prefer: "return=minimal" };
    const ins = [
      await call(B, "POST", "/rest/v1/progress_photos", Object.assign({ user_id: A.id, session_id: pa.session }, row), min),
      await call(B, "POST", "/rest/v1/progress_photos", Object.assign({ session_id: pa.session }, row), min),
      await call(B, "POST", "/rest/v1/progress_photos", Object.assign({ session_id: pb.session }, row), min)
    ];
    check("B can't insert a photo row pointing at A's path", ins.every(refused), ins.map(describe).join("; "));
    r = await rpc(B, "save_progress_photo", saveArgs(daysAgo(2), "side", pa.full, pa.thumb));
    check("B can't save_progress_photo with A's path", refused(r), describe(r));
    r = await call(B, "GET", `/rest/v1/progress_photos?select=id&user_id=eq.${A.id}`);
    check("B can't read A's photo rows", emptyOrRefused(r), describe(r));

    const anonArgs = {
      save_progress_photo: saveArgs(daysAgo(3), "back", pa.full, pa.thumb),
      photo_usage: {},
      delete_progress_photos: { p_session: pa.session, p_angle: null }
    };
    for (const name of ["save_progress_photo", "photo_usage", "delete_progress_photos"]) {
      r = await rpc("anon", name, anonArgs[name]);
      const unknown = r.status === 404 && r.code === "PGRST202";
      check(`no token can't execute ${name}`, !unknown && anonDenied(r), unknown ? "unknown function: the probe is out of date" : describe(r));
    }

    // revoke B: first prove B can read its own photo (so the checks after the revoke mean something)
    r = await call(B, "GET", `/rest/v1/progress_photos?select=id&user_id=eq.${B.id}`);
    check("B reads its own photo row before the revoke (control)", r.ok && Array.isArray(r.json) && r.json.length === 1, describe(r));
    r = await rpc("service", "member_revoke", { p_email: B.email });
    if (!r.ok) throw new SetupFail(`member_revoke for B failed (${describe(r)})`);
    print(`member_revoke(B): ${r.json}`);
    await signIn(B);
    r = await call(B, "GET", `/rest/v1/progress_photos?select=id&user_id=eq.${B.id}`);
    check("revoked B can't read its own photo rows", emptyOrRefused(r), describe(r));
    r = await call(B, "GET", `/rest/v1/progress_photo_sessions?select=id&user_id=eq.${B.id}`);
    check("revoked B can't read its own photo dates", emptyOrRefused(r), describe(r));
    r = await call(B, "GET", `/rest/v1/photo_consents?select=user_id&user_id=eq.${B.id}`);
    check("revoked B can't read its own photo consent", emptyOrRefused(r), describe(r));
    r = await call(B, "POST", `/storage/v1/object/list/${BUCKET}`, { prefix: B.id + "/", limit: 100, offset: 0 });
    check("revoked B can't list its own files", emptyOrRefused(r), describe(r));
    r = await call(B, "GET", `/storage/v1/object/authenticated/${BUCKET}/${enc(pb.full)}`);
    check("revoked B can't download its own file", refused(r), String(r.status));
  }

  // ---------- --delete-check ----------
  async function deleteCheck() {
    const [C] = await setUp(["c"]);
    await savePhoto(C, daysAgo(1), "front");
    await savePhoto(C, daysAgo(2), "front");
    const before = (await listFiles(C.id)).length;
    if (before !== 4) throw new SetupFail(`C should have 4 files before the delete, has ${before}`);
    print("setup: C is invited, signed in, has consented and has 2 photos (4 files)");

    const h = { Authorization: "Bearer " + C.token, Accept: "application/json" };
    if (BYPASS) h["x-vercel-protection-bypass"] = BYPASS;
    const d = await send(preview + "/api/account/delete", { method: "POST", headers: h });
    const html = /text\/html/i.test(d.ctype) || /^\s*</.test(d.text || "");
    if (html || d.json === null || typeof d.json !== "object") {
      check("the preview's /api/account/delete answered JSON", false,
        `${d.status}, ${html ? "an HTML page" : "not JSON"}: Vercel Deployment Protection is probably on for this preview; set VERCEL_BYPASS to its Protection Bypass for Automation secret`);
      return;
    }
    check("the preview deleted the account", d.status === 200 && d.json.deleted === true, `${d.status}${d.json.error ? " " + d.json.error : ""}, removed ${d.json.removed}`);
    const left = (await listFiles(C.id)).length;
    check("removed 4 files", left === 0 && d.json.removed === 4, `answer said ${d.json.removed}, ${left} left`);
    const rows = [];
    for (const t of ACCOUNT_TABLES) {
      const r = await call("service", "GET", `/rest/v1/${t}?select=user_id&user_id=eq.${C.id}`);
      if (r.status === 404 && r.code === "PGRST205") continue;                      // table not in this project
      rows.push({ t, ok: r.ok && Array.isArray(r.json) && r.json.length === 0, d: describe(r) });
    }
    check("no rows for C", rows.length > 0 && rows.every((x) => x.ok), rows.map((x) => `${x.t} ${x.d}`).join("; "));
    const u = await call("service", "GET", `/auth/v1/admin/users/${C.id}`);
    check("auth user gone", u.status === 404, String(u.status));
  }

  // ---------- run, then always clean up ----------
  let stopped = false;
  try {
    const settings = await call("anon", "GET", "/auth/v1/settings");
    if (!settings.ok || !settings.json || typeof settings.json !== "object") { print(`probe not run: could not read the project's Auth settings (${describe(settings)})`); return 2; }
    if (!settings.json.external || settings.json.external.email !== true) {
      print("FAIL the Email provider is off in this project (Authentication > Sign In / Providers > Email); turn it on and run the probe again");
      return 1;
    }
    try {
      if (opts.deleteCheck) await deleteCheck(); else await probe();
    } catch (e) {
      stopped = true;
      print(`FAIL ${e instanceof SetupFail ? "setup: " : "probe stopped: "}${e && e.message}`);
    }
    print(stopped ? `the probe stopped early: ${passed} PASS and ${failed} FAIL before it stopped`
      : failed ? `${failed} of ${passed + failed} checks FAILED` : `all ${passed} checks PASS`);
  } catch (e) {
    stopped = true;
    print(`FAIL probe stopped: ${e && e.message}`);
  } finally {
    if (created.length) {
      const bad = [];
      for (const a of created) {
        try { await removeFiles(a.id); } catch { bad.push(a.id); }
      }
      for (const a of created) {
        try {
          const r = await call("service", "DELETE", `/auth/v1/admin/users/${a.id}`);
          if (!r.ok && r.status !== 404) throw new Error(describe(r));
        } catch { if (!bad.includes(a.id)) bad.push(a.id); }
      }
      print(bad.length ? `CLEANUP FAILED: ${bad.join(", ")}` : "cleaned up");
      if (bad.length) return 1;
    }
  }
  return stopped || failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2), process.env).then((code) => process.exit(code), (e) => { console.log("probe failed: " + (e && e.message)); process.exit(2); });
}

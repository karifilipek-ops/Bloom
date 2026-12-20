// Unit tests (node, no browser) for the progress photos error copy: window.BMPhotos.userMessage(err, ctx) in
// assets/js/photos.js, on top of the shared classifier window.BMErrors (assets/js/sb-errors.js).
// photos.js is run in a small window stub with no #photos element: it exports the mapper and stops.
//   node tests/photos-unit.test.mjs
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };

function load(online = true) {
  const window = { navigator: { onLine: online } };
  const ctx = vm.createContext({ window, document: { getElementById: () => null }, console });
  vm.runInContext(readFileSync(path.join(ROOT, "assets/js/sb-errors.js"), "utf8"), ctx);
  vm.runInContext(readFileSync(path.join(ROOT, "assets/js/photos.js"), "utf8"), ctx);
  return window;
}
const w = load(), M = w.BMPhotos.userMessage, K = w.BMErrors.kind;
const pg = (status, code, message, hint) => ({ status, code, message, hint: hint || null, details: null });
const LIMITS = { sessions: 1100, files: 10000, bytes: 5368709120 };

console.log("1. The shared classifier (BMErrors.kind), in contract order");
ok(K(pg(400, "P0001", "consent_required", "consent_required")) === "consent", "consent_required (hint) -> consent");
ok(K({ message: "consent_required", status: 403 }) === "consent", "consent_required in the message wins over a 403 -> consent");
ok(load(false).BMErrors.kind(pg(500, "XX000", "x")) === "offline", "navigator.onLine false -> offline, whatever the error");
ok(K({ name: "TypeError", message: "Failed to fetch" }) === "offline", "a fetch TypeError with no status -> offline");
ok(K({ message: "TypeError: Failed to fetch", status: 0, code: "" }) === "offline", "supabase-js's wrapped fetch failure (status 0) -> offline");
ok(K(pg(401, "PGRST301", "JWT expired")) === "auth" && K(pg(403, "42501", "x")) === "auth" && K(pg(400, "42501", "x")) === "auth" && K({ statusCode: "403", message: "x" }) === "auth", "401, 403, 42501 and PGRST301 -> auth");
ok(K(pg(400, "P0001", "x", "photo_exists")) === "hint" && K(pg(400, "P0001", "x", "photo_session_limit")) === "hint", "known hints -> hint");
ok(K(pg(400, "54000", "too big")) === "limit" && K({ status: 429 }) === "limit", "54000 and 429 -> limit");
ok(K(pg(400, "23514", "check")) === "validation" && K({ status: 413 }) === "validation", "23514 and other 4xx -> validation");
ok(K(pg(500, "XX000", "boom")) === "network" && K({ name: "AbortError", message: "aborted" }) === "network", "anything else -> network");
ok(w.BMErrors.withStatus({ error: { message: "m" }, status: 409 }).status === 409, "withStatus attaches the HTTP status to the error");

console.log("2. userMessage: every failure class has its own copy");
const C = w.BMPhotos.COPY;
ok(load(false).BMPhotos.userMessage(pg(500, "XX000", "x")) === "You’re offline. Check your connection and retry.", "offline: 'You’re offline. Check your connection and retry.'");
ok(M({ name: "TypeError", message: "Failed to fetch" }) === C.offline, "a fetch that never got an answer: the offline copy");
const consent = M(pg(400, "P0001", "consent_required", "consent_required"));
ok(consent && typeof consent === "object" && consent.action === "consent", "consent_required: no copy, the 'open the consent sheet' action");
ok(M(pg(400, "P0001", "A photo for this date and angle is already saved", "photo_exists"), { angle: "front", date: "2026-12-03" }) === "A front photo for Dec 3 is already saved (maybe from another device). Tick Replace to swap it.",
  "photo_exists: 'A front photo for Dec 3 is already saved (maybe from another device). Tick Replace to swap it.'");
ok(M(pg(400, "P0001", "x", "photo_exists"), { angle: "Back", date: "2026-01-20" }) === "A back photo for Jan 20 is already saved (maybe from another device). Tick Replace to swap it.", "photo_exists names the angle (lower case) and date it was for");
const camExists = M(pg(400, "P0001", "x", "photo_exists"), { angle: "Front", date: "2026-12-03", camera: true });
ok(camExists === "A front photo for Dec 3 is already saved (maybe from another device). Tap Save again to replace it." && !/Tick Replace/.test(camExists),
  "photo_exists from the camera (no Replace box): 'A front photo for Dec 3 is already saved (maybe from another device). Tap Save again to replace it.'");
ok(M(pg(400, "P0001", "x", "photo_exists"), { angle: "front", date: "2026-12-03", camera: false }) === C.exists("front", "Dec 3"), "photo_exists with camera false keeps the upload sheet's 'Tick Replace' copy");
ok(M({ status: 413, message: "Payload too large", storage: true }) === "This photo is too large to save.", "413: 'This photo is too large to save.'");
ok(M({ status: 400, statusCode: "413", message: "The object exceeded the maximum allowed size", storage: true }) === C.tooLarge, "Storage's 'exceeded the maximum allowed size' (any status): too large");
ok(M(pg(400, "P0001", "Photo date limit reached", "photo_session_limit")) === "You’ve reached the limit of 1,100 photo dates. Delete some older dates to add new ones.", "photo_session_limit: the date-limit copy with 1,100");
ok(M(pg(400, "P0001", "x", "photo_session_limit"), { usage: { limits: { sessions: 3 } } }) === "You’ve reached the limit of 3 photo dates. Delete some older dates to add new ones.", "photo_session_limit names the database's own limit when it's known");
ok(M(pg(400, "P0001", "x", "photo_storage_limit")) === "Your photo storage is full. Delete some photos to add new ones.", "photo_storage_limit: 'Your photo storage is full...'");
ok(M(pg(400, "P0001", "That date is in the future", "photo_future_date")) === "Pick a date up to today.", "photo_future_date: 'Pick a date up to today.'");
ok(M({ timeout: true, message: "timeout" }) === "This is taking too long. Check your connection and retry.", "timeout: 'This is taking too long. Check your connection and retry.'");
ok(M(pg(500, "XX000", "Simulated failure")) === "Couldn’t save this photo. Try again.", "anything else: 'Couldn’t save this photo. Try again.'");
ok(M({ userMsg: C.prepare }) === "This photo couldn’t be prepared on this device. Close other apps and try again, or use a smaller photo.", "an encode failure keeps its own copy (canvas memory)");

console.log("3. userMessage: a refusal by the row rules (401, 403, 42501, row-level security)");
const rlsStorage = { status: 403, statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy", storage: true };
const inv = M(pg(403, "42501", 'new row violates row-level security policy for table "progress_photo_sessions"'), { member: false });
ok(inv && inv.action === "invite", "not a member (member_me says so): the invite screen action, no copy");
ok(M(rlsStorage, { member: true, storage: true, usage: { sessions: 2, files: 10000, bytes: 10, limits: LIMITS } }) === C.storageFull, "still a member, a Storage upload, photo_usage at the file limit: 'Your photo storage is full...'");
ok(M(rlsStorage, { member: true, storage: true, usage: { sessions: 2, files: 10, bytes: 5368709120, limits: LIMITS } }) === C.storageFull, "still a member, a Storage upload, photo_usage at the byte limit: storage full");
ok(M(rlsStorage, { member: true, storage: true, usage: { sessions: 2, files: 9999, bytes: 10, limits: LIMITS } }) === "Your account can’t save photos right now. Try again later.", "still a member, photo_usage under the limits: 'Your account can’t save photos right now. Try again later.'");
ok(M(pg(403, "42501", "x"), { member: true, usage: { files: 10000, bytes: 0, limits: LIMITS } }) === C.account, "a refusal of the save call itself (not Storage) is never called 'storage full'");
ok(M({ status: 401, message: "JWT expired" }, {}) === C.account, "membership not known (member_me failed): the account copy, not the invite screen");
ok(M({ status: 400, statusCode: "403", message: "new row violates row-level security policy", storage: true }, { member: true, storage: true, usage: { files: 1, bytes: 1, limits: LIMITS } }) === C.account, "Storage's 400 carrying statusCode 403 is treated as the same refusal");

console.log("4. 'Check your connection' only for offline and timeout");
const all = [pg(400, "P0001", "x", "photo_exists"), { status: 413, storage: true }, pg(400, "P0001", "x", "photo_session_limit"), pg(400, "P0001", "x", "photo_storage_limit"),
  pg(400, "P0001", "x", "photo_future_date"), rlsStorage, pg(403, "42501", "x"), pg(500, "XX000", "x"), { message: "weird" }];
const said = all.map((e) => M(e, { angle: "front", date: "2026-12-03", member: true, storage: !!e.storage, usage: { files: 0, bytes: 0, limits: LIMITS } }));
ok(said.every((s) => typeof s === "string" && !/Check your connection/.test(s)), "none of the other classes says 'Check your connection'");
ok(said.every((s) => !/row-level|violates|XX000|P0001|Simulated|weird/i.test(s)), "no copy repeats raw server text");
ok(new Set(said.slice(0, 6)).size === 6, "photo exists, too large, date limit, storage full, future date and the account refusal are six different messages");

console.log("5. The upload never goes through the shared client's fetch");
const src = readFileSync(path.join(ROOT, "assets/js/photos.js"), "utf8");
ok(!/global\s*:\s*\{\s*fetch/.test(src) && !/window\.fetch\s*=/.test(src) && !/createClient\(/.test(src), "photos.js never wraps or replaces fetch, and makes no client of its own");
ok(/\.abortSignal\(t\.ctrl\.signal\)/.test(src) && /signal:\s*t\.ctrl\.signal/.test(src), "the save call and the Storage uploads use the attempt's own AbortController");

console.log("6. One version and age source (F10, C29, C33): photos.js reads window.BMLegal and defines neither");
const legal = readFileSync(path.join(ROOT, "assets/js/legal.js"), "utf8");
const version = /POLICY_VERSION:\s*"([^"]+)"/.exec(legal)[1], minAge = /PHOTOS_MIN_AGE:\s*(\d+)/.exec(legal)[1];
const code = src.replace(/^\s*\/\/.*$/gm, "");
ok(!/CONSENT_VERSION/.test(src) && !/\b(?:var|let|const)\s+\w*(?:VERSION|MIN_AGE)\b/.test(code) && !/\b(?:POLICY_VERSION|PHOTOS_MIN_AGE)\s*[:=](?!=)/.test(code),
  "photos.js defines no CONSENT_VERSION or other version or age constant");
ok(!code.includes(JSON.stringify(version)) && !code.includes("'" + version + "'") && !new RegExp("I['’]m " + minAge + "\\b").test(code) && !new RegExp("\\b" + minAge + " or older").test(code),
  "photos.js never spells out the policy version (" + version + ") or the photo age (" + minAge + ")");
ok(/BMLegal/.test(code) && /\.POLICY_VERSION\b/.test(code) && /\.PHOTOS_MIN_AGE\b/.test(code), "it reads BMLegal.POLICY_VERSION and BMLegal.PHOTOS_MIN_AGE");
const html = readFileSync(path.join(ROOT, "progress-photos/index.html"), "utf8");
const at = (f) => html.indexOf('<script src="/assets/js/' + f + '"');
ok(at("legal.js") >= 0 && at("legal.js") < at("photos.js"), "progress-photos/index.html loads legal.js before photos.js");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

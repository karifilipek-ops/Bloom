// tests/fake-supabase.js, the photo and body stand-in: what it adds to the shared PostgREST fake (paging itself is
// checked by tests/fake-supabase.max-rows.test.js). Members mode and member_me, the consent gate and the consent
// tables, side-aware measurement keys, Storage list paging, fresh signing tokens, failNext keys and shapes, delay
// modes (with an abandoned request), photo_usage sequences, the photo rpc rules and the site's two photo endpoints.
// No browser, no network: requests go straight to handle(), or through install() with a stand-in browser context.
const F = require("./fake-supabase");

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const HOST = "https://stg.supabase.co", SITE = "http://localhost:8765";
const U = "11111111-2222-3333-4444-555555555555", B = "99999999-0000-0000-0000-000000000009";
const day = (plus) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + plus); return d.toISOString().slice(0, 10); };
const jpeg = (n) => ({ type: "image/jpeg", body: Buffer.alloc(n || 10, 1) });
// one request; body: an object (sent as JSON), a Buffer, or null
async function req(db, method, path, o = {}) {
  const uid = o.uid || U;
  const headers = Object.assign({ "content-type": "application/json", authorization: "Bearer " + F.session(uid).access_token }, o.headers || {});
  if (o.noAuth) delete headers.authorization;
  const body = o.body == null ? null : Buffer.isBuffer(o.body) ? o.body : JSON.stringify(o.body);
  const out = await F.handle(db, uid, { method, url: (o.site ? SITE : HOST) + path, headers, body });
  const h = {}; Object.keys(out.headers || {}).forEach((k) => { h[k.toLowerCase()] = out.headers[k]; });
  let j; try { j = out.body && !Buffer.isBuffer(out.body) ? JSON.parse(out.body) : undefined; } catch (e) { j = undefined; }
  return { status: out.status, json: j, header: (k) => h[k] };
}
const svc = () => ({ noAuth: true, headers: { apikey: "sb_secret_test_fake" } });   // the service role (the secret key)
const rpc = (db, name, args, o) => req(db, "POST", "/rest/v1/rpc/" + name, Object.assign({ body: args || {} }, o));
const upload = (db, path, n, o) => req(db, "POST", "/storage/v1/object/progress-photos/" + path, Object.assign({ body: Buffer.alloc(n || 10, 2), headers: { "content-type": "image/jpeg" } }, o));
const save = (db, date, angle, o = {}) => rpc(db, "save_progress_photo", Object.assign({ p_taken_on: date, p_angle: angle, p_path: U + "/" + date + "_" + angle + (o.v || "") + ".jpg",
  p_thumb_path: U + "/" + date + "_" + angle + (o.v || "") + "_t.jpg", p_width: 450, p_height: 600, p_source: "upload", p_captured_at: null }, o.args || {}), o);
const token = (signedURL) => Number(new URL(signedURL, HOST).searchParams.get("token"));

// a browser context stand-in for install(): records routes; a route's fulfill can be made to fail like an abort
function fakeContext() {
  const routes = [];
  return { routes, route: async (pattern, fn) => { routes.push([pattern, fn]); },
    async send(url, method, body, headers, opts = {}) {
      // a RegExp, a "<host>/**" prefix, or a Playwright "**/<path>" glob (any origin, that path)
      const hit = routes.find(([pat]) => (pat instanceof RegExp ? pat.test(url) : pat.startsWith("**/") ? new URL(url).pathname === pat.slice(2) : url.startsWith(pat.replace(/\/\*\*$/, ""))));
      if (!hit) return { routed: false };
      let fulfilled = null;
      const route = { request: () => ({ method: () => method, url: () => url, headers: () => headers || {}, postDataBuffer: () => (body == null ? null : Buffer.from(body)), postData: () => (body == null ? null : String(body)) }),
        fulfill: async (res) => { if (opts.aborted) throw new Error("Route.fulfill: Request was aborted"); fulfilled = res; } };
      await hit[1](route);
      return { routed: true, fulfilled };
    } };
}

async function measurements() {
  console.log("measurements: paging through the stand-in, side-aware keys");
  const rows = []; for (let i = 0; i < 1500; i++) rows.push({ id: "m" + String(i).padStart(4, "0"), user_id: U, kind: "waist", side: null, measured_on: day(-1500 + Math.floor(i / 3)), value: 30, unit: "in", method: "navel" });
  let db = F.makeDb({ tables: { body_measurements: rows.map((r) => Object.assign({}, r)) } });
  let r = await req(db, "GET", "/rest/v1/body_measurements?select=*");
  ok(r.json.length === 1000 && r.header("content-range") === "0-999/*", "a read of 1,500 measurements without a range returns 1,000 (maxRows default 1000)");
  db = F.makeDb({ maxRows: 500, tables: { body_measurements: rows.map((r) => Object.assign({}, r)) } });
  r = await req(db, "GET", "/rest/v1/body_measurements?select=*");
  ok(r.json.length === 500, "with maxRows 500 the same read returns 500");
  db = F.makeDb({ tables: { body_measurements: rows.map((r) => Object.assign({}, r)) } });
  r = await req(db, "GET", "/rest/v1/body_measurements?select=*&order=measured_on.asc,id.asc", { headers: { range: "1000-1499", "range-unit": "items" } });
  ok(r.json.length === 500 && r.header("content-range") === "1000-1499/*", "Range 1000-1499 returns 500 rows with content-range 1000-1499/*");
  const X = rows[700].measured_on, Y = rows[700].id;
  r = await req(db, "GET", "/rest/v1/body_measurements?select=id&order=measured_on.asc,id.asc&limit=1000&or=" + encodeURIComponent("(measured_on.gt." + X + ",and(measured_on.eq." + X + ",id.gt." + Y + "))"));
  ok(r.json.length === 799 && r.json[0].id === rows[701].id && r.json[798].id === rows[1499].id, "an or=(measured_on.gt.X,and(measured_on.eq.X,id.gt.Y)) cursor returns exactly the rows after (X, Y) (" + r.json.length + ")");

  db = F.makeDb();
  const up = (row) => req(db, "POST", "/rest/v1/body_measurements?on_conflict=user_id,kind,side,measured_on", { headers: { prefer: "resolution=merge-duplicates,return=representation" }, body: [row] });
  await up({ kind: "arm", side: "left", measured_on: day(0), value: 14, unit: "in", method: "mid_relaxed" });
  r = await up({ kind: "arm", side: "right", measured_on: day(0), value: 14.5, unit: "in", method: "mid_relaxed" });
  ok(r.status === 201 && db.tables.body_measurements.length === 2, "an upsert on (user_id, kind, side, measured_on) keeps the left and right readings of one day");
  r = await up({ kind: "arm", side: "right", measured_on: day(0), value: 15, unit: "in", method: "mid_relaxed" });
  ok(db.tables.body_measurements.length === 2 && db.tables.body_measurements.find((x) => x.side === "right").value === 15, "the same side again updates its reading");
  await up({ kind: "waist", side: null, measured_on: day(0), value: 30, unit: "in", method: "navel" });
  r = await up({ kind: "waist", side: null, measured_on: day(0), value: 31, unit: "in", method: "navel" });
  ok(db.tables.body_measurements.filter((x) => x.kind === "waist").length === 1 && db.tables.body_measurements.find((x) => x.kind === "waist").value === 31, "a null side is one value (nulls not distinct): the second waist reading of the day updates the first");
  r = await req(db, "POST", "/rest/v1/body_measurements", { body: [{ kind: "waist", side: null, measured_on: day(0), value: 32, unit: "in", method: "navel" }] });
  ok(r.status === 409 && r.json.code === "23505", "a plain insert of a second null-side waist reading that day is 409 23505");
  r = await req(db, "POST", "/rest/v1/body_measurements", { body: [{ kind: "arm", side: "left", measured_on: day(-1), value: 14, unit: "in" }, { kind: "arm", side: "right", measured_on: day(-1), value: 14.5, unit: "in" }] });
  ok(r.status === 201 && db.tables.body_measurements.filter((x) => x.measured_on === day(-1)).length === 2, "a plain insert of a left and a right reading of one kind and day stores both (side is part of the key)");
  const n0 = db.tables.body_measurements.length;
  r = await req(db, "POST", "/rest/v1/body_measurements?on_conflict=user_id,kind,measured_on", { headers: { prefer: "resolution=merge-duplicates" }, body: [{ kind: "arm", side: "left", measured_on: day(0), value: 9, unit: "in" }] });
  ok(r.status === 400 && r.json.code === "42P10" && db.tables.body_measurements.length === n0 && db.tables.body_measurements.find((x) => x.side === "left" && x.measured_on === day(0)).value === 14,
    "an upsert whose on_conflict names no unique key (user_id,kind,measured_on: side left out) answers 400 42P10 like Postgres, and writes nothing");
  r = await req(db, "POST", "/rest/v1/body_measurements?on_conflict=measured_on,side,kind,user_id", { headers: { prefer: "resolution=merge-duplicates" }, body: [{ kind: "arm", side: "left", measured_on: day(0), value: 14.2, unit: "in" }] });
  ok(r.status === 201 && db.tables.body_measurements.find((x) => x.side === "left" && x.measured_on === day(0)).value === 14.2, "the key's columns in another order still name it");

  // the photo tables' keys, as the migration declares them: progress_photos (session_id, angle); progress_photo_sessions
  // (user_id, taken_on) and (id, user_id)
  db = F.makeDb();
  const merge = { prefer: "resolution=merge-duplicates" };
  r = await req(db, "POST", "/rest/v1/progress_photos?on_conflict=session_id,angle", { headers: merge, body: [{ session_id: "s1", angle: "front", path: U + "/a.jpg" }] });
  const r2 = await req(db, "POST", "/rest/v1/progress_photos?on_conflict=session_id,angle", { headers: merge, body: [{ session_id: "s1", angle: "front", path: U + "/b.jpg" }] });
  ok(r.status === 201 && r2.status === 201 && db.tables.progress_photos.length === 1 && db.tables.progress_photos[0].path === U + "/b.jpg", "progress_photos: an upsert on (session_id, angle), its real key, updates the one photo of that date and angle");
  r = await req(db, "POST", "/rest/v1/progress_photos?on_conflict=user_id,session_id,angle", { headers: merge, body: [{ session_id: "s1", angle: "front", path: U + "/c.jpg" }] });
  ok(r.status === 400 && r.json.code === "42P10" && db.tables.progress_photos[0].path === U + "/b.jpg", "progress_photos: (user_id, session_id, angle) is not one of its keys: 42P10, nothing written");
  r = await req(db, "POST", "/rest/v1/progress_photos", { uid: B, body: [{ user_id: B, session_id: "s1", angle: "front", path: B + "/d.jpg" }] });
  ok(r.status === 409 && r.json.code === "23505" && db.tables.progress_photos.length === 1, "progress_photos: a second row for the same session and angle is 409 23505 whoever inserts it (the key has no user_id)");
  db = F.makeDb({ tables: { progress_photo_sessions: [{ id: "s1", user_id: U, taken_on: day(-3) }] } });
  r = await req(db, "POST", "/rest/v1/progress_photo_sessions?on_conflict=id,user_id", { headers: merge, body: [{ id: "s1", taken_on: day(-2) }] });
  ok(r.status === 201 && db.tables.progress_photo_sessions.length === 1 && db.tables.progress_photo_sessions[0].taken_on === day(-2), "progress_photo_sessions: (id, user_id) is a key, so an upsert on it updates the date");
  r = await req(db, "POST", "/rest/v1/progress_photo_sessions", { body: [{ taken_on: day(-2) }] });
  ok(r.status === 409 && r.json.code === "23505", "progress_photo_sessions: a second date row for the same day is 409 (user_id, taken_on)");
  r = await req(db, "POST", "/rest/v1/progress_photo_sessions?on_conflict=taken_on", { headers: merge, body: [{ taken_on: day(-1) }] });
  ok(r.status === 400 && r.json.code === "42P10", "progress_photo_sessions: taken_on alone is not a key: 42P10");
  // PostgREST adds ON CONFLICT only with a resolution preference; without one on_conflict is ignored
  db = F.makeDb();
  r = await req(db, "POST", "/rest/v1/weight_log?on_conflict=note", { headers: { prefer: "return=representation" }, body: [{ logged_on: day(0), weight: 180, unit: "lb" }] });
  ok(r.status === 201 && db.tables.weight_log.length === 1, "without a Prefer resolution, on_conflict naming no key is ignored (a plain insert), as in PostgREST");
  r = await req(db, "POST", "/rest/v1/weight_log?on_conflict=" + encodeURIComponent("user_id, logged_on"), { headers: merge, body: [{ logged_on: day(0), weight: 181, unit: "lb" }] });
  ok(r.status === 201 && db.tables.weight_log.length === 1 && +db.tables.weight_log[0].weight === 181, "spaces around on_conflict names are ignored, as PostgREST strips them");

  db = F.makeDb({ tables: { weight_log: [{ id: "w1", user_id: U, logged_on: day(-1), weight: 180 }, { id: "w2", user_id: B, logged_on: day(-1), weight: 170 }] } });
  r = await req(db, "GET", "/rest/v1/weight_log?select=id");
  const theirs = await req(db, "GET", "/rest/v1/weight_log?select=id&user_id=eq." + B);
  ok(r.json.map((x) => x.id).join() === "w1" && theirs.json.length === 0, "a read returns only the caller's own rows, even when it filters on another account (RLS)");
}

async function consents() {
  console.log("consent tables and the consent gate");
  let db = F.makeDb();
  ok(Array.isArray(db.tables.photo_consents) && Array.isArray(db.tables.health_consents), "makeDb() has photo_consents and health_consents");
  const up = (t, v) => req(db, "POST", "/rest/v1/" + t + "?on_conflict=user_id", { headers: { prefer: "resolution=merge-duplicates" }, body: { user_id: U, version: v, consented_at: new Date().toISOString() } });
  await up("photo_consents", "a"); let r = await up("photo_consents", "b");
  ok(r.status === 201 && db.tables.photo_consents.length === 1 && db.tables.photo_consents[0].version === "b", "two upserts of photo_consents (versions a, then b) leave one row, version b");
  await up("health_consents", "a"); await up("health_consents", "b");
  ok(db.tables.health_consents.length === 1 && db.tables.health_consents[0].version === "b", "health_consents is unique on user_id too");
  r = await req(db, "POST", "/rest/v1/photo_consents", { body: { user_id: U, version: "c" } });
  ok(r.status === 409, "a plain second photo_consents insert for the same account is 409");
  r = await req(db, "POST", "/rest/v1/health_consents", { body: { user_id: U, version: "c" } });
  ok(r.status === 409 && db.tables.health_consents.length === 1, "a plain second health_consents insert for the same account is 409");
  r = await req(db, "POST", "/rest/v1/photo_consents?on_conflict=version", { headers: { prefer: "resolution=merge-duplicates" }, body: { user_id: U, version: "d" } });
  ok(r.status === 400 && r.json.code === "42P10" && db.tables.photo_consents.length === 1 && db.tables.photo_consents[0].version === "b", "a consent upsert on a column that isn't its key answers 42P10 and changes nothing");
  db = F.makeDb({ tables: { saved_results: [{ id: "s1", user_id: U, client_id: "c1", calculator: "tdee" }] } });
  r = await req(db, "POST", "/rest/v1/saved_results", { body: [{ client_id: "c1", calculator: "tdee" }] });
  ok(r.status === 409 && db.tables.saved_results.length === 1, "saved_results is unique on (user_id, client_id), like its table");
  db = F.makeDb();

  db = F.makeDb();
  const legalV = /POLICY_VERSION:\s*"([^"]+)"/.exec(require("fs").readFileSync(require("path").join(__dirname, "../assets/js/legal.js"), "utf8"))[1];
  r = await req(db, "GET", "/rest/v1/photo_consents?select=version&user_id=eq." + U);
  const rh = await req(db, "GET", "/rest/v1/health_consents?select=version&user_id=eq." + U);
  ok(r.status === 200 && r.json.length === 1 && r.json[0].version === legalV && rh.json.length === 1 && rh.json[0].version === legalV && !db.tables.photo_consents.length && !db.tables.health_consents.length,
    "consent given (the default): each consent table reads one row with BMLegal.POLICY_VERSION, and nothing is stored");
  db = F.makeDb({ consent: false });
  r = await req(db, "GET", "/rest/v1/photo_consents?select=version&user_id=eq." + U);
  ok(r.status === 200 && r.json.length === 0, "consent:false: an account without a consent row reads none");
  r = await save(db, day(0), "front");
  ok(r.status === 400 && r.json.code === "P0001" && r.json.message === "consent_required" && r.json.hint === "consent_required" && !db.tables.progress_photo_sessions.length, "consent:false: save_progress_photo answers P0001 consent_required with no consent rows, and saves nothing");
  r = await req(db, "POST", "/rest/v1/body_measurements", { body: [{ kind: "waist", side: null, measured_on: day(0), value: 30, unit: "in" }] });
  ok(r.status === 400 && r.json.hint === "consent_required" && !db.tables.body_measurements.length, "consent:false: a measurement insert without health consent is refused");
  r = await req(db, "POST", "/rest/v1/weight_log", { body: [{ logged_on: day(0), weight: 180, unit: "lb" }] });
  ok(r.status === 400 && r.json.message === "consent_required", "consent:false: a weigh-in insert without health consent is refused");
  r = await req(db, "GET", "/rest/v1/weight_log?select=*");
  ok(r.status === 200, "consent:false: reads are not gated");
  r = await req(db, "POST", "/rest/v1/profiles", { body: { display_name: "Tony", character: { id: "kiki" } } });
  ok(r.status === 201, "consent:false: a profiles insert with only a name and character passes");
  r = await req(db, "PATCH", "/rest/v1/profiles?user_id=eq." + U, { body: { weight_goal: 170 } });
  const r4 = await req(db, "POST", "/rest/v1/profiles?on_conflict=user_id", { headers: { prefer: "resolution=merge-duplicates" }, body: { goal_range_low: 165, goal_range_high: 175 } });
  ok(r.status === 400 && r.json.message === "consent_required" && r4.status === 400 && r4.json.hint === "consent_required" && db.tables.profiles[0].weight_goal == null && db.tables.profiles[0].goal_range_low == null,
    "consent:false: a profiles update or upsert that sets a weight-goal column is refused (C9)");
  db.tables.health_consents.push({ user_id: U, version: "v1" });
  r = await req(db, "POST", "/rest/v1/body_measurements", { body: [{ kind: "waist", side: null, measured_on: day(0), value: 30, unit: "in" }] });
  ok(r.status === 201, "with a health_consents row the measurement insert goes through");
  r = await req(db, "PATCH", "/rest/v1/profiles?user_id=eq." + U, { body: { weight_goal: 170 } });
  ok(r.status === 204 && db.tables.profiles[0].weight_goal === 170, "with a health_consents row the weight goal saves");
  r = await save(db, day(0), "front");
  ok(r.status === 400 && r.json.message === "consent_required", "a photo still needs the photo_consents row too");
  r = await req(db, "POST", "/rest/v1/progress_photo_sessions", { body: [{ taken_on: day(0) }] });
  ok(r.status === 400 && r.json.message === "consent_required", "so does a direct progress_photo_sessions insert");
  db.tables.photo_consents.push({ user_id: U, version: "v1" });
  r = await save(db, day(0), "front");
  ok(r.status === 200 && db.tables.progress_photos.length === 1, "with both consent rows save_progress_photo succeeds");

  db = F.makeDb({ consent: false, tables: { saved_results: [{ id: "s1", user_id: U, client_id: "c1", calculator: "tdee" }] } });
  r = await req(db, "POST", "/rest/v1/saved_results?on_conflict=user_id,client_id", { headers: { prefer: "resolution=ignore-duplicates" }, body: [{ client_id: "c1", calculator: "tdee" }] });
  ok(r.status === 201, "consent:false: re-sending an already stored saved result (same client_id) passes, like the trigger's retry rule");
  r = await req(db, "POST", "/rest/v1/saved_results", { body: [{ client_id: "c2", calculator: "tdee" }] });
  ok(r.status === 400 && r.json.message === "consent_required", "consent:false: a new saved result is refused");
  db = F.makeDb();
  r = await req(db, "POST", "/rest/v1/weight_log", { body: [{ logged_on: day(0), weight: 180, unit: "lb" }] });
  ok(r.status === 201, "by default consent is given and nothing is checked");

  // membership answers before consent, as in the database (the consent trigger steps aside for a non-member on a
  // members-only table, so row-level security refuses): with or without consent rows, never consent_required
  for (const rows of [false, true]) {
    db = F.makeDb({ member: false, consent: false });
    if (rows) { db.tables.health_consents.push({ user_id: U, version: "v1" }); db.tables.photo_consents.push({ user_id: U, version: "v1" }); }
    const label = rows ? "with consent rows" : "without consent rows";
    const answers = [];
    answers.push(await save(db, day(0), "front"));
    answers.push(await req(db, "POST", "/rest/v1/progress_photo_sessions", { body: [{ taken_on: day(0) }] }));
    answers.push(await req(db, "POST", "/rest/v1/weight_log", { body: [{ logged_on: day(0), weight: 180, unit: "lb" }] }));
    answers.push(await req(db, "POST", "/rest/v1/saved_results", { body: [{ client_id: "c9", calculator: "tdee" }] }));
    answers.push(await req(db, "POST", "/rest/v1/body_measurements", { body: [{ kind: "waist", side: null, measured_on: day(0), value: 30, unit: "in" }] }));
    answers.push(await req(db, "POST", "/rest/v1/profiles", { body: { display_name: "N", weight_goal: 150, weight_goal_unit: "lb" } }));
    ok(answers.every((a) => a.status === 403 && a.json.code === "42501"), "member:false + consent:false, " + label + ": every health write answers 403 42501 (row-level security), never consent_required");
  }
}

async function members() {
  console.log("members mode and member_me");
  let db = F.makeDb();
  let r = await rpc(db, "member_me");
  ok(r.status === 200 && r.json.member === true && r.json.tester === true, "db.member unset: member_me returns {member: true, tester: true}");
  db = F.makeDb({ member: false });
  r = await rpc(db, "member_me");
  ok(r.json.member === false && r.json.tester === true, "db.member false: member_me returns member false (tester follows db.tester)");
  db.tester = false; r = await rpc(db, "member_me");
  ok(r.json.member === false && r.json.tester === false, "db.tester false: member_me returns tester false");
  db = F.makeDb({ failNext: { "rpc/member_me": 1 } });
  const a = await rpc(db, "member_me"), b = await rpc(db, "member_me");
  ok(a.status === 503 && b.status === 200 && b.json.member === true, "failNext['rpc/member_me'] = 1: the first call answers 503, the second answers normally");
  db = F.makeDb();
  a.x = (await rpc(db, "member_me")).json.member; db.member = false; b.x = (await rpc(db, "member_me")).json.member;
  ok(a.x === true && b.x === false, "flipping db.member between two calls changes the answer");

  db = F.makeDb({ member: false, tables: { weight_log: [{ id: "w1", user_id: U, logged_on: day(-1), weight: 180, unit: "lb" }], progress_photo_sessions: [{ id: "s1", user_id: U, taken_on: day(-1) }],
    progress_photos: [{ id: "p1", user_id: U, session_id: "s1", angle: "front", path: U + "/s1_front.jpg", thumb_path: U + "/s1_front_t.jpg" }] },
    files: { [U + "/s1_front.jpg"]: jpeg(), [U + "/s1_front_t.jpg"]: jpeg() } });
  r = await req(db, "GET", "/rest/v1/weight_log?select=*");
  ok(r.status === 200 && Array.isArray(r.json) && r.json.length === 0, "members mode: a members-only table reads []");
  r = await req(db, "POST", "/rest/v1/weight_log", { body: [{ logged_on: day(0), weight: 181, unit: "lb" }] });
  ok(r.status === 403 && r.json.code === "42501" && db.tables.weight_log.length === 1, "members mode: a write is 403 42501 and nothing is written");
  r = await req(db, "POST", "/rest/v1/weight_log?on_conflict=user_id,logged_on", { headers: { prefer: "resolution=merge-duplicates" }, body: [{ logged_on: day(-1), weight: 181, unit: "lb" }] });
  ok(r.status === 403 && r.json.code === "42501" && db.tables.weight_log[0].weight === 180, "members mode: an upsert onto an existing row is 403 42501 too (the insert's WITH CHECK) and changes nothing");
  // the gate is a restrictive policy FOR ALL: its USING hides the rows from update and delete, which then match none
  r = await req(db, "PATCH", "/rest/v1/progress_photos?id=eq.p1", { headers: { prefer: "return=representation" }, body: { adjust: { x: 1 } } });
  const del = await req(db, "DELETE", "/rest/v1/weight_log?id=eq.w1");
  ok(r.status === 200 && Array.isArray(r.json) && r.json.length === 0 && del.status === 204 && db.tables.progress_photos[0].adjust === undefined && db.tables.weight_log.length === 1,
    "members mode: an update or delete matches no rows and answers without an error (like real RLS), changing nothing");
  r = await req(db, "POST", "/storage/v1/object/list/progress-photos", { body: { prefix: U, limit: 100, offset: 0 } });
  ok(r.status === 200 && r.json.length === 0, "members mode: Storage list returns []");
  r = await upload(db, U + "/new.jpg");
  ok(r.status === 403 && !db.files[U + "/new.jpg"], "members mode: Storage upload is 403");
  r = await req(db, "POST", "/storage/v1/object/sign/progress-photos", { body: { paths: [U + "/s1_front.jpg"], expiresIn: 600 } });
  const r2 = await req(db, "POST", "/storage/v1/object/sign/progress-photos/" + U + "/s1_front.jpg", { body: { expiresIn: 600 } });
  ok(r.status === 200 && r.json[0].signedURL === null && r.json[0].error && r2.status === 400 && /not found/i.test(r2.json.message), "members mode: signing finds no object (batch: signedURL null; single: 400 Object not found)");
  r = await req(db, "DELETE", "/storage/v1/object/progress-photos", { body: { prefixes: [U + "/s1_front.jpg"] } });
  ok(r.status === 200 && Array.isArray(r.json) && r.json.length === 0 && db.files[U + "/s1_front.jpg"], "members mode: Storage delete removes nothing and answers [] (the file stays)");
  r = await rpc(db, "save_progress_photo", { p_taken_on: day(0), p_angle: "front", p_path: U + "/a.jpg", p_thumb_path: U + "/a_t.jpg" });
  ok(r.status === 403 && r.json.code === "42501" && db.tables.progress_photo_sessions.length === 1, "members mode: save_progress_photo (an insert) answers 403 42501 and saves nothing");
  const dp = await rpc(db, "delete_progress_photos", { p_session: "s1" }), wd = await rpc(db, "withdraw_photo_consent");
  ok(dp.status === 200 && dp.json.length === 0 && wd.status === 200 && wd.json.length === 0 && db.tables.progress_photos.length === 1 && db.tables.progress_photo_sessions.length === 1,
    "members mode: delete_progress_photos and withdraw_photo_consent (SECURITY INVOKER) find no rows, answer [] and delete nothing");
  r = await rpc(db, "photo_usage");
  ok(r.status === 200 && r.json.files === 2 && r.json.sessions === 1, "members mode: photo_usage (SECURITY DEFINER, own uid) still answers");
  r = await rpc(db, "delete_my_account");
  ok(r.status === 500 && r.json.code === "55000" && r.json.message === "photos remain" && db.tables.weight_log.length === 1 && !db.deleted,
    "members mode: delete_my_account still answers (SECURITY DEFINER), and while the account's photo files remain it refuses with 'photos remain' (55000, v3) and deletes nothing");
  r = await req(db, "POST", "/storage/v1/object/list/progress-photos", Object.assign({ body: { prefix: U + "/", limit: 1000, offset: 0 } }, svc()));
  ok(r.status === 200 && r.json.map((o) => o.name).sort().join() === "s1_front.jpg,s1_front_t.jpg", "members mode: the service role (the secret key) still lists the account's files");
  r = await req(db, "DELETE", "/storage/v1/object/progress-photos", Object.assign({ body: { prefixes: [U + "/s1_front.jpg", U + "/s1_front_t.jpg"] } }, svc()));
  ok(r.status === 200 && r.json.length === 2 && !Object.keys(db.files).length, "members mode: the service role removes them (it bypasses the members-only rules, like the real secret key)");
  r = await rpc(db, "delete_my_account");
  ok(r.status === 204 && db.tables.weight_log.length === 0 && db.tables.progress_photos.length === 0 && db.deleted === true, "members mode: with the files gone, delete_my_account clears the account's rows (204) and the account is gone");
}

async function storage() {
  console.log("Storage: list paging, relative names, signing tokens, limits");
  const files = {};
  for (let i = 0; i < 250; i++) files[U + "/f" + String(i).padStart(3, "0") + ".jpg"] = Object.assign(jpeg(100 + i), { created_at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString() });
  files[U + "/sub/inner.jpg"] = jpeg(); files[B + "/theirs.jpg"] = jpeg();
  files[U + "/seeded.jpg"] = jpeg();
  const db = F.makeDb({ files });
  let r = await req(db, "POST", "/storage/v1/object/list/progress-photos", { body: { prefix: U + "/", limit: 1000, offset: 0 } });
  ok(r.json.length === 252 && r.json.some((e) => e.name === "f000.jpg") && !r.json.some((e) => e.name.includes(U)), "list returns names relative to the prefix (" + r.json.length + ")");
  const f5 = r.json.find((e) => e.name === "f005.jpg");
  ok(f5 && f5.created_at === new Date(Date.UTC(2026, 0, 1, 0, 5)).toISOString() && f5.metadata && f5.metadata.size === 105 && f5.metadata.mimetype === "image/jpeg", "each entry has created_at and metadata.size");
  const seeded = r.json.find((e) => e.name === "seeded.jpg");
  ok(seeded && Date.now() - Date.parse(seeded.created_at) > 29 * 86400000, "a seeded object without created_at is 30 days old");
  const sub = r.json.find((e) => e.name === "sub");
  ok(sub && sub.id === null && !r.json.some((e) => e.name === "inner.jpg"), "a sub-folder is one entry with id null, like real Storage");
  r = await req(db, "POST", "/storage/v1/object/list/progress-photos", { body: { prefix: U, offset: 0 } });
  ok(r.json.length === 100, "without a limit the list returns 100 entries (the API default)");
  r = await req(db, "POST", "/storage/v1/object/list/progress-photos", { body: { prefix: U, limit: 100, offset: 200, sortBy: { column: "name", order: "asc" } } });
  ok(r.json.length === 52 && r.json[0].name === "f200.jpg", "limit and offset page through the folder (offset 200 starts at f200.jpg)");
  r = await req(db, "POST", "/storage/v1/object/list/progress-photos", { body: { prefix: U, limit: 3, offset: 0, sortBy: { column: "created_at", order: "desc" } } });
  ok(r.json.map((e) => e.name).join() === "seeded.jpg,f249.jpg,f248.jpg", "sortBy created_at desc puts the newest first (" + r.json.map((e) => e.name).join() + ")");
  r = await req(db, "POST", "/storage/v1/object/list/progress-photos", { body: { prefix: B, limit: 100 } });
  ok(r.json.length === 0, "another account's folder lists [] (RLS)");
  r = await req(db, "DELETE", "/storage/v1/object/progress-photos", { body: { prefixes: [B + "/theirs.jpg", U + "/f000.jpg", U + "/missing.jpg"] } });
  ok(db.files[B + "/theirs.jpg"] && !db.files[U + "/f000.jpg"] && r.json.length === 1 && r.json[0].name === U + "/f000.jpg", "delete removes only the caller's existing objects and lists what it removed");

  const t1 = await req(db, "POST", "/storage/v1/object/sign/progress-photos/" + U + "/f001.jpg", { body: { expiresIn: 600 } });
  const t2 = await req(db, "POST", "/storage/v1/object/sign/progress-photos/" + U + "/f001.jpg", { body: { expiresIn: 600 } });
  ok(token(t2.json.signedURL) > token(t1.json.signedURL) && token(t1.json.signedURL) > 0, "two signings of the same path give different, increasing tokens (" + token(t1.json.signedURL) + ", " + token(t2.json.signedURL) + ")");
  r = await req(db, "POST", "/storage/v1/object/sign/progress-photos", { body: { paths: [U + "/f002.jpg", U + "/f002.jpg", B + "/theirs.jpg"], expiresIn: 600 } });
  ok(token(r.json[1].signedURL) > token(r.json[0].signedURL) && token(r.json[0].signedURL) > token(t2.json.signedURL) && r.json[2].signedURL === null, "batch signing gives fresh tokens too, and another account's path is not found");
  r = await req(db, "GET", "/storage/v1/object/sign/progress-photos/" + U + "/f002.jpg?token=" + token(r.json[0].signedURL));
  ok(r.status === 200, "a signed link downloads the file");

  const small = F.makeDb({ limits: { files: 2 }, files: { [U + "/a.jpg"]: jpeg() } });
  r = await upload(small, U + "/b.jpg");
  const r3 = await upload(small, U + "/c.jpg");
  ok(r.status === 200 && r3.status === 403 && !small.files[U + "/c.jpg"], "the Storage limit policy: an upload past limits.files is refused with 403");
  const bytes = F.makeDb({ limits: { bytes: 50 }, files: { [U + "/a.jpg"]: jpeg(60) } });
  r = await upload(bytes, U + "/b.jpg");
  ok(r.status === 403, "an upload once the account's bytes reach limits.bytes is refused");
  r = await upload(small, B + "/x.jpg");
  ok(r.status === 403, "an upload outside the caller's folder is refused");
  r = await upload(small, U + "/b.jpg");
  ok(r.status === 400 && /exists/.test(r.json.message), "an upload over an existing object without x-upsert is refused");
  ok(small.files[U + "/b.jpg"] && Date.now() - Date.parse(small.files[U + "/b.jpg"].created_at) < 60000, "an uploaded object is stamped with created_at now");
  const hd = F.makeDb({});
  await upload(hd, U + "/h.jpg", 10, { headers: { "content-type": "image/jpeg", "cache-control": "max-age=300", "x-upsert": "false" } });
  await upload(hd, B + "/refused.jpg", 10, { headers: { "content-type": "image/jpeg", "cache-control": "max-age=300" } });
  ok(hd.uploads.length === 1 && hd.uploads[0].path === U + "/h.jpg" && hd.uploads[0].cacheControl === "max-age=300" && hd.uploads[0].upsert === "false" && hd.uploads[0].contentType === "image/jpeg",
    "db.uploads records each stored upload's cache-control, x-upsert and content-type (a refused one is not recorded)");
}

async function failures() {
  console.log("failNext keys and shapes, delays, usage sequences");
  let db = F.makeDb({ failNext: { "storage-upload": { count: 1, status: 403, body: { statusCode: "403", error: "Unauthorized", message: "quota" } } } });
  let a = await upload(db, U + "/a.jpg"), b = await upload(db, U + "/b.jpg");
  ok(a.status === 403 && a.json.message === "quota" && !db.files[U + "/a.jpg"] && b.status === 200, "failNext {count:1, status:403, body} on 'storage-upload' answers that status and body once");
  db = F.makeDb({ files: { [U + "/a.jpg"]: jpeg() }, failNext: { "storage-delete": 1 } });
  a = await req(db, "DELETE", "/storage/v1/object/progress-photos", { body: { prefixes: [U + "/a.jpg"] } });
  b = await req(db, "POST", "/storage/v1/object/list/progress-photos", { body: { prefix: U, limit: 10 } });
  ok(a.status === 500 && db.files[U + "/a.jpg"] && b.status === 200, "failNext 'storage-delete' fails the delete only (500, file kept)");
  db = F.makeDb({ failNext: { storage: 1 } });
  a = await req(db, "POST", "/storage/v1/object/list/progress-photos", { body: { prefix: U } });
  ok(a.status === 500 && a.json.message === "Simulated failure", "failNext 'storage' still fails the next Storage request of any kind");
  db = F.makeDb({ failNext: { "rpc/save_progress_photo": { count: 1, status: 400, body: { code: "P0001", message: "Photo date limit reached", hint: "photo_session_limit" } } } });
  a = await save(db, day(0), "front"); b = await save(db, day(0), "front");
  ok(a.status === 400 && a.json.hint === "photo_session_limit" && b.status === 200 && db.tables.progress_photos.length === 1, "failNext 'rpc/<name>' with a chosen body answers it once, then the rpc runs");
  db = F.makeDb({ failNext: { body_measurements: 1 } });
  a = await req(db, "GET", "/rest/v1/body_measurements?select=*");
  ok(a.status === 500 && a.json.code === "XX000", "failNext on a table name answers 500 XX000");

  db = F.makeDb({ usageSeq: [{ files: 1 }, { files: 2 }] });
  const seq = []; for (let i = 0; i < 3; i++) seq.push((await rpc(db, "photo_usage")).json.files);
  ok(seq.join() === "1,2,2", "usageSeq [a, b] gives a, then b, then b (" + seq.join() + ")");
  db = F.makeDb({ tables: { progress_photo_sessions: [{ id: "s1", user_id: U, taken_on: day(-1) }, { id: "s2", user_id: B, taken_on: day(-1) }] }, files: { [U + "/a.jpg"]: jpeg(100), [U + "/b.jpg"]: jpeg(50), [B + "/c.jpg"]: jpeg(7) } });
  a = await rpc(db, "photo_usage");
  ok(a.json.sessions === 1 && a.json.files === 2 && a.json.bytes === 150 && a.json.limits.sessions === 1100 && a.json.limits.files === 10000 && a.json.limits.bytes === 5368709120, "without usageSeq photo_usage counts the caller's own sessions, files and bytes, with the limits");

  // store-then-respond: the object is stored before the answer; an abandoned request still leaves it stored
  db = F.makeDb({ delay: { "storage-upload": { ms: 300, count: 1, mode: "store-then-respond" } } });
  let answered = false;
  const pr = upload(db, U + "/late.jpg").then((x) => { answered = true; return x; });
  await sleep(100);
  ok(!!db.files[U + "/late.jpg"] && !answered, "delay 'store-then-respond': the object is in db.files before the answer arrives");
  a = await pr;
  ok(a.status === 200, "...and the answer arrives after the delay");
  db = F.makeDb({ delay: { "storage-upload": { ms: 100, mode: "store-then-respond" } } });
  const unhandled = []; const onUnhandled = (e) => unhandled.push(e); process.on("unhandledRejection", onUnhandled);
  let ctx = fakeContext();
  await F.install(ctx, HOST, db, U);
  const sent = await ctx.send(HOST + "/storage/v1/object/progress-photos/" + U + "/gone.jpg", "POST", Buffer.alloc(5), { "content-type": "image/jpeg" }, { aborted: true });
  await db.idle(); await sleep(20);
  process.off("unhandledRejection", onUnhandled);
  ok(sent.routed && !!db.files[U + "/gone.jpg"] && db.unanswered.includes("POST /storage/v1/object/progress-photos/" + U + "/gone.jpg") && unhandled.length === 0, "an aborted upload still leaves the object stored, is listed in db.unanswered, and raises no unhandled rejection");

  // respond-late: the rpc is applied after the wait, even when the browser gave up meanwhile
  db = F.makeDb({ delay: { "rpc/save_progress_photo": { ms: 200, count: 1, mode: "respond-late" } } });
  ctx = fakeContext(); await F.install(ctx, HOST, db, U);
  const body = JSON.stringify({ p_taken_on: day(0), p_angle: "front", p_path: U + "/x.jpg", p_thumb_path: U + "/x_t.jpg" });
  const late = ctx.send(HOST + "/rest/v1/rpc/save_progress_photo", "POST", body, { "content-type": "application/json" }, { aborted: true });
  await sleep(80);
  const before = db.tables.progress_photos.length;
  await late; await db.idle();
  ok(before === 0 && db.tables.progress_photos.length === 1 && db.tables.progress_photos[0].path === U + "/x.jpg", "delay 'respond-late': nothing is applied during the wait, and the rpc is applied after an abort");
  db = F.makeDb({ delay: { "rpc/save_progress_photo": { ms: 200, mode: "commit-then-respond" } } });
  answered = false;
  const pc = save(db, day(0), "side").then((x) => { answered = true; return x; });
  await sleep(80);
  ok(db.tables.progress_photos.length === 1 && !answered, "delay 'commit-then-respond': the rpc is committed before the answer");
  await pc;
  db = F.makeDb({ delay: { body_measurements: 150 } });
  const t0 = Date.now(); await req(db, "GET", "/rest/v1/body_measurements?select=*");
  ok(Date.now() - t0 >= 140, "a bare number is a delay in ms for every request on that key");
}

async function rpcs() {
  console.log("photo rpcs: the real rules");
  let db = F.makeDb();
  let r = await save(db, day(0), "front");
  ok(r.status === 200 && r.json.session.taken_on === day(0) && r.json.photo.angle === "front" && r.json.photo.path === U + "/" + day(0) + "_front.jpg" && Array.isArray(r.json.old) && r.json.old.length === 0
    && db.tables.progress_photo_sessions.length === 1 && db.tables.progress_photos.length === 1, "save_progress_photo creates the date and the photo in one call and returns {session, photo, old: []}");
  const first = Object.assign({}, db.tables.progress_photos[0]);
  r = await save(db, day(0), "front", { v: "-2" });
  ok(r.status === 400 && r.json.code === "P0001" && r.json.hint === "photo_exists" && db.tables.progress_photos.length === 1 && db.tables.progress_photos[0].path === first.path
    && db.tables.progress_photos[0].thumb_path === first.thumb_path && db.tables.progress_photo_sessions.length === 1, "without p_replace a second save of that date and angle answers photo_exists and changes nothing");
  db.tables.progress_photos[0].mask_path = U + "/mask.png";
  r = await save(db, day(0), "front", { v: "-3", args: { p_prior_paths: [first.path] } });
  ok(r.status === 200 && r.json.old.join() === [first.path, first.thumb_path, U + "/mask.png"].join() && db.tables.progress_photos[0].path === U + "/" + day(0) + "_front-3.jpg" && db.tables.progress_photos[0].mask_path === null,
    "p_prior_paths holding the stored path replaces it and returns the old paths, mask included");
  r = await save(db, day(0), "front", { v: "-4", args: { p_replace: true } });
  ok(r.status === 200 && r.json.old[0] === U + "/" + day(0) + "_front-3.jpg" && db.tables.progress_photos.length === 1, "p_replace true replaces the stored photo");
  r = await save(db, day(0), "front", { v: "-5", args: { p_prior_paths: [U + "/someone-else.jpg"] } });
  ok(r.status === 400 && r.json.hint === "photo_exists", "p_prior_paths that don't hold the stored path don't allow a replace");
  r = await save(db, day(-3), "top");
  ok(r.status === 400 && r.json.code === "23514" && db.tables.progress_photo_sessions.length === 1, "an invalid angle is refused and leaves no new date");
  r = await rpc(db, "save_progress_photo", { p_taken_on: day(-4), p_angle: "front", p_path: B + "/x.jpg", p_thumb_path: B + "/x_t.jpg" });
  ok(r.status === 403 && r.json.code === "42501" && db.tables.progress_photo_sessions.length === 1, "paths in another account's folder are refused (42501) and leave no new date");
  r = await save(db, day(2), "front");
  const r1 = await save(db, day(1), "front");
  ok(r.status === 400 && r.json.hint === "photo_future_date" && r1.status === 200, "a date after the UTC date + 1 answers photo_future_date; the UTC date + 1 is accepted");

  db = F.makeDb({ limits: { sessions: 2 } });
  await save(db, day(-2), "front"); await save(db, day(-1), "front");
  r = await save(db, day(0), "front");
  const side = await save(db, day(-1), "side"), repl = await save(db, day(-1), "front", { v: "-r", args: { p_replace: true } });
  ok(r.status === 400 && r.json.hint === "photo_session_limit" && side.status === 200 && repl.status === 200 && db.tables.progress_photo_sessions.length === 2,
    "at the date limit a new date answers photo_session_limit, while a new angle or a replacement on an existing date still saves");
  r = await save(db, day(0), "front", { uid: B, args: { p_path: B + "/a.jpg", p_thumb_path: B + "/a_t.jpg" } });
  ok(r.status === 200, "another account can still add its first date");

  db = F.makeDb();
  const s = (await save(db, day(-1), "front")).json.session.id; await save(db, day(-1), "side"); await save(db, day(-1), "back");
  db.tables.progress_photos.find((x) => x.angle === "side").mask_path = U + "/side_mask.png";
  r = await rpc(db, "delete_progress_photos", { p_session: s, p_angle: "side" });
  ok(r.status === 200 && r.json.length === 3 && r.json.includes(U + "/side_mask.png") && db.tables.progress_photos.length === 2 && db.tables.progress_photo_sessions.length === 1, "delete_progress_photos with an angle deletes that photo and returns its paths, mask included");
  await rpc(db, "delete_progress_photos", { p_session: s, p_angle: "front" });
  r = await rpc(db, "delete_progress_photos", { p_session: s, p_angle: "back" });
  ok(r.json.length === 2 && db.tables.progress_photos.length === 0 && db.tables.progress_photo_sessions.length === 0, "deleting the last angle removes the date too");
  const s2 = (await save(db, day(-2), "front")).json.session.id; await save(db, day(-2), "back");
  r = await rpc(db, "delete_progress_photos", { p_session: s2 });
  ok(r.json.length === 4 && db.tables.progress_photo_sessions.length === 0 && db.tables.progress_photos.length === 0, "delete_progress_photos without an angle deletes the date and returns every path");
  const s3 = (await save(db, day(-3), "front")).json.session.id;
  r = await rpc(db, "delete_progress_photos", { p_session: s3 }, { uid: B });
  ok(r.status === 200 && r.json.length === 0 && db.tables.progress_photos.length === 1, "another account can't delete the date (nothing deleted, no paths)");

  db = F.makeDb({ tables: { photo_consents: [{ user_id: U, version: "v1" }, { user_id: B, version: "v1" }] } });
  await save(db, day(-1), "front"); await save(db, day(-2), "side");
  await save(db, day(-1), "front", { uid: B, args: { p_path: B + "/k.jpg", p_thumb_path: B + "/k_t.jpg" } });
  r = await rpc(db, "withdraw_photo_consent");
  ok(r.status === 200 && r.json.length === 4 && r.json.every((x) => x.startsWith(U + "/")) && db.tables.progress_photo_sessions.every((x) => x.user_id === B) && db.tables.progress_photos.every((x) => x.user_id === B)
    && db.tables.photo_consents.length === 1 && db.tables.photo_consents[0].user_id === B, "withdraw_photo_consent deletes the caller's dates, photos and photo consent and returns their paths; another account's stay");
}

async function endpoints() {
  console.log("the site's photo endpoints");
  const seedFiles = () => { const f = {}; for (let i = 0; i < 5; i++) f[U + "/p" + i + ".jpg"] = jpeg(); f[B + "/q.jpg"] = jpeg(); return f; };
  const seedTables = () => ({ weight_log: [{ id: "w1", user_id: U, logged_on: day(-1), weight: 180 }, { id: "w2", user_id: B, logged_on: day(-1), weight: 170 }], health_consents: [{ user_id: U, version: "v1" }] });
  let db = F.makeDb({ files: seedFiles() });
  let r = await req(db, "POST", "/api/photos/wipe", { site: true, noAuth: true });
  const bad = await req(db, "POST", "/api/photos/wipe", { site: true, headers: { authorization: "Bearer not-a-token" } });
  ok(r.status === 401 && r.json.error === "unauthorized" && bad.status === 401 && Object.keys(db.files).length === 6, "/api/photos/wipe without a token, or with an invalid one, is 401 {error:'unauthorized'}");
  r = await req(db, "GET", "/api/photos/wipe", { site: true });
  ok(r.status === 405, "/api/photos/wipe answers GET with 405");
  r = await req(db, "POST", "/api/photos/wipe", { site: true, body: { uid: B } });
  ok(r.status === 200 && r.json.removed === 5 && Object.keys(db.files).join() === B + "/q.jpg", "/api/photos/wipe removes only the token's account's files (not the uid in the body) and answers {removed}");
  db = F.makeDb({ files: seedFiles(), failNext: { "/api/photos/wipe": 1 } });
  const anon = await req(db, "POST", "/api/photos/wipe", { site: true, noAuth: true });
  r = await req(db, "POST", "/api/photos/wipe", { site: true });
  ok(anon.status === 401 && r.status === 502, "a request without a token is 401 and doesn't use up the planned failure (the token is checked first)");
  ok(r.status === 502 && r.json.error === "wipe_failed" && Object.keys(db.files).length === 6, "failNext on /api/photos/wipe answers 502 wipe_failed and removes nothing");

  db = F.makeDb({ files: seedFiles(), tables: seedTables() });
  r = await req(db, "POST", "/api/account/delete", { site: true, noAuth: true });
  ok(r.status === 401 && r.json.error === "unauthorized", "/api/account/delete without a token is 401");
  r = await req(db, "POST", "/api/account/delete", { site: true });
  ok(r.status === 200 && r.json.deleted === true && r.json.removed === 5 && !Object.keys(db.files).some((k) => k.startsWith(U)) && db.files[B + "/q.jpg"]
    && db.tables.weight_log.length === 1 && db.tables.weight_log[0].user_id === B && !db.tables.health_consents.length && db.log.includes("admin-delete " + U),
    "/api/account/delete wipes the files, clears the account's rows, logs admin-delete and answers {deleted: true, removed}");
  db = F.makeDb({ files: seedFiles(), tables: seedTables(), failNext: { "/api/account/delete": 1 } });
  r = await req(db, "POST", "/api/account/delete", { site: true });
  ok(r.status === 502 && r.json.error === "wipe_failed" && r.json.removed === 0 && Object.keys(db.files).length === 6 && db.tables.weight_log.length === 2, "a bare failNext count answers 502 wipe_failed, removed 0, and changes nothing");
  db = F.makeDb({ files: seedFiles(), tables: seedTables(), failNext: { "/api/account/delete": { count: 1, status: 502, body: { error: "delete_failed" } } } });
  r = await req(db, "POST", "/api/account/delete", { site: true });
  ok(r.json.error === "delete_failed" && r.json.removed === 5 && Object.keys(db.files).length === 1 && db.tables.weight_log.length === 2 && !db.log.some((l) => l.startsWith("admin-delete")), "failNext delete_failed: the files are wiped, the rows stay, removed is reported");
  db = F.makeDb({ files: seedFiles(), tables: seedTables(), failNext: { "/api/account/delete": { count: 1, status: 502, body: { error: "auth_delete_failed" } } } });
  r = await req(db, "POST", "/api/account/delete", { site: true });
  ok(r.json.error === "auth_delete_failed" && r.json.removed === 5 && db.tables.weight_log.length === 1 && !db.log.some((l) => l.startsWith("admin-delete")), "failNext auth_delete_failed: files and rows are gone, the sign-in isn't");
  r = await req(db, "POST", "/api/account/delete", { site: true });
  ok(r.status === 200 && r.json.removed === 0 && db.log.includes("admin-delete " + U), "a retry runs the same flow and finishes");
  db = F.makeDb({ member: false, files: seedFiles() });
  r = await req(db, "POST", "/api/account/delete", { site: true });
  ok(r.status === 200 && r.json.removed === 5, "a non-member can delete the account through the endpoint (service role)");

  const ctx = fakeContext(); db = F.makeDb({ files: seedFiles() });
  await F.install(ctx, HOST, db, U, { site: SITE });
  const w = await ctx.send(SITE + "/api/photos/wipe", "POST", null, { authorization: "Bearer " + F.session(U).access_token });
  const other = await ctx.send(SITE + "/api/habits/env", "GET", null, {});
  ok(w.routed && w.fulfilled.status === 200 && JSON.parse(w.fulfilled.body).removed === 5 && !other.routed, "install(..., {site}) routes the site's /api/photos/wipe and /api/account/delete, and nothing else on the site");
  // the project side of the real deletion flow: delete_my_account v3 and Supabase Auth's admin delete
  db = F.makeDb({ files: seedFiles(), tables: seedTables() });
  r = await rpc(db, "delete_my_account", {}, { noAuth: true });
  ok(r.status === 401 && r.json.code === "42501" && db.tables.weight_log.length === 2, "delete_my_account without a signed-in caller is 42501 and deletes nothing");
  r = await rpc(db, "delete_my_account", {}, { uid: B });
  ok(r.status === 500 && r.json.code === "55000" && db.tables.weight_log.length === 2, "delete_my_account acts on the token's account: B's file remains, so 'photos remain' (55000)");
  r = await req(db, "DELETE", "/auth/v1/admin/users/" + U);
  ok(r.status === 403 && db.tables.weight_log.length === 2, "the admin delete refuses a user's own token (the service role only)");
  r = await req(db, "DELETE", "/auth/v1/admin/users/" + U, svc());
  const again = await req(db, "DELETE", "/auth/v1/admin/users/" + U, svc());
  ok(r.status === 200 && again.status === 404 && db.deleted === true && db.tables.weight_log.length === 1 && db.tables.weight_log[0].user_id === B && !db.tables.health_consents.length,
    "the admin delete removes the account and its rows (200), then answers 404 (already gone)");

  // without {site}: the REAL modules from api/ answer, against the stand-in (tests/lib/account-api.js)
  const ctx2 = fakeContext(); db = F.makeDb({ files: seedFiles(), tables: seedTables() });
  await F.install(ctx2, HOST, db, U);
  const bearer = { authorization: "Bearer " + F.session(U).access_token };
  const w2 = await ctx2.send(SITE + "/api/photos/wipe", "POST", null, bearer);
  ok(w2.routed && w2.fulfilled.status === 200 && JSON.parse(w2.fulfilled.body).removed === 5 && Object.keys(db.files).join() === B + "/q.jpg"
    && db.apiLog.length === 1 && db.apiLog[0].path === "/api/photos/wipe" && db.log.some((l) => l.startsWith("DELETE /storage/v1/object/progress-photos")),
    "without {site}, POST /api/photos/wipe runs the real module against the stand-in: the token's 5 files go through Storage, another account's stay");
  db.files[U + "/late.jpg"] = jpeg();
  const d2 = await ctx2.send(SITE + "/api/account/delete", "POST", null, bearer);
  const order = db.log.filter((l) => /storage\/v1\/object\/(list|progress-photos)|rpc\/delete_my_account|admin\/users/.test(l)).map((l) => l.split("?")[0].replace(U, "<uid>"));
  ok(d2.routed && d2.fulfilled.status === 200 && JSON.parse(d2.fulfilled.body).deleted === true && db.deleted === true && db.tables.weight_log.length === 1 && db.tables.weight_log[0].user_id === B
    && order.slice(-2).join(" | ") === "POST /rest/v1/rpc/delete_my_account | DELETE /auth/v1/admin/users/<uid>",
    "...and POST /api/account/delete wipes the files, deletes the account's rows, then the sign-in (" + order.join(" | ") + ")");
  ok(!(await ctx2.send(SITE + "/api/habits/env", "GET", null, {})).routed, "without {site}, nothing else on the site is routed");
  db = F.makeDb({ files: seedFiles(), photosLive: false }); const ctx3 = fakeContext(); await F.install(ctx3, HOST, db, U);
  const w3 = await ctx3.send(SITE + "/api/photos/wipe", "POST", null, bearer);
  ok(w3.fulfilled.status === 200 && JSON.parse(w3.fulfilled.body).removed === 0 && Object.keys(db.files).length === 6, "photosLive false: the real wipe answers { removed: 0 } and touches no Storage");
}

(async () => {
  // each section runs on its own, so one that crashes doesn't hide the others
  for (const section of [measurements, consents, members, storage, failures, rpcs, endpoints]) {
    try { await section(); } catch (e) { fail++; console.log("  FAIL " + section.name + " crashed:", e && e.stack || e); }
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();

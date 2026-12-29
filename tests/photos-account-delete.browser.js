// Browser tests: deleting the whole account (F8, C31), the page and the server together. The fake project is
// tests/fake-supabase.js through tests/photos-harness.js; POST /api/account/delete runs the REAL module
// (api/account/delete.mjs, through tests/lib/account-api.js) against it, so every failure below is a real failure of
// the fake project (Storage, delete_my_account, the admin delete), not a scripted answer.
//   1. Not in the beta (db.member = false) on /progress-photos/ and /profile/: the invite card's 'Delete my account and
//      data' (a 48x48 target) opens the deleteWarning sheet, and 'Delete my account' leaves 0 files and 0 rows for the
//      account, deletes it, and lands on / with the toast. member_me failing (the error variant): no delete button.
//   2. A member deleting from Settings, one case per outcome (wipe_failed with 0 and with 3 files removed,
//      delete_failed with 3 removed, auth_delete_failed): the message is the C31 copy for that outcome and true of
//      what the fake project holds afterwards; the button is back; trying again finishes the job and lands on /.
//   2b. The first answer lost (P7): aborted after the server finished (the retry lands on /, also when it gets a 401),
//      and a gateway's 504 page after 3 files went: 'We couldn't confirm what was removed', never 'Nothing was removed'.
//   2c. A failed delete gives keyboard focus back to the button (the invite card and Settings).
//   3. The sheet lists exactly the enabled categories: on the test site (Photos on) and on an emulated bodymath.io
//      with ACCOUNTS_LIVE on and PHOTOS_LIVE off / on (auth.js's own A.photos, no stand-in object).
//   BASE=http://localhost:8765 node tests/photos-account-delete.browser.js
"use strict";
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const H = require("./photos-harness.js");
const { F, BASE, UID, D30, D60, sleep, text } = H;
const t = H.counter(), ok = t.ok;

const MAIL = "anthony@trainbloom.com";
const COPY = {
  nothing: "Couldn't delete your account just now. Nothing was removed. Try again, or email " + MAIL + ".",
  somePhotos: "Some of your photos were removed, but your account wasn't deleted. Try again, or email " + MAIL + ".",
  photosOnly: "Your photos were removed, but your account wasn't deleted. Try again to finish, or email " + MAIL + ".",
  signIn: "Your data was deleted, but we couldn't finish closing your sign-in. Try again to finish, or email " + MAIL + ".",
  unknown: "We couldn't confirm what was removed. Try again, or email " + MAIL + ".",
  done: "Your account and all your data were deleted.",
};
const SEED = { sessions: [[D60, "s0"], [D30, "s1"]], photos: [["s0", "front", "fig0.jpg"], ["s1", "front", "exif.jpg"]],
  ms: [{ kind: "waist", measured_on: H.iso(D30), value: 33, unit: "in" }] };
const SHEET = "dialog.mb-sheet[open]";
const filesOf = (db) => Object.keys(db.files).filter((k) => k.startsWith(UID + "/"));
const rowsOf = (db) => Object.entries(db.tables).map(([n, rows]) => [n, rows.filter((r) => r && r.user_id === UID).length]).filter(([, k]) => k > 0);
const rowCount = (db) => rowsOf(db).reduce((a, [, k]) => a + k, 0);
const signedIn = (p) => p.evaluate(() => Object.keys(localStorage).some((k) => /^sb-.*-auth-token/.test(k)));
const warning = (p) => p.evaluate(() => window.BMMembers.deleteWarning(window.BMAuth).then((h) => { const d = document.createElement("div"); d.innerHTML = h; return d.textContent.replace(/\s+/g, " ").trim(); }));
const serverSteps = (db, from) => db.log.slice(from).filter((l) => /storage\/v1\/object|rpc\/delete_my_account|admin\/users/.test(l)).map((l) => l.split("?")[0].replace(UID, "<uid>"));
// the photo files the seed made (2 photos x full + thumbnail) plus one loose file: 5 files
function seed(o) { const db = H.seed(Object.assign({}, SEED, o)); db.files[UID + "/loose_m.png"] = { type: "image/png", body: Buffer.from([137, 80, 78, 71]) }; return db; }
async function confirmAndDelete(p) {
  await p.fill(SHEET + " #pf-confirm", "DELETE");
  await p.click(SHEET + " [data-act=acct-yes]");
}
async function afterTry(p) {
  await p.waitForSelector(SHEET + " .mb-err", { state: "visible", timeout: 10000 }).catch(() => {});
  await p.waitForFunction((s) => { const b = document.querySelector(s + " [data-act=acct-yes]"); return !!b && !b.disabled; }, SHEET, { timeout: 5000 }).catch(() => {});
  return { text: ((await p.textContent(SHEET + " .mb-err").catch(() => "")) || "").trim(), shown: await p.locator(SHEET + " .mb-err").isVisible().catch(() => false),
    enabled: await p.locator(SHEET + " [data-act=acct-yes]").isEnabled().catch(() => false) };
}

(async () => {
  const b = await chromium.launch();
  try {
    console.log("1. Not in the beta (never invited, or revoked): the invite card deletes the account, its photo files and every row");
    for (const where of ["/progress-photos/", "/profile/"]) {
      const db = seed({ dbOpts: { member: false } });
      const { ctx, p, errors } = await H.open(b, { db, path: where, wait: 2800 });
      const n0 = filesOf(db).length, r0 = rowCount(db);
      const btn = p.locator(".mb-invite [data-act=acct-delete]");
      const box = await btn.boundingBox().catch(() => null), label = ((await btn.textContent().catch(() => "")) || "").trim();
      ok((await btn.count()) === 1 && label === "Delete my account and data" && box && box.width >= 48 && box.height >= 48,
        where + ": the invite card has 'Delete my account and data', at least 48x48 (" + (box ? Math.round(box.width) + "x" + Math.round(box.height) : "none") + ")");
      await btn.click(); await p.waitForSelector(SHEET + " #pf-confirm", { timeout: 6000 }).catch(() => {}); await sleep(400);
      const warn = await text(p, SHEET + " .pf-zap .mb-body"), want = await warning(p);
      ok(warn === want && /body measurements, progress photos/.test(warn), where + ": the confirm sheet shows deleteWarning(A) (" + warn + ")");
      const mark = db.log.length;
      await confirmAndDelete(p);
      await p.waitForURL(BASE + "/", { timeout: 9000 }).catch(() => {}); await sleep(900);
      const steps = serverSteps(db, mark);
      ok(n0 === 5 && r0 > 0 && filesOf(db).length === 0 && rowCount(db) === 0 && db.deleted === true,
        where + ": 0 files and 0 rows are left for the account, and it is deleted (" + n0 + " files and " + r0 + " rows before; left: " + (rowsOf(db).map((x) => x.join(":")).join(", ") || "none") + ")");
      ok(db.apiLog.length === 1 && db.apiLog[0].path === "/api/account/delete" && db.apiLog[0].status === 200 && JSON.parse(db.apiLog[0].body).removed === 5
        && steps[0] === "POST /storage/v1/object/list/progress-photos" && steps.slice(-2).join(" | ") === "POST /rest/v1/rpc/delete_my_account | DELETE /auth/v1/admin/users/<uid>",
        where + ": one POST /api/account/delete: the files, then delete_my_account, then the sign-in (" + steps.join(" | ") + ")");
      ok(new URL(p.url()).pathname === "/" && (await text(p, ".bm-toast")) === COPY.done && !(await signedIn(p)), where + ": signed out, on / with '" + COPY.done + "'");
      ok(!errors.length, where + ": no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    }
    for (const where of ["/progress-photos/", "/profile/"]) {
      const db = seed({ dbOpts: { member: false } }); db.failNext["rpc/member_me"] = { count: 99, status: 503, body: { message: "upstream unavailable" } };
      const { ctx, p } = await H.open(b, { db, path: where, wait: 2800 });
      const tx = await text(p, "main, body");
      ok(/couldn.t check your account/i.test(tx) && (await p.locator("[data-act=mb-reload]").count()) === 1 && (await p.locator("[data-act=acct-delete]").count()) === 0,
        where + ": member_me failing (503): the 'couldn't check your account' card has no delete button");
      ok(db.apiLog.length === 0 && filesOf(db).length === 5, where + ": and nothing was deleted");
      await ctx.close();
    }

    console.log("2. Settings: every outcome of the real endpoint gets its own true message, and trying again finishes");
    // P7: a 5xx gets one automatic second try (members.js deleteAccount), so each failure is set up for both requests of
    // the tap, and the message describes the two together (files removed by both tries are added up)
    const CASES = [
      { what: "wipe_failed, nothing removed", fail: (db) => { db.failNext["storage-list"] = 2; }, error: "wipe_failed", removed: 0, again: 0, copy: COPY.nothing,
        after: (db) => filesOf(db).length === 3 && rowCount(db) > 0 && !db.deleted, state: "all 3 files and every row are still there" },
      { what: "wipe_failed after removing 3 files", fail: (db) => { db.failNext["storage-list"] = { skip: 1, fail: 2 }; }, error: "wipe_failed", removed: 3, again: 0, copy: COPY.somePhotos,
        after: (db) => filesOf(db).length === 0 && rowCount(db) > 0 && !db.deleted, state: "the 3 files are gone, every row is still there" },
      { what: "delete_failed after removing 3 files", fail: (db) => { db.failNext["rpc/delete_my_account"] = 2; }, error: "delete_failed", removed: 3, again: 0, copy: COPY.photosOnly,
        after: (db) => filesOf(db).length === 0 && rowCount(db) > 0 && !db.deleted, state: "no file is left, every row is still there" },
      // delete_my_account takes the account with it, so (as with Supabase Auth) its token then gets 403 user_not_found
      // and a real second try would answer already:true. The first try runs for real (failing at the admin delete) and
      // its answer is given as it is; the second try is scripted the same way, so the page still has to show the copy.
      { what: "auth_delete_failed", fail: (db) => { db.failNext.auth = 1; db.apiPlan.push({ path: "/api/account/delete", run: true, status: 502, body: { error: "auth_delete_failed", removed: 3 } }, { path: "/api/account/delete", status: 502, body: { error: "auth_delete_failed", removed: 0 } }); }, error: "auth_delete_failed", removed: 3, again: 0, copy: COPY.signIn,
        after: (db) => filesOf(db).length === 0 && rowCount(db) === 0, state: "no file and no row is left" },
    ];
    for (const c of CASES) {
      // 3 files: one photo (full + thumbnail) and a loose one
      const db = H.seed({ sessions: [[D30, "s1"]], photos: [["s1", "front", "exif.jpg"]] }); db.files[UID + "/loose_m.png"] = { type: "image/png", body: Buffer.from([137, 80, 78, 71]) };
      const { ctx, p, errors } = await H.open(b, { db, path: "/profile/?view=settings", wait: 2600 });
      await p.click('[data-act="delete"]'); await p.waitForSelector(SHEET + " #pf-confirm", { timeout: 6000 }).catch(() => {}); await sleep(400);
      c.fail(db);
      await confirmAndDelete(p);
      const r = await afterTry(p);
      const got = db.apiLog[0] ? JSON.parse(db.apiLog[0].body || "{}") : {}, got2 = db.apiLog[1] ? JSON.parse(db.apiLog[1].body || "{}") : {};
      ok(db.apiLog.length === 2 && db.apiLog[0].status === 502 && got.error === c.error && got.removed === c.removed,
        c.what + ": the endpoint answers 502 {error:'" + c.error + "', removed:" + c.removed + "} (" + (db.apiLog[0] ? db.apiLog[0].status + " " + db.apiLog[0].body : "no call") + ")");
      ok(db.apiLog.length === 2 && db.apiLog[1].status === 502 && got2.error === c.error && got2.removed === c.again,
        c.what + ": the automatic second try answers 502 {error:'" + c.error + "', removed:" + c.again + "} too (" + (db.apiLog[1] ? db.apiLog[1].status + " " + db.apiLog[1].body : "no second call") + ")");
      ok(r.shown && r.text === c.copy && r.enabled && new URL(p.url()).pathname === "/profile/" && (await signedIn(p)),
        c.what + ": '" + r.text + "', the button is back, still signed in on /profile/");
      ok(c.after(db), c.what + ": and that is true: " + c.state + " (" + filesOf(db).length + " files, " + rowCount(db) + " rows, deleted " + !!db.deleted + ")");
      await p.click(SHEET + " [data-act=acct-yes]");
      await p.waitForURL(BASE + "/", { timeout: 9000 }).catch(() => {}); await sleep(900);
      ok(db.apiLog.length === 3 && db.apiLog[2].status === 200 && filesOf(db).length === 0 && rowCount(db) === 0 && db.deleted === true
        && new URL(p.url()).pathname === "/" && (await text(p, ".bm-toast")) === COPY.done && !(await signedIn(p)),
        c.what + ": trying again completes (200): 0 files, 0 rows, the account gone, signed out on / with the toast");
      ok(!errors.length, c.what + ": no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    }

    console.log("2b. The first answer is lost (P7): no try claims the account wasn't deleted when nobody knows");
    // apiPlan entries run the real endpoint first (run: true), then the page gets the planned answer instead
    const GW = "<html><body><h1>504 Gateway Time-out</h1></body></html>";
    const LOST = [
      { what: "first answer aborted after server finished", plan: [{ path: "/api/account/delete", run: true, abort: true }],
        deleted: true, landed: true, state: "the first try deleted everything; the second try's answer (already deleted) lands on /" },
      { what: "first answer aborted after server finished, the second try refused (401)", plan: [{ path: "/api/account/delete", run: true, abort: true }, { path: "/api/account/delete", status: 401, body: { error: "unauthorized" } }],
        deleted: true, landed: true, state: "a 401 after a lost answer means the account is gone: signed out on / with the toast" },
      { what: "504 HTML after removing 3 files", fail: (db) => { db.failNext["rpc/delete_my_account"] = 2; },
        plan: [{ path: "/api/account/delete", run: true, status: 504, text: GW, contentType: "text/html" }, { path: "/api/account/delete", run: true, status: 504, text: GW, contentType: "text/html" }],
        deleted: false, copy: COPY.unknown, state: "the 3 files are gone, the account and its rows are still there" },
    ];
    for (const c of LOST) {
      const db = H.seed({ sessions: [[D30, "s1"]], photos: [["s1", "front", "exif.jpg"]] }); db.files[UID + "/loose_m.png"] = { type: "image/png", body: Buffer.from([137, 80, 78, 71]) };
      const { ctx, p, errors } = await H.open(b, { db, path: "/profile/?view=settings", wait: 2600 });
      await p.click('[data-act="delete"]'); await p.waitForSelector(SHEET + " #pf-confirm", { timeout: 6000 }).catch(() => {}); await sleep(400);
      if (c.fail) c.fail(db);
      db.apiPlan.push(...c.plan);
      await confirmAndDelete(p);
      if (c.landed) {
        await p.waitForURL(BASE + "/", { timeout: 9000 }).catch(() => {}); await sleep(900);
        ok(db.apiLog.length === 2 && db.apiLog[0].status === 0 && db.deleted === true && filesOf(db).length === 0 && rowCount(db) === 0
          && new URL(p.url()).pathname === "/" && (await text(p, ".bm-toast")) === COPY.done && !(await signedIn(p)),
          c.what + ": " + c.state + " (" + db.apiLog.map((x) => x.status).join(", ") + "; on " + new URL(p.url()).pathname + ")");
      } else {
        const r = await afterTry(p);
        ok(db.apiLog.length === 2 && db.apiLog.every((x) => x.status === 504), c.what + ": both tries get the gateway's 504 page (" + db.apiLog.map((x) => x.status).join(", ") + ")");
        ok(r.shown && r.text === c.copy && r.enabled && !/Nothing was removed|wasn.t deleted/.test(r.text), c.what + ": '" + r.text + "' (never 'Nothing was removed' or 'wasn't deleted'), the button is back");
        ok(filesOf(db).length === 0 && rowCount(db) > 0 && !db.deleted, c.what + ": and that is true: " + c.state + " (" + filesOf(db).length + " files, " + rowCount(db) + " rows, deleted " + !!db.deleted + ")");
        await p.click(SHEET + " [data-act=acct-yes]");
        await p.waitForURL(BASE + "/", { timeout: 9000 }).catch(() => {}); await sleep(900);
        ok(db.deleted === true && new URL(p.url()).pathname === "/" && (await text(p, ".bm-toast")) === COPY.done, c.what + ": trying again completes and lands on / with the toast");
      }
      ok(!errors.length, c.what + ": no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    }

    console.log("2c. Focus after a failed delete (P7): the button gets it back, on the invite card and in Settings");
    for (const where of ["/progress-photos/", "/profile/?view=settings"]) {
      const db = seed(where === "/progress-photos/" ? { dbOpts: { member: false } } : {});
      const { ctx, p, errors } = await H.open(b, { db, path: where, wait: 2800 });
      await p.click(where === "/progress-photos/" ? ".mb-invite [data-act=acct-delete]" : '[data-act="delete"]');
      await p.waitForSelector(SHEET + " #pf-confirm", { timeout: 6000 }).catch(() => {}); await sleep(400);
      db.failNext["storage-list"] = 2;                     // both tries fail before anything is removed
      await p.fill(SHEET + " #pf-confirm", "DELETE");
      await p.focus(SHEET + " [data-act=acct-yes]"); await p.keyboard.press("Enter");
      const r = await afterTry(p);
      const fx = await p.evaluate(() => { const a = document.activeElement; return a ? a.tagName + (a.dataset && a.dataset.act ? "[data-act=" + a.dataset.act + "]" : "") : "none"; });
      ok(r.shown && r.text === COPY.nothing && fx === "BUTTON[data-act=acct-yes]", where + ": after the failure ('" + r.text + "') keyboard focus is back on 'Delete my account' (" + fx + ")");
      ok(!errors.length, where + " focus: no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    }

    console.log("3. The sheet lists exactly the enabled categories");
    { const db = seed({});
      const { ctx, p, errors } = await H.open(b, { db, path: "/profile/?view=settings", wait: 2600 });
      await p.click('[data-act="delete"]'); await p.waitForSelector(SHEET + " #pf-confirm", { timeout: 6000 }).catch(() => {}); await sleep(400);
      const warn = await text(p, SHEET + " .pf-zap .mb-body");
      const consent = await p.evaluate(() => typeof window.BMAuth.hasHealthConsent === "function");
      ok((await p.evaluate(() => window.BMAuth.photos)) === true && /, body measurements, progress photos(,| and) /.test(warn), "test site (Photos on): the Settings sheet lists 'body measurements' and 'progress photos' (" + warn + ")");
      ok(/your consent records/.test(warn) === consent, "test site: 'your consent records' is listed exactly when the consent check (X6, BMAuth.hasHealthConsent) is on this branch (" + (consent ? "it is" : "it isn't") + ")");
      ok(!errors.length, "test site sheet: no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close(); }
  } catch (e) { ok(false, "suite crashed: " + (e && e.stack || e)); }
  await b.close();

  // emulated bodymath.io (production project, A.staging false): auth.js computes A.photos from the launch switch
  const PORT = +(new URL(BASE).port || 80), HOST = "bodymath.io", PROD = "https://ibuoklisbfeomrtjedui.supabase.co";
  const LAYOUT = fs.readFileSync(path.join(__dirname, "../assets/js/layout.js"), "utf8");
  const lb = await chromium.launch({ args: ["--host-resolver-rules=MAP " + HOST + " 127.0.0.1:" + PORT, "--unsafely-treat-insecure-origin-as-secure=http://" + HOST] });
  try {
    for (const photos of [false, true]) {
      const db = seed({});
      const ctx = await lb.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
      await F.install(ctx, PROD, db, UID);
      await ctx.route("**/ingest/**", (r) => r.fulfill({ status: 204, body: "" }));
      await ctx.route("**/assets/js/layout.js", (r) => r.fulfill({ contentType: "application/javascript", body: LAYOUT.replace(/var ACCOUNTS_LIVE = (?:true|false);/, "var ACCOUNTS_LIVE = true;").replace(/var PHOTOS_LIVE = false;/, "var PHOTOS_LIVE = " + photos + ";") }));
      await ctx.addInitScript((s) => { window.__BM_ANALYTICS_TEST = true; if (!sessionStorage.getItem("seeded")) { localStorage.setItem("sb-ibuoklisbfeomrtjedui-auth-token", JSON.stringify(s)); sessionStorage.setItem("seeded", "1"); } }, F.session(UID, "t@example.com"));
      const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
      await p.goto("http://" + HOST + "/profile/?view=settings"); await sleep(3000);
      const tag = HOST + ", ACCOUNTS_LIVE on, PHOTOS_LIVE " + (photos ? "on" : "off");
      const flag = await p.evaluate(() => ({ photos: window.BMAuth && window.BMAuth.photos, staging: window.BMAuth && window.BMAuth.staging, live: window.BM_PHOTOS_LIVE }));
      ok(flag.photos === photos && flag.staging === false && flag.live === photos, tag + ": BMAuth.photos is " + photos + " on the production site (" + JSON.stringify(flag) + ")");
      await p.click('[data-act="delete"]').catch(() => {}); await p.waitForSelector(SHEET + " #pf-confirm", { timeout: 6000 }).catch(() => {}); await sleep(400);
      const warn = await text(p, SHEET + " .pf-zap .mb-body");
      ok(/^This permanently deletes your account and everything in it: saved results, weigh-ins with their notes and tags, your goals/.test(warn)
        && /body measurements/.test(warn) === photos && /progress photos/.test(warn) === photos,
        tag + ": the Settings sheet " + (photos ? "lists 'body measurements' and 'progress photos'" : "names neither 'body measurements' nor 'progress photos'") + " (" + warn + ")");
      ok(!errors.length, tag + ": no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
      await ctx.close();
    }
  } catch (e) { ok(false, "live-host part crashed: " + (e && e.stack || e)); }
  await lb.close();
  t.done();
})();

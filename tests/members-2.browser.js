// Members beta (private preview), part 2 of 2 (sections 15-19 and the live XP toasts): account deletion, signing out
// and Download my data, stored text shown as text, Settings, editing your profile, time zones, and XP toasts on the
// live site. Part 1 is tests/members.browser.js (sections 1-14); the two run side by side in the members shard.
// Synthetic data on an in-memory stand-in for the staging database (tests/members-harness.js). Never contacts a real project.
// Needs the site served on BASE (default http://localhost:8765). Run: node tests/members-2.browser.js
const { chromium } = require("playwright");
const NN = require("./lib/no-network.js"); NN.guard(chromium);   // every request stays on this machine (F12)
const { member, SEEDS, R, day, BASE } = require("./members-harness");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today = () => day(0);

// the same weigh-in helpers as tests/members.browser.js
async function openLog(p) { await p.locator("[data-act=log], [data-act=sheet]").first().click(); await p.waitForSelector("dialog.mb-sheet[open] form", { timeout: 5000 }); await sleep(700); }
async function submitLog(p) { await p.click("dialog.mb-sheet[open] button[type=submit]"); }
const rowsFor = (db, d) => db.weight_log.filter((w) => w.logged_on === d);

(async () => {
  const b = await chromium.launch();

  console.log("15. Account deletion (one flow for Settings and the invite card), signing out, and Download my data");
  {
    // the contact address in the copy: the one members.js falls back to when the legal module isn't on the page
    const MAIL = (require("fs").readFileSync(require("path").join(__dirname, "../assets/js/members.js"), "utf8").match(/CONTACT_EMAIL\) \|\| "([^"]+)"/) || [])[1];
    const COPY = {
      nothing: "Couldn't delete your account just now. Nothing was removed. Try again, or email " + MAIL + ".",
      somePhotos: "Some of your photos were removed, but your account wasn't deleted. Try again, or email " + MAIL + ".",
      photosOnly: "Your photos were removed, but your account wasn't deleted. Try again to finish, or email " + MAIL + ".",
      signIn: "Your data was deleted, but we couldn't finish closing your sign-in. Try again to finish, or email " + MAIL + ".",
      offline: "You're offline. Check your connection and try again.",
      unsure: "We couldn't confirm what was removed. Your account wasn't deleted. Try again, or email " + MAIL + ".",
      unknown: "We couldn't confirm what was removed. Try again, or email " + MAIL + ".",
    };
    ok(/^[^@\s]+@[^@\s]+\.[a-z]+$/.test(MAIL || ""), "the deletion copy has a contact address");
    const tokenKeys = (p) => p.evaluate(() => Object.keys(localStorage).filter((k) => /^sb-.*-auth-token/.test(k)));
    const reports = (p) => p.evaluate(() => window.__rep || []);
    // what the page itself sends to Supabase (the endpoint's own calls never pass through the browser)
    const pageCalls = (p) => { const out = []; p.on("request", (r) => { const u = new URL(r.url()); if (/supabase\.co$/.test(u.hostname)) out.push(r.method() + " " + u.pathname); }); return out; };
    const report = (ctx) => ctx.addInitScript(() => { window.__rep = []; window.BMReport = (n, d) => window.__rep.push([n, d]); });
    async function openSheet(p, from) {
      if (from === "settings") { await p.goto(BASE + "/profile/?view=settings"); await sleep(2400); await p.click("[data-act=delete]"); }
      else { await p.click("[data-act=acct-delete]"); }
      await p.waitForSelector("dialog.mb-sheet[open] #pf-confirm", { timeout: 6000 }); await sleep(500);
    }
    async function confirm(p) {
      const yes = p.locator("dialog.mb-sheet[open] [data-act=acct-yes]");
      const before = await yes.isDisabled();
      await p.fill("dialog.mb-sheet[open] #pf-confirm", "delete");
      return { before, after: await yes.isDisabled() };
    }
    // one tap: waits until the flow has finished (the button is back, or the sheet is gone), the automatic second try included
    async function tryOnce(p) {
      await p.click("dialog.mb-sheet[open] [data-act=acct-yes]"); await sleep(300);
      await p.waitForFunction(() => { const y = document.querySelector("dialog.mb-sheet[open] [data-act=acct-yes]"); return !y || !y.disabled; }, null, { timeout: 8000 }).catch(() => {}); await sleep(300);
      return { text: ((await p.textContent("dialog.mb-sheet[open] .mb-err").catch(() => "")) || "").trim(), shown: await p.locator("dialog.mb-sheet[open] .mb-err").isVisible().catch(() => false),
        enabled: await p.locator("dialog.mb-sheet[open] [data-act=acct-yes]").isEnabled().catch(() => false), label: ((await p.textContent("dialog.mb-sheet[open] [data-act=acct-yes]").catch(() => "")) || "").trim() };
    }

    // a) Settings, an existing tester on the test site: the sheet says exactly what goes, from the one builder
    {
      const m = await member(b, { seed: "established", tester: true, reduced: true }); const p = m.page;
      await openSheet(p, "settings");
      const body = (await p.textContent("dialog.mb-sheet[open] .pf-zap .mb-body")).trim();
      const built = await p.evaluate(() => BMMembers.deleteWarning(BMAuth).then((h) => { const d = document.createElement("div"); d.innerHTML = h; return d.textContent; }));
      ok(body === built + " Download your data first.", "Settings: the delete sheet is deleteWarning(A) + 'Download your data first.' (" + body + ")");
      ok(body === "This permanently deletes your account and everything in it: saved results, weigh-ins with their notes and tags, your goals, body measurements, progress photos, habits and check-ins, your XP and XP rewards, your consent records and your name and character. It can\u2019t be undone. Download your data first.",
        "Settings: test site + Habits tester: the list names photos, measurements, habits, check-ins and XP, and the consent records (X6), in order");
      ok(await p.getAttribute("dialog.mb-sheet[open] .pf-zap a.mb-link", "href") === "/profile/?view=privacy", "Settings: 'Download your data first' goes to Privacy & support");
      const c = await confirm(p);
      ok(c.before && !c.after, "the Delete button wakes only once DELETE is typed (case-insensitive)");
      ok(!m.errors.length, "Settings sheet: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    {
      const m = await member(b, { seed: "established", noHabits: true, reduced: true }); const p = m.page;
      await openSheet(p, "settings");
      const body = (await p.textContent("dialog.mb-sheet[open] .pf-zap .mb-body")).trim();
      ok(!/habits/i.test(body) && /progress photos/.test(body), "Settings, no Habits for this account: the list leaves Habits out (" + body.slice(64, 170) + ")");
      await m.ctx.close();
    }
    {
      // (P7) a removed Habits tester still has habit rows (habit_remove_tester deletes only the habit_testers row; RLS
      // hides them, delete_my_account removes them): when habit_me says has_data, the list names Habits; an account that
      // never had any doesn't; a server without has_data keeps the old answer (Habits only when allowed)
      const warn = async (o, rows) => {
        const m = await member(b, Object.assign({ seed: "established", tester: false, reduced: true }, o)); const p = m.page;
        if (rows) { m.db.habits.push({ id: "hrm1", user_id: m.sb.uid, name: "Walk", kind: "binary", cadence: "daily", archived_at: null });
          m.db.habit_entries.push({ habit_id: "hrm1", user_id: m.sb.uid, local_date: "2026-12-01", value: 1, skipped: false, version: 1 }); }
        await openSheet(p, "settings");
        const body = (await p.textContent("dialog.mb-sheet[open] .pf-zap .mb-body")).trim();
        const errs = m.errors.slice(); await m.ctx.close(); return { body, errs };
      };
      let w = await warn({ habitMeHasData: true }, true);
      ok(/habits and check-ins, your XP and XP rewards/.test(w.body) && !w.errs.length, "Settings, a removed Habits tester with habit data: the list names habits, check-ins and XP (" + w.body.slice(64, 200) + ")");
      w = await warn({ habitMeHasData: true }, false);
      ok(!/habits/i.test(w.body) && !w.errs.length, "Settings, an account that never had Habits: the list leaves Habits out (" + w.body.slice(64, 200) + ")");
      w = await warn({}, true);
      ok(!/habits/i.test(w.body) && !w.errs.length, "Settings, removed tester, server without habit_me.has_data: Habits only when allowed, as before (" + w.body.slice(64, 200) + ")");
    }
    {
      // habit_me never answers: after 2 s the warning is ready anyway, and lists Habits (never leaves anything out)
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
      await p.route("**/rest/v1/rpc/habit_me", () => {});   // the request never gets an answer
      await p.goto(m.BASE + "/profile/?view=settings"); await sleep(1500);
      const t0 = Date.now(); const html = await p.evaluate(() => BMMembers.deleteWarning(BMAuth)); const took = Date.now() - t0;
      ok(/habits and check-ins, your XP and XP rewards/.test(html) && took >= 1500 && took < 3500, "deleteWarning: no Habits answer within 2 s lists Habits anyway (" + took + " ms)");
      await m.ctx.close();
    }
    {
      // (C31) habit_me answers with an error, or the request fails outright: the answer is unknown, so the warning lists
      // Habits (as on a timeout) for an account that isn't a tester; a server without habit_me (404) still leaves it out
      const failedMe = async (how) => {
        const m = await member(b, { seed: "established", tester: false, reduced: true }); const p = m.page;
        if (how === "error") m.setRpcFail("habit_me", 99, 503);
        if (how === "abort") await p.route("**/rest/v1/rpc/habit_me", (r) => r.abort("connectionreset"));
        await p.goto(m.BASE + "/profile/?view=settings"); await sleep(1500);
        const html = await p.evaluate(() => BMMembers.deleteWarning(BMAuth));
        const errs = m.errors.slice(); await m.ctx.close(); return { html, errs };
      };
      let w = await failedMe("error");
      ok(/habits and check-ins, your XP and XP rewards/.test(w.html) && !w.errs.length, "deleteWarning: habit_me answers 503: the list names habits, check-ins and XP (" + w.html.slice(64, 220) + ")");
      w = await failedMe("abort");
      ok(/habits and check-ins, your XP and XP rewards/.test(w.html) && !w.errs.length, "deleteWarning: the habit_me request fails (no answer): the list names habits, check-ins and XP (" + w.html.slice(64, 220) + ")");
      w = await failedMe("none");
      ok(!/habits/i.test(w.html) && !w.errs.length, "deleteWarning: habit_me answers no access: Habits left out, as before (" + w.html.slice(64, 220) + ")");
    }
    {
      // (A21a) XP is named on its own, apart from habits: XP rewards (a weigh-in, a measurement, the profile, a first
      // result; habit_xp_rewards) are stored without any habit, so a removed tester can have XP and no habits. XP is
      // only ever stored while Habits is open to the account, and any XP row makes habit_me's has_data true, so an
      // account Habits was never open to has none (the line leaves it out), and every other answer names it (C31).
      const full = (mid) => "This permanently deletes your account and everything in it: saved results, weigh-ins with their notes and tags, your goals, body measurements, progress photos, " +
        mid + "your consent records and your name and character. It can\u2019t be undone.";
      const XP = "habits and check-ins, your XP and XP rewards, ";
      const warning = async (o, setup) => {
        const m = await member(b, Object.assign({ seed: "established", reduced: true }, o)); const p = m.page;
        const pre = setup ? await setup(m) : null;
        await p.goto(m.BASE + "/profile/?view=settings"); await sleep(1500);
        const text = await p.evaluate(() => BMMembers.deleteWarning(BMAuth).then((h) => { const d = document.createElement("div"); d.innerHTML = h; return d.textContent; }));
        const errs = m.errors.slice(); await m.ctx.close(); return { text, errs, pre };
      };
      let w = await warning({ noHabits: true });
      ok(w.text === full("") && !w.errs.length, "deleteWarning, no Habits for this account: no habits and no XP named, since none can be stored ('" + w.text + "')");
      w = await warning({ tester: true });
      ok(w.text === full(XP) && !w.errs.length, "deleteWarning, Habits allowed: habits and check-ins, then XP and XP rewards on their own ('" + w.text + "')");
      w = await warning({ tester: false, habitMeHasData: true }, (m) => {
        (m.db.habit_xp_rewards = m.db.habit_xp_rewards || []).push({ user_id: m.sb.uid, kind: "weight", period: day(2), local_date: day(2), base: 10, xp: 10, policy: 2 });
        return ["habits", "habit_entries", "habit_settings"].every((t) => !(m.db[t] || []).some((r) => r.user_id === m.sb.uid));
      });
      ok(w.pre === true && w.text === full(XP) && !w.errs.length, "deleteWarning, a removed tester whose only Habits data is an XP reward (has_data): XP and XP rewards are named ('" + w.text + "')");
      w = await warning({ tester: false }, (m) => { m.setRpcFail("habit_me", 99, 503); return null; });
      ok(w.text === full(XP) && !w.errs.length, "deleteWarning, habit_me's answer unknown (503): habits, check-ins, XP and XP rewards are all named ('" + w.text + "')");
    }

    // b) every failure says what is true, re-enables the button and reports the stage; trying again finishes the job
    {
      const m = await member(b, { seed: "established", tester: true, reduced: true }); const p = m.page; const calls = pageCalls(p);
      await report(m.ctx);
      // a Habits tester with check-ins and XP (habit_xp_rewards included), so "every row is gone" covers those tables
      (m.db.habits = m.db.habits || []).push({ id: "hdel1", user_id: m.sb.uid, name: "Walk", kind: "binary", cadence: "daily", archived_at: null });
      (m.db.habit_entries = m.db.habit_entries || []).push({ habit_id: "hdel1", user_id: m.sb.uid, local_date: "2026-12-01", value: 1, skipped: false, version: 1 });
      (m.db.habit_xp_rewards = m.db.habit_xp_rewards || []).push({ user_id: m.sb.uid, kind: "weight", period: "2026-12-01", local_date: "2026-12-01", base: 10, xp: 10, policy: 1 });
      (m.db.habit_xp_awards = m.db.habit_xp_awards || []).push({ user_id: m.sb.uid, habit_id: "hdel1", local_date: "2026-12-01", xp: 35, policy: 1 });
      ok(["habits", "habit_entries", "habit_xp_rewards", "habit_xp_awards"].every((t) => (m.db[t] || []).some((r) => r.user_id === m.sb.uid)), "deletion fixture: the account has habits, check-ins and XP rows");
      await p.addInitScript((u) => { if (!sessionStorage.getItem("__lk")) { sessionStorage.setItem("__lk", "1"); localStorage.setItem("bm.habits.draft", "{}"); localStorage.setItem("bm.habitsView", "today"); sessionStorage.setItem("bm.habitsOk." + u, "1");
        localStorage.setItem("bm.saveQueue", JSON.stringify([{ owner: u, calculator: "tdee" }, { owner: "someone-else", calculator: "bmi" }])); localStorage.setItem("bm.unblockAt." + u, "1"); } }, m.sb.uid);
      await openSheet(p, "settings"); await confirm(p);
      // every answer here is a 5xx or no answer while online, so the page tries once more by itself: each tap sends two
      // requests, and the second answer is the one the copy describes (files removed by both tries are added up)
      const steps = [
        [[{ status: 502, body: { error: "wipe_failed", removed: 0 } }, { status: 502, body: { error: "wipe_failed", removed: 0 } }], COPY.nothing, "wipe_failed twice, nothing removed"],
        [[{ status: 502, body: { error: "delete_failed", removed: 0 } }, { status: 502, body: { error: "delete_failed", removed: 0 } }], COPY.nothing, "delete_failed twice, nothing removed"],
        // (P7) online with no answer twice: the request may have arrived, so whether the account went is unknown
        [[{ abort: true }, { abort: true }], COPY.unknown, "no answer twice (connection lost)"],
        [[{ status: 502, body: { error: "wipe_failed", removed: 1 } }, { status: 502, body: { error: "wipe_failed", removed: 2 } }], COPY.somePhotos, "wipe_failed after removing 1, then 2 files"],
        [[{ status: 502, body: { error: "delete_failed", removed: 0 } }, { status: 502, body: { error: "delete_failed", removed: 0 } }], COPY.photosOnly, "delete_failed, with 3 files removed by the taps before"],
        [[{ status: 502, body: { error: "auth_delete_failed", removed: 0 } }, { status: 502, body: { error: "auth_delete_failed", removed: 0 } }], COPY.signIn, "auth_delete_failed"],
      ];
      for (const [answers, want, what] of steps) {
        const sent0 = m.api.log.length;
        m.api.plan.push(...answers);
        const r = await tryOnce(p);
        ok(r.shown && r.text === want && r.enabled && r.label === "Delete my account" && m.api.log.length - sent0 === 2 && !m.api.plan.length, what + ": '" + r.text + "', the button is back (" + (m.api.log.length - sent0) + " requests)");
      }
      const rep = await reports(p);
      ok(JSON.stringify(rep.map((x) => x[0] + ":" + x[1].stage + ":" + x[1].status)) === JSON.stringify(["account_delete_retry:retry:502", "account_delete:wipe_failed:502", "account_delete_retry:retry:502", "account_delete:delete_failed:502", "account_delete_retry:retry:0", "account_delete:network:0",
        "account_delete_retry:retry:502", "account_delete:wipe_failed:502", "account_delete_retry:retry:502", "account_delete:delete_failed:502", "account_delete_retry:retry:502", "account_delete:auth_delete_failed:502"]),
        "every failure calls BMReport('account_delete', {stage, status}), each automatic retry BMReport('account_delete_retry') " + JSON.stringify(rep.map((x) => x[1])));
      ok(rep.every((x) => JSON.stringify(Object.keys(x[1]).sort()) === '["stage","status"]' && typeof x[1].stage === "string" && typeof x[1].status === "number") && !JSON.stringify(rep).includes(m.sb.uid) && !/@|Bearer|ey[A-Za-z0-9_-]{10}/.test(JSON.stringify(rep)),
        "the reports carry the stage and status only: no account id, email or token");
      ok(m.db.weight_log.length > 0 && !m.sb.deleted.has(m.sb.uid) && (await tokenKeys(p)).length === 1, "after the failures nothing local or remote was cleared (still signed in, rows still there)");
      // the real endpoint now: the account and its rows go, the page lands on the home page with the toast
      const before = m.api.log.length;
      await p.click("dialog.mb-sheet[open] [data-act=acct-yes]");
      await p.waitForURL(m.BASE + "/", { timeout: 8000 }).catch(() => {}); await sleep(900);
      const sent = m.api.log.slice(before);
      ok(new URL(p.url()).pathname === "/" && sent.length === 1 && sent[0].path === "/api/account/delete" && sent[0].status === 200 && /^Bearer ey/.test(sent[0].auth || ""), "trying again: one POST /api/account/delete with the session's token, 200, then the home page");
      ok(!m.log.some((x) => /\/storage\/v1\//.test(x.path)), "Photos off on the server (PHOTOS_LIVE unset): the deletion never touched Storage");
      const leftIn = Object.keys(m.db).filter((t) => Array.isArray(m.db[t]) && m.db[t].some((r) => r.user_id === m.sb.uid));
      ok(m.sb.deleted.has(m.sb.uid) && !leftIn.length, "the account and every row of it are gone, in every table (left: " + (leftIn.join(", ") || "none") + ")");
      ok(/Your account and all your data were deleted\./.test(await p.textContent(".bm-toast").catch(() => "")), "the home page says 'Your account and all your data were deleted.'");
      const left = await p.evaluate(() => ({ keys: Object.keys(localStorage), ss: Object.keys(sessionStorage), q: localStorage.getItem("bm.saveQueue") }));
      ok(!left.keys.some((k) => /^sb-.*-auth-token|^bm\.habits|^bm\.unblockAt\.|^bm\.resume$|^bm\.pendingDelete$/.test(k)) && !left.ss.some((k) => /^bm\.habitsOk\./.test(k)), "nothing of the account is left in this browser (" + left.keys.join(",") + " | " + left.ss.join(",") + ")");
      ok(left.q === null || JSON.parse(left.q).every((x) => x.owner !== m.sb.uid), "unsent saves of the account are gone (" + left.q + ")");
      ok(!calls.some((c) => /delete_my_account|\/storage\/v1\/|admin\/users/.test(c)), "the page itself never calls delete_my_account, Storage or the admin API (" + calls.filter((c) => /rpc|storage|admin/.test(c)).join(", ") + ")");
      ok(!m.errors.length, "deletion with failures: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    {
      // after "couldn't finish closing your sign-in" the account is already gone: the next try's 401 means done
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
      await openSheet(p, "settings"); await confirm(p);
      m.api.plan.push({ status: 502, body: { error: "auth_delete_failed", removed: 0 } }, { status: 502, body: { error: "auth_delete_failed", removed: 0 } });   // the automatic second try too
      const r = await tryOnce(p);
      ok(r.text === COPY.signIn, "auth_delete_failed: the sign-in copy");
      m.api.plan.push({ status: 401, body: { error: "unauthorized" } });
      await p.click("dialog.mb-sheet[open] [data-act=acct-yes]"); await p.waitForURL(m.BASE + "/", { timeout: 8000 }).catch(() => {}); await sleep(700);
      ok(new URL(p.url()).pathname === "/" && (await tokenKeys(p)).length === 0, "the try after it answers 401: treated as finished, signed out, home page");
      await m.ctx.close();
    }
    {
      // the same within one tap: auth_delete_failed, then the automatic second try answers 401 (a server without the
      // local token check): the account is gone, so that is finished too
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
      await openSheet(p, "settings"); await confirm(p);
      m.api.plan.push({ status: 502, body: { error: "auth_delete_failed", removed: 0 } }, { status: 401, body: { error: "unauthorized" } });
      await p.click("dialog.mb-sheet[open] [data-act=acct-yes]"); await p.waitForURL(m.BASE + "/", { timeout: 8000 }).catch(() => {}); await sleep(700);
      ok(new URL(p.url()).pathname === "/" && (await tokenKeys(p)).length === 0 && !m.api.plan.length, "auth_delete_failed then 401 on the automatic second try: finished, signed out, home page");
      await m.ctx.close();
    }
    {
      // a plain 401 without the earlier sign-in failure is a failure (nothing removed), not a success, and is never
      // tried again by itself; nor is any other 4xx, even one that isn't JSON
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
      await openSheet(p, "settings"); await confirm(p);
      let sent0 = m.api.log.length;
      m.api.plan.push({ status: 401, body: { error: "unauthorized" } });
      const r = await tryOnce(p);
      ok(r.text === COPY.nothing && new URL(p.url()).pathname === "/profile/" && (await tokenKeys(p)).length === 1, "401 on a first try: 'Nothing was removed', still here and signed in");
      ok(m.api.log.length - sent0 === 1, "a 401 is not tried again automatically (" + (m.api.log.length - sent0) + " request)");
      sent0 = m.api.log.length;
      m.api.plan.push({ status: 403, text: "<html><body>Forbidden</body></html>", contentType: "text/html" });
      const r2 = await tryOnce(p);
      ok(r2.text === COPY.nothing && m.api.log.length - sent0 === 1 && !m.sb.deleted.has(m.sb.uid), "a 403 HTML page: 'Nothing was removed', not tried again (" + (m.api.log.length - sent0) + " request)");
      await m.ctx.close();
    }
    {
      // the first answer is a gateway's HTML timeout page (504): the page tries once more by itself, the server says
      // it's done (already:true, the first try had finished the job), and the deletion completes with the usual toast
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page; const seen = [];
      await m.ctx.exposeFunction("__repNode", (n, d) => { seen.push([n, d]); });
      await m.ctx.addInitScript(() => { window.BMReport = (n, d) => window.__repNode(n, d); });
      await openSheet(p, "settings"); await confirm(p);
      const sent0 = m.api.log.length;
      m.api.plan.push({ status: 504, text: "<!doctype html><html><body>An error occurred with your deployment. FUNCTION_INVOCATION_TIMEOUT</body></html>", contentType: "text/html" },
        { status: 200, body: { deleted: true, removed: 0, already: true } });
      await p.click("dialog.mb-sheet[open] [data-act=acct-yes]");
      await p.waitForURL(m.BASE + "/", { timeout: 8000 }).catch(() => {}); await sleep(900);
      ok(new URL(p.url()).pathname === "/" && m.api.log.length - sent0 === 2 && m.api.log[sent0].status === 504 && m.api.log[sent0 + 1].status === 200, "504 HTML, then {deleted:true}: two requests, then the home page (" + m.api.log.slice(sent0).map((x) => x.status).join(",") + ")");
      ok(/Your account and all your data were deleted\./.test(await p.textContent(".bm-toast").catch(() => "")) && (await tokenKeys(p)).length === 0, "  the success toast, and signed out");
      ok(JSON.stringify(seen) === '[["account_delete_retry",{"stage":"retry","status":504}]]', "  the timed-out first try is reported once, as {stage:'retry', status:504} (" + JSON.stringify(seen) + ")");
      await m.ctx.close();
    }
    {
      // the same against the real endpoint: the first try really deletes the account but the page gets a gateway's 504
      // page; the automatic second try carries a session token (HS256 here) whose account is gone, Auth answers
      // user_not_found, and the server says already:true, so the page finishes (never 'Nothing was removed')
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
      await openSheet(p, "settings"); await confirm(p);
      const sent0 = m.api.log.length;
      m.api.plan.push({ run: true, status: 504, text: "<!doctype html><html><body>FUNCTION_INVOCATION_TIMEOUT</body></html>", contentType: "text/html" });
      await p.click("dialog.mb-sheet[open] [data-act=acct-yes]");
      await p.waitForURL(m.BASE + "/", { timeout: 8000 }).catch(() => {}); await sleep(900);
      const sent = m.api.log.slice(sent0), second = (() => { try { return JSON.parse(sent[1].body); } catch { return {}; } })();
      ok(m.sb.deleted.has(m.sb.uid) && sent.length === 2 && sent[0].status === 504 && sent[1].status === 200 && second.already === true, "real endpoint, first answer lost (504 HTML) after the work was done: the second try answers 200 already:true (" + sent.map((x) => x.status + " " + x.body.slice(0, 60)).join(" | ") + ")");
      ok(new URL(p.url()).pathname === "/" && /Your account and all your data were deleted\./.test(await p.textContent(".bm-toast").catch(() => "")) && (await tokenKeys(p)).length === 0, "  the success toast on the home page, signed out (not 'Nothing was removed')");
      await m.ctx.close();
    }
    {
      // (P7, copy approved by Tony 2026-12-19) the first answer is unknown (a gateway's 504 HTML page: the first try may
      // have removed photos), the automatic second try fails with removed 0. With Photos on nobody can say nothing was
      // removed, so the 'couldn't confirm' line shows; with Photos off nothing could have been removed: the usual line
      const GATEWAY = { status: 504, text: "<!doctype html><html><body>FUNCTION_INVOCATION_TIMEOUT</body></html>", contentType: "text/html" };
      const unknownThenFail = async (photos, second) => {
        const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
        if (!photos) await m.ctx.addInitScript(() => { let v; Object.defineProperty(window, "BMAuth", { configurable: true, get() { return v; }, set(x) { if (x && typeof x === "object") x.photos = false; v = x; } }); });
        await openSheet(p, "settings"); await confirm(p);
        const sent0 = m.api.log.length;
        m.api.plan.push(Object.assign({}, GATEWAY), second || { status: 502, body: { error: "delete_failed", removed: 0 } });
        const r = await tryOnce(p);
        const out = { r, n: m.api.log.length - sent0, photos: await p.evaluate(() => window.BMAuth.photos), left: m.api.plan.length, here: new URL(p.url()).pathname, errs: m.errors.slice() };
        await m.ctx.close(); return out;
      };
      let u = await unknownThenFail(true);
      ok(u.photos === true && u.r.shown && u.r.text === COPY.unsure && u.r.enabled && u.n === 2 && !u.left && u.here === "/profile/" && !u.errs.length,
        "Photos on, 504 HTML then {error:'delete_failed', removed:0}: '" + u.r.text + "' (" + u.n + " requests, button back)");
      u = await unknownThenFail(false);
      ok(u.photos === false && u.r.shown && u.r.text === COPY.nothing && u.r.enabled && u.n === 2 && !u.left && !u.errs.length,
        "Photos off, 504 HTML then {error:'delete_failed', removed:0}: 'Nothing was removed' as before ('" + u.r.text + "', " + u.n + " requests)");
      // the second try says nothing usable either (a second gateway page, or a 500 with no body): whether the account
      // itself went is unknown, with Photos on or off, so (P7, the lead's copy) the line claims nothing: never 'Nothing was
      // removed' and never "Your account wasn't deleted"
      u = await unknownThenFail(true, Object.assign({}, GATEWAY));
      ok(u.photos === true && u.r.shown && u.r.text === COPY.unknown && u.r.enabled && u.n === 2 && !u.left && !u.errs.length,
        "Photos on, 504 HTML twice: '" + u.r.text + "' (" + u.n + " requests, button back)");
      u = await unknownThenFail(true, { status: 500, body: {} });
      ok(u.photos === true && u.r.shown && u.r.text === COPY.unknown && u.r.enabled && u.n === 2 && !u.left && !u.errs.length,
        "Photos on, 504 HTML then 500 {}: '" + u.r.text + "' (" + u.n + " requests, button back)");
      u = await unknownThenFail(false, Object.assign({}, GATEWAY));
      ok(u.photos === false && u.r.shown && u.r.text === COPY.unknown && u.r.enabled && u.n === 2 && !u.left && !u.errs.length,
        "Photos off, 504 HTML twice: '" + u.r.text + "', not 'Nothing was removed' (" + u.n + " requests)");
    }
    {
      // the device says it is offline (navigator.onLine false) and the request gets no answer: not tried again, the
      // offline copy shows (Playwright still routes requests while offline, so the one try is scripted to get no answer)
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page; await report(m.ctx);
      await openSheet(p, "settings"); await confirm(p);
      const sent0 = m.api.log.length;
      m.api.plan.push({ abort: true }, { status: 200, body: { deleted: true, removed: 0 } });   // the second answer must never be asked for
      await m.ctx.setOffline(true);
      const r = await tryOnce(p);
      const rep = await reports(p);
      await m.ctx.setOffline(false);
      ok(r.text === COPY.offline && r.enabled && m.api.log.length - sent0 === 1 && m.api.plan.length === 1 && JSON.stringify(rep.map((x) => x[1].stage)) === '["network"]', "offline: the offline copy, one request, no second try (" + JSON.stringify(rep.map((x) => x[1])) + ", " + (m.api.log.length - sent0) + " request)");
      await m.ctx.close();
    }
    {
      // window.BMReport throwing never breaks the flow: the copy still shows and the page has no errors
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
      await m.ctx.addInitScript(() => { window.BMReport = () => { throw new Error("monitor down"); }; });
      await openSheet(p, "settings"); await confirm(p);
      m.api.plan.push({ status: 503, body: { error: "delete_failed", removed: 0 } }, { status: 502, body: { error: "delete_failed", removed: 0 } });
      const r = await tryOnce(p);
      ok(r.text === COPY.nothing && r.enabled && !m.errors.length, "a BMReport that throws: the copy still shows, no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }

    // c) the invite card (signed in, not in the beta): it can delete the account too, with the same flow
    {
      const m = await member(b, { seed: "established", member: false, reduced: true }); const p = m.page;
      await p.goto(m.BASE + "/profile/"); await sleep(2400);
      const btn = p.locator(".mb-invite [data-act=acct-delete]");
      const box = await btn.boundingBox().catch(() => null);
      ok((await btn.count()) === 1 && (await btn.textContent()).trim() === "Delete my account and data" && box && box.height >= 48, "invite card: 'Delete my account and data', " + (box ? Math.round(box.height) : 0) + "px tall");
      await openSheet(p, "invite");
      const body = (await p.textContent("dialog.mb-sheet[open] .pf-zap .mb-body")).trim();
      ok(/^This permanently deletes your account and everything in it: /.test(body) && !/Download your data first/.test(body), "invite card: the same warning, without the download link (" + body.slice(0, 80) + "...)");
      await confirm(p);
      const before = m.api.log.length;
      await p.click("dialog.mb-sheet[open] [data-act=acct-yes]"); await p.waitForURL(m.BASE + "/", { timeout: 8000 }).catch(() => {}); await sleep(800);
      ok(m.api.log.length - before === 1 && m.api.log[before].status === 200 && m.sb.deleted.has(m.sb.uid) && !m.db.weight_log.some((r) => r.user_id === m.sb.uid), "invite card: one POST /api/account/delete removes the account and its rows");
      ok(new URL(p.url()).pathname === "/" && (await tokenKeys(p)).length === 0, "invite card: signed out, on the home page");
      ok(!m.errors.length, "invite card deletion: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    {
      const m = await member(b, { seed: "established", memberDown: true, reduced: true }); const p = m.page;
      await p.goto(m.BASE + "/profile/"); await sleep(2400);
      ok(/couldn.t check your account/i.test(await p.textContent("body")) && (await p.locator("[data-act=acct-delete]").count()) === 0, "the 'couldn't check your account' card has no delete button");
      await m.ctx.close();
    }

    // d) signing out: hooks first (any may cancel), this device only, then nothing of the account stays in this browser
    {
      const m = await member(b, { seed: "established", tester: true, reduced: true }); const p = m.page; const calls = [];
      p.on("request", (r) => { if (/\/auth\/v1\/logout/.test(r.url())) calls.push(r.url()); });
      await p.addInitScript((u) => { if (!sessionStorage.getItem("__lk")) { sessionStorage.setItem("__lk", "1"); localStorage.setItem("bm.habits.draft", "{}"); sessionStorage.setItem("bm.habitsOk." + u, "1");
        localStorage.setItem("bm.weighins", JSON.stringify([{ date: "2026-01-01", weight: 180, unit: "lb" }])); localStorage.setItem("bm.weightSettings", "{}"); localStorage.setItem("bm.resume", "{}"); } }, m.sb.uid);
      await p.goto(m.BASE + "/profile/?view=settings"); await sleep(2400);
      await p.evaluate(() => { window.__order = []; window.BMHabitsBeforeSignOut = () => { __order.push("habits"); };
        BMAuth.beforeSignOut(() => { __order.push("one"); }); BMAuth.beforeSignOut(() => { __order.push("two"); return { cancel: true }; }); BMAuth.beforeSignOut(() => { __order.push("three"); }); });
      await p.click(".mb-btn[data-act=out]"); await sleep(1000);
      const o1 = await p.evaluate(() => __order.slice());
      ok(o1.join(",") === "habits,one,two" && calls.length === 0 && (await tokenKeys(p)).length === 1 && await p.locator(".mb-btn[data-act=out]").isEnabled() && new URL(p.url()).pathname === "/profile/",
        "a before-sign-out hook that cancels: hooks ran in order (" + o1.join(",") + "), still signed in, no sign-out request, the button is back");
      await p.goto(m.BASE + "/profile/?view=settings"); await sleep(2400);
      await p.evaluate(() => { const rec = (x) => { const o = JSON.parse(sessionStorage.getItem("__order") || "[]"); o.push(x); sessionStorage.setItem("__order", JSON.stringify(o)); };
        sessionStorage.removeItem("__order"); window.BMHabitsBeforeSignOut = () => { rec("habits"); }; BMAuth.beforeSignOut(() => { rec("one"); }); BMAuth.beforeSignOut(() => new Promise((r) => setTimeout(() => { rec("two"); r(); }, 50))); });
      await p.click(".mb-btn[data-act=out]"); await p.waitForURL(m.BASE + "/", { timeout: 8000 }).catch(() => {}); await sleep(800);
      const o2 = await p.evaluate(() => JSON.parse(sessionStorage.getItem("__order") || "[]"));
      ok(o2.join(",") === "habits,one,two", "Sign out: Habits' hook ran first, then the registered hooks in the order they were added (" + o2.join(",") + ")");
      ok(calls.length === 1 && /scope=local/.test(calls[0]), "Sign out: one sign-out request for this device only (" + (calls[0] || "none").replace(/^.*\/auth/, "/auth") + ")");
      const left = await p.evaluate(() => ({ keys: Object.keys(localStorage), ss: Object.keys(sessionStorage) }));
      ok(!left.keys.some((k) => /^sb-.*-auth-token|^bm\.habits|^bm\.resume$/.test(k)) && !left.ss.some((k) => /^bm\.habitsOk\./.test(k)), "after sign-out: no session, Habits keys or resume note left (" + left.keys.join(",") + ")");
      ok(left.keys.includes("bm.weighins") && left.keys.includes("bm.weightSettings"), "after sign-out: this device's own weigh-ins and weight settings stay");
      ok(!m.errors.length, "sign-out: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    {
      // Supabase can't be reached at sign-out: this browser still forgets the session
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
      await p.goto(m.BASE + "/profile/?view=settings"); await sleep(2400);
      await p.route("**/auth/v1/logout**", (r) => r.abort("internetdisconnected"));
      const r = await p.evaluate(() => BMAuth.signOut());
      ok(r && r.ok === true && (await tokenKeys(p)).length === 0, "sign-out with no connection: the session is removed from this browser anyway " + JSON.stringify(r));
      await m.ctx.close();
    }
    {
      // the Habits page's own Sign out (its "No access" screen) goes through the same sign-out: nothing of Habits stays
      // (testers mode, and this account is not a tester, so /habits/ shows the No access screen)
      const m = await member(b, { seed: "established", reduced: true, mode: "testers", tester: false }); const p = m.page;
      await p.addInitScript((u) => { if (!sessionStorage.getItem("__lk")) { sessionStorage.setItem("__lk", "1"); localStorage.setItem("bm.habits.draft", "{}"); localStorage.setItem("bm.habits.lv." + u, "x");
        sessionStorage.setItem("bm.habitsOk." + u, "0"); localStorage.setItem("bm.weighins", "[]"); } }, m.sb.uid);
      await p.goto(m.BASE + "/habits/"); await sleep(3000);
      await p.click("[data-act=signout]"); await sleep(2500);
      const left = await p.evaluate(() => ({ keys: Object.keys(localStorage), ss: Object.keys(sessionStorage) }));
      ok(!left.keys.some((k) => /^sb-.*-auth-token|^bm\.habits/.test(k)) && !left.ss.some((k) => /^bm\.habitsOk\./.test(k)) && left.keys.includes("bm.weighins"),
        "Habits page Sign out: no session or Habits keys left, this device's weigh-ins stay (" + left.keys.join(",") + " | " + left.ss.join(",") + ")");
      ok(!m.errors.length, "Habits sign-out: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }

    // e) Download my data: every row of every table, past 1,000 per table, as one JSON file
    {
      const many = () => { const s = SEEDS.established(); s.saved_results = []; for (let i = 0; i < 1500; i++) s.saved_results.push(Object.assign(R.tdee(i % 300), { id: "r-" + String(i).padStart(5, "0"), calculated_at: new Date(Date.now() - i * 3600000).toISOString() }));
        s.weight_log = []; for (let k = 0; k < 1200; k++) s.weight_log.push({ id: "w" + k, user_id: "U", logged_on: day(k), weight: 180 + (k % 7), unit: "lb", note: k === 5 ? "after holiday" : null, tags: k === 5 ? ["travel"] : [], updated_at: new Date().toISOString() });
        s.health_consents = [{ user_id: "U", version: 1, agreed_at: "2026-12-01T10:00:00.000Z" }]; return s; };
      const m = await member(b, { seed: many, tester: true, maxRows: 1000, reduced: true }); const p = m.page;
      await p.goto(m.BASE + "/profile/?view=privacy"); await sleep(2400);
      const row = p.locator("[data-act=export]"); const box = await require("./lib/hitbox").hitbox(p, "[data-act=export]").catch(() => null);
      ok((await row.textContent()).trim() === "Download my data" && box && box.h >= 48 && box.w >= 48, "Privacy & support: 'Download my data', hit box " + (box ? Math.round(box.w) + "x" + Math.round(box.h) : "none") + " (at least 48x48)");
      const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 15000 }).catch(() => null), row.click()]);
      const file = dl ? JSON.parse(require("fs").readFileSync(await dl.path(), "utf8")) : {};
      ok(dl && /^bodymath-data-\d{4}-\d{2}-\d{2}\.json$/.test(dl.suggestedFilename()), "the file is bodymath-data-<date>.json (" + (dl && dl.suggestedFilename()) + ")");
      ok((file.saved_results || []).length === 1500 && new Set(file.saved_results.map((x) => x.id)).size === 1500, "all 1,500 saved results are in it (" + (file.saved_results || []).length + ")");
      ok((file.weight_log || []).length === 1200 && file.weight_log.some((w) => w.note === "after holiday" && w.tags[0] === "travel"), "all 1,200 weigh-ins, with notes and tags (" + (file.weight_log || []).length + ")");
      ok(file.format === "bodymath-export-1" && file.profile && file.profile.user_id === m.sb.uid && file.account && file.account.email === "member@example.com", "it has the profile and the account (email)");
      ok(Array.isArray(file.health_consents) && file.health_consents.length === 1 && file.health_consents[0].agreed_at === "2026-12-01T10:00:00.000Z", "the seeded health consent record is in it (" + JSON.stringify(file.health_consents) + ")");
      ok(Array.isArray(file.body_measurements) && Array.isArray(file.progress_photos) && Array.isArray(file.habits) && Array.isArray(file.habit_entries), "with Photos and Habits on: measurements, photo details, habits and check-ins are in it");
      const reads = m.log.filter((x) => x.m === "GET" && (x.path === "/rest/v1/saved_results" || x.path === "/rest/v1/weight_log") && /limit=1000/.test(x.q));
      ok(reads.length >= 4, "read in pages of 1,000 (" + reads.length + " page reads)");
      ok((await p.textContent("#pf-export-status")).trim() === "Your data is downloading.", "the status line says 'Your data is downloading.'");
      ok(!JSON.stringify(file).includes("sb_publishable") && !JSON.stringify(file).includes("access_token"), "no keys or tokens in the file");
      ok(!m.errors.length, "export: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    {
      // a read fails (a 500: supabase-js itself retries a 503): an error line, a report, and the next try works
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page; await report(m.ctx);
      await p.goto(m.BASE + "/profile/?view=privacy"); await sleep(2400);
      m.setFail({ "weight_log:GET": { fail: 1, status: 500 } });
      await p.click("[data-act=export]"); await sleep(1500);
      const err = await p.locator("#pf-export-err").isVisible() ? (await p.textContent("#pf-export-err")).trim() : "";
      ok(err === "Couldn't prepare your data. Check your connection and try again." && (await reports(p)).some((x) => x[0] === "export"), "export fails: '" + err + "', reported");
      const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 10000 }).catch(() => null), p.click("[data-act=export]")]);
      ok(!!dl && !(await p.locator("#pf-export-err").isVisible()), "export: the next try downloads, the error line goes");
      await m.ctx.close();
    }
    {
      // in-app browsers (Instagram): no download link they would block; the file opens in a tab, and the page says how to save it
      const m = await member(b, { seed: "established", reduced: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 300.0.0.0" }); const p = m.page;
      await p.goto(m.BASE + "/profile/?view=privacy"); await sleep(2400);
      const popup = m.ctx.waitForEvent("page", { timeout: 6000 }).catch(() => null);
      let downloaded = false; p.on("download", () => { downloaded = true; });
      await p.click("[data-act=export]"); const tab = await popup; await sleep(800);
      ok((await p.textContent("#pf-export-status")).trim() === "Open this page in Safari or Chrome to download your data." && !downloaded && !!tab, "Instagram's browser: the file opens in a tab, the page says to open it in Safari or Chrome");
      ok(!m.errors.length, "in-app export: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    {
      // in-app browsers that can share files: the JSON goes to the share sheet (navigator.share({files})), no tab opens
      const m = await member(b, { seed: "established", reduced: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 300.0.0.0" }); const p = m.page;
      await m.ctx.addInitScript(() => { window.__shared = []; navigator.canShare = (d) => !!(d && d.files && d.files.length); navigator.share = (d) => { window.__shared.push(d.files.map((f) => f.name + ":" + f.type + ":" + f.size)); return Promise.resolve(); }; });
      await p.goto(m.BASE + "/profile/?view=privacy"); await sleep(2400);
      let tabs = 0; m.ctx.on("page", () => { tabs++; }); let downloaded = false; p.on("download", () => { downloaded = true; });
      await p.click("[data-act=export]"); await sleep(1500);
      const shared = await p.evaluate(() => window.__shared);
      ok(shared.length === 1 && /^bodymath-data-\d{4}-\d{2}-\d{2}\.json:application\/json:\d+$/.test(shared[0][0]) && !tabs && !downloaded, "Instagram's browser with file sharing: the JSON goes to navigator.share, no tab, no download (" + JSON.stringify(shared) + ")");
      ok(!m.errors.length, "in-app share export: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    {
      // a keyboard works it like any button: Space as well as Enter, and the address doesn't change
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
      await p.goto(m.BASE + "/profile/?view=privacy"); await sleep(2400);
      const tag = await p.evaluate(() => { const r = document.querySelector("[data-act=export]"); return r ? r.tagName + ":" + (r.getAttribute("role") || "") : ""; });
      await p.focus("[data-act=export]");
      const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 10000 }).catch(() => null), p.keyboard.press(" ")]);
      ok(tag === "BUTTON:" && !!dl && !/#/.test(p.url()), "'Download my data' is a real button: Space downloads, the address stays (" + tag + ", " + p.url().replace(m.BASE, "") + ")");
      await m.ctx.close();
    }
    {
      // every Habits and XP table the account can read is in the file: settings, schedule changes, paused weeks and the
      // weekly bonuses too. An account outside the Habits mode has no Habits or XP rows at all (H7: the XP reward
      // triggers store nothing for it, and every habit_* table answers only inside the mode)
      const seed = () => ({ profiles: [], saved_results: [], weight_log: [],
        habits: [{ id: "h1", user_id: "U", name: "Walk" }], habit_revisions: [{ habit_id: "h1", user_id: "U", effective_from: "2026-01-01", target: 1 }],
        habit_entries: [{ habit_id: "h1", user_id: "U", local_date: "2026-12-01", value: 1 }],
        habit_settings: [{ user_id: "U", time_zone: "Europe/London" }], habit_week_pauses: [{ habit_id: "h1", user_id: "U", week_start: "2026-11-30" }],
        habit_xp_accounts: [{ user_id: "U", xp_from: "2026-01-01" }], habit_xp_awards: [{ user_id: "U", habit_id: "h1", local_date: "2026-12-01", xp: 35, policy: 1 }],
        habit_xp_weeks: [{ user_id: "U", week_start: "2026-11-30", target: 3, bonus: 45, earned: true, policy: 1 }],
        habit_xp_rewards: [{ user_id: "U", kind: "weight", period: "2026-12-01", local_date: "2026-12-01", base: 10, xp: 10, policy: 1 }] });
      for (const tester of [true, false]) {
        const m = await member(b, { seed, tester, noHabits: !tester, reduced: true }); const p = m.page;
        await p.goto(m.BASE + "/profile/?view=privacy"); await sleep(2400);
        const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 15000 }).catch(() => null), p.click("[data-act=export]")]);
        const file = dl ? JSON.parse(require("fs").readFileSync(await dl.path(), "utf8")) : {};
        const want = tester ? ["habit_settings", "habits", "habit_revisions", "habit_entries", "habit_week_pauses", "habit_xp_accounts", "habit_xp_awards", "habit_xp_weeks", "habit_xp_rewards"] : [];
        const missing = want.filter((k) => !(Array.isArray(file[k]) ? file[k].length : file[k]));
        ok(!!dl && !missing.length && (tester || (!("habits" in file) && !Object.keys(file).some((k) => /^habit/.test(k) && (Array.isArray(file[k]) ? file[k].length : file[k])))), (tester ? "Habits tester" : "no Habits") + ": the file has " + (want.join(", ") || "no 'habits' key and no Habits or XP rows") + (missing.length ? " (missing " + missing.join(", ") + ")" : ""));
        if (tester) ok(file.habit_settings && file.habit_settings.time_zone === "Europe/London" && file.habit_xp_rewards[0].kind === "weight", "the Habits settings row and the weigh-in XP are the account's own");
        await m.ctx.close();
      }
    }
    {
      const m = await member(b, { seed: "established", signedIn: false, reduced: true }); const p = m.page;
      await p.goto(m.BASE + "/profile/?view=privacy"); await sleep(2400);
      ok((await p.locator("[data-act=export]").count()) === 0, "signed out: no 'Download my data' control");
      await m.ctx.close();
    }
  }


  console.log("16. Stored text is shown as text, never as markup (P8)");
  {
    // the same markup in every free-text field a member can store: the name, a result value, an input and a weigh-in note
    const X = "<img src=x onerror=window.__x=1>";
    const seed = () => {
      const s = SEEDS.established();
      s.profiles[0].display_name = X;
      const t = R.tdee(1); t.id = "r-xss-tdee"; t.results.r_tdee = X; t.inputs.weight = X;
      const pr = R.protein(1); pr.id = "r-xss-pro"; pr.inputs.weight = X;
      s.saved_results = [t, pr].concat(s.saved_results);
      s.weight_log[s.weight_log.length - 1].note = X;
      return s;
    };
    const m = await member(b, { seed, reduced: true }); const p = m.page;
    await p.addInitScript(() => { window.__x = undefined; });
    const state = () => p.evaluate((x) => ({ fired: window.__x !== undefined, img: !!document.querySelector('img[src="x"], img[onerror]'),
      text: document.body.innerText.includes(x) }), X);
    const seen = {};
    const check = async (label, mustShow) => {
      await sleep(300);
      const st = await state();
      seen[label] = st.text;
      ok(!st.fired && !st.img && (!mustShow || st.text), label + ": no element made from stored text, nothing ran" + (mustShow ? ", the text is shown as typed" : "")
        + (st.fired || st.img || (mustShow && !st.text) ? " (fired " + st.fired + ", img " + st.img + ", text " + st.text + ")" : ""));
    };
    await p.goto(m.BASE + "/profile/"); await sleep(2600);
    await check("/profile/ (the name)", true);
    // every history sheet on the home view (stats and goals)
    const hist = await p.locator("[data-hist]").evaluateAll((els) => els.map((e) => e.getAttribute("data-hist")));
    for (const h of hist) {
      await p.click(`[data-hist="${h}"]`).catch(() => {}); await sleep(500);
      await check("/profile/ history sheet " + h, false);
      await p.keyboard.press("Escape"); await sleep(300);
    }
    ok(hist.length > 0, "the home view has history sheets to open (" + hist.join(", ") + ")");
    for (const v of ["goals", "results", "settings", "privacy"]) {
      await p.goto(m.BASE + "/profile/?view=" + v); await sleep(2200);
      await check("/profile/?view=" + v, false);
    }
    // the result sheets on the History list, including the two carrying the markup
    await p.goto(m.BASE + "/profile/?view=results"); await sleep(2200);
    const res = await p.locator(".mb-row[data-res]").evaluateAll((els) => els.map((e) => e.getAttribute("data-res")));
    let shownInSheet = false;
    for (const id of res) {
      await p.click(`.mb-row[data-res="${id}"]`); await sleep(500);
      await check("result sheet " + id, false);
      if (/xss/.test(id) && seen["result sheet " + id]) shownInSheet = true;
      await p.keyboard.press("Escape"); await sleep(300);
    }
    ok(res.includes("r-xss-tdee") && res.includes("r-xss-pro") && shownInSheet, "the result sheets with markup in a value or an input open and show it as text");
    await p.goto(m.BASE + "/profile/character/"); await sleep(2200);
    const nameField = await p.inputValue("#pf-name").catch(() => null);
    await check("/profile/character/", false);
    ok(nameField === X, "the name field holds the stored name as plain text" + (nameField !== X ? " (" + nameField + ")" : ""));
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2400);
    await check("/trending-weight-tracker/", false);
    await p.goto(m.BASE + "/trending-weight-tracker/?view=logbook"); await sleep(2400);
    await check("/trending-weight-tracker/?view=logbook (the note)", true);
    ok(!m.errors.length, "markup in stored fields: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }
  console.log("17. Settings and sign-out (P6): this device only, honest results, analytics reset, units, email, legal rows, sizes");
  {
    const { targets48 } = require("./lib/hitbox");
    const KEY = "sb-bmreview-auth-token";
    const tokenKeys = (p) => p.evaluate(() => Object.keys(localStorage).filter((k) => /^sb-.*-auth-token/.test(k)));
    const phKeys = (p) => p.evaluate(() => [localStorage, sessionStorage].flatMap((s) => Object.keys(s)).filter((k) => /^ph_/.test(k)));
    const logouts = (p) => { const out = []; p.on("request", (r) => { if (/\/auth\/v1\/logout/.test(r.url())) out.push(r.url()); }); return out; };
    const toastText = (p) => p.evaluate(() => { const t = document.querySelector(".bm-toast"); return t && t.classList.contains("on") ? t.textContent : ""; });
    // a) Settings, no connection at sign-out: the session still leaves this browser, the page goes home signed out and
    //    says so there (the message is carried over the page change). Analytics never loads on Settings (D21-A).
    {
      const m = await member(b, { seed: "established", tester: true, reduced: true }); const p = m.page; const calls = logouts(p);
      await p.addInitScript(() => {
        if (/^\/profile/.test(location.pathname)) { let v; Object.defineProperty(window, "posthog", { configurable: true, get: () => v, set: (x) => { v = x; sessionStorage.setItem("__phSeen", location.pathname); } }); }
        if (!sessionStorage.getItem("__hk")) { sessionStorage.setItem("__hk", "1"); localStorage.setItem("bm.habits.draft", "{}"); sessionStorage.setItem("bm.habitsOk.x", "1"); }
      });
      await p.goto(m.BASE + "/profile/?view=settings"); await sleep(2400);
      await p.route("**/auth/v1/logout**", (r) => r.abort("internetdisconnected"));
      const before = await p.evaluate(() => typeof window.posthog);
      await p.click(".mb-btn[data-act=out]"); await p.waitForURL(m.BASE + "/", { timeout: 8000 }).catch(() => {}); await sleep(700);
      const toast = await toastText(p);
      ok(new URL(p.url()).pathname === "/" && (await tokenKeys(p)).length === 0, "Settings sign-out offline: on / with no session token left (" + p.url() + ")");
      ok(toast === "Signed out on this device.", "Settings sign-out: the message is shown after the page change ('" + toast + "')");
      ok(await p.evaluate(() => !!window.BMAuth && !BMAuth.user()) && (await p.locator(".bm-acct.in").count()) === 0, "Settings sign-out: home is in the signed-out state");
      ok(calls.length === 1 && /scope=local/.test(calls[0]), "Settings sign-out: one request, this device only (" + (calls[0] || "none").replace(/^.*\/auth/, "/auth") + ")");
      const hk = await p.evaluate(() => ({ l: Object.keys(localStorage).filter((k) => /^bm\.habits/.test(k)), s: Object.keys(sessionStorage).filter((k) => /^bm\.habitsOk\./.test(k)) }));
      ok(!hk.l.length && !hk.s.length, "Settings sign-out: no Habits keys left (" + hk.l.concat(hk.s).join(",") + ")");
      ok(before === "undefined" && !(await p.evaluate(() => sessionStorage.getItem("__phSeen"))) && !(await phKeys(p)).length, "Settings (D21-A): no analytics on the page at any point, and no ph_ keys after sign-out");
      ok(!m.errors.length, "Settings sign-out: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    // b) Settings: the session can't be removed from this browser: no false 'signed out', the button comes back
    {
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
      await p.goto(m.BASE + "/profile/?view=settings"); await sleep(2400);
      await p.route("**/auth/v1/logout**", (r) => r.abort("internetdisconnected"));
      await p.evaluate((k) => { const rm = Storage.prototype.removeItem; Storage.prototype.removeItem = function (x) { if (x === k) return; return rm.call(this, x); }; }, KEY);
      await p.click(".mb-btn[data-act=out]"); await sleep(1500);
      const toast = await toastText(p);
      ok(new URL(p.url()).pathname === "/profile/" && toast === "Couldn't sign out. Try again." && await p.locator(".mb-btn[data-act=out]").isEnabled(),
        "Settings: when the session stays in this browser, it says so ('" + toast + "') and Sign out works again");
      const still = await p.evaluate((k) => ({ token: !!localStorage.getItem(k), carried: sessionStorage.getItem("bm.toast"), view: !!document.querySelector(".mb-btn[data-act=out]") }), KEY);
      ok(still.token && still.view && !still.carried, "Settings: the session is still here and nothing claims success (Settings stays, no carried message) " + JSON.stringify(still));
      await m.ctx.close();
    }
    // c) the header account menu on a calculator, where analytics loads: one reset(), the message in place, no ph_ keys
    {
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page; const calls = logouts(p);
      await p.route("**/ingest/**", (r) => r.fulfill({ contentType: "application/javascript", body: "window.__phReset=0;window.posthog={init(){},register(){},capture(){},reset(){window.__phReset++},get_distinct_id(){return 'anon'}};" }));
      await p.goto(m.BASE + "/calorie-calculator-tdee/"); await sleep(2600);
      const loaded = await p.evaluate(() => typeof window.__phReset === "number");
      // a hook that cancels: nothing happens (no request, no message, still signed in)
      await p.evaluate(() => { window.__cancel = true; BMAuth.beforeSignOut(() => (window.__cancel ? { cancel: true } : null)); });
      await p.click(".bm-acct-btn"); await sleep(300); await p.click(".bm-acct-menu [data-act=out]"); await sleep(1000);
      ok(calls.length === 0 && (await tokenKeys(p)).length === 1 && (await toastText(p)) === "" && await p.evaluate(() => window.__phReset === 0),
        "menu: a cancelling hook leaves the session, sends nothing and shows no message");
      await p.evaluate(() => { window.__cancel = false; });
      await p.click(".bm-acct-btn"); await sleep(300); await p.click(".bm-acct-menu [data-act=out]"); await sleep(1200);
      const toast = await toastText(p);
      ok(loaded && await p.evaluate(() => window.__phReset) === 1, "menu sign-out on a calculator: analytics identity reset once (" + (await p.evaluate(() => window.__phReset)) + ")");
      ok(toast === "Signed out on this device." && (await tokenKeys(p)).length === 0 && new URL(p.url()).pathname === "/calorie-calculator-tdee/", "menu sign-out: '" + toast + "' in place, no session left");
      ok(calls.length === 1 && /scope=local/.test(calls[0]) && !(await phKeys(p)).length, "menu sign-out: this device only, no ph_ storage keys");
      ok(!m.errors.length, "menu sign-out: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    // d) the units switch: disabled while saving, focus stays, an honest revert when the save fails
    {
      const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
      await p.goto(m.BASE + "/profile/?view=settings"); await sleep(2400);
      m.setSlow(1200); m.setFail({ "profiles:POST": 1, "profiles:PATCH": 1 });
      await p.focus("[data-unit=kg]"); await p.keyboard.press("Enter"); await sleep(250);
      const mid = await p.evaluate(() => ({ dis: [...document.querySelectorAll("[data-unit]")].map((x) => x.getAttribute("aria-disabled")), kg: document.querySelector("[data-unit=kg]").getAttribute("aria-pressed") }));
      await p.evaluate(() => document.querySelector("[data-unit=lb]").click());   // a second tap while saving (focus stays on kg)
      await sleep(1800); m.setSlow(0);
      const after = await p.evaluate(() => ({ lb: document.querySelector("[data-unit=lb]").getAttribute("aria-pressed"), kg: document.querySelector("[data-unit=kg]").getAttribute("aria-pressed"), act: document.activeElement && document.activeElement.dataset.unit, dis: [...document.querySelectorAll("[data-unit]")].map((x) => x.getAttribute("aria-disabled")) }));
      ok(mid.dis.join() === "true,true" && mid.kg === "true", "units: both buttons disabled while saving (" + mid.dis.join() + ")");
      ok(after.lb === "true" && after.kg === "false", "units: a failed save goes back to lb (lb " + after.lb + ", kg " + after.kg + ")");
      ok((await toastText(p)) === "Couldn't change units. Check your connection and try again.", "units: the failure message ('" + (await toastText(p)) + "')");
      ok(after.act === "kg" && after.dis.every((x) => x !== "true"), "units: focus stays on the units button (" + after.act + ") and the switch works again");
      const posts = m.log.filter((x) => x.path === "/rest/v1/profiles" && (x.m === "POST" || x.m === "PATCH")).length;
      ok(posts === 1, "units: a tap while saving sends nothing more (" + posts + " write)");
      await p.keyboard.press("Enter"); await sleep(900);
      ok(await p.getAttribute("[data-unit=kg]", "aria-pressed") === "true" && m.db.profiles[0].preferred_unit === "kg" && /Weights will show in kg/.test(await toastText(p)), "units: trying again saves kg");
      ok(!m.errors.length, "units: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    // e) who is signed in, as text (an address with markup in it stays text)
    for (const [prov, how] of [["google", "Signed in with Google"], ["email", "Signed in with email"]]) {
      const m = await member(b, { seed: "established", reduced: true, provider: prov, email: "<b>x</b>@example.com" }); const p = m.page;
      await p.goto(m.BASE + "/profile/?view=settings"); await sleep(2400);
      const t = await p.evaluate(() => { const e = document.querySelector("#pf-signedin"); return e ? { text: e.textContent, b: e.querySelectorAll("b").length } : null; });
      ok(t && t.text === how + " \u00b7 <b>x</b>@example.com" && t.b === 0, "Settings shows '" + how + " · <email>' as text (" + (t && t.text) + ")");
      await m.ctx.close();
    }
    // f) 48px targets on Settings and Privacy & support; the legal rows link the agreed pages, which exist
    for (const w of [390, 1280]) {
      const m = await member(b, { seed: "established", reduced: true, width: w, dpr: 1 }); const p = m.page;
      await p.goto(m.BASE + "/profile/?view=settings"); await sleep(2400);
      const s = await targets48(p, "#profile");
      const named = s.boxes.filter((x) => /lb'|kg'|sign out|delete account/i.test(x.name)).length;
      const unitOverlap = s.overlaps.filter((o) => o.some((n) => /'(lb|kg)'/.test(n)));
      ok(!s.small.length && named >= 4 && !unitOverlap.length, w + "px Settings: every control at least 48x48 (units, Sign out, Delete account) " + s.small.join("; "));
      await p.goto(m.BASE + "/profile/?view=privacy"); await sleep(2400);
      const v = await targets48(p, "#profile", { inlineExpected: [".mb-foot a"] });
      ok(!v.small.length, w + "px Privacy & support: every row at least 48x48 " + v.small.join("; "));
      if (w === 390) {
        const L = await p.evaluate(() => ({ want: [BMLegal.PRIVACY_URL, BMLegal.HEALTH_DATA_URL, BMLegal.TERMS_URL], got: [...document.querySelectorAll("#profile a[data-legal]")].map((a) => a.getAttribute("href")) }));
        ok(L.got.join() === L.want.join() && L.want.join() === "/privacy/,/consumer-health-data/,/terms/", "Privacy & support links exactly the legal pages from BMLegal (" + L.got.join(", ") + ")");
        const codes = []; for (const u of L.got) codes.push((await p.request.get(m.BASE + u)).status());
        ok(codes.length === 3 && codes.every((c) => c === 200), "each legal page answers 200 (" + codes.join(",") + ")");
        const rows = await p.$$eval("#profile .mb-list .mb-row", (els) => els.map((e) => e.textContent.trim()));
        ok(rows.indexOf("Download my data") >= 0 && rows.indexOf("Privacy policy") > rows.indexOf("Download my data"), "the legal rows sit with Download my data (" + rows.join(" | ") + ")");
        const copy = await p.textContent("#profile .mb-card");
        ok(/saved results/i.test(copy) && /weigh-ins with their notes and tags/i.test(copy) && /goals/i.test(copy) && /name and character/i.test(copy), "Privacy & support lists what the account keeps (results, weigh-ins with notes and tags, goals, name and character)");
      }
      ok(!m.errors.length, w + "px: no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    // g) 'Download all photos' (the photo zip on /progress-photos/) sits right after Download my data, only when Photos
    //    is on: the test site (staging, BMAuth.photos true) has it; the live site with accounts on and Photos off doesn't
    for (const [what, opt, want] of [["test site, Photos on", {}, true], ["live site, accounts on, Photos off", { live: true }, false]]) {
      const m = await member(b, Object.assign({ seed: "established", reduced: true }, opt)); const p = m.page;
      await p.goto(m.BASE + "/profile/?view=privacy"); await sleep(2400);
      const r = await p.evaluate(() => {
        const rows = [...document.querySelectorAll("#profile .mb-list .mb-row")];
        const i = rows.findIndex((e) => e.textContent.trim() === "Download all photos");
        const d = rows.findIndex((e) => e.textContent.trim() === "Download my data");
        return { photos: !!(window.BMAuth && BMAuth.photos), i, d, href: i >= 0 ? rows[i].getAttribute("href") : null, n: document.querySelectorAll("#profile .mb-row").length };
      });
      ok(r.photos === want && r.d >= 0 && (want ? r.i === r.d + 1 && r.href === "/progress-photos/#pp-zip" : r.i === -1),
        "Privacy & support, " + what + ": 'Download all photos' " + (want ? "right after Download my data, linking /progress-photos/#pp-zip" : "is not shown") + " " + JSON.stringify(r));
      ok(!m.errors.length, what + ": no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    // h) (P6, Photos hook) Settings > Your data: 'Withdraw photo consent' only when Photos is on; it calls
    //    BMPhotos.withdrawConsent(A) when the photo module is on the page, else it links to /progress-photos/
    for (const [what, opt, want, stub] of [["Photos on, no photo module", {}, true, false], ["Photos on, BMPhotos.withdrawConsent present", {}, true, true], ["live site, Photos off", { live: true }, false, false]]) {
      const m = await member(b, Object.assign({ seed: "established", reduced: true }, opt)); const p = m.page;
      if (stub) await p.addInitScript(() => { window.BMPhotos = Object.assign(window.BMPhotos || {}, { withdrawConsent: (a) => { (window.__wd = window.__wd || []).push(a === window.BMAuth); return Promise.resolve(true); } }); });
      await p.goto(m.BASE + "/profile/?view=settings"); await sleep(2400);
      const row = p.locator("#profile .mb-list .mb-row", { hasText: "Withdraw photo consent" });
      const n = await row.count();
      const inData = n ? await row.evaluate((e) => { const l = e.closest(".mb-list"), h = l && l.previousElementSibling; return !!h && h.textContent.trim() === "Your data"; }) : false;
      if (!want) { ok(n === 0, "Settings, " + what + ": no 'Withdraw photo consent' row (" + n + ")"); }
      else {
        const href = n ? await row.getAttribute("href") : null;
        ok(n === 1 && inData && href === "/progress-photos/", "Settings, " + what + ": a 'Withdraw photo consent' row under Your data, linking /progress-photos/ (" + n + ", " + href + ")");
        // the photos page asks photo_usage once its list loads (F5); members-harness.js keeps no photo routes (F12), so
        // this case answers it here: none used, with tests/fake-supabase.js's limits
        if (!stub) await p.route("**/rest/v1/rpc/photo_usage", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ sessions: 0, files: 0, bytes: 0, limits: { sessions: 1100, files: 10000, bytes: 5368709120 } }) }));
        if (n) { await row.click(); await sleep(900); }
        const at = new URL(p.url()).pathname, calls = await p.evaluate(() => window.__wd || null).catch(() => null);
        if (stub) ok(at === "/profile/" && JSON.stringify(calls) === "[true]", "Settings, " + what + ": the row calls BMPhotos.withdrawConsent(BMAuth) once and stays on the page (" + at + ", " + JSON.stringify(calls) + ")");
        else ok(at === "/progress-photos/", "Settings, " + what + ": the row opens /progress-photos/, where the button is (" + at + ")");
      }
      ok(!m.errors.length, "withdraw row, " + what + ": no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    // i) (P6, Photos hook) What gets saved? names measurements and progress photos with their dates, only when Photos is on
    for (const [what, opt, want] of [["Photos on", {}, true], ["live site, Photos off", { live: true }, false]]) {
      const m = await member(b, Object.assign({ seed: "established", reduced: true }, opt)); const p = m.page;
      await p.goto(m.BASE + "/profile/?view=privacy"); await sleep(2400);
      const copy = ((await p.textContent("#profile .mb-card").catch(() => "")) || "").replace(/\s+/g, " ");
      const has = copy.includes("Measurements and progress photos, if you use them, with their dates.");
      ok(want ? has && !/With progress photos on/.test(copy) : !has && !/photos|measurements/i.test(copy),
        "What gets saved?, " + what + ": " + (want ? "says 'Measurements and progress photos, if you use them, with their dates.'" : "says nothing about photos or measurements") + " (" + copy.slice(0, 400) + ")");
      ok(!m.errors.length, "kept-data line, " + what + ": no page errors " + m.errors.join("; "));
      await m.ctx.close();
    }
    // j) (P6, C34) Health data consent row in Settings > Your data: only when X6's BMAuth.hasHealthConsent and
    //    BMAuth.withdrawHealthConsent exist. Without them nothing renders; with them and consent given, the row says
    //    'Health data consent: On · Withdraw' (48px) and a tap calls BMAuth.withdrawHealthConsent() once
    {
      const hcRow = (p) => p.evaluate(() => [...document.querySelectorAll("#profile .mb-row")].filter((r) => /health data consent/i.test(r.textContent)).map((r) => ({ t: r.textContent.replace(/\s+/g, " ").trim(), h: r.getBoundingClientRect().height, act: r.getAttribute("data-act"), tag: r.tagName })));
      // without X6's functions (taken off BMAuth as auth.js sets it): no row, and nothing about health consent anywhere on Settings
      {
        const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
        await m.ctx.addInitScript(() => { let v; Object.defineProperty(window, "BMAuth", { configurable: true, get() { return v; },
          set(x) { if (x && typeof x === "object") { delete x.hasHealthConsent; delete x.withdrawHealthConsent; } v = x; } }); });
        await p.goto(m.BASE + "/profile/?view=settings"); await sleep(2400);
        const fns = await p.evaluate(() => ({ has: typeof BMAuth.hasHealthConsent, wd: typeof BMAuth.withdrawHealthConsent }));
        const rows = await hcRow(p), txt = (await p.textContent("#profile")) || "";
        ok(fns.wd !== "function" && !rows.length && !/health data consent/i.test(txt), "Settings without BMAuth.withdrawHealthConsent: no health data consent row (" + JSON.stringify(fns) + ", " + rows.length + " rows)");
        ok(!m.errors.length, "health consent row absent: no page errors " + m.errors.join("; "));
        await m.ctx.close();
      }
      // with X6's functions stubbed in (installed on BMAuth as auth.js defines it)
      const withStub = async (consent, onlyHas, rejects) => {
        const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
        await m.ctx.addInitScript(([consent, onlyHas, rejects]) => {
          window.__hc = { consent, withdrawn: 0 }; window.__rep = []; window.BMReport = (n, d) => window.__rep.push([n, d]); let v;
          Object.defineProperty(window, "BMAuth", { configurable: true, get() { return v; }, set(x) {
            if (x && typeof x === "object") {
              x.hasHealthConsent = () => Promise.resolve(window.__hc.consent);
              if (onlyHas) delete x.withdrawHealthConsent;
              else x.withdrawHealthConsent = () => { window.__hc.withdrawn++; if (rejects) return Promise.reject(new TypeError("Failed to fetch")); window.__hc.consent = false; return Promise.resolve(true); };
            }
            v = x; } });
        }, [consent, !!onlyHas, !!rejects]);
        await p.goto(m.BASE + "/profile/?view=settings"); await sleep(2400);
        return m;
      };
      {
        const m = await withStub(true); const p = m.page;
        const rows = await hcRow(p);
        ok(rows.length === 1 && rows[0].t === "Health data consent: On \u00b7 Withdraw" && rows[0].act === "hc-withdraw" && rows[0].h >= 48,
          "consent given: Settings shows 'Health data consent: On \u00b7 Withdraw', " + (rows[0] ? Math.round(rows[0].h) : 0) + "px tall (" + JSON.stringify(rows) + ")");
        ok(await p.evaluate(() => !!document.querySelector("#profile .mb-list [data-act=hc-withdraw]") && document.querySelector("[data-act=hc-withdraw]").closest(".mb-list").textContent.includes("Privacy & support")), "  it sits in the Your data list with the other data rows");
        await p.click("#profile [data-act=hc-withdraw]", { timeout: 3000 }).catch(() => {}); await sleep(800);
        const st = await p.evaluate(() => window.__hc);
        ok(st.withdrawn === 1, "tap: BMAuth.withdrawHealthConsent() is called once (" + st.withdrawn + ")");
        ok(!(await hcRow(p)).length && new URL(p.url()).pathname === "/profile/", "after withdrawing, the row is gone (consent is off) and Settings stays");
        ok(!m.errors.length, "health consent row: no page errors " + m.errors.join("; "));
        await m.ctx.close();
      }
      {
        // (P6) withdrawing fails (no answer): the row stays, the button works again, the network line says so, one report
        const m = await withStub(true, false, true); const p = m.page;
        await p.click("#profile [data-act=hc-withdraw]", { timeout: 3000 }).catch(() => {}); await sleep(800);
        const st = await p.evaluate(() => ({ n: window.__hc.withdrawn, toast: ((document.querySelector(".bm-toast.on") || {}).textContent || "").trim(),
          rep: window.__rep.filter((r) => r[0] === "health_consent_withdraw"), dis: (document.querySelector("#profile [data-act=hc-withdraw]") || {}).disabled }));
        ok(st.n === 1 && st.toast === "Couldn\u2019t reach Bodymath. Check your connection and try again.", "withdraw fails: the toast is the network line (" + JSON.stringify(st.toast) + ", " + st.n + " call)");
        ok((await hcRow(p)).length === 1 && st.dis === false, "withdraw fails: the row stays and its button works again (disabled: " + st.dis + ")");
        ok(st.rep.length === 1 && st.rep[0][1].stage === "withdraw", "withdraw fails: one health_consent_withdraw report (" + JSON.stringify(st.rep) + ")");
        ok(!m.errors.length, "withdraw fails: no page errors " + m.errors.join("; "));
        await m.ctx.close();
      }
      {
        const m = await withStub(false); const p = m.page;
        ok(!(await hcRow(p)).length, "consent not given: no row");
        await m.ctx.close();
      }
      {
        const m = await withStub(true, true); const p = m.page;
        ok(!(await hcRow(p)).length, "hasHealthConsent without withdrawHealthConsent: no row");
        await m.ctx.close();
      }
    }
  }

  console.log("18. Editing your profile (P4): keyboard, in-place choices, leave guard, draft, name rules");
  {
    // two clothing items for Tiny, so the clothing slots are real radio groups
    const items = "window.BM_CHARACTER_ITEMS=[{id:'cap-red',slot:'hat',name:'Red cap',art:{tiny:{x:6,y:0,rows:['..OOOO..'],colors:{}}}},{id:'tee-blue',slot:'top',name:'Blue tee',art:{tiny:{x:6,y:12,rows:['OOOO'],colors:{}}}}];";
    const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
    await m.ctx.route("**/assets/js/character-items.js", (r) => r.fulfill({ contentType: "application/javascript", body: items }));
    const act = () => p.evaluate(() => { const e = document.activeElement; return e === document.body ? "BODY" : e.tagName + JSON.stringify(Object.assign({}, e.dataset)) + (e.id ? "#" + e.id : ""); });
    await p.goto(m.BASE + "/profile/character/"); await sleep(2400);
    ok((await p.title()) === "Edit character | Bodymath.io", "the page title is 'Edit character | Bodymath.io'");
    ok(!(await p.locator(".pf-picks").innerText()).match(/coming soon/i) && await p.evaluate(() => !!(document.querySelector("[data-char]").compareDocumentPosition(document.querySelector("#pf-name")) & 4)), "the character comes first, then the name, and no slot says Coming soon");
    await p.evaluate(() => { const l = [...document.querySelectorAll("a[href], button")], i = l.findIndex((e) => e.matches("[data-char]")); l.slice(0, i).reverse().find((e) => e.offsetParent).focus(); }); await p.keyboard.press("Tab");
    let a = await act();
    ok(/"char":"tiny"/.test(a) && (await p.getAttribute("[data-char=tiny]", "aria-checked")) === "true", "Tab into the Character group lands on the checked character (" + a + ")");
    const stops = await p.$$eval(".pf-picks [role=radio]", (els) => els.map((e) => e.tabIndex));
    ok(stops.filter((t) => t === 0).length === 1, "the Character group is one tab stop (" + stops.join(",") + ")");
    const canvases = await p.$$eval("#pf-avatar canvas", (c) => c.length);
    await p.keyboard.press("ArrowRight"); await sleep(300);
    a = await act();
    ok(/"char":"kiki"/.test(a) && (await p.getAttribute("[data-char=kiki]", "aria-checked")) === "true" && (await p.getAttribute("[data-char=tiny]", "aria-checked")) === "false", "ArrowRight chooses the next character; focus stays on it (" + a + ")");
    await p.keyboard.press("ArrowLeft"); await p.keyboard.press("ArrowLeft"); await sleep(300);
    a = await act(); ok(/"char":"oobi"/.test(a) && (await p.getAttribute("[data-char=oobi]", "aria-checked")) === "true", "ArrowLeft wraps from the first to the last (" + a + ")");
    await p.keyboard.press("Home"); await sleep(300);
    a = await act(); ok(/"char":"tiny"/.test(a), "Home goes to the first character (" + a + ")");
    // a colour chip: Enter chooses it in place; focus stays and the name field is untouched
    await p.fill("#pf-name", "Draft name");
    const chip = p.locator(".pf-chips[role=radiogroup]").first().locator("[role=radio][aria-checked=false]").first();
    const val = await chip.getAttribute("data-val"), opt = await chip.getAttribute("data-opt");
    await p.evaluate(() => { document.querySelector("#pf-name").dataset.mark = "same"; });
    await chip.focus(); await p.keyboard.press("Enter"); await sleep(250);
    a = await act();
    ok(a.indexOf('"opt":"' + opt + '"') > -1 && a.indexOf('"val":"' + val + '"') > -1 && (await p.getAttribute(`[data-opt="${opt}"][data-val="${val}"]`, "aria-checked")) === "true", "Enter on a colour chip chooses it and focus stays on it (" + a + ")");
    ok((await p.evaluate(() => document.querySelector("#pf-name").dataset.mark)) === "same" && (await p.inputValue("#pf-name")) === "Draft name", "a colour choice updates in place: the name field is the same element, its value kept");
    ok(canvases >= 1 && (await p.$$eval("#pf-avatar canvas", (c) => c.length)) === canvases, "the character is redrawn in its own box (no full-page redraw)");
    const groups = await p.$$eval("[role=radiogroup]", (gs) => gs.map((g) => g.getAttribute("aria-label") || (document.getElementById(g.getAttribute("aria-labelledby")) || {}).textContent || ""));
    ok(groups.includes("Character") && groups.includes("Hat") && groups.includes("Top") && groups.every(Boolean), "every group is a named radio group (" + groups.join(", ") + ")");
    ok(await p.getByRole("radiogroup", { name: "Hat" }).count() === 1 && await p.getByRole("radiogroup", { name: "Hat" }).getByRole("radio").count() === 2, "the Hat slot is a radio group named 'Hat' (None, Red cap)");
    await p.focus("[data-slot=hat][data-val='']"); await p.keyboard.press("ArrowRight"); await sleep(250);
    a = await act(); ok(/"slot":"hat","val":"cap-red"/.test(a) && (await p.getAttribute("[data-slot=hat][data-val=cap-red]", "aria-checked")) === "true", "ArrowRight in the Hat slot chooses Red cap (" + a + ")");
    ok(!m.errors.length, "keyboard: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }
  for (const reduced of [false, true]) {
    // Tony, Dec 30: the chosen character smiles (its tile and the big preview), at once; the others are neutral. Read from
    // the canvases themselves: each is compared with BMCharacters.draw in the face it should have.
    const m = await member(b, { seed: "established", reduced }); const p = m.page, tag = "happy when chosen" + (reduced ? " (reduced motion)" : "") + ": ";
    const faces = () => p.evaluate(() => {
      const C = window.BMCharacters, on = document.querySelector("[data-char][aria-checked=true]").dataset.char, options = {};
      document.querySelectorAll("[data-opt][aria-checked=true]").forEach((x) => { options[x.dataset.opt] = x.dataset.val; });
      const px = (cv) => cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data.join();
      const face = (cv, id) => ["neutral", "happy", "blink", "effort"].filter((ex) => { const c = document.createElement("canvas"); c.width = cv.width; c.height = cv.height; C.draw(c.getContext("2d"), { id, options: id === on ? options : {} }, ex); return px(c) === px(cv); }).join("|") || "?";
      const out = { big: face(document.querySelector("#pf-avatar canvas"), on) };
      document.querySelectorAll("[data-art]").forEach((e) => { out[e.dataset.art] = face(e.querySelector("canvas"), e.dataset.art); });
      return JSON.stringify(out);
    });
    const want = (id) => JSON.stringify({ big: "happy", tiny: id === "tiny" ? "happy" : "neutral", kiki: id === "kiki" ? "happy" : "neutral", oobi: id === "oobi" ? "happy" : "neutral" });
    const boxes = () => p.$$eval("[data-art] canvas", (c) => c.map((x) => { const r = x.getBoundingClientRect(); return [r.x, r.y + scrollY, r.width, r.height].map((v) => v.toFixed(1)).join(); }).join(" "));
    await p.goto(m.BASE + "/profile/character/"); await sleep(2400);
    ok((await faces()) === want("tiny"), tag + "on opening, the saved one smiles " + (await faces()));
    const at = await boxes();
    for (const id of ["kiki", "oobi"]) {
      await p.evaluate((x) => document.querySelector("[data-char=" + x + "]").click(), id);
      ok((await faces()) === want(id), tag + id + " smiles in the same step as the tap, the last one stops " + (await faces()));
    }
    ok((await boxes()) === at, tag + "no tile's figure moves or changes size");
    await p.locator("[data-opt=body][aria-checked=false]").first().click();
    ok((await faces()) === want("oobi"), tag + "a colour keeps the smile " + (await faces()));
    await p.reload(); await sleep(2400);
    ok((await faces()) === want("oobi"), tag + "and so does coming back to the draft " + (await faces()));
    await p.click("[data-act=save]"); await sleep(2800);
    const saved = m.db.profiles[0].character;
    ok((await faces()) === want("oobi") && Object.keys(saved).sort().join() === "id,items,options" && saved.id === "oobi" && !/happy|expression/.test(JSON.stringify(saved)), tag + "still smiling after a save; the face isn't saved " + JSON.stringify(saved));
    ok(!m.errors.length, tag + "no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }
  for (const width of [390, 360]) {
    const { targets48 } = require("./lib/hitbox");
    const PT = require("./lib/pending").pendingTracker(ok, "members");   // controls waiting on approval A3b / A3c, with a stale check
    const m = await member(b, { seed: "established", width, reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/profile/character/"); await sleep(2400);
    const r = PT.note(await targets48(p, ":is(#profile, .site-header)", { pending: PT.list }));
    ok(r.boxes.length > 5 && !r.small.length, width + " character: every control is at least 48px (" + r.boxes.length + (r.pendingSmall.length ? "; pending: " + r.pendingSmall.join(" | ") : "") + ")" + (r.small.length ? " small: " + r.small.join(" | ") : ""));
    ok(!r.overlaps.length, width + " character: no two hit boxes overlap" + (r.overlaps.length ? " " + r.overlaps.map((x) => x.join(" / ")).join(" | ") : ""));
    PT.stale(width + " character");
    await m.ctx.close();
  }
  {
    // the leave guard on every in-site exit, then none after Save
    const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/profile/character/"); await sleep(2400);
    await p.fill("#pf-name", "Unsaved");
    ok(/Unsaved changes/.test(await p.textContent(".pf-dirty")), "a change shows 'Unsaved changes' next to Save");
    for (const [label, sel] of [["Back", ".site-header .mb-back"], ["Settings gear", ".site-header .mb-gear"], ["a tab", ".mb-tab:has-text('Weight')"], ["the wordmark", ".site-header .brand-mark"]]) {
      await p.click(sel); await sleep(300);
      const t = await p.locator("dialog.mb-sheet[open] h2").textContent().catch(() => "");
      ok(t === "Discard your changes?" && /\/profile\/character\/$/.test(p.url()), label + ": opens 'Discard your changes?' and stays (" + t + ")");
      await p.click("dialog.mb-sheet[open] [data-act=leave-keep]"); await sleep(300);
      ok((await p.inputValue("#pf-name")) === "Unsaved" && !(await p.locator("dialog.mb-sheet[open]").count()), label + ": Keep editing keeps the value");
    }
    await p.click("[data-act=save]"); await sleep(900);
    ok(m.db.profiles[0].display_name === "Unsaved", "saved");
    ok((await p.textContent(".bm-toast").catch(() => "")).trim() === "Profile saved.", "a name-only save says 'Profile saved.'");
    ok(!(await p.textContent(".pf-dirty")).trim(), "after Save: no 'Unsaved changes'");
    await p.click(".site-header .mb-back"); await sleep(1200);
    ok(/\/profile\/$/.test(p.url()) && !(await p.locator("dialog.mb-sheet[open]").count()), "after Save: Back leaves without asking (" + p.url() + ")");
    // Discard in the sheet: leaves, and the draft is gone
    await p.goto(m.BASE + "/profile/character/"); await sleep(2400);
    await p.fill("#pf-name", "Throw away");
    await p.click(".mb-tab:has-text('Weight')"); await sleep(300);
    await p.click("dialog.mb-sheet[open] [data-act=leave-discard]"); await sleep(1600);
    const left = await p.evaluate(() => Object.keys(sessionStorage).filter((k) => k.indexOf("bm.charDraft.") === 0));
    ok(/trending-weight-tracker/.test(p.url()) && !left.length && m.db.profiles[0].display_name === "Unsaved", "Discard: goes to the tab, drops the draft, saves nothing");
    ok(!m.errors.length, "leave guard: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }
  {
    // the draft survives leaving the site and coming back; Discard brings back the saved name
    const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
    p.on("dialog", (d) => d.accept().catch(() => {}));      // beforeunload (best effort) may ask; the draft is what keeps the edit
    await p.goto(m.BASE + "/profile/character/"); await sleep(2400);
    await p.fill("#pf-name", "Draft kept"); await p.click("[data-char=kiki]"); await sleep(300);
    await p.goto(m.BASE + "/"); await sleep(1200);
    await p.goto(m.BASE + "/profile/character/"); await sleep(2400);
    ok((await p.inputValue("#pf-name")) === "Draft kept" && (await p.getAttribute("[data-char=kiki]", "aria-checked")) === "true", "back on the page: the name and character draft are restored");
    ok(/Unsaved changes restored\./.test(await p.textContent(".pf-restore").catch(() => "")), "it says 'Unsaved changes restored.'");
    await p.click(".pf-restore [data-act=discard]"); await sleep(400);
    ok((await p.inputValue("#pf-name")) === "Alex" && (await p.getAttribute("[data-char=tiny]", "aria-checked")) === "true" && !(await p.locator(".pf-restore").count()), "Discard brings back the saved name and character");
    ok((await p.evaluate(() => document.activeElement && document.activeElement !== document.body)), "after Discard, focus is not lost");
    ok(!(await p.evaluate(() => Object.keys(sessionStorage).some((k) => k.indexOf("bm.charDraft.") === 0))), "Discard clears the draft");
    ok(!m.errors.length, "draft: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }
  {
    // name rules on the client: NFC, no control or direction characters, nothing left means no name
    const m = await member(b, { seed: "established", reduced: true }); const p = m.page;
    const setName = (v) => p.evaluate((x) => { const f = document.querySelector("#pf-name"); f.value = x; f.dispatchEvent(new Event("input", { bubbles: true })); }, v);
    await p.goto(m.BASE + "/profile/character/"); await sleep(2400);
    await setName("\u202Eevil\u0007"); await p.click("[data-act=save]"); await sleep(900);
    ok(m.db.profiles[0].display_name === "evil", "'\\u202Eevil\\u0007' saves 'evil' (" + JSON.stringify(m.db.profiles[0].display_name) + ")");
    await setName("\u202E\u0007"); await p.click("[data-act=save]"); await sleep(900);
    ok(m.db.profiles[0].display_name === null, "'\\u202E\\u0007' saves no name (null) (" + JSON.stringify(m.db.profiles[0].display_name) + ")");
    await setName("Jose\u0301 \uD83D\uDCAA"); await p.click("[data-act=save]"); await sleep(900);
    ok(m.db.profiles[0].display_name === "Jos\u00e9 \uD83D\uDCAA", "accents are stored composed (NFC), emoji kept (" + JSON.stringify(m.db.profiles[0].display_name) + ")");
    await p.goto(m.BASE + "/profile/?view=goals"); await sleep(2200);
    ok(/To clear a goal, open it in Your stats and delete its saves\./.test(await p.textContent("#profile")), "Current goals says how to clear a goal");
    ok(!m.errors.length, "name rules: no page errors " + m.errors.join("; "));
    await m.ctx.close();
  }
  console.log("19. Time zones (P11): today's weigh-in, 'logged today' and History dates in UTC, Kiritimati (UTC+14) and Los Angeles");
  {
    // the person's own calendar day decides 'today', so each zone's seeds are computed in that zone
    const zoneISO = (tz, ms) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
    const zoneDay = (tz, k) => { const [y, mo, d] = zoneISO(tz, Date.now()).split("-").map(Number); return new Date(Date.UTC(y, mo - 1, d - k)).toISOString().slice(0, 10); };
    const zoneLabel = (tz, ms) => new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric", year: zoneISO(tz, ms).slice(0, 4) !== zoneISO(tz, Date.now()).slice(0, 4) ? "numeric" : undefined }).format(ms);   // last year's dates carry their year (New Year comes to Kiritimati first)
    const wrow = (date, w) => ({ id: "tz-" + date, user_id: "U", logged_on: date, weight: w, unit: "lb", note: null, tags: [], updated_at: new Date().toISOString() });
    const now = new Date(), U = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 3);
    const T1 = U + 5 * 3600000, T2 = U + 11 * 3600000;   // 05:00 and 11:00 UTC, three days ago: different days in some zones
    for (const tz of ["UTC", "Pacific/Kiritimati", "America/Los_Angeles"]) {
      const seed = (withToday) => () => { const s = SEEDS.notToday();
        s.weight_log = []; for (let k = withToday ? 0 : 1; k <= 10; k++) s.weight_log.push(wrow(zoneDay(tz, k), +(200 + k * 0.3).toFixed(1)));
        s.saved_results = [Object.assign(R.tdee(3), { id: "tz-a", calculated_at: new Date(T1).toISOString() }), Object.assign(R.protein(3), { id: "tz-b", calculated_at: new Date(T2).toISOString() })];
        return s; };
      // a) a weigh-in dated the zone's today: 'logged today', with Edit for that date
      {
        const m = await member(b, { seed: seed(true), timezoneId: tz, reduced: true }); const p = m.page;
        await p.goto(m.BASE + "/profile/"); await sleep(2400);
        const c = await p.evaluate(() => { const l = document.querySelector("#mb-wcard .mb-logged"); return { text: l ? l.textContent : "", date: l && l.querySelector("[data-act=log]") ? l.querySelector("[data-act=log]").dataset.date : null, today: window.BMProfile.todayISO() }; });
        ok(/logged today/i.test(c.text) && c.date === zoneDay(tz, 0) && c.today === zoneDay(tz, 0), tz + ": a weigh-in on the zone's today (" + zoneDay(tz, 0) + ") shows 'logged today' with Edit for that date (" + JSON.stringify(c) + ")");
        // b) History dates follow the zone
        await p.goto(m.BASE + "/profile/?view=results"); await sleep(2400);
        const got = await p.evaluate(() => ({ a: (document.querySelector('.mb-row[data-res="tz-a"] small') || {}).textContent, b: (document.querySelector('.mb-row[data-res="tz-b"] small') || {}).textContent }));
        const want = { a: zoneLabel(tz, T1), b: zoneLabel(tz, T2) };
        ok(got.a === want.a && got.b === want.b, tz + ": History dates are the zone's days (" + JSON.stringify(got) + ", expected " + JSON.stringify(want) + ")");
        ok(!m.errors.length, tz + ": no page errors " + m.errors.join("; "));
        await m.ctx.close();
      }
      // c) the last weigh-in was the zone's yesterday: Log today's weight saves the zone's today
      {
        const m = await member(b, { seed: seed(false), timezoneId: tz, reduced: true }); const p = m.page;
        await p.goto(m.BASE + "/profile/"); await sleep(2400);
        ok(!(await p.locator("#mb-wcard .mb-logged").count()) && /Log today/.test(await p.textContent("#mb-wcard [data-act=log]").catch(() => "")), tz + ": with the last weigh-in on the zone's yesterday, the card offers Log today's weight");
        await openLog(p); await p.fill("dialog.mb-sheet[open] input[name=w]", "199.4"); await submitLog(p); await sleep(1400);
        const row = m.db.weight_log.find((w) => +w.weight === 199.4);
        ok(row && row.logged_on === zoneDay(tz, 0) && /logged today/i.test(await p.textContent("#mb-wcard").catch(() => "")), tz + ": today's weigh-in is dated the zone's today (" + (row && row.logged_on) + " = " + zoneDay(tz, 0) + ") and the card says logged today");
        ok(!m.errors.length, tz + ": no page errors " + m.errors.join("; "));
        await m.ctx.close();
      }
    }
  }
  console.log("XP toasts on the live site (H4): layout.js's XP switch (BM_XP_ON) on, the database decides who earns");
  for (const habitsUser of [true, false]) {
    // a weigh-in on www.bodymath.io with the switch on: '+10 XP · Weight logged' for a Habits user; nothing for an account
    // whose habit_xp_state answers 'habits unavailable'
    const m = await member(b, { live: true, xpOn: true, weightXp: true, seed: "notToday", mode: "testers", tester: habitsUser, reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    const sw = await p.evaluate(() => window.BM_XP_ON);
    const seen = []; await p.exposeFunction("__xpSeen", (t) => seen.push(t));
    await p.evaluate(() => { new MutationObserver(() => { const t = document.querySelector(".bm-toast.on"); if (t) window.__xpSeen(t.textContent); }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true }); });
    await openLog(p); await p.fill("dialog.mb-sheet[open] input[name=w]", "205.4"); await submitLog(p); await sleep(2500);
    const xpRpc = m.log.filter((x) => x.path === "/rest/v1/rpc/habit_xp_state").length, saved = rowsFor(m.db, today()).length;
    if (habitsUser) ok(sw === true && saved === 1 && seen.some((t) => /\+10 XP · Weight logged/.test(t)), "live, XP switch on, a Habits user: the weigh-in shows '+10 XP · Weight logged' (" + JSON.stringify(seen) + ")");
    else ok(sw === true && saved === 1 && xpRpc > 0 && !seen.some((t) => /XP/.test(t)), "live, XP switch on, 'habits unavailable': saved, asked, and no XP toast (" + JSON.stringify(seen) + ")");
    await m.ctx.close();
  }
  {
    // the switch off (the default): the live site never asks for XP
    const m = await member(b, { live: true, weightXp: true, seed: "notToday", mode: "testers", tester: true, reduced: true }); const p = m.page;
    await p.goto(m.BASE + "/trending-weight-tracker/"); await sleep(2600);
    await openLog(p); await p.fill("dialog.mb-sheet[open] input[name=w]", "205.4"); await submitLog(p); await sleep(2000);
    ok(await p.evaluate(() => window.BM_XP_ON) === false && rowsFor(m.db, today()).length === 1 && !m.log.some((x) => x.path === "/rest/v1/rpc/habit_xp_state"), "live, XP switch off: saved, and habit_xp_state is never asked");
    await m.ctx.close();
  }

  await b.close();
  NN.report(ok);
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();

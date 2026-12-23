// Browser test: the "- value +" buttons on every calculator that has them. A tap is one step, holding keeps going, and a
// scroll that happens to start on a button changes nothing.   npm ci, then node tests/steppers.browser.js
const { chromium } = require("playwright");
const fs = require("fs"), path_ = require("path"), ROOT = path_.join(__dirname, ".."), BASE = "https://www.bodymath.io";
// Every page that has them, found in the pages themselves so a new calculator can't be forgotten.
const PAGES = fs.readdirSync(ROOT).filter((d) => fs.existsSync(path_.join(ROOT, d, "index.html")) && /class="(st-b|fb-hb)"/.test(fs.readFileSync(path_.join(ROOT, d, "index.html"), "utf8")));
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; if (process.env.VERBOSE) console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };

(async () => {
  const browser = await chromium.launch();
  const open = async (dir, phone) => {
    const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 560 }, hasTouch: true, isMobile: true, reducedMotion: "reduce" } : { viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" }), p = await ctx.newPage();
    await ctx.route("**/*", async (r) => { const u = new URL(r.request().url()), f = path_.join(ROOT, path_.normalize(decodeURIComponent(u.pathname)), u.pathname.endsWith("/") ? "index.html" : ""); if (u.origin !== BASE || u.pathname.startsWith("/ingest")) return r.abort(); await (fs.existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404, body: "" })).catch(() => {}); });
    p.on("pageerror", (e) => ok(false, dir + ": " + e.message)); await p.goto(BASE + "/" + dir + "/"); await p.waitForTimeout(1200); return p;
  };
  await Promise.all(PAGES.map(async (dir) => {
    const p = await open(dir, true), cdp = await p.context().newCDPSession(p), touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    const seen = (q) => q.evaluate(() => [...document.querySelectorAll(".st-b, .fb-hb")].filter((b) => b.offsetParent && b.getBoundingClientRect().width).length), all = (q) => q.locator(".st-b:visible, .fb-hb:visible");
    const value = (q, i) => q.evaluate((n) => { const b = [...document.querySelectorAll(".st-b, .fb-hb")].filter((x) => x.offsetParent && x.getBoundingClientRect().width)[n], box = b.parentNode, f = box.querySelector("input"); return f ? f.value : box.querySelector("[role=spinbutton]").textContent; }, i);
    const at = async (i) => { await all(p).nth(i).evaluate((b) => b.scrollIntoView({ block: "center" })); await p.waitForTimeout(120); const b = await all(p).nth(i).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
    const n = await seen(p); if (!n) { await p.context().close(); return ok(dir === "where-do-you-rank", dir + ": has buttons to try"); }      // the rank tool's are on its second step: its own test covers them
    for (let i = 0; i < n; i++) {
      const tag = dir + " button " + (i + 1), was = await value(p, i); let [x, y] = await at(i); const top = await p.evaluate(() => scrollY), dir_ = top > 60 ? 1 : -1;
      await touch("touchStart", x, y); for (let k = 1; k <= 10; k++) { await touch("touchMove", x, y + dir_ * k * 10); await p.waitForTimeout(16); } await touch("touchEnd"); await p.waitForTimeout(200);
      ok(Math.abs(await p.evaluate(() => scrollY) - top) > 20, tag + ": the page scrolled"); ok(await value(p, i) === was, `${tag}: a scroll changes nothing ("${was}" became "${await value(p, i)}")`);
      await at(i); await all(p).nth(i).tap(); const one = await value(p, i); ok(one !== was, `${tag}: a tap steps ("${was}", "${one}")`); await all(p).nth(i).tap(); const two = await value(p, i); ok(two !== one, `${tag}: and the next ("${two}")`);
      [x, y] = await at(i); await touch("touchStart", x, y); await p.waitForTimeout(800); await touch("touchEnd"); const held = await value(p, i); ok(held !== two, `${tag}: holding keeps going ("${held}")`); await p.waitForTimeout(250); ok(await value(p, i) === held, tag + ": and stops when let go");
    }
    await p.context().close();
    const q = await open(dir), b = await (await all(q).last().scrollIntoViewIfNeeded(), all(q).last().boundingBox()), last = n - 1, v = [await value(q, last)], step = async (act) => { await act(); v.push(await value(q, last)); };
    await q.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await step(() => q.mouse.down()); await step(async () => { await q.mouse.move(b.x + b.width / 2, b.y - 60); await q.mouse.up(); }); await step(async () => { await all(q).last().focus(); await q.keyboard.press("Enter"); }); await step(() => all(q).last().click());
    ok(v[1] !== v[0] && v[2] === v[1] && v[3] !== v[2] && v[4] !== v[3], dir + ": a mouse steps on the press, once, and the keyboard still works after a press dragged off: " + v.join(", ")); v.length = 0; v.push(await value(q, last)); await q.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await step(() => q.mouse.down()); await step(async () => { await q.mouse.move(b.x + b.width / 2, b.y - 60); await q.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await q.mouse.up(); }); await step(() => all(q).last().evaluate((n) => n.click()));
    ok(v[1] !== v[0] && v[2] === v[1] && v[3] !== v[2], dir + ": off and back on is still one press, and a click from assistive tech counts: " + v.join(", ")); await q.context().close();
  }));
  await browser.close(); console.log(`steppers: ${pass} passed, ${fail} failed (${PAGES.length} pages)`); process.exit(fail ? 1 : 0);
})();

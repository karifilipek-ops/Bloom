// Browser test: every way around the Supplement Research Index, on a phone, a small phone and a computer.
//   npm ci, then node tests/supplement-index.browser.js            (one part: node tests/supplement-index.browser.js links)
const { chromium } = require("playwright");
const fs = require("fs"), path_ = require("path"), ROOT = path_.join(__dirname, ".."), BASE = "https://www.bodymath.io", URL_ = BASE + "/supplement-research-index/", ONLY = process.argv[2];
let pass = 0, fail = 0;
const X = JSON.parse(fs.readFileSync(path_.join(ROOT, "supplement-research-index/data/index.js"), "utf8").replace(/^[\s\S]*?window\.SX_INDEX = /, "").replace(/;\s*$/, ""));
const until = async (p, f, a, ms = 5000) => { try { await p.waitForFunction(f, a, { timeout: ms }); return true; } catch (e) { return false; } };
const vis = (s) => [...document.querySelectorAll(s)].some((n) => n.offsetParent || n.open);
const open1 = (p, s) => until(p, `(${vis})(${JSON.stringify(s)})`);
const settled = (p) => until(p, () => !document.documentElement.classList.contains("loading") && !document.documentElement.classList.contains("sx-wait") && document.getAnimations().every((a) => a.playState !== "running" || a.effect.getTiming().iterations === Infinity || a.effect.getComputedTiming().endTime > 5000));
const text = (p, s) => p.locator(s).first().innerText();

const PARTS = {
  async index(p, ok) {
    await p.goto(URL_); await settled(p);
    ok(await p.locator("#sx-choices .sx-diritem").count() === X.list.length && !await p.locator("#sx-choices").getByText(/^(More supplements|Show less)$/).count(), "all " + X.list.length + " supplements are listed, with no button to press for more");
    const find = async (q) => { await p.fill("#sx-q", q); return p.locator("#sx-choices").innerText(); };
    ok(/Turkesterone/.test(await find("turk")), "search: a row far down the list"); ok(/Fish Oil/.test(await find("omega-3")), "search: another name");
    ok(/Sleep quality/i.test(await find("sleep")), "search: a goal"); ok(/No matches yet/.test(await find("zzzz")), "search: nothing found says so");
    await find("ashw"); await p.press("#sx-q", "Enter"); ok(await open1(p, "#sx-profile #sx-data") && /ashwagandha/.test(p.url()), "search: Enter opens the first match");
    await p.goBack(); await settled(p); ok(await p.inputValue("#sx-q") === "ashw", "Back: the search is still there");
    await p.fill("#sx-q", ""); ok(await p.locator("#sx-choices .sx-diritem").count() === X.list.length, "clearing the search brings the list back");
    const n = await text(p, "#sx-n-trials"); await p.locator('[data-do="pin:caffeine"]').first().dispatchEvent("click"); ok(n !== "250" && await until(p, () => document.querySelector("#sx-n-trials").innerText === "250"), "graph: the first tap picks the dot and its totals");
    ok(!/caffeine/.test(p.url()), "graph: the first tap doesn't leave"); await p.locator('#sx-home .sx-scatter [data-do$=":caffeine"]').first().dispatchEvent("click"); ok(await until(p, () => /caffeine/.test(location.href)), "graph: the second tap opens it");
  },
  async goals(p, ok) {
    await p.goto(URL_); await settled(p); await p.click('[data-do="mode:goals"]'); ok(await open1(p, "#sx-matrix"), "Goals opens the table");
    for (const i of [0, 1, 2]) {
      await p.click(`[data-do="topic:${i}"]`); await until(p, (i) => document.querySelector(`[data-do="topic:${i}"]`).getAttribute("aria-pressed") === "true", i); await settled(p);
      const heads = await p.locator("#sx-mxhead [data-do^='goal:']").evaluateAll((l) => l.map((n) => n.dataset.do));
      ok(heads.length === 4 && await p.locator("#sx-matrix .sx-tilebadge").count() > 5, "group " + (i + 1) + ": four outcomes with grades");
    }
    await p.click('[data-do="topic:1"]'); await settled(p); const rows = await p.locator("#sx-matrix .sx-mxrow").count();
    const cell = p.locator("#sx-matrix .sx-tilebadge").nth(9), to = await cell.getAttribute("data-do"); await cell.scrollIntoViewIfNeeded(); const y = await p.evaluate(() => scrollY); await cell.click(); await until(p, (t) => location.href.includes(t), to.split(":")[1]); await settled(p);
    ok(await p.locator(".sx-data-row").first().getAttribute("data-do") === "outcome:" + to.split(":")[2] && await p.locator(".sx-data-row").first().evaluate((n) => n.classList.contains("sx-active")), "a grade opens that supplement with its outcome first and picked");
    await p.goBack(); await settled(p);
    ok(await p.locator('[data-do="topic:1"]').getAttribute("aria-pressed") === "true" && await p.locator("#sx-matrix .sx-mxrow").count() === rows, "Back: the same group, with all its rows");
    ok(Math.abs(await p.evaluate(() => scrollY) - y) < 3, "Back: at the same height"); ok(await p.evaluate(() => document.activeElement.dataset.do) === to, "Back: the focus is on the grade that was pressed");
    await p.locator("[data-do=allgoals]").click(); ok(await open1(p, "#sx-sheet"), "All goals"); const groups = await p.locator("#sx-sheet .sx-goalitem").count(); ok(groups >= 5, "All goals lists outcomes");
    await p.fill("#sx-pq", "sleep"); ok(/Sleep/.test(await p.locator("#sx-popup").innerText()), "All goals: search"); await p.locator("#sx-popup button").first().click(); await until(p, () => /Compare supplements/i.test(document.querySelector("#sx-sheet").innerText)); await settled(p);
    await p.locator("#sx-sheet [data-do^='open:']").first().click(); ok(await open1(p, "#sx-profile #sx-data"), "comparison: a row opens the supplement"); ok(await until(p, () => !document.querySelector("#sx-sheet").open), "and the sheet is gone");      // (it finishes sliding out just after the page under it has changed)
  },
  async profile(p, ok) {
    for (const id of ["creatine", "vitamin-d", "caffeine", "turkesterone", "probiotics"]) {
      await p.goto(URL_ + "?" + id + "#" + id); await open1(p, "#sx-profile #sx-data"); await settled(p);
      const src = JSON.parse(fs.readFileSync(path_.join(ROOT, "tools/supplement-index/data/" + id + ".json"), "utf8")), good = src.rows.filter((r) => r.type === "benefit");
      ok(await p.locator("#sx-profile .sx-data-row").count() === good.length, id + ": all " + good.length + " outcomes");
      for (const part of ["dose", "safety", "more", "effects"]) { await p.click(`[data-do="part:${part}"]`); await until(p, (x) => document.querySelector(`[data-do="part:${x}"]`).matches('[aria-selected="true"], [aria-pressed="true"]'), part); await settled(p); ok((await p.locator("#sx-panel").innerText()).length > 40, id + ": " + part); }
      await p.locator(".sx-data-row").first().click(); ok(await open1(p, "#sx-sheet"), id + ": a row opens its research"); await settled(p);
      for (const i of [1, 2, 0]) { await p.click(`[data-do="sub:${i}"]`); await settled(p); if (i === 2) ok(await p.locator("#sx-sheet a[href^=http]").count() > 0, id + ": sources link out"); }
      await p.click("#sx-sheet [data-do=close]"); ok(await until(p, () => !document.querySelector("#sx-sheet").open), id + ": closed");
    }
    await p.click('[data-do="part:more"]'); await settled(p); const f = p.locator("#sx-panel summary").first(); if (await f.count()) { await f.click(); ok(await p.locator("#sx-panel details").first().evaluate((n) => n.open), "a fold opens"); await settled(p); await f.click(); ok(await until(p, () => !document.querySelector("#sx-panel details").open), "and closes"); }
  },
  async sheets(p, ok) {
    await p.goto(URL_ + "#caffeine"); await open1(p, "#sx-profile #sx-data"); await settled(p); const shut = () => until(p, () => !document.querySelector("#sx-sheet").open);
    await p.locator(".sx-data-row").nth(2).click(); await open1(p, "#sx-sheet"); await settled(p); await p.keyboard.press("Escape"); ok(await shut(), "Escape closes a sheet"); ok(/caffeine/.test(p.url()), "and nothing else");
    ok(await until(p, () => /^outcome:/.test(document.activeElement.dataset.do || "")), "the focus goes back to the row");
    await p.locator(".sx-data-row").nth(2).click(); await open1(p, "#sx-sheet"); await settled(p); await p.waitForTimeout(550); await p.mouse.click(5, 5);       // (for half a second after opening, a tap outside is the second half of a double tap)
    ok(await shut(), "a tap outside closes it");
    await p.locator(".sx-data-row").nth(2).click(); await open1(p, "#sx-sheet"); await settled(p); await p.goBack(); ok(await shut() && /caffeine/.test(p.url()) && await p.locator("#sx-profile").isVisible(), "Back closes the sheet before leaving the page under it");
    await p.locator("[data-do=search]").click(); await open1(p, "#sx-sheet"); await settled(p); await p.fill("#sx-pq", "iron"); await p.locator("#sx-popup button").first().click(); ok(await until(p, () => /#iron/.test(location.href)) && await shut(), "search from a supplement goes to another"); await settled(p);
    await p.goBack(); ok(await until(p, () => /#caffeine/.test(location.href)), "Back: the one before");  await settled(p);
    for (const k of ["guide", "effectskey"]) { const b = p.locator(`#sx-profile [data-do=${k}]`).first(); if (await b.count()) { await b.click(); ok(await open1(p, "#sx-sheet"), "guide: " + k); await settled(p); await p.keyboard.press("Escape"); await shut(); } }
    const pile = await p.locator('#sx-profile .sx-scatter [data-do^="dot:"]').evaluateAll((l) => { const at = l.map((n) => n.getAttribute("transform")); return l.map((n) => n.dataset.do); });
    let picked = false; for (const d of pile) { await p.locator(`#sx-profile .sx-scatter [data-do="${d}"]`).dispatchEvent("click"); await p.waitForTimeout(120); if (await p.locator("#sx-sheet [data-do^='pick:']").count()) { picked = true; await settled(p); const last = p.locator("#sx-sheet [data-do^='pick:']").last(), id = (await last.getAttribute("data-do")).slice(5); await last.click(); ok(await shut() && await until(p, (id) => document.querySelector(`[data-do="outcome:${id}"]`).classList.contains("sx-active"), id), "overlapping dots: the picker picks one"); break; } if (await p.locator("#sx-sheet").evaluate((n) => n.open)) { await settled(p); await p.keyboard.press("Escape"); await shut(); } }
    ok(picked, "overlapping dots ask which one");
  },
  async links(p, ok) {
    await p.goto(URL_ + "#magnesium"); ok(await open1(p, "#sx-profile #sx-data") && /Magnesium/.test(await text(p, "#sx-profile h1, #sx-profile h2")), "a shared link opens the supplement"); await settled(p);
    await p.click("[data-do=index]"); ok(await open1(p, "#sx-home #sx-dir") && !/#/.test(p.url()), "Index, from a shared link"); await settled(p);
    await p.goto(URL_ + "?x=1#not-a-supplement"); ok(await open1(p, "#sx-home #sx-dir"), "an unknown address shows the index"); await settled(p);
    await p.goto(URL_); await settled(p); const row = p.locator('[data-do="open:betaine"]').first(); await row.scrollIntoViewIfNeeded(); const y = await p.evaluate(() => scrollY); await row.click(); await open1(p, "#sx-profile #sx-data"); await settled(p); ok(await p.evaluate(() => scrollY) === 0, "a supplement starts at its top");
    await p.evaluate(() => scrollTo(0, 120)); await p.reload(); ok(await open1(p, "#sx-profile #sx-data") && /#betaine/.test(p.url()), "refresh stays on the supplement"); await settled(p);
    await p.click("[data-do=index]"); await open1(p, "#sx-home #sx-dir"); await settled(p); ok(await p.locator("#sx-choices .sx-diritem").count() === X.list.length && Math.abs(await p.evaluate(() => scrollY) - y) < 3, "Index: the place in the list is back, even after a refresh");
    ok(await p.evaluate(() => document.activeElement.dataset.do) === "open:betaine", "with the focus on the row"); await p.goForward(); ok(await open1(p, "#sx-profile #sx-data"), "Forward"); await settled(p);
    await p.click(".site-header .brand-mark"); ok(await until(p, () => location.pathname === "/"), "the logo goes to all tools"); await p.waitForTimeout(1500);
    await p.goBack(); ok(await open1(p, "#sx-profile #sx-data") && await settled(p), "Back from all tools: the supplement");
  },
  async rough(p, ok) {
    await p.goto(URL_); await settled(p);
    await p.evaluate(() => { const c = (s) => { const n = document.querySelector(s); if (n) n.dispatchEvent(new MouseEvent("click", { bubbles: true })); }; c('[data-do="open:creatine"]'); c('[data-do="open:magnesium"]'); c('[data-do="mode:goals"]'); c('[data-do="open:fish-oil"]'); }); await p.waitForTimeout(700); await settled(p);
    ok(await p.locator("#sx-home").isVisible() !== await p.locator("#sx-profile").isVisible(), "fast taps: exactly one screen"); ok(await p.evaluate(() => getComputedStyle(document.querySelector("#sx-home").hidden ? document.querySelector("#sx-profile") : document.querySelector("#sx-home")).opacity) === "1", "and it is fully there");
    await p.goto(URL_ + "?a#creatine"); await open1(p, "#sx-profile #sx-data"); await settled(p); for (let i = 0; i < 6; i++) { await p.evaluate((i) => document.querySelector(`[data-do="part:${["dose", "safety", "more", "effects"][i % 4]}"]`).click(), i); await p.waitForTimeout(40); }
    await settled(p); ok(/Interactions|avoid|Side effects|Check with|Safe/i.test(await p.locator("#sx-panel").innerText()), "fast tabs: the last one wins");
    let block = true; await p.route("**/data/zinc.json*", (r) => block ? r.abort() : r.fallback()); await p.goto(URL_ + "?b"); await settled(p); await p.fill("#sx-q", "zinc"); await p.locator('#sx-choices [data-do="open:zinc"]').first().click();
    ok(await open1(p, "#sx-sheet") && /couldn|can.t|connection|try/i.test(await p.locator("#sx-sheet").innerText()), "a failed load says so"); block = false;
    await settled(p); await p.keyboard.press("Escape"); await until(p, () => !document.querySelector("#sx-sheet").open); await p.locator('#sx-choices [data-do="open:zinc"]').first().click(); ok(await until(p, () => /#zinc/.test(location.href)), "and works the next time");
  },
  // What the first visitors and the first review ran into (Dec 2026).
  async slow(p, ok) {
    const at = () => p.evaluate(() => [location.hash, document.body.dataset.view, history.state && history.state.up, document.querySelector("#sx-sheet").open]), h1 = () => p.evaluate(() => (document.querySelector("#sx-name") || {}).textContent || "");
    const hold = {}; await p.route("**/research-index/data/*.json*", (r) => r.fallback()); await p.route(/data\/(tribulus|collagen|zinc|iron)\.json/, async (r) => { const w = hold[/data\/(\w+)/.exec(r.request().url())[1]]; if (w === "fail") return r.abort(); if (w) await new Promise((f) => setTimeout(f, w)); return r.fallback().catch(() => {}); });
    // Try again, after a failure
    hold.zinc = "fail"; await p.goto(URL_ + "?c#zinc"); ok(await open1(p, "#sx-sheet"), "a link whose file fails says so"); hold.zinc = 0; await settled(p);
    await p.click("#sx-sheet .sx-softbtn"); ok(await until(p, () => location.hash === "#zinc" && !document.querySelector("#sx-sheet").open), "Try again opens it and the message goes"); await settled(p); ok(await h1() === "Zinc", "and the supplement stands there");
    // Index, one supplement, the search, another supplement: "Index" goes to the index at once
    await p.goto(URL_ + "?d"); await settled(p); await p.click('[data-do="open:creatine"]'); await until(p, () => location.hash === "#creatine"); await settled(p); await p.waitForTimeout(700);
    await p.click('.site-header [data-do="search"]'); await open1(p, "#sx-sheet"); await settled(p); await p.fill("#sx-pq", "magnesium"); await p.keyboard.press("Enter"); await until(p, () => location.hash === "#magnesium"); await settled(p); await p.waitForTimeout(700);
    ok(await p.evaluate(() => document.activeElement.id) === "sx-name", "opened from a sheet, the focus is on the new name");
    await p.click('[data-do="index"]'); ok(await until(p, () => document.body.dataset.view === "index" && !location.hash), "Index goes to the index, not to the supplement before"); await settled(p);
    // A comparison is still there on the way back
    await p.click('[data-do="mode:goals"]'); await settled(p); await p.click('[data-do="goal:muscle-strength"]'); await open1(p, "#sx-sheet"); await settled(p); await p.waitForTimeout(600); await p.click('#sx-sheet [data-do^="open:whey-protein"]'); await until(p, () => location.hash === "#whey-protein"); await settled(p); await p.waitForTimeout(700);
    await p.goBack(); ok(await open1(p, "#sx-sheet") && /Muscle strength/.test(await text(p, "#sx-sheet")), "Back from a compared supplement: the comparison"); await settled(p); await p.goForward(); await until(p, () => location.hash === "#whey-protein"); await settled(p); await p.waitForTimeout(700); await p.click('[data-do="index"]'); ok(await until(p, () => document.body.dataset.view === "index" && !document.querySelector("#sx-sheet").open), "Index from there: the index without it"); await settled(p);
    // Closing a sheet, or going somewhere else, drops what was on its way
    hold.collagen = 1500; await p.goto(URL_ + "?e#creatine"); await settled(p); await p.click('.site-header [data-do="search"]'); await open1(p, "#sx-sheet"); await settled(p); await p.fill("#sx-pq", "collagen"); await p.waitForTimeout(600); await p.locator('#sx-popup [data-do="open:collagen"]').click(); await p.click('#sx-sheet [data-do="close"]'); await p.waitForTimeout(2000); ok((await at())[0] === "#creatine", "a sheet closed while a supplement was loading: it stays closed");
    hold.tribulus = 1200; await p.evaluate(() => { location.hash = "tribulus"; }); await p.waitForTimeout(100); await p.evaluate(() => { location.hash = "iron"; }); await until(p, () => /Iron/.test(document.querySelector("#sx-name").textContent)); await p.waitForTimeout(1600); ok(await h1() === "Iron" && (await at())[0] === "#iron", "two addresses typed quickly: the last one stays");
    hold.zinc = "fail"; await p.goto(URL_ + "?f"); await settled(p); await p.evaluate(() => { location.hash = "zinc"; }); ok(await open1(p, "#sx-sheet") && (await at())[0] === "" , "a typed address that fails says so, and the address is the index's");
    // Protein Powder became three entries: its old address opens the index with them found, and clearing the search gives the whole index back
    await p.goto(URL_ + "?h#protein-powder"); ok(await until(p, () => !document.documentElement.classList.contains("sx-wait") && document.body.dataset.view === "index" && !location.hash && document.querySelector("#sx-q").value === "protein powder", null, 4000), "the old Protein Powder address opens the index, searched"); await settled(p);
    ok((await p.$$eval('#sx-dir [data-do^="open:"]', (l) => l.slice(0, 3).map((x) => x.dataset.do))).join() === "open:whey-protein,open:casein-protein,open:plant-protein", "and lists whey, casein and plant-based first");
    await p.goto(URL_ + "?i#creatine"); await settled(p); await p.evaluate(() => { location.hash = "protein-powder"; }); ok(await until(p, () => document.body.dataset.view === "index" && document.querySelector("#sx-q").value === "protein powder", null, 4000), "the same from inside another supplement"); await settled(p);
    // Damaged addresses
    for (const h of ["#%", "#%E0%A4", "#nothing-like-it"]) { await p.goto(URL_ + "?g" + h.length + h); ok(await until(p, () => !document.documentElement.classList.contains("sx-wait") && history.state && history.state.sx === "index" && !document.querySelector(".sx-before"), null, 4000), "the address " + h + ": the index, whole"); }
    // Typed before the script had arrived
    await p.route("**/sx.js", async (r) => { await new Promise((f) => setTimeout(f, 1200)); return r.fallback(); }); await p.goto(URL_ + "?h", { waitUntil: "commit" }); await p.locator("#sx-q").fill("zinc"); ok(await until(p, () => /Zinc/.test(document.querySelector("#sx-choices").textContent), null, 6000), "typed before the script was there: found once it is"); await p.unroute("**/sx.js");
    // A tap on another group while one is still changing
    await p.goto(URL_ + "?i"); await settled(p); await p.click('[data-do="mode:goals"]'); await settled(p); await p.evaluate(() => { document.querySelector('[data-do="topic:1"]').click(); document.querySelector('[data-do="topic:2"]').click(); }); await settled(p); ok(await p.locator('[data-do="topic:2"]').getAttribute("aria-pressed") === "true" && await p.locator(".sx-ghost").count() === 0 && await p.evaluate(() => { const l = [...document.querySelectorAll("#sx-matrix .sx-mxrow")].map((n) => n.dataset.id); return l.length > 20 && new Set(l).size === l.length; }), "two groups at once: the last one, each supplement once");
    // The browser reports the closing of a sheet late, and a tab was pressed meanwhile: the tab stays, also after a reload
    await p.goto(URL_ + "?l#creatine"); await settled(p); await p.locator(".sx-data-row").first().click(); await open1(p, "#sx-sheet"); await settled(p); await p.waitForTimeout(600);
    await p.evaluate(() => { const back = history.back.bind(history); history.back = () => setTimeout(back, 1300); }); await p.click("#sx-sheet [data-do=close]"); await until(p, () => !document.querySelector("#sx-sheet").open); await p.waitForTimeout(400); await p.click('[data-do="part:more"]'); await p.waitForTimeout(1500); await settled(p);
    ok(await p.evaluate(() => document.querySelector('[data-do="part:more"]').getAttribute("aria-pressed") === "true" && /forms/i.test(document.querySelector("#sx-panel").textContent)), "a sheet's step reported late doesn't undo the tab pressed since"); await p.reload(); await settled(p); ok(await p.locator('[data-do="part:more"]').getAttribute("aria-pressed") === "true", "and a reload keeps it");
    // A second tap in the same place: on Goals (the page slides up under the finger)
    await p.setViewportSize({ width: 390, height: 844 });
    for (const what of ["mode:goals"]) for (const gap of [150, 250, 400, 550]) {
      await p.goto(URL_ + "?tap" + what.length + gap); await settled(p); const n = p.locator(`[data-do="${what}"]`).first(); await p.waitForTimeout(400);
      const r = await n.boundingBox(); await p.mouse.click(r.x + r.width / 2, r.y + r.height / 2); await p.waitForTimeout(gap); await p.mouse.click(r.x + r.width / 2, r.y + r.height / 2); await p.waitForTimeout(900); ok(await p.evaluate(() => !location.hash && document.body.dataset.view === "index" && !document.querySelector("#sx-sheet").open), "two taps on " + what + ", " + gap + " ms apart: nothing opens by accident");
    }
    // A worry leads to the safety questions
    await p.goto(URL_ + "?worry"); await settled(p); await p.fill("#sx-q", "hair loss"); await p.click('[data-do="open:creatine:safety"]'); await until(p, () => location.hash === "#creatine"); await settled(p); ok(await p.locator('[data-do="part:safety"]').getAttribute("aria-pressed") === "true" && /Hair loss/i.test(await p.locator("#sx-panel").innerText()), "hair loss: Creatine, on its safety questions");
    // Focus after pressing something that goes away
    await p.goto(URL_ + "?j#creatine"); await settled(p); await p.focus('[data-do="part:dose"]'); await p.keyboard.press("Enter"); await settled(p); await p.focus('#sx-panel [data-do="part:safety"]'); await p.keyboard.press("Enter"); await settled(p); ok(await p.evaluate(() => document.activeElement.dataset.do) === "part:safety", "See safety: the focus is on the Safety tab");
  },
  // What Tony found on his phone (2026-12-29), so that none of it comes back.
  async notes(p, ok) {
    { // a phone that still holds an older list: the page must not use it (Tony, Dec 2026: ten rows became five on the way back from Goals)
      const old = fs.readFileSync(path_.join(ROOT, "supplement-research-index/data/index.js"), "utf8") + "window.SX_INDEX.list.length = 5;\n"; let asked = "";
      await p.route((u) => u.pathname.endsWith("/data/index.js"), (r) => { asked = new URL(r.request().url()).search; return asked === "?v=" + X.v ? r.fallback() : r.fulfill({ body: old, contentType: "text/javascript" }); });
      await p.goto(URL_ + "?old"); await settled(p); const count = () => p.locator("#sx-choices .sx-diritem").count(), was = await count();
      for (let i = 0; i < 2; i++) { await p.click('[data-do="mode:goals"]'); await p.waitForTimeout(700); await p.click('[data-do="mode:supplements"]'); await p.waitForTimeout(700); }
      ok(was === X.list.length && await count() === was && X.v && asked === "?v=" + X.v, "still every supplement after Goals and back, even with an old list saved on the phone");
      await p.unroute((u) => u.pathname.endsWith("/data/index.js")).catch(() => {}); await p.unrouteAll({ behavior: "ignoreErrors" });
    }
    await p.goto(URL_); await settled(p);
    const pts = await p.evaluate(() => { const box = (n) => { const r = n.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }; return { names: [...document.querySelectorAll("#sx-home .sx-sample")].map((n) => ({ on: n.classList.contains("sx-chosen"), dot: box(n.querySelector(".sx-other-dot, .sx-selected-dot")), tag: box(n.querySelector(".sx-plot-name")) })), rest: [...document.querySelectorAll("#sx-home .sx-context circle")].map(box) }; });
    const mid = (b) => (b[0] + b[2]) / 2, over = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
    ok(pts.names.length === 4 && pts.names.every((n) => Math.abs(mid(n.dot) - mid(n.tag)) < 1.5 && n.dot[1] - n.tag[3] > 0 && n.dot[1] - n.tag[3] < 12), "graph: every name stands centred right over its own dot");
    ok(!pts.names.some((n) => pts.rest.some((d) => over(n.tag, d)) || pts.names.some((m) => m !== n && (over(n.tag, m.dot) || over(n.tag, m.tag)))), "graph: no name on another dot"); ok(pts.rest.length + 4 >= 15 && pts.rest.length + 4 <= 20, "graph: 15 to 20 dots");
    ok(await p.evaluate(() => [...document.querySelectorAll("#sx-kinds button")].every((b) => b.closest(".seg") && parseFloat(getComputedStyle(b).fontSize) >= 20 && b.offsetHeight >= 48 && b.scrollWidth <= b.clientWidth)), "Supplements and Goals: the site's own buttons, with text big enough to read");
    ok(!await p.locator(".sx-jar, .sx-shelf").count(), "no pixel jars");
    const night = (s) => p.evaluate((s) => { const n = document.querySelector(s), c = n && n.querySelector(".sky-pane"); if (!c || !c.width) return 0; const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let k = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 170) k++; return k; }, s);
    const starry = async (s) => { for (let i = 0; i < 12; i++) { if (await night(s) > 3) return true; await p.waitForTimeout(150); } return false; };
    ok(await starry("#sx-home .sx-rank-card"), "stars behind the graph"); await p.evaluate(() => scrollTo(0, 400)); ok(await starry("#sx-choices .sx-dirlist"), "and on the dark buttons"); await p.evaluate(() => scrollTo(0, 0)); ok(await p.evaluate(() => getComputedStyle(document.querySelector("#sx-choices .sx-dirlist")).backgroundColor === getComputedStyle(document.querySelector(".sx-main-island")).backgroundColor), "with the light between them as it was");
    // Goals
    await p.goto(URL_ + "?n"); await settled(p); await p.evaluate(() => scrollTo(0, 200)); const y2 = await p.evaluate(() => scrollY); await p.evaluate(() => document.querySelector('[data-do="mode:goals"]').click()); await settled(p); ok(Math.abs(await p.evaluate(() => scrollY) - y2) < 1, "Goals: the page stays where it is");
    for (const i of [0, 1, 2]) {
      await p.click(`[data-do="topic:${i}"]`); await settled(p); const keys = await p.locator("#sx-mxhead [data-do^='goal:']").evaluateAll((l) => l.map((n) => n.dataset.do.slice(5))), want = X.list.filter((d) => d.r && d.r.some((r) => keys.includes(r.id || r[0]))).length, got = await p.locator("#sx-matrix .sx-mxrow").count();
      ok(got > 20 && (!want || got === want), "group " + (i + 1) + ": every supplement graded for it, " + got);
      const o = await p.evaluate(() => { const b = [...document.querySelectorAll("#sx-mxhead .sx-mhead span")].map((n) => n.getBoundingClientRect()), rows = [...document.querySelectorAll("#sx-matrix .sx-mxrow")]; return { heads: b.every((r, k) => !k || r.left - b[k - 1].right >= 6), white: [...document.querySelectorAll("#sx-mxhead svg")].every((n) => getComputedStyle(n).color === "rgb(255, 255, 255)"), names: rows.filter((r) => { const g = document.createRange(); g.selectNodeContents(r.querySelector(".sx-mxname > span:last-child")); return g.getBoundingClientRect().right > r.children[1].querySelector(".sx-badge, :scope")?.getBoundingClientRect().left - 3 && r.children[1].querySelector(".sx-badge"); }).map((r) => r.dataset.id) }; });
      ok(o.heads, "group " + (i + 1) + ": the names over the columns don't touch"); ok(o.white, "group " + (i + 1) + ": white icons"); ok(!o.names.length, "group " + (i + 1) + ": no name runs into its grades " + o.names);
    }
    ok(await starry("#sx-choices .sx-compare-panel"), "stars behind the goals"); ok(!/\?|too few/i.test(await p.locator(".sx-compare-panel").innerText()), "no note about a mark that isn't used");
    // A supplement: which way it went, and tabs that slide
    for (const id of ["creatine", "caffeine", "vitamin-d"]) {
      await p.goto(URL_ + "?n2#" + id); await open1(p, "#sx-profile #sx-data"); await settled(p); const eff = await p.locator("#sx-profile .sx-data-row .sx-effect").allInnerTexts(), bad = eff.map((t) => t.replace(/\s+/g, " ").trim()).filter((t) => !/^((Tiny|Small|Moderate|Large) (increase|decrease|improvement|decline)|Studies disagree|No effect|Too few studies)$/.test(t));
      ok(eff.length > 5 && !bad.length, id + ": every effect says which way it went " + bad);
      ok(await p.evaluate(() => [...document.querySelectorAll("#sx-profile .sx-data-row")].every((r) => { const g = document.createRange(); g.selectNodeContents(r.querySelector(".sx-effect")); return g.getBoundingClientRect().right <= r.querySelector(".sx-badge").getBoundingClientRect().left - 3; })), id + ": the effect keeps clear of the grade");
    }
    ok(await starry("#sx-profile .sx-data"), "stars behind a supplement's table");
    if (!(await p.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches))) for (const [part, w] of [["dose", 1], ["effects", -1]]) {
      // what the page asks the panel to do, and that each of it has run: a busy machine drops too many frames to catch it by eye
      const o = await p.evaluate(async (part) => {
        const n = document.querySelector("#sx-panel"), was = n.offsetHeight, did = [], real = Element.prototype.animate; Element.prototype.animate = function (k, o) { const a = real.call(this, k, o); if (this === n) did.push({ k, a, ms: o.duration }); return a; };
        document.querySelector(`[data-do="part:${part}"]`).click(); for (const end = performance.now() + 6000; performance.now() < end && did.length < 3;) await new Promise((r) => setTimeout(r, 20));
        await Promise.all(did.slice(1).map((d) => d.a.finished)); Element.prototype.animate = real; const x = (f) => +/translateX\((-?[\d.]+)px\)/.exec(f.transform)[1], [gone, came, box] = did.map((d) => d.k), s = getComputedStyle(n);
        return { n: did.length, gone: [gone[0].opacity, gone[1].opacity, x(gone[1])], came: [came[0].opacity, came[1].opacity, x(came[0])], box: box.map((f) => parseFloat(f.height)), was, now: n.offsetHeight, ms: did.map((d) => d.ms), rest: [s.opacity, s.transform] };
      }, part); await settled(p);
      ok(o.n === 3 && o.gone[0] === 1 && o.gone[1] === 0 && o.gone[2] * w < -1 && o.came[0] === 0 && o.came[1] === 1 && o.came[2] * w > 2 && o.box[0] === o.was && o.box[1] === o.now && o.was !== o.now && o.ms.every((t) => t > 80 && t < 500) && o.rest.join() === "1,none", "the " + part + " tab: out to one side, in from the other, and the box follows " + JSON.stringify(o));
    }
  },
  async busy(p, ok) {             // on a slow phone, a tab pressed just after a sheet has closed: what it shows takes taps (see wake() in sx.js)
    await p.goto(URL_ + "#probiotics"); await settled(p); await p.waitForTimeout(500); const c = await p.context().newCDPSession(p); await c.send("Emulation.setCPUThrottlingRate", { rate: 6 });
    const dead = await p.evaluate(async () => {
      const w = (ms) => new Promise((r) => setTimeout(r, ms)), q = (s) => document.querySelector(s), out = []; let i = 0;
      for (const d of [500, 460, 500, 540, 500, 460, 500, 540, 500]) {
        q('.site-header [data-do="search"]').click(); await w(900); q("#sx-sheet [data-do=close]").click(); await w(d); q(`[data-do="part:${["more", "effects"][i++ % 2]}"]`).click(); await w(1300);
        const n = q("#sx-panel"), r = n.firstElementChild.getBoundingClientRect(); if (!n.contains(document.elementFromPoint(r.left + 30, r.top + 24))) out.push(d); q("#sx-data").style.color = "red"; await w(200); q("#sx-data").style.color = "";
      } return out; });
    ok(!dead.length, "a panel opened just after a sheet closed takes taps" + (dead.length ? " (dead after " + dead + " ms)" : ""));
    await p.evaluate(() => { document.querySelector('.site-header [data-do="search"]').click(); }); await p.waitForTimeout(900); await p.evaluate(() => document.querySelector('#sx-popup [data-do="open:creatine"], #sx-sheet [data-do="open:creatine"]').click()); await until(p, () => location.hash === "#creatine", null, 9000); await p.waitForTimeout(2500);
    ok(await p.evaluate(() => { window.scrollTo(0, 0); const at = (s) => { const n = document.querySelector(s), r = n.getBoundingClientRect(); return n.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }; return at('[data-do="index"]') && at('[data-do="part:dose"]') && at("#sx-name"); }), "a supplement opened from a sheet takes taps too");
  },
  async very(p, ok) {             // a link on a very slow connection, and scripts that never come
    await p.route("**/data/tribulus.json*", async (r) => { await new Promise((f) => setTimeout(f, 8000)); return r.fallback().catch(() => {}); });
    await p.goto(URL_ + "#tribulus"); ok(await until(p, () => !document.documentElement.classList.contains("sx-wait") && !document.querySelector(".sx-before"), null, 7500), "after six seconds the index is there, graph and all"); await p.click('[data-do="open:creatine"]'); await until(p, () => location.hash === "#creatine"); await p.waitForTimeout(3500); ok(await p.evaluate(() => location.hash) === "#creatine", "what arrives late doesn't take over");
    { let told = ""; await p.route("**/api/monitor/report", (r) => { told += r.request().postData(); return r.fulfill({ status: 204, body: "" }); }); await p.route("**/sx.js", (r) => r.abort()); await p.goto(URL_ + "?m");
      for (let i = 0; i < 30 && !/supplement_index/.test(told); i++) await p.waitForTimeout(100); ok(/"supplement_index"/.test(told), "sx.js can't load: the site's error monitor hears about it"); await p.unroute("**/sx.js"); await p.unroute("**/api/monitor/report"); }
    for (const f of ["data/index.js", "sx-view.js"]) { const err = []; await p.route("**/" + f + "*", (r) => r.abort()); await p.goto(URL_ + "?k" + f.length); ok(await until(p, () => !document.documentElement.classList.contains("loading") && getComputedStyle(document.querySelector(".sx-scatter")).opacity === "1" && getComputedStyle(document.querySelector("#sx-n-trials")).opacity === "1"), "without " + f + " the graph and the totals still show"); await p.unroute("**/" + f); }
  },
  async fits(p, ok) {             // labels stay in their pills, and the header's buttons apart
    for (const id of ["melatonin", "probiotics", "creatine", "l-theanine"]) for (const w of [320, 390]) { await p.setViewportSize({ width: w, height: 800 }); await p.goto(URL_ + "?" + w + "#" + id); await settled(p); await p.click('[data-do="part:safety"]'); await settled(p); ok(await p.evaluate(() => [...document.querySelectorAll(".sx-safeRow .sx-badge")].every((b) => { const r = document.createRange(); r.selectNodeContents(b); const t = r.getBoundingClientRect(), k = b.getBoundingClientRect(), row = b.closest(".sx-safeRow").getBoundingClientRect(); return t.left >= k.left + 3 && t.right <= k.right - 3 && t.height <= k.height && k.right <= row.right + 1; })), id + " at " + w + ": every safety label fits"); }
    await p.setViewportSize({ width: 320, height: 700 }); await p.goto(URL_ + "?long#glutamine"); await settled(p); await p.locator('#sx-panel [data-do="outcome:muscle-damage"]').first().click(); await open1(p, "#sx-sheet"); await settled(p);
    for (const t of await p.locator('#sx-sheet .sx-tabs button').all()) { await t.click(); await settled(p); ok(await p.evaluate(() => { const b = document.querySelector("#sx-sheet .sx-modal-body"); return b.scrollWidth <= b.clientWidth; }), "a long link stays inside the sheet at 320: " + await t.innerText()); }
    for (const w of [390, 1240, 1280, 1300, 1340, 1366, 1440]) { await p.setViewportSize({ width: w, height: 800 }); await p.goto(URL_ + "?h" + w + "#creatine"); await settled(p); ok(await p.evaluate(() => { const a = document.querySelector(".bm-acct"), f = document.querySelector('.site-header [data-do="search"]').getBoundingClientRect(); const r = a && a.querySelector(".bm-acct-btn").getBoundingClientRect(); return !!r && r.width > 0 && (r.left >= f.right + 8 || r.right <= f.left - 8 || r.top >= f.bottom + 8 || r.bottom <= f.top - 8); }), "Sign in is there, and clear of the search button, at " + w); }
  },
  async keys(p, ok) {
    await p.goto(URL_); await settled(p); const seen = []; for (let i = 0; i < 40; i++) { await p.keyboard.press("Tab"); seen.push(await p.evaluate(() => { const n = document.activeElement, r = n.getBoundingClientRect(), s = getComputedStyle(n), dot = n.querySelector(":scope .sx-other-dot, :scope .sx-selected-dot, :scope .sx-plot-name"); return [n.dataset.do || n.id || n.className, r.width > 0, s.outlineStyle !== "none" || s.boxShadow !== "none" || (dot && getComputedStyle(dot).stroke === "rgb(255, 255, 255)")]; })); }
    ok(["sx-q", "mode:goals", "open:creatine", "open:magnesium"].every((k) => seen.some((s) => s[0] === k)), "Tab reaches the search, the switch and the rows"); ok(seen.filter((s) => /^(open|pin|mode)/.test(s[0])).every((s) => s[1] && s[2]), "with something to see on each: " + seen.filter((s) => /^(open|pin|mode)/.test(s[0]) && !(s[1] && s[2])).map((s) => s[0]));
    await p.focus('[data-do="open:magnesium"]'); await p.keyboard.press("Enter"); ok(await open1(p, "#sx-profile #sx-data"), "Enter opens a row"); await settled(p); await p.focus('[data-do="part:effects"]'); await p.keyboard.press("ArrowRight"); ok(await until(p, () => document.activeElement.dataset.do === "part:dose"), "arrows move along the tabs");
  },
};
const widthFree = async (p, ok, w) => { for (const h of ["", "#creatine", "#apple-cider-vinegar", "#prebiotic-fiber"]) { await p.goto(URL_ + "?w" + h); await settled(p); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), (h || "index") + ": nothing sticks out sideways"); } };

(async () => {
  const browser = await chromium.launch(), jobs = [];
  const add = (name, f, o) => { if (!ONLY || name.startsWith(ONLY)) jobs.push([name, f, o]); };
  for (const [n, f] of Object.entries(PARTS)) { add(n + " 390", f, { viewport: { width: 390, height: 844 }, hasTouch: true }); add(n + " 1280", f, { viewport: { width: 1280, height: 900 } }); add(n + " 390 reduced motion", f, { viewport: { width: 390, height: 844 }, reducedMotion: "reduce" }); }
  for (const w of [320, 375, 430, 768, 1024, 1440]) add("widths " + w, widthFree, { viewport: { width: w, height: 800 } });
  add("notes 360", PARTS.notes, { viewport: { width: 360, height: 760 }, hasTouch: true });
  add("links 390 without View Transitions", PARTS.links, { viewport: { width: 390, height: 844 }, noVT: true });
  const run = async ([name, f, o]) => {
    const { noVT, ...opts } = o, ctx = await browser.newContext({ ...opts, serviceWorkers: "block" }), p = await ctx.newPage(), ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL", name + ":", m); } };
    p.setDefaultTimeout(8000); p.on("pageerror", (e) => ok(false, "script error: " + e.message));
    if (noVT) await p.addInitScript(() => { delete Document.prototype.startViewTransition; const s = document.createElement("style"); s.textContent = "@view-transition{navigation:none!important}"; });
    await ctx.route("**/*", async (r) => {
      const u = new URL(r.request().url()); if (u.origin !== BASE || u.pathname.startsWith("/ingest")) return r.abort();
      const f = path_.join(ROOT, path_.normalize(decodeURIComponent(u.pathname)), u.pathname.endsWith("/") ? "index.html" : "");
      if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: "" }).catch(() => {});
      if (!noVT || !f.endsWith(".css")) return r.fulfill({ path: f }).catch(() => {});
      const body = fs.readFileSync(f, "utf8").replace(/@view-transition\s*{[^}]*}/g, "");
      await r.fulfill({ body, contentType: "text/css" }).catch(() => {});
    });
    try { await f(p, ok); } catch (e) { ok(false, "stopped: " + e.message.split("\n").slice(0, 3).join(" ")); }
    await ctx.close();
  };
  await Promise.all(Array.from({ length: 5 }, async () => { while (jobs.length) await run(jobs.shift()); }));
  await browser.close(); console.log("supplement-index: " + pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
})();

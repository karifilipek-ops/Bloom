// Films real movement on the site, frame by frame, into one picture per movement: look at these before anything goes live.
//   python3 -m http.server 8765 (in the repo), then   node tools/motion/film.js <folder for the pictures> [only these] [width]
//   e.g. node tools/motion/film.js /tmp/film trip:/fiber-calculator/,rank:calculate 390
// CALM=1 films with reduced motion. PUBLIC=1 serves the local copy under the live address, where accounts are on (the Trending Weight Tracker). Under 500 wide it films on a phone's own screen, where a page behaves differently from a narrow window.
// trip:<path>, back:<path>, fwd:<path> (browser Back then Forward) and direct:<path> (opened from a shared link, then home) work for every tool on the home page, so a new page can be laid beside an established one.
const { chromium } = require("playwright");
const fs = require("fs");
const LOCAL = process.env.BASE || "http://localhost:8765", LIVE = "https://www.bodymath.io", BASE = process.env.PUBLIC ? LIVE : LOCAL, OUT = process.argv[2], ONLY = process.argv[3] ? process.argv[3].split(",") : null, WIDTH = +process.argv[4] || 390;
const RANK = "/where-do-you-rank/";
const sleep = (p, ms) => p.waitForTimeout(ms);
const openHome = async (p, path) => { await p.goto(BASE + "/"); await sleep(p, 2500); await p.locator(`main.home > .panel a[href="${path}"]`).scrollIntoViewIfNeeded(); await sleep(p, 300); };
const openTool = async (p) => { await p.goto(BASE + RANK); await sleep(p, 2600); };
const goHome = (p) => p.locator(".site-header a.alltools:not([hidden])").evaluate((n) => n.click());      // (on a supplement in the Research Index it only shows for a keyboard)
const SX = "/supplement-research-index/", openIndex = async (p) => { await p.goto(BASE + SX); await sleep(p, 2600); }, openOne = async (p) => { await openIndex(p); await p.click('#sx-dir [data-do="open:creatine"]'); await sleep(p, 2200); };
const openForm = async (p, id = "squat", cat = "strength") => { await openTool(p); if (cat !== "strength") { await p.click("#rk-tab-" + cat); await sleep(p, 500); } await p.click(`[data-test=${id}]`); await sleep(p, 700); };
// A lift's weight and reps are the ruler and the stepper (dial.js): the exact weight is typed on its number.
const lift = async (p, lb) => { const w = "#rk-lift [data-part=weight]"; if (await p.locator(".dial-exact").isHidden()) { if (/not set/.test(await p.getAttribute(w, "aria-valuetext"))) await p.press(w, "Enter"); await p.press(w, "Enter"); } await p.fill(".dial-exact", String(lb)); await p.press("#rk-lift [data-part=reps]", "Home"); };
const slide = async (p, from, to, n, gap) => { const b = await p.locator("#rk-lift [data-part=weight]").boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2; await p.mouse.move(x + from, y); await p.mouse.down(); for (let i = 1; i <= n; i++) { await p.mouse.move(x + from + (to - from) * i / n, y); await sleep(p, gap); } await p.mouse.up(); };
const fill = async (p) => { await p.click("#sex [data-value=m]"); await lift(p, 315); await sleep(p, 200); };
const openResult = async (p) => { await openForm(p); await fill(p); await p.click("#rk-submit"); await sleep(p, 2600); };
const openTwo = async (p) => { await openResult(p); await p.click("[data-test=deadlift]"); await sleep(p, 600); await lift(p, 405); await p.click("#rk-submit"); await sleep(p, 2600); };
const creep = async (p) => { await p.mouse.move(200, 500); for (let i = 0; i < 16; i++) { await p.mouse.wheel(0, 5); await sleep(p, 40); } };
const openMax = async (p, lift = "bench") => { await p.goto(BASE + "/1-rep-max-calculator/"); await sleep(p, 1800); await p.click(`[data-name=lift] [data-value=${lift}]`); await p.click("#set-dial [data-part=number]"); await sleep(p, 300); };      // 225 for 5: the ruler's own suggestion
// a mouse drag along a calculator's ruler
const drag = async (p, id, by, n, gap) => { const b = await p.locator(`#${id} [data-part=weight]`).boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2; await p.mouse.move(x, y); await p.mouse.down(); for (let i = 1; i <= n; i++) { await p.mouse.move(x + by * i / n, y); await sleep(p, gap); } await p.mouse.up(); };
const aboutMe = async (p) => { await p.click("#sex [data-value=m]"); await p.click("#you-dial [data-part=number]"); await p.click("#you-dial [data-part=reps]"); };      // 180 lb, 30 years old
const openMuscle = async (p, id) => { await p.goto(BASE + "/muscle-gain-potential-calculator/"); await sleep(p, 1800); await p.locator("#" + id).evaluate((e) => e.scrollIntoView({ block: "center" })); await sleep(p, 500); };
const openFoot = async (p) => { await p.goto(BASE + "/protein-calculator-1/"); await sleep(p, 2500); await p.locator(".bm-acct-foot .bm-acct-btn").scrollIntoViewIfNeeded(); await sleep(p, 3500); };
const SCENES = {
  "home:open": { before: async () => {}, act: (p) => p.goto(BASE + "/"), ms: 4200 },      // the panel arrives and the tagline types itself
  "rank:open": { before: async () => {}, act: (p) => p.goto(BASE + RANK), ms: 2600 },      // the example draws itself
  "rank:sheet": { before: openTool, act: (p) => p.click("[data-test=squat]"), ms: 700 },
  "rank:weight-drag": { before: openForm, act: (p) => slide(p, 40, -60, 30, 16), ms: 500 },      // the ruler and its number: slowly
  "rank:weight-flick": { before: openForm, act: (p) => slide(p, 120, -120, 9, 6), ms: 700 },
  "rank:weight-plus": { before: async (p) => { await openForm(p); await lift(p, 95); await p.focus("#rk-lift [data-part=weight]"); await sleep(p, 300); }, act: (p) => p.click("#rk-lift [data-part='w+']"), ms: 300 },      // 95 to 100
  "rank:close": { before: openForm, act: (p) => p.click("#rk-entry .rk-x"), ms: 600 },
  "rank:category": { before: openTool, act: (p) => p.click("#rk-tab-body"), ms: 500 },
  "rank:error": { before: openForm, act: (p) => p.click("#rk-submit"), ms: 500 },
  "rank:calculate": { before: async (p) => { await openForm(p); await fill(p); }, act: (p) => p.click("#rk-submit"), ms: 2500 },
  "rank:calculate-scrolled": { size: [390, 600], before: async (p) => { await openTool(p); await p.evaluate(() => scrollTo(0, 260)); await p.click("[data-test=pull_ups]"); await sleep(p, 700); await p.click("#sex [data-value=m]"); await p.fill("#value", "12"); await sleep(p, 200); }, act: (p) => p.click("#rk-submit"), ms: 1200 },
  "rank:next-test": { before: async (p) => { await openResult(p); await p.click("[data-test=deadlift]"); await sleep(p, 700); await lift(p, 405); }, act: (p) => p.click("#rk-submit"), ms: 2500 },
  "rank:result-to-result": { before: openTwo, act: (p) => p.click("[data-test=squat]"), ms: 800 },
  "rank:result-category": { before: openResult, act: (p) => p.click("#rk-tab-cardio"), ms: 500 },
  "rank:crowd-then-drag": { before: openResult, act: async (p) => { const b = await p.locator("#rk-range").boundingBox(), y = b.y + 24, x = (f) => b.x + 12 + (b.width - 24) * f; await p.click("#rk-who button:last-child"); await p.mouse.move(x(0.5), y); await p.mouse.down(); for (let i = 0; i <= 30; i++) await p.mouse.move(x(0.5 - 0.3 * i / 30), y); await p.mouse.up(); }, ms: 300 },
  "rank:crowd": { before: openResult, act: (p) => p.click("#rk-who button:last-child"), ms: 600 },
  "rank:scroll": { before: openResult, act: creep, ms: 1500 },      // nothing changes size: the page only scrolls
  "rank:home-scroll": { before: openTool, act: creep, ms: 1500 },
  "rank:own-scroll": { before: async (p) => { await openResult(p); await p.click("#rk-back"); await sleep(p, 1200); }, act: creep, ms: 1200 },      // their own result on the tool's home
  "rank:all-tests-scrolled": { before: async (p) => { await openResult(p); await creep(p); await sleep(p, 300); }, act: (p) => p.click("#rk-back"), ms: 1000 },
  "rank:leave-scrolled": { before: async (p) => { await openHome(p, RANK); await p.click(`main.home > .panel a[href="${RANK}"]`); await sleep(p, 2600); await creep(p); await sleep(p, 300); }, act: (p) => p.goBack(), ms: 1400 },
  "rank:slider": { before: openResult, act: async (p) => { const b = await p.locator("#rk-range").boundingBox(), y = b.y + 24; const x = (f) => b.x + 12 + (b.width - 24) * f; await p.mouse.move(x(0.82), y); await p.mouse.down(); for (let i = 0; i <= 70; i++) await p.mouse.move(x(0.95 - 0.8 * i / 70), y); await p.mouse.up(); }, ms: 300 },
  "rank:fat-ask": { before: async (p) => { await openForm(p, "ffmi", "body"); await p.click(".bf-guide summary"); await sleep(p, 300); await p.locator("#bf-sex").scrollIntoViewIfNeeded(); await sleep(p, 300); }, act: (p) => p.click("#bf-sex [data-value=m]"), ms: 900 },
  "rank:height": { before: async (p) => { await openForm(p, "height", "body"); await p.click("#sex [data-value=m]"); await p.click('.rk-hb[data-dir="1"]'); await sleep(p, 300); }, act: (p) => p.click("#rk-submit"), ms: 2300 },
  "rank:share": { before: openResult, act: (p) => p.click("#rk-share"), ms: 800 },
  "rank:share-tabs": { before: async (p) => { await openResult(p); await p.click("#rk-share"); await sleep(p, 900); }, act: (p) => p.click("#rk-kind-sticker"), ms: 600 },
  "rank:all-tests": { before: openResult, act: (p) => p.click("#rk-back"), ms: 1000 },
  // An answer changes while an old result is up: the result goes, and nothing above it may move.
  "tdee:change": { before: async (p) => { await p.goto(BASE + "/calorie-calculator-tdee/"); await sleep(p, 1500); await p.fill("#weight", "180"); await p.click("#form [type=submit]"); await sleep(p, 1500); await p.locator("#steps").scrollIntoViewIfNeeded(); await sleep(p, 300); }, act: (p) => p.click("[data-name=hours] button >> nth=2"), ms: 700 },
  "tdee:calculate-low": { before: async (p) => { await p.goto(BASE + "/calorie-calculator-tdee/"); await sleep(p, 1500); await p.fill("#weight", "180"); await p.setViewportSize({ width: p.viewportSize().width, height: 420 }); await p.evaluate(() => { const b = document.querySelector("#form [type=submit]").getBoundingClientRect(); window.scrollBy(0, b.top - 150); }); await sleep(p, 500); }, act: (p) => p.click("#form [type=submit]"), ms: 1400 },
  // What every calculator shares (calc.js, day.css). Film these with PUBLIC=1 as well: the save card only loads under the live address.
  "tdee:calculate": { before: async (p) => { await p.goto(BASE + "/calorie-calculator-tdee/"); await sleep(p, 1800); await p.fill("#weight", "180"); await p.evaluate(() => { document.activeElement.blur(); const b = document.querySelector("#form [type=submit]"); window.scrollBy({ top: b.getBoundingClientRect().top - 560, behavior: "instant" }); }); await sleep(p, 300); }, act: (p) => p.evaluate(() => document.querySelector("#form [type=submit]").click()), ms: 1500 },
  "tdee:question": { before: async (p) => { await p.goto(BASE + "/calorie-calculator-tdee/"); await sleep(p, 1800); await p.locator("main .faq summary").first().evaluate((e) => e.scrollIntoView({ block: "center" })); await sleep(p, 300); }, act: (p) => p.evaluate(() => document.querySelector("main .faq summary").click()), ms: 800 },
  "tdee:question-close": { before: async (p) => { await p.goto(BASE + "/calorie-calculator-tdee/"); await sleep(p, 1800); await p.locator("main .faq summary").first().evaluate((e) => { e.scrollIntoView({ block: "center" }); e.click(); }); await sleep(p, 900); }, act: (p) => p.evaluate(() => document.querySelector("main .faq summary").click()), ms: 700 },
  "tdee:choose": { before: async (p) => { await p.goto(BASE + "/calorie-calculator-tdee/"); await sleep(p, 1800); }, act: (p) => p.evaluate(() => document.querySelector("[data-name=sex] [data-value=f]").click()), ms: 400 },
  "tdee:note": { before: async (p) => { await p.goto(BASE + "/calorie-calculator-tdee/"); await sleep(p, 1800); await p.evaluate(() => document.querySelector("main .info").scrollIntoView({ block: "center" })); await sleep(p, 300); }, act: (p) => p.evaluate(() => document.querySelector("main .info").click()), ms: 400 },
  // From the result to the next calculator, then browser Back: the answers and the result are simply there.
  "tdee:browser-back": { before: async (p) => { await p.goto(BASE + "/calorie-calculator-tdee/"); await sleep(p, 1500); await p.click("[data-name=sex] [data-value=f]"); await p.fill("#weight", "150"); await p.click("#form [type=submit]"); await sleep(p, 1800); await p.click("a.next-card"); await sleep(p, 2200); }, act: (p) => p.goBack(), ms: 1600 },
  "tdee:browser-back-top": { before: async (p) => { await p.goto(BASE + "/calorie-calculator-tdee/"); await sleep(p, 1500); await p.goto(BASE + "/protein-calculator-1/"); await sleep(p, 2200); }, act: (p) => p.goBack(), ms: 1800 },
  "tdee:sex": { before: async (p) => { await p.goto(BASE + "/calorie-calculator-tdee/"); await sleep(p, 1500); }, act: (p) => p.click("[data-name=sex] [data-value=f]"), ms: 600 },
  "tdee:pace": { before: async (p) => { await p.goto(BASE + "/calorie-calculator-tdee/"); await sleep(p, 1500); await p.fill("#weight", "180"); await p.click("[data-name=hours] button >> nth=2"); await p.click("#form [type=submit]"); await sleep(p, 1500); await p.locator(".goal-target").scrollIntoViewIfNeeded(); await sleep(p, 300); }, act: (p) => p.click("#g-pace button >> nth=1"), ms: 800 },
  "tdee:goal-greyed": { before: async (p) => { await p.goto(BASE + "/calorie-calculator-tdee/"); await sleep(p, 1500); await p.fill("#weight", "180"); await p.click("#form [type=submit]"); await sleep(p, 1500); await p.locator(".goal-target").scrollIntoViewIfNeeded(); await sleep(p, 300); }, act: async (p) => { await p.click("[data-name=goal] [data-value=bulk]"); await sleep(p, 600); await p.click("[data-name=goal] [data-value=cut]"); }, ms: 1300 },
  "fiber:minimum": { before: async (p) => { await p.goto(BASE + "/fiber-calculator/"); await sleep(p, 1500); await p.fill("#kcal", "1600"); }, act: (p) => p.click("#form [type=submit]"), ms: 1500 },
  "fiber:per-100": { before: async (p) => { await p.goto(BASE + "/fiber-calculator/"); await sleep(p, 1500); await p.locator(".fbl-switch").scrollIntoViewIfNeeded(); await p.evaluate(() => scrollBy(0, 400)); await sleep(p, 400); }, act: (p) => p.click(".fbl-switch [data-metric=cal]"), ms: 900 },
  "orm:calculate": { before: async (p) => { await openMax(p); }, act: (p) => p.click("#form [type=submit]"), ms: 2600 },
  "orm:pick": { before: async (p) => { await openMax(p); await p.click("#form [type=submit]"); await sleep(p, 2600); }, act: async (p) => { const b = await p.locator("#orm-chart").boundingBox(), u = b.width / 368; await p.mouse.move(b.x + 73 * u, b.y + 180 * u); await p.mouse.down(); for (let i = 1; i <= 22; i++) { await p.mouse.move(b.x + (73 + 12 * i) * u, b.y + 180 * u); await sleep(p, 30); } await p.mouse.up(); }, ms: 300 },
  "orm:bw-drag": { before: async (p) => { await openMax(p); await p.click("#form [type=submit]"); await sleep(p, 2600); await p.locator("#you-dial").evaluate((e) => e.scrollIntoView({ block: "center" })); await sleep(p, 400); }, act: (p) => drag(p, "you-dial", -70, 30, 16), ms: 500 },
  "orm:age": { before: async (p) => { await openMax(p); await p.click("#form [type=submit]"); await sleep(p, 2600); await p.locator("#you-dial").evaluate((e) => e.scrollIntoView({ block: "center" })); await sleep(p, 400); }, act: async (p) => { await p.click("#you-dial [data-part=reps]"); await sleep(p, 250); await p.click("#you-dial [data-part='r+']"); await sleep(p, 250); await p.click("#you-dial [data-part=reps]"); await sleep(p, 250); await p.keyboard.type("52", { delay: 120 }); await p.keyboard.press("Enter"); }, ms: 400 },
  "orm:level": { before: async (p) => { await openMax(p); await p.click("#form [type=submit]"); await sleep(p, 1500); await aboutMe(p); await sleep(p, 300); }, act: (p) => p.click("#lvl-go"), ms: 2200 },
  "orm:change": { before: async (p) => { await openMax(p); await p.click("#form [type=submit]"); await sleep(p, 1200); await aboutMe(p); await p.click("#lvl-go"); await sleep(p, 1600); }, act: (p) => p.click("#you-dial [data-part='w+']"), ms: 900 },
  "orm:again": { before: async (p) => { await openMax(p); await p.click("#form [type=submit]"); await sleep(p, 1200); await aboutMe(p); await p.click("#lvl-go"); await sleep(p, 1500); await p.evaluate(() => scrollTo(0, 60)); await sleep(p, 800); await p.click("#set-dial [data-part='r-']"); await sleep(p, 500); }, act: (p) => p.click("#form [type=submit]"), ms: 1600 },
  "orm:units": { before: async (p) => { await openMax(p); await p.click("#form [type=submit]"); await sleep(p, 1200); await aboutMe(p); await p.click("#lvl-go"); await sleep(p, 1500); await p.locator("[data-name=units]").scrollIntoViewIfNeeded(); await sleep(p, 500); }, act: (p) => p.click("[data-name=units] [data-value=metric]"), ms: 600 },
  // Supplement Research Index
  "sx:open": { before: async () => {}, act: (p) => p.goto(BASE + SX), ms: 2600 },
  "sx:link": { before: async () => {}, act: (p) => p.goto(BASE + SX + "#magnesium"), ms: 2600 },
  "sx:supplement": { before: openIndex, act: (p) => p.click('#sx-dir [data-do="open:magnesium"]'), ms: 2200 },
  "sx:supplement-scrolled": { size: [390, 600], before: async (p) => { await openIndex(p); await p.locator('#sx-dir [data-do="open:beetroot"]').scrollIntoViewIfNeeded(); await sleep(p, 400); }, act: (p) => p.click('#sx-dir [data-do="open:beetroot"]'), ms: 2200 },
  "sx:back": { before: openOne, act: (p) => p.click("[data-do=index]"), ms: 1000 },
  "sx:pin": { before: openIndex, act: (p) => p.click('[data-do="pin:caffeine"] .sx-tag'), ms: 600 },
  "sx:goals": { before: openIndex, act: (p) => p.click('[data-do="mode:goals"]'), ms: 700 },
  "sx:topic": { before: async (p) => { await openIndex(p); await p.click('[data-do="mode:goals"]'); await sleep(p, 900); await p.evaluate(() => document.querySelector("#sx-topics").scrollIntoView()); await sleep(p, 300); }, act: (p) => p.click('[data-do="topic:1"]'), ms: 800 },
  "sx:supplements": { before: async (p) => { await openIndex(p); await p.click('[data-do="mode:goals"]'); await sleep(p, 900); }, act: (p) => p.click('[data-do="mode:supplements"]'), ms: 700 },
  "sx:topic-back": { before: async (p) => { await openIndex(p); await p.click('[data-do="mode:goals"]'); await sleep(p, 900); await p.click('[data-do="topic:2"]'); await sleep(p, 900); }, act: (p) => p.click('[data-do="topic:0"]'), ms: 800 },
  "sx:topic-scrolled": { before: async (p) => { await openIndex(p); await p.click('[data-do="mode:goals"]'); await sleep(p, 900); await p.evaluate(() => scrollTo(0, 1500)); await sleep(p, 300); }, act: (p) => p.click('[data-do="topic:1"]'), ms: 800 },
  "sx:part-scrolled": { before: async (p) => { await openOne(p); await p.evaluate(() => scrollTo(0, 420)); await sleep(p, 300); }, act: (p) => p.click('[data-do="part:safety"]'), ms: 700 },
  "sx:part": { before: openOne, act: (p) => p.click('[data-do="part:dose"]'), ms: 600 },
  "sx:dot": { before: openOne, act: (p) => p.evaluate(() => document.querySelector('[data-do="dot:body-fat"], .sx-detail-plot [data-do^="dot:"]:not(.sx-chosen)').dispatchEvent(new MouseEvent("click", { bubbles: true }))), ms: 700 },
  "sx:sheet": { before: openOne, act: (p) => p.click(".sx-data-row"), ms: 700 },
  "sx:sheet-tab": { before: async (p) => { await openOne(p); await p.click(".sx-data-row"); await sleep(p, 900); }, act: (p) => p.click('[data-do="sub:1"]'), ms: 600 },
  "sx:sheet-close": { before: async (p) => { await openOne(p); await p.click(".sx-data-row"); await sleep(p, 900); }, act: (p) => p.click('#sx-sheet [data-do=close]'), ms: 600 },
  "sx:compare-to-supplement": { before: async (p) => { await openIndex(p); await p.click('[data-do="mode:goals"]'); await sleep(p, 900); await p.click('[data-do="goal:muscle-strength"]'); await sleep(p, 900); }, act: (p) => p.click('#sx-sheet [data-do^="open:caffeine"]'), ms: 2200 },
  "sx:fold": { before: async (p) => { await openOne(p); await p.click('[data-do="part:more"]'); await sleep(p, 700); }, act: (p) => p.click("#sx-panel summary"), ms: 600 },
  "sx:back-to-compare": { before: async (p) => { await openIndex(p); await p.click('[data-do="mode:goals"]'); await sleep(p, 900); await p.click('[data-do="goal:muscle-strength"]'); await sleep(p, 900); await p.click('#sx-sheet [data-do^="open:caffeine"]'); await sleep(p, 2200); }, act: (p) => p.goBack(), ms: 1200 },
  "sx:home": { before: openOne, act: (p) => p.click(".site-header .brand-mark"), ms: 1400 },
  "orm:drag": { before: (p) => openMax(p), act: (p) => drag(p, "set-dial", -60, 30, 16), ms: 500 }, "orm:flick": { before: (p) => openMax(p), act: (p) => drag(p, "set-dial", -120, 9, 6), ms: 900 },
  "muscle:height-drag": { before: (p) => openMuscle(p, "height-dial"), act: (p) => drag(p, "height-dial", -70, 30, 16), ms: 500 },      // 5'9" to 6'1": over 5'10" and the foot
  "muscle:wrist-flick": { before: (p) => openMuscle(p, "wrist-dial"), act: (p) => drag(p, "wrist-dial", 120, 9, 6), ms: 900 },
  "muscle:years-drag": { before: (p) => openMuscle(p, "years-dial"), act: (p) => drag(p, "years-dial", -130, 30, 16), ms: 500 }, "muscle:years-minus": { before: (p) => openMuscle(p, "years-dial"), act: (p) => p.click("#years-dial [data-part='w-']"), ms: 400 },
  "muscle:ankle-ten": { before: async (p) => { await openMuscle(p, "ankle-dial"); await p.evaluate(() => { const a = document.getElementById("ankle"); a.value = "9.8"; a.dispatchEvent(new Event("input", { bubbles: true })); }); await sleep(p, 500); }, act: (p) => drag(p, "ankle-dial", -50, 30, 16), ms: 500 },      // over 10 in: the point stays put
  "muscle:units": { before: async (p) => { await openMuscle(p, "height-dial"); await p.click("#height-dial [data-part=number]"); await sleep(p, 300); }, act: (p) => p.click("[data-name=units] [data-value=metric]"), ms: 600 },
  "muscle:sex": { before: (p) => openMuscle(p, "tbf-dial"), act: (p) => p.evaluate(() => document.querySelector("[data-name=sex] [data-value=f]").click()), ms: 700 },      // the target goes 10 to 20 by itself
  "muscle:sex-height": { before: (p) => openMuscle(p, "height-dial"), act: (p) => p.click("[data-name=sex] [data-value=f]"), ms: 700 },      // the suggestions turn into a woman's
  "muscle:error": { before: (p) => openMuscle(p, "height-dial"), act: (p) => p.evaluate(() => document.querySelector("#form [type=submit]").click()), ms: 700 },
  // The footer's "sign in" and its sheet (accounts have to be on: PUBLIC=1)
  "signin:open": { before: openFoot, act: (p) => p.click(".bm-acct-foot .bm-acct-btn"), ms: 900 },
  "signin:email": { before: async (p) => { await openFoot(p); await p.click(".bm-acct-foot .bm-acct-btn"); await sleep(p, 1500); }, act: (p) => p.click('dialog [data-si="open"]'), ms: 600 },
  "signin:close": { before: async (p) => { await openFoot(p); await p.click(".bm-acct-foot .bm-acct-btn"); await sleep(p, 1500); }, act: (p) => p.click('dialog [data-mb="close"]'), ms: 900 },
  "rank:home": { before: openResult, act: (p) => p.click(".site-header a[href='/']"), ms: 1400 },
};
const scene = (n) => { const m = n.match(/^(trip|back|direct|fwd):(\/.*)$/); if (!m) return SCENES[n]; const path = m[2];
  if (m[1] === "fwd") return { before: async (p) => { await openHome(p, path); await p.click(`main.home > .panel a[href="${path}"]`); await sleep(p, 2200); await p.evaluate(() => scrollTo(0, 900)); await sleep(p, 500); await p.goBack(); await sleep(p, 2200); }, act: (p) => p.goForward(), ms: 1800 };      // scrolled down, browser Back, then Forward
  if (m[1] === "direct") return { before: async (p) => { await p.goto(BASE + path); await sleep(p, 2200); }, act: goHome, ms: 1500 };      // opened from a shared link, then home
  return m[1] === "trip" ? { before: (p) => openHome(p, path), act: (p) => p.click(`main.home > .panel a[href="${path}"]`), ms: 1500 }
    : { before: async (p) => { await openHome(p, path); await p.click(`main.home > .panel a[href="${path}"]`); await sleep(p, 2200); }, act: goHome, ms: 1500 }; };

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch(), names = ONLY || Object.keys(SCENES).concat("trip:" + RANK, "trip:/1-rep-max-calculator/", "back:" + RANK, "back:/1-rep-max-calculator/");
  const one = async (name) => {
    const s = scene(name), ctx = await browser.newContext({ viewport: s.size ? { width: s.size[0], height: s.size[1] } : { width: WIDTH, height: WIDTH > 700 ? 900 : 844 }, isMobile: WIDTH < 500, hasTouch: WIDTH < 500, reducedMotion: process.env.CALM ? "reduce" : "no-preference" }), p = await ctx.newPage(); p.on("pageerror", (e) => console.log(name, "ERROR", e.message));
    if (process.env.PUBLIC) await ctx.route(LIVE + "/**", async (r) => { const u = new URL(r.request().url()); await r.fulfill({ response: await r.fetch({ url: LOCAL + u.pathname + u.search }) }).catch(() => {}); });
    await p.route(/supabase|ingest/, (r) => r.abort());
    await ctx.addInitScript(require("../../tests/lib/choices.js").choices);      // the calculators open with nothing chosen: Calculate needs an answer to each
    await s.before(p);
    const cdp = await ctx.newCDPSession(p), shots = [];
    cdp.on("Page.screencastFrame", (f) => { shots.push({ t: f.metadata.timestamp, d: f.data }); cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {}); });
    await cdp.send("Page.startScreencast", { format: "jpeg", quality: 80, everyNthFrame: 1 }); await sleep(p, 120); const from = shots.length ? shots.at(-1).t : 0;
    await s.act(p); await sleep(p, s.ms + (process.env.PUBLIC ? 1500 : 0)); await cdp.send("Page.stopScreencast").catch(() => {});
    let run = shots.filter((x) => x.t >= from); const gap = Math.max(1, Math.ceil(run.length / 36)); const kept = run.filter((x, i) => i % gap === 0 || i === run.length - 1), w = WIDTH > 700 ? 400 : 190;
    const sheet = await browser.newPage({ viewport: { width: 12 * (w + 6) + 6, height: 600 } });
    await sheet.setContent(`<body style="margin:6px;background:#fff;font:11px sans-serif;display:grid;grid-template-columns:repeat(${WIDTH > 700 ? 6 : 12},${w}px);gap:6px">` + kept.map((x) => `<div>${Math.round((x.t - run[0].t) * 1000)} ms<br><img width=${w} src="data:image/jpeg;base64,${x.d}"></div>`).join(""));
    const file = OUT + "/" + name.replace(/[^a-z0-9]+/gi, "-").replace(/-$/, "") + ".png"; await sheet.screenshot({ path: file, fullPage: true }); await sheet.close(); await ctx.close();
    console.log(name, run.length + " frames ->", file);
  };
  while (names.length) await Promise.all(names.splice(0, 4).map((n) => one(n).catch((e) => console.log(n, "FAILED", e.message.split("\n")[0]))));
  await browser.close();
})();

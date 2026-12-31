// Browser test: what the calculators do with your answers. Switching units converts the numbers, a changed answer clears the
// old result, the strength levels agree with the table, no calorie target goes below BMR, and no result widens a phone's page.
//   npm ci, then node tests/answers.browser.js
const { chromium } = require("playwright");
const fs = require("fs"), path_ = require("path"), ROOT = path_.join(__dirname, ".."), BASE = "https://www.bodymath.io";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; if (process.env.VERBOSE) console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + (JSON.stringify(a) === JSON.stringify(b) ? "" : ": got " + JSON.stringify(a) + ", want " + JSON.stringify(b)));
// Each page: what to type to get a result, and what those numbers become in metric. `set` clicks choices first.
const PAGES = {
  "1-rep-max-calculator": { set: [["lift", "bench"], ["reps", "1"]], fill: { weight: "225" }, metric: { weight: "102.1" } },
  "calorie-calculator-tdee": { fill: { weight: "180" }, metric: { weight: "81.6" } },
  "protein-calculator-1": { fill: { weight: "180" }, metric: { weight: "81.6" } },
  "how-long-should-i-diet-calculator": { fill: { weight: "200", goal: "15" }, metric: { weight: "90.7", goal: "15" } },
  "muscle-gain-potential-calculator": { set: [["years", "0"]], fill: { "height-ft": "5", "height-in": "10", weight: "180", wrist: "7", ankle: "9", bf: "20" }, metric: { "height-cm": "177.8", weight: "81.6", wrist: "17.78", ankle: "22.86", bf: "20" } },
  "vo2-max-calculator": { set: [["method", "walk6"]], fill: { age: "30", weight: "170", rhr: "15", "w6-d": "0.4" }, metric: { age: "30", weight: "77.1", rhr: "15", "w6-d": "0.64" } },
  "fiber-calculator": { set: [["mode", "estimate"], ["sex", "male"]], fill: { weight: "180" }, metric: { weight: "81.6" } },
};
(async () => {
  const browser = await chromium.launch();
  const open = async (dir, width, base = BASE, asks = false) => {      // asks: leave the unanswered questions unanswered
    const ctx = await browser.newContext({ viewport: { width: width || 390, height: 844 }, reducedMotion: "reduce" }), p = await ctx.newPage(); if (!asks) await ctx.addInitScript(require("./lib/choices.js").choices);
    await ctx.route("**/*", async (r) => { const u = new URL(r.request().url()), f = path_.join(ROOT, path_.normalize(decodeURIComponent(u.pathname)), u.pathname.endsWith("/") ? "index.html" : ""); if (u.origin !== base || u.pathname.startsWith("/ingest")) return r.abort();
      // Off the public hosts the launch branch turns accounts on only where /api/habits/env names a (staging) project;
      // nothing answers for it here (every request off this origin is refused), so only the page's own code runs.
      if (base !== BASE && u.pathname === "/api/habits/env") return r.fulfill({ contentType: "application/javascript", body: 'window.BM_HABITS_ENV={"enabled":true,"supabaseUrl":"https://bmreview.supabase.co","supabaseKey":"sb_publishable_review"};' });
      await (fs.existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404, body: "" })).catch(() => {}); });
    p.on("pageerror", (e) => ok(false, dir + ": " + e.message)); await p.goto(base + "/" + dir + "/"); await p.waitForTimeout(700); await p.evaluate(() => Promise.all(["16px VT323", "16px Silkscreen"].map((f) => document.fonts.load(f)))); return p;
  };
  const pick = async (p, name, v) => { const b = p.locator(`:is(.seg[data-name="${name}"], #${name}) button[data-value="${v}"]`); await ((await b.isVisible()) || !(await b.evaluate((e) => e.closest(".field").querySelector(".dial"))) ? b.click() : b.evaluate((e) => e.click())); };
  // A box under a ruler (dial.js) is hidden and is written in as the ruler does; tests/dial.browser.js works the rulers themselves by hand.
  const write = async (p, id, v) => { const b = p.locator("#" + id); if (await b.isVisible()) return b.fill(v); await b.evaluate((e, x) => { e.value = x; e.dispatchEvent(new Event("input", { bubbles: true })); }, v); };
  const fill = async (p, o) => { for (const [k, v] of Object.entries(o)) await write(p, k, v); };
  const read = (p, o) => p.evaluate((ids) => Object.fromEntries(ids.map((i) => [i, document.getElementById(i).value])), Object.keys(o));
  const go = async (p) => { await p.click('#form button[type="submit"]'); await p.waitForTimeout(60); };
  const shown = (p) => p.locator("#results").isVisible();
  const slide = (p, id, v) => p.evaluate(([i, x]) => { const e = document.getElementById(i); e.value = x; e.dispatchEvent(new Event("input", { bubbles: true })); }, [id, v]);

  const page = async ([dir, c]) => {
    const p = await open(dir); for (const s of c.set || []) await pick(p, ...s);
    await fill(p, c.fill); await go(p); ok(await shown(p), dir + ": gives a result");
    await pick(p, "units", "metric"); eq(await read(p, c.metric), c.metric, dir + ": to metric"); ok(!await shown(p), dir + ": switching units clears the old result");
    await go(p); ok(await shown(p), dir + ": the converted numbers give a result");
    await pick(p, "units", "imperial"); eq(await read(p, c.fill), c.fill, dir + ": and straight back, exactly as typed");
    await pick(p, "units", "metric"); eq(await read(p, c.metric), c.metric, dir + ": and to metric again"); await pick(p, "units", "imperial");
    const box = Object.keys(c.fill).find((k) => /weight|^bw/.test(k));
    await go(p); await write(p, box, "190"); ok(!await shown(p), dir + ": typing a new number clears the old result");
    await go(p); ok(await shown(p), dir + ": and the button brings a new one");
    await write(p, box, ""); await go(p); ok(!await shown(p), dir + ": an error never sits above an old result");
    await fill(p, c.fill);
    const sex = { "1-rep-max-calculator": ["reps", "5"], "fiber-calculator": ["sex", "female"] }[dir] || ["sex", "f"];
    await go(p); await pick(p, ...sex); ok(!await shown(p), dir + ": a different choice clears the old result");
    if (await p.locator("#bf").count()) { await go(p); await slide(p, "bf", "30"); ok(!await shown(p), dir + ": moving the body fat slider clears it"); await go(p); await p.evaluate(() => { document.querySelector(".bf-guide").open = true; }); await p.click(".bf-card >> nth=1"); ok(!await shown(p), dir + ": so does tapping a body fat picture"); }
    await p.evaluate(() => { document.querySelectorAll("#form input[type=number]").forEach((i) => { i.value = ""; }); }); await pick(p, "units", "metric");
    eq(await p.evaluate(() => [...document.querySelectorAll("#form input[type=number]")].filter((i) => i.value).map((i) => i.id)), [], dir + ": empty boxes stay empty");
    // Back from Google sign-in, on a page that starts in the other unit: auth.js replays the answers, and the unit switch must not convert them again.
    // (Accounts are off on the public address, so this part runs on localhost, with nothing outside it reachable.)
    await p.context().close(); if (dir.startsWith("fiber")) return fits();
    const l = await open(dir, 390, "http://localhost"); await resumed(l); await l.context().close(); return fits();
    async function resumed(p) { for (const s of c.set || []) await pick(p, ...s); await fill(p, c.fill); await pick(p, "units", "metric"); await go(p); const was = await read(p, c.metric);
    await p.evaluate(() => { const own = window.BMSaveSource && window.BMSaveSource.snapshot(), i = own ? own.inputs : {}, f = document.getElementById("form");
      if (!own) { f.querySelectorAll(".seg[data-name]").forEach((g) => { if (g.dataset.value != null) i[g.dataset.name] = g.dataset.value; }); f.querySelectorAll("select[id]").forEach((e) => { i[e.id] = e.value; }); f.querySelectorAll("input[id]").forEach((e) => { if (!e.closest(".bm-save") && /number|range/.test(e.type) && e.value !== "") i[e.id] = parseFloat(e.value); }); }
      localStorage.clear(); localStorage.setItem("bm.resume", JSON.stringify({ page: location.pathname, t: Date.now(), cid: "00000000-0000-4000-8000-000000000001", at: new Date().toISOString(), queued: false, inputs: i })); });
    await p.reload(); await p.waitForTimeout(1500); eq(await read(p, c.metric), was, dir + ": the same numbers after signing in"); ok(await shown(p), dir + ": and the result with them"); }
    async function fits() { for (const w of [320, 360, 375, 390]) for (const u of ["imperial", "metric"]) {      // no page slides sideways under a result
      const q = await open(dir, w); for (const s of c.set || []) await pick(q, ...s);
      await fill(q, c.fill); const level = dir.startsWith("1-rep"); if (level) { await fill(q, { weight: "655" }); await pick(q, "lift", "deadlift"); }
      if (u === "metric") await pick(q, "units", u); await go(q);
      if (level) { await pick(q, "sex", "m"); await write(q, "age", "30"); await write(q, "bw", u === "metric" ? "199.5" : "440"); await q.click("#lvl-go"); await q.evaluate(() => document.querySelectorAll("#lvl details").forEach((d) => { d.open = true; })); }
      ok(await shown(q) && await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("#results .tbl-wrap")].every((t) => !t.offsetParent || t.scrollWidth <= t.clientWidth + 1)), `${dir}: fits ${w}px in ${u}`); await q.context().close();
    } }
  };

  const FAT = Object.keys(PAGES).filter((d) => fs.readFileSync(path_.join(ROOT, d, "index.html"), "utf8").includes('id="bf"')), at = (p) => p.evaluate(() => [document.getElementById("bf").value, document.getElementById("bf-out").textContent, (document.querySelector('.bf-card[aria-pressed="true"]') || { dataset: { val: "" } }).dataset.val]);
  const others = {
    async "body fat starts at 20% for men and 28% for women, until it's set"() {
      ok(FAT.length === 4, "four pages with the slider");
      for (const d of FAT) { const p = await open(d);
        const no = d.startsWith("muscle") ? "" : null;      // Muscle Potential picks no picture until it is set
        eq(await at(p), ["20", "20", no ?? "20"], d + ": men"); await pick(p, "sex", "f"); eq(await at(p), ["28", "28", no ?? "26"], d + ": women"); await pick(p, "sex", "m"); eq(await at(p), ["20", "20", no ?? "20"], d + ": and back");
        await slide(p, "bf", "35"); await pick(p, "sex", "f"); eq((await at(p))[0], "35", d + ": a set number stays"); await p.context().close();
        const q = await open(d); await q.evaluate(() => { document.querySelector(".bf-guide").open = true; }); await q.click(".bf-card >> nth=2"); await pick(q, "sex", "f"); eq((await at(q))[0], "10", d + ": so does a tapped picture"); await q.context().close(); }
    },
    async "the button always brings the answer into view"() {
      for (const [d, c] of Object.entries(PAGES)) for (const [w, h] of [[390, 844], [390, 420], [844, 390]]) { const p = await open(d, w); await p.setViewportSize({ width: w, height: h });
        for (const s of c.set || []) await pick(p, ...s); await fill(p, c.fill); const bad = [];
        for (const y of [0.15, 0.5, 0.85]) { await p.evaluate((f) => { const b = document.querySelector('#form button[type="submit"]').getBoundingClientRect(); window.scrollBy(0, b.top - innerHeight * f); }, y);
          await p.evaluate(() => document.querySelector('#form button[type="submit"]').click()); await p.waitForTimeout(80);
          const v = await p.evaluate(() => { const g = document.getElementById("orm-chart"), r = (g || document.querySelector("#results .big.main .v") || document.querySelector("#results .v")).getBoundingClientRect(); return [Math.round(r.top), Math.round(g ? r.top + r.height * 0.42 : r.bottom), innerHeight]; }); if (v[0] < 0 || v[1] > v[2]) bad.push([y, ...v]); }
        ok(!bad.length, `${d}: ${w}x${h} the number is on screen ${JSON.stringify(bad)}`); await p.context().close(); }
    },
    async "the distance unit on the 12-minute run"() {
      const p = await open("vo2-max-calculator"); await pick(p, "method", "cooper"); await p.fill("#c-d", "1.5"); await pick(p, "distunit", "km"); eq(await p.inputValue("#c-d"), "2.41", "miles to km"); await pick(p, "distunit", "mi"); eq(await p.inputValue("#c-d"), "1.5", "and back"); await p.context().close();
    },
    async "an edit after a switch wins"() {
      const p = await open("muscle-gain-potential-calculator"); await fill(p, { "height-ft": "5", "height-in": "11", weight: "180" }); await pick(p, "units", "metric"); await fill(p, { "height-cm": "183", weight: "80" }); await pick(p, "units", "imperial");
      eq(await read(p, { "height-ft": 0, "height-in": 0, weight: 0 }), { "height-ft": "6", "height-in": "0", weight: "176.4" }, "edited height and weight"); await p.context().close();
    },
    async "strength: lift what the ladder says and you're at that level"() {
      const p = await open("1-rep-max-calculator"); let n = 0; const wrong = [];
      await write(p, "weight", "225"); await pick(p, "lift", "squat"); await pick(p, "reps", "1"); await go(p);
      for (const u of ["imperial", "metric"]) { await pick(p, "units", u); await go(p);
        for (const sex of ["m", "f"]) for (const bw of u === "metric" ? [48, 61, 75, 82, 104.5] : [105, 135, 150, 180, 233]) {
          const r = await p.evaluate(([sex, bw]) => { const $ = (i) => document.getElementById(i), q = (s) => document.querySelector(s), N = ["Beginner", "Novice", "Intermediate", "Advanced", "Elite"], out = [];
            const calc = () => q('#form button[type="submit"]').click();
            q(`[data-name="sex"] [data-value="${sex}"]`).click(); $("bw").value = bw; $("age").value = "30"; $("lvl-go").click();
            const table = [...document.querySelectorAll("#lvl-table tr")].map((t) => [...t.cells].slice(1).map((x) => parseFloat(x.textContent.replace(/,/g, "")))), kg = q('[data-name="units"]').dataset.value === "metric", near = kg ? -0.5 : 0, under = kg ? -1 : -1;      // near: half a kilo of slack in metric, so 102.1 kg is still 225 lb
            ["squat", "bench", "deadlift"].forEach((l, k) => { q(`[data-name="lift"] [data-value="${l}"]`).click(); N.forEach((name, i) => [0, near, under].forEach((d) => {
              $("weight").value = table[k][i] + d; calc(); const lvl = $("r-level").textContent, line = $("r-level-s").textContent, want = d === under ? N[i - 1] || "Untrained" : name;
              const rungs = [...document.querySelectorAll("#lvl-rungs li")].reverse().map((x) => parseFloat(x.lastChild.textContent.replace(/,/g, ""))).filter((x) => x), me = q("#lvl-rungs .me"), at = +$("lvl").style.getPropertyValue("--at") * (me && me.firstChild.textContent === "Untrained" ? 6 : 5);
              const step = Math.max(0, N.indexOf(want)), spot = at > step && at < step + 1 && (d !== under || !/^1 lb/.test(line) || at > step + 0.85);      // the "You" tag is inside its own step
              out.push([lvl === want && !/^0 /.test(line) && (d !== under || line.startsWith(-under + " ")) && String(rungs) === String(table[k]) && (me ? me.firstChild.textContent : "Untrained") === want && spot, l, table[k][i] + d, lvl, line, at]); })); });
            return out; }, [sex, bw]);
          r.forEach((x) => { n++; if (!x[0]) wrong.push([u, sex, bw, ...x.slice(1)]); }); } }
      ok(n === 900 && !wrong.length, `strength: ${n} lifts on and just under the ladder's numbers, ${wrong.length} wrong ${JSON.stringify(wrong.slice(0, 3))}`);
      const lvl = () => p.innerText("#r-level"); await pick(p, "units", "imperial"); await pick(p, "lift", "squat"); await write(p, "weight", "225"); await go(p); await pick(p, "sex", "m"); await write(p, "age", "30"); await write(p, "bw", "180"); await p.click("#lvl-go");
      eq(await lvl(), "Novice", "strength: 225 lb at 180"); await pick(p, "units", "metric"); await go(p); eq(await lvl(), "Novice", "strength: the same lift in kg"); eq(await p.inputValue("#bw"), "81.6", "strength: bodyweight follows the units"); await p.context().close();
    },
    async "strength: the questions, the level, and back"() {
      const p = await open("1-rep-max-calculator"), part = () => p.evaluate(() => { const up = (i) => !document.getElementById(i).hidden, lit = document.getElementById("lvl-card").classList.contains("lit"); return up("lvl-none") ? up("lvl-ask") || up("lvl-out") ? "muddled" : "none" : up("lvl-ask") && up("lvl-out") ? lit ? "filled" : "empty" : "muddled"; });
      const err = async (sel) => (await p.innerText(sel + " .form-error:not([hidden])")).trim(), F = "#form > .calc-sec";
      eq(await p.locator('#form [aria-pressed="true"]:not(.seg-tab *)').count(), 0, "strength: nothing is picked before you pick it");
      await go(p); eq(await err(F), "Please pick your lift.", "1RM: no lift"); await pick(p, "lift", "other"); await go(p); eq((await err(F)).replace(/\u00a0/g, " "), "Please enter the weight and reps. If 225 lb for 5 reps is right, tap the weight.", "1RM: no weight");
      await write(p, "weight", "0"); await go(p); ok(/^Please enter the weight and reps\./.test(await err(F)), "1RM: zero"); await write(p, "weight", "225"); await go(p); ok(/^Please enter the weight and reps\./.test(await err(F)), "1RM: no reps");
      await pick(p, "reps", "5"); await go(p); eq(await part(), "none", "strength: Other says which lifts have levels");
      await write(p, "weight", "9999"); await go(p); ok(/too heavy to be right/.test(await err(F)) && !await shown(p), "1RM: an impossible weight is a typo");
      for (const l of ["squat", "bench", "deadlift"]) { await pick(p, "lift", l); await write(p, "weight", "1250"); await go(p); ok(!await shown(p), "1RM: 1,250 lb " + l + " is a typo"); } await pick(p, "lift", "other");
      const bad = []; for (const [w, r] of [["185", "5"], ["315", "5"], ["405", "2"], ["95", "10"], ["132", "7"]]) { await write(p, "weight", w); await pick(p, "reps", r); await go(p); const row = await p.innerText("#r-table tr.hl td"); if (row !== w + " lb") bad.push([w, r, row]); }
      eq(bad, [], "1RM: the table's row for your set says what you lifted");
      await write(p, "weight", "225"); await pick(p, "reps", "5"); await pick(p, "lift", "bench"); await go(p); eq([await part(), await p.innerText("#orm-name")], ["empty", "Bench Press"], "strength: a lift with levels asks about you");
      await p.click("#lvl-go"); eq(await err("#lvl"), "Please pick male or female.", "strength: no gender, no level"); await pick(p, "sex", "m");
      await p.click("#lvl-go"); eq([await part(), (await err("#lvl")).replace(/\u00a0/g, " ")], ["empty", "Please set your bodyweight and age. If 180 lb and 30 years old are right, tap them."], "strength: no bodyweight, no level");
      for (const x of ["5", "1000"]) { await write(p, "bw", x); await p.click("#lvl-go"); ok(await part() === "empty" && /between 66 and 660 lb/.test(await p.innerText("#lvl .form-error")), "strength: " + x + " lb is a typo"); }
      await write(p, "bw", "180"); await p.click("#lvl-go"); eq([await part(), (await err("#lvl")).replace(/\u00a0/g, " ")], ["empty", "Please set your age. If 30 years old is right, tap it."], "strength: no age, no level"); await write(p, "age", "30");
      await p.click("#lvl-go"); eq([await part(), await p.innerText("#r-level"), await p.innerText("#r-level-s"), await p.innerText("#lvl-said")], ["filled", "Intermediate", "17 lb to Advanced", "Bench: Intermediate. Typical after about 1–3 years of consistent training. 17 lb to Advanced."], "strength: and then the level");
      await pick(p, "lift", "deadlift"); ok(!await shown(p), "strength: another lift clears it"); await go(p); eq([await part(), await p.innerText("#r-lvl-lift"), await p.innerText("#r-level")], ["filled", "Deadlift", "Beginner"], "strength: and it isn't asked again");
      await write(p, "bw", "200"); eq([await part(), await p.innerText("#r-level"), await p.innerText("#lvl-said"), await shown(p)], ["empty", "", "", true], "strength: another bodyweight empties it, and only it"); await write(p, "bw", "180");
      await p.click("#lvl-go"); await p.waitForTimeout(600); await p.click(".next-card"); await p.waitForURL("**/muscle-gain-potential-calculator/"); await p.waitForTimeout(500); await p.goBack(); await p.waitForTimeout(900);
      eq([await shown(p), await part(), await p.innerText("#r-1rm"), await p.innerText("#r-level"), await p.inputValue("#weight")], [true, "filled", "253", "Beginner", "225"], "1RM: Back brings the result back");
      await p.reload(); await p.waitForTimeout(900); eq([await shown(p), await part(), await p.inputValue("#bw"), await p.evaluate(() => document.getElementById("age").value)], [true, "filled", "180", "30"], "1RM: a reload keeps it too");
      await p.evaluate(() => scrollTo(0, 60)); await pick(p, "reps", "3"); await go(p); await p.waitForTimeout(900);
      ok(await p.evaluate(() => { const r = document.querySelector(".orm").getBoundingClientRect(), l = document.getElementById("lvl-h").getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && l.bottom <= innerHeight; }), "1RM: calculating again brings the graph into view, with the level under it");
      await write(p, "bw", "66"); await p.click("#lvl-go"); eq(await part(), "filled", "strength: 66 lb, the smallest it names, is allowed");
      await write(p, "bw", "180"); await write(p, "age", "70"); await p.click("#lvl-go"); await pick(p, "reps", "1"); await write(p, "weight", "500"); await go(p);
      eq([await p.innerText("#r-level"), await p.innerText("#r-level-m")], ["Elite", "About a top 10% drug-free competitor, adjusted for your age"], "strength: an older lifter's level says it's adjusted for age");
      await write(p, "bw", "180"); await write(p, "age", "30"); await p.click("#lvl-go"); await pick(p, "units", "metric"); await pick(p, "lift", "bench"); await write(p, "weight", "100"); await go(p);
      eq(await p.evaluate(() => [...document.querySelectorAll("#lvl-rungs li")].filter((l) => { if (l.children.length < 2) return false; const w = (e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); }; return w(l.lastChild).left - w(l.firstChild).right < 6; }).map((l) => l.textContent)), [], "strength: a level's name and weight never touch, in kg");
      await p.context().close();
    },
    async "Nothing is answered for the visitor: each choice starts empty and is asked for in turn"() {
      const ASK = { sex: "Please pick male or female.", hours: "Please pick your weekly workout hours.", age: "Please pick your age range.", goal: "Please pick your goal." };
      for (const [dir, names, typed] of [["protein-calculator-1", ["sex", "hours", "age", "goal"], { weight: "180" }], ["calorie-calculator-tdee", ["sex", "hours"], { weight: "180" }],
        ["vo2-max-calculator", ["sex"], { age: "30", rhr: "17" }], ["how-long-should-i-diet-calculator", ["sex"], { weight: "200", goal: "15" }], ["muscle-gain-potential-calculator", ["sex"], PAGES["muscle-gain-potential-calculator"].fill]]) {
        const p = await open(dir, 390, BASE, true), seg = (n) => `#form .seg[data-name="${n}"]`;
        for (const n of names) eq(await p.locator(seg(n) + ' button[aria-pressed="true"]').count(), 0, `${dir}: ${n} starts empty`);
        await fill(p, typed); if (dir.startsWith("muscle")) { await slide(p, "bf", "20"); await pick(p, "years", "0"); }
        for (const n of names) { await go(p); const t = await p.innerText("#form"); ok(t.includes(ASK[n]) && !await shown(p), `${dir}: without ${n} it asks for it and gives no result`); await p.click(seg(n) + " button >> nth=0");
          eq(await p.evaluate(() => [document.querySelectorAll("#form .field-invalid").length, [...document.querySelectorAll("#form .form-error")].filter((e) => e.offsetParent).length]), [0, 0], `${dir}: picking ${n} clears its mark and message`); }
        await go(p); ok(await shown(p), `${dir}: with everything picked it answers`); await p.context().close();
      }
    },
    async "TDEE adds up: BMR + steps + workouts + food"() {
      const p = await open("calorie-calculator-tdee"), n = (id) => p.evaluate((i) => parseInt(document.getElementById(i).textContent.replace(/[^\d]/g, ""), 10), id);
      // [sex, lb, body fat, steps, hours]: worked out here from the formula on its own, everyday movement being 15% of BMR and digesting food 10% of the total.
      for (const [sex, w, bf, steps, tile, hrs] of [["m", 175, 20, 7000, "0.5", 0.5], ["m", 175, 20, 1000, "0.5", 0.5], ["f", 150, 28, 9000, "3", 3], ["m", 200, 10, 12000, "7.5", 7.5], ["m", 300, 42, 7000, "5.5", 5.5]]) {
        await pick(p, "sex", sex); await write(p, "weight", String(w)); await slide(p, "bf", bf); await slide(p, "steps", steps); await pick(p, "hours", await p.evaluate((h) => [...document.querySelectorAll(".seg[data-name=hours] button")][["0.5", "3", "5.5", "7.5"].indexOf(h)].dataset.value, tile)); await go(p);
        const bmr = 370 + 9.82 * w * (1 - bf / 100), neat = bmr * 0.15 + steps * 0.0005 * w / 2.20462, eat = bmr / 32 * hrs, want = (bmr + neat + eat) / 0.9, who = `TDEE ${sex} ${w} lb ${tile} h`;
        ok(Math.abs(await n("r-tdee") - want) <= 1, `${who}: ${await n("r-tdee")}, want ${Math.round(want)}`);
        const sum = await p.evaluate(() => [0, 1, 2, 3, 4].map((k) => ({ n: Number(document.getElementById("r-s" + k).textContent.replace(/,/g, "")), w: k < 4 ? parseFloat(document.getElementById("r-b" + k).style.getPropertyValue("--w")) : 100, t: document.getElementById("r-s" + k).closest(".sum-row").textContent })));
        const all = sum[4].n, parts = sum.slice(0, 4);
        ok(all === await n("r-tdee") && parts[0].n === await n("r-bmr") && parts.reduce((a, x) => a + x.n, 0) === all && Math.abs(parts[2].n - all * .1) <= 2, `${who}: where the calories go adds up to the TDEE ${JSON.stringify(sum.map((x) => x.n))}`);
        ok(parts.every((x) => Math.abs(x.w - x.n / all * 100) < .01) && !sum.some((x) => /[+=]/.test(x.t)), `${who}: each bar is as long as its number, and no row has a plus sign`);
      }
      await p.context().close();
    },
    async "Back and refresh: the same answers and the same result"() {
      const SETS = { "calorie-calculator-tdee": [["sex", "f"], ["hours", 2], ["units", "metric"]], "protein-calculator-1": [["sex", "f"], ["goal", "build"]], "vo2-max-calculator": [["method", "walk6"], ["sex", "f"]], "muscle-gain-potential-calculator": [["sex", "f"], ["years", "2"], ["units", "metric"]] };
      const all = (p) => p.evaluate(() => { if (window.Bloom) Bloom.finishCount(); const q = (s) => [...document.querySelectorAll(s)]; return JSON.stringify([q("#form .seg[data-name]").map((g) => [g.dataset.name, g.dataset.value, g.querySelectorAll('[aria-pressed="true"]').length]), q("#form input[id], #form select[id]").map((e) => [e.id, e.value]), q('#form [id$="-out"]').map((e) => e.textContent), document.getElementById("results").hidden, document.getElementById("results").hidden ? "" : document.getElementById("results").innerText]); });
      await Promise.all(Object.entries(PAGES).filter(([d]) => !/^(fiber|1-rep)/.test(d)).map(async ([d, c]) => {
        const p = await open(d), used = () => p.evaluate(() => scrollY);
        for (const [k, v] of SETS[d] || [["sex", "f"], ["units", "metric"]]) await (typeof v === "number" ? p.click(`.seg[data-name="${k}"] button >> nth=${v}`) : pick(p, k, v));
        await fill(p, (await p.evaluate(() => document.querySelector('.seg[data-name="units"]').dataset.value)) === "metric" ? c.metric : c.fill);
        if (await p.locator("#bf").count()) await slide(p, "bf", "33"); if (await p.locator("#steps").count()) await slide(p, "steps", "11000");
        await go(p); if (d.startsWith("calorie")) { await pick(p, "goal", "bulk"); await p.click("#g-pace button >> nth=2"); await p.waitForTimeout(700); }
        ok(await shown(p), d + ": a result to come back to"); await p.evaluate(() => scrollTo(0, document.getElementById("results").getBoundingClientRect().top + scrollY + 60)); const was = await all(p), y = await used();
        await p.goto(BASE + "/"); await p.goBack(); await p.waitForTimeout(900); eq(await all(p), was, d + ": after Back"); ok(Math.abs(await used() - y) < 3, `${d}: back at the same place ${y} ${await used()}`);
        await p.reload(); await p.waitForTimeout(900); eq(await all(p), was, d + ": after a refresh");
        const box = Object.keys(c.fill).find((k) => /weight|^bw/.test(k)); await write(p, box, "77"); ok(!await shown(p), d + ": a changed answer still clears it"); const now = await all(p);
        await p.goto(BASE + "/"); await p.goBack(); await p.waitForTimeout(900); eq(await all(p), now, d + ": no result up, none brought back");
        await p.goto(BASE + "/"); await p.goto(BASE + "/" + d + "/"); await p.waitForTimeout(700); eq([await p.inputValue("#" + box), await shown(p)], ["", false], d + ": arriving by a link starts fresh"); await p.context().close();
      }));
    },
    async "Back between calculators: never two pages of text at once"() {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }), p = await ctx.newPage(); await ctx.addInitScript(require("./lib/choices.js").choices);
      await ctx.route("**/*", async (r) => { const u = new URL(r.request().url()), f = path_.join(ROOT, path_.normalize(decodeURIComponent(u.pathname)), u.pathname.endsWith("/") ? "index.html" : ""); if (u.origin !== BASE || u.pathname.startsWith("/ingest")) return r.abort(); await (fs.existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404, body: "" })).catch(() => {}); });
      await p.addInitScript(() => addEventListener("pagereveal", (e) => { if (!e.viewTransition) return; const t = window.__seen = { over: [], done: false };
        const look = () => { const old = document.getAnimations().find((a) => a.effect && /view-transition-old\(page-/.test(a.effect.pseudoElement || "")); if (old && old.playState === "running" && old.effect.getComputedTiming().progress < 0.8) [...document.querySelectorAll("main.wrap > *:not(.hero)")].forEach((n) => { if (+getComputedStyle(n).opacity > 0.15) t.over.push(n.className); }); };
        e.viewTransition.ready.then(() => { const f = () => { look(); if (!t.done) requestAnimationFrame(f); }; f(); }, () => {}); e.viewTransition.finished.then(() => { t.done = true; }); }));
      await p.goto(BASE + "/calorie-calculator-tdee/"); await p.waitForTimeout(1500); await write(p, "weight", "150"); await go(p); await p.waitForTimeout(1200); await p.click("a.next-card"); await p.waitForTimeout(1800); await p.goBack(); await p.waitForTimeout(1800);
      const t = await p.evaluate(() => window.__seen); ok(t && t.done && !t.over.length, "the old page clears before the new one shows " + JSON.stringify(t && [...new Set(t.over)])); ok(await shown(p) && await p.evaluate(() => [...document.querySelectorAll("main.wrap > *")].every((n) => +getComputedStyle(n).opacity === 1)), "and then all of it is there"); await ctx.close();
    },
    async "height is asked for once, in the units picked"() {
      // Muscle potential's numbers: women's own ceiling, the lean weight that comes with extra body fat, a bar that says what the percentage says
      for (const [sex, ft, inch, lb, wr, an, bf, left, note] of [["f", 5, 4, 135, 6, 8.25, 28, "23.1", false], ["f", 5, 6, 150, 6.25, 8.5, 30, "23.2", false], ["f", 4, 11, 95, 5.5, 7.5, 28, "33.3", false], ["f", 5, 5, 200, 6.5, 9, 42, "25.8", true],
        ["m", 5, 10, 230, 7, 9, 32, "26.5", true], ["m", 6, 0, 300, 7.5, 10, 42, "42.0", true], ["m", 5, 10, 175, 7, 9, 18, "26.8", false], ["m", 5, 10, 175, 7, 9, 20, "30.3", false]]) {
        const p = await open("muscle-gain-potential-calculator"), who = `muscle: ${sex} ${ft}'${inch} ${lb} lb ${bf}%`; await pick(p, "sex", sex); await fill(p, { "height-ft": "" + ft, "height-in": "" + inch, weight: "" + lb, wrist: "" + wr, ankle: "" + an }); await slide(p, "bf", "" + bf); await pick(p, "years", "0"); await go(p); await p.waitForTimeout(700);
        const r = await p.evaluate(() => { const t = (i) => document.getElementById(i), b = (i) => t(i).getBoundingClientRect().width, tr = document.querySelector(".gauge-track").getBoundingClientRect().width; const yr = [...t("r-timeline").querySelectorAll(".tl-v")].map((e) => parseFloat(e.textContent)); return { slows: yr.every((v, i) => !i || v <= yr[i - 1]), left: (t("r-left").textContent.match(/build about ([\d.]+)/) || [])[1], note: !t("r-extra").hidden, pct: +t("r-pct").textContent, bar: b("g-now") / tr * 100, line: t("r-timeline-note").textContent, first: t("r-timeline").querySelector(".tl-y").textContent, sum: [...t("r-timeline").querySelectorAll(".tl-v")].reduce((n, e) => n + parseFloat(e.textContent), 0) }; });
        eq([r.left, r.note, r.first, r.slows], [left, note, "Next year", true], who); ok(Math.abs(r.bar - r.pct) < 2.5, who + `: the bar is as full as the percentage (${r.pct}%, ${r.bar.toFixed(1)}%)`);
        const rest = +(r.line.match(/(?:The other|within) ([\d.]+)/) || [0, 0])[1]; ok(Math.abs(r.sum + rest - left) < 0.01, who + `: the timeline adds up (${r.sum.toFixed(1)} + ${rest})`); await p.context().close(); }
      for (const [lb, bf, say] of [["189", "10", "right at your realistic limit"], ["192", "10", "past the realistic limit"], ["198.5", "10", "stands between"], ["202", "10", "above the most this calculator expects"], ["205", "9", "above the most this calculator expects"], ["300", "8", "double-check your weight"]]) {
        const p = await open("muscle-gain-potential-calculator"); await fill(p, { "height-ft": "5", "height-in": "10", weight: lb, wrist: "7", ankle: "9" }); await slide(p, "bf", bf); await pick(p, "years", "3"); await go(p); const t = await p.innerText("#r-left"); ok(t.includes(say), `muscle: ${lb} lb at ${bf}% (${t})`); const n = await p.innerText("#r-pct"); eq(n, { 189: "95", 192: "96", 198.5: "99", 202: "100+", 205: "100+", 300: "100+" }[lb], `muscle: the number at ${lb} lb`); await p.context().close(); }
      // The leftover pound is shared out, so no year goes past the page's own yearly rates; after year five it says how much longer
      for (const [y, lb, bf, wr, an, say] of [["3", "190", "12", "8", "10", "from today"], ["3", "150", "15", "7", "8.75", "around 13 more years"], ["0", "150", "18", "7", "9", ""], ["1", "170", "20", "7", "8.75", "from today"]]) {
        const p = await open("muscle-gain-potential-calculator"); await fill(p, { "height-ft": "5", "height-in": "10", weight: lb, wrist: wr, ankle: an }); await slide(p, "bf", bf); await pick(p, "years", y); await go(p); await p.waitForTimeout(700);
        const r = await p.evaluate(() => ({ yr: [...document.querySelectorAll("#r-timeline .tl-v")].map((e) => parseFloat(e.textContent)).filter((n) => n), note: document.getElementById("r-timeline-note").textContent })), top = [25, 12, 6, 3], all = parseFloat(((await p.innerText("#r-left")).match(/build about ([\d.]+)/) || [])[1]);
        let rest = all; ok(r.yr.every((v, i) => { const fine = v <= rest / 2 + 1.05; rest -= v; return fine; }), `muscle: ${lb} lb, ${y} years in: no year is more than about half of what's left (${r.yr} of ${all})`);
        ok(r.yr.length && r.yr.every((v, i) => v <= top[Math.min(3, +y + i)] && (!i || v <= r.yr[i - 1])), `muscle: ${lb} lb, ${y} years in: every year within its range (${r.yr})`); ok(r.note.includes(say) && (y !== "0" || !r.note.includes("from today")), `muscle: the timeline's note (${r.note})`); await p.context().close(); }
      // The closer to the limit, the slower, never the other way round: the same person at one weight after another
      for (const [sex, inch, wr, an, bf, y, top, from, to, step] of [["f", 5, 6, 8.25, 19, "3", 1.3, 112, 150, 2], ["m", 9, 6.75, 8.5, 15, "3", 2.5, 165, 192, 1.5], ["m", 10, 7, 9, 20, "0", 22.5, 130, 212, 4]]) {
        const p = await open("muscle-gain-potential-calculator"); await pick(p, "sex", sex); await fill(p, { "height-ft": "5", "height-in": "" + inch, weight: "" + from, wrist: "" + wr, ankle: "" + an }); await slide(p, "bf", "" + bf); await pick(p, "years", y);
        const bad = await p.evaluate(([from, to, step, top]) => { const bad = []; let before = 1e9;
          for (let w = from; w <= to; w += step) { document.getElementById("weight").value = w; document.getElementById("form").requestSubmit(); window.Bloom.finishCount();
            const v = [...document.querySelectorAll("#r-timeline .tl-v")].map((e) => parseFloat(e.textContent)), note = document.getElementById("r-timeline-note").textContent, left = parseFloat((document.getElementById("r-left").textContent.match(/build about ([\d.]+)/) || [0, 0])[1]), rest = parseFloat((note.match(/(?:The other|within) ([\d.]+)/) || [0, 0])[1]);
            const sum = v.reduce((a, b) => a + b, 0) + rest; if (v[0] > before || v.some((g, i) => g > top || (i && g > v[i - 1])) || Math.abs(sum - left) > 0.01 || /\b1 more years/.test(note)) bad.push([w, left, v.join(), note]); if (v.length) before = v[0]; }
          return bad; }, [from, to, step, top]);
        eq(bad, [], `muscle: closer to the limit is never faster (${sex}, ${from}-${to} lb)`); await p.context().close(); }
      for (const w of [320, 340, 360, 390]) { const p = await open("muscle-gain-potential-calculator", w), rows = []; for (const y of ["0", "1", "2", "3"]) { await pick(p, "years", y); rows.push(await p.evaluate(() => new Set([...document.querySelectorAll("#years button")].map((b) => Math.round(b.getBoundingClientRect().top))).size)); } eq(rows, [1, 1, 1, 1], "muscle: training years stay on one row at " + w); await p.context().close(); }
      // Muscle potential: the empty box is named, typos are caught, and the bar's tag stays whole at both ends
      { const D = { "height-ft": "5", "height-in": "10", weight: "180", wrist: "7", ankle: "9" }, err = async (p) => (await p.locator("#form .error, #form [role=alert]").allInnerTexts()).join(" ");
        for (const [o, say, m] of [[{ ankle: "" }, "ankle", "an empty ankle"], [{ wrist: "" }, "wrist", "an empty wrist"], [{ weight: "" }, "weight", "an empty weight"], [{ "height-ft": "", "height-in": "" }, "height", "an empty height"],
          [{ "height-in": "" }, "height", "blank inches"], [{ wrist: "17.5" }, "wrist", "a wrist in cm"], [{ ankle: "22.5" }, "ankle", "an ankle in cm"], [{ "height-ft": "9" }, "height", "9 feet tall"], [{ "height-in": "14" }, "inches", "14 inches"], [{ weight: "1000" }, "weight", "1000 lb"], [{}, "training", "no training years"]]) {
          const p = await open("muscle-gain-potential-calculator"); await fill(p, { ...D, ...o, bf: "20" }); if (m !== "no training years") await pick(p, "years", "0"); await go(p); const t = (await err(p)).toLowerCase();
          ok(t.includes(say) && !await shown(p), "muscle: " + m + " is named, no result (" + t + ")"); await p.context().close(); }
        for (const w of [320, 390, 1280]) for (const [bf, lb, m] of [["8", "205", "at the maximum"], ["9", "190", "near it"], ["35", "130", "far below"]]) {
          const p = await open("muscle-gain-potential-calculator", w); await fill(p, { ...D, weight: lb }); await slide(p, "bf", bf); await pick(p, "years", "3"); await go(p); await p.waitForTimeout(700);
          const r = await p.evaluate(() => { const b = (s) => document.querySelector(s).getBoundingClientRect(), t = b("#g-pin span"), R = b("#results"), tag = document.querySelector("#g-pin span");
            return { one: tag.getClientRects().length === 1 && t.height < 36, inside: t.left >= R.left + 4 && t.right <= R.right - 4, clear: b("#g-pin img").top >= b(".big.main").bottom && b("#g-pin img").width > 15, cut: [...document.querySelectorAll("#gauge em")].filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent), wide: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth), zero: /\+0\.0/.test(document.getElementById("r-timeline").textContent) }; });
          eq(r, { one: true, inside: true, clear: true, cut: [], wide: 0, zero: false }, "muscle: the bar " + m + " at " + w); await p.context().close(); } }
      { const D = { "height-ft": "5", "height-in": "10", weight: "220", wrist: "7", ankle: "9" }, M = "muscle-gain-potential-calculator";
        let p = await open(M); await fill(p, { ...D, weight: "100" }); await slide(p, "bf", "60"); await pick(p, "years", "0"); await go(p); ok(!await shown(p), "muscle: 100 lb at 60% is questioned"); await p.context().close();
        p = await open(M); await pick(p, "sex", "f"); await fill(p, { ...D, weight: "150" }); await slide(p, "bf", "4"); await pick(p, "years", "0"); eq(await p.evaluate(() => [document.getElementById("bf").value, document.getElementById("bf-out").textContent, document.getElementById("bf-low").textContent]), ["8", "8", "8%"], "muscle: a woman's slider starts at 8%"); await pick(p, "sex", "m"); await slide(p, "bf", "4"); await pick(p, "sex", "f"); eq(await p.innerText("#bf-out"), "8", "muscle: 4% as a man moves up to 8% as a woman"); await slide(p, "bf", "25"); await write(p, "tbf", "5"); await go(p); ok(!await shown(p), "muscle: and a 5% target"); await write(p, "tbf", "20"); await go(p); ok(await shown(p), "muscle: 25% to 20% is fine"); await p.context().close();
        for (const [y, bf, want] of [["0", "28", true], ["3", "28", false], ["0", "36", false]]) { p = await open(M); await fill(p, D); await slide(p, "bf", bf); await pick(p, "years", y); await go(p); eq(await p.locator("#r-check").isVisible(), want, `muscle: a heavy beginner is asked about body fat (${y}, ${bf}%)`); await p.context().close(); }
        // Body fat is the visitor's to set, as on Where Do You Rank: grey and not counted until it's moved, tapped where it stands or picked from the pictures
        const fat = (p) => p.evaluate(() => { const f = document.getElementById("bf"); return [f.closest(".field").classList.contains("is-unset"), document.getElementById("bf-out").textContent, document.querySelectorAll('.bf-card[aria-pressed="true"]').length]; });
        for (const [how, sex, act, n] of [["tapped where it stands", "m", async (p) => { await p.locator("#bf").scrollIntoViewIfNeeded(); const b = await p.locator("#bf").boundingBox(); await p.mouse.click(b.x + 12 + (b.width - 24) * 16 / 56, b.y + b.height / 2); }, "20"], ["its label tapped", "f", (p) => p.click('label[for="bf"]'), "28"],
          ["Enter", "m", async (p) => { await p.focus("#bf"); await p.keyboard.press("Enter"); }, "20"], ["an arrow key", "m", async (p) => { await p.focus("#bf"); await p.keyboard.press("ArrowRight"); }, "21"], ["a picture", "m", async (p) => { await p.click(".bf-guide summary"); await p.click('.bf-card[data-val="26"], .bf-card >> nth=5'); }, null]]) {
          p = await open(M); await pick(p, "sex", sex); await fill(p, D); await pick(p, "years", "0"); await go(p); const e = await p.innerText(".form-error.at-button"), was = await fat(p);
          ok(!await shown(p) && e.includes("Please set your body fat. If " + (sex === "f" ? 28 : 20) + "% is right, tap it."), "muscle: body fat is asked for (" + e + ")"); eq(was, [true, sex === "f" ? "28" : "20", 0], "muscle: grey, no picture picked");
          await act(p); const now = await fat(p); eq([now[0], now[2], n === null || now[1] === n, await p.locator(".form-error.at-button").isVisible()], [false, 1, true, false], "muscle: set by " + how + " (" + now[1] + ")"); await go(p); ok(await shown(p), "muscle: and it counts, " + how);
          await p.click('label[for="bf"]'); ok(await shown(p), "muscle: a tap on it once it's set leaves the result alone"); await p.reload(); await p.waitForTimeout(900); eq([await shown(p), (await fat(p))[0], (await fat(p))[1]], [true, false, now[1]], "muscle: a refresh keeps it set, " + how); await p.context().close(); }
        p = await open(M); await pick(p, "sex", "f"); await fill(p, D); await p.reload(); await p.waitForTimeout(900); eq(await fat(p), [true, "28", 0], "muscle: a refresh doesn't set it for them");
        await p.evaluate(() => { const b = document.getElementById("bf"), ev = (t) => b.dispatchEvent(new PointerEvent(t, { bubbles: true })); ev("pointerdown"); b.value = 40; b.dispatchEvent(new Event("input", { bubbles: true })); ev("pointercancel"); }); eq(await fat(p), [true, "28", 0], "muscle: a scroll that starts on it doesn't set it"); await p.context().close();
        // The target body fat changes the goal weight and nothing else
        for (const s of ["m", "f"]) { const got = []; p = await open(M); await pick(p, "sex", s); await fill(p, { ...D, weight: "160", bf: "25" }); await pick(p, "years", "0"); for (const t of ["8", "10", "20", "40"]) { await write(p, "tbf", t); await go(p); got.push(await p.evaluate(() => { const c = (n) => document.querySelectorAll("#r-table tr")[n].innerText; return [document.getElementById("r-left").textContent + document.getElementById("r-pct").textContent + c(1) + document.getElementById("r-timeline").textContent, parseFloat(c(0).match(/[\d.]+/)[0])]; })); }
          eq(new Set(got.map((g) => g[0])).size, 1, "muscle: a higher target isn't more muscle, " + s); ok(got.every((g, i) => !i || g[1] > got[i - 1][1]), "muscle: it's a heavier goal weight, " + s + " " + got.map((g) => g[1])); await p.context().close(); }
        // Calculate at the very bottom of the screen: the message comes up into view on every calculator, it isn't left below the edge
        for (const d of Object.keys(PAGES)) for (const h of [844, 420]) { p = await open(d); await p.setViewportSize({ width: 390, height: h }); for (const s of PAGES[d].set || []) await pick(p, ...s);
          await p.evaluate(() => { const b = document.querySelector('#form button[type="submit"]').getBoundingClientRect(); scrollTo(0, b.bottom + scrollY - innerHeight + 4); }); await p.evaluate(() => document.querySelector('#form button[type="submit"]').click()); await p.waitForTimeout(150);
          eq(await p.evaluate(() => { const e = [...document.querySelectorAll('#form [role="alert"], .form-error')].find((x) => x.offsetParent && x.textContent.trim()); if (!e) return "no message"; const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), true, d + ": the error is in view at " + h); await p.context().close(); }
        // The headline gives the time with the pounds, and it is the timeline's own; at the very top the two notes agree
        for (const [lb, bf, y] of [["155", "18", "3"], ["170", "20", "0"], ["180", "20", "2"], ["184", "10", "0"]]) { p = await open(M); await fill(p, { ...D, weight: lb, bf }); await pick(p, "years", y); await go(p);
          const [head, note, rows] = await p.evaluate(() => [document.getElementById("r-left").textContent, document.getElementById("r-timeline-note").textContent, document.querySelectorAll("#r-timeline .tl-row").length]), more = +((note.match(/around (\d+) more/) || [0, 0])[1]);
          eq(+(head.match(/of muscle in about (\d+) years?\./) || [0, 0])[1], rows + more, `muscle: ${lb} lb, the headline's years are the timeline's (${head})`); await p.context().close(); }
        for (const [lb, h, n] of [["199.2", "right at the most", "at the top of"], ["203", "above the most", "already past"], ["195", "past the realistic limit", "or less over the next year"]]) { p = await open(M); await fill(p, { ...D, weight: lb, bf: "10" }); await pick(p, "years", "3"); await go(p);
          const [head, note] = [await p.innerText("#r-left"), await p.innerText("#r-timeline-note")]; ok(head.includes(h) && note.includes(n), `muscle: ${lb} lb at the top, both notes agree (${head} | ${note})`); await p.context().close(); }
        p = await open(M); await fill(p, { ...D, bf: "20", wrist: "9", ankle: "7" }); await pick(p, "years", "0"); await go(p); ok(!await shown(p) && (await p.innerText(".form-error.at-button")).includes("may be swapped"), "muscle: a wrist bigger than the ankle is questioned"); await p.context().close();
        for (const [lb, y, want] of [["150", "3", "after 3+ years"], ["150", "2", "after 2–3 years"], ["150", "0", ""], ["190", "3", ""]]) { p = await open(M); await fill(p, { ...D, weight: lb, bf: "15" }); await pick(p, "years", y); await go(p); const t = await p.evaluate(() => { const e = document.getElementById("r-check"); return e.hidden ? "" : e.textContent; });
          ok(want ? t.includes(want) : t === "", `muscle: a lot left after years of training is explained (${lb} lb, ${y}: ${t})`); await p.context().close(); }
        // Yearly gains in the text follow the unit, and back
        p = await open(M); const txt = () => p.evaluate(() => document.querySelector("main").textContent), was = await txt(); await pick(p, "units", "metric"); const kg = await txt(); ok(kg.includes("about 9–11 kg in year 1") && !/\d lb/.test(kg), "muscle: no pounds left in the text in metric (" + (kg.match(/.{20}\d lb/) || [""])[0] + ")"); await pick(p, "units", "imperial"); eq(await txt(), was, "muscle: and back to pounds, word for word"); await p.context().close();
        for (const [k, v] of [["wrist", "11"], ["ankle", "15"]]) { p = await open(M); await fill(p, { ...D, bf: "20", [k]: v }); await pick(p, "years", "0"); await go(p); ok(!await shown(p) && (await p.innerText(".form-error.at-button")).includes("check your " + k), "muscle: a " + v + " in " + k + " is questioned"); await p.context().close(); }
        // An error about a box that's off the screen offers the way there; one that's in view doesn't
        p = await open(M); await go(p); await p.click(".err-go"); await p.waitForTimeout(300);
        eq(await p.evaluate(() => { const r = document.getElementById("height-dial").getBoundingClientRect(); return [r.top > 0 && r.bottom < innerHeight, document.activeElement.closest(".dial")?.id]; }), [true, "height-dial"], "muscle: Show me goes to the ruler that isn't set");
        await fill(p, { ...D, bf: "20" }); await go(p); eq(await p.locator(".err-go").count(), 0, "muscle: no Show me for a question that's in view"); await p.context().close();
        // "Get my calories" takes the body along, in either unit, and only that once
        for (const u of ["imperial", "metric"]) { p = await open(M); await pick(p, "units", "imperial"); await fill(p, D); await pick(p, "units", u); await pick(p, "sex", "f"); await slide(p, "bf", "33"); await pick(p, "years", "1"); await go(p); ok(await shown(p), "muscle: a result to carry on from, " + u);
          await p.click("a.next-card"); await p.waitForURL("**/calorie-calculator-tdee/"); await p.waitForTimeout(900);
          const got = () => p.evaluate(() => [document.getElementById("weight").value, document.getElementById("bf").value, document.getElementById("bf-out").textContent, document.querySelector('[data-name="sex"]').dataset.value, document.querySelector('[data-name="units"]').dataset.value, document.getElementById("results").hidden]);
          eq(await got(), [u === "metric" ? "99.8" : "220", "33", "33", "f", u, true], "calories: starts with the same body, " + u);
          await p.goto(BASE + "/calorie-calculator-tdee/"); await p.waitForTimeout(700); eq((await got())[0], "", "calories: opened by itself, it starts empty"); await p.context().close(); } }
      for (const pg of ["muscle-gain-potential-calculator"]) { const p = await open(pg), vis = () => p.getAttribute("#height-dial [role=slider]", "aria-valuetext");
        await pick(p, "units", "imperial"); eq(await vis(), "5'9\", not set yet", pg + ": feet and inches"); await pick(p, "units", "metric"); eq(await vis(), "175 cm, not set yet", pg + ": only cm"); await p.context().close(); }
    },
    async "TDEE: no target below BMR"() {
      const p = await open("calorie-calculator-tdee"), n = (id) => p.evaluate((i) => { const e = document.getElementById(i); return parseInt((e.dataset.final || e.textContent).replace(/[^\d]/g, ""), 10); }, id), t = (id) => p.innerText("#" + id);
      let floors = 0, greys = 0, seen = 0; const bad = [];
      const state = () => p.evaluate(() => { const q = (i) => document.getElementById(i), vis = (i) => !q(i).hidden; return { b: [...document.querySelectorAll("#g-pace button")].map((b) => [b.textContent, b.disabled, b.getAttribute("aria-pressed") === "true"]), note: vis("g-low") ? q("g-low").textContent : "", tip: vis("g-tip") ? q("g-tip").textContent : "", rate: q("g-rate").textContent }; });
      for (const [sex, w, bf, steps, hours] of [["f", 155, 33, 4000, "0.5"], ["m", 185, 22, 8000, "3"], ["m", 200, 9, 14000, "7.5"], ["f", 98, 40, 1000, "0.5"], ["m", 320, 45, 1000, "0.5"], ["m", 180, 20, 7000, "5.5"], ["f", 110, 33, 3000, "0.5"]]) {
        await pick(p, "sex", sex); await write(p, "weight", String(w)); await slide(p, "bf", bf); await slide(p, "steps", steps); await pick(p, "hours", hours); await go(p); const bmr = await n("r-bmr"), tdee = await n("r-tdee"), who = [sex, w];
        for (const goal of ["cut", "bulk", "recomp"]) { await pick(p, "goal", goal); const s0 = await state(), low = s0.b.filter((x) => x[1]).map((x) => x[0]);
          // What each pace asks for: the slowest is always there and stops at BMR; a faster one is greyed out exactly when it asks for less.
          const asks = goal === "cut" ? [0.5, 0.75, 1].map((r) => tdee - w * r / 100 * 500) : (goal === "bulk" ? [1.08, 1.15, 1.3] : [0.92, 1, 1.08]).map((k) => tdee * k);
          const stops = asks[0] < bmr - 2;
          asks.forEach((a, k) => { if (k ? Math.abs(a - bmr) > 2 && s0.b[k][1] !== a < bmr : s0.b[0][1]) bad.push(["grey", ...who, goal, k, a, bmr]); });
          if (!!low.length !== !!s0.note || low.some((l) => !s0.note.includes(l)) || (s0.note && !(stops ? /^Slow stops at your BMR \([\d,]+ cal\)\. Moderate and Fast would/ : /options? for you: .*below your BMR/).test(s0.note))) bad.push(["note", ...who, goal, s0.note]);
          if (s0.b.filter((x) => x[2]).length !== 1 || s0.b.some((x) => x[1] && x[2])) bad.push(["picked", ...who, goal, s0.b]);
          greys += low.length;
          for (let i = 0; i < 3; i++) { if (s0.b[i][1]) { const was = JSON.stringify(await state()); await p.evaluate((k) => document.querySelectorAll("#g-pace button")[k].click(), i); if (JSON.stringify(await state()) !== was) bad.push(["a grey pace did something", ...who, goal, i]); continue; }
            else await p.click(`#g-pace button >> nth=${i}`);
            const cal = await n("g-cal"), diff = await t("g-diff"), sub = await t("g-sub"), st = await state(); seen++;
            if (cal < bmr || (stops && i === 0 && (cal !== bmr || !(cal < 1200 ? /Try moving more first/ : /Want to lose faster\? Move more/).test(st.tip) || st.rate !== "Slow"))) bad.push(["target", ...who, goal, i, cal, bmr, st.tip, st.rate]);
            if (stops && i === 0) floors++; if (!st.b[i][2]) bad.push(["not picked", ...who, goal, i]);
            if (goal === "cut") { const rate = parseFloat(sub.match(/-([\d.]+) lb/)[1]); if (Math.abs(rate - (tdee - cal) * 7 / 3500) > 0.06) bad.push(["rate", rate, tdee, cal]); }
            if (diff !== "At maintenance" && Math.abs(tdee - cal) !== parseInt(diff.replace(/[^\d]/g, ""), 10)) bad.push(["sum", tdee, cal, diff]);
            ok(await shown(p), "TDEE: choosing a goal or pace keeps the result"); } }
      }
      ok(floors && greys > 6 && seen > 30 && !bad.length, `TDEE: ${seen} targets, ${greys} paces greyed out, ${floors} at BMR, wrong: ${JSON.stringify(bad.slice(0, 4))}`);
      // Fast, then answers that make it too low: the fastest that fits takes its place, and Fast comes back when it fits again.
      const sel = async () => (await state()).b.filter((x) => x[2]).map((x) => x[0])[0] || "none";
      await pick(p, "sex", "m"); await write(p, "weight", "180"); await slide(p, "bf", 28); await slide(p, "steps", 1000); await pick(p, "hours", "7.5"); await go(p); await pick(p, "goal", "cut"); await p.click("#g-pace button >> nth=2"); const got = [await sel()];
      for (const h of ["5.5", "3", "0.5", "7.5"]) { await pick(p, "hours", h); await go(p); got.push(await sel()); }
      eq(got, ["Fast", "Moderate", "Slow", "Slow", "Fast"], "TDEE: a pace that stops fitting steps down, and comes back");
      ok(!/(at your BMR to|right at it|pace slider)/i.test(await p.evaluate(() => document.querySelector("main, body").textContent)), "TDEE: the page never warns against the target it can give");
      await p.context().close();
    },
    // Fiber: no range at the 25 g minimum, a food's line never contradicts the number beside it, and Back starts at the form.
    "fiber: range, foods, back": async () => {
      const p = await open("fiber-calculator"), res = () => p.evaluate(() => ({ t: document.getElementById("r-target").textContent, s: document.getElementById("r-target-s").textContent, range: !document.getElementById("r-range-stat").hidden, gauge: !document.getElementById("gauge").hidden, floor: document.getElementById("r-floor").textContent }));
      for (const k of ["1500", "1600", "1749"]) { await p.fill("#kcal", k); await go(p); const r = await res(); eq([r.t, r.s, r.range, r.gauge], ["25", "At least 25\u00a0g/day", false, false], "fiber: " + k + " calories gives the minimum and no range"); ok(/14\u00a0g per 1,000\u00a0calories comes to less than 25/.test(r.floor), "fiber: and says why at " + k); }
      await p.fill("#kcal", "1800"); await go(p); ok((await res()).range && (await res()).gauge, "fiber: 1,800 calories has a range");
      await p.click('.fbl-switch [data-metric="cal"]'); await p.waitForTimeout(300);
      const rows = await p.evaluate(() => [...document.querySelectorAll(".fbl-row small")].map((e) => e.textContent)); ok(rows.length === 40 && rows.every((x) => / =\u00a0[\d.]+\u00a0g$/.test(x)), "fiber: per 100 cal, every row says what a serving has");
      await p.evaluate(() => scrollTo(0, 1200)); await p.waitForTimeout(100); await p.goto(BASE + "/protein-calculator-1/"); await p.waitForTimeout(500); await p.goBack(); await p.waitForTimeout(1500);
      eq(await p.evaluate(() => Math.round(scrollY)), 0, "fiber: Back opens at the form, not in the food list");
      await p.context().close();
    },
  };
  const only = process.argv[2], jobs = Object.entries(PAGES).map((e) => [e[0], () => page(e)]).concat(Object.entries(others)).filter(([n]) => !only || n.includes(only));
  const next = async () => { for (let j; (j = jobs.shift());) await j[1]().catch((e) => ok(false, j[0] + ": " + e.message.split("\n")[0])); };
  await Promise.all([next(), next(), next(), next()]);
  await browser.close(); console.log(`answers: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();

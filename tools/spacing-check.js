// Run: python3 -m http.server 8765 (repo root), then NODE_PATH=$(npm root -g) node tools/spacing-check.js
// Prints the VISIBLE gaps (from pixels, not boxes) on every calculator. Rule: title->Q1 about 24px, below Q->Q (about 33px).
// Visible spacing, from pixels: full-page screenshot, then for each box: last ink row of the title, first ink row of
// question 1; and for stacked questions: bottom edge of a control to the first ink row of the next question.
const { chromium, devices } = require("playwright"); const { PNG } = require("pngjs");
const pages = ["calorie-calculator-tdee","protein-calculator-1","creatine-calculator","how-long-should-i-diet-calculator","strength-standards-calculator","muscle-gain-potential-calculator","vo2-max-calculator","1-rep-max-calculator","fiber-calculator"];
(async () => { const b = await chromium.launch(); const port = process.argv[2] || 8765;
  for (const [dn, d] of [["p13", devices["iPhone 13"]], ["se", devices["iPhone SE"]], ["desk", { viewport: { width: 1280, height: 900 } }]]) {
    const p = await (await b.newContext({ ...d, deviceScaleFactor: 1, reducedMotion: "reduce" })).newPage();
    for (const pg of pages) { await p.goto(`http://localhost:${port}/${pg}/`); await p.waitForTimeout(700);
      const n = await p.evaluate(() => [...document.querySelectorAll("form .calc-sec")].filter((s) => s.offsetParent && !s.classList.contains("results")).length); const out = [];
      for (let k = 0; k < n; k++) {
        await p.evaluate((k) => { const s = [...document.querySelectorAll("form .calc-sec")].filter((s) => s.offsetParent && !s.classList.contains("results"))[k]; window.scrollTo(0, s.getBoundingClientRect().top + scrollY - 10); }, k); await p.waitForTimeout(150);
        const bx = await p.evaluate((k) => { const R = (el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
          const s = [...document.querySelectorAll("form .calc-sec")].filter((s) => s.offsetParent && !s.classList.contains("results"))[k];
          const h = s.querySelector(":scope > h2"), fs = [...s.querySelectorAll(".field")].filter((f) => f.offsetParent && !f.parentElement.closest(".field"));
          return { name: h.textContent.trim(), h: R(h), f: fs.map((f) => { const l = f.querySelector("label, .label"); return { box: R(f), lab: l ? R(l) : null }; }) }; }, k);
        const png = PNG.sync.read(await p.screenshot()), W = png.width;
        const ink = (q) => { const rows = []; for (let y = Math.max(0, Math.floor(q[1])); y < Math.min(png.height, Math.ceil(q[3])); y++) { for (let x = Math.max(0, Math.floor(q[0])); x < Math.min(W, Math.ceil(q[2])); x++) { const i = (y * W + x) * 4; if (png.data[i] + png.data[i + 1] + png.data[i + 2] < 360) { rows.push(y); break; } } } return rows; };
        const hr = ink([bx.h[0], bx.h[1], bx.h[2], bx.h[3] + 4]); const q1 = bx.f.find((f) => f.lab); const lr = q1 ? ink(q1.lab) : [];
        const qq = []; for (let i = 1; i < bx.f.length; i++) { const a = bx.f[i - 1], c = bx.f[i]; if (!c.lab || c.box[1] < a.box[3] - 1 || c.lab[3] > png.height) continue; const r = ink(c.lab); if (r.length) qq.push(r[0] - Math.round(a.box[3])); }
        out.push(`${bx.name.padEnd(20)} title->Q1 ${lr.length && hr.length ? lr[0] - hr[hr.length - 1] : "?"}  Q->Q ${[...new Set(qq)].join("/")}`); }
      console.log(dn.padEnd(4), pg.padEnd(34), out.join("  |  ")); }
  }
  await b.close(); })();

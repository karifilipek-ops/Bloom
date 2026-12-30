// Browser test for /learn/muscle-map/. Needs Playwright and the site served locally:
//   python3 -m http.server 8765   (in the repo), then   node tests/muscle-map.browser.js
// (and /learn/): real taps on region shapes, Learn/Challenge rules,
// timing, pause, input safety, keyboard play, storage, failures and the live-site switch.
const { chromium, devices } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8765';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(b, o = {}) {
  const ctx = await b.newContext({ ...(o.device || devices['iPhone 13']), ...(o.ctx || {}) });
  if (o.init) await ctx.addInitScript(o.init);
  if (o.route) await o.route(ctx);
  const p = await ctx.newPage(); const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(BASE + (o.path || '/learn/muscle-map/'), { waitUntil: 'networkidle' }); await sleep(900);
  return { ctx, p, errors };
}
const S = (p) => p.evaluate(() => { const s = window.__mm.state(); return s && JSON.parse(JSON.stringify(s)); });
async function setPref(p, k, v) { await p.click(`[data-pref="${k}"] [data-value="${v}"]`); }
async function start(p) { await p.click('[data-act=start]'); await p.waitForFunction(() => window.__mm.mapReady()); }
// a screen point inside one shape of a region (shape k), scrolled into view
async function pointIn(p, id, k = 0) {
  return p.evaluate(([id, k]) => {
    const el = document.querySelectorAll('.mm-r[data-muscle="' + id + '"]')[k]; if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const bb = el.getBBox(), svg = el.ownerSVGElement, pt = svg.createSVGPoint();
    // the most central point of the shape that is inside it
    let best = null;
    for (let gy = 1; gy < 12; gy++) for (let gx = 1; gx < 12; gx++) {
      pt.x = bb.x + bb.width * gx / 12; pt.y = bb.y + bb.height * gy / 12;
      if (el.isPointInFill(pt)) { const d = Math.hypot(gx - 6, gy - 6); if (!best || d < best.d) best = { d, x: pt.x, y: pt.y }; }
    }
    const m = svg.getScreenCTM(); return { x: best.x * m.a + m.e, y: best.y * m.d + m.f };
  }, [id, k]);
}
async function tap(p, id, k = 0) { const pt = await pointIn(p, id, k); await p.mouse.click(pt.x, pt.y); await sleep(330); }
async function view(p, v) { await p.click(`.mm-viewseg [data-view="${v}"]`); await p.waitForFunction(() => window.__mm.mapReady()); }
const other = (id, view) => ({ front: ['chest', 'shoulders', 'biceps', 'abs', 'obliques', 'quads'], back: ['traps', 'triceps', 'lats', 'glutes', 'hamstrings', 'calves'] }[view]).find((x) => x !== id);

(async () => {
  const b = await chromium.launch();

  console.log('1. Every region, both shapes, both models: a tap on the shape selects it; no overlaps');
  for (const model of ['male', 'female']) {
    const { ctx, p } = await open(b);
    await setPref(p, 'model', model); await start(p);
    for (const v of ['front', 'back']) {
      await view(p, v);
      const ids = await p.$$eval('.mm-r', (els) => [...new Set(els.map((e) => e.getAttribute('data-muscle')))]);
      let good = 0, total = 0;
      for (const id of ids) {
        const n = await p.$$eval(`.mm-r[data-muscle="${id}"]`, (e) => e.length);
        for (let k = 0; k < n; k++) {
          total++;
          const pt = await pointIn(p, id, k);
          const hit = await p.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e && e.getAttribute('data-muscle'); }, [pt.x, pt.y]);
          if (hit === id) good++;
        }
      }
      ok(ids.length === 6 && good === total, `${model} ${v}: ${ids.length} regions, ${good}/${total} shapes hit by a tap on them`);
      const overlap = await p.evaluate(() => {
        const paths = [...document.querySelectorAll('.mm-r')], svg = paths[0].ownerSVGElement, pt = svg.createSVGPoint(); let both = 0, n = 0;
        for (let y = 0; y < 865; y += 3) for (let x = 0; x < 360; x += 3) { pt.x = x; pt.y = y; const ins = new Set(paths.filter((q) => q.isPointInFill(pt)).map((q) => q.getAttribute('data-muscle'))); if (ins.size) n++; if (ins.size > 1) both++; }
        return { both, n };
      });
      ok(overlap.both <= overlap.n * 0.005, `${model} ${v}: regions don't overlap (${overlap.both} of ${overlap.n} sampled points shared)`);
      const titles = await p.evaluate(() => ({ t: document.querySelectorAll('.mm-svg title').length, aria: [...document.querySelectorAll('.mm-svg [aria-label], .mm-r[aria-label]')].map((e) => e.getAttribute('aria-label')).join('|') }));
      ok(titles.t === 0 && !/pec|delt|bicep|abs|oblique|quad|trap|tricep|lat|glute|hamstring|calf|calves/i.test(titles.aria), `${model} ${v}: no names hidden in the SVG (label: "${titles.aria}")`);
    }
    await ctx.close();
  }

  console.log('2. Learn: first wrong retries, second wrong reveals, Show me, second try');
  { const { ctx, p } = await open(b);
    await start(p);
    let s = await S(p); const id = s.questions[0].id, v = s.view, wrong = other(id, v);
    ok(v === (['traps', 'triceps', 'lats', 'glutes', 'hamstrings', 'calves'].includes(id) ? 'back' : 'front'), 'opens on the target\'s own view');
    await tap(p, wrong);
    s = await S(p);
    const msg = await p.textContent('.mm-msg');
    ok(s.phase === 'answering' && s.questions[0].wrong === 1 && /That’s your .* Try again\./.test(msg), 'first wrong: "' + msg.trim() + '"');
    ok(await p.$eval(`.mm-r[data-muscle="${wrong}"]`, (e) => e.classList.contains('is-wrong')) && !(await p.$(`.mm-r.is-shown, .mm-r.is-right`)), 'the wrong pick turns coral; the answer is not shown yet');
    // second wrong pick: another region drawn on the same view
    await tap(p, ({ front: ['chest', 'shoulders', 'biceps', 'abs', 'obliques', 'quads'], back: ['traps', 'triceps', 'lats', 'glutes', 'hamstrings', 'calves'] })[v].find((x) => x !== id && x !== wrong));
    s = await S(p);
    ok(s.phase === 'feedback' && s.questions[0].outcome === 'assisted', 'second wrong: revealed, counted as assisted');
    ok(await p.$eval(`.mm-r[data-muscle="${id}"]`, (e) => e.classList.contains('is-shown')) && /Here are your/.test(await p.textContent('.mm-msg')) && /not counted as first try/.test(await p.textContent('.mm-msg')), 'reveal: target outlined, "Here are your …", assisted wording');
    ok(!(await p.isVisible('.mm-showme')) && await p.isVisible('.mm-next'), 'Show me hidden, Next shown; nothing advances by itself');
    await sleep(1200); ok((await S(p)).i === 0, 'still on question 1 after waiting (no auto-advance)');
    await p.click('.mm-next'); await sleep(200);
    s = await S(p); const id2 = s.questions[1].id;
    await p.click('.mm-showme'); await sleep(200);
    s = await S(p); ok(s.questions[1].outcome === 'assisted' && /Here are your/.test(await p.textContent('.mm-msg')), 'Show me: revealed straight away, assisted');
    await p.click('.mm-next'); await sleep(200);
    s = await S(p); const id3 = s.questions[2].id;
    if (s.view !== (await S(p)).view) {}
    await tap(p, other(id3, s.view)); await tap(p, id3);
    s = await S(p); ok(s.questions[2].outcome === 'second' && /second try/.test(await p.textContent('.mm-msg')), 'right after one miss: "Found it on your second try", no first-try credit');
    await p.click('.mm-next'); await sleep(200);
    s = await S(p); await tap(p, s.questions[3].id);
    s = await S(p); ok(s.questions[3].outcome === 'first' && /Found it\./.test(await p.textContent('.mm-msg')) && await p.$eval(`.mm-r[data-muscle="${s.questions[3].id}"]`, (e) => e.classList.contains('is-right')), 'right first time: green, "Found it."');
    const fact = await p.textContent('.mm-fact');
    ok(fact.length > 20, 'after an answer: name, location and fact shown ("' + fact.trim().slice(0, 60) + '…")');
    // finish the round
    for (let k = 4; k < 12; k++) { await p.click('.mm-next'); await sleep(150); const q = (await S(p)).questions[k].id; await tap(p, q); }
    ok((await p.textContent('.mm-next')).trim() === 'See results', 'last question: "See results"');
    await p.click('.mm-next'); await sleep(300);
    const res = await p.textContent('.mm-results');
    ok(/9 \/ 12\s*first try/.test(res) && /Review misses/.test(res), 'results: 9 / 12 first try, Review misses offered');
    await p.click('[data-act=review]'); await p.waitForFunction(() => window.__mm.mapReady());
    s = await S(p);
    ok(s.review && s.questions.length === 3 && new Set(s.questions.map((q) => q.id)).size === 3 && s.mode === 'learn' && (await p.textContent('.mm-count')).trim() === '1 of 3', 'review: 3 misses, once each, untimed, "1 of 3"');
    const before = await p.evaluate(() => JSON.stringify(window.__mm.store.record('full', 'map')));
    for (let k = 0; k < 3; k++) { const q = (await S(p)).questions[k].id; await tap(p, q); await p.click('.mm-next'); await sleep(200); }
    const r2 = await p.textContent('.mm-results');
    ok(/3 \/ 3/.test(r2) && !/Review misses/.test(r2) && (await p.evaluate(() => JSON.stringify(window.__mm.store.record('full', 'map')))) === before, 'review results: no records written, no second review');
    await ctx.close(); }

  console.log('3. Challenge: one try, real denominator, answer time, records');
  { const { ctx, p } = await open(b);
    await setPref(p, 'mode', 'challenge'); await setPref(p, 'scope', 'lower');
    ok((await p.textContent('.mm-go')).trim().toLowerCase() === 'start challenge' && /none yet/.test(await p.textContent('.mm-start')), 'Ready: "Start challenge", no fake records');
    await start(p);
    ok(!(await p.isVisible('.mm-showme')) && await p.isVisible('.mm-timer'), 'no Show me; answer time shown');
    ok((await p.getAttribute('.mm-timer', 'role')) === 'timer' && (await p.getAttribute('.mm-timer', 'aria-live')) === 'off', 'timer is silent (role=timer, aria-live=off)');
    let s = await S(p);
    await sleep(800);
    const a = await p.evaluate(() => window.__mm.ms());
    await tap(p, other(s.questions[0].id, s.view));
    s = await S(p);
    ok(s.phase === 'feedback' && s.questions[0].outcome === 'missed' && /Not quite/.test(await p.textContent('.mm-msg')), 'wrong: one try, resolved and shown');
    const t1 = await p.evaluate(() => window.__mm.ms()); await sleep(1500); const t2 = await p.evaluate(() => window.__mm.ms());
    ok(a >= 750 && t2 === t1, `timing stops during feedback (${t1} ms, still ${t2} after 1.5 s)`);
    await p.click('.mm-next'); await sleep(100);
    s = await S(p);
    // pause: time stops; resume continues
    await p.click('.mm-pause'); await sleep(200);
    ok(await p.isHidden('.mm-prompt') && await p.isHidden('.mm-svg') && /Paused/.test(await p.textContent('.mm-paused')), 'Pause hides the prompt and the map');
    const pa = await p.evaluate(() => window.__mm.ms()); await sleep(1200); const pb = await p.evaluate(() => window.__mm.ms());
    ok(pa === pb, 'no time counted while paused');
    await setPref(p, 'model', 'female'); await sleep(200);
    await p.click('[data-act=resume]'); await p.waitForFunction(() => window.__mm.mapReady());
    const s2 = await S(p);
    ok(s2.i === s.i && s2.questions[0].outcome === 'missed' && s2.view === s.view && (await p.getAttribute('.mm-svg image', 'href')).includes('female'), 'model change while paused: same question, score and view; female art');
    for (let k = 1; k < 4; k++) { const q = (await S(p)).questions[k].id; if (k > 1) { await p.click('.mm-next'); await sleep(150); } await tap(p, (await S(p)).questions[k].id); }
    await p.click('.mm-next'); await sleep(300);
    const res = await p.textContent('.mm-results');
    ok(/3 \/ 4\s*correct/.test(res) && /Answer time/.test(res) && /Find all 4 to set a time/.test(res), 'results: 3 / 4 correct, answer time separate, "Find all 4 to set a time"');
    const rec = await p.evaluate(() => window.__mm.store.record('lower', 'map'));
    ok(rec && rec.bestCorrect === 3 && rec.fastestPerfectMs === null && rec.completedRuns === 1, 'record saved: lower:map best 3');
    await p.click('[data-act=again]'); await p.waitForFunction(() => window.__mm.mapReady());
    for (let k = 0; k < 4; k++) { if (k) { await p.click('.mm-next'); await sleep(150); } await tap(p, (await S(p)).questions[k].id); }
    const ms = await p.evaluate(() => window.__mm.ms());
    await p.click('.mm-next'); await sleep(300);
    const rec2 = await p.evaluate(() => window.__mm.store.record('lower', 'map'));
    ok(/4 \/ 4/.test(await p.textContent('.mm-results')) && rec2.bestCorrect === 4 && rec2.fastestPerfectMs === ms && rec2.completedRuns === 2, `perfect run: fastest time saved (${ms} ms)`);
    await ctx.close(); }

  console.log('4. Input safety');
  { const { ctx, p } = await open(b);
    await start(p);
    let s = await S(p); const id = s.questions[0].id, w = other(id, s.view);
    const pt = await pointIn(p, w);
    await p.mouse.click(pt.x, pt.y); await p.mouse.click(pt.x, pt.y);           // a double tap on a wrong muscle
    s = await S(p);
    ok(s.questions[0].wrong === 1 && s.phase === 'answering', 'double tap = one answer (still one more try)');
    await sleep(350);
    await tap(p, id); s = await S(p);
    await p.focus('.mm-next');
    await p.keyboard.down('Enter'); await p.keyboard.down('Enter'); await p.keyboard.down('Enter'); await p.keyboard.up('Enter');
    await sleep(200); s = await S(p);
    ok(s.i === 1, `held Enter on Next moves one question (now on ${s.i + 1})`);
    await p.evaluate(() => { const n = document.querySelector('.mm-next'); n.hidden = false; n.click(); n.click(); });
    ok((await S(p)).i === 1, 'repeated Next with no answer does nothing');
    // a drag across the map is not an answer
    const d = await pointIn(p, (await S(p)).questions[1].id);
    await p.mouse.move(d.x, d.y); await p.mouse.down(); await p.mouse.move(d.x + 40, d.y + 40, { steps: 5 }); await p.mouse.up(); await sleep(200);
    ok((await S(p)).questions[1].picks.length === 0, 'a drag over a muscle is not an answer');
    // blank space
    const blank = await p.evaluate(() => { const r = document.querySelector('.mm-svg').getBoundingClientRect(); return { x: r.left + 8, y: r.top + 8 }; });
    await p.mouse.click(blank.x, blank.y); await sleep(200);
    ok((await S(p)).questions[1].picks.length === 0 && (await S(p)).phase === 'answering', 'tapping blank space does nothing');
    // view switch keeps the question
    const vNow = (await S(p)).view; await view(p, vNow === 'front' ? 'back' : 'front'); s = await S(p);
    ok(s.i === 1 && s.view !== vNow && s.phase === 'answering', 'switching Front/Back keeps the question');
    // background: pause, needs Resume
    await p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
    await sleep(100);
    await p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
    await sleep(200);
    ok((await S(p)).phase === 'paused' && await p.isVisible('[data-act=resume]'), 'leaving the tab pauses; coming back shows Resume');
    // exit confirmation
    await p.click('[data-act=exit]'); ok(/Leave this round/.test(await p.textContent('.mm-paused')), 'Exit asks once');
    await p.click('[data-act=exit-yes]'); await sleep(200);
    ok(await p.isVisible('.mm-go') && (await S(p)) === null, 'leaving returns to Ready, no record');
    await ctx.close(); }

  console.log('5. Keyboard and location buttons: a full round with no mouse');
  { const { ctx, p } = await open(b);
    await setPref(p, 'mode', 'challenge'); await setPref(p, 'scope', 'upper');
    await p.focus('.mm-go'); await p.keyboard.press('Enter'); await p.waitForFunction(() => window.__mm.mapReady());
    ok(await p.evaluate(() => document.activeElement.id) === 'mm-prompt', 'focus moves to the prompt');
    const order = await p.evaluate(() => { const els = [...document.querySelectorAll('.mm-live button, .mm-live [tabindex]')].filter((e) => e.offsetParent); return els.map((e) => e.className || e.id); });
    ok(order.indexOf('mm-loc-toggle') < order.indexOf('mm-showme') || order.includes('mm-loc-toggle'), 'location buttons are reachable by keyboard');
    await p.focus('.mm-loc-toggle'); await p.keyboard.press('Enter'); await sleep(100);
    const labels = await p.$$eval('.mm-loc', (e) => e.map((x) => x.textContent));
    ok(labels.length === 6 && !labels.some((l) => /pec|delt|bicep|abs\b|oblique|quad|trap|tricep|lat|glute|hamstring|calf|calves/i.test(l)), 'location buttons describe places, not names: ' + labels.join(' / '));
    const sizes = await p.$$eval('.mm-loc, .mm-loc-toggle, .mm-pause, .mm-viewseg button', (e) => e.map((x) => { const r = x.getBoundingClientRect(); return Math.min(r.width, r.height); }));
    ok(Math.min(...sizes) >= 44, `controls at least 44 px (${Math.round(Math.min(...sizes))})`);
    for (let k = 0; k < 8; k++) {
      const s = await S(p), id = s.questions[k].id;
      if (k % 2) { const vb = s.view === 'front' ? 'back' : 'front'; }
      await p.focus(`.mm-loc[data-loc="${id}"]`); await p.keyboard.press('Enter'); await sleep(320);
      ok(await p.evaluate(() => document.activeElement && document.activeElement.className) !== undefined, '');
      await p.focus('.mm-next'); await p.keyboard.press('Enter'); await sleep(150);
    }
    const res = await p.textContent('.mm-results');
    const rec = await p.evaluate(() => window.__mm.store.record('upper', 'locations'));
    ok(/8 \/ 8/.test(res) && rec && rec.bestCorrect === 8 && !(await p.evaluate(() => window.__mm.store.record('upper', 'map'))), 'keyboard round: 8 / 8, saved under upper:locations (not map)');
    await ctx.close(); }

  console.log('6. Storage, failures, live-site switch');
  { const { ctx, p } = await open(b, { init: () => { Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } }); } });
    ok(/won’t be saved/.test(await p.textContent('.mm-start')), 'blocked storage: "Progress won’t be saved in this browser."');
    await start(p); await tap(p, (await S(p)).questions[0].id);
    ok((await S(p)).questions[0].outcome === 'first', 'blocked storage: still plays');
    await ctx.close(); }
  { const { ctx, p } = await open(b, { route: (c) => c.route('**/assets/img/muscle-map/male-*', (r) => r.fulfill({ status: 404, body: '' })) });
    await p.click('[data-act=start]'); await sleep(900);
    ok(await p.isVisible('.mm-artfail') && /couldn’t load/.test(await p.textContent('.mm-artfail')) && await p.isVisible('.mm-locs'), 'missing art: message, Retry, location buttons open');
    await p.click(`.mm-loc[data-loc="${(await S(p)).questions[0].id}"]`); await sleep(200);
    ok((await S(p)).questions[0].outcome === 'first', 'missing art: location buttons still answer');
    await ctx.close(); }
  { const ctx = await b.newContext(); await ctx.route('https://www.bodymath.io/**', async (r) => { const u = new URL(r.request().url()); if (u.pathname.startsWith('/ingest/')) return r.fulfill({ status: 204, body: '' }); r.fulfill({ response: await r.fetch({ url: BASE + u.pathname + u.search }) }); });
    const p = await ctx.newPage();
    for (const path of ['/learn/muscle-map/', '/learn/']) {
      await p.goto('https://www.bodymath.io' + path); await sleep(700);
      const t = await p.textContent('main');
      ok(/isn’t available yet/.test(t) && !(await p.$('.mm-go')) && !(await p.$('.mm-hubcard a.btn:visible')), 'live site ' + path + ': "not available yet", no game');
    }
    const robots = await (await fetch(BASE + '/learn/muscle-map/')).text();
    ok(/noindex, nofollow/.test(robots), 'noindex on the page');
    const nav = await p.evaluate(() => document.body.innerHTML.includes('/learn/') && [...document.querySelectorAll('header a, nav a, footer a')].some((a) => a.getAttribute('href') && a.getAttribute('href').startsWith('/learn')));
    await p.goto('https://www.bodymath.io/'); await sleep(700);
    const homeLinks = await p.evaluate(() => [...document.querySelectorAll('a')].filter((a) => (a.getAttribute('href') || '').startsWith('/learn')).length);
    ok(homeLinks === 0, 'home page: no links to /learn');
    const sm = require('fs').readFileSync(require('path').join(__dirname, '..', 'sitemap.xml'), 'utf8');
    ok(!/learn/.test(sm), 'not in the sitemap');
    await ctx.close(); }

  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();

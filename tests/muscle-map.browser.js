// Browser test for /learn/muscle-map/ with the 3D viewer. Needs Playwright and the site served locally:
//   python3 -m http.server 8765   (in the repo), then   node tests/muscle-map.browser.js
// WebGL runs headless through SwiftShader. Every answer below is a real mouse click on the canvas at a pixel
// the viewer reports as showing that muscle (getVisiblePickSample), so it covers picking, layers and presets.
const { chromium, devices } = require('playwright');
const BASE = 'http://localhost:8765';
const ARGS = ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'];
const MAP = require('../learn/muscle-map/assets/3d/Muscle_Map_Asset_Map.json');
const IDS = Object.keys(MAP.targets);
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DESKTOP = { viewport: { width: 1280, height: 900 } };

async function open(b, o = {}) {
  const ctx = await b.newContext({ ...(o.device || DESKTOP), ...(o.ctx || {}) });
  if (o.init) await ctx.addInitScript(o.init);
  if (o.route) await o.route(ctx);
  const p = await ctx.newPage(); const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(BASE + (o.path || '/learn/muscle-map/'), { waitUntil: 'load' });
  if (!o.noWait) await p.waitForFunction(() => window.__mmViewer && window.__mm.mapReady(), null, { timeout: 60000 });
  return { ctx, p, errors };
}
const S = (p) => p.evaluate(() => { const s = window.__mm.state(); return s && JSON.parse(JSON.stringify(s)); });
const ready = (p) => p.waitForFunction(() => window.__mm.mapReady(), null, { timeout: 60000 });
async function setPref(p, k, v) { await p.click(`.mm [data-pref="${k}"] [data-value="${v}"]`); }
async function start(p, ids) {
  if (ids) await p.evaluate((ids) => window.__mm.start(ids), ids); else await p.click('[data-act=start]');
  await ready(p); await sleep(150);
}
// a visible pixel of that muscle in the current view, scrolled into view first
async function sample(p, id) {
  await p.evaluate(() => document.querySelector('.mm .bm-muscle-viewport').scrollIntoView({ block: 'center' }));
  await sleep(60);
  return p.evaluate((id) => window.__mmViewer.getVisiblePickSample(id), id);
}
async function tap(p, id) {
  const pt = await sample(p, id); if (!pt) return false;
  await p.mouse.click(pt.clientX, pt.clientY); await sleep(340); return true;
}
const states = (p) => p.evaluate(() => Object.fromEntries(window.__mmViewer.states));
const otherVisible = (p, id) => p.evaluate((id) => [...window.__mmViewer.getVisibleTargetIds()].find((x) => x !== id), id);

(async () => {
  const b = await chromium.launch({ args: ARGS });

  console.log('1. Ready screen');
  { const { ctx, p, errors } = await open(b);
    const v = await p.evaluate(() => ({ layer: window.__mmViewer.layer, enabled: window.__mmViewer.enabled, model: window.__mmViewer.model }));
    ok(v.layer === 'appearance' && !v.enabled && v.model === 'male', 'Ready: male appearance preview, answers off');
    ok(await p.evaluate(() => !window.__mmViewer.select(window.__mmViewer.getVisibleTargetIds().values().next().value || 'deltoid_anterior', { source: 'accessible-choice' })), 'appearance preview cannot be answered');
    ok(/Placeholder bodies/.test(await p.textContent('.mm-start')) && /expert-reviewed/.test(await p.textContent('.mm-start')), 'placeholder + anatomy-not-reviewed note on Ready');
    const scopes = await p.$$eval('[data-pref=scope] button', (bs) => bs.map((x) => x.textContent));
    ok(scopes.length === 7 && /12 of 50/.test(scopes[0]), 'lessons: All regions (12 of 50) + 6 regions');
    ok(!(await p.$('.mm-viewseg')) && (await p.$$('.bm-muscle-controls button')).length === 9, 'no Front/Back buttons; rotate/zoom/pan/reset controls');
    const cr = await p.$eval('.mm-credits', (d) => d.textContent);
    ok(/BodyParts3D/.test(cr) && /Z-Anatomy/.test(cr) && /CC BY-SA 4.0/.test(cr) && /MakeHuman/.test(cr) && /CC-BY-SA 2.1 Japan/.test(cr), 'visible model credits with licenses');
    ok((await (await fetch(BASE + '/learn/muscle-map/assets/3d/Muscle_Map_3D_Licenses_and_Provenance.md')).status) === 200, 'provenance file is served');
    await setPref(p, 'model', 'female'); await ready(p); await sleep(200);
    ok(await p.evaluate(() => window.__mmViewer.model === 'female' && window.__mmViewer.layer === 'appearance'), 'Model: Female loads the female preview');
    ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
    await ctx.close(); }

  console.log('2. Every target is findable with a real click, both models');
  for (const model of ['male', 'female']) {
    const { ctx, p, errors } = await open(b);
    if (model === 'female') { await setPref(p, 'model', 'female'); await ready(p); }
    await start(p, IDS);                                         // a Learn round of all 50
    const missing = [], wrong = [];
    for (let k = 0; k < IDS.length; k++) {
      const s = await S(p), id = s.questions[s.i].id;
      if (!(await tap(p, id))) { missing.push(id); await p.click('[data-act=showme]'); }
      else if ((await S(p)).questions[k].outcome !== 'first') { wrong.push(id); if ((await S(p)).phase !== 'feedback') await p.click('[data-act=showme]'); }
      await p.click('[data-act=next]'); await sleep(120); if (k < IDS.length - 1) await ready(p);
    }
    ok(missing.length === 0, `${model}: all 50 visible in their starting view` + (missing.length ? ' (missing: ' + missing.join(', ') + ')' : ''));
    ok(wrong.length === 0, `${model}: all 50 answered right by clicking them` + (wrong.length ? ' (wrong: ' + wrong.join(', ') + ')' : ''));
    ok(await p.isVisible('.mm-results') && /50 \/ 50/.test(await p.textContent('.mm-results')), `${model}: results 50 / 50 first try`);
    ok(errors.length === 0, `${model}: no page errors` + (errors.length ? ': ' + errors.join(' | ') : ''));
    await ctx.close();
  }

  console.log('3. Learn rules, layers and colours');
  { const { ctx, p } = await open(b);
    await start(p, ['vastus_intermedius']);
    let s = await S(p); const q0 = s.questions[0].id;
    ok(/Find the vastus intermedius/i.test(await p.textContent('.mm-prompt')), 'prompt names the target');
    const lay = await p.evaluate(() => window.__mmViewer.layer);
    ok(lay === MAP.targets[q0].layer, 'question sets its layer (' + lay + ')');
    const wrongId = await otherVisible(p, q0);
    await tap(p, wrongId); s = await S(p);
    ok(s.phase === 'answering' && s.questions[0].wrong === 1, 'Learn first miss: one more try');
    let st = await states(p);
    ok(st[wrongId] === 'wrong' && !st[q0], 'first miss marks only the wrong pick (coral), not the answer');
    ok(/That’s the/.test(await p.textContent('.mm-msg')) && /Try again/.test(await p.textContent('.mm-msg')), 'says what was picked, try again');
    await tap(p, q0); s = await S(p); st = await states(p);
    ok(s.questions[0].outcome === 'second' && st[q0] === 'correct', 'second try: mint on the real muscle');
    ok(!(await p.evaluate(() => window.__mmViewer.enabled)), 'answers off during feedback');
    ok(/deeper layer/.test(await p.textContent('.mm-layer')), 'deep target: deep layer labelled');
    await start(p, ['gluteus_minimus']); const q1 = 'gluteus_minimus';
    ok(await p.evaluate(() => window.__mmViewer.layer) === 'hip_deep', 'gluteus minimus: hip_deep layer');
    await p.click('[data-act=showme]'); st = await states(p);
    ok((await S(p)).questions[0].outcome === 'assisted' && st[q1] === 'revealed', 'Show me: lavender reveal, assisted');
    await ctx.close(); }

  console.log('4. Gestures');
  { const { ctx, p } = await open(b);
    await start(p, ['rectus_femoris', 'vastus_lateralis']);
    const before = await p.evaluate(() => window.__mmViewer.getView());
    const box = await p.$eval('.mm .bm-muscle-viewport canvas', (c) => { const r = c.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await p.mouse.move(box.x, box.y); await p.mouse.down(); await p.mouse.move(box.x + 60, box.y + 80, { steps: 8 }); await p.mouse.move(box.x + 140, box.y + 160, { steps: 8 }); await p.mouse.up(); await sleep(300);
    const after = await p.evaluate(() => window.__mmViewer.getView());
    ok((await S(p)).questions[0].outcome === null, 'drag does not answer');
    ok(Math.abs(after.yaw - before.yaw) > 0.1, 'drag turns the body');
    ok(Math.abs(after.polar - Math.PI / 2) < 0.02, 'no tilting above or below (stays level)');
    await p.click('.bm-muscle-controls [aria-label="Zoom in"]'); await p.click('.bm-muscle-controls [aria-label="Reset view"]');
    const reset = await p.evaluate(() => window.__mmViewer.getView());
    ok(Math.abs(reset.yaw - before.yaw) < 0.01 && Math.abs(reset.distance - before.distance) < 0.01, 'Reset returns to the question’s view');
    await ctx.close(); }

  console.log('5. Challenge: one try, timing, pause, model switch, stale input');
  { const { ctx, p } = await open(b);
    await setPref(p, 'mode', 'challenge'); await setPref(p, 'scope', 'thighs'); await ready(p);
    await start(p);
    let s = await S(p);
    ok(s.mode === 'challenge' && s.questions.length === 13, 'Challenge thighs: 13 questions');
    await sleep(500); const t1 = await p.evaluate(() => window.__mm.ms());
    ok(t1 > 300, 'timer runs while answering');
    await p.evaluate(() => window.__mmViewer.rotate(0.5)); await sleep(300);
    ok(await p.evaluate(() => window.__mm.ms()) > t1 + 200, 'turning the model does not pause the timer');
    const q0 = s.questions[0].id, w = await otherVisible(p, q0);
    await tap(p, w); s = await S(p); const st = await states(p);
    ok(s.phase === 'feedback' && s.questions[0].outcome === 'missed' && st[w] === 'wrong' && st[q0] === 'revealed', 'one try: wrong coral, answer shown');
    const tf = await p.evaluate(() => window.__mm.ms()); await sleep(400);
    ok(await p.evaluate(() => window.__mm.ms()) === tf, 'timer stopped during feedback');
    const stale = s.roundId + ':0';
    await p.click('[data-act=next]'); await ready(p); await sleep(120);
    const q1 = (await S(p)).questions[1].id;
    const fired = await p.evaluate(([id, q]) => { const v = window.__mmViewer, real = v.question; v.question = { ...real, id: q }; const r = v.select(id, { source: 'accessible-choice' }); v.question = real; return r; }, [q1, stale]);
    ok(fired && (await S(p)).questions[1].outcome === null, 'stale question id is ignored');
    await p.click('[data-act=pause]'); const tp = await p.evaluate(() => window.__mm.ms()); await sleep(400);
    ok(await p.evaluate(() => window.__mm.ms()) === tp && await p.isVisible('.mm-paused') && !(await p.isVisible('.mm-live')), 'pause hides the board and stops time');
    await p.click('.mm-paused [data-pref=model] [data-value=female]'); await p.click('[data-act=resume]'); await ready(p); await sleep(200);
    ok(await p.evaluate(() => window.__mmViewer.model === 'female'), 'model switched while paused');
    ok((await S(p)).i === 1 && await p.evaluate(() => window.__mmViewer.layer) === MAP.targets[q1].layer, 'same question and layer after the switch');
    await tap(p, q1); await tap(p, q1);
    s = await S(p);
    ok(s.questions[1].outcome === 'correct' && s.questions[1].picks.length === 1, 'right on female; double tap counted once');
    await ctx.close(); }

  console.log('6. Location buttons');
  { const { ctx, p } = await open(b);
    await start(p, ['gluteus_maximus']);
    await p.click('[data-act=locs]'); await sleep(200);
    const labels = await p.$$eval('.mm-loc', (bs) => bs.map((x) => x.textContent));
    ok(labels.length > 1, 'location buttons list the visible places (' + labels.length + ')');
    const names = Object.values(MAP.targets).map((t) => t.label.toLowerCase());
    ok(!labels.some((l) => names.includes(l.toLowerCase()) || /gluteus|maximus|deltoid|vastus/i.test(l)), 'location buttons don’t give names away');
    ok((await S(p)).inputBucket === 'locations', 'round counts as a location-button round');
    await p.click('.mm-loc[data-loc="gluteus_maximus"]'); await sleep(350);
    ok((await S(p)).questions[0].outcome === 'first', 'a location button answers through the same path');
    await start(p, ['erector_spinae']); await p.click('[data-act=locs]'); await sleep(200);
    ok(await p.$('.mm-loc[data-loc="erector_spinae"]') !== null && (await S(p)).questions[0].id === 'erector_spinae', 'buttons refresh for a new question');
    await ctx.close(); }

  console.log('7. Keyboard');
  { const { ctx, p } = await open(b);
    await start(p, ['biceps_brachii_long']);
    await p.focus('.mm .bm-muscle-viewport canvas'); const y0 = (await p.evaluate(() => window.__mmViewer.getView())).yaw;
    await p.keyboard.press('ArrowRight'); const y1 = (await p.evaluate(() => window.__mmViewer.getView())).yaw;
    ok(Math.abs(y1 - y0) > 0.2, 'arrow keys turn the model');
    await p.focus('[data-act=locs]'); await p.keyboard.press('Enter'); await sleep(200);
    await p.focus('.mm-loc[data-loc="biceps_brachii_long"]'); await p.keyboard.press('Enter'); await sleep(350);
    ok((await S(p)).questions[0].outcome === 'first', 'answer with the keyboard via location buttons');
    await ctx.close(); }

  console.log('8. Phone');
  { const { ctx, p, errors } = await open(b, { device: devices['iPhone 13'] });
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'phone: no sideways scroll');
    await start(p, ['deltoid_posterior']);
    ok(await p.$eval('.mm .bm-muscle-viewport canvas', (c) => getComputedStyle(c).touchAction === 'none'), 'canvas owns touch (drag/pinch)');
    ok(await tap(p, 'deltoid_posterior') && (await S(p)).questions[0].outcome === 'first', 'phone: tap the rear delt');
    ok(errors.length === 0, 'phone: no page errors');
    await ctx.close(); }

  console.log('9. Failures, storage, live-site switch');
  { const { ctx, p } = await open(b, { noWait: true, route: (c) => c.route('**/Muscle_Map_Male.glb*', (r) => r.fulfill({ status: 404, body: '' })) });
    await sleep(2500);
    ok(await p.isVisible('.mm-artfail') && /couldn’t load/.test(await p.textContent('.mm-artfail')), 'missing model: message and Retry');
    await p.evaluate(() => window.__mm.start(['rectus_abdominis'])); await sleep(400);
    ok(await p.isVisible('.mm-locs') && await p.$('.mm-loc[data-loc="rectus_abdominis"]'), 'missing model: location buttons open');
    await p.click('.mm-loc[data-loc="rectus_abdominis"]'); await sleep(350);
    ok((await S(p)).questions[0].outcome === 'first', 'missing model: location buttons still answer');
    ok((await S(p)).mode === 'learn' && (await p.evaluate(() => window.__mm.ms())) === 0, 'no timing without a model');
    await ctx.close(); }
  { const { ctx, p } = await open(b, { init: () => { Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } }); } });
    ok(/won’t be saved/.test(await p.textContent('.mm-start')), 'blocked storage: "Progress won’t be saved in this browser."');
    await start(p, ['rectus_femoris']); await tap(p, 'rectus_femoris');
    ok((await S(p)).questions[0].outcome === 'first', 'blocked storage: still plays');
    await ctx.close(); }
  { const { ctx, p } = await open(b);
    await setPref(p, 'mode', 'challenge'); await setPref(p, 'scope', 'hips_glutes'); await ready(p); await start(p);
    for (let k = 0; k < 3; k++) { const s = await S(p); await tap(p, s.questions[k].id); await p.click('[data-act=next]'); await sleep(150); if (k < 2) await ready(p); }
    const rec = await p.evaluate(() => window.__mm.store.record('hips_glutes', 'map'));
    ok(rec && rec.bestCorrect === 3 && rec.fastestPerfectMs > 0, 'Challenge record saved (3 / 3 with a time)');
    ok(/3 \/ 3/.test(await p.textContent('.mm-results')), 'results show 3 / 3');
    await ctx.close(); }
  { const ctx = await b.newContext(); await ctx.route('https://www.bodymath.io/**', async (r) => { const u = new URL(r.request().url()); if (u.pathname.startsWith('/ingest/')) return r.fulfill({ status: 204, body: '' }); r.fulfill({ response: await r.fetch({ url: BASE + u.pathname + u.search }) }); });
    const p = await ctx.newPage(); const glb = []; p.on('request', (r) => { if (/\.glb/.test(r.url())) glb.push(r.url()); });
    for (const path of ['/learn/muscle-map/', '/learn/']) {
      await p.goto('https://www.bodymath.io' + path); await sleep(900);
      const t = await p.textContent('main');
      ok(/isn’t available yet/.test(t) && !(await p.$('.mm-go')) && !(await p.$('.mm-hubcard a.btn:visible')), 'live site ' + path + ': "not available yet", no game');
    }
    ok(glb.length === 0, 'live site: models are not downloaded');
    await p.goto('https://www.bodymath.io/'); await sleep(700);
    ok(await p.evaluate(() => [...document.querySelectorAll('a')].filter((a) => (a.getAttribute('href') || '').startsWith('/learn')).length) === 0, 'home page: no links to /learn');
    const sm = require('fs').readFileSync(require('path').join(__dirname, '..', 'sitemap.xml'), 'utf8');
    ok(!/learn/.test(sm), 'not in the sitemap');
    const page = await (await fetch(BASE + '/learn/muscle-map/')).text();
    ok(/noindex, nofollow/.test(page), 'noindex on the page');
    await ctx.close(); }

  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();

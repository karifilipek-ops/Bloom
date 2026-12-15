// The profile room on a slow first visit: the character is drawn on the room's first picture, never an empty room.
// Regression: room.set() with the same look while the first sprite was still loading made that load look stale, so
// the character never appeared until a revisit (when the sprite came from cache). Synthetic data, no network.
const { chromium } = require("playwright"); const { member } = require("./members-harness");
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log("  ok   " + m); } else { fail++; console.log("  FAIL " + m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// pixels on the floor (below the window, where the stars twinkle) that differ from the empty room picture
const FLOOR_DIFF = async (p) => p.evaluate(async () => {
  const cv = document.querySelector(".pf-room-cv"); if (!cv || !cv.getContext) return -1;   // not drawn yet, or the held copy (a picture of the last view)
  const img = await new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.src = "/assets/room/observatory.png?v=2"; });
  const ref = document.createElement("canvas"); ref.width = cv.width; ref.height = cv.height; const rc = ref.getContext("2d"); rc.drawImage(img, 0, 0);
  const a = cv.getContext("2d").getImageData(0, 480, cv.width, cv.height - 480).data, b = rc.getImageData(0, 480, cv.width, cv.height - 480).data;
  let n = 0, blank = 0; for (let i = 0; i < a.length; i += 4) { if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 30) n++; if (a[i + 3] === 0 && b[i + 3] > 0) blank++; }
  return blank > a.length / 8 ? 0 : n;                          // a blank canvas counts as "nothing drawn yet"
});
(async () => {
  const b = await chromium.launch();
  const seed = () => ({ profiles: [{ user_id: "U", display_name: null, character: null, weight_goal: null, goal_mode: null }], saved_results: [], weight_log: [] });
  for (const [label, how] of [["Habits -> Profile", "habits"], ["direct load", "direct"], ["Profile -> Weight -> Profile", "weight"]]) {
    const m = await member(b, { width: 390, height: 844, seed, tester: true, provider: "email" }); const p = m.page;
    await m.ctx.route("**/assets/room/**", async (r) => { if (!/observatory/.test(r.request().url())) await sleep(1500); r.continue(); });   // slow character sprites
    if (how === "habits") { await p.goto(m.BASE + "/habits/"); await sleep(2500); await p.click('.mb-tab[href="/profile/"]'); }
    else if (how === "weight") { await p.goto(m.BASE + "/profile/"); await sleep(4500); await p.click('.mb-tab[href="/trending-weight-tracker/"]'); await sleep(2500); await p.click('.mb-tab[href="/profile/"]'); }
    else await p.goto(m.BASE + "/profile/");
    // sample the room every 100 ms: the first time anything is drawn, the character must already be there
    let first = null, last = 0;
    for (let t = 0; t < 70; t++) { await sleep(100); const d = await FLOOR_DIFF(p); if (d < 0) continue; last = d; if (first === null && d !== 0) first = d; }
    ok(first !== null && first > 400, label + ": the room's first picture has the character in it (" + first + " floor pixels differ from the empty room)");
    ok(last > 400, label + ": the character is still there after 7 s (" + last + ")");
    ok(!m.errors.length, label + ": no page errors" + (m.errors.length ? " " + m.errors.join("; ") : ""));
    await m.ctx.close();
  }
  // reduced motion: visible and still
  { const m = await member(b, { width: 390, height: 844, seed, tester: true, reduced: true }); const p = m.page;
    await m.ctx.route("**/assets/room/**", async (r) => { if (!/observatory/.test(r.request().url())) await sleep(1500); r.continue(); });
    await p.goto(m.BASE + "/profile/"); await sleep(4500); const a = await FLOOR_DIFF(p); await sleep(1500); const c = await FLOOR_DIFF(p);
    ok(a > 400 && a === c, "reduced motion: the character is drawn and stays still (" + a + " / " + c + ")"); await m.ctx.close(); }
  await b.close(); console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
})();

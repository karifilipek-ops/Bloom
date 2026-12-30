// 1-Rep Max's graph, at the top of "Your results": Tony's approved design (Dec 2026), drawn by rep-chart.mjs. This file plays it once for each new
// result and lets a visitor pick a rep. The page's own script writes the words round it, and calls OrmGraph(result, still); still: put back, not new.
import { play, drawFrame, repAt } from "./rep-chart.mjs";

const canvas = document.getElementById("orm-chart"), est = document.getElementById("orm-est");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
let now = null, stop = () => {}, since = 0;

function view(rep) { return { values: now.values, enteredReps: now.reps, selectedReps: rep, unit: now.unit, scoreText: now.texts[rep - 1], bare: true }; }
function tell(rep) {
  now.rep = rep;
  canvas.setAttribute("aria-valuenow", rep);
  canvas.setAttribute("aria-valuetext", `${rep} ${rep === 1 ? "rep" : "reps"}: ${now.texts[rep - 1]} ${now.unit}, ${Math.round(now.values[rep - 1] / now.values[0] * 100)}% of your one-rep max`);
}
// The page glides to the result first: the numbers light up on a graph that stands still. A few frames in one place is there; never a long wait.
function arrived(then) {
  let id = 0, last = scrollY, same = 0, began = performance.now();
  (function look() { id = requestAnimationFrame(() => { same = scrollY === last ? same + 1 : 0; last = scrollY; if (same > 5 || performance.now() - began > 1500) then(); else look(); }); })();
  return () => cancelAnimationFrame(id);
}
function start(still) {
  stop(); tell(1);
  if (still || calm.matches) return drawFrame(canvas, view(1));
  drawFrame(canvas, view(1), 0); est.style.opacity = 0;
  let cancel = () => {}, fade = null;
  const wait = arrived(() => {
    cancel = play(canvas, view(1)); est.style.opacity = "";
    fade = est.animate({ opacity: [0, 1] }, { delay: 380, duration: 180, easing: "cubic-bezier(.33333, 0, .66667, 1)", fill: "backwards" });      // that curve is exactly smoothstep
  });
  stop = () => { wait(); cancel(); if (fade) fade.cancel(); est.style.opacity = ""; stop = () => {}; };
}
function choose(rep) {
  rep = Math.max(1, Math.min(12, rep)); stop();
  tell(rep); drawFrame(canvas, view(rep));
}

let press = null;
const at = (e, held) => repAt(e.clientX, e.clientY, canvas.getBoundingClientRect(), held);
canvas.addEventListener("pointerdown", (e) => {
  if (!e.isPrimary || e.button || !now || e.timeStamp - since < 500) return;      // the second half of a double tap on Calculate picks nothing
  const rep = at(e); if (rep === null) return;
  press = { x: e.clientX, y: e.clientY, id: e.pointerId }; canvas.setPointerCapture(e.pointerId);
  if (e.pointerType === "mouse") choose(rep);
});
canvas.addEventListener("pointermove", (e) => {      // sideways it slides along the reps; up and down is the page's own scrolling
  if (!press || e.pointerId !== press.id) return;
  if (press.slides || Math.abs(e.clientX - press.x) > Math.abs(e.clientY - press.y) + 2) { press.slides = true; const rep = at(e, true); if (rep !== now.rep) choose(rep); }
});
canvas.addEventListener("pointerup", (e) => { if (press && e.pointerId === press.id) { press = null; choose(at(e, true)); } });
canvas.addEventListener("pointercancel", () => { press = null; });
canvas.addEventListener("keydown", (e) => {
  if (!now || e.altKey || e.ctrlKey || e.metaKey) return;
  const to = { Home: 1, End: 12, ArrowLeft: now.rep - 1, ArrowDown: now.rep - 1, ArrowRight: now.rep + 1, ArrowUp: now.rep + 1 }[e.key];
  if (to !== undefined) { e.preventDefault(); choose(to); }
});

window.OrmGraph = (result, still) => {
  stop(); now = result; press = null; since = still ? 0 : performance.now();
  if (!still && !calm.matches) est.style.opacity = 0;
  // the font is preloaded: this only waits if a slow connection hasn't brought it yet
  const mine = now, ready = () => { if (now === mine) start(still); };
  if (document.fonts.check('24px "VT323 Native"')) return ready();
  canvas.width = canvas.width;
  Promise.race([document.fonts.load('24px "VT323 Native"'), new Promise((r) => setTimeout(r, 1500))]).then(ready);
};
if (window.OrmShown) window.OrmGraph(...window.OrmShown);      // a result that was up before this file was here

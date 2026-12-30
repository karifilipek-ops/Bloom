// The 1-Rep Max result, in a sheet over the page: Tony's approved design (Dec 2026). The dark panel is drawn by rep-chart.mjs; this file opens
// and closes the sheet, lets a visitor pick a rep, and hands Save to the page's own save card (auth.js). The page calls OrmSheet.open(result).
import { play, drawFrame, repAt } from "./rep-chart.mjs";

const $ = (id) => document.getElementById(id), root = document.documentElement;
const box = $("orm-sheet"), canvas = $("orm-chart"), est = $("orm-est"), save = $("orm-save"), results = $("results");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const RISEN = 200;      // ms: the sheet has all but arrived, so the numbers light up on a panel that stands still

// ---------- the chart ----------
let now = null, stop = () => {};
function view(rep) { return { values: now.values, enteredReps: now.reps, selectedReps: rep, unit: now.unit, scoreText: now.texts[rep - 1] }; }
function tell(rep) {
  now.rep = rep;
  canvas.setAttribute("aria-valuenow", rep);
  canvas.setAttribute("aria-valuetext", `${rep} ${rep === 1 ? "rep" : "reps"}: ${now.texts[rep - 1]} ${now.unit}, ${Math.round(now.values[rep - 1] / now.values[0] * 100)}% of your one-rep max`);
}
function start(still) {      // once per new result
  stop(); tell(1);
  if (still || calm.matches) return drawFrame(canvas, view(1));
  drawFrame(canvas, view(1), 0); est.style.opacity = 0;
  let cancel = () => {}, fade = null;
  const timer = setTimeout(() => {
    cancel = play(canvas, view(1)); est.style.opacity = "";
    fade = est.animate({ opacity: [0, 1] }, { delay: 380, duration: 180, easing: "cubic-bezier(.33333, 0, .66667, 1)", fill: "backwards" });      // that curve is exactly smoothstep
  }, RISEN);
  stop = () => { clearTimeout(timer); cancel(); if (fade) fade.cancel(); est.style.opacity = ""; stop = () => {}; };
}
function choose(rep) {
  rep = Math.max(1, Math.min(12, rep)); stop();
  tell(rep); drawFrame(canvas, view(rep));
}
let press = null;
const at = (e, held) => repAt(e.clientX, e.clientY, canvas.getBoundingClientRect(), held);
canvas.addEventListener("pointerdown", (e) => {
  if (!e.isPrimary || e.button || !now) return;
  const rep = at(e); if (rep === null) return;
  press = { x: e.clientX, y: e.clientY, id: e.pointerId }; canvas.setPointerCapture(e.pointerId);
  if (e.pointerType === "mouse") choose(rep);
});
canvas.addEventListener("pointermove", (e) => {      // sideways it slides along the reps; up and down is the sheet's own scrolling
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

// ---------- the sheet: up from the bottom, and down again (the same moves as the rank tool's) ----------
// An open sheet is a step of its own in the browser's history, so Back closes it and stays in the tool.
let on = false, going = 0, since = 0, pressed = false, then = null, dropping = 0, waiting = null;
const step = () => !!(history.state && history.state.orm);
function drop() { dropping = setTimeout(dropped, 800); history.back(); }
function dropped() { clearTimeout(dropping); dropping = 0; const f = waiting; waiting = null; if (f) f(); }
addEventListener("popstate", () => {
  if (dropping) return void requestAnimationFrame(() => setTimeout(dropped, 0));      // our own step back; the browser puts the page's scroll back right after it
  if (on && !step()) close(); else if (!on && step() && !results.hidden) open(window.OrmResult(), true);      // Back; and Forward again
});
let hushT = 0;
function hush() { document.body.style.pointerEvents = "none"; clearTimeout(hushT); hushT = setTimeout(() => { document.body.style.pointerEvents = ""; }, 350); }      // a second tap on X must not press what was under it
function open(result, still) {      // still: put back as it was, not a new result
  if (dropping) { waiting = () => open(result, still); return; }
  if (going) finish();
  now = result; on = true; box.classList.toggle("orm-still", !!still);
  if (!step()) history.pushState({ orm: 1 }, "");
  $("orm-icon").src = now.icon; $("orm-name").textContent = now.name;
  $("orm-set").textContent = now.set; est.textContent = now.texts[0] + " " + now.unit;
  for (const el of [$("orm-set"), est]) el.style.setProperty("--fit", Math.min(1, 12.3 / el.textContent.length));      // a long one is set smaller, on one line
  if (innerWidth === root.clientWidth) root.classList.add("orm-locked");      // the page behind stays put (a scroll bar that takes room would make it jump)
  label(); box.showModal(); box.firstElementChild.scrollTop = 0; since = performance.now();
  // the font is preloaded: this only waits if a slow connection hasn't brought it yet
  const mine = now; canvas.width = canvas.width;
  Promise.race([document.fonts.load('24px "VT323 Native"'), new Promise((r) => setTimeout(r, 1500))]).then(() => { if (on && now === mine) start(still); });
}
function close(after) {
  if (!on) return;
  on = false; press = null; then = after || now.closed;
  if (step()) drop();
  if (calm.matches) return finish();
  box.classList.add("orm-shutting"); going = setTimeout(finish, 240);
}
function finish() {
  clearTimeout(going); going = 0; stop();
  if (box.open) box.close();
  box.classList.remove("orm-shutting"); box.style.translate = ""; root.classList.remove("orm-locked"); hush();
  const f = then; then = null; if (f) { if (dropping) waiting = f; else f(); }
}
box.addEventListener("cancel", (e) => { if (e.target === box) { e.preventDefault(); close(); } });      // Escape
box.addEventListener("close", (e) => { if (e.target === box && on) { on = false; then = now.closed; if (step()) drop(); finish(); } });      // closed by the browser itself
// the second half of a double tap on Calculate is not a press on what has come up under it
for (const kind of ["pointerdown", "click"]) box.addEventListener(kind, (e) => { if (e.timeStamp - since < 500 && (kind !== "click" || e.detail)) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
box.addEventListener("pointerdown", (e) => { pressed = e.target === box; });
box.addEventListener("click", (e) => { if (e.target === box && pressed || e.target.closest(".orm-x")) close(); });
const top = box.querySelector(".orm-top"); let from = null;      // pull it down by its top to close it
top.addEventListener("pointerdown", (e) => { if (!e.button && !e.target.closest("button")) { from = { y: e.clientY, t: e.timeStamp, by: 0 }; top.setPointerCapture(e.pointerId); } });
top.addEventListener("pointermove", (e) => { if (from) { from.by = Math.max(0, e.clientY - from.y); box.style.translate = "0 " + from.by + "px"; } });
function up(e) {
  if (!from) return;
  const { by, t } = from; from = null;
  if (e.type === "pointerup" && (by > 90 || by > 24 && by / Math.max(1, e.timeStamp - t) > 0.5)) return close();
  box.style.translate = "";
  if (by && !calm.matches) box.animate([{ translate: "0 " + by + "px" }, { translate: "0 0" }], { duration: 220, easing: "cubic-bezier(.22, 1, .36, 1)" });
}
top.addEventListener("pointerup", up); top.addEventListener("pointercancel", up);

// ---------- Save: the page's own save card does it, signed in or not ----------
const card = () => results.querySelector(".bm-save");
const TROUBLE = ["error", "consent", "limit", "stale"];      // the card says what is wrong and offers the way on
let asked = false, submitted = 0;
$("form").addEventListener("submit", () => { submitted = Date.now(); });
function show() { const c = card(); close(() => { if (c) c.scrollIntoView({ block: "center", behavior: calm.matches ? "auto" : "smooth" }); }); }
save.addEventListener("click", function go() {
  if (Date.now() - submitted < 80) return setTimeout(go, 80);      // auth.js makes a fresh card 40 ms after every submit
  const A = window.BMAuth;
  if (!A || !A.saveResult) { if (!A) document.addEventListener("bm:auth-ready", () => { if (on) go(); }, { once: true }); return; }
  const c = card(), button = c && c.querySelector('[data-act="save"]'), st = c && c.dataset.state;
  if (st === "saving" || st === "saved") return;
  asked = true;
  if (button) button.click(); else if (c) show(); else A.saveResult();
});
function label() {
  const c = card(), st = c ? c.dataset.state : "idle", say = { saving: "Saving\u2026", saved: "Saved" }[st] || "Save result";
  if (save.textContent !== say) save.textContent = say;
  save.setAttribute("aria-disabled", String(st === "saving" || st === "saved"));
}
new MutationObserver(() => {
  label(); if (!on || !asked) return;
  const c = card(); if (c && (TROUBLE.includes(c.dataset.state) || c._finish)) { asked = false; return show(); }
  setTimeout(() => { if (on && document.activeElement === document.body) save.focus({ preventScroll: true }); }, 0);      // back from the sign-in sheet
}).observe(results, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-state"] });

window.OrmSheet = { open: (r) => { asked = false; open(r); } };
if (step()) { if (!results.hidden) open(window.OrmResult(), true); else history.replaceState(null, ""); }      // reloaded with the sheet up

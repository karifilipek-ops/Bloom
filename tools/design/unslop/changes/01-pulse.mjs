// VO2 Max: the pulse boxes only take a 15-second count. Type the pulse your watch shows (58) and it is read as 232 beats a minute: 12.1, "Poor".
// The boxes stay as they are. A number too high to be a 15-second count is read as beats per minute, and the box says so.
// (Nobody rests at 30 beats a minute or ends a hard walk at 55, so the two readings never overlap. The first audit's change 01 rests on the same fact.)
const PAGE = "vo2-max-calculator/index.html";
const box = (id, ph, max) => `<input type="number" id="${id}" inputmode="numeric" min="5" max="${max}" placeholder="e.g. ${ph}"><span class="u">beats / 15s</span></div>`;
const open = (id, ph, max) => `<input type="number" id="${id}" inputmode="numeric" min="5" max="${max}" placeholder="e.g. ${ph}" aria-describedby="${id}-h"><span class="u">beats / 15s</span></div>`;
const HINT = `          <div class="hint">Count your pulse for 15 seconds after sitting still for 5 minutes.</div>`, hint = (id, t) => `          <div class="hint" id="${id}-h" aria-live="polite">${t}</div>`;
const EITHER = "Or type the number your watch shows.";
export default {
  id: "01", title: "A pulse it can't misread",
  variants: { only: [
    { file: PAGE, find: box("rhr", 17, 40) + "\n" + HINT, put: open("rhr", 17, 150) + "\n" + hint("rhr", "Count your pulse for 15 seconds after sitting still for 5 minutes. " + EITHER) },
    ...["w1-hr", "st-hr"].map((id) => ({ file: PAGE, find: box(id, 30, 60), put: open(id, 30, 230) + "\n" + hint(id, "Count for 15 seconds. " + EITHER) })),
    { file: PAGE, find: `var rhr = B.num("rhr") * 4, mhr`, put: `var rhr = pulse("rhr"), mhr` },
    { file: PAGE, find: `hr = B.num("w1-hr") * 4;`, put: `hr = pulse("w1-hr");` },
    { file: PAGE, find: `var shr = B.num("st-hr") * 4;`, put: `var shr = pulse("st-hr");` },
    { file: PAGE, find: `r6 = B.num("rhr") * 4;`, put: `r6 = pulse("rhr");` },
    { file: PAGE, find: `      function mins(idM, idS) {`, put: `      // A pulse counted for 15 seconds, or beats per minute off a watch. The two ranges don't overlap, so the number says which it is.
      var COUNT = { rhr: 30, "w1-hr": 55, "st-hr": 55 };
      function pulse(id) { var v = B.num(id); return v <= COUNT[id] ? v * 4 : v; }
      Object.keys(COUNT).forEach(function (id) {
        var el = document.getElementById(id), unit = el.parentNode.querySelector(".u"), hint = document.getElementById(id + "-h"), was = hint.textContent;
        function read() {
          var perMin = B.num(id) > COUNT[id];
          unit.textContent = perMin ? "per minute" : "beats / 15s";
          if (hint.textContent !== (perMin ? "Read as beats per minute." : was)) hint.textContent = perMin ? "Read as beats per minute." : was;
        }
        el.addEventListener("input", read); el.addEventListener("change", read);
        window.addEventListener("pageshow", function () { setTimeout(read, 0); });      // answers kept from an earlier visit
      });
      function mins(idM, idS) {` },
  ] },
};

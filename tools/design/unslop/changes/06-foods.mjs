// Fiber Calculator, the food list: bars compare foods with each other, the title is said twice, and 40 rows (3,300px on a phone) come before everything else.
// Once there is a target, a full bar is the visitor's own day. A: ten foods first, the rest a tap away. B: all 40, as now.
const JS = "assets/js/fiber-foods.js", FJS = "assets/js/fiber.js", CSS = "assets/css/fiber-foods.css", PAGE = "fiber-calculator/index.html";
const day = (title) => [
  { file: PAGE, find: `            <h3 class="fbl-h">40 high-fiber foods</h3>`, put: `            <h3 class="fbl-h">${title}</h3>` },
  { file: FJS, find: `    $("r-target").textContent = g(p.target);\n`, put: `    $("r-target").textContent = g(p.target);\n    window.BM_FIBER_TARGET = p.target;                  // the food list measures its bars against this (fiber-foods.js)\n    document.dispatchEvent(new CustomEvent("fiber:target"));\n` },
  { file: JS, find: `      var max = Math.max.apply(null, ranked.map(function (f) { return Number(f[col]); }));`, put: `      var max = Math.max.apply(null, ranked.map(function (f) { return Number(f[col]); })), day = window.BM_FIBER_TARGET;
      if (day > 0) max = Math.max(day, max);              // after Calculate a full bar is the visitor's own daily target` },
  { file: JS, find: `    list.addEventListener("click", function (e) {\n      var row`, put: `    // Calculate: the bars move from "against the richest food" to "against your day", and a line says so.
    var say = el("p", "fbl-day");
    say.hidden = true;
    list.parentNode.insertBefore(say, list);
    document.addEventListener("fiber:target", function () {
      var day = window.BM_FIBER_TARGET;
      say.textContent = "A full bar is your " + day.toLocaleString("en-US") + "\\u00A0g day";
      say.hidden = false;
      if (!foods.length) return;
      stopGlide();
      var col = METRICS[metric], most = Math.max(day, Math.max.apply(null, foods.map(function (f) { return Number(f[col]); })));
      Array.prototype.forEach.call(list.querySelectorAll(".fbl-row"), function (r) {
        r.querySelector(".fbl-bar").style.setProperty("--w", 100 * Number(foods[+r.getAttribute("data-food")][col]) / most + "%");
      });
    });

    list.addEventListener("click", function (e) {\n      var row` },
  { file: JS, find: `servingText(f.serving_size) + " \\u00B7 " + f.calories + "\\u00A0cal";`, put: `servingText(f.serving_size) + "\\u00A0\\u00B7 " + f.calories + "\\u00A0cal";` },      // the dot never starts a line
  { file: CSS, append: `html body.clean.fiber main .fb-foods .fbl-rank { min-width: 24px; }      /* 10 and up start their names where 1 to 9 do */
/* after Calculate: what a full bar stands for (fiber-foods.js) */
html body.clean.fiber main .fb-foods .fbl-day { margin: 14px 0 4px; font-size: 21px; line-height: 1.1; color: #c5b9ff; }
html body.clean.fiber main .fb-foods .fbl-day[hidden] { display: none; }
@media (prefers-reduced-motion: no-preference) { html body.clean.fiber main .fb-foods .fbl-list:not(.fbl-gliding) .fbl-bar { transition: width .5s cubic-bezier(.22, .72, .2, 1); } }` },
];
export default {
  id: "06", title: "Foods measured against your day",
  variants: {
    A: [...day("Top 10 of 40"),
      // the shorter list is the first audit's change 04, as it was built there
      { file: JS, find: `      list.textContent = "";
      list.appendChild(frag);
    }
`, put: `      list.textContent = "";
      list.appendChild(frag);
      fit();
    }

    // Ten rows first. The rest are in the page (so the glide below works the same) but clipped, and out of reach of Tab.
    var FIRST = 10, all = false, title = box.querySelector(".fbl-h"), more = el("button", "fbl-more");
    more.type = "button";
    list.id = list.id || "fbl-list";
    more.setAttribute("aria-controls", list.id);
    panel.appendChild(more);
    function fit() {
      var rows = list.querySelectorAll(".fbl-row:not(.fbl-ghost)"), cut = rows[FIRST];
      list.classList.toggle("fbl-clip", !all && !!cut);
      Array.prototype.forEach.call(rows, function (r, i) { r.classList.toggle("fbl-past", !all && i >= FIRST); });
      list.style.maxHeight = !all && cut ? cut.getBoundingClientRect().top - list.getBoundingClientRect().top + "px" : "";
      title.textContent = all || !cut ? "All " + rows.length : "Top " + FIRST + " of " + rows.length;
      more.hidden = !cut;
      more.textContent = all ? "Show the top " + FIRST : "Show all " + rows.length;
      more.setAttribute("aria-expanded", String(all));
    }
    more.addEventListener("click", function () {
      all = !all;
      fit();
      var rows = list.querySelectorAll(".fbl-row"), still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (all) { rows[FIRST].focus({ preventScroll: true }); if (!still && rows[0].animate) Array.prototype.slice.call(rows, FIRST, FIRST + 10).forEach(function (r, i) {
        r.animate([{ opacity: 0, transform: "translateY(-10px)" }, { opacity: 1, transform: "none" }], { duration: 260, delay: i * 28, easing: "cubic-bezier(.22,.72,.2,1)", fill: "backwards" }); }); }
      else if (more.getBoundingClientRect().top < 0 || more.getBoundingClientRect().top > window.innerHeight) more.scrollIntoView({ block: "center" });
    });
    window.addEventListener("resize", function () { if (foods.length) fit(); });
` },
      { file: JS, find: `      info.hidden = !open;
      row.setAttribute("aria-expanded", String(open));`, put: `      info.hidden = !open;
      row.setAttribute("aria-expanded", String(open));
      fit();` },
      { file: CSS, append: `/* ten rows first (fiber-foods.js, fit()): the rest are clipped, and the button under the list opens them */
html body.clean.fiber main .fb-foods .fbl-list.fbl-clip { position: relative; overflow: clip; }
html body.clean.fiber main .fb-foods .fbl-list:not(.fbl-gliding) .fbl-past { visibility: hidden; }
html body.clean.fiber main .fb-foods button.fbl-more {
  display: block; width: 100%; min-height: 48px; margin-top: 14px; border-radius: 10px; font-size: 21px; letter-spacing: .06em; text-transform: uppercase;
  background: #fff; color: #1d1b2e; border: 1px solid #c1c5e3; box-shadow: 0 4px 0 #8c80dc;
}
html body.clean.fiber main .fb-foods button.fbl-more[hidden] { display: none; }
html body.clean.fiber main .fb-foods button.fbl-more:active { transform: translateY(3px); box-shadow: 0 1px 0 #8c80dc; }
@media (min-width: 600px) { html body.clean.fiber main .fb-foods button.fbl-more { width: 260px; margin: 18px auto 4px; } }` }],
    B: day("Ranked by fiber"),
  },
};

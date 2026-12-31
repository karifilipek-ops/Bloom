// Fiber Calculator: 40 rows (about 3,300px on a phone) sit between the result and everything after it.
// All 40 rows are still built, ranked and animated exactly as approved; the list is clipped after the tenth until it's opened.
const JS = "assets/js/fiber-foods.js", CSS = "assets/css/fiber-foods.css";
export default {
  id: "04", title: "Ten foods first, all 40 a tap away",
  variants: { only: [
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
      title.textContent = all || !cut ? rows.length + " high-fiber foods" : "Top " + FIRST + " of " + rows.length;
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
  display: block; width: 100%; min-height: 48px; margin-top: 14px; border-radius: 10px; font-size: 21px;
  background: #fff; color: #1d1b2e; border: 1px solid #c1c5e3; box-shadow: 0 4px 0 #8c80dc;
}
html body.clean.fiber main .fb-foods button.fbl-more[hidden] { display: none; }
html body.clean.fiber main .fb-foods button.fbl-more:active { transform: translateY(3px); box-shadow: 0 1px 0 #8c80dc; }
@media (min-width: 600px) { html body.clean.fiber main .fb-foods button.fbl-more { width: 260px; margin: 18px auto 4px; } }` },
  ] },
};

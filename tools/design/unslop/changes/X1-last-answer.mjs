// Exploration. Home remembers: a tool you have used shows the answer it gave you, on its own tile, where the arrow was. Kept in this browser only.
const CALC = "assets/js/calc.js", HOME = "index.html", CSS = "assets/css/day.css", PRIVACY = "privacy/index.html";
export default {
  id: "X1", title: "Home remembers your numbers",
  variants: { only: [
    { file: CALC, find: `    var main = el.querySelector(".big.main") || el, vv = window.visualViewport;`, put: `    var main = el.querySelector(".big.main") || el, vv = window.visualViewport;
    keepAnswer(main);` },
    { file: CALC, find: `  function show(el, stay) {`, put: `  // The home page shows a tool's last answer on its tile (index.html). It stays in this browser. Not Fiber's: that page promises to store nothing.
  function keepAnswer(main) {
    var v = main.querySelector(".v"); if (!v || window.BloomFiber) return;
    var unit = v.querySelector("small"), num = v.querySelector("span"); if (!num) return;
    try { var all = JSON.parse(localStorage.getItem("bloom.last") || "{}"); all[location.pathname] = [num.textContent, unit ? unit.textContent.replace(/^ml.*/, "").replace("g/day", "g").replace("weeks", "wks") : ""]; localStorage.setItem("bloom.last", JSON.stringify(all)); } catch (e) {}
  }

  function show(el, stay) {` },
    { file: HOME, find: `    function pick(el) {`, put: `    // the last answer each tool gave, on its tile (calc.js, keepAnswer): it takes the arrow's place
    try {
      var last = JSON.parse(localStorage.getItem("bloom.last") || "{}");
      tools.forEach(function (el) {
        var a = last[el.getAttribute("href")]; if (!a || !el.classList.contains("tile")) return;
        var b = document.createElement("span"), u = document.createElement("small"), ar = el.querySelector(".ar");
        b.className = "last"; b.textContent = a[0]; u.textContent = a[1]; b.appendChild(u); if (ar) ar.remove();
        el.appendChild(b); el.classList.add("used");
      });
    } catch (e) {}
    function pick(el) {` },
    { file: CSS, append: `/* home: a tool's last answer, on its tile */
.tile .last { position: absolute; top: 11px; left: 12px; font-family: var(--f-type); font-size: 27px; line-height: 1; letter-spacing: 0; white-space: nowrap; color: #6e5eae; }
.tile .last small { margin-left: 3px; font-size: 17px; }
.tile.hot .last { color: var(--accent-ink); }` },
    { file: PRIVACY, find: `        <li><strong>Your analytics choice:</strong>`, put: `        <li><strong>Your last answers:</strong> <code data-inv="last-answers">bloom.last</code>, the last number each calculator gave you, so the home page can show it. It stays in this browser; we don&rsquo;t receive it.</li>
        <li><strong>Your analytics choice:</strong>` },
  ] },
};

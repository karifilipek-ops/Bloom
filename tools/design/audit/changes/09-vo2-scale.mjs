// VO2-Max result: the Poor to Superior scale has 11px labels, five dusty tints and no numbers.
const PAGE = "vo2-max-calculator/index.html";
export default {
  id: "09", title: "A VO2 scale with the numbers on it",
  variants: { only: [
    { file: PAGE, find: `        <div class="meter">
          <div class="meter-track">
            <span style="background:#ffffff"></span><span style="background:#e9e6f3"></span><span style="background:#c9c3e6"></span><span style="background:#b3a9d4"></span><span style="background:#9d91be"></span>
            <i class="meter-pin" id="r-pin"></i>
          </div>
          <div class="meter-labels"><span>Poor</span><span>Fair</span><span>Good</span><span>Excellent</span><span>Superior</span></div>
        </div>`, put: `        <div class="v-scale" id="r-scale">
          <div class="vs-track" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><b id="r-pin">You</b></div>
          <div class="vs-at" id="r-at" aria-hidden="true"></div>
          <div class="vs-names" aria-hidden="true"><span>Poor</span><span>Fair</span><span>Good</span><span>Excellent</span><span>Superior</span></div>
          <p class="vs-next" id="r-next"></p>
        </div>` },
    { file: PAGE, find: `        document.getElementById("r-pin").style.left = ((idx + Math.max(0, Math.min(1, (vo2 - lo) / (hi - lo)))) / 5 * 100) + "%";`, put: `        var at = (idx + Math.max(0, Math.min(1, (vo2 - lo) / (hi - lo)))) / 5;
        document.getElementById("r-pin").style.left = Math.max(5, Math.min(95, at * 100)) + "%";
        Array.prototype.forEach.call(document.querySelectorAll("#r-scale .vs-track i"), function (el, i) { el.style.setProperty("--fill", Math.max(0, Math.min(1, at * 5 - i))); });
        document.getElementById("r-at").innerHTML = [3, 2, 1, 0].map(function (k, i) { return '<span style="left:' + (i + 1) * 20 + '%">' + band[k].toFixed(1) + "</span>"; }).join("");
        document.getElementById("r-next").textContent = idx < 4 ? Math.max(.1, band[3 - idx] - vo2).toFixed(1) + " more to reach " + RATINGS[idx + 1] : "The top level for your age and sex";` },
    { file: "assets/css/day.css", append: `/* VO2 max: where you are between Poor and Superior. The levels fill up to you, with the number each one starts at */
.v-scale { margin: 46px 0 22px; font-family: var(--f-type); color: var(--text); }
.vs-track { position: relative; display: flex; gap: 3px; height: 16px; }
.vs-track i { flex: 1; background: linear-gradient(var(--accent-lip), var(--accent-lip)) no-repeat left / calc(var(--fill, 0) * 100%) 100% #dcdef0; }
.vs-track i:first-child { border-radius: 5px 0 0 5px; } .vs-track i:nth-child(5) { border-radius: 0 5px 5px 0; }
.vs-track b { position: absolute; bottom: calc(100% + 9px); transform: translateX(-50%); padding: 4px 9px 3px; border-radius: 6px; background: #1d1b2e; color: #fff; font-weight: 400; font-size: 20px; line-height: 1; }
.vs-track b::after { content: ""; position: absolute; top: 100%; left: 50%; margin-left: -6px; border: 6px solid transparent; border-top: 7px solid #1d1b2e; border-bottom: 0; }
.vs-at { position: relative; height: 24px; margin-top: 5px; font-size: 19px; line-height: 24px; color: var(--ink-soft); }
.vs-at span { position: absolute; transform: translateX(-50%); }
.vs-names { display: flex; gap: 3px; font-size: 19px; line-height: 1.1; }
.vs-names span { flex: 1 1 0; min-width: 0; text-align: center; white-space: nowrap; }
.vs-next { margin: 12px 0 0; text-align: center; font-size: 22px; line-height: 1.2; }
@media (max-width: 440px) { .vs-names { font-size: 17px; letter-spacing: -.02em; } }
@media (max-width: 374px) { .vs-names { font-size: 15.5px; letter-spacing: -.03em; } .vs-at { font-size: 17px; } }` },
  ] },
};

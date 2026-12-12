// LAYERED HEADINGS TEST (TDEE page only, preview links only; never on bodymath.io). See layer-test.css.
// Pick a version with the bar at the bottom left, or ?layer=a|b|c (?layer=off goes back). Remembered for this tab only.
(function () {
  if (/^(www\.)?bodymath\.io$/.test(location.hostname)) return;
  var KEY = "bm.layerTest", root = document.documentElement;
  var q = new URLSearchParams(location.search).get("layer"), v = null;
  try { if (q) sessionStorage.setItem(KEY, q === "off" ? "" : q); v = sessionStorage.getItem(KEY) || null; } catch (e) { v = q; }
  if (v && !/^[abc]$/.test(v)) v = null;
  if (v) root.setAttribute("data-layer", v);
  var TIPS = { "": "Current look", a: "A: hard shadow", b: "B: split, like krillion.io", c: "C: stacked, extruded" };
  document.addEventListener("DOMContentLoaded", function () {
    var b = document.createElement("div");
    b.className = "lt-bar"; b.setAttribute("role", "group"); b.setAttribute("aria-label", "Heading layers test");
    b.innerHTML = '<span class="lt-l">Layers</span>' + [["", "Now"], ["a", "A"], ["b", "B"], ["c", "C"]].map(function (o) {
      return '<button type="button" data-v="' + o[0] + '" aria-pressed="' + ((v || "") === o[0]) + '" title="' + TIPS[o[0]] + '">' + o[1] + "</button>";
    }).join("");
    b.addEventListener("click", function (e) {
      var x = e.target.closest("button"); if (!x) return;
      try { sessionStorage.setItem(KEY, x.dataset.v); } catch (er) {}
      location.search = x.dataset.v ? "?layer=" + x.dataset.v : "?layer=off";
    });
    document.body.appendChild(b);
  });
})();

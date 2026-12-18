// High Fiber Foods (/fiber-calculator/): the ranked list of 40 foods under the calculator.
// The only data source is /fiber-calculator/foods.csv (preloaded by the page), shipped exactly as supplied:
// food, serving_size, calories, fiber_g, fiber_g_per_100_cal. Values are shown as written, never recalculated.
// "Per serving" (the default) ranks by fiber_g, "Per 100 cal" by fiber_g_per_100_cal, most first; equal values
// keep the CSV order. Bars are value / the largest value. Tapping a row shows its serving details.
// The pure helpers (CSV parsing, ranking, serving text) are exported for tests/fiber.test.js. The list never
// touches the calculator form, stores nothing and makes no other network call.
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else { root.BloomFiberFoods = api; api.mount(); }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var COLUMNS = ["food", "serving_size", "calories", "fiber_g", "fiber_g_per_100_cal"];
  var METRICS = { serving: "fiber_g", cal: "fiber_g_per_100_cal" };

  // RFC 4180 CSV: quoted fields, doubled quotes, commas and line breaks inside quotes, CRLF or LF.
  function parseCSV(text) {
    var rows = [], row = [], field = "", i = 0, q = false, c;
    text = String(text).replace(/^\uFEFF/, "");
    for (; i < text.length; i++) {
      c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
        else field += c;
      } else if (c === '"') q = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(field); rows.push(row); row = []; field = "";
      } else field += c;
    }
    if (field !== "" || row.length) { row.push(field); rows.push(row); }
    return rows.filter(function (r) { return r.length > 1 || r[0] !== ""; });
  }

  // The CSV as food records. The number columns keep their text for display; sorting and bars use Number().
  function readFoods(text) {
    var rows = parseCSV(text), head = (rows.shift() || []).map(function (h) { return h.trim(); });
    var at = COLUMNS.map(function (c) { return head.indexOf(c); });
    if (at.some(function (n) { return n < 0; })) throw new Error("foods.csv is missing a column");
    return rows.map(function (r, order) {
      var f = { order: order };
      COLUMNS.forEach(function (c, k) { f[c] = (r[at[k]] || "").trim(); });
      ["calories", "fiber_g", "fiber_g_per_100_cal"].forEach(function (c) {
        if (!/^\d+(\.\d+)?$/.test(f[c])) throw new Error("foods.csv: bad " + c + " for " + f.food);
      });
      return f;
    });
  }

  // A number as written in the CSV, without trailing zeros: "15.0" -> "15", "9.5" -> "9.5".
  function show(v) { return String(Number(v)); }

  // Most first; equal values keep the CSV order.
  function rank(foods, metric) {
    var col = METRICS[metric] || METRICS.serving;
    return foods.slice().sort(function (a, b) { return Number(b[col]) - Number(a[col]) || a.order - b.order; });
  }

  // Fraction glyphs for display only (the reference's substitutions, first match of each).
  function servingText(s) { return s.replace("1 1/2", "1\u00BD").replace("1/2", "\u00BD").replace("1/4", "\u00BC"); }

  function mount() {
    if (typeof document === "undefined") return;
    var box = document.getElementById("fb-foods");
    if (!box) return;
    var panel = box.querySelector(".fbl"), list = box.querySelector(".fbl-list"), fail = box.querySelector(".fbl-fail");
    var buttons = Array.prototype.slice.call(box.querySelectorAll(".fbl-switch button"));
    var foods = [], metric = "serving";

    function el(tag, cls, text) {
      var e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    }

    function render() {
      var col = METRICS[metric], ranked = rank(foods, metric);
      var max = Math.max.apply(null, ranked.map(function (f) { return Number(f[col]); }));
      buttons.forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-metric") === metric)); });
      var frag = document.createDocumentFragment();
      ranked.forEach(function (f, i) {
        var id = "fbl-info-" + i;
        var row = el("button", "fbl-row");
        row.type = "button";
        row.setAttribute("aria-expanded", "false");
        row.setAttribute("aria-controls", id);

        var name = el("span", "fbl-name"), title = el("span", "fbl-title"), words = el("span");
        title.appendChild(el("span", "fbl-rank", (i + 1) + "."));
        words.appendChild(el("span", "fbl-food", f.food));
        words.appendChild(el("small", null, servingText(f.serving_size) + " \u00B7 " + f.calories + "\u00A0cal"));
        title.appendChild(words);
        name.appendChild(title);
        row.appendChild(name);

        var rail = el("span", "fbl-rail"), bar = el("span", "fbl-bar");
        bar.style.setProperty("--w", (100 * Number(f[col]) / max) + "%");
        rail.appendChild(bar);
        row.appendChild(rail);

        var val = el("span", "fbl-val", show(f[col]));
        val.appendChild(el("span", "fbl-unit", "g"));
        row.appendChild(val);

        var info = el("div", "fbl-details");
        info.id = id;
        info.hidden = true;
        info.appendChild(document.createTextNode(f.serving_size + " \u00B7 " + f.calories + " cal"));
        info.appendChild(document.createElement("br"));
        info.appendChild(document.createTextNode(show(f.fiber_g) + " g per serving \u00B7 " + show(f.fiber_g_per_100_cal) + " g per 100 cal"));

        frag.appendChild(row);
        frag.appendChild(info);
      });
      list.textContent = "";
      list.appendChild(frag);
    }

    list.addEventListener("click", function (e) {
      var row = e.target.closest ? e.target.closest(".fbl-row") : null;
      if (!row || !list.contains(row)) return;
      var info = row.nextElementSibling, open = info.hidden;
      info.hidden = !open;
      row.setAttribute("aria-expanded", String(open));
    });

    buttons.forEach(function (b) {
      b.addEventListener("click", function () {
        var m = b.getAttribute("data-metric");
        if (m === metric) return;
        metric = m;
        render();
        // If the list was scrolled past its top, bring the top (and the switch) back into view.
        var top = panel.getBoundingClientRect().top + window.pageYOffset;
        if (window.pageYOffset > top) window.scrollTo(0, top);
      });
    });

    function showFail() { panel.hidden = true; if (fail) fail.hidden = false; }
    if (!window.fetch) { showFail(); return; }
    fetch("/fiber-calculator/foods.csv")
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); })
      .then(function (text) { foods = readFoods(text); if (!foods.length) throw new Error("empty"); render(); })
      .catch(showFail);
  }

  return { COLUMNS: COLUMNS, METRICS: METRICS, parseCSV: parseCSV, readFoods: readFoods, rank: rank, show: show, servingText: servingText, mount: mount };
});

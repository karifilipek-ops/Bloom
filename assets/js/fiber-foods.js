// Fiber in common foods (/fiber-calculator/): the searchable, sortable table under the calculator.
// Reads the one copy of the food data (/fiber-calculator/foods.json, preloaded by the page) and the sort,
// search and rounding helpers in assets/js/fiber-math.js (window.BloomFiber). It never touches the
// calculator form, stores nothing and makes no other network call.
(function () {
  "use strict";

  var root = document.getElementById("fb-foods");
  if (!root) return;
  var F = window.BloomFiber;
  var COLLAPSED = 7;

  function $(sel) { return root.querySelector(sel); }
  var ctl = $(".fb-foods-ctl"), q = $("#fb-q"), sortSel = $("#fb-sort"), count = $("#fb-count"), status = $("#fb-status");
  var wrap = $(".tbl-wrap"), tbody = $("#fb-rows"), empty = $(".fb-empty"), emptyT = $("#fb-empty-t"), clearQ = $("#fb-clear-q");
  var moreBox = $(".fb-more"), more = $("#fb-more"), src = $(".fb-src"), fail = $(".fb-fail");
  var ths = Array.prototype.slice.call(root.querySelectorAll("thead th[data-sort]"));

  var SORT_NAMES = { fiber: "fiber per serving", density: "fiber per 100 calories", kcal: "calories, low to high", name: "name, A to Z" };
  var SORT_DIR = { fiber: "descending", density: "descending", kcal: "ascending", name: "ascending" };
  var SVG_NS = "http://www.w3.org/2000/svg";

  var foods = [], palette = {}, expanded = false, announceTimer = 0;

  // On phones the rows are laid out as cards (CSS grid). Some browsers drop table semantics when a
  // table's display changes, so the roles are stated explicitly; they match the native ones.
  (function () {
    var t = $("#fb-tbl");
    if (!t) return;
    t.setAttribute("role", "table");
    Array.prototype.forEach.call(t.querySelectorAll("thead, tbody"), function (g) { g.setAttribute("role", "rowgroup"); });
    Array.prototype.forEach.call(t.querySelectorAll("thead tr"), function (r) { r.setAttribute("role", "row"); });
    ths.forEach(function (th) { th.setAttribute("role", "columnheader"); });
  })();

  function showFail() {
    [ctl, count, wrap, empty, moreBox, src].forEach(function (el) { if (el) el.hidden = true; });
    if (fail) fail.hidden = false;
  }

  if (!F || typeof F.sortFoods !== "function" || !window.fetch) { showFail(); return; }

  // Whole calories with a thousands comma (calc.js's Bloom.fmt when it's there).
  function fmtKcal(n) { return window.Bloom && window.Bloom.fmt ? window.Bloom.fmt(n) : Math.round(n).toLocaleString("en-US"); }

  // A 12x12 pixel icon as crisp SVG: one <rect> per horizontal run of one colour; "." is transparent.
  function iconSvg(rows) {
    var svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 12 12");
    svg.setAttribute("width", "36");
    svg.setAttribute("height", "36");
    svg.setAttribute("shape-rendering", "crispEdges");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    svg.setAttribute("class", "fb-ico");
    (rows || []).forEach(function (row, y) {
      var x = 0;
      while (x < row.length) {
        var ch = row.charAt(x), end = x + 1;
        while (end < row.length && row.charAt(end) === ch) end++;
        if (ch !== "." && palette[ch]) {
          var r = document.createElementNS(SVG_NS, "rect");
          r.setAttribute("x", x); r.setAttribute("y", y);
          r.setAttribute("width", end - x); r.setAttribute("height", 1);
          r.setAttribute("fill", palette[ch]);
          svg.appendChild(r);
        }
        x = end;
      }
    });
    return svg;
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  // A number cell: a small label for phones (hidden from screen readers, which get the column header) and the value.
  function numCell(label, value) {
    var td = el("td", "fb-n");
    td.setAttribute("role", "cell");
    var k = el("span", "fb-k", label);
    k.setAttribute("aria-hidden", "true");
    td.appendChild(k);
    td.appendChild(el("span", "fb-v", value));
    return td;
  }

  function serving(f) { return f.preparation ? f.serving + ", " + f.preparation : f.serving; }

  function row(f) {
    var tr = document.createElement("tr");
    tr.setAttribute("role", "row");
    tr.setAttribute("data-id", f.id);
    var th = el("th", "fb-food");
    th.setAttribute("scope", "row");
    th.setAttribute("role", "rowheader");
    var cell = el("div", "fb-cell");
    cell.appendChild(iconSvg(f.icon));
    var name = el("span", "fb-name", f.name);
    name.appendChild(el("small", "lvl-sub", serving(f)));
    cell.appendChild(name);
    th.appendChild(cell);
    tr.appendChild(th);
    tr.appendChild(numCell("Calories", fmtKcal(f.kcal) + " cal"));
    tr.appendChild(numCell("Fiber", F.fmtGrams(f.fiberG) + " g"));
    tr.appendChild(numCell("Per 100 cal", F.fmtDensity(f) + " g"));
    return tr;
  }

  function quote(s) { return "\u201c" + s + "\u201d"; }

  function render(announce) {
    var key = sortSel.value in SORT_DIR ? sortSel.value : "fiber";
    var query = q.value.trim();
    var list = F.sortFoods(F.filterFoods(foods, query), key);
    var total = foods.length;
    var searching = query !== "";
    var shown = searching || expanded ? list : list.slice(0, COLLAPSED);

    var frag = document.createDocumentFragment();
    shown.forEach(function (f) { frag.appendChild(row(f)); });
    tbody.textContent = "";
    tbody.appendChild(frag);

    ths.forEach(function (th) {
      if (th.getAttribute("data-sort") === key) th.setAttribute("aria-sort", SORT_DIR[key]);
      else th.removeAttribute("aria-sort");
    });

    var none = searching && !list.length;
    wrap.hidden = none;
    empty.hidden = !none;
    if (none) emptyT.textContent = "No foods match " + quote(query) + ".";

    moreBox.hidden = searching || total <= COLLAPSED;
    more.setAttribute("aria-expanded", expanded ? "true" : "false");
    more.textContent = expanded ? "Show fewer" : "Show all " + total;

    var line;
    if (none) line = "No foods match " + quote(query) + ".";
    else if (searching) line = list.length === 1 ? "1 food matches " + quote(query) + "." : list.length + " foods match " + quote(query) + ".";
    else if (shown.length === total) line = "Showing all " + total + " foods.";
    else line = "Showing " + shown.length + " of " + total + " foods.";
    count.textContent = line;
    count.hidden = none;   // the empty state says it already

    if (announce) {
      var said = announce === "sort" ? "Sorted by " + SORT_NAMES[key] + ". " + line : line;
      clearTimeout(announceTimer);
      // Typing: wait for a pause so each keystroke doesn't interrupt the last announcement.
      announceTimer = setTimeout(function () { status.textContent = said; }, announce === "search" ? 600 : 50);
    }
  }

  function wire() {
    q.addEventListener("input", function () { render("search"); });
    q.addEventListener("keydown", function (e) { if (e.key === "Enter") e.preventDefault(); });
    sortSel.addEventListener("change", function () { render("sort"); });
    more.addEventListener("click", function () {
      // Show all: the new rows appear where the list ended (row 8 straight under row 7) and the button moves down.
      // Show fewer: rows above the button disappear, so scroll by however far it moved to keep it under the
      // finger or pointer instead of leaving the reader far below the table.
      var before = more.getBoundingClientRect().top;
      expanded = !expanded;
      render("toggle");
      var after = more.getBoundingClientRect().top;
      if (!expanded && after !== before) window.scrollBy(0, after - before);
    });
    clearQ.addEventListener("click", function () {
      q.value = "";
      render("search");
      q.focus();
    });
  }

  fetch("/fiber-calculator/foods.json")
    .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then(function (data) {
      if (!data || !Array.isArray(data.foods) || !data.foods.length) throw new Error("No foods");
      foods = data.foods;
      palette = data.iconPalette || {};
      more.textContent = "Show all " + foods.length;
      ctl.hidden = false; count.hidden = false; wrap.hidden = false; src.hidden = false;
      wire();
      render(false);
    })
    .catch(function () { showFail(); });
})();

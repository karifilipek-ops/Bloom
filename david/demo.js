// Header + footer for the David pitch demos (/calorie-calculator/ and /david/protein-per-calorie/).
// Concept demos only: noindex, unlinked from the rest of the site, never merged into main.
(function () {
  var PAGES = [
    ["/calorie-calculator/", "Calories"],
    ["/david/protein-per-calorie/", "Protein per calorie"]
  ];
  var here = location.pathname.replace(/index\.html$/, "");
  if (here.slice(-1) !== "/") here += "/";

  var header = document.createElement("header");
  header.className = "site-header";
  header.innerHTML =
    '<div class="bar"><span class="logo">David</span>' +
    '<nav class="demo-nav" aria-label="Demo pages">' +
    PAGES.map(function (p) {
      return '<a href="' + p[0] + '"' + (p[0] === here ? ' aria-current="page"' : "") + ">" + p[1] + "</a>";
    }).join("") +
    "</nav></div>";
  document.body.insertBefore(header, document.body.firstChild);

  var footer = document.createElement("footer");
  footer.className = "site-footer demo-footer";
  footer.innerHTML = '<p class="demo-line">Concept demo built by Tony for David. Not a live David page.</p>';
  document.body.appendChild(footer);
})();

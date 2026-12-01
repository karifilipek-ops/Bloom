// FAQPage structured data for search engines, built from the FAQ that's actually on the page
// (section.faq > details: summary = question, .body = answer), so it can never drift from the visible text.
(function () {
  var items = Array.prototype.slice.call(document.querySelectorAll("section.faq > details"));
  var qa = items.map(function (d) {
    var q = d.querySelector("summary"), a = d.querySelector(".body");
    if (!q || !a) return null;
    var text = a.innerText || a.textContent || "";
    return {
      "@type": "Question",
      name: q.textContent.trim(),
      acceptedAnswer: { "@type": "Answer", text: text.replace(/\s+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim() }
    };
  }).filter(Boolean);
  if (!qa.length) return;
  var s = document.createElement("script");
  s.type = "application/ld+json";
  s.textContent = JSON.stringify({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: qa });
  document.head.appendChild(s);
})();

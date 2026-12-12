// TYPOGRAPHY TEST (TDEE page only, preview links only; never on bodymath.io). Compares three ways of setting the
// pixel type against the current look, without changing colours or layout. Pick one with the switcher at the
// bottom left, or ?type=a|b|c (?type=off goes back). Remembered for this tab only.
//   A  Rendering:  grayscale antialiasing (like krillion.io) and no faux bold. Sizes and spacing unchanged.
//   B  Spacing:    A + VT323 drawn 14% smaller (as on krillion.io: about 0.7 screen px per font pixel instead of
//                  0.84), +0.06em letter-spacing where it's 0 now, and 1.45 line height on wrapped text.
//   C  One font:   B + Jersey 10 replaced by VT323 (Krillion uses VT323 for everything), headings with a soft glow
//                  in the existing lavender. No CRT overlay.
// Nothing is saved and nothing else on the site loads this file.
(function () {
  if (/^(www\.)?bodymath\.io$/.test(location.hostname)) return;
  var KEY = "bm.typeTest", VT = "/assets/fonts/vt323-400.woff2";
  var q = new URLSearchParams(location.search).get("type"), v = null;
  try { if (q) sessionStorage.setItem(KEY, q === "off" ? "" : q); v = sessionStorage.getItem(KEY) || null; } catch (e) { v = q; }
  if (v && !/^[abc]$/.test(v)) v = null;
  var root = document.documentElement;

  // fonts for B and C: the same VT323 file, drawn smaller (later @font-face rules with the same name win), a copy
  // at its normal size for the header (left as it is), and for C "Jersey 10" mapped onto VT323 at a matching size
  var style = document.createElement("style"); style.id = "type-test-fonts";
  function fonts() {
    var css = "";
    if (v === "b" || v === "c") {
      css += "@font-face{font-family:'VT323';font-style:normal;font-weight:400;font-display:block;src:url(" + VT + ") format('woff2');size-adjust:86%}" +
        "@font-face{font-family:'BM VT323 Native';font-style:normal;font-weight:400;font-display:block;src:url(" + VT + ") format('woff2')}";
    }
    if (v === "c") css += "@font-face{font-family:'Jersey 10';font-style:normal;font-weight:400;font-display:block;src:url(" + VT + ") format('woff2');size-adjust:96%}";
    style.textContent = css;
  }
  function apply() {
    if (v) root.setAttribute("data-type", v); else root.removeAttribute("data-type");
    fonts();
  }
  apply();
  document.head.appendChild(style);

  // B and C: mark VT323 text that has no letter-spacing now, and wrapped text whose line height is tight
  function mark() {
    if (!v || v === "a") return;
    var els = document.querySelectorAll("main *, .site-footer *");
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (!el.firstChild || ![].some.call(el.childNodes, function (n) { return n.nodeType === 3 && n.nodeValue.trim(); })) continue;
      var c = getComputedStyle(el), fam = c.fontFamily;
      if (!/VT323|Jersey 10/.test(fam.split(",")[0])) continue;
      if (c.letterSpacing === "normal" || c.letterSpacing === "0px") el.setAttribute("data-tt-ls", "");
      var lh = parseFloat(c.lineHeight), fs = parseFloat(c.fontSize);
      if (c.display !== "inline" && lh && fs && lh / fs < 1.4 && el.getBoundingClientRect().height > lh * 1.6) el.setAttribute("data-tt-para", "");
    }
  }
  var t = null;
  function remark() { clearTimeout(t); t = setTimeout(mark, 60); }

  // the switcher
  function bar() {
    var b = document.createElement("div");
    b.className = "tt-bar"; b.setAttribute("role", "group"); b.setAttribute("aria-label", "Typography test");
    b.innerHTML = '<span class="tt-l">Type test</span>' + [["", "Now"], ["a", "A"], ["b", "B"], ["c", "C"]].map(function (o) {
      return '<button type="button" data-v="' + o[0] + '" aria-pressed="' + ((v || "") === o[0]) + '" title="' +
        ({ "": "Current look", a: "A: antialiased, no faux bold", b: "B: A + Krillion-like size, spacing and line height", c: "C: B + VT323 for everything, soft heading glow" })[o[0]] + '">' + o[1] + "</button>";
    }).join("");
    b.addEventListener("click", function (e) {
      var x = e.target.closest("button"); if (!x) return;
      try { sessionStorage.setItem(KEY, x.dataset.v); } catch (er) {}
      location.search = x.dataset.v ? "?type=" + x.dataset.v : "?type=off";
    });
    document.body.appendChild(b);
  }
  document.addEventListener("DOMContentLoaded", function () {
    bar();
    if (v && v !== "a") {
      (document.fonts ? document.fonts.ready : Promise.resolve()).then(function () { mark(); new MutationObserver(remark).observe(document.querySelector("main") || document.body, { childList: true, subtree: true, characterData: true }); });
    }
  });
})();

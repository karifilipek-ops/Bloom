// Small helpers shared by every calculator page.
window.Bloom = (function () {
  var LB_PER_KG = 2.20462;

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function num(id) {
    var el = document.getElementById(id);
    if (!el) return NaN;
    var v = parseFloat(el.value);
    return isFinite(v) ? v : NaN;
  }

  function fmt(n, dp) {
    if (!isFinite(n)) return "–";
    return n.toLocaleString("en-US", { minimumFractionDigits: dp || 0, maximumFractionDigits: dp || 0 });
  }

  function store(key, val) {
    try {
      if (val === undefined) return localStorage.getItem("bloom." + key);
      localStorage.setItem("bloom." + key, val);
    } catch (e) { return null; }
  }

  // Segmented button groups: <div class="seg" data-name="sex"><button data-value="m">…
  // Returns getter; calls onChange(value) on click.
  function seg(name, onChange) {
    var group = document.querySelector('.seg[data-name="' + name + '"]');
    var buttons = $$("button", group);
    var remembered = group.hasAttribute("data-remember") ? store("seg." + name) : null;
    function set(v) {
      buttons.forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.value === v ? "true" : "false"); });
      group.dataset.value = v;
      if (group.hasAttribute("data-remember")) store("seg." + name, v);
      if (onChange) onChange(v);
    }
    buttons.forEach(function (b) {
      b.type = "button";
      b.addEventListener("click", function () { set(b.dataset.value); });
    });
    var initial = remembered && buttons.some(function (b) { return b.dataset.value === remembered; })
      ? remembered
      : (buttons.filter(function (b) { return b.getAttribute("aria-pressed") === "true"; })[0] || buttons[0]).dataset.value;
    set(initial);
    return function () { return group.dataset.value; };
  }

  // Toggle visibility of [data-unit="imperial|metric"] blocks and unit labels.
  function unitSystem(onChange) {
    return seg("units", function (v) {
      $$("[data-unit]").forEach(function (el) { el.hidden = el.dataset.unit !== v; });
      $$("[data-wu]").forEach(function (el) { el.textContent = v === "metric" ? "kg" : "lb"; });
      // "e.g." placeholders that follow the units: data-eg-lb="175" data-eg-kg="80"
      $$("[data-eg-lb]").forEach(function (el) { el.placeholder = "e.g. " + (v === "metric" ? el.dataset.egKg : el.dataset.egLb); });
      if (onChange) onChange(v);
    });
  }

  // Read weight in kg from #<id> (value entered in lb or kg depending on units)
  function weightKg(id, units) {
    var w = num(id);
    return units === "metric" ? w : w / LB_PER_KG;
  }

  // Height in cm from #height-ft/#height-in or #height-cm
  function heightCm(units) {
    if (units === "metric") return num("height-cm");
    var ft = num("height-ft"), inch = num("height-in");
    if (!isFinite(ft)) return NaN;
    return (ft * 12 + (isFinite(inch) ? inch : 0)) * 2.54;
  }

  // Result numbers count up to their value instead of appearing: every number in the matched
  // elements eases from where it was (or from 0) to what the calculator just wrote, keeping its
  // format (commas, decimals, units and surrounding words). Runs whenever results are shown.
  var COUNT_SEL = ".v, .tl-v, .note, .gauge-pin, .gauge-tick, .legend strong, .stack > div, .tbl tbody td:not(:first-child)";
  var NUM_RE = /\d[\d,]*(?:\.\d+)?/g, countAnim = null;
  function countUp(root) {
    if (countAnim) countAnim.finish();
    if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var jobs = [];
    $$(COUNT_SEL, root).forEach(function (el) {
      if (el.closest(".goal")) return; // the TDEE goal picker animates itself
      var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), node, i = 0;
      var prev = el.__counted || {};
      el.__counted = {};
      while ((node = walker.nextNode())) {
        var text = node.nodeValue, nums = text.match(NUM_RE);
        if (!nums) continue;
        var tpl = text.replace(NUM_RE, "#"), key = i++;
        var to = nums.map(function (n) {
          return { v: parseFloat(n.replace(/,/g, "")), dec: (n.split(".")[1] || "").length, comma: n.indexOf(",") > -1 };
        });
        var p = prev[key], from = p && p.tpl === tpl ? p.vals : to.map(function () { return 0; });
        el.__counted[key] = { tpl: tpl, vals: to.map(function (n) { return n.v; }) };
        jobs.push({ node: node, tpl: tpl, to: to, from: from, text: text });
      }
    });
    if (!jobs.length) return;
    // Recalculating with the same inputs: nothing would move, so count up from zero again.
    var same = jobs.every(function (j) { return j.from.every(function (v, n) { return v === j.to[n].v; }); });
    if (same) jobs.forEach(function (j) { j.from = j.to.map(function () { return 0; }); });
    function paint(k) {
      jobs.forEach(function (j) {
        var n = 0;
        j.node.nodeValue = k >= 1 ? j.text : j.tpl.replace(/#/g, function () {
          var t = j.to[n], v = j.from[n] + (t.v - j.from[n]) * k; n++;
          return t.comma ? v.toLocaleString("en-US", { minimumFractionDigits: t.dec, maximumFractionDigits: t.dec }) : v.toFixed(t.dec);
        });
      });
    }
    var t0 = null, raf, DUR = 900;
    function step(now) {
      if (t0 == null) t0 = now;
      var k = Math.min(1, (now - t0) / DUR);
      paint(1 - Math.pow(1 - k, 3));
      if (k < 1) raf = requestAnimationFrame(step); else countAnim = null;
    }
    paint(0);
    raf = requestAnimationFrame(step);
    countAnim = { finish: function () { cancelAnimationFrame(raf); paint(1); countAnim = null; } };
  }

  // "What's this?" buttons: <button class="info" aria-controls="id"> opens the .info-pop with that id.
  // One open at a time; clicking elsewhere or pressing Escape closes it.
  function closeInfo(except) {
    $$(".info[aria-expanded='true']").forEach(function (b) {
      if (b === except) return;
      b.setAttribute("aria-expanded", "false");
      document.getElementById(b.getAttribute("aria-controls")).hidden = true;
    });
  }
  document.addEventListener("click", function (e) {
    var btn = e.target.closest ? e.target.closest(".info") : null;
    if (btn) {
      e.preventDefault();
      var open = btn.getAttribute("aria-expanded") !== "true";
      closeInfo(btn);
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      document.getElementById(btn.getAttribute("aria-controls")).hidden = !open;
    } else closeInfo(); // a tap anywhere else, including on the explanation, closes it
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeInfo(); });

  // Result numbers in Chakra Petch (day.css, .rnum): only the digits of the primary result (main card, daily target)
  // and of the secondary stat cards are wrapped; units and words around them ("cal", "lbs", "th") stay VT323.
  // Calculators keep writing plain text, so a watcher re-wraps whenever a value is rewritten (also mid-animation).
  var NUM_SCOPE = ".results .big.main .v, .goal-target .v, .results .stats .stat .v";
  var RUN_RE = /\d[\d,]*(?:\.\d+)?(?:\s*[\u2013-]\s*\d[\d,]*(?:\.\d+)?)?/g;
  function markNums(v) {
    var w = document.createTreeWalker(v, NodeFilter.SHOW_TEXT), list = [], n;
    while ((n = w.nextNode())) if (/\d/.test(n.nodeValue) && !(n.parentNode.closest && n.parentNode.closest(".rnum, small"))) list.push(n);
    list.forEach(function (node) {
      var text = node.nodeValue, frag = document.createDocumentFragment(), last = 0;
      text.replace(RUN_RE, function (m, at) {
        if (at > last) frag.appendChild(document.createTextNode(text.slice(last, at)));
        var sp = document.createElement("span"); sp.className = "rnum"; sp.textContent = m; frag.appendChild(sp);
        last = at + m.length; return m;
      });
      if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
      node.parentNode.replaceChild(frag, node);
    });
  }
  function markAll(root) { $$(NUM_SCOPE, root || document).forEach(markNums); }
  if (window.MutationObserver) {
    var numWatch = new MutationObserver(function (recs) {
      recs.forEach(function (r) {
        var t = r.target.nodeType === 3 ? r.target.parentNode : r.target, v = t && t.closest ? t.closest(NUM_SCOPE) : null;
        if (v) markNums(v);
      });
    });
    document.addEventListener("DOMContentLoaded", function () {
      markAll(document);
      numWatch.observe(document.body, { childList: true, characterData: true, subtree: true });
    });
  }

  function show(el) {
    el.hidden = false;
    markAll(el);
    countUp(el);
    if (el.getBoundingClientRect().top > window.innerHeight * 0.75) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  // An error message. Given the id of the field it's about, that field is outlined red and the message sits
  // right under the Calculate button (where you are when you tap it); otherwise it goes above the button as before.
  function error(form, msg, fieldId) {
    $$(".field-invalid", form).forEach(function (f) { f.classList.remove("field-invalid"); });
    $$(".form-error", form).forEach(function (b) { b.hidden = true; });
    if (!msg) return true;
    var input = fieldId && document.getElementById(fieldId), field = input && input.closest(".field");
    var actions = $(".actions", form);
    var box = field ? $(".form-error.at-button", form) : $(".form-error:not(.at-button)", form);
    if (!box) {
      box = document.createElement("p");
      box.className = field ? "form-error at-button" : "form-error callout";
      box.setAttribute("role", "alert");
      actions.insertAdjacentElement(field ? "afterend" : "beforebegin", box);
    }
    box.textContent = msg;
    box.hidden = false;
    if (field) {
      field.classList.add("field-invalid");
      var clear = function () { field.classList.remove("field-invalid"); box.hidden = true; input.removeEventListener("input", clear); };
      input.addEventListener("input", clear);
    }
    return false;
  }


  // Body fat slider (#bf, #bf-out) + illustrated visual guide (#bf-cards). Call render(sex) when sex changes.
  var BF_LEVELS = {
    m: [[4, "3–4%"], [6, "5–7%"], [10, "8–12%"], [15, "13–17%"], [20, "18–23%"], [26, "24–29%"], [32, "30–34%"], [37, "35–39%"], [42, "40%+"]],
    f: [[12, "10–13%"], [16, "14–17%"], [20, "18–23%"], [26, "24–28%"], [31, "29–33%"], [35, "34–37%"], [40, "38–42%"], [46, "43–49%"], [52, "50%+"]]
  };

  function bodyFat() {
    var bf = document.getElementById("bf"), bfOut = document.getElementById("bf-out");
    function renderGuide(s) {
      var wrap = document.getElementById("bf-cards");
      wrap.innerHTML = BF_LEVELS[s].map(function (g) {
        // illustrations live in assets/img/bodyfat/<m|f>-<value>.webp
        var art = '<img src="/assets/img/bodyfat/' + s + "-" + g[0] + '.webp" alt="" width="360" height="360" loading="lazy">';
        return '<button type="button" class="bf-card photo round" data-val="' + g[0] + '" aria-label="' + g[1] + ' body fat">' +
          art + '<span class="r">' + g[1] + "</span></button>";
      }).join("");
      $$(".bf-card", wrap).forEach(function (c) {
        c.addEventListener("click", function () { bf.value = c.dataset.val; bfOut.textContent = bf.value; markGuide(); });
      });
      markGuide();
    }
    function markGuide() {
      var v = parseFloat(bf.value), cards = $$(".bf-card"), best = null, d = 1e9;
      cards.forEach(function (c) { var dd = Math.abs(c.dataset.val - v); if (dd < d) { d = dd; best = c; } });
      cards.forEach(function (c) { c.setAttribute("aria-pressed", c === best ? "true" : "false"); });
    }
    bf.addEventListener("input", function () { bfOut.textContent = bf.value; markGuide(); });
    return { render: renderGuide, value: function () { return parseFloat(bf.value); } };
  }

  return {
    bodyFat: bodyFat, LB_PER_KG: LB_PER_KG, $: $, $$: $$, num: num, fmt: fmt, seg: seg,
    unitSystem: unitSystem, weightKg: weightKg, heightCm: heightCm, show: show, error: error, store: store,
    finishCount: function () { if (countAnim) countAnim.finish(); }   // jump result numbers to their final values (used by Save)
  };
})();

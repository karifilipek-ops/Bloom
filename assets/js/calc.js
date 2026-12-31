// Small helpers shared by every calculator page.
window.Bloom = (function () {
  var LB_PER_KG = 2.20462, KM_PER_MI = 1.60934;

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

  var refilling = false;      // true while the answers are being put back (see "Coming back to a calculator"): nothing animates or scrolls

  // Workout-hour tiles: Tiny's build progression, or Kiki's when Female is picked. Each tile image carries
  // Kiki's file and size in data-f / data-fw / data-fh; Tiny's are read from the markup the first time.
  // Swapping Tiny and Kiki: each figure sinks into its tile's floor and the other rises out of it, left to
  // right. Exit 140ms, entrance 280ms (exits faster than entrances). Instant on page load and with reduced motion.
  function buildFigures(sex) {
    var f = sex === "f";
    var still = refilling || !Element.prototype.animate || (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
    $$(".hr-tiles img[data-f]").forEach(function (img, i) {
      var d = img.dataset;
      if (!d.m) {
        d.m = img.getAttribute("src"); d.mw = img.style.getPropertyValue("--w"); d.mh = img.style.getPropertyValue("--h");
        new Image().src = d.f;                                  // load Kiki now, so switching shows her at once
        still = true;                                           // first call: the page is just setting up
      }
      var src = f ? d.f : d.m, gen = img._bmGen = (img._bmGen || 0) + 1;
      var busy = img.getAnimations ? img.getAnimations() : [];
      busy.forEach(function (a) { a.cancel(); });
      if (img.getAttribute("src") === src) return;
      function swap() {
        img.src = src;
        img.style.setProperty("--w", f ? d.fw : d.mw);
        img.style.setProperty("--h", f ? d.fh : d.mh);
      }
      if (still) { swap(); return; }
      var sunk = { transform: "translateY(100%)" },   // below the floor; the .hr-fig frame around the image clips it there
          up = { transform: "translateY(0)" };
      var out = img.animate([up, sunk], { duration: 140, delay: i * 40, easing: "cubic-bezier(.5, 0, .75, 0)", fill: "forwards" });
      out.onfinish = function () {
        if (img._bmGen !== gen) return;
        swap();
        var rise = function () {
          if (img._bmGen !== gen) return;
          img.animate([sunk, up], { duration: 280, easing: "cubic-bezier(.22, 1, .36, 1)" });
          out.cancel();
        };
        img.decode ? img.decode().then(rise, rise) : rise();
      };
    });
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
      if (name === "sex") buildFigures(v);
      if (group.hasAttribute("data-remember")) store("seg." + name, v);
      if (onChange) onChange(v);
    }
    buttons.forEach(function (b) {
      b.type = "button";
      b.addEventListener("click", function () { set(b.dataset.value); });
    });
    var initial = remembered && buttons.some(function (b) { return b.dataset.value === remembered; })
      ? remembered
      : (buttons.filter(function (b) { return b.getAttribute("aria-pressed") === "true"; })[0] || (group.hasAttribute("data-unset") ? { dataset: { value: "" } } : buttons[0])).dataset.value;      // data-unset: nothing is picked until they pick it
    set(initial);
    return function () { return group.dataset.value; };
  }

  // Switching units rewrites what's already typed, so 180 lb becomes 81.6 kg and not 180 kg. Each box remembers what it
  // said before: switching straight back gives exactly that again (180, not 179.9), and once it's edited the edit wins.
  function swapText(el, make) {
    var v = el.value.trim(), was = el._bmWas, n = parseFloat(v);
    if (!isFinite(n)) return;
    var next = was && was.now === v ? was.then : make(n);
    el._bmWas = { now: next, then: v };
    el.value = next;
  }
  function round(n, dp) { return String(+n.toFixed(dp)); }
  function convert(el, factor, dp) { if (el) swapText(el, function (n) { return round(n * factor, dp); }); }
  function convertAll(sel, factor, dp) {               // every box whose unit label matches, unless the page converts it itself
    $$(sel).forEach(function (u) { var box = u.closest(".unit-wrap"); if (box) convert($("input:not([data-own-units])", box), factor, dp); });
  }
  var heightWas = null;                                // feet and inches share one box in metric, so they're kept as a pair
  function convertHeight(metric) {
    var ft = document.getElementById("height-ft"), inch = document.getElementById("height-in"), cm = document.getElementById("height-cm");
    if (!ft || !inch || !cm) return;
    var now = metric ? ft.value + "|" + inch.value : cm.value, back = heightWas && heightWas.now === now ? heightWas.then : null, h = heightCm(metric ? "imperial" : "metric");
    if (metric) cm.value = back !== null ? back : isFinite(h) ? round(h, 1) : "";
    else {
      var total = Math.round(h / 2.54 * 10) / 10, f = Math.floor(total / 12), pair = back !== null ? back.split("|") : isFinite(h) ? [String(f), round(total - f * 12, 1)] : ["", ""];
      ft.value = pair[0]; inch.value = pair[1];
    }
    heightWas = { now: metric ? cm.value : ft.value + "|" + inch.value, then: now };
  }

  // Toggle visibility of [data-unit="imperial|metric"] blocks and unit labels, and convert the numbers already typed.
  function unitSystem(onChange) {
    var shown = null;
    return seg("units", function (v) {
      if (shown && shown !== v) {
        var m = v === "metric";
        convertAll("[data-wu]", m ? 1 / LB_PER_KG : LB_PER_KG, 1);   // weights
        convertAll("[data-lu]", m ? 2.54 : 1 / 2.54, 2);              // wrist and ankle
        convertAll("[data-du]", m ? KM_PER_MI : 1 / KM_PER_MI, 2);    // distances
        convertHeight(m);
      }
      shown = v;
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
  function countUp(root, when) {      // when(go): holds the numbers at their start until go() is called
    if (countAnim) countAnim.finish();
    if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var jobs = [];
    $$(COUNT_SEL, root).forEach(function (el) {
      if (el.closest(".goal, [data-still]")) return; // the TDEE goal picker animates itself; a table of fixed reps and shares stays still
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
    var at = 0;
    function paint(k) {
      at = k;
      jobs.forEach(function (j) {
        var n = 0;
        j.node.nodeValue = k >= 1 ? j.text : j.tpl.replace(/#/g, function () {
          var t = j.to[n], v = j.from[n] + (t.v - j.from[n]) * k; n++;
          return t.comma ? v.toLocaleString("en-US", { minimumFractionDigits: t.dec, maximumFractionDigits: t.dec }) : v.toFixed(t.dec);
        });
      });
    }
    var t0 = null, raf, DUR = when ? 750 : 900, over = false;
    function step(now) {
      if (t0 == null) t0 = now;
      var k = Math.min(1, (now - t0) / DUR);
      paint(1 - Math.pow(1 - k, 3));
      if (k < 1) raf = requestAnimationFrame(step); else countAnim = null;
    }
    paint(0);
    countAnim = { finish: function () { over = true; cancelAnimationFrame(raf); paint(1); countAnim = null; },
      // reads the finished numbers without ending the count: they are in place only while `read` runs, never on screen
      peek: function (read) { var k = at; paint(1); try { return read(); } finally { paint(k); } } };
    function go() { if (!over) raf = requestAnimationFrame(step); }
    if (when) when(go); else go();
  }
  // The page glides to the result first, and its numbers start as the headline card comes into the upper half of the screen (or the
  // page has stopped, wherever that is): counting while it was still on its way, most of it was over before anyone could look.
  function landed(card) {
    return function (then) {
      var last = null, same = 0, began = performance.now();
      (function look() {
        requestAnimationFrame(function () {
          var top = card.getBoundingClientRect().top;
          same = top === last ? same + 1 : 0; last = top;
          if (top < window.innerHeight * 0.45 || same > 5 || performance.now() - began > 900) then(); else look();
        });
      })();
    };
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
      var note = document.getElementById(btn.getAttribute("aria-controls")), at = btn.getBoundingClientRect();
      note.hidden = !open;
      if (open) note.style.setProperty("--from", Math.round(at.left + at.width / 2 - note.getBoundingClientRect().left) + "px");
    } else closeInfo(); // a tap anywhere else, including on the explanation, closes it
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeInfo(); });

  // An answer, a guide or a breakdown opens up under its heading and folds away again, pushing the page along with it: at
  // the unhurried pace Tony picked (30 Dec 2026). Where Do You Rank and the Supplement Research Index answer their own headings first, so they are skipped.
  // A second tap part-way turns it round from where it is.
  document.addEventListener("click", function (e) {
    var s = e.target.closest ? e.target.closest("main details > summary") : null, d = s && s.parentNode;
    if (!s || e.defaultPrevented || !d.animate || (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches)) return;
    e.preventDefault();
    var open = !d.open || d.classList.contains("bm-folding"), from = d.offsetHeight, to;
    if (!d.open) d._shut = from;
    if (d._fold) d._fold.cancel();
    d.classList.toggle("bm-folding", !open); d.open = true;
    to = open ? d.offsetHeight : d._shut || s.offsetHeight + d.offsetHeight - d.clientHeight;
    var clip = "inset(0 -8px 0)", a = d._fold = d.animate([{ height: from + "px", clipPath: clip }, { height: to + "px", clipPath: clip }], { duration: open ? 600 : 480, easing: "cubic-bezier(.22, 1, .36, 1)" });
    a.onfinish = function () { d._fold = null; if (!open) d.open = false; d.classList.remove("bm-folding"); };
  });

  // "- value +" steppers around a weight field (<div class="stepper" data-step-lb data-step-kg>): a tap moves the
  // value one step, holding keeps going, and typing in the middle still works. The first tap on an empty field
  // starts from the example weight. A finger's first step waits for the tap or the hold: a scroll that happens to start
  // on a button must not change the number. (`held`: the click that follows this press is already counted.)
  $$(".stepper").forEach(function (st) {
    var input = $("input", st), timer = null, held = false;
    function metric() { var g = $('.seg[data-name="units"]'); return !!g && g.dataset.value === "metric"; }
    function bump(dir) {
      var step = parseFloat(metric() ? st.dataset.stepKg : st.dataset.stepLb) || 1, v = parseFloat(input.value);
      if (!isFinite(v)) v = parseFloat(metric() ? input.dataset.egKg : input.dataset.egLb) || 0;
      else v = Math.min(+st.dataset.max || Infinity, Math.max(+st.dataset.min || 0, v + dir * step));      // data-min and data-max are optional
      input.value = String(Math.round(v * 100) / 100);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
    function stop() { clearTimeout(timer); clearInterval(timer); timer = null; }
    $$(".st-b", st).forEach(function (b) {
      var dir = +b.dataset.dir || 1;
      b.addEventListener("pointerdown", function (e) {
        if (e.button) return;
        stop(); held = e.pointerType !== "touch"; if (held) bump(dir);
        timer = setTimeout(function () { held = true; bump(dir); timer = setInterval(function () { bump(dir); }, 90); }, 420);
      });
      ["pointerup", "pointerleave", "pointercancel", "blur"].forEach(function (ev) { b.addEventListener(ev, stop); });
      b.addEventListener("click", function (e) { if (held && e.detail) { held = false; return; } bump(dir); });   // no detail: a key or assistive tech, which had no press to count
      b.addEventListener("contextmenu", function (e) { e.preventDefault(); });                      // a long press isn't a menu
    });
  });

  // Results answer the form as it was when they were worked out. Change any answer after that and they go away until the
  // button is pressed again, so an old number never sits under new answers. Controls inside the results (TDEE's goal and
  // pace) are part of the answer and don't count.
  function answers(results) {
    return $$("input:not(.dial-exact), select, .seg[data-name]", results.closest("form")).filter(function (e) { return !results.contains(e); })
      .map(function (e) { return e.classList.contains("seg") ? e.dataset.value : e.value; }).join("|");
  }
  var shownFor = null, leaving = null;
  // They fade first, then the page closes up while nothing shows, and what was below rises into their place: a step inside a newer tool.
  function putAway(results) {
    if (leaving) return;
    var box = results.getBoundingClientRect();
    if (!results.animate || box.top > window.innerHeight || box.bottom < 0 || (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches)) { results.hidden = true; return; }
    results.inert = true;
    leaving = results.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 130, easing: "ease-in", fill: "forwards" });
    leaving.onfinish = function () {
      results.hidden = true; keepUp(results);
      for (var n = results.closest("form").nextElementSibling; n; n = n.nextElementSibling) {
        if (n.getBoundingClientRect().top > window.innerHeight) break;
        n.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "ease-out" });
        n.animate([{ transform: "translateY(12px)" }, { transform: "none" }], { duration: 340, easing: "cubic-bezier(.22, 1, .36, 1)" });
      }
    };
  }
  function keepUp(results) { if (leaving) { leaving.onfinish = null; leaving.cancel(); leaving = null; results.inert = false; } }
  function hideWhenStale(results) {
    var form = results.closest("form");
    if (!form) return;
    if (shownFor === null) ["input", "change", "click"].forEach(function (ev) {
      form.addEventListener(ev, function () { if (!results.hidden && answers(results) !== shownFor) putAway(results); });
    });
    shownFor = answers(results);
  }

  function show(el, stay) {                            // stay: put back as it was (Back button), so no count-up and no scrolling
    keepUp(el); el.hidden = false;
    hideWhenStale(el);
    if (stay || refilling) return;
    var still = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Go to the result unless its headline card is already fully in view (a short or sideways screen, a phone keyboard).
    var main = el.querySelector(".big.main") || el, vv = window.visualViewport;
    var seen = Math.min(window.innerHeight, vv ? vv.height * vv.scale : Infinity);
    var away = main.getBoundingClientRect().bottom > seen || el.getBoundingClientRect().top > seen * 0.75;
    if (away) el.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
    countUp(el, away && !still ? landed(main) : null);
    if (!still && el.animate) {      // it arrives the way a step does inside every newer tool
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "ease-out" });
      el.animate([{ transform: "translateY(12px)" }, { transform: "none" }], { duration: 340, easing: "cubic-bezier(.22, 1, .36, 1)" });
    }
  }

  // Coming back to a calculator (Back, Forward or a refresh). The browser puts typed numbers and sliders back by itself but
  // knows nothing of the buttons or the result, so the page showed one set of answers and worked out another. The answers
  // are kept in this tab as the page is left, and put back through the page's own handlers, with the result if it was up.
  // Arriving by a link starts fresh. Not on Fiber (it promises to store nothing), 1-Rep Max or Where Do You Rank (they keep their own).
  var KEEP = "bm.answers:" + location.pathname;
  function keeps() { return document.getElementById("form") && document.getElementById("results") && !window.BloomFiber && !window.BMSaveSource; }
  window.addEventListener("pagehide", function () {
    if (!keeps()) return;
    var form = document.getElementById("form"), a = { shown: !document.getElementById("results").hidden && !leaving, choices: {}, fields: {} };
    $$(".seg[data-name]", form).forEach(function (g) { a.choices[g.dataset.name] = g.dataset.value; });
    $$("input[id], select[id]", form).forEach(function (e) { if (!e.hasAttribute("data-unset") && !(window.BMWeighinHeld && BMWeighinHeld(e))) a.fields[e.id] = e.value; });   // never a member's weigh-in
    try { sessionStorage.setItem(KEEP, JSON.stringify(a)); } catch (e) {}
  });
  document.addEventListener("DOMContentLoaded", function () {      // after the page's own script
    var a = null, nav = window.performance && performance.getEntriesByType && performance.getEntriesByType("navigation")[0];
    try {
      a = JSON.parse(sessionStorage.getItem(KEEP)); sessionStorage.removeItem(KEEP);
      if (localStorage.getItem("bm.resume")) return;                // back from signing in: auth.js puts the answers back
    } catch (e) {}
    if (!a || !keeps() || !nav || !/^(back_forward|reload)$/.test(nav.type)) return;
    var form = document.getElementById("form");
    refilling = true;
    try {
      $$(".seg[data-name]", form).forEach(function (g) {            // choices first: units and sex rewrite numbers
        var v = a.choices[g.dataset.name];
        if (g.dataset.value !== v) $$("button", g).forEach(function (b) { if (b.dataset.value === v) b.click(); });
      });
      $$("input[id], select[id]", form).forEach(function (e) {
        var v = a.fields[e.id], out = document.getElementById(e.id + "-out");
        if (v == null || (e.value === v && !e.hasAttribute("data-unset") && (!out || out.textContent === v))) return;      // already right, a slider nobody has set included
        e.value = v;
        ["input", "change"].forEach(function (ev) { e.dispatchEvent(new Event(ev, { bubbles: true })); });
      });
      if (a.shown) form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));    // not a new calculation: analytics.js skips it
    } finally { refilling = false; }
  });

  // "Next up" on a page marked data-carry takes what was typed along, so nobody enters the same body twice. Only the answers the
  // next page also asks for, only through that button, and only once; it fills the form and leaves Calculate to the visitor.
  var CARRY = "bm.carry", CARRIED = { choices: ["units", "sex"], fields: ["height-ft", "height-in", "height-cm", "weight", "bf"] };
  document.addEventListener("click", function (e) {
    var link = e.target.closest && e.target.closest("a.next-card[data-carry]"), form = document.getElementById("form");
    if (!link || !form) return;
    var a = { to: link.pathname, t: Date.now(), choices: {}, fields: {} };
    CARRIED.choices.forEach(function (n) { var g = $('.seg[data-name="' + n + '"]', form); if (g) a.choices[n] = g.dataset.value; });
    CARRIED.fields.forEach(function (id) { var f = document.getElementById(id); if (f && f.value && !f.hasAttribute("data-unset") && !(window.BMWeighinHeld && BMWeighinHeld(f))) a.fields[id] = f.value; });   // never a member's weigh-in
    try { sessionStorage.setItem(CARRY, JSON.stringify(a)); } catch (err) {}
  });
  document.addEventListener("DOMContentLoaded", function () {
    var a = null, form = document.getElementById("form"), nav = window.performance && performance.getEntriesByType && performance.getEntriesByType("navigation")[0];
    try { a = JSON.parse(sessionStorage.getItem(CARRY)); sessionStorage.removeItem(CARRY); } catch (e) {}
    if (!a || !form || a.to !== location.pathname || Date.now() - a.t > 60000 || (nav && nav.type !== "navigate")) return;
    CARRIED.choices.forEach(function (n) {
      var b = $('.seg[data-name="' + n + '"] button[data-value="' + a.choices[n] + '"]', form);
      if (b && b.getAttribute("aria-pressed") !== "true") b.click();
    });
    CARRIED.fields.forEach(function (id) {
      var f = document.getElementById(id);
      if (!f || !form.contains(f) || a.fields[id] == null) return;
      f.value = a.fields[id];
      ["input", "change"].forEach(function (ev) { f.dispatchEvent(new Event(ev, { bubbles: true })); });
    });
  });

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
    if (field && !window.BMSaveSource) {      // the box it means can be a screen or more above the button: offer the way there (1-Rep Max and Where Do You Rank have their own forms)
      var at = field.getBoundingClientRect();
      if (at.top < 100 || at.bottom > window.innerHeight) {
        var go = document.createElement("button");
        go.type = "button"; go.className = "err-go"; go.textContent = "Show me";
        go.addEventListener("click", function () {
          var still = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
          field.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "center" });
          ($(".dial [role=slider]", field) || /^(INPUT|SELECT)$/.test(input.tagName) && input || $("button", input) || input).focus({ preventScroll: true });
        });
        box.appendChild(document.createTextNode(" ")); box.appendChild(go);
      }
    }
    // With the button at the bottom of the screen the message landed just below it, and Calculate looked dead: bring it up into view
    var under = box.getBoundingClientRect().bottom + 16 - window.innerHeight;
    if (under > 0) window.scrollBy({ top: under, behavior: window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    if (field) {
      field.classList.add("field-invalid");
      var how = input.matches(".seg") ? "click" : "input";      // a choice is answered with a tap, a box by typing
      var clear = function (e) {
        if (how === "click" && !e.target.closest("button")) return;
        field.classList.remove("field-invalid"); box.hidden = true; input.removeEventListener(how, clear);
      };
      input.addEventListener(how, clear);
    }
    return false;
  }


  // Body fat slider (#bf, #bf-out) + illustrated visual guide (#bf-cards). Call render(sex) when sex changes.
  var BF_LEVELS = {
    m: [[4, "3–4%"], [6, "5–7%"], [10, "8–12%"], [15, "13–17%"], [20, "18–23%"], [26, "24–29%"], [32, "30–34%"], [37, "35–39%"], [42, "40%+"]],
    f: [[12, "10–13%"], [16, "14–17%"], [20, "18–23%"], [26, "24–28%"], [31, "29–33%"], [35, "34–37%"], [40, "38–42%"], [46, "43–49%"], [52, "50%+"]]
  };

  // Until the visitor sets it, the slider starts somewhere ordinary for the sex picked and follows a change of sex:
  // 20% for men, 28% for women (as on Where Do You Rank). One start for both told women they burn too much.
  var BF_START = { m: 20, f: 28 };
  // A slider marked data-unset has to be set by the visitor, as on Where Do You Rank: until it is moved, tapped where it stands or
  // picked from the pictures it is grey, no picture is picked, isSet() is false and the mark stays on it.
  function bodyFat(ownStart) {      // ownStart: the page sets the slider itself (Where Do You Rank)
    var bf = document.getElementById("bf"), bfOut = document.getElementById("bf-out"), ask = bf.hasAttribute("data-unset");
    var theirs = ownStart || +bf.value !== BF_START.m && +bf.value !== BF_START.f;      // the browser can put a set slider back by itself
    function mark() {
      if (!ask) return;
      if (theirs) bf.removeAttribute("data-unset"); else bf.setAttribute("data-unset", "");
      bf.closest(".field").classList.toggle("is-unset", !theirs);
      bf.setAttribute("aria-valuetext", bf.value + "%" + (theirs ? "" : ", not set yet"));
    }
    function changed() { bf.dispatchEvent(new Event("input", { bubbles: true })); }
    function renderGuide(s) {
      if (!theirs) { bf.value = BF_START[s]; bfOut.textContent = bf.value; }
      var wrap = document.getElementById("bf-cards");
      wrap.innerHTML = BF_LEVELS[s].map(function (g) {
        // illustrations live in assets/img/bodyfat/<m|f>-<value>.webp
        var art = '<img src="/assets/img/bodyfat/' + s + "-" + g[0] + '.webp" alt="" width="360" height="360" loading="lazy">';
        return '<button type="button" class="bf-card photo round" data-val="' + g[0] + '" aria-label="' + g[1] + ' body fat">' +
          art + '<span class="r">' + g[1] + "</span></button>";
      }).join("");
      $$(".bf-card", wrap).forEach(function (c) {
        c.addEventListener("click", function () { theirs = true; bf.value = c.dataset.val; bfOut.textContent = bf.value; markGuide(); if (ask) changed(); });
      });
      markGuide();
    }
    function markGuide() {
      mark();
      var v = parseFloat(bf.value), cards = $$(".bf-card"), best = null, d = 1e9;
      cards.forEach(function (c) { var dd = Math.abs(c.dataset.val - v); if (dd < d) { d = dd; best = c; } });
      cards.forEach(function (c) { c.setAttribute("aria-pressed", c === best && (theirs || !ask) ? "true" : "false"); });
    }
    bf.addEventListener("input", function () { theirs = true; bfOut.textContent = bf.value; markGuide(); });
    if (ask) {
      var yes = function () { if (!theirs) changed(); }, before = null;
      bf.addEventListener("pointerdown", function () { before = { value: bf.value, theirs: theirs }; });
      bf.addEventListener("pointercancel", function () {      // a scroll that began on the slider: it goes back to how it was
        if (before && !before.theirs) { theirs = false; bf.value = before.value; bfOut.textContent = bf.value; markGuide(); }
        before = null;
      });
      bf.addEventListener("pointerup", yes);
      bf.addEventListener("click", yes);      // its label
      bf.addEventListener("keydown", function (e) { if ((e.key === "Enter" || e.key === " ") && !theirs) { e.preventDefault(); yes(); } });
    }
    return { isSet: function () { return !ask || !!theirs; }, render: renderGuide, value: function () { return parseFloat(bf.value); } };
  }

  return {
    bodyFat: bodyFat, LB_PER_KG: LB_PER_KG, $: $, $$: $$, num: num, fmt: fmt, seg: seg,
    unitSystem: unitSystem, convert: convert, KM_PER_MI: KM_PER_MI, weightKg: weightKg, heightCm: heightCm, show: show, error: error, store: store,
    finishCount: function () { if (countAnim) countAnim.finish(); },   // jump result numbers to their final values
    finalNumbers: function (read) { return countAnim ? countAnim.peek(read) : read(); }   // read() sees the final values while the count goes on (used by Save)
  };
})();

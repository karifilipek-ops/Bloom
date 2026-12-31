/* Bodymath: the ruler a weigh-in is logged on (members.js weightRuler puts it in the log form, for members and on this device alike).
   The look and the movement are Tony's approved ruler (dial.js, "01D, option C", Dec 2026), without its keys and reps: a mark every 0.1, a
   flick that carries further, and the form's own text field over the number. A file of its own, so that a change for the calculators' rulers
   can't change how a weight is logged, nor the other way round.
   It holds a weight and says when the visitor changes it; the form owns the units and the rules. weightSet: whether the number is the
   visitor's own. Until it is, it is a suggestion: dim, and it doesn't count. */
(function (global) {
  "use strict";
  var Haptics = global.Haptics || require("./haptics.js");

  // ---------- how it moves: change the feel here ----------
  /* A small change (0.2) is a short drag and a big one (10 lb) is a flick or two, so a flick's reach grows with the square of its speed,
     like anything that slows down evenly: a gentle one stays close, a hard one goes about 13 lb. */
  var FEEL = {
    pitch: 10,             // ruler sensitivity: how far apart two marks are, in the drawing's units (400 across). Bigger is slower and finer
    every: 10,             // every how many marks one is numbered, and felt a little stronger
    glide: 133,            // how far a flick at a speed of 1 carries on, in the drawing's units
    still: 12,             // this near the marker, a tap means "this one"; further out it is one step that way
    minFlick: 0.34, maxFlick: 3.2,      // slower than the first is a drag, not a flick; faster than the second counts as the second
    tap: 155, snap: 130, key: 100, settle: 210,      // ms the ruler takes to settle after a tap on it, a drag let go of, a key, and anything else
    coastMin: 130, coastMax: 1300,          // a flick leaves at the finger's own speed and slows to a stop on a mark, in between these
    grip: 0.06,            // how far past halfway (in marks) the next number takes over, so a still finger on the line doesn't flutter
    roll: 100,             // ms a digit takes to roll to the next
    lag: 1.6               // digits a wheel may be behind before it is hurried along
  };

  // ---------- numbers ----------
  function clamp(x, lo, hi) { return Math.min(hi, Math.max(lo, x)); }
  function format(x) { return String(Number(x.toFixed(6))); }
  // The ruler always reaches the weight it is showing, even one typed from past its end.
  function lowest(s) { return Math.min(s.min, s.weight); }
  function highest(s) { return Math.max(s.max, s.weight); }
  // Marks count from zero. A weight between two marks (81.65 kg) stays as it is until it is moved on purpose.
  function snap(x, s) {
    var lo = lowest(s), hi = highest(s);
    if (x <= lo || x >= hi) return clamp(x, lo, hi);
    return clamp(Number((Math.round(x / s.step) * s.step).toFixed(8)), lo, hi);
  }
  // The number under a finger at x: the nearest mark, except that the one it is on holds for a hair past halfway.
  function under(x, s) {
    var on = s.weight / s.step, held = Math.abs(on - Math.round(on)) < 1e-6 && Math.abs(x - s.weight) <= (0.5 + FEEL.grip) * s.step;
    return held && x > lowest(s) && x < highest(s) ? s.weight : snap(x, s);
  }
  function numbered(a, b, s) {      // from a to b, is a numbered mark (a whole one) reached or passed?
    var ten = FEEL.every * s.step, lo = Math.min(a, b), hi = Math.max(a, b);
    return b > a ? Math.floor(hi / ten + 1e-9) > Math.floor(lo / ten + 1e-9) : Math.ceil(lo / ten - 1e-9) < Math.ceil(hi / ten - 1e-9);
  }
  // How long a let-go takes. It eases out as a cube, which sets off at 3 x distance / time: so this is the time that sets off at the finger's speed.
  function coast(from, to, velocity, s) {
    var d = (from - to) / s.step * FEEL.pitch, v = clamp(velocity, -FEEL.maxFlick, FEEL.maxFlick);
    return v * d > 0 && Math.abs(v) > FEEL.minFlick ? clamp(3 * d / v, FEEL.coastMin, FEEL.coastMax) : FEEL.snap;
  }
  function adjacent(weight, dir, s) {
    var q = weight / s.step;
    return snap((dir > 0 ? Math.floor(q + 1e-9) + 1 : Math.ceil(q - 1e-9) - 1) * s.step, s);
  }
  // Where a gesture ends: go.tapX (a tap, in the drawing's units), or go.dx (a drag) with go.velocity.
  function target(go, s) {
    if (go.tapX != null) return Math.abs(go.tapX - 200) < FEEL.still ? go.start : adjacent(go.start, go.tapX - 200, s);
    var v = clamp(go.velocity || 0, -FEEL.maxFlick, FEEL.maxFlick), on = Math.abs(v) > FEEL.minFlick ? FEEL.glide * v * Math.abs(v) : 0;
    return snap(go.start - (go.dx + on) / FEEL.pitch * s.step, s);
  }

  // ---------- the drawing: 400 x 146 ----------
  var C = { ink: "#fcfbff", sub: "#c9c8e5", faint: "#77779c", accent: "#83e5f6", wrong: "#ff9385" };      // wrong: the coral the rank card already uses
  function text(x, y, t, size, color, anchor, opacity) { return '<text x="' + x + '" y="' + y + '" text-anchor="' + (anchor || "middle") + '" fill="' + color + '" font-size="' + size + '" opacity="' + (opacity == null ? 1 : opacity) + '">' + t + "</text>"; }
  // The big number and its unit, centered together: where it starts, its size, and its baseline.
  function big(t) {
    var n = t.length, z = Math.min(70, 230 / (0.4 * n + 0.324));
    return { size: z, unit: z * 0.405, x: 200 - (n * z * 0.4 + z * 0.324 + 6) / 2, y: 57, wide: n * z * 0.4 };
  }
  /* The weight's own layout: a place for every digit, that no weight on the ruler moves. Three places before the point; after it, as many as a
     mark or the weight has. */
  function places(weight, s) {      // a weight, or one being typed
    var t = (typeof weight === "string" ? weight : format(weight)).split("."), f = Math.max((format(s.step).split(".")[1] || "").length, (t[1] || "").length), whole = t[0];
    while (whole.length < 3) whole = " " + whole;
    return whole + (f ? "." + ((t[1] || "") + "000000").slice(0, f) : "");
  }
  // A weight under 100 is centered as it reads, so in kg most people's number isn't off to the right: its places move over, together, by half of one.
  function lean(t, b) { return t.charAt(0) === " " ? -0.2 * b.size : 0; }
  function tone(set, wrong) { return wrong ? C.wrong : set ? C.ink : C.faint; }
  // The ruler: a long mark and its number at every whole one, a middling mark at every half. Its parts stay and only move
  // (nothing is made again on every frame of a drag). The marks fade out at both sides.
  var scales = 0;
  function Scale(g) {
    var id = "mb-fade" + (++scales), MARK = [[92, C.faint, 1.6], [86, C.sub, 1.6], [79, C.sub, 2]], END = 109, html = "", i;
    MARK.forEach(function (m, k) {
      html += '<linearGradient id="' + id + k + '" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="400" y2="0">' + [[0.025, 0], [0.135, 1], [0.865, 1], [0.975, 0]].map(function (p) { return '<stop offset="' + p[0] + '" stop-color="' + m[1] + '" stop-opacity="' + p[1] + '"/>'; }).join("") +
        '</linearGradient><path fill="none" stroke="url(#' + id + k + ')" stroke-width="' + m[2] + '"/>';
    });
    for (i = 0; i < 6; i++) html += text(0, 132, " ", 20, C.sub, "middle", 0);
    g.innerHTML = html + '<rect x="198.5" y="75" width="3" height="39" rx="1.5" fill="' + C.accent + '"/><path d="M194 71h12l-6 7Z" fill="' + C.accent + '"/>';
    var paths = g.querySelectorAll("path"), names = g.querySelectorAll("text");
    return function (s, at) {
      var pos = at / s.step, lo = lowest(s) / s.step - 1e-6, hi = highest(s) / s.step + 1e-6, d = ["", "", ""], n = 0, j, x, k;
      for (j = Math.max(Math.ceil(pos - 20), Math.ceil(lo)); j <= pos + 20 && j <= hi; j++) {
        x = 200 + (j - pos) * FEEL.pitch; k = j % 10 === 0 ? 2 : j % 5 === 0 ? 1 : 0;
        d[k] += "M" + x.toFixed(2) + " " + MARK[k][0] + "V" + END;
        if (k < 2) continue;
        names[n].firstChild.data = String(j / 10); names[n].setAttribute("x", x.toFixed(2)); names[n].setAttribute("fill", Math.abs(x - 200) < 1 ? C.accent : C.sub); names[n++].setAttribute("opacity", clamp((190 - Math.abs(200 - x)) / 44, 0, 1).toFixed(2));
      }
      for (; n < names.length; n++) names[n].setAttribute("opacity", 0);
      d.forEach(function (p, i) { paths[i].setAttribute("d", p || "M0 0"); });
    };
  }

  // ---------- the weight, a wheel to each digit ----------
  /* Only a wheel whose digit changes turns: up for more, down for less. Each knows where it is and where it is going, so a new digit mid-turn
     just moves the goal; nothing waits its turn. g: the group in the drawing it lives in. A digit is 0.4 x 0.563 of the type's size. */
  function Wheels(g) {
    var cols = [], shape = "", last = 0, unit, SVG = "http://www.w3.org/2000/svg";
    function add(to, name, on) { var n = document.createElementNS(SVG, name); for (var k in on) n.setAttribute(k, on[k]); return to.appendChild(n); }
    function put(c) {      // the two digits either side of where the wheel is
      var i = Math.floor(c.at);
      [0, 1].forEach(function (n) {
        var ch = c.on[i + n] || "", y = (i + n - c.at) * c.high, e = c.face[n];
        if (e.ch !== ch) e.text.data = e.ch = ch;
        if (e.y !== y) e.node.setAttribute("transform", "translate(0 " + (e.y = y).toFixed(3) + ")");
      });
    }
    function still(c, ch) { c.on = { 0: ch }; c.at = c.from = c.to = 0; c.ch = ch; c.moving = false; put(c); }
    function build(t, s, b) {
      var had = {}, point = (t + ".").indexOf("."), rim = 0.045 * b.size, high = 0.563 * b.size + 2 * rim;
      cols.forEach(function (c) { had[c.place] = c.ch; });
      g.textContent = ""; cols = [];
      t.split("").forEach(function (ch, i) {
        var box = add(g, "svg", { x: b.x + i * 0.4 * b.size, y: b.y - high + rim, width: 0.4 * b.size, height: high, "font-size": b.size, style: "overflow:hidden" }), c = { place: point - i, high: high, face: [] };
        [0, 1].forEach(function () { var n = add(box, "text", { x: 0, y: high - rim }); c.face.push({ node: n, text: n.appendChild(document.createTextNode("")), ch: "" }); });
        still(c, had[c.place] || " "); cols.push(c);
      });
      unit = add(g, "text", { "font-size": b.unit }); unit.textContent = s.unit; unit.setAttribute("class", "mb-u");
    }
    return {
      // field: where the exact field stands, while it is open (see fieldAt)
      show: function (weight, s, wrong, field, roll) {
        var t = places(weight, s), b = big(t), key = [t.length, t.indexOf("."), s.unit].join(), now = performance.now(), dir = weight < last ? -1 : 1;
        if (key !== shape) { build(t, s, b); shape = key; }
        cols.forEach(function (c, i) {
          var ch = t.charAt(i), to;
          if (ch === c.ch) { if (!roll && c.moving) still(c, ch); return; }
          if (!roll) return still(c, ch);
          to = c.to + dir; if (Math.abs(to - c.at) < 1 && (c.on[to] || "") !== ch) to += dir;      // a digit in sight is never swapped for another
          c.on[to] = c.ch = ch; c.from = Math.abs(to - c.at) > FEEL.lag ? to - dir * FEEL.lag : c.at; c.to = to; c.since = now; c.moving = true;
        });
        last = weight;
        g.style.transition = roll ? "transform .16s cubic-bezier(.22, 1, .36, 1)" : "none"; g.style.transform = "translateX(" + lean(t, b) + "px)";
        cols.forEach(function (c) { c.face[0].node.parentNode.setAttribute("visibility", field ? "hidden" : "visible"); });
        g.setAttribute("fill", tone(s.weightSet, wrong));
        unit.setAttribute("fill", s.weightSet || field ? C.sub : C.faint); unit.setAttribute("y", b.y - 1);
        unit.setAttribute("x", field ? field.x + field.wide + 6 : b.x + b.wide + 6);
      },
      turn: function (now) {      // true while any is still turning
        var busy = false;
        cols.forEach(function (c) {
          if (!c.moving) return;
          var t = clamp((now - c.since) / FEEL.roll, 0, 1);
          if (t >= 1) return still(c, c.ch);
          c.at = c.from + (c.to - c.from) * (1 - (1 - t) * (1 - t)); put(c); busy = true;
        });
        return busy;
      }
    };
  }
  // The exact field, over the same places: opening it, typing in it and closing it leave the unit where it is, and nothing jumps.
  function fieldAt(typed, s) {
    var t = places(typed, s), b = big(t), blank = Math.min(2, t.length - t.trim().length) * 0.4 * b.size;      // empty: the caret waits in the ones
    return { x: b.x + blank, y: b.y, size: b.size, wide: b.wide - blank, lean: lean(t, b) };
  }

  // ---------- the control ----------
  // host: the element the form's text field stands in. first: { weight, weightSet, unit, step, min, max }. onEdit(state): the visitor changed it.
  // field: that text field. It lies over the number: unseen until it has the keyboard, and always holds the weight as it will be saved
  // ("205.6"; empty while it is only a suggestion). read(text): the number in it, or NaN.
  function mount(host, first, onEdit, field, read) {
    var s = Object.assign({}, first), at = s.weight, press = null, frame = 0, typing = false, fresh = false, wrong = false;
    var shown = s.weight, glide = null;      // shown: the weight the big number says. glide: the ruler moving by itself, and where to
    var calm = global.matchMedia("(prefers-reduced-motion: reduce)");
    host.classList.add("mb-ruled");
    host.insertAdjacentHTML("afterbegin", '<svg viewBox="0 0 400 146" aria-hidden="true" focusable="false"><g></g><g></g></svg>');
    field.insertAdjacentHTML("afterend", '<div tabindex="0" role="slider" aria-label="Weight"></div>');
    var svg = host.querySelector("svg"), wheels = Wheels(svg.lastChild), scale = Scale(svg.firstChild), slider = field.nextElementSibling;

    /* The ruler (at), the big number (shown) and what is felt all come from here, in one go, so they can't drift apart. Dragging, the number is
       the form's own. Coasting, the form already has the last number, and the big one says each mark as it passes. */
    function paint(roll) {
      var next = s.weight, dir;
      if (glide && glide.follow) { next = snap(at, s); dir = glide.to - shown; if ((next - shown) * dir <= 0) next = shown; }
      if (roll && next !== shown && (press ? press.finger : glide && glide.felt)) Haptics.tick(numbered(shown, next, s));
      shown = next; ink(roll && !typing && !calm.matches);
    }
    function ink(roll) {
      scale(s, at);
      wheels.show(shown, s, wrong, typing ? fieldAt(typed(), s) : null, roll);
    }
    function wake() { global.bmRulerMoved = performance.now(); cancelAnimationFrame(frame); frame = requestAnimationFrame(go); }
    function go(now) {
      var g = glide, t;
      if (g) {
        t = clamp((now - g.since) / g.ms, 0, 1);
        at = t < 1 ? g.from + (g.to - g.from) * (1 - Math.pow(1 - t, 3)) : g.to;
        paint(true); if (t >= 1) glide = null;
      }
      if (wheels.turn(now) || glide) frame = requestAnimationFrame(go);
    }
    function render(roll) {
      paint(roll);
      if (!typing) field.value = s.weightSet ? s.weight.toFixed(1) : "";
      slider.setAttribute("aria-valuemin", lowest(s)); slider.setAttribute("aria-valuemax", highest(s)); slider.setAttribute("aria-valuenow", s.weight);
      slider.setAttribute("aria-valuetext", s.weight.toFixed(1) + (s.unit === "kg" ? " kilograms" : " pounds") + (s.weightSet ? "" : ", not set yet"));
      if (roll) wake();
    }
    function tell() { onEdit(Object.assign({}, s)); }
    function put(weight) {      // theirs from now on, even when it is the number that was suggested
      if (s.weight === weight && s.weightSet) return;
      s.weight = weight; s.weightSet = true; tell();
    }
    function rest() { cancelAnimationFrame(frame); glide = null; at = s.weight; }
    // The number is chosen before the ruler finishes moving, so a quick Save saves the final one.
    // follow: the big number counts through the marks on the way. felt: and they are felt.
    function settle(ms, follow, felt) {
      if (at === s.weight || calm.matches) { glide = null; at = s.weight; }
      else glide = { from: at, to: s.weight, since: performance.now(), ms: ms, follow: follow, felt: felt };
      render(true);
    }
    // ---------- fingers and mice ----------
    function down(e) {
      if (!e.isPrimary || e.button || press) return;
      if (typing) close(true);
      var box = host.getBoundingClientRect(), k = 400 / box.width, now = e.timeStamp, was = Object.assign({}, s), caught = !!glide && glide.follow;
      if (caught) { glide = null; s.weight = shown; } else rest();      // a finger on a coasting ruler stops it there
      press = { pointer: e.pointerId, x: e.clientX, y: e.screenY, k: k, dx: 0, speed: 0, moved: false, start: caught ? at : s.weight, caught: caught, finger: e.pointerType !== "mouse", tap: (e.clientX - box.left) * k, last: now, was: was };
      try { slider.setPointerCapture(e.pointerId); } catch (x) {}
      if (caught) { tell(); render(true); }
    }
    function move(e) {
      var p = press; if (!p || e.pointerId !== p.pointer) return;
      // How high the finger is, on the screen: the weigh-in sheet drops back down when the keyboard closes, under a finger that hasn't moved.
      var dx = (e.clientX - p.x) * p.k, dy = (e.screenY - p.y) * p.k, now = e.timeStamp, dt = now - p.last;      // when the finger moved, not when a busy page heard of it
      if (!p.moved && Math.abs(dy) > 6 && Math.abs(dy) > Math.abs(dx)) { finish(); if (p.caught) undo(p); return; }      // on its way up or down the page
      if (!p.moved && Math.abs(dx) <= 4) return;
      p.moved = true;
      if (dx !== p.dx) {
        if (dt > 0) p.speed = dt > 90 ? 0 : 0.42 * p.speed + 0.58 * clamp((dx - p.dx) / dt, -FEEL.maxFlick, FEEL.maxFlick);
        p.dx = dx; p.last = now;
      }
      at = clamp(p.start - dx * s.step / FEEL.pitch, lowest(p.was), highest(p.was)); put(under(at, s));
      render(true);
    }
    function finish() {              // let go of the press, whatever ended it: nothing is left running
      var p = press; press = null; if (!p) return p;
      if (slider.hasPointerCapture(p.pointer)) slider.releasePointerCapture(p.pointer);
      settle(FEEL.snap); return p;
    }
    function up(e) {
      if (!press || e.pointerId !== press.pointer) return;
      move(e); if (!press) return;
      var p = finish(), speed, to;
      speed = p.moved && e.timeStamp - p.last < 75 && !calm.matches ? p.speed : 0;
      to = p.moved && Math.abs(speed) <= FEEL.minFlick || p.caught && !p.moved ? s.weight : target({ start: p.start, dx: p.dx, tapX: p.moved ? null : p.tap, velocity: speed }, s);
      if (!p.moved && p.finger && to !== s.weight) Haptics.tick();      // a tap on a mark is one choice, so one tick
      put(to);
      settle(p.moved ? coast(at, to, speed, s) : FEEL.tap, p.moved, p.moved && p.finger);      // a step by a tap isn't a coast: the next tap is another step, not a catch
    }
    function undo(p) { s = Object.assign({}, p.was); settle(FEEL.snap); tell(); }
    // The browser took the finger for a scroll, so it was never meant for this: back to what it was.
    function cancelled(e) {
      if (!press || e.pointerId !== press.pointer) return;
      var p = finish(); if (s.weight !== p.was.weight || s.weightSet !== p.was.weightSet) undo(p);
    }

    // ---------- a weight between the marks: tap the number and type it ----------
    function layout() {      // measured, so its digits don't move by a pixel
      var b = fieldAt(typed(), s), u = host.clientWidth / 400;
      field.style.cssText = "left:" + (b.x + b.lean - 3) * u + "px;top:" + (b.y - 0.663 * b.size) * u + "px;width:" + (b.wide + 4) * u + "px;height:" + 0.74 * b.size * u + "px;padding:0 " + u + "px 0 " + 3 * u + "px;font-size:" + b.size * u + "px;line-height:" + 0.74 * b.size * u + "px";
    }
    function typed() { return field.value || field.placeholder; }      // empty, it shows the suggestion it stands over
    function close(anyway) {
      if (!typing || !anyway && field.value.trim() && !(read(field.value) > 0)) return;      // not a number: it stays there to be put right
      typing = false; host.classList.remove("is-typing"); field.style.cssText = ""; field.blur();
      if (s.weightSet) s.weight = Number(s.weight.toFixed(1));      // as it is saved
      paint(); settle(FEEL.settle);
    }
    function opened() {
      if (typing) return;
      finish(); rest(); typing = true; host.classList.add("is-typing");
      field.placeholder = s.weight.toFixed(1); layout(); render(); field.select();
    }
    // The ruler goes to the weight as it is typed, once it is one that counts: on the way to "205" it doesn't run off to 2 and 20.
    function toTyped(n) { if (n >= s.min && n <= s.max) settle(FEEL.settle); else render(); }
    field.addEventListener("focus", function () { fresh = true; opened(); });      // a finger can open it by itself
    field.addEventListener("click", function () { if (fresh) field.select(); fresh = false; });      // the press that opened it puts the caret where it landed: the whole number is what gets replaced
    field.addEventListener("input", function () {
      var n = read(field.value), on = s.weightSet;
      if (n > 0) { s.weight = n; s.weightSet = true; } else s.weightSet = false;
      if (n > 0 || on || field.value) tell();
      if (!typing) opened(); layout(); toTyped(n);
    });
    field.addEventListener("blur", function () { close(); });

    // ---------- keys ----------
    function key(e) {
      var by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -FEEL.every, PageUp: FEEL.every }[e.key], end = e.key === "End" ? 1 : e.key === "Home" ? -1 : 0, w = s.weight, n;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        if (!s.weightSet) { put(s.weight); render(); } else if (!e.repeat) field.focus({ preventScroll: true });
        return;
      }
      if (!by && !end) return;
      e.preventDefault(); finish();
      if (end) w = end > 0 ? highest(s) : lowest(s); else for (n = Math.abs(by); n--;) w = adjacent(w, by, s);
      put(w);
      settle(FEEL.key);
    }

    slider.addEventListener("pointerdown", down); slider.addEventListener("pointermove", move); slider.addEventListener("pointerup", up);
    slider.addEventListener("pointercancel", cancelled); slider.addEventListener("lostpointercapture", function (e) { if (press && e.pointerId === press.pointer) finish(); });
    slider.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    slider.addEventListener("keydown", key);
    Haptics.strip(slider, down);
    function outside(from, what, then) { from.addEventListener(what, function on() { if (!host.isConnected) from.removeEventListener(what, on); else then(); }); }      // its sheet is gone, so is it
    outside(global, "blur", finish);
    outside(document, "visibilitychange", function () { if (document.hidden) finish(); });
    outside(global, "resize", function () { if (typing) layout(); });
    render();
    return {
      set: function (next) { finish(); close(true); s = Object.assign({}, next); rest(); render(); },      // from the form: the other unit, another day's weight
      wrong: function (on) { if (wrong !== on) { wrong = on; ink(true); } }
    };
  }

  var api = { FEEL: FEEL, format: format, snap: snap, adjacent: adjacent, under: under, numbered: numbered, coast: coast, places: places, target: target, mount: mount };
  global.WeighRuler = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window === "undefined" ? globalThis : window);

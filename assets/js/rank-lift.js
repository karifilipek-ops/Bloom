/* Bodymath: the weight ruler and rep stepper for a barbell set on "Where Do You Rank?" (bench, squat, deadlift).
   Tony's approved "01D, option C" (Dec 2026): the drawing's coordinates and the movement's timings are his reference's.
   It holds a weight and reps and says when the visitor changes one; rank.js owns the form, the units and the rules.

   weightSet / repsSet: whether that number is the visitor's own. Until it is, it is a suggestion: dim, and it doesn't count. */
(function (global) {
  "use strict";
  var Haptics = global.Haptics || require("./haptics.js");

  // ---------- how it moves: change the feel here ----------
  var FEEL = {
    pitch: 16,             // ruler sensitivity: how far apart two marks are, in the drawing's units (400 across). Bigger is slower and finer
    repDrag: 48,           // how far to drag across the rep number for one rep
    momentum: 6.8,         // how many marks a flick carries on for, per unit of its speed. 0 turns coasting off
    minFlick: 0.34, maxFlick: 2.5,      // slower than the first is a drag, not a flick; faster than the second counts as the second
    tap: 155, snap: 130, button: 100, settle: 210,      // ms the ruler takes to settle after a tap on it, a drag let go of, a press of - or +, and anything else
    coastMin: 130, coastMax: 380,           // a flick leaves at the finger's own speed and slows to a stop on a mark, in between these
    grip: 0.06,            // how far past halfway (in marks) the next number takes over, so a still finger on the line doesn't flutter
    roll: 100,             // ms a digit takes to roll to the next
    lag: 1.6,              // digits a wheel may be behind before it is hurried along
    hold: 390,             // ms a button is held before it repeats
    weightEvery: 110, weightFast: 60, fastAfter: 1500,      // then a step every so many ms, and faster once it has been held this long
    repsEvery: 157
  };
  var MAX_REPS = 12;

  // ---------- numbers ----------
  function clamp(x, lo, hi) { return Math.min(hi, Math.max(lo, x)); }
  function format(x) { return String(Number(x.toFixed(6))); }
  function wholeReps(x) { return clamp(Math.round(x), 1, MAX_REPS); }
  // The ruler always reaches the weight it is showing, even one typed from past its end.
  function lowest(s) { return Math.min(s.min, s.weight); }
  function highest(s) { return Math.max(s.max, s.weight); }
  // Marks count from zero. A weight between two marks (101.25 kg) stays as it is until it is moved on purpose.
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
  function numbered(a, b, s) {      // from a to b, is a numbered mark (every fifth) reached or passed?
    var five = 5 * s.step, lo = Math.min(a, b), hi = Math.max(a, b);
    return b > a ? Math.floor(hi / five + 1e-9) > Math.floor(lo / five + 1e-9) : Math.ceil(lo / five - 1e-9) < Math.ceil(hi / five - 1e-9);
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
    if (go.tapX != null) return Math.abs(go.tapX - 200) < 5 ? go.start : snap(go.start + (go.tapX - 200) * s.step / FEEL.pitch, s);
    var v = go.velocity || 0, on = Math.abs(v) > FEEL.minFlick ? FEEL.momentum * clamp(v, -FEEL.maxFlick, FEEL.maxFlick) : 0;
    return snap(go.start - (go.dx / FEEL.pitch + on) * s.step, s);
  }

  // ---------- the drawing: 400 x 252 ----------
  // From Tony's layout (29 Dec 2026): the four keys stand in two columns, and each number is centered between its own two.
  var KEY = { left: 49, right: 351, weight: 48, reps: 209, half: 24.5 };
  var C = { ink: "#fcfbff", sub: "#c9c8e5", grid: "#555574", track: "#40405e", faint: "#77779c", accent: "#83e5f6", inset: "#353450", on: "#1d1d36", wrong: "#ff9385" };      // wrong: the coral the rank card already uses
  function line(x, y, x2, y2, color, w, opacity) { return '<line x1="' + x + '" y1="' + y + '" x2="' + x2 + '" y2="' + y2 + '" stroke="' + color + '" stroke-width="' + w + '" opacity="' + (opacity == null ? 1 : opacity) + '"/>'; }
  function text(x, y, t, size, color, anchor, opacity) { return '<text x="' + x + '" y="' + y + '" text-anchor="' + (anchor || "middle") + '" fill="' + color + '" font-size="' + size + '" opacity="' + (opacity == null ? 1 : opacity) + '">' + t + "</text>"; }
  function button(x, y, sign, down, off) {
    var color = down ? C.on : C.ink; if (down) y += 2;
    return '<g opacity="' + (off ? 0.32 : 1) + '"><rect x="' + (x - KEY.half) + '" y="' + (y - KEY.half) + '" width="' + 2 * KEY.half + '" height="' + 2 * KEY.half + '" rx="13" fill="' + (down ? C.accent : C.inset) + '" stroke="' + (down ? C.accent : C.grid) + '" stroke-width="1.2"/>' +
      '<path d="M' + (x - 9.3) + " " + y + "h18.6" + (sign > 0 ? "M" + x + " " + (y - 9.3) + "v18.6" : "") + '" stroke="' + color + '" stroke-width="2.4" stroke-linecap="round"/></g>';
  }
  // The big number and its unit, centered together: where it starts, its size, and its baseline.
  function big(t) {
    var n = Math.max(1, t.length), z = Math.min(78, 220 / (0.4 * n + 0.324)), unit = z * 0.405;
    return { size: z, unit: unit, x: 200 - (n * z * 0.4 + unit * 0.8 + 6) / 2, y: 48 + z * 21 / 78, wide: n * z * 0.4 };
  }
  /* The weight's own layout: a place for every digit, that no weight on the ruler moves. Three places before the point; after it, as many as a
     mark can have (kg goes in 2.5s, so 105 is 105.0). It is big()'s arithmetic, so a three-figure weight stands where it always has. */
  function places(weight, s) {      // a weight, or one being typed
    var t = (typeof weight === "string" ? weight : format(weight)).split("."), f = Math.max((format(s.step).split(".")[1] || "").length, (t[1] || "").length), whole = t[0];
    while (whole.length < 3) whole = " " + whole;
    return whole + (f ? "." + ((t[1] || "") + "000000").slice(0, f) : "");
  }
  function tone(set, wrong) { return wrong ? C.wrong : set ? C.ink : C.faint; }
  // Everything but the weight, which is Wheels'. at: the weight under the marker. pressed: the button that is down. wrong: "weight", "reps" or both, "weight reps"
  function draw(s, at, pressed, wrong) {
    var lo = lowest(s), hi = highest(s), pos = at / s.step, svg, j, x, seen, tenth;
    svg = button(KEY.left, KEY.weight, -1, pressed === "w-", s.weight <= lo) + button(KEY.right, KEY.weight, 1, pressed === "w+", s.weight >= hi);
    for (j = Math.floor(pos) - 12; j <= Math.floor(pos) + 12; j++) {
      if (j * s.step < lo - 1e-8 || j * s.step > hi + 1e-8) continue;
      x = 200 + (j - pos) * FEEL.pitch; seen = clamp((190 - Math.abs(200 - x)) / 44, 0, 1);
      if (!seen) continue;
      tenth = j % 5 === 0;
      svg += line(x, tenth ? 94 : 107.4, x, 123, tenth ? C.sub : C.faint, tenth ? 2 : 1.6, seen);
      if (tenth) svg += text(x, 148.5, format(j * s.step), 20, Math.abs(x - 200) < 1 ? C.accent : C.sub, "middle", seen);
    }
    svg += '<rect x="198.5" y="88" width="3" height="40" rx="1.5" fill="' + C.accent + '"/><path d="M194 84h12l-6 7Z" fill="' + C.accent + '"/>';
    svg += line(24.5, 166.5, 375.5, 166.5, C.track, 1.25) + button(KEY.left, KEY.reps, -1, pressed === "r-", s.reps <= 1) + button(KEY.right, KEY.reps, 1, pressed === "r+", s.reps >= MAX_REPS);
    // "6 reps" centered as one; the word has a fixed place, so 9 to 10 grows to the left and nothing else moves
    return svg + text(185.4, 222.5, s.reps, 54, tone(s.repsSet, /reps/.test(wrong)), "end") + text(191.4, 222.5, s.reps === 1 ? "rep" : "reps", 28, s.repsSet ? C.sub : C.faint, "start");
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
        if (e.ch !== ch) e.node.textContent = e.ch = ch;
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
        [0, 1].forEach(function () { c.face.push({ node: add(box, "text", { x: 0, y: high - rim }), ch: "" }); });
        still(c, had[c.place] || " "); cols.push(c);
      });
      unit = add(g, "text", { "font-size": b.unit }); unit.textContent = s.unit;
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
        cols.forEach(function (c) { c.face[0].node.parentNode.setAttribute("visibility", field ? "hidden" : "visible"); });
        g.setAttribute("fill", tone(s.weightSet, /weight/.test(wrong)));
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
    return { x: b.x + blank, y: b.y, size: b.size, wide: b.wide - blank };
  }

  // ---------- the control ----------
  // host: an empty element. first: { weight, weightSet, reps, repsSet, unit, step, min, max }. onEdit(state, "weight" | "reps"): the visitor changed it.
  // Setting the weight takes the reps shown under it too: people who did 5 were told to enter their reps with a 5 on the screen (Dec 2026).
  function mount(host, first, onEdit) {
    var s = Object.assign({}, first), at = s.weight, press = null, timer = 0, frame = 0, typing = false, wrong = "";
    var shown = s.weight, glide = null;      // shown: the weight the big number says. glide: the ruler moving by itself, and where to
    var calm = global.matchMedia("(prefers-reduced-motion: reduce)");
    host.classList.add("rk-lift"); host.setAttribute("role", "group"); host.setAttribute("aria-label", "Weight lifted and reps");
    host.innerHTML = '<svg viewBox="0 0 400 252" aria-hidden="true" focusable="false"><g></g><g></g></svg>' +
      '<button type="button" data-part="w-" aria-label="Decrease weight"></button><button type="button" data-part="number"></button>' +
      '<div tabindex="0" role="slider" aria-label="Weight lifted" data-part="weight"></div><button type="button" data-part="w+" aria-label="Increase weight"></button>' +
      '<button type="button" data-part="r-" aria-label="Decrease reps"></button><div tabindex="0" role="spinbutton" aria-label="Reps" data-part="reps" aria-valuemin="1" aria-valuemax="' + MAX_REPS + '"></div><button type="button" data-part="r+" aria-label="Increase reps"></button>' +
      '<input type="text" class="rk-exact" inputmode="decimal" autocomplete="off" spellcheck="false" maxlength="7" aria-label="Exact weight lifted" hidden>';
    var svg = host.querySelector("svg"), wheels = Wheels(svg.lastChild), exact = host.querySelector("input"), part = {};
    host.querySelectorAll("[data-part]").forEach(function (n) { n.classList.add("rk-zone"); part[n.dataset.part] = n; });

    /* The ruler (at), the big number (shown) and what is felt all come from here, in one go, so they can't drift apart. Dragging, the number is
       the form's own. Coasting, the form already has the last number, and the big one says each mark as it passes. */
    function paint(roll) {
      var next = s.weight, dir;
      if (glide && glide.follow) { next = snap(at, s); dir = glide.to - shown; if ((next - shown) * dir <= 0) next = shown; }
      if (roll && next !== shown && (press ? press.id === "weight" && press.finger : glide && glide.felt)) Haptics.tick(numbered(shown, next, s));
      shown = next; ink(roll && !typing && !calm.matches);
    }
    function ink(roll) {
      svg.firstChild.innerHTML = draw(s, at, press && press.id, wrong);
      wheels.show(shown, s, wrong, typing ? fieldAt(exact.value, s) : null, roll);
    }
    function wake() { cancelAnimationFrame(frame); frame = requestAnimationFrame(go); }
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
      var lo = lowest(s), hi = highest(s), w = part.weight, r = part.reps, said = format(s.weight) + " " + s.unit;
      w.setAttribute("aria-valuemin", lo); w.setAttribute("aria-valuemax", hi); w.setAttribute("aria-valuenow", s.weight);
      w.setAttribute("aria-valuetext", said + (s.weightSet ? "" : ", not set yet"));
      r.setAttribute("aria-valuenow", s.reps); r.setAttribute("aria-valuetext", s.reps + (s.reps === 1 ? " rep" : " reps") + (s.repsSet ? "" : ", not set yet"));
      part.number.setAttribute("aria-label", s.weightSet ? "Type an exact weight" : "Use " + said);
      off("w-", s.weight <= lo); off("w+", s.weight >= hi); off("r-", s.reps <= 1); off("r+", s.reps >= MAX_REPS);
      if (roll) wake();
    }
    function off(id, yes) { part[id].setAttribute("aria-disabled", yes ? "true" : "false"); }
    function put(field, value) {      // theirs from now on, even when it is the number that was suggested
      if (s[field] === value && s[field + "Set"]) return;
      s[field] = value; s[field + "Set"] = true; if (field === "weight") s.repsSet = true;
      onEdit(Object.assign({}, s), field);
    }
    function rest() { cancelAnimationFrame(frame); glide = null; at = s.weight; }
    // The number is chosen before the ruler finishes moving, so a quick "See my rank" sends the final one.
    // follow: the big number counts through the marks on the way. felt: and they are felt.
    function settle(ms, follow, felt) {
      if (at === s.weight || calm.matches) { glide = null; at = s.weight; }
      else glide = { from: at, to: s.weight, since: performance.now(), ms: ms, follow: follow, felt: felt };
      render(true);
    }
    function step(id) {
      var dir = id.charAt(1) === "+" ? 1 : -1;
      if (id.charAt(0) === "r") put("reps", wholeReps(s.reps + dir)); else put("weight", adjacent(s.weight, dir, s));
      settle(FEEL.button);
    }
    function again() {
      if (!press || part[press.id].getAttribute("aria-disabled") === "true") return;
      step(press.id);
      timer = setTimeout(again, press.id.charAt(0) === "r" ? FEEL.repsEvery : performance.now() - press.since > FEEL.fastAfter ? FEEL.weightFast : FEEL.weightEvery);
    }

    // ---------- fingers and mice ----------
    function down(e) {
      var id = this.dataset.part, box = host.getBoundingClientRect(), k = 400 / box.width, now = e.timeStamp;
      if (!e.isPrimary || e.button || press || this.getAttribute("aria-disabled") === "true") return;
      if (typing) close();
      var was = Object.assign({}, s), caught = id === "weight" && !!glide && glide.follow;
      if (caught) { glide = null; s.weight = shown; }      // a finger on a coasting ruler stops it there
      else if (id === "weight") rest();
      press = { id: id, on: this, button: this.tagName === "BUTTON", pointer: e.pointerId, x: e.clientX, y: e.clientY, k: k, dx: 0, speed: 0, moved: false, start: caught ? at : s[id], caught: caught, finger: e.pointerType !== "mouse", tap: (e.clientX - box.left) * k, since: now, last: now, was: was };
      try { this.setPointerCapture(e.pointerId); } catch (x) {}
      if (press.button) { if (id.charAt(0) === "w" && press.finger) Haptics.tick(); step(id); timer = setTimeout(again, FEEL.hold); }
      else if (caught) { onEdit(Object.assign({}, s), "weight"); render(true); }
    }
    function move(e) {
      var p = press; if (!p || e.pointerId !== p.pointer) return;
      if (p.button) { if (!p.left && Math.abs(e.clientY - p.y) > 5) p.left = e.timeStamp; return; }      // when the thumb set off: see cancelled()
      var dx = (e.clientX - p.x) * p.k, dy = (e.clientY - p.y) * p.k, now = e.timeStamp, dt = now - p.last;      // when the finger moved, not when a busy page heard of it
      if (!p.moved && Math.abs(dy) > 6 && Math.abs(dy) > Math.abs(dx)) { finish(); if (p.caught) undo(p); return; }      // on its way up or down the page
      if (!p.moved && Math.abs(dx) <= 4) return;
      p.moved = true;
      if (dx !== p.dx) {
        if (dt > 0) p.speed = dt > 90 ? 0 : 0.42 * p.speed + 0.58 * clamp((dx - p.dx) / dt, -FEEL.maxFlick, FEEL.maxFlick);
        p.dx = dx; p.last = now;
      }
      if (p.id === "weight") { at = clamp(p.start - dx * s.step / FEEL.pitch, lowest(p.was), highest(p.was)); put("weight", under(at, s)); }
      else put("reps", wholeReps(p.start - dx / FEEL.repDrag));
      render(true);
    }
    function finish() {              // let go of the press, whatever ended it: nothing is left running
      var p = press; press = null; clearTimeout(timer);
      if (p && p.on.hasPointerCapture(p.pointer)) p.on.releasePointerCapture(p.pointer);
      if (p) { if (p.id === "weight") settle(FEEL.snap); else render(true); }
      return p;
    }
    function up(e) {
      if (!press || e.pointerId !== press.pointer) return;
      move(e); if (!press) return;
      var p = finish(), speed, to; if (p.button) return;
      if (p.id === "reps") { if (!p.moved) put("reps", s.reps); render(); return; }      // a tap on a suggested number: "yes, that one"
      speed = p.moved && e.timeStamp - p.last < 75 && !calm.matches ? p.speed : 0;
      to = p.moved && Math.abs(speed) <= FEEL.minFlick || p.caught && !p.moved ? s.weight : target({ start: p.start, dx: p.dx, tapX: p.moved ? null : p.tap, velocity: speed }, s);
      if (!p.moved && p.finger && to !== s.weight) Haptics.tick();      // a tap on a mark is one choice, so one tick
      put("weight", to);
      settle(p.moved ? coast(at, to, speed, s) : FEEL.tap, true, p.moved && p.finger);
    }
    function undo(p) { s = Object.assign({}, p.was); settle(FEEL.snap); onEdit(Object.assign({}, s), "weight"); }
    // The browser took the finger for a scroll, so it was never meant for this: back to what it was. A button held for a while was.
    function cancelled(e) {
      if (!press || e.pointerId !== press.pointer) return;
      var p = finish(); if (p.button && (p.left || e.timeStamp) - p.since > 1000) return;      // a real hold, let go into a scroll: keep it
      var field = p.id.charAt(0) === "w" ? "weight" : "reps", set = field + "Set";
      if (s[field] === p.was[field] && s[set] === p.was[set]) return;
      if (field === "weight") return undo(p);
      s = p.was; render(true); onEdit(Object.assign({}, s), field);
    }

    // ---------- a weight between the marks: tap the number and type it ----------
    function layout() {
      var b = fieldAt(exact.value, s), u = host.clientWidth / 400;
      exact.style.cssText = "left:" + (b.x - 3) * u + "px;top:" + (b.y - 0.8 * b.size) * u + "px;width:" + (b.wide + 6) * u + "px;height:" + 0.88 * b.size * u + "px;padding:0 " + 3 * u + "px;font-size:" + b.size * u + "px;line-height:" + 0.88 * b.size * u + "px";
    }
    function type() {
      rest(); typing = true;
      exact.value = format(s.weight); exact.hidden = false; layout(); render(); exact.focus({ preventScroll: true }); exact.select();
    }
    function close() {
      if (!typing) return;
      typing = false; exact.hidden = true; paint(); settle(FEEL.settle);
    }
    exact.addEventListener("input", function () {
      var t = exact.value.replace(/,/g, ".").replace(/[^\d.]/g, "").replace(/\./g, function (d, i, all) { return all.indexOf(".") === i ? d : ""; }), n = parseFloat(t);
      if (t !== exact.value) exact.value = t;
      if (n > 0) put("weight", n); else if (s.weightSet) { s.weightSet = false; onEdit(Object.assign({}, s), "weight"); }      // emptied: nothing to rank
      layout(); render();
    });
    exact.addEventListener("blur", function () { close(); });
    part.number.addEventListener("click", function () { if (s.weightSet) type(); else { put("weight", s.weight); render(); } });

    // ---------- keys ----------
    function key(e) {
      var id = this.dataset.part, by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -5, PageUp: 5 }[e.key], end = e.key === "End" ? 1 : e.key === "Home" ? -1 : 0, w = s.weight, n;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        if (!s[id + "Set"]) { put(id, s[id]); render(); } else if (id === "weight" && !e.repeat) type();
        return;
      }
      if (!by && !end) return;
      e.preventDefault(); finish();
      if (id === "reps") put("reps", end ? (end > 0 ? MAX_REPS : 1) : wholeReps(s.reps + by));
      else {
        if (end) w = end > 0 ? highest(s) : lowest(s); else for (n = Math.abs(by); n--;) w = adjacent(w, by, s);
        put("weight", w);
      }
      settle(FEEL.button);
    }

    ["w-", "w+", "r-", "r+", "weight", "reps"].forEach(function (id) {
      var n = part[id];
      n.addEventListener("pointerdown", down); n.addEventListener("pointermove", move); n.addEventListener("pointerup", up);
      n.addEventListener("pointercancel", cancelled); n.addEventListener("lostpointercapture", function (e) { if (press && e.pointerId === press.pointer) finish(); });
      n.addEventListener("contextmenu", function (e) { e.preventDefault(); });
      if (n.tagName === "BUTTON") n.addEventListener("click", function (e) { if (!e.detail && n.getAttribute("aria-disabled") !== "true") step(id); });      // a key or a screen reader: a finger's press has been counted
      else n.addEventListener("keydown", key);
    });
    // iPhone: see haptics.js. The tick comes as the finger lifts, so not after a hold, nor from a button that is off.
    ["w-", "w+"].forEach(function (id) {
      var since = 0, dead = false;
      part[id].addEventListener("pointerdown", function (e) { since = e.timeStamp; dead = this.getAttribute("aria-disabled") === "true"; }, true);
      Haptics.button(part[id], function () { return dead || performance.now() - since > FEEL.hold; });
    });
    Haptics.strip(part.weight, function (e) { down.call(part.weight, e); });
    function stop() { finish(); close(); rest(); render(); }
    global.addEventListener("blur", finish);
    document.addEventListener("visibilitychange", function () { if (document.hidden) finish(); });
    global.addEventListener("resize", function () { if (typing) layout(); });
    render();
    return {
      // From the form: another test, the other unit, a set brought back. slide: only the suggestion moved, so the ruler slides there.
      set: function (next, slide) { finish(); typing = false; exact.hidden = true; var from = at; s = Object.assign({}, next); rest(); if (slide) { at = from; settle(FEEL.settle); } else render(); },
      stop: stop,
      wrong: function (field) { if (wrong !== field) { wrong = field; ink(true); } },
      part: function (field) { return part[field]; },
      says: function (field) { return field === "weight" ? places(s.weight, s).trim() + " " + s.unit : s.reps + (s.reps === 1 ? " rep" : " reps"); }      // as it stands on the screen
    };
  }

  var api = { FEEL: FEEL, MAX_REPS: MAX_REPS, format: format, wholeReps: wholeReps, snap: snap, adjacent: adjacent, under: under, numbered: numbered, coast: coast, places: places, target: target, draw: draw, mount: mount };
  global.RankLift = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window === "undefined" ? globalThis : window);

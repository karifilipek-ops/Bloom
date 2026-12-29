/* Bodymath: the weight ruler and rep stepper for a barbell set on "Where Do You Rank?" (bench, squat, deadlift).
   Tony's approved "01D, option C" (Dec 2026): the drawing's coordinates and the movement's timings are his reference's.
   It holds a weight and reps and says when the visitor changes one; rank.js owns the form, the units and the rules.

   weightSet / repsSet: whether that number is the visitor's own. Until it is, it is a suggestion: dim, and it doesn't count. */
(function (global) {
  "use strict";

  // ---------- how it moves: change the feel here ----------
  var FEEL = {
    pitch: 16,             // ruler sensitivity: how far apart two marks are, in the drawing's units (400 across). Bigger is slower and finer
    repDrag: 48,           // how far to drag across the rep number for one rep
    momentum: 6.8,         // how many marks a flick carries on for, per unit of its speed. 0 turns coasting off
    minFlick: 0.34, maxFlick: 2.5,      // slower than the first is a drag, not a flick; faster than the second counts as the second
    tap: 155, flick: 210, button: 100,      // ms the ruler takes to settle after a tap on it, a drag or flick, a press of - or +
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

  // ---------- the drawing: 400 x 240 ----------
  var C = { ink: "#fcfbff", sub: "#c9c8e5", grid: "#555574", track: "#40405e", faint: "#77779c", accent: "#83e5f6", inset: "#353450", on: "#1d1d36", wrong: "#ff9385" };      // wrong: the coral the rank card already uses
  function line(x, y, x2, y2, color, w, opacity) { return '<line x1="' + x + '" y1="' + y + '" x2="' + x2 + '" y2="' + y2 + '" stroke="' + color + '" stroke-width="' + w + '" opacity="' + (opacity == null ? 1 : opacity) + '"/>'; }
  function text(x, y, t, size, color, anchor, opacity) { return '<text x="' + x + '" y="' + y + '" text-anchor="' + (anchor || "middle") + '" fill="' + color + '" font-size="' + size + '" opacity="' + (opacity == null ? 1 : opacity) + '">' + t + "</text>"; }
  function button(x, y, sign, down, off) {
    var color = down ? C.on : C.ink; if (down) y += 2;
    return '<g opacity="' + (off ? 0.32 : 1) + '"><rect x="' + (x - 20) + '" y="' + (y - 20) + '" width="40" height="40" rx="10" fill="' + (down ? C.accent : C.inset) + '" stroke="' + (down ? C.accent : C.grid) + '" stroke-width="1.2"/>' +
      '<path d="M' + (x - 7.6) + " " + y + "h15.2" + (sign > 0 ? "M" + x + " " + (y - 7.6) + "v15.2" : "") + '" stroke="' + color + '" stroke-width="2.4" stroke-linecap="round"/></g>';
  }
  // The big number and its unit, centered together: where it starts, its size, and its baseline.
  function big(t) {
    var n = Math.max(1, t.length), z = Math.min(76, 220 / (0.4 * n + 0.324)), unit = z * 0.405;
    return { size: z, unit: unit, x: 200 - (n * z * 0.4 + unit * 0.8 + 6) / 2, y: 48 + z * 20 / 76, wide: n * z * 0.4 };
  }
  function tone(set, wrong) { return wrong ? C.wrong : set ? C.ink : C.faint; }
  // at: the weight under the marker. pressed: the button that is down. typed: what is in the exact field while it is open. wrong: "weight", "reps" or both, "weight reps"
  function draw(s, at, pressed, typed, wrong) {
    var typing = typed != null, t = typing ? typed : format(s.weight), b = big(t), lo = lowest(s), hi = highest(s), pos = at / s.step, svg, j, x, seen, tenth;
    svg = button(53, 48, -1, pressed === "w-", s.weight <= lo) + button(347, 48, 1, pressed === "w+", s.weight >= hi);
    if (!typing) svg += text(b.x, b.y, t, b.size, tone(s.weightSet, /weight/.test(wrong)), "start");
    svg += text(b.x + b.wide + 6, b.y - 1, s.unit, b.unit, s.weightSet || typing ? C.sub : C.faint, "start");
    for (j = Math.floor(pos) - 12; j <= Math.floor(pos) + 12; j++) {
      if (j * s.step < lo - 1e-8 || j * s.step > hi + 1e-8) continue;
      x = 200 + (j - pos) * FEEL.pitch; seen = clamp((184 - Math.abs(200 - x)) / 44, 0, 1);
      if (!seen) continue;
      tenth = j % 5 === 0;
      svg += line(x, tenth ? 91 : 104.63, x, 120, tenth ? C.sub : C.faint, tenth ? 2 : 1.6, seen);
      if (tenth) svg += text(x, 145, format(j * s.step), 19, Math.abs(x - 200) < 1 ? C.accent : C.sub, "middle", seen);
    }
    svg += '<rect x="198.5" y="85" width="3" height="40" rx="1.5" fill="' + C.accent + '"/><path d="M194 81h12l-6 7Z" fill="' + C.accent + '"/>';
    svg += line(24, 163, 376, 163, C.track, 1.25) + text(33, 207, "REPS", 23, C.sub, "start");
    return svg + button(213, 201, -1, pressed === "r-", s.reps <= 1) + text(280, 215, s.reps, 53, tone(s.repsSet, /reps/.test(wrong))) + button(347, 201, 1, pressed === "r+", s.reps >= MAX_REPS);
  }

  // ---------- the control ----------
  // host: an empty element. first: { weight, weightSet, reps, repsSet, unit, step, min, max }. onEdit(state, "weight" | "reps"): the visitor changed it.
  // Setting the weight takes the reps shown under it too: people who did 5 were told to enter their reps with a 5 on the screen (Dec 2026).
  function mount(host, first, onEdit) {
    var s = Object.assign({}, first), at = s.weight, press = null, timer = 0, frame = 0, typing = false, wrong = "";
    var calm = global.matchMedia("(prefers-reduced-motion: reduce)");
    host.classList.add("rk-lift"); host.setAttribute("role", "group"); host.setAttribute("aria-label", "Weight lifted and reps");
    host.innerHTML = '<svg viewBox="0 0 400 240" aria-hidden="true" focusable="false"></svg>' +
      '<button type="button" data-part="w-" aria-label="Decrease weight"></button><button type="button" data-part="number"></button>' +
      '<div tabindex="0" role="slider" aria-label="Weight lifted" data-part="weight"></div><button type="button" data-part="w+" aria-label="Increase weight"></button>' +
      '<button type="button" data-part="r-" aria-label="Decrease reps"></button><div tabindex="0" role="spinbutton" aria-label="Reps" data-part="reps" aria-valuemin="1" aria-valuemax="' + MAX_REPS + '"></div><button type="button" data-part="r+" aria-label="Increase reps"></button>' +
      '<input type="text" class="rk-exact" inputmode="decimal" autocomplete="off" spellcheck="false" maxlength="7" aria-label="Exact weight lifted" hidden>';
    var svg = host.querySelector("svg"), exact = host.querySelector("input"), part = {};
    host.querySelectorAll("[data-part]").forEach(function (n) { n.classList.add("rk-zone"); part[n.dataset.part] = n; });

    function render() {
      svg.innerHTML = draw(s, at, press && press.id, typing ? exact.value : null, wrong);
      var lo = lowest(s), hi = highest(s), w = part.weight, r = part.reps, said = format(s.weight) + " " + s.unit;
      w.setAttribute("aria-valuemin", lo); w.setAttribute("aria-valuemax", hi); w.setAttribute("aria-valuenow", s.weight);
      w.setAttribute("aria-valuetext", said + (s.weightSet ? "" : ", not set yet"));
      r.setAttribute("aria-valuenow", s.reps); r.setAttribute("aria-valuetext", s.reps + (s.reps === 1 ? " rep" : " reps") + (s.repsSet ? "" : ", not set yet"));
      part.number.setAttribute("aria-label", s.weightSet ? "Type an exact weight" : "Use " + said);
      off("w-", s.weight <= lo); off("w+", s.weight >= hi); off("r-", s.reps <= 1); off("r+", s.reps >= MAX_REPS);
    }
    function off(id, yes) { part[id].setAttribute("aria-disabled", yes ? "true" : "false"); }
    function put(field, value) {      // theirs from now on, even when it is the number that was suggested
      if (s[field] === value && s[field + "Set"]) return;
      s[field] = value; s[field + "Set"] = true; if (field === "weight") s.repsSet = true;
      onEdit(Object.assign({}, s), field);
    }
    function rest() { cancelAnimationFrame(frame); at = s.weight; }
    // The number is chosen before the ruler finishes moving, so a quick "See where I rank" sends the final one.
    function settle(ms) {
      var from = at, to = s.weight, t0 = performance.now();
      cancelAnimationFrame(frame);
      if (from === to || calm.matches || !ms) { at = to; render(); return; }
      (function go(now) {
        var t = clamp((now - t0) / ms, 0, 1);
        at = t < 1 ? from + (to - from) * (1 - Math.pow(1 - t, 3)) : to; render();
        if (t < 1) frame = requestAnimationFrame(go);
      })(t0);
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
      rest();
      press = { id: id, on: this, button: this.tagName === "BUTTON", pointer: e.pointerId, x: e.clientX, y: e.clientY, k: k, dx: 0, speed: 0, moved: false, start: s[id], tap: (e.clientX - box.left) * k, since: now, last: now, was: Object.assign({}, s) };
      try { this.setPointerCapture(e.pointerId); } catch (x) {}
      if (press.button) { step(id); timer = setTimeout(again, FEEL.hold); }
    }
    function move(e) {
      var p = press; if (!p || e.pointerId !== p.pointer) return;
      if (p.button) { if (!p.left && Math.abs(e.clientY - p.y) > 5) p.left = e.timeStamp; return; }      // when the thumb set off: see cancelled()
      var dx = (e.clientX - p.x) * p.k, dy = (e.clientY - p.y) * p.k, now = e.timeStamp, dt = now - p.last;      // when the finger moved, not when a busy page heard of it
      if (!p.moved && Math.abs(dy) > 6 && Math.abs(dy) > Math.abs(dx)) return finish();      // on its way up or down the page
      if (!p.moved && Math.abs(dx) <= 4) return;
      p.moved = true;
      if (dx !== p.dx) {
        if (dt > 0) p.speed = dt > 90 ? 0 : 0.42 * p.speed + 0.58 * clamp((dx - p.dx) / dt, -FEEL.maxFlick, FEEL.maxFlick);
        p.dx = dx; p.last = now;
      }
      if (p.id === "weight") { at = clamp(p.start - dx * s.step / FEEL.pitch, lowest(p.was), highest(p.was)); put("weight", snap(at, s)); }
      else put("reps", wholeReps(p.start - dx / FEEL.repDrag));
      render();
    }
    function finish() {              // let go of the press, whatever ended it: nothing is left running
      var p = press; press = null; clearTimeout(timer);
      if (p && p.on.hasPointerCapture(p.pointer)) p.on.releasePointerCapture(p.pointer);
      if (p) { rest(); render(); }
      return p;
    }
    function up(e) {
      if (!press || e.pointerId !== press.pointer) return;
      move(e); if (!press) return;
      var from = at, p = finish(); if (p.button) return;
      if (p.id === "reps") { if (!p.moved) put("reps", s.reps); render(); return; }      // a tap on a suggested number: "yes, that one"
      at = from;
      put("weight", target({ start: p.start, dx: p.dx, tapX: p.moved ? null : p.tap, velocity: e.timeStamp - p.last < 75 && !calm.matches ? p.speed : 0 }, s));
      settle(p.moved ? FEEL.flick : FEEL.tap);
    }
    // The browser took the finger for a scroll, so it was never meant for this: back to what it was. A button held for a while was.
    function cancelled(e) {
      if (!press || e.pointerId !== press.pointer) return;
      var p = finish(); if (p.button && (p.left || e.timeStamp) - p.since > 1000) return;      // a real hold, let go into a scroll: keep it
      var field = p.id.charAt(0) === "w" ? "weight" : "reps", set = field + "Set";
      if (s[field] === p.was[field] && s[set] === p.was[set]) return;
      s = p.was; rest(); render(); onEdit(Object.assign({}, s), field);
    }

    // ---------- a weight between the marks: tap the number and type it ----------
    function layout() {
      var b = big(exact.value), u = host.clientWidth / 400;
      exact.style.cssText = "left:" + (b.x - 3) * u + "px;top:" + (b.y - 0.8 * b.size) * u + "px;width:" + (b.wide + 6) * u + "px;height:" + 0.88 * b.size * u + "px;padding:0 " + 3 * u + "px;font-size:" + b.size * u + "px;line-height:" + 0.88 * b.size * u + "px";
    }
    function type() {
      rest(); typing = true;
      exact.value = format(s.weight); exact.hidden = false; layout(); render(); exact.focus({ preventScroll: true }); exact.select();
    }
    function close() {
      if (!typing) return;
      typing = false; exact.hidden = true; settle(FEEL.flick);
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
    function stop() { finish(); close(); rest(); render(); }
    global.addEventListener("blur", finish);
    document.addEventListener("visibilitychange", function () { if (document.hidden) finish(); });
    global.addEventListener("resize", function () { if (typing) layout(); });
    render();
    return {
      // From the form: another test, the other unit, a set brought back. glide: only the suggestion moved, so the ruler slides there.
      set: function (next, glide) { finish(); typing = false; exact.hidden = true; var from = at; s = Object.assign({}, next); rest(); if (glide) { at = from; settle(FEEL.flick); } else render(); },
      stop: stop,
      wrong: function (field) { if (wrong !== field) { wrong = field; render(); } },
      part: function (field) { return part[field]; }
    };
  }

  var api = { FEEL: FEEL, MAX_REPS: MAX_REPS, format: format, wholeReps: wholeReps, snap: snap, adjacent: adjacent, target: target, draw: draw, mount: mount };
  global.RankLift = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window === "undefined" ? globalThis : window);

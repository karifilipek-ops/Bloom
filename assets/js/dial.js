/* Bodymath: the ruler for choosing a number with a thumb. On "Where Do You Rank?" and the 1-Rep Max page it has a stepper for reps under it (or,
   for bodyweight, one for age); on Muscle Gain Potential it stands alone, once for each measurement and once for the years of training.
   Tony's approved "01D, option C" (Dec 2026): the drawing's coordinates and the movement's timings are his reference's.
   mount() is the control: it holds a number (and reps) and says when the visitor changes one. The page owns the form, the units and the rules.
   attach() is mount() for a calculator page: it keeps the page's own hidden boxes and buttons saying the same as the ruler.
   How it looks is dial.css. The drawing also stands in each page's HTML, so it is there before this file is: node tools/dial/draw.js.

   The state, s:  weight: the ruler's number, whatever it measures. reps: leave it out for a ruler alone. unit, step, min, max.
   weightSet / repsSet: whether that number is the visitor's own. Until it is, it is a suggestion: dim, and it doesn't count.
   Only when it isn't a plain number with a unit:
     major   how many steps from one numbered mark to the next (5)          fine   thin marks to a step, when a step is a long way (1)
     pitch   how far apart two steps are (FEEL.pitch)                       whole  places kept before the point, so the number stays put (3)
     shown(n)  the big number as text     label(n)  a mark's number         say(n)  as it is read out
     centre  the text the number is centered as: 5'10" then grows to the right of 5'9" and nothing else moves          mark   size of the unit (.405)
     keep    the same for a number with a point: 9.9 to 10.0 grows to the left of it, 9.3 to 9.25 to the right
     words   the number is one of these, by its place in the list           fixed  can't be typed
     name, group, what   what it is called: "Weight lifted", "Weight lifted and reps", "weight"          minReps (1), maxReps (12)
     row     the stepper counts something else (reps still holds the number): { name: "Age", what: "age", word: "years old" }. It is a question of its
             own, so setting the ruler doesn't set it, and it goes by quickly, dragged or held, and can be typed: there are a lot of ages */
(function (global) {
  "use strict";
  var Haptics = global.Haptics || require("./haptics.js");

  // ---------- how it moves: change the feel here ----------
  var FEEL = {
    pitch: 16,             // ruler sensitivity: how far apart two marks are, in the drawing's units (400 across). Bigger is slower and finer
    repDrag: 48,           // how far to drag across the rep number for one rep
    rowDrag: 10,           // and across an age for one year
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
  function pitch(s) { return s.pitch || FEEL.pitch; }
  function most(s) { return s.maxReps || MAX_REPS; }
  function least(s) { return s && s.minReps || 1; }
  function counted(s) { return s.row ? s.row.word : s.reps === 1 ? "rep" : "reps"; }
  function clamp(x, lo, hi) { return Math.min(hi, Math.max(lo, x)); }
  function format(x) { return String(Number(x.toFixed(6))); }
  function wholeReps(x, s) { return clamp(Math.round(x), least(s), s && s.maxReps || MAX_REPS); }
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
  function numbered(a, b, s) {      // from a to b, is a numbered mark (every fifth, mostly) reached or passed?
    var five = (s.major || 5) * s.step, lo = Math.min(a, b), hi = Math.max(a, b);
    return b > a ? Math.floor(hi / five + 1e-9) > Math.floor(lo / five + 1e-9) : Math.ceil(lo / five - 1e-9) < Math.ceil(hi / five - 1e-9);
  }
  // How long a let-go takes. It eases out as a cube, which sets off at 3 x distance / time: so this is the time that sets off at the finger's speed.
  function coast(from, to, velocity, s) {
    var d = (from - to) / s.step * pitch(s), v = clamp(velocity, -FEEL.maxFlick, FEEL.maxFlick);
    return v * d > 0 && Math.abs(v) > FEEL.minFlick ? clamp(3 * d / v, FEEL.coastMin, FEEL.coastMax) : FEEL.snap;
  }
  function adjacent(weight, dir, s) {
    var q = weight / s.step;
    return snap((dir > 0 ? Math.floor(q + 1e-9) + 1 : Math.ceil(q - 1e-9) - 1) * s.step, s);
  }
  // Where a gesture ends: go.tapX (a tap, in the drawing's units), or go.dx (a drag) with go.velocity.
  function target(go, s) {
    if (go.tapX != null) return Math.abs(go.tapX - 200) < 5 ? go.start : snap(go.start + (go.tapX - 200) * s.step / pitch(s), s);
    var v = go.velocity || 0, on = Math.abs(v) > FEEL.minFlick ? FEEL.momentum * FEEL.pitch / pitch(s) * clamp(v, -FEEL.maxFlick, FEEL.maxFlick) : 0;
    return snap(go.start - (go.dx / pitch(s) + on) * s.step, s);
  }

  // ---------- the drawing: 400 x 252, or 400 x 166 without the reps ----------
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
  function big(t, s) {
    if (s.words) return { size: 46, unit: 0, gap: 0, x: 74, y: 60.4, wide: 252 };
    var n = Math.max(0.4, ems(t)), u = s.unit.length, mark = s.mark || 0.405, z = Math.min(78, 220 / (n + mark * 0.4 * u)), unit = z * mark, mid = s.centre && n < 2.2 ? ems(s.centre) : n, gap = u ? 6 : 0, out = 0;
    if (s.keep && n < 2.2) { mid = ems(s.keep); out = 0.4 * ((t + ".").indexOf(".") - s.keep.indexOf(".")); }
    return { size: z, unit: unit, gap: gap, x: 200 - (mid * z + unit * 0.4 * u + gap) / 2 - out * z, y: 48 + z * 21 / 78, wide: n * z };
  }
  function em(ch) { return ch === "'" || ch === '"' ? 0.26 : 0.4; }      // how wide a character stands, in sizes of the type: a foot or inch mark is mostly air
  function ems(t) { return t.split("").reduce(function (sum, ch) { return sum + em(ch); }, 0); }
  /* The weight's own layout: a place for every digit, that no weight on the ruler moves. Three places before the point; after it, as many as a
     mark can have (kg goes in 2.5s, so 105 is 105.0). It is big()'s arithmetic, so a three-figure weight stands where it always has. */
  function places(weight, s) {      // a weight, or one being typed
    if (s.shown && typeof weight !== "string") return s.shown(weight);
    var t = (typeof weight === "string" ? weight : format(weight)).split("."), f = Math.max((format(s.step).split(".")[1] || "").length, (t[1] || "").length), whole = t[0];
    while (whole.length < (s.whole || 3)) whole = " " + whole;
    return whole + (f ? "." + ((t[1] || "") + "000000").slice(0, f) : "");
  }
  // The stepper's number and word, centered together. The word has a fixed place, so 9 to 10 reps grows to the left and nothing else moves.
  function row(s) {
    if (!s.row) return { end: 185.4, word: 191.4, size: 54, y: 222.5, wide: 43.2 };
    var wide = 0.4 * 54 * String(most(s)).length, end = 200 - (wide + 10 + 0.4 * 28 * s.row.word.length) / 2 + wide;
    return { end: end, word: end + 10, size: 54, y: 222.5, wide: wide };
  }
  function tone(set, wrong) { return wrong ? C.wrong : set ? C.ink : C.faint; }
  // Everything but the weight, which is Wheels'. at: the weight under the marker. pressed: the button that is down. wrong: "weight", "reps" or both, "weight reps"
  // typed: the stepper's number is being typed, so the field shows it
  function draw(s, at, pressed, wrong, typed) {
    var lo = lowest(s), hi = highest(s), fine = s.fine || 1, gap = pitch(s) / fine, every = (s.major || 5) * fine, pos = at / s.step * fine, reach = Math.ceil(190 / gap), svg, j, n, x, seen, tenth;
    svg = button(KEY.left, KEY.weight, -1, pressed === "w-", s.weight <= lo) + button(KEY.right, KEY.weight, 1, pressed === "w+", s.weight >= hi);
    for (j = Math.floor(pos) - reach; j <= Math.floor(pos) + reach; j++) {
      n = j * s.step / fine; if (n < Math.min(lo, s.edge || lo) - 1e-8 || n > hi + 1e-8) continue;
      x = 200 + (j - pos) * gap; seen = clamp((190 - Math.abs(200 - x)) / 44, 0, 1);
      if (!seen) continue;
      tenth = j % every === 0;
      svg += line(x, tenth ? 94 : 107.4, x, 123, tenth ? C.sub : C.faint, tenth ? 2 : 1.6, seen);
      if (tenth) svg += text(x, 148.5, s.label ? s.label(n) : format(n), 20, Math.abs(x - 200) < 1 ? C.accent : C.sub, "middle", s.words ? clamp(seen - (4 * s.label(n).length - 8) / 44, 0, 1) : seen);      // a long name is gone before the edge cuts it
    }
    svg += '<rect x="198.5" y="88" width="3" height="40" rx="1.5" fill="' + C.accent + '"/><path d="M194 84h12l-6 7Z" fill="' + C.accent + '"/>';
    if (s.reps == null) return svg;
    svg += line(24.5, 166.5, 375.5, 166.5, C.track, 1.25) + button(KEY.left, KEY.reps, -1, pressed === "r-", s.reps <= least(s)) + button(KEY.right, KEY.reps, 1, pressed === "r+", s.reps >= most(s));
    var r = row(s);
    return svg + (typed ? "" : text(+r.end.toFixed(2), r.y, s.reps, r.size, tone(s.repsSet, /reps/.test(wrong)), "end")) + text(+r.word.toFixed(2), r.y, counted(s), 28, s.repsSet || typed ? C.sub : C.faint, "start");
  }
  // The whole of it as it stands before anything is touched, for a page's HTML: the same picture mount() opens with.
  function still(s) {
    var t = places(s.weight, s), b = big(t, s), ink = tone(s.weightSet), svg = "";
    if (s.words) svg = text(b.x + b.wide / 2, b.y, s.words[s.weight], b.size, ink);
    else t.split("").forEach(function (ch, i) { if (ch !== " ") svg += text(+(b.x + (ems(t.slice(0, i)) - (0.4 - em(ch)) / 2) * b.size).toFixed(3), +b.y.toFixed(3), ch, +b.size.toFixed(3), ink, "start"); });
    if (s.unit) svg += text(+(b.x + b.wide + b.gap).toFixed(3), +(b.y - 1).toFixed(3), s.unit, +b.unit.toFixed(3), s.weightSet ? C.sub : C.faint, "start");
    return '<svg viewBox="0 0 400 ' + tall(s) + '" aria-hidden="true" focusable="false"><g>' + draw(s, s.weight) + "</g><g>" + svg + "</g></svg>";
  }
  function tall(s) { return s.reps == null ? 166 : 252; }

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
    function build(t, s, b) {      // t: what stands in each column. Words are one column, with room under the line for a y; a foot mark stands above the digits
      var had = {}, point = (t.join("") + ".").indexOf("."), rim = 0.045 * b.size, foot = s.words ? 0.16 * b.size : 0, head = s.shown ? 0.08 * b.size : 0, high = 0.563 * b.size + 2 * rim + foot + head, left = b.x;
      cols.forEach(function (c) { had[c.place] = c.ch; });
      g.textContent = ""; cols = [];
      t.forEach(function (ch, i) {
        var wide = s.words ? b.wide : em(ch) * b.size, box = add(g, "svg", { x: left, y: b.y - high + rim + foot, width: wide, height: high, "font-size": b.size, style: "overflow:hidden" }), c = { place: s.shown ? i : point - i, high: high, face: [] };
        [0, 1].forEach(function () { c.face.push({ node: add(box, "text", s.words ? { x: wide / 2, y: high - rim - foot, "text-anchor": "middle" } : { x: (wide - 0.4 * b.size) / 2, y: high - rim }), ch: "" }); }); left += wide;
        still(c, had[c.place] || " "); cols.push(c);
      });
      unit = add(g, "text", { "font-size": b.unit || 0 }); unit.textContent = s.unit;
    }
    return {
      // field: where the exact field stands, while it is open (see fieldAt)
      show: function (weight, s, wrong, field, roll) {
        var said = s.words ? s.words[weight] : places(weight, s), t = s.words ? [said] : said.split(""), b = big(said, s), key = [t.length, t.indexOf("."), s.unit].join(), now = performance.now(), dir = weight < last ? -1 : 1;
        if (key !== shape) { build(t, s, b); shape = key; }
        cols.forEach(function (c, i) {
          var ch = t[i], to;
          if (ch === c.ch) { if (!roll && c.moving) still(c, ch); return; }
          if (!roll) return still(c, ch);
          to = c.to + dir; if (Math.abs(to - c.at) < 1 && (c.on[to] || "") !== ch) to += dir;      // a digit in sight is never swapped for another
          c.on[to] = c.ch = ch; c.from = Math.abs(to - c.at) > FEEL.lag ? to - dir * FEEL.lag : c.at; c.to = to; c.since = now; c.moving = true;
        });
        last = weight;
        cols.forEach(function (c) { c.face[0].node.parentNode.setAttribute("visibility", field ? "hidden" : "visible"); });
        g.setAttribute("fill", tone(s.weightSet, /weight/.test(wrong)));
        unit.setAttribute("fill", s.weightSet || field ? C.sub : C.faint); unit.setAttribute("y", b.y - 1);
        unit.setAttribute("x", (field ? field.x + field.wide : b.x + b.wide) + b.gap);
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
    var t = places(typed, s); if (/\.$/.test(typed) && t.indexOf(".") < 0) t += ".";      // "227." on its way to 227.5
    var b = big(t, s), blank = Math.min((s.whole || 3) - 1, t.length - t.trim().length) * 0.4 * b.size;      // empty: the caret waits in the ones
    return { x: b.x + blank, y: b.y, size: b.size, wide: b.wide - blank };
  }

  // ---------- the control ----------
  // host: an empty element. first: { weight, weightSet, reps, repsSet, unit, step, min, max }. onEdit(state, "weight" | "reps"): the visitor changed it.
  // Setting the weight takes the reps shown under it too: people who did 5 were told to enter their reps with a 5 on the screen (Dec 2026).
  // onPage: it stands on a page that scrolls, under results that go away when an answer changes. So a finger is only believed once it lifts: a scroll
  // that starts on it changes nothing and says nothing, and - and + wait for the tap or the hold, like the site's other steppers (calc.js).
  function mount(host, first, onEdit, onPage) {
    var s = Object.assign({}, first), at = s.weight, press = null, untold = "", timer = 0, frame = 0, typing = "", typeRow = false, wrong = "";      // typing: "weight" or "reps", the one in the field
    var shown = s.weight, glide = null;      // shown: the weight the big number says. glide: the ruler moving by itself, and where to
    var calm = global.matchMedia("(prefers-reduced-motion: reduce)"), what = s.what || "weight", name = s.name || "Weight lifted", IDS = ["w-", "w+", "weight"].concat(s.reps == null ? [] : ["r-", "r+", "reps"]);
    host.classList.add("dial"); host.setAttribute("role", "group"); host.setAttribute("aria-label", s.group || (s.reps == null ? name : "Weight lifted and reps"));
    host.innerHTML = '<svg viewBox="0 0 400 ' + tall(s) + '" aria-hidden="true" focusable="false"><g></g><g></g></svg>' +
      '<button type="button" data-part="w-" aria-label="Decrease ' + what + '"></button><button type="button" data-part="number"></button>' +
      '<div tabindex="0" role="slider" aria-label="' + name + '" data-part="weight"></div><button type="button" data-part="w+" aria-label="Increase ' + what + '"></button>' +
      (s.reps == null ? "" : '<button type="button" data-part="r-" aria-label="Decrease ' + (s.row ? s.row.what : "reps") + '"></button><div tabindex="0" role="spinbutton" aria-label="' + (s.row ? s.row.name : "Reps") + '" data-part="reps" aria-valuemin="' + least(s) + '" aria-valuemax="' + most(s) + '"></div><button type="button" data-part="r+" aria-label="Increase ' + (s.row ? s.row.what : "reps") + '"></button>') +
      '<input type="text" class="dial-exact" inputmode="decimal" autocomplete="off" spellcheck="false" maxlength="7" aria-label="Exact ' + name.charAt(0).toLowerCase() + name.slice(1) + '" hidden>';
    var svg = host.querySelector("svg"), wheels = Wheels(svg.lastChild), exact = host.querySelector("input"), part = {};
    host.querySelectorAll("[data-part]").forEach(function (n) { n.classList.add("dial-zone"); part[n.dataset.part] = n; });

    /* The ruler (at), the big number (shown) and what is felt all come from here, in one go, so they can't drift apart. Dragging, the number is
       the form's own. Coasting, the form already has the last number, and the big one says each mark as it passes. */
    function paint(roll) {
      var next = s.weight, dir;
      if (glide && glide.follow) { next = snap(at, s); dir = glide.to - shown; if ((next - shown) * dir <= 0) next = shown; }
      if (roll && next !== shown && (press ? press.id === "weight" && press.finger : glide && glide.felt)) Haptics.tick(numbered(shown, next, s));
      shown = next; ink(roll && !typing && !calm.matches);
    }
    function ink(roll) {
      svg.firstChild.innerHTML = draw(s, at, press && press.id, wrong, typing === "reps");
      wheels.show(shown, s, wrong, typing === "weight" ? fieldAt(exact.value, s) : null, roll);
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
      var lo = lowest(s), hi = highest(s), w = part.weight, r = part.reps, said = s.say ? s.say(s.weight) : format(s.weight) + " " + s.unit;
      w.setAttribute("aria-valuemin", lo); w.setAttribute("aria-valuemax", hi); w.setAttribute("aria-valuenow", s.weight);
      w.setAttribute("aria-valuetext", said + (s.weightSet ? "" : ", not set yet"));
      if (r) r.setAttribute("aria-valuenow", s.reps); if (r) r.setAttribute("aria-valuetext", s.reps + " " + counted(s) + (s.repsSet ? "" : ", not set yet"));
      part.number.setAttribute("aria-label", s.weightSet ? "Type an exact " + what : "Use " + said); part.number.hidden = !!(s.fixed && s.weightSet);
      off("w-", s.weight <= lo); off("w+", s.weight >= hi); if (r) { off("r-", s.reps <= least(s)); off("r+", s.reps >= most(s)); }
      if (roll) wake();
    }
    function off(id, yes) { part[id].setAttribute("aria-disabled", yes ? "true" : "false"); }
    function put(field, value) {      // theirs from now on, even when it is the number that was suggested
      if (s[field] === value && s[field + "Set"]) return;
      delete s.edge; s[field] = value; s[field + "Set"] = true; if (field === "weight" && s.reps != null && !s.row) s.repsSet = true;
      tell(field);
    }
    function tell(field) { if (onPage && press && press.finger) untold = field; else { untold = ""; onEdit(Object.assign({}, s), field); } }
    function told() { if (untold) tell(untold); }      // the finger is off: what it chose stands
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
      if (id.charAt(0) === "r") put("reps", wholeReps(s.reps + dir, s)); else put("weight", adjacent(s.weight, dir, s));
      settle(FEEL.button);
    }
    function again() {
      if (!press || part[press.id].getAttribute("aria-disabled") === "true") return;
      step(press.id); later();
    }
    function choose(p) { if (p.finger && (onPage || p.id.charAt(0) === "w")) Haptics.tick(); step(p.id); }      // the first step of a press
    function later() {
      timer = setTimeout(again, press.id.charAt(0) === "r" && !s.row ? FEEL.repsEvery : performance.now() - press.since > FEEL.fastAfter ? FEEL.weightFast : FEEL.weightEvery);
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
      if (press.button) { press.waits = !!onPage && press.finger; if (!press.waits) choose(press); timer = setTimeout(press.waits ? function () { press.waits = false; choose(press); later(); } : again, FEEL.hold); }
      else if (caught) { tell("weight"); render(true); }
    }
    function move(e) {
      var p = press; if (!p || e.pointerId !== p.pointer) return;
      if (p.button) { if (!p.left && Math.abs(e.clientY - p.y) > 5) p.left = e.timeStamp; return; }      // when the thumb set off: see cancelled()
      var dx = (e.clientX - p.x) * p.k, dy = (e.clientY - p.y) * p.k, now = e.timeStamp, dt = now - p.last;      // when the finger moved, not when a busy page heard of it
      if (!p.moved && Math.abs(dy) > 6 && Math.abs(dy) > Math.abs(dx)) { finish(); if (p.caught) undo(p); if (feels && p.id === "weight" && p.finger) follow(e); return; }      // on its way up or down the page
      if (!p.moved && Math.abs(dx) <= 4) return;
      p.moved = true;
      if (dx !== p.dx) {
        if (dt > 0) p.speed = dt > 90 ? 0 : 0.42 * p.speed + 0.58 * clamp((dx - p.dx) / dt, -FEEL.maxFlick, FEEL.maxFlick);
        p.dx = dx; p.last = now;
      }
      if (p.id === "weight") { at = clamp(p.start - dx * s.step / pitch(s), lowest(p.was), highest(p.was)); put("weight", under(at, s)); }
      else put("reps", wholeReps(p.start - dx / (s.row ? FEEL.rowDrag : FEEL.repDrag), s));
      render(true);
    }
    /* iPhone: the unseen switch over the ruler (haptics.js) may keep a scroll that starts on it from Safari. When Safari does scroll it cancels
       the finger at once and none of this runs; when it doesn't, the page follows the finger from here, and glides to a stop. */
    function follow(e) {
      var id = e.pointerId, from = e.clientY, y = from, last = e.timeStamp, speed = 0, going = false;
      function at(e) {
        if (e.pointerId !== id) return;
        if (!going && Math.abs(e.clientY - from) < 14) { y = e.clientY; last = e.timeStamp; return; }      // Safari has had its chance by then
        var dy = y - e.clientY, dt = e.timeStamp - last; going = true;
        if (dt > 0) speed = 0.4 * speed + 0.6 * dy / dt;
        y = e.clientY; last = e.timeStamp; global.scrollBy({ top: dy, behavior: "instant" });
      }
      function end(e) {
        if (e.pointerId !== id) return;
        global.removeEventListener("pointermove", at); global.removeEventListener("pointerup", end); global.removeEventListener("pointercancel", end);
        if (e.type !== "pointerup" || !going || e.timeStamp - last > 60 || calm.matches) return;
        var was = performance.now(), stop = false, halt = function () { stop = true; }; global.addEventListener("pointerdown", halt, { once: true, capture: true });
        requestAnimationFrame(function glide(now) {
          var dt = Math.min(40, now - was); was = now; speed *= Math.pow(0.997, dt);
          if (stop || Math.abs(speed) < 0.03) return global.removeEventListener("pointerdown", halt, true);
          global.scrollBy({ top: speed * dt, behavior: "instant" }); requestAnimationFrame(glide);
        });
      }
      global.addEventListener("pointermove", at); global.addEventListener("pointerup", end); global.addEventListener("pointercancel", end);
    }
    function finish() {              // let go of the press, whatever ended it: nothing is left running
      var p = press; press = null; clearTimeout(timer);
      if (p && p.on.hasPointerCapture(p.pointer)) p.on.releasePointerCapture(p.pointer);
      if (p) { if (p.id === "weight") settle(FEEL.snap); else render(true); }
      return p;
    }
    function quit() { finish(); told(); }      // the press ended some other way
    function up(e) {
      if (!press || e.pointerId !== press.pointer) return;
      move(e); if (!press) return;
      var p = finish(), box = p.on.getBoundingClientRect(), speed, to;
      if (p.button) { if (p.waits && e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom) choose(p); return told(); }
      told();
      if (p.id === "reps") { if (!p.moved) { typeRow = !!s.row && s.repsSet; put("reps", s.reps); } render(); return; }      // a tap on a suggested number: "yes, that one". On an age of theirs: type it
      speed = p.moved && e.timeStamp - p.last < 75 && !calm.matches ? p.speed : 0;
      to = p.moved && Math.abs(speed) <= FEEL.minFlick || p.caught && !p.moved ? s.weight : target({ start: p.start, dx: p.dx, tapX: p.moved ? null : p.tap, velocity: speed }, s);
      if (!p.moved && p.finger && to !== s.weight) Haptics.tick();      // a tap on a mark is one choice, so one tick
      put("weight", to);
      settle(p.moved ? coast(at, to, speed, s) : FEEL.tap, true, p.moved && p.finger);
    }
    function undo(p) { s = Object.assign({}, p.was); untold = ""; settle(FEEL.snap); if (!onPage) tell("weight"); }
    // The browser took the finger for a scroll, so it was never meant for this: back to what it was. A button held for a while was.
    function cancelled(e) {
      if (!press || e.pointerId !== press.pointer) return;
      var p = finish(); if (p.button && (p.left || e.timeStamp) - p.since > 1000) return told();      // a real hold, let go into a scroll: keep it
      var field = p.id.charAt(0) === "w" ? "weight" : "reps", set = field + "Set";
      if (s[field] === p.was[field] && s[set] === p.was[set]) return;
      if (field === "weight") return undo(p);
      s = p.was; untold = ""; render(true); if (!onPage) tell(field);
    }

    // ---------- a weight between the marks, or an age: tap the number and type it ----------
    function layout() {
      var r = row(s), b = typing === "reps" ? { x: r.end - r.wide, y: r.y, size: r.size, wide: r.wide } : fieldAt(exact.value, s), u = host.clientWidth / 400;
      // 0.74 of the type's size down is where a box this tall (0.88) puts VT323's baseline: the typed number stands exactly on the drawn one
      exact.style.cssText = "left:" + (b.x - 3) * u + "px;top:" + (b.y - 0.74 * b.size) * u + "px;width:" + (b.wide + 6) * u + "px;height:" + 0.88 * b.size * u + "px;padding:0 " + 3 * u + "px;font-size:" + b.size * u + "px;line-height:" + 0.88 * b.size * u + "px";
    }
    function type(field) {
      rest(); typing = field;
      var a = field === "reps" ? s.row.name : name; exact.setAttribute("aria-label", "Exact " + a.charAt(0).toLowerCase() + a.slice(1));
      exact.maxLength = field === "reps" ? String(most(s)).length : 7; exact.inputMode = field === "reps" ? "numeric" : "decimal";
      exact.value = format(s[field]); exact.hidden = false; layout(); render(); exact.focus({ preventScroll: true }); exact.select();
    }
    function close() {
      if (!typing) return;
      typing = ""; exact.hidden = true; paint(); settle(FEEL.settle);
    }
    exact.addEventListener("input", function () {
      var t = exact.value.replace(/,/g, ".").replace(/[^\d.]/g, "").replace(/\./g, function (d, i, all) { return all.indexOf(".") === i ? d : ""; }), n = parseFloat(t);
      if (typing === "reps") { t = t.replace(/\D/g, ""); n = +t; }
      if (t !== exact.value) exact.value = t;
      if (typing === "reps") {      // "5" on its way to 52 is not an age yet
        if (n >= least(s) && n <= most(s)) put("reps", n); else if (s.repsSet) { s.repsSet = false; tell("reps"); }
        layout(); return render();
      }
      if (n > 0) put("weight", n); else if (s.weightSet) { s.weightSet = false; tell("weight"); }      // emptied: nothing to rank
      layout(); render();
    });
    exact.addEventListener("blur", function () { close(); });
    part.number.addEventListener("click", function () { if (s.weightSet) { if (!s.fixed) type("weight"); } else { put("weight", s.weight); render(); } });

    if (s.row) part.reps.addEventListener("click", function () { if (typeRow) type("reps"); typeRow = false; });      // on the click: an iPhone brings its keyboard up for nothing else

    // ---------- keys ----------
    function key(e) {
      var id = this.dataset.part, by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -5, PageUp: 5 }[e.key], end = e.key === "End" ? 1 : e.key === "Home" ? -1 : 0, w = s.weight, n;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        if (!s[id + "Set"]) { put(id, s[id]); render(); } else if ((id === "weight" ? !s.fixed : s.row) && !e.repeat) type(id);
        return;
      }
      if (!by && !end) return;
      e.preventDefault(); quit();
      if (id === "reps") put("reps", end ? (end > 0 ? most(s) : least(s)) : wholeReps(s.reps + by, s));
      else {
        if (end) w = end > 0 ? highest(s) : lowest(s); else for (n = Math.abs(by); n--;) w = adjacent(w, by, s);
        put("weight", w);
      }
      settle(FEEL.button);
    }

    IDS.forEach(function (id) {
      var n = part[id];
      n.addEventListener("pointerdown", down); n.addEventListener("pointermove", move); n.addEventListener("pointerup", up);
      n.addEventListener("pointercancel", cancelled); n.addEventListener("lostpointercapture", function (e) { if (press && e.pointerId === press.pointer) quit(); });
      n.addEventListener("contextmenu", function (e) { e.preventDefault(); });
      if (n.tagName === "BUTTON") n.addEventListener("click", function (e) { if (!e.detail && n.getAttribute("aria-disabled") !== "true") step(id); });      // a key or a screen reader: a finger's press has been counted
      else n.addEventListener("keydown", key);
    });
    // iPhone: see haptics.js. The tick comes as the finger lifts, so not after a hold, nor from a button that is off.
    (onPage && s.reps != null ? ["w-", "w+", "r-", "r+"] : ["w-", "w+"]).forEach(function (id) {
      var since = 0, dead = false;
      part[id].addEventListener("pointerdown", function (e) { since = e.timeStamp; dead = this.getAttribute("aria-disabled") === "true"; }, true);
      Haptics.button(part[id], function () { return dead || performance.now() - since > FEEL.hold; });
    });
    var feels = Haptics.strip(part.weight, function (e) { down.call(part.weight, e); });
    function stop() { quit(); close(); rest(); render(); }
    global.addEventListener("blur", quit);
    document.addEventListener("visibilitychange", function () { if (document.hidden) quit(); });
    global.addEventListener("resize", function () { if (typing) layout(); });
    render();
    return {
      // From the form: another test, the other unit, a set brought back. slide: only the suggestion moved, so the ruler slides there, and marks
      // that a new lowest number takes away (edge) leave with the slide, not before it.
      set: function (next, slide) { finish(); untold = ""; typing = ""; exact.hidden = true; var from = at, edge = lowest(s); s = Object.assign({}, next); rest(); if (slide) { s.edge = edge; at = from; settle(FEEL.settle); } else render(); },
      stop: stop,
      wrong: function (field) { if (wrong !== field) { wrong = field; ink(true); } },
      part: function (field) { return part[field]; },
      says: function (field) { return field === "weight" ? s.say ? s.say(s.weight) : places(s.weight, s).trim() + " " + s.unit : s.reps + " " + counted(s); }      // as it stands on the screen
    };
  }

  /* A ruler on a calculator page. The page's own boxes stay in it, unseen: they hold the answer, so saving, units, "Next up" and Back work as before.
     how.now(): the state the boxes say. how.put(state, field): write one back. how.boxes: what to listen to. The ruler goes red when its field does;
     how.wrong(), when only part of it is to: "weight", "reps" or both. */
  function attach(host, how) {
    var writing = false, was = "", field = host.closest(".field");
    var dial = mount(host, how.now(), function (now, part) { writing = true; how.put(now, part); writing = false; was = key(how.now()); red(); }, true);
    function red() { dial.wrong(!field.classList.contains("field-invalid") ? "" : how.wrong ? how.wrong() : "weight reps"); }
    function key(s) { return [s.weight, s.weightSet, s.reps, s.repsSet, s.unit, s.min, s.max].join(); }
    function sync(slide) { var s = how.now(), k = key(s); if (writing || k === was) return; was = k; var old = dial.says("weight"); dial.set(s, slide === true); reword(old, dial.says("weight")); }
    // An error that offers the dim number ("If 5'9\" is right, tap it.") keeps offering the one on the screen, after a change of units or gender.
    function reword(old, now) {
      if (!field.classList.contains("field-invalid")) return;
      field.closest("form").querySelectorAll(".form-error").forEach(function (e) {
        var walk = document.createTreeWalker(e, 4), n; while ((n = walk.nextNode())) n.data = n.data.replace(old.replace(/ /g, "\u00a0"), function () { return now.replace(/ /g, "\u00a0"); });
      });
    }
    was = key(how.now());
    how.boxes.forEach(function (b) { ["input", "click"].forEach(function (t) { b.addEventListener(t, function () { sync(); }); }); });
    global.addEventListener("pageshow", function () { sync(); });      // Back: the browser fills boxes in without a word
    new MutationObserver(red).observe(field, { attributes: true, attributeFilter: ["class"] });
    return { sync: sync, says: dial.says };
  }
  function tell(box, value) { box.value = value; box.dispatchEvent(new Event("input", { bubbles: true })); }      // write in a hidden box as a hand would

  var api = { FEEL: FEEL, MAX_REPS: MAX_REPS, format: format, wholeReps: wholeReps, snap: snap, adjacent: adjacent, under: under, numbered: numbered, coast: coast, places: places, target: target, draw: draw, still: still, mount: mount, attach: attach, tell: tell };
  global.Dial = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window === "undefined" ? globalThis : window);

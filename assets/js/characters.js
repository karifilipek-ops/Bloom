// Profile characters: Tiny, Kiki and Oobi, as layered pixel art (front view).
//
// Each character is a grid of letters. A letter is a colour ROLE (outline, hair, skin, ...), not a colour, so a colour
// option just swaps the palette for a role: every hair/shirt/shorts/body combination comes from one grid.
// Shape options (Oobi's antenna tip) replace a few rows. The eyes are a separate face layer, so the six expressions
// (neutral, blink, effort, happy, surprised, tired) are drawn over any combination.
//
// Tiny is the same artwork as the footer Tiny (assets/js/tiny/, front view), split into roles. Kiki and Oobi are drawn
// from their reference sheets at the sheets' own pixel size, so each character keeps the detail of its reference.
//
// Clothing: items live in assets/js/character-items.js (one entry per item, see the format there). Adding an item
// needs no change to this file. A saved character is { id, options: {hair: "blonde", ...}, items: {hat: "item-id", ...} }.
//
// Rendering: drawn at native size on a <canvas>, then enlarged by a whole number of screen pixels per art pixel,
// so it stays crisp at any size (BMCharacters.mount picks the largest crisp size that fits).
(function () {
  var EYE = "#100c09";                                   // eye colour, same as the footer Tiny's expressions
  var EXPRESSIONS = ["neutral", "blink", "effort", "happy", "surprised", "tired"];
  var SLOTS = ["hat", "top", "bottom", "shoes"];

  var CHARACTERS = {
    tiny: {
      name: "Tiny", w: 32, h: 48,
      face: "S", eyes: [[12, 15, 2, 4], [19, 15, 2, 4]], mouth: [16, 21, 2, 2],   // mouth: only for "surprised", as on his sheet
      palette: { O: "#0b0a0a", H: "#4e1b01", h: "#2a0a02", S: "#f8ab69", s: "#a26f40", T: "#252525", t: "#121111",
                 P: "#b5a062", p: "#8d7a38", W: "#ffffff" },
      options: {
        hair: { label: "Hair", default: "brunette", choices: [
          { id: "brunette", label: "Brunette", swatch: "#6b2a12", colors: { H: "#4e1b01", h: "#2a0a02" } },
          { id: "blonde", label: "Blonde", swatch: "#f3ecc2", colors: { H: "#f3ecc2", h: "#d8cd96" } },
          { id: "black", label: "Black", swatch: "#2a292d", colors: { H: "#2a292d", h: "#141316" } } ] },
        shirt: { label: "Shirt", default: "black", choices: [
          { id: "black", label: "Black", swatch: "#252525", colors: { T: "#252525", t: "#121111" } },
          { id: "white", label: "White", swatch: "#f6f6f6", colors: { T: "#f6f6f6", t: "#d9d9dc" } },
          { id: "grey", label: "Grey", swatch: "#d6d6da", colors: { T: "#d6d6da", t: "#b5b5bb" } } ] }
      },
      grid: [
        "...........OOO.....OOOO.........",
        "...........OOO.....OOOO.........",
        "...........HHH.....hHHH.........",
        "...........HHH......HHH.........",
        ".....OOOOOOHHHOOOOOhHHHOOOOO....",
        ".....OOOOOOHHHOOOOOhHHHOOOOO....",
        "......OhHHHHHHHHHHHHHHHHHhO.....",
        "......OhHHHHHHHHHHHHHHHHHhO.....",
        "...OOOOHHHHHHHHHHHHHHHHHHHhOOO..",
        "...OOOOHHHHHHHHHHHHHHHHHHHHOOO..",
        "...OOHHHHHHHOOOOOOOOOOHHHHHHOO..",
        "...OOHHHHhhsssssssssssshhHHHOO..",
        "...OOHHHHOOSSSSSSSSSSSSOOHHHOO..",
        "...OOHHHOSSSSSSSSSSSSSSSSOOHOO..",
        "...OOHHHOSSSSSSSSSSSSSSSSOOHOO..",
        "...OOHHOSSSSSSSSSSSSSSSSSOOHOO..",
        "...OOhhOSSSSSSSSSSSSSSSSSOOhOO..",
        "...OOhSSSSSSSSSSSSSSSSSSSSShOO..",
        "...OOhSSSSSSSSSSSSSSSSSSSSShOO..",
        "...OOOhhSSSSSSSSSSSSSSSSSShOOO..",
        "...OOOhhSSSSSSSSSSSSSSSSSshOOO..",
        ".....OOhSSSSSSSSSSSSSSSSSShO....",
        ".....OOHSSSSSSSSSSSSSSSSSSOO....",
        ".......OOOSSSSSSSSSSSSSOOOO.....",
        ".......OOOSSSSSSSSSSSSSOOOO.....",
        "........OOOOOOOOOOOOOOOOO.......",
        "........OOttttttttttttttO.......",
        "......OOTTTTTTTTTTTTTTTTTOO.....",
        "......OOTTTTTTTTTTTTTTTTTOO.....",
        "....OOOTTTTTTTTTTTTTTTTTTTOOO...",
        "....OOOOOOOOTTTTTTTTTTOOOOOOO...",
        "....OOOOOOOOTTTTTTTTTTOOOOOOO...",
        "....OOSSSSOOTTTTTTTTTTOSSSSOO...",
        "....OOSSSSOOTTTTTTTTTTOSSSSOO...",
        "....OOSSSSOOTTTTTTTTTTOSSSSOO...",
        "....OOSSSSOOTTTTTTTTTTOSSSSOO...",
        "....OOOOOOOOOOOOOOOOOOOOOOOOO...",
        "....OOOOOOOOOOOOOOOOOOOOOOOOO...",
        "........OOppPPPPPPPPPPpOO.......",
        "........OOppPPPPPPPPPPpOO.......",
        "........OOPPPPPPppPPPPPOO.......",
        "........OOPPPPpOOOpPPPPOO.......",
        "........OOPPPPpOOOpPPPPOO.......",
        "........OOOOOOOO.OOOOOOOO.......",
        ".......OOOOOOOOO.OOOOOOOOOO.....",
        ".......OOWWWWWOO.OOWWWWWWOO.....",
        ".......OOOOOOOOO.OOOOOOOOOO.....",
        ".......OOOOOOOOO.OOOOOOOOOO....."
      ]
    },
    kiki: {
      name: "Kiki", w: 27, h: 44,
      face: "S", eyes: [[10, 17, 1, 3], [16, 17, 1, 3]],
      palette: { O: "#141213", H: "#f6ebb8", G: "#4a4648", S: "#f6b884", T: "#4a4648", B: "#6f8fd6", W: "#ffffff" },
      options: {
        hair: { label: "Hair", default: "blonde", choices: [
          { id: "silver", label: "Silver", swatch: "#e7e8ef", colors: { H: "#e7e8ef" } },
          { id: "blonde", label: "Blonde", swatch: "#f6ebb8", colors: { H: "#f6ebb8" } },
          { id: "brunette", label: "Brunette", swatch: "#7a3414", colors: { H: "#7a3414" } },
          { id: "black", label: "Black", swatch: "#2c292b", colors: { H: "#2c292b" } } ] },
        shorts: { label: "Shorts", default: "blue", choices: [
          { id: "blue", label: "Blue", swatch: "#6f8fd6", colors: { B: "#6f8fd6" } },
          { id: "black", label: "Black", swatch: "#2b2a2e", colors: { B: "#2b2a2e" } },
          { id: "olive", label: "Olive", swatch: "#a9b98d", colors: { B: "#a9b98d" } },
          { id: "pink", label: "Pink", swatch: "#e86aa5", colors: { B: "#e86aa5" } } ] }
      },
      grid: [
        "...........OOOOO...........",
        "........OOOOHHHHOO.........",
        ".......OHHHOHHHHHHOOO......",
        "......OHHHHHHHOHHHHHHO.....",
        ".......OHHHHHHHHHHHHHO.....",
        "........OOHHHHHOOHHHHO.....",
        ".......OOOOOOOOOOOOO.......",
        ".....OOGGGGGGGGGGGGGOO.....",
        "....OGGOOOOOOOOOOOOOGGO....",
        "...OGGOHHHHHHHHHHHHHOGGO...",
        "...OGOHHHHHHHHHHHHHHHOGO...",
        "..OGGOHHHHOOOOOOOHHHHOGGO..",
        "..OGOHHHOOSSSSSSSOOHHHOGO..",
        "..OOOHHOSSSSSSSSSSSOHHOOO..",
        ".OGGOHHOSSSSSSSSSSSOHHOGGO.",
        "OGGGOHHOSSSSSSSSSSSOHHOGGGO",
        "OGGGOHHOSSSSSSSSSSSOHHOGGGO",
        "OGGGOHHOSSSSSSSSSSSOHHOGGGO",
        "OGGGOHHOSSSSSSSSSSSOHHOGGGO",
        "OGGGOHHOSSSSSSSSSSSOHHOGGGO",
        "OGGGOHHOSSSSSSSSSSSOHHOGGGO",
        "OGGGOHHOSSSSSSSSSSSOHHOGGGO",
        ".OOGOHHOSSSSSSSSSSSOHHOGOO.",
        "...OOHHOOSSSSSSSSSOOHHOO...",
        "....OHHOOOOOOOOOOOOOHHO....",
        "....OOOO...OOOOO...OOOO....",
        "........OOOOSSSOOOO........",
        ".......OTTTOOOOOTTTO.......",
        "......OTTTTTTTTTTTTTO......",
        ".....OTTTTTTTTTTTTTTTO.....",
        "....OTTTTOTTTTTTTOTTTTO....",
        "...OTTTTTOTTTTTTTOTTTTTO...",
        "...OTTTTTOTTTTTTTOTTTTTO...",
        "...OOOOOOOTTTTTTTOOOOOOO...",
        "....OSSSOTTTTTTTTTOSSSO....",
        "....OSSSOTTTTTTTTTOSSSO....",
        "....OOOOOOOOOOOOOOOOOOO....",
        ".......OBBBBBOBBBBBO.......",
        ".......OBBBBBOBBBBBO.......",
        "........OSSSOOOSSSO........",
        "........OSSSO.OSSSO........",
        ".......OOOOOO.OOOOOO.......",
        "......OWWWWWO.OWWWWWO......",
        "......OOOOOOO.OOOOOOO......"
      ]
    },
    oobi: {
      name: "Oobi", w: 19, h: 29,
      face: "M", eyes: [[6, 13, 1, 3], [12, 13, 1, 3]],
      palette: { O: "#0e100e", M: "#c5f5bd" },
      options: {
        body: { label: "Color", default: "mint", choices: [
          { id: "mint", label: "Mint", swatch: "#c5f5bd", colors: { M: "#c5f5bd" } },
          { id: "blue", label: "Blue", swatch: "#a3d4fa", colors: { M: "#a3d4fa" } },
          { id: "pink", label: "Pink", swatch: "#fbc0de", colors: { M: "#fbc0de" } } ] },
        antenna: { label: "Antenna", default: "bulb", choices: [
          { id: "bulb", label: "Bulb", rows: { 0: ["........OOO........", ".......OMMMO.......", ".......OMMMO.......", "........OMO........", "........OMO........"] } },
          { id: "diamond", label: "Diamond", rows: { 0: [".........O.........", "........OMO........", ".......OMMMO.......", "........OMO........", "........OMO........"] } },
          { id: "star", label: "Star", rows: { 0: [".........O.........", "........OMO........", "......OOMMMOO......", ".......OMMMO.......", ".......OOMOO......."] } } ] }
      },
      grid: [
        "........OOO........",
        ".......OMMMO.......",
        ".......OMMMO.......",
        "........OMO........",
        "........OMO........",
        "....OOOOOMOOOOO....",
        "...OMMMMMMMMMMMO...",
        "..OMMMMMMMMMMMMMO..",
        ".OMMMMMMMMMMMMMMMO.",
        "OMMMMMMMMMMMMMMMMMO",
        "OMMMMMMMMMMMMMMMMMO",
        "OMMMMMMMMMMMMMMMMMO",
        "OMMMMMMMMMMMMMMMMMO",
        "OMMMMMMMMMMMMMMMMMO",
        "OMMMMMMMMMMMMMMMMMO",
        "OMMMMMMMMMMMMMMMMMO",
        "OMMMMMMMMMMMMMMMMMO",
        ".OMMMMMMMMMMMMMMMO.",
        "..OMMMMMMMMMMMMMO..",
        "...OMMMMMMMMMMMO...",
        "...OOOOOMMMOOOOO...",
        "......OMMMMMO......",
        ".....OMMMMMMMO.....",
        "....OMMOMMMOMMO....",
        "....OMMOMMMOMMO....",
        ".....OOOMMMOOO.....",
        ".....OMMMOMMMO.....",
        ".....OMMMOMMMO.....",
        ".....OOOOOOOOO....."
      ]
    }
  };

  // ---------- clothing ----------
  // Items come from assets/js/character-items.js (window.BM_CHARACTER_ITEMS). Format of one item:
  //   { id: "cap-red", slot: "hat", name: "Red cap",
  //     art: { tiny: { x: 6, y: 0, rows: ["..OOOO..", ".ORRRRO."], colors: { R: "#d33" } }, kiki: {...} } }
  // `art` has an entry per character it fits; rows use the same letters as the character (O = outline) plus any
  // letters defined in `colors`. "." is see-through. Items are drawn in slot order: bottom, top, shoes, hat.
  var ITEMS = {};
  function addItems(list) {
    (list || []).forEach(function (it) {
      if (!it || !/^[a-z0-9][a-z0-9-]{0,40}$/.test(it.id) || SLOTS.indexOf(it.slot) < 0 || !it.art) return;
      ITEMS[it.id] = it;
    });
  }
  addItems(window.BM_CHARACTER_ITEMS);
  function itemsFor(charId, slot) {
    return Object.keys(ITEMS).map(function (k) { return ITEMS[k]; })
      .filter(function (it) { return it.slot === slot && it.art[charId]; });
  }

  // ---------- a saved choice -> something drawable ----------
  function normalize(spec) {
    spec = spec || {};
    var id = CHARACTERS[spec.id] ? spec.id : "tiny", c = CHARACTERS[id], options = {}, items = {};
    Object.keys(c.options).forEach(function (k) {
      var o = c.options[k], want = spec.options && spec.options[k];
      options[k] = o.choices.some(function (ch) { return ch.id === want; }) ? want : o.default;
    });
    SLOTS.forEach(function (s) {
      var want = spec.items && spec.items[s];
      if (want && ITEMS[want] && ITEMS[want].slot === s && ITEMS[want].art[id]) items[s] = want;
    });
    return { id: id, options: options, items: items };
  }

  function layers(spec) {
    var c = CHARACTERS[spec.id], pal = {}, grid = c.grid.slice();
    Object.keys(c.palette).forEach(function (k) { pal[k] = c.palette[k]; });
    Object.keys(c.options).forEach(function (k) {
      var ch = c.options[k].choices.filter(function (x) { return x.id === spec.options[k]; })[0];
      if (!ch) return;
      if (ch.colors) Object.keys(ch.colors).forEach(function (r) { pal[r] = ch.colors[r]; });
      if (ch.rows) Object.keys(ch.rows).forEach(function (y0) {
        ch.rows[y0].forEach(function (row, i) { grid[+y0 + i] = row; });
      });
    });
    return { c: c, pal: pal, grid: grid };
  }

  // ---------- drawing ----------
  function draw(ctx, spec, expression) {
    spec = normalize(spec);
    var L = layers(spec), c = L.c, pal = L.pal;
    ctx.clearRect(0, 0, c.w, c.h);
    function px(x, y, col) { if (col) { ctx.fillStyle = col; ctx.fillRect(x, y, 1, 1); } }
    L.grid.forEach(function (row, y) { for (var x = 0; x < row.length; x++) if (row[x] !== ".") px(x, y, pal[row[x]]); });
    ["bottom", "top", "shoes", "hat"].forEach(function (slot) {
      var it = spec.items[slot] && ITEMS[spec.items[slot]], a = it && it.art[spec.id];
      if (!a) return;
      var ip = {}; Object.keys(pal).forEach(function (k) { ip[k] = pal[k]; });
      Object.keys(a.colors || {}).forEach(function (k) { ip[k] = a.colors[k]; });
      (a.rows || []).forEach(function (row, j) {
        for (var i = 0; i < row.length; i++) if (row[i] !== ".") px((a.x || 0) + i, (a.y || 0) + j, ip[row[i]]);
      });
    });
    var ex = EXPRESSIONS.indexOf(expression) < 0 ? "neutral" : expression;
    face(ctx, c, pal, ex);
    if (ex === "surprised" && c.mouth) { ctx.fillStyle = EYE; ctx.fillRect(c.mouth[0], c.mouth[1], c.mouth[2], c.mouth[3]); }
  }

  // The eyes. Tiny's 2x4 eyes use exactly the footer Tiny's shapes; 1x3 eyes (Kiki, Oobi) use the same shapes scaled down.
  function face(ctx, c, pal, ex) {
    var mid = c.w / 2;
    c.eyes.forEach(function (e) {
      var x = e[0], y = e[1], w = e[2], h = e[3], left = x + w / 2 < mid;
      ctx.fillStyle = pal[c.face]; ctx.fillRect(x - 1, y - 1, w + 2, h + 2);   // clear to skin/body
      ctx.fillStyle = EYE;
      function r(a, b, ww, hh) { ctx.fillRect(a, b, ww, hh); }
      if (h >= 4) {                                     // Tiny (footer shapes)
        if (ex === "neutral") r(x, y, w, h);
        if (ex === "blink") r(x - 1, y + 2, w + 1, 1);
        if (ex === "tired") r(x, y + 2, w, 2);
        if (ex === "surprised") r(x, y, w, h);         // eyes as usual; the open mouth is drawn below
        if (ex === "happy") { r(x - 1, y + 2, 1, 1); r(x, y + 1, w, 1); r(x + w, y + 2, 1, 1); }
        if (ex === "effort") { var s = left ? 1 : -1; r(x, y + 1, 1, 1); r(x + s, y + 2, 1, 1); r(x, y + 3, 1, 1); }
      } else {                                          // 1x3 eyes
        if (ex === "neutral") r(x, y, 1, 3);
        if (ex === "blink") r(x - 1, y + 1, 3, 1);
        if (ex === "tired") r(x - 1, y + 2, 3, 1);
        if (ex === "surprised") r(x, y - 1, 1, 4);
        if (ex === "happy") { r(x - 1, y + 1, 1, 1); r(x, y, 1, 1); r(x + 1, y + 1, 1, 1); }
        if (ex === "effort") { var t = left ? 1 : -1; r(x, y, 1, 1); r(x + t, y + 1, 1, 1); r(x, y + 2, 1, 1); }
      }
    });
  }

  // Put a character in `el` at the largest crisp size that fits `maxCssHeight` (whole screen pixels per art pixel).
  function mount(el, spec, opts) {
    opts = opts || {};
    var n = normalize(spec), c = CHARACTERS[n.id];
    var cv = el.querySelector("canvas.bm-char") || document.createElement("canvas");
    cv.className = "bm-char"; cv.width = c.w; cv.height = c.h;
    cv.setAttribute("role", "img"); cv.setAttribute("aria-label", opts.label || c.name);
    var dpr = window.devicePixelRatio || 1, maxH = opts.height || 160;
    var k = Math.max(1, Math.floor(maxH * dpr / c.h));            // screen pixels per art pixel
    cv.style.width = (c.w * k / dpr) + "px"; cv.style.height = (c.h * k / dpr) + "px";
    cv.style.imageRendering = "pixelated";
    if (!cv.parentNode) el.appendChild(cv);
    var ctx = cv.getContext("2d");
    draw(ctx, n, opts.expression || "neutral");
    return {
      canvas: cv,
      set: function (s2, ex) { n = normalize(s2 || n); if (CHARACTERS[n.id].w !== cv.width || CHARACTERS[n.id].h !== cv.height) return mount(el, n, opts); draw(ctx, n, ex || "neutral"); return this; },
      express: function (ex) { draw(ctx, n, ex); }
    };
  }

  window.BMCharacters = {
    list: ["tiny", "kiki", "oobi"], defs: CHARACTERS, EXPRESSIONS: EXPRESSIONS, SLOTS: SLOTS,
    normalize: normalize, draw: draw, mount: mount, addItems: addItems, itemsFor: itemsFor
  };
})();

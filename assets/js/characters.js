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
      // Read pixel for pixel from the 48x88 Tiny file (same height and pixel density as Kiki); eyes moved to the face layer.
      name: "Tiny", w: 48, h: 88,
      face: "S", eye: "#0a0a0a", eyes: [[16, 29, 3, 7], [29, 29, 3, 7]],
      // His six expressions, read off his master reference sheet: the LEFT eye's pixels as [x, y, w, h];
      // the right eye is the mirror image. The mouth (surprised only) is drawn as is.
      faces: {
        neutral: [[16, 29, 3, 7]],
        blink: [[14, 31, 6, 2]],
        tired: [[14, 32, 7, 3]],
        surprised: [[16, 27, 3, 8]],
        effort: [[14, 27, 2, 1], [14, 28, 3, 1], [15, 29, 3, 1], [16, 30, 3, 1], [17, 31, 3, 1], [16, 32, 3, 1], [15, 33, 3, 1], [14, 34, 3, 1], [14, 35, 2, 1]],
        happy: [[16, 28, 3, 1], [15, 29, 5, 1], [14, 30, 7, 1], [12, 31, 10, 1], [12, 32, 3, 2], [19, 32, 3, 2]]
      },
      mouth: [23, 38, 2, 3],                               // only for "surprised"
      palette: { O: "#0a0a0a", H: "#501800", S: "#f0a868", T: "#202020", P: "#b8a868", p: "#6a6628", b: "#58301c", W: "#ffffff" },
      options: {
        hair: { label: "Hair", default: "brunette", choices: [
          { id: "brunette", label: "Brunette", swatch: "#501800", colors: { H: "#501800" } },
          { id: "blonde", label: "Blonde", swatch: "#f3ecc2", colors: { H: "#f3ecc2" } },
          { id: "black", label: "Black", swatch: "#2a292d", colors: { H: "#2a292d" } } ] },
        shirt: { label: "Shirt", default: "black", choices: [
          { id: "black", label: "Black", swatch: "#202020", colors: { T: "#202020" } },
          { id: "white", label: "White", swatch: "#f6f6f6", colors: { T: "#f6f6f6" } },
          { id: "grey", label: "Grey", swatch: "#8e8e94", colors: { T: "#8e8e94" } } ] }
      },
      grid: [
        ".............OOOOOO..........OOOOOO.............",
        ".............OOOOOO..........OOOOOO.............",
        ".............OOHHHO..........OHHHOO.............",
        ".............OOHHHO..........OHHHOO.............",
        ".............OOHHHO..........OHHHOO.............",
        ".............OOHHHO..........OHHHOO.............",
        ".............OOHHHO..........OHHHOO.............",
        ".....OOOOOOOOOOHHHOOOOOOOOOOOOHHHOOOOOOOOOO.....",
        "....OOOOOOOOOOOHHHOOOOOOOOOOOOHHHOOOOOOOOOOO....",
        "...OOOHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHOOO...",
        "...OOOOHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHOOOO...",
        ".....OOHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHOO.....",
        ".....OOHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHOO.....",
        ".....OOHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHOO.....",
        ".....OOHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHOO.....",
        "...OOOOHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHOOOO...",
        "OOOOHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHOOOO",
        "OOOOHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHOOOO",
        "OOHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHOO",
        "OOHHHHHHHHHHHHHOOOOOOOOOOOOOOOOOOHHHHHHHHHHHHHOO",
        "OOHHHHHHHHHHHHHOOOOOOOOOOOOOOOOOOHHHHHHHHHHHHHOO",
        "OOHHHHHHHHHHHHHOOOOOOOOOOOOOOOOOOHHHHHHHHHHHHHOO",
        "OOHHHHHHHHHHOSSSSSSSSSSSSSSSSSSSSSOOHHHHHHHHHHOO",
        "OOHHHHHHHHHHOSSSSSSSSSSSSSSSSSSSSSSOHHHHHHHHHHOO",
        "OOHHHHHHHOOOOSSSSSSSSSSSSSSSSSSSSSSOOOOHHHHHHHOO",
        "OOHHHHHHOOOOOSSSSSSSSSSSSSSSSSSSSSSOOOOOHHHHHHOO",
        "OOHHHHHHOOOSSSSSSSSSSSSSSSSSSSSSSSSSSOOOHHHHHHOO",
        "OOHHHHHHOSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSOHHHHHHOO",
        "OOHHHHHHOSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSOHHHHHHOO",
        "OOHHHHHHOSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSOHHHHHHOO",
        "OOHHHHHHOSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSOHHHHHHOO",
        "OOHHOOOOOSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSOOOOHHHOO",
        "OOHHOOSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSOHHHOO",
        "OOHHOOSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSOHHHOO",
        "OOHHOOSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSOHHHOO",
        "OOHHHOSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSOHHHOO",
        "OOOOOHOOSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSOOHOOOOO",
        "OOOOOHHOSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSOHHOOOOO",
        "...OOHHOSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSOHHOO...",
        "...OOOOOSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSOOOOO...",
        "...OOOOOSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSOOOOO...",
        ".......OOOOOSSSSSSSSSSSSSSSSSSSSSSSSOOOOO.......",
        ".......OOOOOSSSSSSSSSSSSSSSSSSSSSSSSOOOOO.......",
        "..........OOSSSSSSSSSSSSSSSSSSSSSSSSOO..........",
        "..........OOOOOOOOOOOOOOOOOOOOOOOOOOOO..........",
        "..........OOOOOOOOOOOOOOOOOOOOOOOOOOOO..........",
        "..........OOOOOOOOOOOOOOOOOOOOOOOOOOOO..........",
        ".......OOOOTTTTTTTTTTTTTTTTTTTTTTTTTTOOOO.......",
        ".......OOTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTOO.......",
        ".......OOTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTOO.......",
        "......OOOTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTOOO......",
        "....OOOTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTOOO....",
        "....OOOTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTOOO....",
        "....OOTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTOO....",
        "....OOOOOOOOOOOTTTTTTTTTTTTTTTTTTOOOOOOOOOOO....",
        "....OOOOOOOOOOOTTTTTTTTTTTTTTTTTTOOOOOOOOOOO....",
        "....OOOOOOOOOOOTTTTTTTTTTTTTTTTTTOOOOOOOOOOO....",
        "....OOSSSSSSSOOTTTTTTTTTTTTTTTTTTOOSSSSSSSOO....",
        "....OOSSSSSSSOOTTTTTTTTTTTTTTTTTTOOSSSSSSSOO....",
        "....OOSSSSSSSOOTTTTTTTTTTTTTTTTTTOOSSSSSSSOO....",
        "....OOSSSSSSSOOTTTTTTTTTTTTTTTTTTOOSSSSSSSOO....",
        "....OOSSSSSSSOOTTTTTTTTTTTTTTTTTTOOSSSSSSSOO....",
        "....OOSSSSSSSOOTTTTTTTTTTTTTTTTTTOOSSSSSSSOO....",
        "....OOSSSSSSSOOTTTTTTTTTTTTTTTTTTOOSSSSSSSOO....",
        "....OOOOOOOOOOOTTTTTTTTTTTTTTTTTTOOOOOOOOOOO....",
        ".....OOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOO.....",
        ".....OOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOO.....",
        ".........OOOPPPPPPPPPPPPPPPpppppppPPOOO.........",
        ".........OOOPPPPPPPPPPPPPPPpppppppPPOOO.........",
        ".........OOOPPppppPPPPPPPbbbbbbbPPPPOOO.........",
        ".........OOOppppppPPPPPPPbbbbbbbPPPPOOO.........",
        ".........OOOppppPPPPPPPPPPPPPPPPPPPPOOO.........",
        ".........OOOppppPPPPPPPPPPPPPPPPPPPPOOO.........",
        ".........OOOpppPPPPPPPPPPPPPPPPPPPPPOOO.........",
        ".........OOOppPPPPPPPPPOOPPPPPPPPPPPOOO.........",
        ".........OOOPPPPPPPppPPOOPPPPPPPPpppOOO.........",
        ".........OOOPPPPPPPppPPOOPPPPPPPPpppOOO.........",
        ".........OOOPPPPPPPPpPPOOPPPPPppppppOOO.........",
        ".........OOOPPbbPPPPPPPOOPPPPPppppppOOO.........",
        ".........OOObbbbPPPPPPPOOPPPPPPPPPPPOOO.........",
        ".........OOOOOOOOOOOOOOOOOOOOOOOOOOOOOO.........",
        ".........OOOOOOOOOOOOOOOOOOOOOOOOOOOOOO.........",
        "........OOOWWWWWWWWWWWWOOWWWWWWWWWWWWOOO........",
        "........OOOWWWWWWWWWWWWOOWWWWWWWWWWWWOOO........",
        "........OOWWWWWWWWWWWWWOOWWWWWWWWWWWWWOO........",
        "........OOWWWWWWWWWWWWWOOWWWWWWWWWWWWWOO........",
        "........OOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOO........",
        "........OOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOO........"
      ]
    },
    kiki: {
      name: "Kiki", w: 50, h: 88,
      face: "S", eyes: [[18, 34, 3, 7], [29, 34, 3, 7]], exprWidth: 2, surprised: "taller",   // eyes ~1/8 of her face; other expressions keep their earlier size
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
        "........................OOOOOOO...................",
        ".......................OOOOOOOOO..................",
        "......................OOOHHHHHOOO.................",
        ".....................OOOHHHHHHHOO.................",
        "................OOOOOOOOHHHHHHHOO.................",
        "...............OOOOOOOHHHHHHHOOOOOOOO.............",
        ".............OOOOHHHHOHHHHHHOOOOOOOOOO............",
        "............OOOOOHHHHOOHHHHHHHHHHHHHOO............",
        "............OOHHHHHHHOOHHHHHHHHHHHHHOOOO..........",
        "............OOHHHHHHHHHHHHHHHHHHHHHHHOOOO.........",
        "............OOOHHHHHHHHHHHHHHHHHHHHHHHHOO.........",
        ".............OOOOHHHHHHHHHHHHHHHHHHHHHHOO.........",
        "..............OOOOHHHHHHHHHHHHHHHHHOOOOOO.........",
        "................OOOOOOOOOOOOOOOHHHOOOOOO..........",
        "............OOOOOOGGGGGGGGGGGGGOOOOOO.............",
        "...........OOOOOOGGGGGGGGGGGGGGOOOOOOO............",
        "...........OOGGGGGGGGGGGGGGGGGGGGGGGOOO...........",
        ".........OOOOGGGGGGOOOOOOOOOOOOGGGGGOOOOO.........",
        "........OOOOGGGGGGGOOOHHGGGHHOOGGGGGGGOOOO........",
        ".......OOOGGGGOOOOOOOHHHHHHHHOOOOOOOGGGGOO........",
        ".......OOGGGGGOOOOOOHHHHHHHHHHOOOOOOGGGGOOO.......",
        "......OOOGGOOOOHHHHHHHHHHHHHHHHHHHHOOOGGOOOO......",
        ".....OOOGGGOOHHHHHHHHHHHHHHHHHHHHHHHHOGGGGOOO.....",
        ".....OOGGOOOHHHHHHHHHHHHHHHHHHHHHHHHHHOOGGGOO.....",
        ".....OOGGOOHHHHHHHHHHOOOOOOOOHHHHHHHHHHOGGGOO.....",
        ".....OOGGOOHHHHHHHHHHOOOOOOOOHHHHHHHHHHOGGGOO.....",
        ".....OOGGOOHHHHHOOOOOSSSSSSSSHOOOOHHHHHOGGGOO.....",
        ".....OOGGOOHHHHHOOOOOSSSSSSSSOOOOOHHHHHOOGOOO.....",
        "...OOOOOOOHHHHHOSSSSSSSSSSSSSSSSSSOOHHHHHOOOOOO...",
        "..OOOOOOHHHHHHOOSSSSSSSSSSSSSSSSSSOOHHHHHHOOOOOO..",
        ".OOOGGGOHHHHHHOOSSSSSSSSSSSSSSSSSSOOHHHHHHOGGGOOO.",
        "OOOOGGGOHHHHHHOOSSSSSSSSSSSSSSSSSSOOHHHHHHOGGGOOOO",
        "OOGGGGGOHHHHHOSSSSSSSSSSSSSSSSSSSSSSHHHHHHOGGGGGOO",
        "OOGGGGGOHHHHOOSSSSSSSSSSSSSSSSSSSSSSOOHHHHOGGGGGOO",
        "OOGGGGGOHHHHOOSSSSSSSSSSSSSSSSSSSSSSOOHHHHOGGGGGOO",
        "OOGGGGGOHHHHOOSSSSSSSSSSSSSSSSSSSSSSOOHHHHOGGGGGOO",
        "OOGGGGGOHHHHOOSSSSSSSSSSSSSSSSSSSSSSOOHHHHOGGGGGOO",
        "OOGGGGGOHHHHOOSSSSSSSSSSSSSSSSSSSSSSOOHHHHOGGGGGOO",
        "OOGGGGGOHHHHOOSSSSSSSSSSSSSSSSSSSSSSOOHHHHOGGGGGOO",
        "OOGGGGGOHHHHOOSSSSSSSSSSSSSSSSSSSSSSOOHHHHOGGGGGOO",
        "OOOOGGGOOHHHOOSSSSSSSSSSSSSSSSSSSSSSOOHHHHOGGGOOOO",
        ".OOOGGGOOOHHOOSSSSSSSSSSSSSSSSSSSSSSOOHHHHOGGGOOO.",
        "..OOOOOOOOHHOOSSSSSSSSSSSSSSSSSSSSSSOOHHOOOOOOOO..",
        "...OOOOOOOHHOOSSSSSSSSSSSSSSSSSSSSSSOOHHHOOOOOO...",
        "........OOHHOOSSSSSSSSSSSSSSSSSSSSSSOOHHHOO.......",
        "........OOHHOOSSSSSSSSSSSSSSSSSSSSSSOOHHHOO.......",
        "........OOHHOOOOSSSSSSSSSSSSSSSSSSOOOOHHHOO.......",
        "........OOHHOOOOSSSSSSSSSSSSSSSSSSOOOOOHHOO.......",
        "........OOOOOOOOOOOOOOOOOOOOOOOOOOOO.OOOOOO.......",
        ".........OOOO..OOOOOOOOOOOOOOOOOOOOO..OOOO........",
        ".............OOOOOOOOSSSSSSSSOOOTTOOO.............",
        "............OOOOTTTOOSSSSSSSSOOTTTOOOO............",
        "...........OOOTTTTTOOOOOOOOOOOOTTTTTOOO...........",
        "..........OOOOTTTTTOOOOOOOOOOOOTTTTTTOOO..........",
        "..........OOTTTTTTTTTTTTTTTTTTTTTTTTTTOOO.........",
        "........OOOOTTTTTTTTTTTTTTTTTTTTTTTTTTOOOO........",
        ".......OOOOTTTTTTTTTTTTTTTTTTTTTTTTTTTTTOOO.......",
        ".......OOTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTOO.......",
        "......OOOTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTOOO......",
        ".....OOOOTTTTTTTOOTTTTTTTTTTTTTTTOOTTTTTTOOOO.....",
        ".....OOTTTTTTTTTOOTTTTTTTTTTTTTTTOOTTTTTTTTOOO....",
        ".....OOTTTTTTTTTOOTTTTTTTTTTTTTTTOOTTTTTTTTTOO....",
        ".....OOTTTTTTTTTOOTTTTTTTTTTTTTTTOOTTTTTTTTTOO....",
        ".....OOTTTTTTTTTOOTTTTTTTTTTTTTTTOOTTTTTTTTTOO....",
        ".....OOTTTTTTTTOOOTTTTTTTTTTTTTTTOOTTTTTTTTOOO....",
        ".....OOOOOOOOOOOOOTTTTTTTTTTTTTTTOOOOOOOOOOOO.....",
        "......OOSSSSSSOOOTTTTTTTTTTTTTTTTTOOOSSSSSOO......",
        "......OOSSSSSSOTTTTTTTTTTTTTTTTTTTTTOSSSSSOO......",
        "......OOSSSSSSOTTTTTTTTTTTTTTTTTTTTTOSSSSSOO......",
        "......OOSSSSSSOTTTTTTTTTTTTTTTTTTTTTOSSSSSOO......",
        "......OOSSSSSSOTTTTTTTTTTTTTTTTTTTTTOSSSSSOO......",
        "......OOOOSSSOOOOOOOOOOOOOOOOOOOOOOOOSSSSOOO......",
        ".......OOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOO.......",
        ".........OOOOOOBBBBBBBBBBOBBBBBBBBBBOOOOOO........",
        ".............OOBBBBBBBBBOOOBBBBBBBBBOO............",
        ".............OOOOOOOOOOOOOOOOOOOOOOOOO............",
        "..............OOOSSSSSSSOOOSSSSSSSOOO.............",
        "..............OOSSSSSSSSOOOSSSSSSSSOO.............",
        "..............OOSSSSSSSSOOOSSSSSSSSOO.............",
        "..............OOOSSSSSSSOOOSSSSSSSSOO.............",
        "..............OOOSSSSSSSOOOSSSSSSSSOO.............",
        "..............OOOOOOOOOOOOOOOOOOOOOOO.............",
        ".............OOOWWWWWWWWOOOWWWWWWWWOOO............",
        "............OOOOWWWWWWWWOOOWWWWWWWWOOOO...........",
        "............OOWWWWWWWWWWOOOWWWWWWWWWWOO...........",
        "............OOOWWWWWWWWWOOOWWWWWWWWWWOO...........",
        ".............OOOOOOOOOOOOOOOOOOOOOOOOOO...........",
        "..............OOOOOOOOOOO.OOOOOOOOOOOO............"
      ]
    },
    oobi: {
      // Read pixel for pixel from his 49x88 files (bulb, diamond and star tips); eyes moved to the face layer.
      name: "Oobi", w: 49, h: 88,
      face: "M", eye: "#100c09", eyes: [[14, 43, 3, 9], [32, 43, 3, 9]], surprised: "wider",
      mouth: [23, 54, 3, 3],                               // only for "surprised": centred, 2 px under his eyes like Tiny's
      palette: { O: "#141213", M: "#c6fbc0" },
      options: {
        body: { label: "Color", default: "mint", choices: [
          { id: "mint", label: "Mint", swatch: "#c6fbc0", colors: { M: "#c6fbc0" } },
          { id: "blue", label: "Blue", swatch: "#9ed6fd", colors: { M: "#9ed6fd" } },
          { id: "pink", label: "Pink", swatch: "#fdbfdd", colors: { M: "#fdbfdd" } } ] },
        antenna: { label: "Antenna", default: "bulb", choices: [
          { id: "bulb", label: "Bulb", rows: { 0: [
            ".................................................",
            ".................................................",
            ".................................................",
            ".................................................",
            ".....................OOOOOOO.....................",
            "...................OOOOOOOOOOO...................",
            "..................OOOMMMMMMMOOO..................",
            ".................OOMMMMMMMMMMMOO.................",
            ".................OOMMMMMMMMMMMOO.................",
            "................OOMMMMMMMMMMMMMOO................",
            "................OOMMMMMMMMMMMMMOO................",
            "................OOMMMMMMMMMMMMMOO................",
            "................OOMMMMMMMMMMMMMOO................",
            ".................OOMMMMMMMMMMMOO.................",
            ".................OOMMMMMMMMMMMOO.................",
            "..................OOOMMMMMMMOOO..................",
            "...................OOOMMMMMOOO..................."
          ] } },
          { id: "diamond", label: "Diamond", rows: { 0: [
            ".................................................",
            ".................................................",
            ".................................................",
            ".......................OOO.......................",
            "......................OOOOO......................",
            ".....................OOMMMOO.....................",
            "....................OOMMMMMOO....................",
            "...................OOMMMMMMMOO...................",
            "..................OOMMMMMMMMMOO..................",
            ".................OOMMMMMMMMMMMOO.................",
            "................OOMMMMMMMMMMMMMOO................",
            ".................OOMMMMMMMMMMMOO.................",
            "..................OOMMMMMMMMMOO..................",
            "...................OOMMMMMMMOO...................",
            "....................OOMMMMMOO....................",
            ".....................OOMMMOO.....................",
            ".....................OOMMMOO....................."
          ] } },
          { id: "star", label: "Star", rows: { 0: [
            "........................O........................",
            ".......................OOO.......................",
            ".......................OOO.......................",
            "......................OOMOO......................",
            "......................OOMOO......................",
            "..............OOOOOOOOOMMMOOOOOOOOO..............",
            "...............OOOOOOOMMMMMOOOOOOO...............",
            "................OOMMMMMMMMMMMMMOO................",
            ".................OOMMMMMMMMMMMOO.................",
            "..................OOMMMMMMMMMOO..................",
            "..................OOMMMMMMMMMOO..................",
            "..................OOMMMMMMMMMOO..................",
            ".................OOMOMMMMMMMOMOO.................",
            ".................OOOOOMMMMMOOOOO.................",
            "................OOOO.OOMMMOO.OOOO................",
            "...............OOOO..OOMMMOO..OOOO...............",
            ".....................OOMMMOO....................."
          ] } } ] }
      },
      grid: [
        ".................................................",
        ".................................................",
        ".................................................",
        ".................................................",
        ".....................OOOOOOO.....................",
        "...................OOOOOOOOOOO...................",
        "..................OOOMMMMMMMOOO..................",
        ".................OOMMMMMMMMMMMOO.................",
        ".................OOMMMMMMMMMMMOO.................",
        "................OOMMMMMMMMMMMMMOO................",
        "................OOMMMMMMMMMMMMMOO................",
        "................OOMMMMMMMMMMMMMOO................",
        "................OOMMMMMMMMMMMMMOO................",
        ".................OOMMMMMMMMMMMOO.................",
        ".................OOMMMMMMMMMMMOO.................",
        "..................OOOMMMMMMMOOO..................",
        "...................OOOMMMMMOOO...................",
        ".....................OOMMMOO.....................",
        ".....................OOMMMOO.....................",
        ".....................OOMMMOO.....................",
        ".....................OOMMMOO.....................",
        ".....................OOMMMOO.....................",
        ".....................OOMMMOO.....................",
        ".....................OOMMMOO.....................",
        ".....................OOMMMOO.....................",
        ".....................OOMMMOO.....................",
        "...............OOOOOOOMMMMMOOOOOOO...............",
        "............OOOOOOOOOMMMMMMMOOOOOOOOO............",
        ".........OOOOOOMMMMMMMMMMMMMMMMMMMOOOOOO.........",
        ".......OOOOOMMMMMMMMMMMMMMMMMMMMMMMMMOOOOO.......",
        "......OOOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOOO......",
        ".....OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO.....",
        "....OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO....",
        "...OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO...",
        "..OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO..",
        "..OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO..",
        ".OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO.",
        ".OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO.",
        ".OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO.",
        "OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO",
        "OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO",
        "OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO",
        "OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO",
        "OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO",
        "OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO",
        "OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO",
        "OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO",
        "OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO",
        "OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO",
        "OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO",
        "OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO",
        "OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO",
        "OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO",
        ".OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO.",
        ".OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO.",
        ".OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO.",
        "..OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO..",
        "..OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO..",
        "...OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO...",
        "....OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO....",
        ".....OOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOO.....",
        "......OOOMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMOOO......",
        ".......OOOOMMMMMMMMMMMMMMMMMMMMMMMMMMMOOOO.......",
        ".........OOOOOOMMMMMMMMMMMMMMMMMMMOOOOOO.........",
        "...........OOOOOMMMMMMMMMMMMMMMMMOOOOO...........",
        "...............OOMMMMMMMMMMMMMMMOO...............",
        "...............OOMMMMMMMMMMMMMMMOO...............",
        ".............OOOMMMMMMMMMMMMMMMMMOOO.............",
        "...........OOOOMMMMMMMMMMMMMMMMMMMOOOO...........",
        "...........OOMMMMMMMMMMMMMMMMMMMMMMMOO...........",
        "..........OOMMMMMMMMMMMMMMMMMMMMMMMMMOO..........",
        ".........OOMMMMMMMMMMMMMMMMMMMMMMMMMMMOO.........",
        ".........OOMMMMMMMMMMMMMMMMMMMMMMMMMMMOO.........",
        ".........OOMMMOMMMMMMMMMMMMMMMMMMMOMMMOO.........",
        ".........OOMMOOOMMMMMMMMMMMMMMMMMOOOMMOO.........",
        ".........OOOOO.OOMMMMMMMMMMMMMMMOO.OOOOO.........",
        "..........OOOO.OOMMMMMMMMMMMMMMMOO.OOOO..........",
        "...............OOMMMMMMMMMMMMMMMOO...............",
        "...............OOMMMMMMMMMMMMMMMOO...............",
        "...............OOMMMMMMMMMMMMMMMOO...............",
        "...............OOMMMMMMOOOMMMMMMOO...............",
        "...............OOMMMMMMOOOMMMMMMOO...............",
        "...............OOMMMMMMOOOMMMMMMOO...............",
        "...............OOMMMMMMOOOMMMMMMOO...............",
        "...............OOMMMMMMOOOMMMMMMOO...............",
        "...............OOMMMMMMOOOMMMMMMOO...............",
        "...............OOOOOOOOOOOOOOOOOOO...............",
        "...............OOOOOOOOOOOOOOOOOOO..............."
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
    if (ex === "surprised" && c.mouth) { ctx.fillStyle = c.eye || EYE; ctx.fillRect(c.mouth[0], c.mouth[1], c.mouth[2], c.mouth[3]); }
  }

  // The eyes. Tiny (classic: true) uses exactly the footer Tiny's shapes on his 2x4 eyes. Kiki and Oobi have larger
  // eyes, so their expressions are drawn to scale from the eye's size: the "pen" is about 75% of the eye's width.
  function face(ctx, c, pal, ex) {
    ctx.fillStyle = c.eye || EYE;
    function r(a, b, ww, hh) { ctx.fillRect(a, b, ww, hh); }
    if (c.faces) {                                       // drawn pixel for pixel (Tiny): left eye as given, right eye mirrored
      (c.faces[ex] || c.faces.neutral).forEach(function (q) { r(q[0], q[1], q[2], q[3]); r(c.w - q[0] - q[2], q[1], q[2], q[3]); });
      return;
    }
    if (c.classic) {                                     // Tiny: the footer Tiny's shapes, eye by eye
      c.eyes.forEach(function (e) {
        var x = e[0], y = e[1], w = e[2], h = e[3], left = x + w / 2 < c.w / 2;
        if (ex === "neutral" || ex === "surprised") r(x, y, w, h);
        if (ex === "blink") r(x - 1, y + 2, w + 1, 1);
        if (ex === "tired") r(x, y + 2, w, 2);
        if (ex === "happy") { r(x - 1, y + 2, 1, 1); r(x, y + 1, w, 1); r(x + w, y + 2, 1, 1); }
        if (ex === "effort") { var s = left ? 1 : -1; r(x, y + 1, 1, 1); r(x + s, y + 2, 1, 1); r(x, y + 3, 1, 1); }
      });
      return;
    }
    // Kiki and Oobi: drawn to scale on the left eye, then mirrored onto the right eye, so every face is symmetric.
    var L = c.eyes[0], R = c.eyes[1], rects = [];
    function q(a, b, ww, hh) { rects.push([a, b, ww, hh]); }
    var lx = L[0], ly = L[1], lw = L[2], lh = L[3];
    var ew = c.exprWidth || lw;                          // eye width the closed / happy / effort shapes are sized from
    var pen = Math.max(1, Math.round(ew * 0.75));
    var cx = lx + lw / 2, cy = ly + lh / 2;
    var bar = Math.round(2.5 * ew) + 1;                  // width of a closed eye (about 2.5 eyes wide, as on the sheets)
    var bx = Math.round(cx - bar / 2);
    if (ex === "neutral") q(lx, ly, lw, lh);
    if (ex === "surprised") { if (c.surprised === "taller") q(lx, ly - 2, lw, lh + 4); else if (c.surprised === "slightly") q(lx, ly - 1, lw, lh + 2); else q(lx - 1, ly - 1, lw + 2, lh + 1); }
    if (ex === "blink") q(bx, Math.round(cy - pen / 2), bar, pen);
    if (ex === "tired") q(bx, Math.round(ly + lh * 0.7 - pen / 2), bar, pen);
    if (ex === "happy") {                                // ^
      var half = (bar - 1) / 2, rise = Math.max(2, Math.round(bar / 2)), top = Math.round(cy - rise / 2);
      for (var k = 0; k < bar; k++) q(bx + k, top + Math.round(Math.abs(k - half) / half * (rise - 1)), 1, pen + 1);
    }
    if (ex === "effort") {                               // > on the left eye; the mirror gives < on the right
      var hh = (lh - 1) / 2, depth = Math.max(2, Math.round(lh / 2)), x0 = Math.round(cx - depth / 2);
      for (var t = 0; t < lh; t++) q(x0 + Math.round((hh - Math.abs(t - hh)) / hh * (depth - 1)), ly + t, pen + 1, 1);
    }
    var shift = (R[0] + R[2]) - (c.w - L[0]);            // 0 when the eyes sit symmetrically (Kiki and Oobi do)
    rects.forEach(function (a) {
      r(a[0], a[1], a[2], a[3]);
      r(c.w - a[0] - a[2] + shift, a[1] + (R[1] - L[1]), a[2], a[3]);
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
    var k = opts.k || Math.max(1, Math.floor(maxH * dpr / c.h));  // screen pixels per art pixel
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

  // Whole-pixel scales that make several characters about the same height (they're drawn on different grids):
  // the smallest set, at least `minCss` tall, whose heights are within `spread` (1.15 = 15%) of each other.
  function fitScales(ids, minCss, maxCss, spread) {
    var dpr = window.devicePixelRatio || 1, hs = ids.map(function (id) { return CHARACTERS[id].h; }), best = null;
    spread = spread || 1.15;
    function walk(i, ks) {
      if (i === ids.length) {
        var px = ks.map(function (k, j) { return k * hs[j]; }), lo = Math.min.apply(null, px), hi = Math.max.apply(null, px);
        if (lo < minCss * dpr || hi > maxCss * dpr) return;
        var ok = hi / lo <= spread, score = [ok ? 0 : 1, ok ? hi : hi / lo];
        if (!best || score[0] < best.score[0] || (score[0] === best.score[0] && score[1] < best.score[1])) best = { ks: ks.slice(), score: score };
        return;
      }
      for (var k = 1; k * hs[i] <= maxCss * dpr; k++) { ks.push(k); walk(i + 1, ks); ks.pop(); }
    }
    walk(0, []);
    var out = {};
    ids.forEach(function (id, j) { out[id] = best ? best.ks[j] : Math.max(1, Math.floor(minCss * dpr / hs[j])); });
    return out;
  }

  window.BMCharacters = {
    list: ["tiny", "kiki", "oobi"], defs: CHARACTERS, EXPRESSIONS: EXPRESSIONS, SLOTS: SLOTS,
    normalize: normalize, draw: draw, mount: mount, addItems: addItems, itemsFor: itemsFor, fitScales: fitScales
  };
})();

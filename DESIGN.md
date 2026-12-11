---
name: Bodymath.io
description: the math your body runs on.
colors:
  daylight-sky: "#e7ebf8"
  midnight-ink: "#1d1b2e"
  dusk-ink: "#4d5170"
  haze: "#6c7090"
  far-star: "#8d91ab"
  outline-ink: "#242424"
  island: "#f7f8fd"
  paper: "#ffffff"
  orbit-track: "#e3e6f4"
  hairline: "#e1e4f3"
  starlight-lavender: "#bcb2f6"
  starlight-edge: "#aa9ff0"
  starlight-lip: "#8c80dc"
  nebula-wash: "#eeedfc"
  dusk-lavender: "#9d91be"
  comet-violet: "#6f69d4"
  island-edge: "#cdd1ea"
  island-lip: "#bfc4e4"
  tile-edge: "#d5d8ee"
  tile-lip: "#c8cce8"
  tile-hover: "#aeb3dc"
  tab-lip: "#c6cae6"
  tile-arrow: "#9a9eba"
  quiet-edge: "#dcdde3"
  quiet-lip: "#cfd0d8"
  quiet-hover: "#b8b9c3"
  quiet-line: "#e4e5ea"
  field-edge: "#c9cad2"
  answer-underline: "#c4c5cd"
  faq-divider: "#b9b6cc"
  popover-text: "#f1eff8"
  flare-red: "#c42b3c"
  flare-wash: "#fdecee"
  flare-edge: "#efb3bb"
  flare-field: "#fff8f9"
  status-certified: "#155d3b"
  status-certified-bg: "#dff3e7"
  status-certified-edge: "#96d1ad"
  status-lab: "#17507a"
  status-lab-bg: "#dfeefa"
  status-lab-edge: "#9cc6e6"
  status-previous: "#74520b"
  status-previous-bg: "#fbf0d6"
  status-previous-edge: "#e5c983"
  status-claim: "#4b3f86"
  status-claim-bg: "#f1effc"
  status-claim-edge: "#c9c1f0"
  status-none: "#3f4462"
  status-none-bg: "#eceef6"
  status-none-edge: "#c8ccdf"
  status-na: "#5c6080"
  status-na-bg: "#f4f5fa"
  status-na-edge: "#c8ccdf"
typography:
  brand-title:
    fontFamily: "VT323, Courier New, monospace"
    fontSize: "41.667px"
    fontWeight: 400
    lineHeight: 1
    letterSpacing: "0"
  page-title:
    fontFamily: "VT323, Courier New, monospace"
    fontSize: "34px"
    fontWeight: 400
    lineHeight: 1
    letterSpacing: "0"
  section-title:
    fontFamily: "VT323, Courier New, monospace"
    fontSize: "34px"
    fontWeight: 400
    lineHeight: 1
    letterSpacing: "0"
  title:
    fontFamily: "VT323, Courier New, monospace"
    fontSize: "28px"
    fontWeight: 400
    lineHeight: 1.1
    letterSpacing: "0"
  answer:
    fontFamily: "Jersey 10, VT323, Courier New, monospace"
    fontSize: "72px"
    fontWeight: 400
    lineHeight: 1.05
    letterSpacing: "0.06em"
  stat-value:
    fontFamily: "Jersey 10, VT323, Courier New, monospace"
    fontSize: "26px"
    fontWeight: 400
    lineHeight: 1.2
    letterSpacing: "0.05em"
  body:
    fontFamily: "VT323, Courier New, monospace"
    fontSize: "21px"
    fontWeight: 400
    lineHeight: 1.3
    letterSpacing: "0"
  label:
    fontFamily: "Jersey 10, VT323, Courier New, monospace"
    fontSize: "19px"
    fontWeight: 400
    lineHeight: "24px"
    letterSpacing: "0.03em"
  label-caps:
    fontFamily: "Jersey 10, VT323, Courier New, monospace"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.2
    letterSpacing: "0.1em"
  button:
    fontFamily: "VT323, Courier New, monospace"
    fontSize: "26px"
    fontWeight: 400
    lineHeight: 1
    letterSpacing: "0.14em"
  button-small:
    fontFamily: "VT323, Courier New, monospace"
    fontSize: "20px"
    fontWeight: 400
    lineHeight: 1
    letterSpacing: "0.14em"
  control:
    fontFamily: "VT323, Courier New, monospace"
    fontSize: "20px"
    fontWeight: 400
    lineHeight: 1
    letterSpacing: "0.14em"
  question:
    fontFamily: "VT323, Courier New, monospace"
    fontSize: "21px"
    fontWeight: 400
    lineHeight: 1.15
    letterSpacing: "0.06em"
  input:
    fontFamily: "VT323, Courier New, monospace"
    fontSize: "22px"
    fontWeight: 400
    lineHeight: 1.1
    letterSpacing: "0"
  reading-sans:
    fontFamily: "Poppins, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.55
    letterSpacing: "0"
rounded:
  badge: "6px"
  chip: "8px"
  field: "10px"
  control: "12px"
  card: "14px"
  section: "16px"
  island: "18px"
  pill: "999px"
spacing:
  step-1: "8px"
  label-gap: "10px"
  step-2: "16px"
  island-pad: "20px"
  step-3: "24px"
  home-gap: "34px"
  section-gap: "36px"
components:
  button-primary:
    backgroundColor: "{colors.starlight-lavender}"
    textColor: "{colors.midnight-ink}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "11px 30px 10px"
  button-small:
    backgroundColor: "{colors.starlight-lavender}"
    textColor: "{colors.midnight-ink}"
    typography: "{typography.button-small}"
    rounded: "{rounded.control}"
    padding: "8px 18px 7px"
  choice-toggle:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.midnight-ink}"
    typography: "{typography.control}"
    rounded: "{rounded.control}"
    height: "48px"
  choice-toggle-selected:
    backgroundColor: "{colors.nebula-wash}"
    textColor: "{colors.midnight-ink}"
  input-field:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.midnight-ink}"
    typography: "{typography.input}"
    rounded: "{rounded.field}"
    padding: "11px 14px"
    height: "48px"
  calc-section:
    backgroundColor: "{colors.island}"
    textColor: "{colors.midnight-ink}"
    rounded: "{rounded.section}"
    padding: "24px 20px"
  answer-card:
    backgroundColor: "{colors.nebula-wash}"
    textColor: "{colors.midnight-ink}"
    typography: "{typography.answer}"
    rounded: "{rounded.card}"
    padding: "20px 16px"
  stat-card:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.midnight-ink}"
    typography: "{typography.stat-value}"
    rounded: "{rounded.card}"
    padding: "12px"
  next-card:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.midnight-ink}"
    rounded: "{rounded.section}"
  nav-toggle:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.midnight-ink}"
    typography: "{typography.control}"
    rounded: "{rounded.field}"
    padding: "7px 14px 6px"
  home-tile:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.midnight-ink}"
    rounded: "{rounded.control}"
    padding: "48px 11px 12px"
  home-tile-hot:
    backgroundColor: "{colors.starlight-lavender}"
    textColor: "{colors.midnight-ink}"
  info-popover:
    backgroundColor: "{colors.midnight-ink}"
    textColor: "{colors.popover-text}"
    rounded: "{rounded.field}"
  form-error:
    backgroundColor: "{colors.flare-wash}"
    textColor: "{colors.flare-red}"
    rounded: "{rounded.field}"
    padding: "10px 12px 10px 40px"
---

# Design System: Bodymath.io

## Overview

**Creative North Star: "The Personal Stat Screen"**

Bodymath is a premium fitness and nutrition platform inspired by RPG character progression, set in Bodymath's calm, lavender, pixel-art universe. Using it should feel like discovering, understanding and upgrading your own character in real life. Your TDEE, body fat, protein and 1RM are your stats. Tiny gets bigger as your training hours go up. The strength footer ranks up. The home page puts the numbers on two figures like a character sheet.

The interfaces are clean, sophisticated and science-driven, with subtle gaming influences, deliberate pixel-art details and a sense of discovery. The game layer adds personality to an exceptionally well-designed product. It never costs usability and never makes the platform feel childish. In practice the screen behaves like a well-made tool: answer first, one column, calm surfaces, generous tap targets. Then it earns its charm in the details: the pixel type, the drifting star sky, the lip on a button you press, the check badge on a choice, a character in the footer.

The world is a daylight observatory. A pale periwinkle sky full of pixel stars (drawn on a canvas by `assets/js/sky.js`) stays put behind every page, even across page transitions. Each calculator floats on it as a soft white island. Lavender appears only where the visitor has acted or where their answer is.

**Rejected:** childish gamification, game chrome that slows down getting the answer, light-purple text, blurred floating-card shadows, and smoothed or rescaled pixel art.

**Key Characteristics:**
- Pixel type throughout (VT323 to read, Jersey 10 for numbers and labels), set large because pixel faces run small.
- One sky, many islands: a fixed animated starfield with flat panels resting on it.
- Lavender means yours: your selection, your main action, your answer.
- A hard, blur-free lip marks something you press, and it presses down when tapped.
- Answer first and biggest; supporting numbers flat and smaller; depth goes in expandable rows.
- Pixel art always renders at whole-pixel scale with crisp edges.

## Colors

A cool, low-contrast daylight palette: periwinkle sky, near-white islands, one lavender accent with its own edge and lip shades, and Midnight Ink for every word.

### Primary
- **Starlight Lavender** (#bcb2f6): the accent fill. Used for the main button (Calculate), the home tile you just tapped, slider handles, `+` and check badges, the selected ring on choices, and the "Short answer" tag.
- **Starlight Edge** (#aa9ff0): the 1px border on anything lavender, the border of the selected choice, and the 2px border of the answer card.
- **Starlight Lip** (#8c80dc): the solid shadow under lavender pressables, the dropdown caret, and the pin shadow on gauges.
- **Nebula Wash** (#eeedfc): the pale lavender fill behind the answer, selected choices, the "Next up" card on the home-style island, and menu hover.

### Secondary
- **Dusk Lavender** (#9d91be): the data color. It fills the BMR bar in "Where your calories go" and the loader monogram, and was the original slider-answer underline. Use it for the main share in a chart, never for UI chrome.
- **Comet Violet** (#6f69d4): the one place light-purple text is allowed. Used only for the @trainbloom handle in the footer and the VO2 test "How to do the test" toggle.

### Neutral
- **Daylight Sky** (#e7ebf8): the page background and the starfield's base. Star tints are in the sidecar.
- **Island** (#f7f8fd): calculator sections and the home panel.
- **Paper** (#ffffff): tiles, inputs, toggles and cards inside an island.
- **Orbit Track** (#e3e6f4): segmented-tab tracks, slider tracks and bar backgrounds.
- **Midnight Ink** (#1d1b2e): all text, accent text included, and the fill of info popovers.
- **Dusk Ink** (#4d5170): secondary copy, such as descriptions, answer paragraphs and FAQ bodies.
- **Haze** (#6c7090): units, hints, slider end labels and the ".io" in the wordmark.
- **Far Star** (#8d91ab): the faintest text, such as the home "always free · no sign-up" footnote.
- **Outline Ink** (#242424): pixel icons and the outlines on meters, bars and pins.
- **Quiet Edge / Quiet Lip / Quiet Hover / Quiet Line** (#dcdde3 / #cfd0d8 / #b8b9c3 / #e4e5ea): the neutral greys used on calculator pages (`body.clean`) for section borders, the lip on workout picture tiles, hover borders and hairlines.
- **Field Edge** (#c9cad2): the 1px border on inputs, toggles, "?" badges and expandable rows.
- **FAQ Divider** (#b9b6cc): the 2px rule between FAQ questions and "How this is calculated" rows.
- **Island Edge / Island Lip / Tile Edge / Tile Lip / Tab Lip / Tile Hover** (#cdd1ea / #bfc4e4 / #d5d8ee / #c8cce8 / #c6cae6 / #aeb3dc): the lavender-tinted edges still used on the home page, the header and the nav menu.

### Signal
- **Flare Red** (#c42b3c), with **Flare Wash** (#fdecee), **Flare Edge** (#efb3bb) and **Flare Field** (#fff8f9): form errors only, plus the warm tint on the "Try moving more first" callout.
- **Supplement Check status set:** six fixed foreground, background and edge triples (`status-certified` green, `status-lab` blue, `status-previous` amber, `status-claim` violet, `status-none` slate, `status-na` grey). They exist only on Supplement Check, where the meaning of each level is legal and editorial. Never borrow them for decoration elsewhere.

### Named Rules

**The Lavender Is Yours Rule.** Starlight Lavender marks exactly three things: what you selected, the main action, and your answer. Ordinary borders and shadows on calculator pages are neutral grey, never purple.

**The Ink-Only Text Rule.** There is no light-purple text. Every accent word is Midnight Ink on a lavender surface. Comet Violet on the @trainbloom handle is the single exception.

## Typography

**Reading and Heading Font:** VT323 (fallback Courier New, monospace). A thin terminal pixel face for titles, body copy, inputs, buttons and FAQ text.
**Number and Label Font:** Jersey 10 (fallback VT323). A heavier pixel face for the answer number, stat values, field labels, small caps keys and the "Built by Tony" credit.
**Reading Sans:** Poppins (fallback system-ui). Currently used only for dense reference text (Supplement Check results and hints, the privacy page, the Google sign-in button). Calculators and the home page are 100% pixel type.

Pixel faces read small, so everything steps up: body copy sits at 21px, not 16px. The odd sizes in the scale (16.667px, 33.333px, 41.667px) are the project's own tokens (`--fs-xs`, `--fs-xl`). Copy them exactly rather than rounding.

### Hierarchy
- **Brand Title** (VT323 400, 41.667px, line-height 1): the "✦ bodymath.io" wordmark. It sits in the same place on every page and stays put through page transitions.
- **Page Title** (VT323 400, 34px, line-height 1): a calculator's H1, centred under its pixel icon.
- **Section Title** (VT323 400, 34px; 32px on phones): "Your body", "Your activity", "Your results", left-aligned at the top of each island.
- **Title** (VT323 400, 28px, line-height 1.1): results sub-heads, "Next up" headings and learn-section headings (`clamp(30px, 7vw, 38px)` for the big ones).
- **Answer** (Jersey 10 400, `clamp(56px, 15vw, 72px)`, tracking 0.06em): the one main number, such as Estimated TDEE or the daily target. Nothing else on the page is this big.
- **Stat Value** (Jersey 10 400, 26px, tracking 0.05em): supporting numbers in stat cards (LBM, BMR).
- **Body** (VT323 400, 21px, line-height 1.3): descriptions, FAQ answers, "How this is calculated" bodies. The lede under a page title is 21px at line-height 1.2.
- **Label** (Jersey 10 400, 19px; 18px on phones; line-height 24px; tracking 0.03em; sentence case, centred): field labels such as "Weight" or "Body fat percentage:".
- **Label Caps** (Jersey 10 400, 17px, uppercase, tracking 0.1em): result keys like "ESTIMATED TDEE", "DAILY TARGET", "WHERE YOUR CALORIES GO".
- **Button / Control** (VT323 400, 26px / 20px, uppercase, tracking 0.14em; 0.06em on phones so labels stay on one line): buttons, tabs, toggles and the "calculators" menu tab.
- **Question** (VT323 400, 21px, uppercase, tracking 0.06em): FAQ questions and "How this is calculated" rows. Their answers stay in normal case.
- **Input** (VT323 400, 22px; 24px on phones): numbers typed into fields. Units are VT323 19–21px in Haze, pinned inside the right edge.

### Named Rules

**The Caps Mean Action Rule.** Wide-spaced caps are for things you press (buttons, tabs, toggles, menus), for result keys, and for FAQ questions. Field labels, headings and body text stay in sentence case.

## Layout

- **One centred column.** Calculator pages use `.wrap` (max-width 820px, 16px side padding). The home page is narrower (max-width 480px, 24px side padding, a 34px gap between brand, hero and panel). The header, page icon and title are centred above the column.
- **Sections, not one long card.** A calculator is a vertical stack of separate islands ("Your body", "Your activity", "Your results") with 36px between them. Inside an island: 24px between fields, about 10px from a label to its control, and 28px above the actions.
- **Fields** sit two-up on wide screens (`grid-template-columns: repeat(2, 1fr)`, gap 16px × 20px) and collapse to one column on phones.
- **Phones (≤560px)** follow one 8 / 16 / 24 spacing scale. Every tap target is at least 48px tall, including slider tap areas and an invisible 48px hit area around each 24px "?" badge. The Calculate button goes full width.
- **Small phones (≤380px, iPhone SE)** get a further step down in toggle and button type, so every label stays on one line.
- **Order on every calculator:** inputs → results with the answer first → "Find your daily target" type follow-ups → "Next up" card → learn section → FAQ → the footer scene.
- **The footer** reserves 96px of bottom padding for the planet curve drawn by the sky.

## Elevation & Depth

Depth comes from flat tonal layering (sky → island → paper) plus a single kind of shadow: the **lip**. A lip is a hard, zero-blur offset in a darker tint of the element's own color, like a key cap seen from the front. When pressed, the element moves down the height of its lip and the lip shrinks.

### Shadow Vocabulary
- **Button lip** (`box-shadow: 0 4px 0 #8c80dc`): primary buttons. Pressed: `transform: translateY(3px); box-shadow: 0 1px 0 #8c80dc`.
- **Tile lip** (`box-shadow: 0 4px 0 #c8cce8`): home calculator tiles and the unselected workout-hour picture tiles (`0 3px 0` on calculator pages). Pressed: `translateY(3px)` with a 1px lip.
- **Tab lip** (`box-shadow: 0 3px 0 #c6cae6`): the "calculators" nav tab, the selected home tab, and the sign-in tab (the signed-in circle uses the lavender version, `0 3px 0 #8c80dc`).
- **Island lip** (`box-shadow: 0 5px 0 #bfc4e4`): the home panel only. Calculator islands are flat.
- **Selected ring** (`box-shadow: 0 0 0 3px #bcb2f6`): a selected choice or picture tile. It is a ring, not an elevation.
- **Menu float** (`box-shadow: 0 5px 0 #bfc4e4, 0 16px 32px rgba(40, 36, 90, .14)`): the open nav dropdown. It is the only blurred shadow in the system, because the menu really does float over the page.

### Named Rules

**The Lip Means Press Rule.** A solid lip appears only on something you can press, and pressing it moves it down. Information (stat cards, results, answer cards, explanations, FAQ, "Next up" on calculator pages) is flat, with a thin border. Choice toggles are pressable but flat: they show selection with the ring and check, not with a lip.

**The No-Blur Rule.** No soft drop shadows, glows or glass. Apart from the open nav menu, depth is always a hard, pixel-honest offset.

## Shapes

- **Rounded rectangles, never pills or circles for controls.** The radius steps down as things nest: island 18px → section 16px → card 14px → buttons, toggles and tiles 12px → inputs and nav tab 10px → tabs, slider handle and badges 8px → check and tag badges 6px. The only full pills are slider tracks (999px). The only circle is the signed-in avatar button.
- **Pixel geometry for detail.** Bullets are 7px squares with a 2px offset shadow. The section marker is a 10px square with a 3px offset. Checks, arrows and the ✦ logo are SVGs drawn on a tiny grid with `shape-rendering: crispEdges`.
- **Badges** are small square tiles: `+` / `−` for expandable rows, `?` for info, numbered step badges, and the "!" on form errors (the one round badge).
- **Dividers:** 2px solid FAQ Divider between FAQ and method rows. On calculator pages, hairline (1px) borders do the rest. The dashed dividers belong to the older island style.
- **Pixel art and icons** render with `image-rendering: pixelated`, at whole-pixel multiples only (the workout tiles draw at 1× and 0.667× of a 4× trace). Calculator icons are near-black pixel PNGs at 0.82–0.88 opacity.

## Components

### Buttons
*The lavender key cap: the one thing on the page that says "press me" loudest.*
- **Primary (Calculate, Save):** Starlight Lavender fill, 1px Starlight Edge border, Midnight Ink caps (VT323 26px, tracking 0.14em), 12px radius, padding 11px 30px 10px, with the button lip.
  - Hover: `filter: brightness(1.03)`, nothing moves.
  - Active: drops 3px onto a 1px lip.
  - Phones: full width, min-height 48px, 28px type (24px at ≤380px).
- **Small (Next up, Learn):** the same key cap at 20px type, padding 8px 18px 7px.
- **Sign in:** a small white tab fixed top-right (10px radius, 1px Tile Edge, tab lip, VT323 20px caps). Signed in, it becomes a 38px Starlight Lavender circle with a lavender lip. Its menu is a white card with a tile lip.

### Choice Toggles (segmented options)
*Answers you pick, shown the same way everywhere.*
- **Resting:** white tiles in a row with an 8px gap, 1px Field Edge border, 12px radius, min-height 48px, VT323 caps.
- **Hover:** the border darkens to Quiet Hover.
- **Selected:** Nebula Wash fill, Starlight Edge border, a 3px Starlight Lavender ring, and a 16px lavender check badge (pixel check, 4px radius) before the label.
- Three options to a row shrink to 16–17px type on phones and 13–14px at ≤380px.

### Picture Tiles (workout hours)
*Tiny gets bigger as the number goes up: progression you can see.*
- A four-across grid of white tiles with a tile lip, each showing a Tiny build (from `tools/tiny` art only) above its label.
- **Selected:** the ring, Nebula Wash fill, and a 20px check badge in the top-right corner.

### Inputs
- **Number field:** white, 1px Field Edge, 10px radius, padding 11px 14px, VT323 22px (24px and min-height 48px on phones), unit pinned inside the right edge in Haze.
  - Focus: a 2px Starlight Edge outline and border.
  - Error: a 2px Flare Red border, Flare Field fill, and the label turns Flare Red.
- **Slider:** a 10px Orbit Track rail (999px radius, 1px edge) and a 24px Starlight Lavender handle (8px radius, lavender lip). The live answer sits in the label at 1.4em, over a fixed-width 4px Answer Underline sized to the widest value, so nothing shifts while dragging. End labels go underneath in Haze.
- **Form error at the button:** Flare Wash panel, 2px Flare Red border, 10px radius, VT323 20px, and a round red "!" badge. It appears directly under Calculate.

### Cards and Islands
- **Calculator Section (island):** Island fill, 1px Quiet Edge, 16px radius, padding 24px 20px (20px 16px on phones), section title top-left. Flat.
- **Answer Card:** Nebula Wash fill, 2px Starlight Edge border, 14px radius, padding 20px 16px. A Label Caps key, the Answer number, then one line of Dusk Ink explaining it. There is only one answer card per result.
- **Stat Card:** white, 1px border, 14px radius, 12px padding, two to a row. Label Caps key with a "?" badge, Stat Value, short description.
- **Next Up Card:** a flat white card on calculator pages (a lavender-washed tile with a lip in the home-style island). A Label Caps "Next up", a Title, a sentence, and a small button.
- **Info Popover:** a "?" badge (24px, white, 1px Field Edge) opens a Midnight Ink bubble with Popover Text, 10px radius and a lavender lip.

### Expandable Rows and FAQ
- **"See what each part means" rows:** white, 1px Field Edge, 12px radius, min-height 48px, with a 26px lavender `+` badge on the left that becomes `−` when open.
- **FAQ and "How this is calculated":** a flat accordion with 2px FAQ Divider rules. Questions in VT323 caps with a `+` / `−` at the right. Answers in VT323 21px Dusk Ink, with no highlighter bars. An optional "Short answer" line has a lavender tag. An opened answer fades in from 4px above over 0.28s.

### Navigation
- **Header:** the brand title centred at the top, linking home, with a small "calculators" tab under it. The tab is white, 1px Tile Edge, 10px radius, tab lip, VT323 caps, and has a lavender caret that flips when open.
- **Menu:** an Island panel (14px radius, menu float shadow) listing every calculator in VT323 21px. The current page and hover get Nebula Wash. "All calculators" comes first, under a dashed rule.
- The home page has no header bar: the grid is the navigation.

### Home Calculator Tile (signature)
*A level-select screen.*
- White tiles in a 2-up grid, 12px radius, tile lip.
- A pixel ↗ arrow (Tile Arrow) sits top-left and a pixel icon top-right. The name sits at the bottom in VT323, sized to the container so the longest line fits.
- The tile you tap turns Starlight Lavender with a lavender lip as the page heads to that calculator.
- Above the grid, a tab track ("ALL TOOLS / NUTRITION / TRAINING") filters it. The title "CHOOSE A CALCULATOR" uses wide 0.18em caps.

### Stat Screen Hero (signature)
- Two outlined figures (his and hers, stroke #3d3974) on the home page.
- Five stats light up one at a time, zig-zagging down: a glowing dot on the body, a dotted line drawing out to the side, and the number counting up in Jersey 10.
- The tagline types itself out with a block cursor after the stats finish.

### Footer Scene (signature)
- "Built by Tony" (Jersey 10, 22px, Outline Ink) and "@trainbloom ↗" (19px, Comet Violet) sit beside a small pixel scene that changes per calculator. Each scene animates when the footer comes into view.

### The Sky (signature)
- A fixed canvas starfield on a 2px art grid.
- Stars twinkle by stepping between fixed brightness levels (no smooth glow), and "+" sparkles grow and shrink their arms.
- Three depth layers drift with scroll. The sky's clock and offset carry over between pages, so it never restarts.
- With reduced motion it holds still.

## Do's and Don'ts

### Do:
- **Do** keep Starlight Lavender (#bcb2f6) for the selection, the main action and the answer, and nothing else.
- **Do** set all text in Midnight Ink (#1d1b2e) or its greys (Dusk Ink #4d5170, Haze #6c7090). On a lavender surface the text is still Midnight Ink.
- **Do** give a solid, blur-free lip (`0 4px 0`) only to things you press, and make them drop on `:active` (`translateY(3px)`, 1px lip).
- **Do** keep information flat: a 1px border (#dcdde3 or #c9cad2) on Paper or Island.
- **Do** lead every result with one Answer Card (Jersey 10, `clamp(56px, 15vw, 72px)`) and keep supporting stats at 26px.
- **Do** use the phone scale (8 / 16 / 24px), 48px minimum tap targets, and 36px between sections.
- **Do** set buttons, tabs and toggles in VT323 caps tracked 0.14em (0.06em on phones), and field labels in Jersey 10 sentence case.
- **Do** render every pixel asset with `image-rendering: pixelated` at whole-pixel scale, and draw small icons as `crispEdges` SVG on a grid.
- **Do** give every animation a `prefers-reduced-motion` fallback that removes it (the view transitions, step-ins, FAQ open, typing and sky already do).
- **Do** keep the gaming layer in the details (characters, progression, stat language, the sky) while the task itself stays fast and plain.

### Don't:
- **Don't** let gamification cost usability or make the platform feel childish. No game chrome between the visitor and their number.
- **Don't** use light-purple text. Comet Violet (#6f69d4) on the @trainbloom handle is the one exception.
- **Don't** put lips on stat cards, result cards, explanations or the FAQ. Don't use blurred drop shadows, glows or glass anywhere except the open nav menu's float.
- **Don't** add a second accent color. Flare Red is only for errors and the "move more first" tint, and the Supplement Check status colors stay on Supplement Check.
- **Don't** smooth, stretch or redraw pixel art (Tiny's rules live in `tools/tiny/README.md`).
- **Don't** round the fractional type tokens (16.667px, 33.333px, 41.667px).
- **Don't** reuse the legacy dark-bar header and its 0.2em-tracked uppercase labels from `site.css` (privacy and 404 still use them) on new pages. New pages are daylight pages with the sky.
- **Don't** use full-pill buttons or round controls. Controls are 8–12px rounded rectangles.

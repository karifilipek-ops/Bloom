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
  coming-soon-ink: "#5f6384"
  coming-soon-marker: "#cfd0e0"
  coming-soon-marker-lip: "#adb0c8"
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
    fontFamily: "BM Pixel, VT323, Courier New, monospace"
    fontSize: "72px"
    fontWeight: 400
    lineHeight: 1.05
    letterSpacing: "0.06em"
  stat-value:
    fontFamily: "BM Pixel, VT323, Courier New, monospace"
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
    fontFamily: "BM Pixel, VT323, Courier New, monospace"
    fontSize: "19px"
    fontWeight: 400
    lineHeight: "24px"
    letterSpacing: "0.03em"
  label-caps:
    fontFamily: "BM Pixel, VT323, Courier New, monospace"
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
  back-to-tools:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.midnight-ink}"
    rounded: "{rounded.control}"
    padding: "11px 23px 10px"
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

Bodymath is a premium fitness and nutrition platform inspired by RPG character progression, set in Bodymath's calm, lavender, pixel-art universe. Using it should feel like discovering, understanding and upgrading your own character in real life. Your TDEE, body fat, protein and 1RM are your stats. Tiny gets bigger as your training hours go up. The strength footer ranks up.

The interfaces are clean, sophisticated and science-driven, with subtle gaming influences, deliberate pixel-art details and a sense of discovery. Bodymath should feel like an exceptionally well-designed fitness and nutrition platform with gaming DNA, not a video game with fitness features. The game layer adds personality and never costs usability or makes the platform feel childish.

**Retro, not arcade. Minimalist, not generic. Game-inspired, not cartoonish. Distinctive, not decorative.**

The existing aesthetic is the foundation, not the ceiling. This document records what is built, and it states which parts are permanent. New work should raise Bodymath's visual quality, originality, sophistication and usability, not just reproduce today's components. Bodymath's own identity takes precedence over generic recommendations from any design plugin.

**Standing reference: Krillion.io** (inspected 2026-12-11). What to learn from it:
- It sets everything in one pixel family (VT323, self-hosted, 11–34px) with deliberate tracking: about 0.06em on body text, about 0.14em on caps buttons, up to 0.3em on titles.
- Its chrome is quiet and muted, so the illustrated pixel world carries the personality.
- One scene leads each screen.

What not to copy: its dark ocean palette, CRT scanlines, chromatic-aberration logo, sharp-cornered outlined boxes, and its 11–15px body sizes. Bodymath reads larger on purpose.

### How to read this document
Each rule below carries one of four tags.
- **[Principle]**: brand-wide and permanent. Changing one needs Tony's approval.
- **[Default]**: an established default. Reuse it unless a better solution is clearly justified. New patterns are welcome when they meaningfully improve quality or function, with the reason stated.
- **[Calculator]**: a pattern specific to the calculator pages. It is not a requirement for dashboards, trackers, profiles, games or other app-like features.
- **[Legacy]**: a current implementation detail or exception. It is recorded so nobody copies it by accident. Existing pages that show it are not changed without Tony's approval.

The frontmatter tokens are the values in use today. For existing surfaces they are binding. For new work they are the default palette and scale. New tokens are added to the frontmatter when they ship, following the rules below.

**Key Characteristics:**
- Pixel type throughout (VT323 for everything), set large because pixel faces read small.
- One sky, many islands: a fixed, animated pixel starfield with flat surfaces resting on it.
- Lavender means yours: your selection, your main action, your result.
- Tactile versus flat: a hard, blur-free lip marks what you press. Information stays clean and flat.
- Answer first and biggest, supporting detail quieter, depth tucked into expandable rows.
- Simple, intentional pixel art at whole-pixel scale. The characters carry the RPG layer.

## Colors

A cool, low-contrast daylight palette: periwinkle sky, near-white surfaces, one lavender accent with its own edge and lip shades, and Midnight Ink for words.

### Principles
- **[Principle] Lavender is the brand accent.** Starlight Lavender and its edge, lip and wash shades are the primary accent, and color is always intentional.
- **[Principle] Secondary colors are allowed when they do a job.** The legitimate jobs are habit categories, charts and data visualization, progression and XP, achievement rarity, functional feedback, and character customization. Each secondary color:
  - is chosen to sit with the whole palette: cool daylight, softened rather than saturated, in a similar lightness band to the lavender family;
  - has one named job;
  - passes contrast (4.5:1 for text, 3:1 for graphics and boundaries);
  - never carries meaning alone (pair it with a label, icon, position or pattern);
  - is added to the frontmatter as a named token when it ships.
- Arbitrary decorative colors, oversaturated hues and stock "AI palette" combinations are out.

### Primary
- **Starlight Lavender** (#bcb2f6): [Default] the accent fill. Used for the main button, the home tile you just tapped, slider handles, `+` and check badges, the selected ring, and the "Short answer" tag.
- **Starlight Edge** (#aa9ff0): [Default] the 1px border on lavender things, the selected border, and the 2px border of the answer card.
- **Starlight Lip** (#8c80dc): [Default] the solid lip under lavender pressables, and the dropdown caret.
- **Nebula Wash** (#eeedfc): [Default] the pale lavender fill behind the answer and behind selected choices, and menu hover.

### Secondary (in use today)
- **Dusk Lavender** (#9d91be): [Default] the data color. It fills the loader monogram. Use it for the main series in charts, not for UI chrome.
- **Flare Red** (#c42b3c), with **Flare Wash** (#fdecee), **Flare Edge** (#efb3bb) and **Flare Field** (#fff8f9): [Default] functional feedback. Used for form errors and the warm tint on the "Try moving more first" callout.
- **Supplement Check status set** (`status-*` tokens: certified green, lab blue, previous amber, claim violet, none slate, n/a grey): [Default] the meaning of each level is legal and editorial, so these stay on Supplement Check.
- **Character palettes** (Tiny, Oobi, the footer scenes, customization swatches in `assets/js/characters.js`): [Principle] these belong to the art and are never repurposed as UI colors.
- **Comet Violet** (#6f69d4): [Legacy] light-purple text on the VO2 "How to do the test" toggle. It measures 3.79:1 on the sky and fails AA (see Accessibility). The @trainbloom footer handle no longer uses it: it is Midnight Ink, underlined on hover (A4, fixed).

### Neutral
- **Daylight Sky** (#e7ebf8): [Principle] the page background and the starfield base.
- **Island** (#f7f8fd) and **Paper** (#ffffff): [Default] surfaces and the controls inside them.
- **Orbit Track** (#e3e6f4): [Default] tab tracks, slider tracks, bar backgrounds.
- **Midnight Ink** (#1d1b2e): [Principle] all text, accent text included. It is also the fill of info popovers.
- **Dusk Ink** (#4d5170): [Default] secondary copy. It passes AA on every surface.
- **Haze** (#6c7090): [Default] units, hints, end labels and the ".io". It passes on Paper and Island only (4.5:1 and up) and fails on Sky, Orbit Track and Nebula Wash.
- **Far Star** (#8d91ab): [Default] small decorative dots only (the one in the home "always free · no sign-up needed" line). Never text: it measures 2.60:1 on the sky.
- **Outline Ink** (#242424): [Default] pixel marks and the outlines on meters, bars and pins.
- **Quiet Edge / Quiet Lip / Quiet Hover / Quiet Line / Field Edge / FAQ Divider**: [Calculator] the neutral greys of the calculator cleanup (`body.clean`).
- **Coming Soon Ink** (#5f6384) and its grey marker (#cfd0e0 over #adb0c8): [Default] the home page's "Coming soon" list, which stays quieter than the tools that work.
- **Island Edge / Island Lip / Tile Edge / Tile Lip / Tab Lip / Tile Hover**: [Legacy] lavender-tinted edges still used on the home page, the header, the nav menu and the sign-in key. New informational surfaces use neutral edges.

### Named Rules

**The Lavender Is Yours Rule.** [Principle] Starlight Lavender marks interaction and your result: what you selected, the main action, your answer. It is never decoration, never a background for information, and ordinary borders are neutral.

**The Ink-Only Text Rule.** [Principle] Words are set in Midnight Ink or its greys. Accent color sits behind or beside text, never in it. Comet Violet is the one current exception, and it is legacy.

## Typography

### Verified rendering (2026-12-31)
**VT323 is the site's only typeface.** Jersey 10 was retired in December 2026. `assets/css/fonts.css` serves VT323 under three names, all self-hosted WOFF2 with `font-display: block`:
- **`VT323`**: the site's cut (0.06em spacing built in), drawn at 86% of the size asked for. So 21px text has letters about 18px tall: judge line spacing on the drawn letters, not on the CSS number.
- **`BM Pixel`**: the same file at 96%, for the roles Jersey 10 used to fill (numbers, labels, section headings, buttons).
- **`VT323 Native`**: the original VT323 at full size, for the wordmark, the member pages, the Supplement Research Index and the fiber food list.

Checked in Chromium through DevTools on every calculator, the home, member, legal and 404 pages and the Supplement Index: text renders in VT323 apart from Poppins on the pages listed under Families, and a few characters VT323 doesn't have, which fall back to a system face: the subscript in "VO₂", the footer's "↗", and emoji. Write "VO2" in new copy.

### Principles
- **[Principle] The calculator typography is the approved reference.** That means the TDEE results (answer number, stat values), section headings and supporting text. Preserve how it looks.
- **[Principle] No new fonts, no removed fonts, and no type changes to existing interfaces without Tony's approval.** Improve readability through size, spacing, contrast and hierarchy before considering a different family.
- **[Principle] Refined retro, not arcade.** No Poppins and no generic modern SaaS sans in new work. Also no excessively chunky arcade faces and no overly playful game fonts.
- **[Principle] Bodymath reads larger than its references.** Pixel faces read small, so body text sits at 21px, not Krillion's 17px or a web-default 16px. Never take sizes down to match a reference.

### Families
- **VT323**: [Principle] the only face, for reading, headings, numbers, labels, inputs and buttons. Hierarchy comes from size, spacing, case and the hard lilac shadow, never from a second family.
- **BM Pixel** (`--pixel`): [Default] VT323 drawn a step larger, for numbers, field labels, result keys and the "Built by Tony" credit. A size role, not a second font.
- **Poppins**: [Legacy] it remains the `body` default family in `site.css`, and shows on Supplement Check, one line on Profile, parts of the Workout tracker and the Google sign-in button (Google's own brand rule). Never use it in new work. Replacing it on those surfaces needs approval.

The odd sizes in the scale (16.667px, 33.333px, 41.667px) are the project's own tokens (`--fs-xs`, `--fs-xl`). [Default] Copy them exactly. Don't round them.

### Hierarchy
- **Brand Title** (VT323, 41.667px): [Principle] the "✦ bodymath.io" wordmark. It stays in the same place through page transitions. On the home page it is larger (`--fs-home`: `min(14vw, 60px)` on phones, 64px above 560px).
- **Page Title** (VT323, 34px): [Calculator] centred under the calculator's icon.
- **Section Title** (VT323, 34px; 32px on phones): [Calculator] "Your body", "Your results", left-aligned in each section.
- **Title** (VT323, 28px, line-height 1.1): [Default] sub-heads.
- **Answer** (BM Pixel, `clamp(56px, 15vw, 72px)`, tracking 0.06em): [Default] the one main number on a screen. Nothing else is this big.
- **Stat Value** (BM Pixel, 26px, tracking 0.05em): [Default] supporting numbers.
- **Body** (VT323, 21px, line-height 1.3): [Default] descriptions and answers, in Dusk Ink.
- **Label** (BM Pixel, 19px, sentence case, tracking 0.03em): [Default] field labels, left-aligned with their control (Tony, 31 Dec 2026).
- **Label Caps** (BM Pixel, 17px, caps, tracking 0.1em): [Default] result keys like "ESTIMATED TDEE".
- **Button / Control** (VT323, 26px / 20px, caps, tracking 0.14em; 0.06em on phones): [Default] buttons, tabs, toggles, the nav tab. The tracking matches Krillion's.
- **Question** (VT323, 23px, sentence case, tracking 0.01em): [Calculator] FAQ and "How this is calculated" rows.
- **Input** (VT323, 22px; 24px on phones): [Default] typed values, with the unit in Haze inside the field.

### Named Rules

**The Caps Mean Action Rule.** [Default] Wide-spaced caps are for things you press and for result keys. FAQ questions, labels, headings and body stay in sentence case. This deliberately overrides generic advice against all-caps labels. One exception, drawn by Tony (29 Dec 2026): the rank tool's entry form, whose toggles and button are in sentence case. Don't copy it elsewhere without asking him.

## Layout

- **[Principle] Layout follows function.** The centred single column is a calculator pattern, not a house style. Dashboards, trackers, the profile, games and future app-like features use whatever layout suits the job: multi-column at desktop, persistent navigation, dense data views, a full-bleed scene. Every one of them is mobile-first.
- **[Principle] Group with space and type before boxes.** Don't chop content into a repetitive grid of rounded cards. A surface earns its border by holding something the visitor acts on, or a distinct unit of information.
- **[Default] Phones (≤560px):** one 8 / 16 / 24px spacing scale, 36px between major sections. Every tap target is at least 48px, which is a house standard stricter than WCAG's 24px. Small phones (≤380px) step type down so labels stay on one line.
- **[Calculator] The column:** `.wrap` is 820px max with 16px side padding. The home page column is 480px with a 34px gap; from 1000px wide, Nutrition and Training stand side by side, with "Coming soon" under Training. The header, icon and title are centred.
- **[Calculator] Sections:** a vertical stack of separate sections ("Your body", "Your activity", "Your results"). Fields sit two-up on wide screens and one column on phones. About 10px from label to control, 24px between fields. From 700px up, a question with a single control sits in a 440px column in the middle, as wide as Calculate, with its label on the column's left edge; where questions sit two to a row it takes one of the two columns.
- **[Calculator] Order:** inputs → results (answer first) → follow-up targets → "Next up" → learn section → FAQ → footer scene.
- **[Default] The footer** reserves 96px of bottom padding for the sky's planet curve. On member screens it ends 24px above the tab bar instead, and always starts below the first view.

## Elevation & Depth

Depth comes from flat tonal layering (sky → island → paper) plus one kind of shadow, the **lip**. A lip is a hard, zero-blur offset in a darker tint of the element's own color, like a key cap seen from the front. Pressing the element moves it down the height of its lip.

### Named Rules

**The Lip Means Press Rule.** [Principle] Raised, tactile elements communicate interactivity: a lip appears only on something you can press, and pressing it moves it down. Informational surfaces (results, stat cards, explanations, the FAQ) stay clean and flat with a thin border. Not every pressable needs a lip: choice toggles are flat and show selection with a ring and a check.

**The No-Blur Rule.** [Principle] Ordinary interfaces get no soft drop shadows, glows, glassmorphism or decorative gradients. The open nav menu's float is one interface exception, because it really does sit over the page. The other is the page behind a bottom sheet, which blurs and dims (Tony's approved share mockup, Dec 2026).

### Purposeful effects
- **[Principle]** Glows, light, particles, gradients and bigger motion are allowed where they mean something: illustrations, pixel-art scenes, animations, celebrations and achievement unlocks. They stay inside the scene or the moment, never on routine chrome.

### Shadow Vocabulary
- **Button lip** (`0 4px 0 #8c80dc`; pressed `translateY(3px)` + `0 1px 0`): [Default] primary and small buttons.
- **Tile lip** (`0 4px 0 #c8cce8`; `0 3px 0 #cfd0d8` on calculator picture tiles): [Default] home tiles, workout picture tiles.
- **Tab lip** (`0 3px 0 #c6cae6`): [Default] the nav tab, the sign-in key.
- **Selected ring** (`0 0 0 3px #bcb2f6`): [Default] selection, which is a state, not elevation.
- **Menu float** (`0 5px 0 #bfc4e4, 0 16px 32px rgba(40, 36, 90, .14)`): [Default] the open nav dropdown only.
- **Island lip** (`0 5px 0 #bfc4e4`): [Legacy] the home panel still has one, even though it holds information. Don't copy it.

## Shapes

- **[Default] Rounded rectangles, radius stepping down as things nest:** island 18px → section 16px → card 14px → buttons, toggles and tiles 12px → inputs and nav tab 10px → tabs, slider handle and badges 8px → small tags 6px. Slider tracks are the only full pills. The signed-in avatar is the only circle. Vary radius with hierarchy, not one radius on everything. A new pattern may use a different form language when it has a reason.
- **[Default] Pixel geometry for detail:** 7px square bullets with a 2px offset, the 10px section marker, and pixel checks, arrows and the ✦ logo drawn as `crispEdges` SVG on a small grid.
- **[Calculator] Dividers:** 1px hairlines, FAQ and method rows included (#b9b6cc there). [Legacy] Dashed dividers belong to the older island style.

### Pixel art and iconography
- **[Principle] Simple beats detailed:** clean silhouettes, minimal shading and a restrained palette. Every graphic must stay recognisable at its smallest size.
- **[Principle] Consistent pixel density:** one art-pixel size within an icon family or a scene. Render at whole-pixel multiples with `image-rendering: pixelated`, never smoothed, resampled or stretched.
- **[Principle] One family per job:** icons in a set share size, weight and treatment. No mixing outlined with filled, no unnecessary outlines, no decorative clutter, no AI-looking over-rendered detail.
- **[Principle] Established characters are fixed.** Tiny's art and motion come only from `tools/tiny/` (see its README). The per-calculator footer scenes and Oobi keep their existing specifications.
- **[Default] Tool icons** (`assets/icons/*.svg`, approved by Tony 2026-12-21): one family of rounded line icons in Dusk Ink (#4d5170), baked into each file and shown at full opacity (on Profile's dark Your stats panel, where they are drawn inline, they take the panel's light lavender #cfc8f5), with a single stroke weight and round caps. Their strokes are heavier than the pixel type, so they take the lighter ink and the text keeps the darkest one (Tony, 2026-12-22). Every file is the same square box with the art centred in it, so stroke weight and optical size match across the set; size an icon by its box (29px on a home tile, the hero token above a page title, 26px on a gauge pin), never by its art. This set is the one exception to pixel art in iconography: the tile arrows, bullets, logo star and other small marks stay pixel geometry. A new tool's icon must be drawn in this family (same box, stroke and caps), and changing the set needs Tony's approval.

## Components

**[Principle]** Existing component shapes, spacing, type and sizing are strong defaults, not restrictions. Build a better component when it meaningfully improves quality or function, keep the Lip Means Press rule, and record it here once it ships.

### Buttons
*The lavender key cap: the loudest "press me" on the page.*
- **Primary (Calculate, Save):** [Default] Starlight Lavender with a Starlight Edge border, Midnight Ink caps (VT323 26px, tracking 0.14em), 12px radius, padding 11px 30px 10px, and the button lip.
  - Hover: `brightness(1.03)`.
  - Active: drops 3px onto a 1px lip.
  - [Calculator] The button that ends a calculator form (Calculate) or a step inside a result (See my level) is the finish line: centred, up to 440px wide, full width on phones, at least 56px tall, 12px corners and a 5px lip (pressed: drops 4px onto a 1px lip). Save, the weigh-in buttons and "Start tracking free" are the same key: one main button everywhere (Tony, 31 Dec 2026).
- **Small (Next up, Learn):** [Default] the same key cap at 20px, padding 8px 18px 7px.
- **Sign in:** [Default] a small white key with a tab lip, centred in the footer under Tiny's lockup and above the legal links. It opens the sign-in sheet (Google and email), which slides up from the bottom of the screen, or to the middle of a wide one. Signed in, it is a 38px lavender circle top-right.

### Choice toggles
*Answers you pick, shown the same way everywhere.*
- [Default] White tiles with an 8px gap, a 1px Field Edge border, 12px radius, 48px tall, VT323 caps.
- Selected: Nebula Wash fill, Starlight Edge border, a 3px lavender ring, and a 16px pixel check before the label.

### Picture tiles
*Progression you can see.*
- [Default] A grid of white tiles with a lip, each showing a character state (the four Tiny builds for workout hours; the four Kiki builds when Female is picked: Tony's own "Kiki Off Duty, Happy" art (Dec 21), used exactly as supplied, trimmed to a shared floor and scaled together so her tallest build is exactly as tall as Tiny's tallest (104 units). Every figure, Tiny's and Kiki's, stands in that same 104-unit box with its feet on the same floor, so both rows have the same height, floor line and headroom above the tallest figure (16px on phones, 20px on desktop). Tiny's 2–4 hr build is drawn one art pixel shorter than his 0–1 hr build, so it is shown about 2% larger (45 × 89) to keep the progression in order). Switching gender swaps them with one motion: each figure sinks into its tile floor (140ms) and the other rises out of it (280ms, `cubic-bezier(.22, 1, .36, 1)`), 40ms apart left to right, clipped by a plain overflow frame around each figure (not an animated clip-path, which iOS Safari drops while a transform runs); the art itself is never scaled or retimed, and with reduced motion the swap is instant.
- Selected: ring, wash, and a check badge in the top-right corner.

### Inputs
- **Number field:** [Default] white, 1px Field Edge, 10px radius, VT323 22px (24px and 48px tall on phones), unit pinned inside in Haze.
  - Focus: 2px Starlight Edge.
  - Error: 2px Flare Red border, Flare Field fill, red label.
- **Slider:** [Default] a 10px Orbit Track rail and a 24px lavender handle with a lip. The live answer sits beside the label at 1.4em over a fixed-width underline, so nothing shifts while dragging. The handle stays inside the rail at both ends, never hanging past it.
- **Form error:** [Default] directly under the main button. Flare Wash, 2px Flare Red border, round "!" badge, VT323 20px.

### Results and information
- **Answer card:** [Default] one per result. Nebula Wash, 2px Starlight Edge border, 14px radius. Label Caps key, then the Answer number, then one line of Dusk Ink.
- **Stat strip:** [Default] the figures under an answer share one white strip, 1px border, 14px radius, flat, a column each with a hairline between. Never separate boxes.
- **VO2 scale:** [Calculator] five levels that fill up to the visitor in Accent Lip, a Midnight Ink "You" flag, the number each level starts at under the bar, and one line saying how far the next level is.
- **Diet chart:** [Calculator] weight against weeks, from today to the goal, with the fast and slow finish marked by date. It draws itself once; reduced motion shows it finished.
- **Section:** [Calculator] Island fill, 1px Quiet Edge, 16px radius, 24px 20px padding, flat.
- **"Where your calories go":** [Calculator] the day as a sum. One row a part, its short name first and what it means after it in Dusk Ink ("BMR (basal metabolic rate)"), its calories on the right at the same size with no plus sign, and a square 12px bar under it that starts where the row above stopped. The part itself is Starlight Lip (#8c80dc), what is already counted is #d0caf5, and the total (TDEE) is a full ink bar under a rule (Tony, Dec 31).
- **Digits on a night panel:** [Default] their hard drop is the dark violet #655d9f, never lavender, which fills the holes in an 8 or a 9.
- **Supplement list row:** [Default] the short-name tile, the name with its study count under it, and one overall grade at the end. The overall grade is the middle one of the supplement's three best grades, so a single strong result can't carry it. It is worked out in `sx-view.js`, never set by hand.
- **Next up card:** [Calculator] no box. The words "Next up" as a centred results heading (26px caps with the lavender drop, like "Where your calories go"), 14px above one small button that names what you get ("Get my protein target"). Nothing else (Tony, Dec 23 and 31).
- **Unanswered questions:** [Calculator] sex, workout hours, age range and goal start empty (`data-unset`). Calculate asks for the first one missing, top to bottom, with the form error.
- **Old answers:** [Calculator] changing any answer, the units included, hides the results until the button is pressed again. Switching units converts the numbers already typed; switching straight back restores them exactly. `calc.js` does both.
- **Coming back:** [Calculator] Back, Forward or a refresh brings back every answer and the result, at once and where the visitor was. `calc.js` does it. Fiber stores nothing, so it starts over.
- **Body fat slider:** [Calculator] starts at 20% for men and 28% for women, follows a change of sex, and stays put once it's set. `calc.js` does it.
- **A choice that doesn't fit them:** [Calculator] grey (40% opacity) and not tappable, with one centered Haze line under the group saying which and why. See TDEE's pace buttons: a pace below BMR. Never grey out every choice: the gentlest stays and stops at the limit, and the line says so.
- **Info popover:** [Default] a "?" badge opens a Midnight Ink bubble.
- **Expandable row:** [Default] white, outlined, 48px tall, with a lavender `+` / `−` badge on the left.
- **FAQ:** [Calculator] a flat accordion with 1px dividers and sentence-case questions; the open one turns violet (#5a4aa8).

### Navigation
- **Header:** [Default] the wordmark, centred, linking home, with a "Back to all tools" button under it (white, 10px radius, 3px lip, a line arrow ← in violet, VT323 sentence case at the secondary-action size, 40px tall with a 48px tap area). It stays narrower than the wordmark so it reads as a step below it. On the Supplement Research Index's list it sits at the left of the header: an arrow on phones, the full button from 860px. Under it every tool opens the same way, the Index and "Where Do You Rank?" included (Tony, 1 Jan 2027): its own line icon, its name and one line on what it does, centred. The bottom-of-page "Back to all tools" on the Coming soon and Supplement Research Index pages keeps the larger 49px size and uses the same arrow. It replaced the old "calculators" menu tab in Dec 2026; the home page lists every tool. Pages without the sky still use the old menu bar.
- **Home sections:** [Default] (Tony, 29 Dec 2026) the home page has no header bar, because the tools are the navigation. One panel holds every tool in view, with no tabs or filter: Nutrition, Training, then Coming soon. Each section has its name in VT323 caps (22px), a 1px rule and a small square marker, then its tiles two to a row, 30px between sections. A tile left alone in the last row spans it. Future app-like areas may need persistent navigation (see Layout).
- **Member tab bar:** [Default] the members' persistent navigation (Profile, Weight, Habits, Calculators): a white bar fixed to the bottom, opaque down through the home indicator (every member page is `viewport-fit=cover`), four equal cells, each the whole tap target (at least 48px). Each cell is a glyph from the tool icon family (26px box, Dusk Ink: Weight and Habits are `weight.svg` and `habit.svg`; Profile and Calculators are drawn in the same box, stroke and caps) over a 17px VT323 label. The selected tab has a 56 × 32 Starlight Lavender indicator with a 1.5px Midnight Ink edge behind its glyph (so it never relies on colour alone) and a Midnight Ink label; the others are Dusk Ink. A tap answers at once in the label; the indicator travels with the screens as one motion, never ahead of them (380ms, `cubic-bezier(.4, 0, .2, 1)`, transforms only, behind the glyphs). The slide sets off only once the new page has finished drawing itself (it stands at its start until then), and anything that redraws the page from its data waits for it to land: on an iPhone a slide that starts sooner shows up half way across. The new screen comes from the side its tab is on and pushes the old one out edge to edge, so the two are never on top of each other; from 720px wide the old one clears first and the new one settles in from 56px. The bar, the wordmark and the sky stay still (on a scrolled page the header travels with its page). The home tile, the wordmark, Back and Forward run the same trip, Back in reverse. The Profile ↔ Weight card grow plays only from the card's own link and Back from it. With reduced motion the indicator jumps and the swap is instant.
- **Member night panels (Profile and Weight):** [Default] what a member reads about themself sits on one dark panel (`.mb-night`, and Your stats' `.pf-statlist`; Tony, 2026-12-31): #1d1b2e with a 2px edge of the same, 17px corners, the 6px lavender lip and `sky.js`'s stars. White for values, #e3defa for a sentence, #cfc8f5 for labels, units and dates, `rgba(255, 255, 255, .18)` for the rules between rows, #bcb2f6 for lines, marks and the focus ring, #ff9385 for a trend going the wrong way. On Profile that is Weight trend, Current goals and Your stats; on Weight it is the trend chart, Next milestone and Predictions. No text on them is under 17px. On Profile every title stands outside its panel, 12px above it and at least 28px below the block before, with its link at the right end of the same line.
- **Trend card (Trending Weight Tracker):** [Default] a night panel in every state: the signed-out example, weigh-ins kept on this device, and a member's (Tony, 1 Jan 2027). The trend is the one cyan line (#83e5f6, 3.5px) over a low tint of itself; the daily weights are quiet lavender stems and dots (#bcb2f6), so the noise never reads as the trend. A change the wrong way is the coral fill. While it grows with the scroll it is two pieces, body and foot, and each is its own window onto the stars.
- **Check list (Trending Weight Tracker, "What it does"):** [Default] the site's one check, as on "logged today": a 22px violet circle (#6e5eae) with a white tick, centred on the first line of its point. No box, ring or edge round it.
- **Two-line rows (Predictions):** [Default] a quiet 19px line over a 25px value on both sides, so left and right share two baselines and the pair is centred between the rules.
- **The tracker's header:** [Default] the Trending Weight Tracker opens like every calculator (icon, name, one line on what it does, the same sizes and gaps), signed in or out. Its 7D / 30D / 90D / 1Y range is the site's tab strip, with no edge drawn round the chosen tab; on the night panel it is a #2b2947 strip with the chosen tab in Starlight Lavender and Midnight Ink.
- **Character on the milestone line:** [Default] at least 84px tall, whole-pixel scaled, standing on the line with clear space under the words above. Never shrink a character to fit a block: give the block the height.
- **Profile's name:** [Default] centred under the room at 32px, and on its own line below it a pen with an underlined "Edit character" (21px). Both lines are one link to the character page, which carries the same words as its title.

### Signature components
- **Home calculator tile:** [Default] a level-select tile. Line icon top-left, the name at the bottom on the same left edge. No arrow (Tony, Dec 31). It turns lavender when tapped. Names take two lines from 360px up (17px to 22px with the tile's width).
- **Coming soon list:** [Default] (Tony, 29 Dec 2026) tools that aren't ready are never tiles. They are rows in one flat outlined list with no lip: a 24px line icon and the name, 48px tall, a hairline between them, under a Haze heading. Each row opens that tool's preview page and lights up lavender when tapped.
- **Rank card ("Where Do You Rank?"):** [Calculator] the one dark result card, from Tony's approved design (Dec 2026): a night panel with a 6px lavender lip, the visitor's own result at the top left as an editable field (36px; no line under it and no keys around it) under the test's name in capitals ("BENCH PRESS · EST 1RM"), its unit small beside it (253 lb), across from it the share at the top right in the same figures ("Top" over "19%"; Fastest, Tallest or Lowest where that says it better; a dotted underline marks it as the number that matters: Tony, 28 Dec 2026), and the curve of everyone below: always one smooth bell that tapers to the baseline at both ends, never cut off. The graph keeps one height (173px) and never changes size as the page scrolls (Tony, 28 Dec 2026). Never the word percentile or "81st": only "Top 19%" in the corner, which is what the line under the curve leaves over, and "Ahead of 12%" below the middle, never "Top 88%" or "Bottom 12%" (Tony, Dec 2026). One line under the curve carries the rank ("Better than 99% of women worldwide", or "of women who lift"): the same plain words on every test, no study's group name or footnote, and only the Who tabs between the test's name and the card; never two lines, sized to fit (20px, down to about 13px at 320px). A new result reveals itself once, in 1.4 seconds ("Rise + Glide"): the curve rises from its baseline, YOU glides along it with the shading attached while each digit of the result rolls into place (the corner's "Top" rolls down from 99, so it never starts better than it ends), then its unit fades in where it stands and the marks and the line settle. Edits, the slider, the Who tabs and Back never replay it, and reduced motion skips it. Its colours are its own and stay on it (declared on `main` in `rank.css`): the curve is split at YOU, bright Mist (#E0D3FF) on the left with a soft fill of the same and dim lavender (#BCB2F6) on the right; YOU (point, line and word) and the number in the line under the curve are the only cyan (#64F2FF); the What If is white, and the scale's numbers and the short marks above them are quiet (#6A6790, about 3:1, as on Krillion's graph: Tony's choice for this scale only, never a model for other text) (Tony, 1 Jan 2027). The split stays on the real result while the slider moves. The drawing is thin: the curve 1.6px, YOU a 6px round cyan point with no outline and a 1.3px solid line down to the scale. The word YOU stands in the scale's own row, the same size as its numbers; a number it would touch gives way to it, and its mark on the line stays (Tony, 1 Jan 2027, after Krillion's graph). The What If opens standing on YOU: the visitor's own number in white to the upper right of the point, the same size as the word YOU, with no line to it, drawn last in the reveal (to the upper left on the way up the hill, where the right is inside it); the diamond appears as the slider moves away. The line under the slider is the exact words of the line under the curve and nothing else: no difference, never a second way of giving a rank. The two marks also differ in shape (a filled circle on a solid line, an open diamond on a dashed line), so colour is never the only cue.
- **Level ladder (1-Rep Max, "How strong is that?"):** [Calculator] the step under your max: gender, bodyweight and age, then "See my level", and under the button a night panel like the graph above it (#201F37, a 4px lavender lip) that is there from the start with nothing in it (Tony, 30 Dec 2026: "it doesn't have to load up, it just has to fill in"). Empty, it shows the lift, "Your level" in the dim shade of a number not set yet, the five levels with three unlit blocks for each weight, and an empty rail. The button fills it in, after the page has glided just far enough to show it: the lavender rail rises for a second with a cyan "You" tag on top, each level lights and gets its weight as the rail passes it, and your level is named as you arrive, in the page's second-biggest type, with one line on what it means and one on how far the next is. Everything has its place before it comes, so nothing on the page moves: a text that can run to two or three lines has that room kept. The only exception is a sixth step, Untrained, which opens for someone below Beginner. Names are never abbreviated. Once asked for, your level counts for every lift after that; with "Other" picked, one line says which lifts have levels, and the rest is hidden. Each level is one step of the rail, starting at the weight in its row, and "You" is drawn to scale inside your own step. Another gender, bodyweight or age empties it again in about a third of a second, like any changed answer; the questions stay where they are, so there is no "Change". Bodyweight and age share one ruler panel, like a weight and its reps, and the age is an exact one: the groups the levels go by are worked out behind it. Lift, reps, gender, bodyweight and age start with nothing picked. The code is in the page's script and at the end of `day.css` (`.lit`).
- **Who tabs ("Where Do You Rank?"):** [Calculator] the category strip again, in two halves directly above the rank card: "Vs lifters" or "Vs runners", first and selected on a new result, then "Vs gen pop". The same tabs sit in "How you stack up by age"; they are one switch in two places, so the result and the table never disagree. Switching reshapes the curve in place (320ms): the scale, both marks and the slider slide with it. Shown only on tests with a crowd of their own.
- **Example card ("Where Do You Rank?"):** [Calculator] under the tool's header, a whole example result on the rank card's night panel (Tony, 1 Jan 2027: "an actual sample of a bench press result graph"): "Example: Bench Press · 1RM", 225 lb, "Top 18%", the real curve with its scale, and "Better than 82% of men who lift". It is a real result, not a made-up one: `tests/rank-tests.test.js` recomputes its curve and words from the tool's data and fails if they drift. It is the result's own drawing (`svg()` in `rank-chart.js`), so the two always match (Tony, 29 Dec 2026), with a hill 32px lower on phones so the tests under it stay on the screen. It is a picture, named as an example in its title and to screen readers. Once they have a result the card shows that instead, in the same words ("Your Bench Press"). It stands still: the reveal belongs to the result.
- **Test picker ("Where Do You Rank?"):** [Calculator] three equal category tabs over the tests: three and two for Strength, two by two for the others. Roomy, in title case and with nothing picked on the tool's home; compact and in capitals above a result, where the test on screen is lavender and every finished test shows its score under its name. Tap areas are at least 44px.
- **Bottom sheet:** [Calculator] a form or a preview that slides up over a blurred page: 26px top corners, a small grab bar, its title, a 44px close button, and its action always in reach at the foot, above the phone's keyboard. Closes by the button, Escape, a tap outside, a pull down or Back, and gives the focus back. On a wide screen it stands in the middle. Used for the rank tool's form and its share preview.
- **Night table (1-Rep Max, "Your rep maxes"):** [Calculator] the one table that is a night panel (`.tbl-night`, Tony, 30 Dec 2026), because it stands under the graph and the ladder: the same shade, lip and 16px corners, lavender headings, white numbers, thin #353450 lines between rows and none between columns, and the row of the set you did in the ladder's rounded highlight. Tables on other pages stay white.
- **Result graph (1-Rep Max):** [Calculator] Tony's approved graph (Dec 2026), in the page at the top of "Your results", never a pop-up. The lift and its icon, a night panel 368 × 281 scaled as one picture to the column, and two white cards ("Your set", "Est. 1RM") that never change while a rep is picked: under the graph on a phone, beside it on a wide screen. The panel is his own renderer (`assets/js/rep-chart.mjs`): 12 columns of 13 equal blocks, a number made of dots that light at random, the rows lighting one at a time and slowing toward the top, the unit fading in last; cyan tops mark the picked rep and the set that was entered. Never change its art, geometry, timing or easing. It plays once for each new result, when the page has stopped gliding to it, and never on a drag, a resize or a reload; with less motion it is simply there. Saving is the page's own save card.
- **Rank entry form ("Where Do You Rank?"):** [Calculator] laid out by Tony (29 Dec 2026), the same for every test. A 16px margin all round and 16px between rows; a 32px round close button (#EBEBF5) with 48px to touch. Sex and the unit stand side by side, their names above them (19px, #555573): sex takes the room that is left, the unit 136px; a test without a unit gives sex the whole row. Each pair is one 44px track (#EBEBF5, 12px corners), and the one that is picked is a chip inside it (#E1DDFF, a 1px #968AD9 edge, #393270 text); each half is as tall as the track. The action is "See my rank": the primary button at 52px, 16px corners, a 4px lip, 26px sentence case. Lifts carry no hint line, because the ruler and the stepper already stop at what counts; other tests keep theirs.
- **Weight ruler and rep stepper ("Where Do You Rank?" and 1-Rep Max):** [Calculator] a barbell set, chosen without a keyboard, from Tony's approved "01D, option C" (Dec 2026). A night panel (#201F37, 400 × 252 scaled to the form's width, 16px corners, a 4px lavender lip) with the weight large and centered between rounded minus and plus keys, a ruler that slides under a fixed cyan marker, a thin rule, then the reps ("5 reps", centered as one) between two keys of their own, right under the weight's: two columns of keys, everything else centered. Weight and reps are the same white (#FCFBFF); cyan (#83E5F6) is only the marker, its mark's number, keyboard focus and a key while it is pressed. Numbers nobody has chosen yet are dim (#77779C); one an error is about is coral (#FF9385). All of it is VT323, and every key is at least 44px to touch. A change of weight rolls, digit by digit, only the digits that change: up for more, down for less, about a tenth of a second each, with no bounce. Every digit and the unit has a fixed place, so nothing shifts sideways (kg always shows its tenths: 105.0). The ruler follows the finger exactly, coasts from a flick at the finger's own speed, and stops on a mark. On a phone that can, each mark is a light tick in the hand, a numbered one a little stronger, and never a sound. With reduced motion the number and the ruler are simply there. The same panel asks 1-Rep Max's "How strong is that?" for bodyweight, with the age where the reps are ("30 years old"; 15 to 90, by key, by hold, by drag, or typed after a tap). Setting the weight takes the reps shown under it, but never the age, which is a question of its own. Members log a weigh-in on a ruler of the same look (Tony, Dec 2026), as a plain panel in the form: 400 × 146, 14px corners like the note field beside it, no reps and no keys, a mark every 0.1 with the whole numbers numbered, one step for a tap at a side, and the number itself to type an exact one.
- **Single ruler (Muscle Gain Potential):** [Calculator] the same panel without the reps, 400 × 166, one to a question: height, wrist, ankle, target body fat, years of training (Tony, Dec 2026). Same colors, keys, marker, roll and ticks. A mark is one inch, 1 cm, 1 lb or 1 kg, a tenth of an inch or cm, or 1%; every fifth is numbered, every sixth for feet and inches (5'6", 6'0"). Feet and inches stand as 5'9", the marks narrower than a digit, and the feet stay put between 9" and 10". An answer that is one of a few ranges ("1–2 years") uses the same ruler with a long stop for each and five thin marks between them; the words are smaller (46 of 78) and roll as one. The dim number is only a suggestion, a man's or a woman's by the gender picked: a tap takes it, and an error says so ("If 5'9" is right, tap it."). The panel fills its column on a phone; on a wide 1-Rep Max page it is as wide as Calculate, 440px. The hint sits 14px under it. The first picture is in the page's HTML (`node tools/dial/draw.js`), so it is there before any script.
- **Share cards:** [Calculator] the rank card as a picture: a Story (1080 × 1920) and a Sticker (1080 × 1080, see-through rounded corners), from Tony's approved cards. The test in cyan, "TOP 12%" as the headline, the score over its line, the split curve, the plain line, then the wordmark.
- **Stack rows ("How you stack up by age"):** [Calculator] a flat panel under the result: one row per age band, a label, a 10px lavender bar on the segmented track colour, and the percentage. Never split by body weight (Tony, Dec 2026). The visitor's own band, when known, sits on Nebula Wash.
- **Category tabs:** [Calculator] a strip of tabs on Orbit Track, 48px tall, in equal thirds with one-word labels (Strength, Cardio, Physique), with ARIA tabs and arrow keys, over a two-column grid of ordinary choice toggles.
- **Sheet:** [Calculator] a native `<dialog>` for Data & method and the share image: Island fill, a caps title, a 48px close key, content scrolling inside. For side information only, never a step.
- **Home header:** [Default] (Tony, 29 Dec 2026) the wordmark and "the math your body runs on.", then the bell curve, then the tools. On phones (560px and under) the wordmark leads and the tagline is a clear step below it: 20 to 22px, centred, never stretched to the wordmark's width (Tony: too big). On wider screens the tagline (`--fs-home` × .478) runs from the sparkle to the end of ".io", 12px under it. The tagline types itself out once the page has faded in. The curve is Tony's own finished animation (`assets/js/crest.mjs`): never change its art, timing or easing. It draws itself once in 1.9 seconds as the page appears, then stays; coming back from a tool, it is already there. It is as wide as a phone's screen (428px at most) and has some space built in; phones add 10px above it and 12px below. Spacing here is judged by what is visible, never by the text boxes (the wordmark's box has empty space under its letters): on a phone about 18px from the wordmark's letters to the tagline, 25px from the tagline to the curve, 20px from the curve to the tools. The tagline is always nearer the wordmark than the curve; `tests/home-header.browser.js` measures it. The stat screen that used to sit here is kept in `archive/home-hero/`.
- **Canvas type:** [Principle] a canvas that draws VT323 is backed at the screen's real pixel ratio and placed on whole screen pixels. Every letter starts on a whole pixel, at a size snapped to VT323's grid (a multiple of 12.5px when within 7% of the design size, else a 2.5px step), so the same letter looks identical wherever it sits.
- **Footer scene:** [Principle] "Built by Tony / @trainbloom" beside a pixel scene specific to each calculator, which animates when it comes into view.
- **The sky:** [Principle] a fixed canvas starfield on a 2px art grid. Stars twinkle in brightness steps and three depth layers drift with scroll. It continues across pages and holds still with reduced motion.
- **Night windows:** [Principle] every dark panel on a page is a window onto that same sky at night: the stars pass behind it as the page scrolls and keep their place while it moves (Tony, 30 Dec 2026: "all of the dark themed boxes should be that effect"). Add a new dark panel to `PANE_SEL` in `sky.js`. Stars keep off its text, and 24px clear of numbers on a panel that is all numbers, where one would read as a decimal point; numbers drawn on a canvas are marked with `data-clear`. Small pop-up notes stay plain.

### Motion
- **[Principle] Intentional, polished, responsive.** Motion answers an action (press, open, select, save) or marks one orchestrated moment (arriving on a page, a celebration). Avoid scattered effects that add nothing.
- **[Default] Timing:**
  - Presses: 80ms.
  - Folds in the calculators (FAQ answers, guides, breakdowns): 600ms open, 480ms close with `cubic-bezier(.22, 1, .36, 1)`, the page moving along; the words fade in over 560ms. This pace is Tony's choice (30 Dec 2026). Where Do You Rank and the Supplement Research Index keep their own quicker folds.
  - Bottom sheets: 340ms in, 240ms out.
  - A result: the page glides to it first, then its numbers count for 750ms. An old result fades in 130ms before the page closes up.
  - A choice's check opens in 200ms, with ring, border and tint together in 160ms. The note under a `?` unrolls from it in 180ms, solid throughout, and closes at once.
  - Page content steps in: 700ms with `cubic-bezier(.22, 1, .36, 1)`.
  - Exits: 400ms, faster than the entrances.
  - Steps inside one tool: what leaves fades in 130ms, the page changes while nothing shows, what arrives rises 12px in 340ms. Whatever both steps share (wordmark, back button, title tile) stays put.
- **[Principle] One thing at a time.** Two layers of text never show through each other, nothing pops in after a movement has ended, and a dragged control moves its marks continuously, never from spot to spot.
- **[Principle] Checked by eye, against the other calculators, before it goes live:** the steps are in CLAUDE.md ("Motion and navigation check").
- **[Principle] Reduced motion:** every animation needs a `prefers-reduced-motion` fallback.

## Do's and Don'ts

### Do:
- **Do** design an exceptionally well-made fitness and nutrition product first, and let the gaming DNA show through characters, progression, stat language and the sky.
- **Do** spend boldness in one place per screen, and keep the rest quiet: sophisticated simplicity, strong hierarchy, intentional whitespace.
- **Do** keep Starlight Lavender (#bcb2f6) for selection, the main action and the answer.
- **Do** set words in Midnight Ink (#1d1b2e) or Dusk Ink (#4d5170). Use Haze (#6c7090) only on Paper or Island.
- **Do** give a solid lip only to pressables, and keep information flat.
- **Do** keep the approved calculator typography (VT323 at the sizes above). Fix readability with size, spacing and contrast.
- **Do** choose the layout that fits the feature, mobile-first, with 48px tap targets.
- **Do** keep pixel art simple, on one grid per family, at whole-pixel scale.
- **Do** introduce a secondary color only with a named job, a token, and passing contrast.
- **Do** design thoughtful microinteractions that confirm what changed, each with a reduced-motion fallback.

### Don't:
- **Don't** make it childish or let gamification slow down getting the answer.
- **Don't** use Poppins, generic modern SaaS typography, chunky arcade fonts or playful game fonts.
- **Don't** add, remove or swap fonts, or restyle existing interfaces, without Tony's approval.
- **Don't** build generic SaaS dashboards, repetitive grids of over-rounded cards, or cookie-cutter layouts.
- **Don't** use decorative gradients, glassmorphism, glows or blurred shadows in ordinary interfaces.
- **Don't** use light-purple text (Comet Violet is legacy), oversaturated colors, or palettes with no job.
- **Don't** add over-detailed AI-looking pixel art, mixed icon styles, unnecessary outlines or decorative clutter.
- **Don't** add labels, descriptions or elements without a clear purpose, or make an interface more complicated just to look designed.

## Accessibility

**[Principle]** The target is WCAG 2.2 AA on every page. Verify contrast, keyboard use, screen-reader output, touch targets and reduced motion on the rendered page rather than assuming a component complies. Fixes should preserve Bodymath's look wherever possible.

### Verified 2026-12-11
Method: axe-core 4 with WCAG 2.2 AA tags, at 390px, on home, TDEE (with results), Protein, Strength Standards (since joined to 1-Rep Max) and Supplement Check, plus a keyboard walk, a reduced-motion check and computed token contrast.

**Passes:**
- Midnight Ink (14–17:1) and Dusk Ink (6.5–7.7:1) on every surface.
- Flare Red on Flare Wash (4.9:1).
- The pixel check on lavender (8.7:1).
- Keyboard: logical tab order on TDEE, every control reachable, slider thumbs focusable with a visible ring in Chromium.
- Reduced motion: no running animations, and the sky holds still.
- axe found no issues other than color contrast.

**Known gaps** (recorded, not fixed; fixing them changes existing interfaces, so it needs approval):
1. ~~**Comet Violet @trainbloom handle** on the sky: 3.79:1, on every page.~~ Fixed (A4, approved by Tony): the handle is Midnight Ink on every page.
2. **Haze text off Paper/Island:**
   - home typing tagline 4.04:1, on phones (20 to 22px; above 560px it is large text, which needs 3:1)
   - TDEE daily-target unit on Nebula Wash 4.16:1
3. **Focus indicators below 3:1:**
   - lavender outline on white: 1.94:1
   - Starlight Edge outline: 2.35:1
   - the "?" badge's 3px #d5d8ee ring: about 1.3:1
4. **Component boundaries below 3:1** (WCAG 1.4.11):
   - input and toggle borders (#c9cad2 on white): 1.63:1
   - slider track: 1.17:1
5. **Tap targets under the house 48px standard** (all meet WCAG's 24px minimum except where noted):
   - Save: 37px
   - sign-in key: 35px tall (its tap area is 48px)
   - @trainbloom link: 22px

**Not yet verified:** a real screen reader (VoiceOver or TalkBack), slider focus in Firefox and Safari, and 200% zoom / reflow.

**For new work:**
- Text 4.5:1. Graphics, boundaries and focus rings 3:1.
- 48px targets.
- Visible focus.
- Labels that aren't color-only.
- Reduced-motion fallbacks.

# Bodymath: instructions for Claude

Bodymath.io: free fitness calculators. The site is plain HTML, CSS and JS with no build step (see `README.md`). Serve it locally with `python3 -m http.server 8000`.

## Sources of truth (read before any UI/UX work)
- `PRODUCT.md`: who it's for, purpose, positioning, voice, constraints, evidence. Never invent credentials, numbers or testimonials.
- `DESIGN.md`: the visual system. Every rule is tagged **[Principle]** (permanent), **[Default]** (strong default, improvable), **[Calculator]** (calculator pages only) or **[Legacy]** (an exception: never copy it). Bodymath's identity in DESIGN.md beats generic advice from any plugin.
- `.impeccable/design.json`: generated from DESIGN.md. After editing DESIGN.md, run `python3 tools/design/build-design-json.py .`. Never edit the JSON by hand.
- Tiny (pixel mascot): art and motion come only from `tools/tiny/` (see its README). Never redraw him.

## Needs Tony's explicit approval first
- Adding, removing or swapping fonts, or changing type on existing interfaces.
- Redesigning or restyling existing pages. That includes fixing the [Legacy] items and the accessibility gaps listed in DESIGN.md.
- New brand-level color tokens, and changes to established characters.
- Merging branches, deploying, or anything that touches production. Work only on the session's branch.

## Design workflow
Match the effort to the change:
- **Small fix** (copy, a spacing nudge, a bug): Build → Inspect.
- **New component or section:** Understand → Build → Inspect → Critique → Refine.
- **Major new feature or redesign:** every step, including the three directions and Tony's approval before building.

1. **Understand.** Read PRODUCT.md, DESIGN.md and the neighbouring code and components. State what the visitor is trying to do. Note which patterns to preserve and where there's room to improve.
2. **Research.** Use UI/UX Pro Max for patterns, usability rules and layout approaches. Look at exceptional real products when useful; Krillion.io is the standing reference. Use research to inform original, Bodymath-native solutions, never to copy.
3. **Design.** Use Frontend Design for creative direction and originality, and Impeccable for quality and refinement (`shape` gives you a brief before any code). For major work, present at least **three genuinely distinct directions**. They must differ in composition, hierarchy, visual language or interaction, not just color. Give each a stated reason, then **wait for Tony to pick one**.
4. **Build.** Mobile-first, responsive, accessible (WCAG 2.2 AA, 48px targets), performant, consistent, with real interaction states. Reuse components where they fit, but build a better one when quality needs it. Read Impeccable's `reference/craft-floor.md` before UI edits.
5. **Inspect.** Look at the rendered result in Playwright, never just the code (recipe below). Check phone and desktop, after entrance animations settle. Test the interactive states (tap, focus, selected, open, error, loading/empty), transitions and reduced motion. Run Impeccable's detector on changed files, and axe-core for accessibility.
6. **Critique.** Run Impeccable `critique` as a senior product designer and art director. Cover hierarchy, composition and spacing, typography, color intent, interaction, information density, accessibility, brand consistency, originality, iconography and polish. Assume the first version is not the best one.
7. **Refine.** Fix the meaningful weaknesses and inspect again. Working is not the same as finished. When you report back, say what you verified and how.

## Motion and navigation check: required before anything goes live
Tony has had to send sloppy motion back too many times. This check comes first, every time, and nothing is offered for launch until it passes. "It works" and "the tests pass" don't count as checked: **look at the frames.**
1. **Run the page trips for every tool**, not only the new one: `node tests/page-trips.browser.js` (also in CI). It taps each home tile, comes back, and arrives from a shared link, with slow scripts and icons too. Anything in a tool's first panel must be in its HTML, the way every calculator does it: the trip measures the page before scripts have run.
2. **Film every movement the change touches**, at 390 and 1280: `node tools/motion/film.js <folder> trip:/new-tool/,back:/new-tool/,direct:/new-tool/ 390`. Add a scene for each step inside the tool (opening it, switching, calculating, results appearing, sliders, menus, going back).
3. **Lay the sheets beside an established calculator's** (`trip:/1-rep-max-calculator/`) and go frame by frame. Reject: two layers of text showing at once, anything that blinks, pops in late, jumps or snaps at the end, a header that moves when it should stay, a label that hops while a slider is dragged, a native menu where the site has its own look.
4. **If another calculator is the one that's wrong, fix that too** (a bug in shared motion is not a restyle) and say so.
5. Check reduced motion, and a scrolled-down page (a phone is usually scrolled when Calculate is pressed). Chromium is the only browser here: say plainly that Safari is untested.
6. Show Tony the movement (a short video or a frame sheet), not only still screenshots, then ask before it goes live.

## Fresh-eyes test: one visitor, before a launch, then stop
Tony (Dec 2026): "these mistakes seem obvious to anyone who would look at it and you aren't catching them." Later the same month: every chat kept finding more to fix, so none could be closed. He wants "1 run through of a new visitor to audit and catch mistakes, but we stop there". So:
1. **One visitor per piece of work**, on the local version, before asking Tony to launch. No second visitor after the fixes, and none after the launch.
2. Start the `fresh-eyes` agent (`.claude/agents/fresh-eyes.md`) with **only the address and one line on what the page is for**. Never tell it what changed or what to look for, and never send a fork, which knows everything you know. If that agent type isn't offered, start a general agent and tell it to read that file and follow it.
3. **Fix what this piece of work caused**, and check the fix yourself.
4. **Leave everything older alone.** Tell Tony once, in the message that asks to launch: three lines at most, worst first, and only a wrong result, something that doesn't work, or a health risk. Leave out the rest. Don't offer to fix them: he'll ask if he wants it.
5. Before a launch, also read all the words side by side yourself: one thing said one way everywhere on the page, and nothing that starts at a value the visitor didn't choose. For the rank tool, `node tools/rank/words.js` prints them all.
6. After a launch, check that the live files match `main` and that the change works on the live page. If the launch broke something, say so and fix it. Otherwise say it's live and that the chat can be closed, and **end there**: no new findings, no "want me to also fix".
7. When a mistake this work caused gets past the tests, add a test. If it's a kind that could happen again, add it to the agent's file.

## Skills (verified working in a cloud session, 2026-12-31)
Load them with the Skill tool; Tony can also type them as slash commands. A skill counts as used only when it has actually loaded and run, not because its name appears in a prompt.
- **Impeccable:** installed in the project at `.claude/skills/impeccable/` (free, open source; version in `skills-lock.json`), so every session has it as `impeccable`; the account plugin `impeccable:impeccable` is the same skill. Consult it for all frontend design work: `shape` before building, `critique` and `audit` before showing Tony, plus `polish`, `layout`, `typeset`, `animate` or `document`. Its first run in a session executes `.claude/skills/impeccable/scripts/impeccable context`. Useful verbs: `detect --json <files>` and `shot <url> --viewport WxH`.
  - **Bodymath wins every conflict** (PRODUCT.md, DESIGN.md, this file). VT323 only, caps on buttons and keys, the lavender lip, the night panels and the characters are choices, not "AI tells". A detector finding is a lead to look at, never a reason to change something by itself, and an existing page still needs Tony's approval.
  - Proposals from the December 2026 audit are in `tools/design/audit/`, each one a change that applies by itself (its README). Apply only the numbers Tony approved, with `apply.mjs`.
- **UI/UX Pro Max:** `ui-ux-pro-max:ui-ux-pro-max`, then `python3 <skill dir>/scripts/search.py "<2-5 terms>" --domain ux|style|color|typography|chart|icons` (the skill prints its own directory). **Never use `--persist`**: it creates a competing `design-system/MASTER.md`, and DESIGN.md is the only design system. Treat its results as input. For example, it suggests sans-serif minimalism for "retro pixel", which Bodymath rejects.
- **Frontend Design:** `frontend-design:frontend-design`. Some of its generic "AI tells" are deliberate Bodymath choices: caps on buttons and keys, and a pixel monospace for data. Keep them.
- **If a skill is missing:** say so plainly, then follow DESIGN.md and this workflow by hand (do your own critique against the Impeccable dimensions above). If Playwright fails, use `impeccable shot`.

## Motion skills: transitions.dev
`transitions-dev` (ready-made CSS transitions) and `transitions-polish` (timing, easing and stagger rules) are installed in `.claude/skills/`. The installed version is recorded in `skills-lock.json`.
- **Consult them whenever you create or refine a UI animation, transition or micro-interaction:** `transitions-dev` for something new, `transitions-polish` for tuning what already moves. Open only the reference file you need.
- **Bodymath wins every conflict.** Keep its VT323 type, colors, visual identity and the Motion rules in DESIGN.md. Adapt a snippet to them even where the skill says to paste it verbatim: no new fonts or colors, no two layers of text showing through each other (several recipes cross-fade or cross-blur), and blur or bounce only where it suits the pixel look. Take the variables one snippet needs, never the whole `_root.css`.
- **What already has a home stays there:** page trips in `assets/js/handoff.js`, Tiny in `tools/tiny/`.
- **Existing motion still needs Tony's approval to restyle.** `transitions review` only reports. Never run `transitions polish` or `transitions refine` across the site unasked.
- **Smooth, intentional, responsive, native on a phone:** answer the touch at once, let a new tap interrupt, never rely on hover. Animate `transform` and `opacity` where possible, never `transition: all`.
- **Every animation has a `prefers-reduced-motion` fallback** and must not slow the page.
- **Use judgment:** animate only when it explains a change, confirms an action or marks a real moment. Otherwise leave it still.
- **Not done until it has been watched in a browser**, at phone and desktop widths and with reduced motion (see "Motion and navigation check"). If that isn't possible, say so.

## Optional skill: Unslop
`unslop` (`.claude/skills/unslop/`, by Damir Sokolovsky, CC BY 4.0) finds generic AI-looking design and copy. It is **not** part of the design workflow above and never starts by itself (`disable-model-invocation: true`): it runs only when Tony types `/unslop` or asks for it by name. If he asks in words and the Skill tool refuses, read its `SKILL.md` and follow it by hand.
- **Bodymath wins every conflict** (PRODUCT.md, DESIGN.md, this file). Its defaults that don't apply here: swapping VT323 for another family, sentence case on buttons and keys, a neutral grey ramp instead of the lavender, removing the night panels, the lips or the characters, and its lucide icons.
- It audits and proposes. Changing an existing page still needs Tony's approval.
- Its story video and generated images need tools and money it must ask about first.
- Keep its credit, `LICENSE` and `NOTICE.md` in place. `.claude/` never deploys (`.vercelignore`).

## Inspecting with Playwright
- Chromium and Playwright are preinstalled in cloud sessions. `require('playwright')` works from any folder. Don't run `playwright install`. Put scripts and screenshots in the scratchpad, not the repo.
- Serve the repo (`python3 -m http.server 8765 &`), then open `http://localhost:8765/<page>/`.
- **Settle before you capture.** Pages fade in once their fonts are ready, then the content steps in. The home page also plays the stats count-up and the typing line. Wait about 6 seconds, or use a context with `reducedMotion: 'reduce'` when you want the final state immediately.
- **Viewports:** 390×844 (phone), 375 or 360 wide (small phone), and 1280×900 (desktop). Use `deviceScaleFactor: 1` for your own checks and 2 for screenshots Tony will see.
- Calculators show results only after you fill the inputs and press Calculate. Do that, then check the results state.
- **Fonts:** confirm real rendering with CDP `CSS.getPlatformFontsForNode`, not just the CSS declarations.

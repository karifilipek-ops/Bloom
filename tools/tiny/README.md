TINY — COMPLETE SINGLE-FILE HANDOFF FOR CLAUDE — VERSION 1.1

This text attachment contains a complete working Tiny Animation Lab: character artwork, rig, animation runtime, scenes, controls and transparent PNG/JSON export. The HTML source follows between the exact markers below. You do not need the original folder to run or edit this version.

FIRST ACTION
Extract only the content between BEGIN_TINY_HTML and END_TINY_HTML into Tiny-Animation-Lab.html, preserving every character of the embedded base64 PNG data. Open or render that file when tools allow. This is source code to edit, not a request to recreate the character from a description. The file runs offline with no server, dependencies, external assets or API keys.

CHARACTER RULES
- Reuse TINY_DATA.images, which embeds the existing transparent PNG artwork as data URLs. Do not regenerate, replace, truncate or invent those images.
- Preserve the hairstyle, face, colors, outline weight and body proportions. No stretching individual body parts. Use integer pixel rendering with image smoothing disabled.
- Native standing artwork is 32 x 48, floor anchor (16,48). Rendered pose frames are 96 x 96, floor anchor (48,74).
- Moving rigs support front, left and right. Eight standing views support turns. These are 2D assets, not a full 3D model.
- Expressions: neutral, blink, effort, happy, surprised, tired. Reuse the existing eye system.

MOVEMENT RULES
- Reuse idle, walk, run, turn, wave, reach, crouch, jump, celebrate and drink.
- The corrected walk/run gait is driven by actual distance. The planted foot moves backward relative to the body so it stays fixed in world space. The lifted foot swings forward. Use actual travel direction. Never reverse frame order to fix locomotion.
- Walking cycle: 10 native pixels, 60% ground contact per foot. Running cycle: 22.5 native pixels, 40% contact and brief flight. Default in-place playback corresponds to walking at 12 native pixels/second and running at 45. Multiply by display scale and playback rate for separate translation. For variable speed, use sampleScene or pass cumulative distance and travelDirection into Tiny.pose.
- Keep props attached to the solved hand position. Preserve the current contact solver and body proportions.
- New actions may need new motion work or additional consistent art. The ten starter movements do not cover every possible action. Never substitute an unsupported action without explaining it.

HOW TO EDIT THIS SINGLE FILE
- TINY_DATA stores rig, images, scenes and customClips. Preserve its image data.
- The Tiny runtime computes poses and draws the fixed PNG parts. Edit motion logic there when needed.
- For requests using existing actions, update TINY_DATA.scenes.showcase with the requested sequence. This is the scene played on opening. The user's request should determine its contents.
- Custom motions can be added to TINY_DATA.customClips using the existing registerClips format: duration, facing, loop and ordered keys from at:0 to at:1; supported fields include rootY, headY, headAngle, bodyAngle, arms, elbows, legs, lifts, spread, expression, prop and propAngle. No per-part scale field is supported.
- Scene format: version:1, optional title, fps:6–24, initialX:24–296, and steps. Each step needs action and duration (0.1–20 seconds). Moving facing is front/left/right. Only walk/run may use toX. A turn may use fromFacing, toFacing and fullTurn. Total scene duration must not exceed 40 seconds.
- Example scene: {"version":1,"title":"Tiny says hello","fps":12,"initialX":60,"steps":[{"action":"walk","duration":4,"toX":160},{"action":"turn","duration":0.5,"fromFacing":"right","toFacing":"front"},{"action":"wave","duration":2,"facing":"front"}]}
- Return the complete updated standalone HTML as a downloadable file. Do not return a partial code block or omit image data. Keep all controls and exports functional unless the user requests a different interface.
- If integrating Tiny into an existing website, extract the embedded assets and runtime into that project's normal files and preserve its existing structure. The lab's user interface is optional for the integration; the character artwork and gait are not.

VALIDATION
Version 1.1 passed 14 automated checks in the original source project: fixed artwork, world-space contact in both directions, recovery direction, running flight, scene validation/continuity, turns, hand attachment, bounds, loops, expressions and preview control flow. The browser itself was not verified in the build environment. After changes, render and inspect actual motion when tools allow; check feet against a stationary floor in both travel directions. Report what you actually verified. The original multi-file source, tests and development scripts remain in Tiny-Animation-Kit-v1.1.zip; they are not included in this single-file transport attachment.

---
Files in this folder (repo-only; `tools/` is excluded from Vercel deploys by `.vercelignore`):
- `Tiny-Animation-Lab.html`: the lab, extracted unchanged from the v1.1 handoff (lines between BEGIN/END markers). Open it directly in a browser; no server needed.
- `tiny-master-reference-v01.webp`: master reference sheet (8 views, 6 expressions).

Calculator footers (Tiny V4, 2026-12-17): six calculator footers (calorie, protein, VO2 max, strength standards (page retired 2026-12-23; its scene is still in the runtime),
muscle gain, diet length) use Tony's approved Tiny V4 runtime, embedded unchanged in
`assets/js/layout.js` between `// BEGIN Bodymath Tiny V4 calculators` and `// END Bodymath Tiny V4 calculators`.
It draws each scene on one `canvas[data-tiny]` via `window.BodymathTiny.mount(footer, pathname)`. That code came from
the V4 handoff's installer and matches its approved hash: never redraw or retime it here. Artwork changes start from
Tony's reviewed V4 preview and arrive as a new handoff.

The 1-rep max page keeps its original deadlift sprite footer: Tony chose it over the V4 scene, so it is left out of
the V4 route list (the installer's --verify reports that list as customized; that is expected).
The Creatine calculator was retired on 2026-12-21, so `/creatine-calculator` is out of the V4 route list too. Its
approved scene (the demon cels) is still inside the unchanged runtime, ready if the page comes back
(see `archive/creatine-calculator/RESTORE.md`).

The Fiber calculator has no V4 scene of its own. It is in the V4 route list and reuses the approved protein scene
unchanged: `layout.js` passes `{ key: "protein" }` to `BodymathTiny.mount` for that route only.

Every other page keeps the original pop-up footer (Tony reverted Tiny there: his version read as his head popping
off and an odd wave). `assets/js/tiny/` (TINY_DATA, the v1.1 runtime and `tiny-site.js`, copied from the lab) is no
longer loaded by any page; `assets/js/characters.js` keeps its own split of the same front-view artwork.

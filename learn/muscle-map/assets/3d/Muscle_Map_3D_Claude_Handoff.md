# Muscle Map — actual 3D asset handoff for Claude Code

## Read this first

These files contain **real 3D geometry and a working viewer**, not another image sheet. Integrate them into the existing Muscle Map **feature branch and preview/test environment only**. Do not publish, merge into main, deploy to production, add live navigation, or change the profile/learning launch gates. Preserve the site's current fonts, header, colors, game rules, and guest/browser progress storage.

The models are **functional, source-derived anatomical prototypes with a ceramic finish**. They are not a faithful final sculpt of Tony's approved C3 characters. Their proportions and pose differ from that reference. Treat a precise C3 physique, polished ponytail/sportswear and final visual approval as a separate art milestone. Do not claim these are anatomically expert-reviewed or independent male/female anatomical scans.

The anatomy includes **50 identification targets**, including individual muscles, named heads, portions and one group. It is not accurate to call this “50 separate muscles.” Each model has 100 target mesh nodes: left and right geometry share one of 50 answer IDs. Surrounding context muscles are unscored.

## Put the supplied files together

Place the supplied files in the repository, for example under `learn/muscle-map/assets/3d/`. Keep the names unchanged initially. GLB files are binary model assets; do not paste them into chat or try to read them as text. Claude Code should locate and load the files from the project directory.

| File | Purpose |
|---|---|
| `Muscle_Map_Male.glb` | Actual male model, individually addressable target meshes and ceramic display meshes. |
| `Muscle_Map_Female.glb` | Actual female-fitted model with matching 50 answer IDs. |
| `Muscle_Map_Asset_Map.json` | Exact mesh/target mapping, labels, regional layers and starting views. |
| `BodymathMuscleViewer.bundle.js` | Ready-to-use ES module; Three.js and Meshopt decoder are embedded. No runtime CDN dependency. |
| `BodymathMuscleViewer.js` | Editable viewer source; use this with the project's bundler if modifying the viewer. |
| `Muscle_Viewer.css` | Scoped viewer styles. Preserve the site's font rather than adopting the demo font. |
| `Muscle_Viewer_Demo.html` | Local asset inspection page. This is a QA harness, not the final game UI. |
| `Muscle_Map_3D_Licenses_and_Provenance.md` | Required credits, model terms, source adaptations and review limits. |
| `Muscle_Map_3D_Source_Report.json` | Per-target source evidence and model-fitting diagnostics. |
| `Muscle_Map_3D_Preview.png` | Captures of the actual supplied assets. A visual reference, not a texture atlas. |
| `Muscle_Map_3D_Claude_Handoff.md` | This implementation brief. |

Do not create a ZIP. Do not replace these meshes with the old cutout pictures or hand-drawn polygons.

## First verify the assets locally

Serve this directory with the existing dev server, or run `python3 -m http.server 8080` from the directory and open `http://localhost:8080/Muscle_Viewer_Demo.html`. Opening the HTML as `file://` can prevent model loading. The inspection page should load both GLBs and list 50 target IDs each. Check the source report and actual meshes together; a JSON entry alone is not proof of coverage.

The assets are metres/Y-up with anterior facing +Z. Each target carries a stable `muscleMapId` in glTF extras. Nodes follow `target_id__l` / `target_id__r`; do not rely on a renderer's sanitized node names when mapping. The included viewer handles original glTF node names.

## Integrate with the existing game

Reuse the existing game state, Learn/Challenge rules, timing, question generation, progress and results. Replace its flat image + SVG tap-region component with this viewer. Remove the Front/Back buttons as the main navigation. Preserve optional rotation buttons for keyboard and single-pointer accessibility.

Load the viewer stylesheet before constructing the viewer so its canvas receives a defined height:

```html
<link rel="stylesheet" href="./assets/3d/Muscle_Viewer.css">
<div id="muscle-stage"></div>
```

```js
import { BodymathMuscleViewer } from './assets/3d/BodymathMuscleViewer.bundle.js';
const base = new URL('./assets/3d/', location.href);
const mapping = await fetch(new URL('Muscle_Map_Asset_Map.json', base)).then(r => r.json());
const viewer = new BodymathMuscleViewer(document.querySelector('#muscle-stage'), {
  mapping,
  modelURLs: {
    male: new URL('Muscle_Map_Male.glb', base).href,
    female: new URL('Muscle_Map_Female.glb', base).href
  },
  onSelect(targetId, detail) {
    // Route through the EXISTING validated answer action exactly once.
    // Reject stale question IDs, paused/feedback states, and duplicate submissions.
    game.answer(targetId, detail);
  },
  onLoadingChange(loading) { game.setAssetLoading(loading); },
  onError(error) { showModelErrorWithAccessibleFallback(error); }
});
await viewer.loadModel('female');

function showQuestion(question) {
  const target = mapping.targets[question.targetId];
  viewer.setQuestion({ id: question.instanceId, layer: target.layer, view: target.viewPreset });
  viewer.setEnabled(true);
}
// The host decides correctness and score; the viewer only presents geometry/state.
viewer.setRegionState('deltoid_posterior', 'correct');
viewer.setEnabled(false); // during feedback
// On route teardown: viewer.dispose();
```

Use a unique round/question instance ID for `question.instanceId`; the selected muscle ID is the separate callback argument. Adapt URLs and game method names to the actual repository. The example `game` object is illustrative, not a library provided by this package. Review the mapping and viewer APIs in their source before editing.

Use the default **Detailed Anatomy** pool of all 50 targets, with regional lesson filters. A 12-question round may sample from that pool; a 12-question round must not silently become a 12-target curriculum. Retain a clearly separate optional Foundations lesson if desired. Reuse stable IDs from the map and preserve all anatomical distinctions.

## What players should see

- Warm, matte ivory anatomy, featureless faces and restrained lavender selection. No skeletons, skulls, exposed bones, organs, red medical textures or rainbow body regions.
- The actual anatomical mesh changes color; the same visible mesh is hit-tested. A rear-delt answer changes the posterior portion, not the whole shoulder. Rectus femoris does not select the whole thigh.
- Neutral candidates look equally available. No question-answer labels, hints, special glow or answer-revealing hover tooltips before answering.
- Lavender for hover/selection or assisted reveal, muted mint for correct, muted coral for incorrect. Add textual/icon feedback so color is not the only signal.
- On a first Learn mistake, mark the wrong selection only; leave the requested answer neutral. Preserve the current game rules for later reveal.
- Both sides share an answer ID. Never add giant invisible hit boxes or allow picking through opaque geometry.

The **appearance** preset is a non-quiz exterior/style inspection view. Opaque skin/clothes hide the real muscles underneath, so this preset must not be offered as a scored anatomy question. Actual quiz layers expose the ivory anatomical geometry. Do not falsely imply that an opaque sports bra is the pectoralis muscle. If a future artist builds a closer C3 exterior, retain truthful cutaway or anatomical-view behavior.

## Rotation, zoom and deep anatomy

- One finger or primary drag: horizontal rotation through 360 degrees.
- Two fingers: pinch zoom and pan. Vertical panning is allowed; vertical orbit, overhead/below views and roll are not.
- Mouse wheel zoom; modified/right drag pan; accessible controls remain available.
- Drag/pinch release must not answer. Ordinary page scrolling and browser zoom continue outside the canvas.
- Keep the polar angle locked to a level view. No automatic idle spin. Provide Reset view.
- Prepare the map's regional starting view and layer automatically. Let the player rotate to examine candidates without changing score/question.
- User-driven viewing does not pause Challenge answer time. Pause only for genuine loading, game pause, or existing defined transition states.
- Use the regional reveal presets for deeper targets. Vastus intermedius is under rectus femoris, not a fourth patch drawn beside the surface quads. Gluteus minimus, medial triceps, deep abdominal layers, and other deep structures require appropriate reveals.
- Keep neighbouring candidates visible. Do not hide every object except the correct answer, or count a fully occluded target as an available on-screen choice.

The presets are an implementation starting point. Check every target on both models for visibility, sufficient neighbouring candidates and anatomical coherence; report gaps rather than silently inventing geometry or pretending all preset views are validated.

## Source and anatomy limits that must stay visible to the developer

Forty-six targets use named BodyParts3D source components. Four families—latissimus dorsi, rectus abdominis, internal oblique and transversus abdominis—use Z-Anatomy geometry registered to that body. Cross-source registration is approximate and needs anatomical review. Female anatomy reproduces an existing source author's fitting of anatomy to a female exterior; it is **not an independently sourced female anatomical atlas**. Fitting errors in the source report measure reproduction/alignment, not medical accuracy.

The 50 targets are a gym-focused curriculum, not a complete human anatomy atlas. Unscored context geometry is intentionally incomplete. Cutaways can expose seams/gaps; don't fill them with invented target shapes. The original source boundaries and separate heads are the starting point for review, not proof that every source author made a perfect model.

Combined adapted models use **CC BY-SA 4.0** with the required source attribution. The viewer is separate MIT code. Retain the full license/provenance file and a visible credits entry. Do not remove credits or claim exclusive ownership of these source-derived models. The notices explain the scope; do not automatically apply the model license to the entire website.

## Acceptance checks in the actual preview project

1. Both models load, with 50 canonical IDs and 100 independently addressable target mesh nodes each. No source skeleton/organ objects are shipped or shown.
2. Front, middle and rear delts select independently. Biceps and triceps heads remain distinct.
3. Surface quad muscles select independently; the appropriate layer exposes vastus intermedius. Gluteus maximus/medius/minimus remain distinct and depth-aware.
4. The highlighted surface and hit surface agree at multiple yaw angles and zoom levels. Hidden-through-body regions do not accept taps.
5. Rotation remains level; pinch and pan work; releasing a gesture does not answer; Reset recovers the current question framing.
6. Switching model, layers, pause/resume and feedback preserves question/score semantics. No double-counting, stale callbacks or leaked previous-answer colors.
7. Real phone portrait/landscape, 320px width, keyboard controls, text enlargement and loading/error states work. Run real iPhone Safari/VoiceOver checks separately; Chromium automation is not evidence for those.
8. Appearance-only mode cannot submit scored anatomy answers. Accessible alternatives do not expose hidden targets or reveal the answer by name during a question.
9. Existing site tests pass; live navigation, sitemap and launch switches remain unchanged. Review the actual Vercel preview URL if available, distinguishing local tests from deployed tests.
10. Report exactly what was tested, which anatomical boundaries remain unreviewed, and what still differs from the approved C3 visual. Never mark visual fidelity or anatomical validation complete just because code tests pass.

## Finish by showing evidence

Return the preview URL plus actual screenshots or short recordings of both models rotating and selecting a rear delt, a surface quad, a deep quad and the glute layers. Show the result before making any visual-fidelity claim. Keep all changes on the feature branch. No production deployment is authorized.

## Checks completed on these delivered assets

The final local Chromium run checked all **100 target/model combinations**: every one of the 50 IDs on both models was visible in its assigned preset and returned the correct target ID through a real geometry ray pick. Appearance mode exposed zero scored targets. Additional checks passed for fixed-level dragging, one callback per stationary tap, suppression after drag/pinch, disabled answer states, regional preset framing, view preservation while switching models, exclusion of hidden deep targets from the accessible list, bilateral tint, 390px layout, disposal, and no runtime errors.

These checks validate the supplied standalone viewer and files only. They do not validate the existing Bodymath game integration, a deployed Vercel preview, real iPhone Safari, VoiceOver, anatomical correctness or C3 visual fidelity. Those remain separate acceptance checks.

Model integrity:

| File | Bytes | SHA-256 |
|---|---:|---|
| `Muscle_Map_Male.glb` | 5,331,432 | `cbbf4c6fbb56b1188b1561d64df59c389415787e414681db099ffc4b84f018bb` |
| `Muscle_Map_Female.glb` | 6,295,816 | `ff845b3de28745af1e6914c7b2e124a2d2ffb8414d7000d167bd614153321937` |

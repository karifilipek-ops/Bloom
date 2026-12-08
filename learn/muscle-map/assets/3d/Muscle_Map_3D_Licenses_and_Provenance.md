# Muscle Map 3D — licenses and provenance

Prepared December 7, 2026. Companion file: `Muscle_Map_3D_Source_Report.json`.

The supplied male and female GLBs are **adapted models distributed under [Creative Commons Attribution–ShareAlike 4.0 International](https://creativecommons.org/licenses/by-sa/4.0/)**. The separate viewer implementation is MIT-licensed; its dependencies keep their own notices. The model license does not turn the separate viewer code or the rest of the website into CC-licensed material.

## Credit to display

Put this text in the tool’s **About / Model credits** panel, with working source and license links. Keep this document with downloaded or redistributed models.

> Anatomy: BodyParts3D, © The Database Center for Life Science (CC BY 4.0). Additional muscle geometry: Z-Anatomy — The libre 3D atlas of anatomy, Gauthier Kervyn and contributors (CC BY-SA 4.0), derived from BodyParts3D. Body fitting and source model adaptations: MervinR07/open-anatomy-3d (CC BY 4.0); female exterior: MakeHuman (CC0). Adapted for Bodymath Muscle Map: separate selectable targets, female fitting transfer, registration, faceless ceramic styling and display assets. Combined adapted 3D models: CC BY-SA 4.0. Changes made; no endorsement implied.

Links to accompany that credit: [BodyParts3D](https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · [Z-Anatomy](https://github.com/Z-Anatomy/Models-of-human-anatomy) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) · [open-anatomy-3d](https://github.com/MervinR07/open-anatomy-3d) · [MakeHuman](https://github.com/makehumancommunity/makehuman) · [CC0](https://creativecommons.org/publicdomain/zero/1.0/).

Preserve this additional historical attribution for the Z-Anatomy-derived material: **“BodyParts3D - The Database Center for Life Science - CC-BY-SA 2.1 Japan.”** [Historical license](https://creativecommons.org/licenses/by-sa/2.1/jp/). This records the notice carried by that source; it does not replace the current license for the direct BodyParts3D downloads.

## Sources actually used

| Source | Material used | Terms and evidence |
|---|---|---|
| BodyParts3D 4.0, Database Center for Life Science; original model credited to Kousaku Okubo | 46 named quiz targets from 106 original OBJ elements, including left/right counterparts and grouped erector-spinae components; body context via source models | [Current official license](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html): CC BY 4.0, updated February 27, 2025. [Dataset/readme](https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/README_e.html). |
| Z-Anatomy, Gauthier Kervyn and contributors | Eight named source objects: left/right versions of four target families listed below | [Repository license and attributions](https://github.com/Z-Anatomy/Models-of-human-anatomy/blob/master/License.txt): CC BY-SA 4.0. These adaptations retain ShareAlike. |
| MervinR07/open-anatomy-3d | Male/female source display bodies and the source female body-fitting correspondence | [Model license](https://github.com/MervinR07/open-anatomy-3d/blob/main/LICENSE-MODELS.md): CC BY 4.0; [upstream attribution and changes](https://github.com/MervinR07/open-anatomy-3d/blob/main/ATTRIBUTION.md). |
| MakeHuman Community | Female exterior originally generated with MakeHuman, obtained through open-anatomy-3d | [Source project](https://github.com/makehumancommunity/makehuman); CC0 for the used base assets, as documented in the upstream attribution. Credited for provenance. |

The combined GLBs retain attribution for every applicable source. Redistribution of the combined adapted models, including through a website, must retain their CC BY-SA 4.0 license and credit. Further adapted versions of those models must use the same or a compatible license. Do not present these assets as exclusively proprietary geometry or impose restrictions that contradict the model license. Commercial use is permitted under the stated license conditions.

## The 50 targets

The compact JSON report gives every target’s ID, display label, exact original FMA/source names, OBJ element IDs or Blender object names, side, and SHA-256 hashes of source exports. It is the auditable source map; the implementation’s runtime registry remains the game configuration.

**46 targets** use original BodyParts3D anatomical parts. The deltoid portions, quadriceps muscles, biceps/triceps heads and other included parts are separate source-defined geometry, not divisions guessed from the ceramic body. “Erector spinae” is intentionally a group made from several source muscles. Left and right counterparts normally count as one quiz target. Target count therefore differs from mesh/component count.

**Four targets** use these Z-Anatomy source objects:

| Target ID | Original object names |
|---|---|
| `latissimus_dorsi` | `Latissimus dorsi muscle.l`, `Latissimus dorsi muscle.r` |
| `rectus_abdominis` | `Rectus abdominis muscle.l`, `Rectus abdominis muscle.r` |
| `internal_oblique` | `Internal abdominal oblique muscle.l`, `Internal abdominal oblique muscle.r` |
| `transversus_abdominis` | `Transversus abdominis muscle.l`, `Transversus abdominis muscle.r` |

## Adaptations in this delivery

Original muscle surfaces were extracted as individually addressable targets, converted to the source models’ metre/Y-up coordinate system, and given ceramic materials and target identifiers. Left-side winding was corrected where source object transforms included reflection. A separate appearance layer uses a featureless head, decorative sculpted hair/ponytail, sportswear and footwear. Those decorations are not muscle answers. Coincident source vertices were welded within 0.001 mm for continuous shading normals; boundaries were not drawn by hand or arbitrarily partitioned. Export uses mesh compression and quantization; rendering and export may change presentation and tessellation; source-defined muscle identities remain in the registry.

The female model uses the source author’s **fit of male BodyParts3D anatomy into a MakeHuman female exterior**. It is not a separately scanned or independently verified female anatomical atlas. The female muscle positions were recovered from corresponding vertices in the upstream male/female models and transferred using local thin-plate interpolation. This gives separate female geometry while preserving target identities.

The four Z-Anatomy muscle families were aligned to the BodyParts3D frame using an affine fit over 28 corresponding control surfaces, then transferred through the same female fitting system. Their original boundaries were retained; the registration does not establish the precision of their placement relative to every neighboring structure.

## What the numerical checks mean

| Check | Measured result | Interpretation |
|---|---|---|
| Female deformation reconstruction | 69,668 training landmarks; 17,268 held-out vertices. Median error 0.0107 mm; P95 0.0318 mm; maximum 0.526 mm. | Measures reproduction of the upstream author’s body fit at sampled source vertices. It does **not** measure actual female anatomical accuracy, and does not directly validate added Z-Anatomy surfaces outside that sampling domain. |
| Z-Anatomy → BodyParts3D registration | 28 matched control surfaces. Median of per-surface median distances 1.82 mm; medians range 1.17–3.61 mm; largest per-surface P95 12.36 mm. | Combines alignment error, remeshing differences and real differences between the two authored models. Four supplementary muscle families have no matched BodyParts3D ground-truth surface in this delivery. |

The full method, parameters, per-control residuals and transforms are embedded in `femaleWarpReport`, `zRegistrationReport`, and `bodyparts3dToSourceGlbTransform` in the JSON. Z-Anatomy’s named upper/lower trapezius controls appeared spatially inconsistent with the corresponding BodyParts3D parts and were excluded from the fit; the final trapezius targets use BodyParts3D source identities.

**No anatomical expert review or certification is claimed.** Numerical correspondence and software interaction tests cannot establish anatomical accuracy. The files support a working educational preview; anatomy, neighboring-region boundaries and visibility of deep structures still require review before public release.

## Content intentionally excluded

No skeleton/bone meshes or internal-organ meshes are included in the delivered game models. HRA/HuBMAP reproductive-organ and breast-organ geometry from the full upstream female atlas is omitted. Only the eight named Z-Anatomy muscle objects above were imported; its noncommercial kidney and inner-ear assets are excluded, as are brain/nerve reference assets and Wikipedia definition text. The complete upstream Z-Anatomy archive is not part of this delivery.

## Viewer and dependency notices

The separately authored Muscle Map viewer code is supplied under the MIT License below. Preserve third-party dependency notices when serving or bundling it, including the MIT copyright and license notice distributed with Three.js. An MIT viewer does not relicense the GLB model assets; keep the model credit panel and this provenance file.

### MIT License — separately authored Muscle Map viewer code

Copyright (c) 2026 Muscle Map contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

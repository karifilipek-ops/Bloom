# MediaPipe (self-hosted)

Used by `assets/js/photo-silhouette.js` (the progress-photos camera silhouette). The library, its WebAssembly and the
segmentation model are served from bodymath.io, and the photo is processed on the visitor's device.

Made by `tools/vendor/fetch-mediapipe.sh`. Do not edit these files by hand: rerun the script, which rewrites
`SHA256SUMS`, and commit the result. `tests/vendor-hashes.test.mjs` (in `npm test`) checks every file against
`SHA256SUMS`.

## Files

| Path | Source |
|---|---|
| `0.10.21/vision_bundle.mjs` | npm package `@mediapipe/tasks-vision@0.10.21` (`npm pack` from registry.npmjs.org), unmodified |
| `0.10.21/wasm/vision_wasm_internal.js`, `.wasm` | same package, `wasm/`, unmodified |
| `0.10.21/wasm/vision_wasm_nosimd_internal.js`, `.wasm` | same package, `wasm/`, unmodified |
| `0.10.21/deeplab_v3.tflite` | `https://storage.googleapis.com/mediapipe-models/image_segmenter/deeplab_v3/float32/1/deeplab_v3.tflite`, unmodified |
| `LICENSE` | the unmodified Apache License 2.0 text (apache.org `LICENSE-2.0.txt`, SHA256 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`) |
| `SHA256SUMS` | SHA256 of every file above, paths relative to this folder |

The source map that `vision_bundle.mjs` names in its last line is not vendored (browsers fetch it only with
developer tools open).

## Licences

- Library licence (`@mediapipe/tasks-vision`): Apache-2.0 (from the package.json license field of @mediapipe/tasks-vision@0.10.21; the npm tarball ships no LICENSE file). The full Apache-2.0 text is in `LICENSE` beside this file.
- Model licence (`deeplab_v3.tflite`): Apache-2.0, recorded by Tony on 2026-12-21 (G6). The MediaPipe Image Segmenter page (https://developers.google.com/edge/mediapipe/solutions/vision/image_segmenter, "DeepLab-v3 model") has no separate model card for it: its model-name link downloads the file, and its "DeepLab-v3" link points to the model's source project, which states "Apache-2.0 license". The model is served from Google's `mediapipe-models` storage bucket.

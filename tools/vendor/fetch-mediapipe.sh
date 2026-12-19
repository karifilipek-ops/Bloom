#!/usr/bin/env bash
# Self-hosts MediaPipe for the progress-photos silhouette (photo-silhouette.js), so the page loads the library, its
# WebAssembly and the segmentation model from bodymath.io instead of third-party hosts.
#
#   bash tools/vendor/fetch-mediapipe.sh
#
# What it does:
#   1. npm pack @mediapipe/tasks-vision@$VER in a temp dir and extracts it (registry.npmjs.org);
#   2. copies vision_bundle.mjs, wasm/vision_wasm_internal.{js,wasm} and wasm/vision_wasm_nosimd_internal.{js,wasm}
#      into assets/vendor/mediapipe/$VER/;
#   3. downloads deeplab_v3.tflite from Google's mediapipe-models bucket into the same folder;
#   4. writes assets/vendor/mediapipe/LICENSE, the unmodified Apache-2.0 text (from apache.org, checked against its
#      known SHA256), because the npm tarball ships no LICENSE file;
#   5. writes assets/vendor/mediapipe/SHA256SUMS covering every vendored file and LICENSE.
# tests/vendor-hashes.test.mjs (npm test) checks the committed files against SHA256SUMS.
# tools/ is not deployed (.vercelignore); assets/vendor/ is.
set -euo pipefail

VER="0.10.21"
MODEL_URL="https://storage.googleapis.com/mediapipe-models/image_segmenter/deeplab_v3/float32/1/deeplab_v3.tflite"
LICENSE_URL="https://www.apache.org/licenses/LICENSE-2.0.txt"
LICENSE_SHA256="cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BASE_DIR="$ROOT/assets/vendor/mediapipe"
DEST="$BASE_DIR/$VER"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "npm pack @mediapipe/tasks-vision@$VER"
(cd "$TMP" && npm pack "@mediapipe/tasks-vision@$VER" --silent >/dev/null && tar xzf "mediapipe-tasks-vision-$VER.tgz")
PKG="$TMP/package"
[ "$(node -p "require('$PKG/package.json').version")" = "$VER" ] || { echo "FAIL: unexpected package version"; exit 1; }
echo "package.json license: $(node -p "require('$PKG/package.json').license")"

rm -rf "$DEST"
mkdir -p "$DEST/wasm"
cp "$PKG/vision_bundle.mjs" "$DEST/"
for f in vision_wasm_internal.js vision_wasm_internal.wasm vision_wasm_nosimd_internal.js vision_wasm_nosimd_internal.wasm; do
  cp "$PKG/wasm/$f" "$DEST/wasm/"
done

echo "download deeplab_v3.tflite"
curl -sSf -o "$DEST/deeplab_v3.tflite" "$MODEL_URL"

echo "download the Apache-2.0 text"
curl -sSf -o "$TMP/LICENSE" "$LICENSE_URL"
GOT="$(sha256sum "$TMP/LICENSE" | cut -d' ' -f1)"
[ "$GOT" = "$LICENSE_SHA256" ] || { echo "FAIL: LICENSE text is not the verbatim Apache-2.0 text ($GOT)"; exit 1; }
cp "$TMP/LICENSE" "$BASE_DIR/LICENSE"

# Paths in SHA256SUMS are relative to assets/vendor/mediapipe/, sorted so reruns give the same file.
(cd "$BASE_DIR" && find "$VER" -type f | LC_ALL=C sort | { echo LICENSE; cat; } | xargs sha256sum > SHA256SUMS)
echo "wrote $BASE_DIR/SHA256SUMS:"
cat "$BASE_DIR/SHA256SUMS"

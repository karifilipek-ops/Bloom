#!/usr/bin/env bash
# Checks that .impeccable/design.json matches what tools/design/build-design-json.py generates from DESIGN.md.
# The generator stamps a fresh generatedAt time on every run, so that one line is ignored; any other difference
# means design.json is stale. The file is put back exactly as it was. Run: bash tests/ci/design-json-check.sh
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1
F=.impeccable/design.json
[ -f "$F" ] || { echo "FAIL: $F is missing"; exit 1; }
KEEP=$(mktemp); cp "$F" "$KEEP"
trap 'cp "$KEEP" "$F"; rm -f "$KEEP"' EXIT
python3 tools/design/build-design-json.py . >/dev/null || { echo "FAIL: tools/design/build-design-json.py failed"; exit 1; }
if diff -U0 "$KEEP" "$F" | grep -vE '^(\+\+\+|---|@@|[-+]  "generatedAt")' | grep -q '^[-+]'; then
  echo "FAIL: $F is stale; run python3 tools/design/build-design-json.py ."
  diff -u "$KEEP" "$F" | head -40
  exit 1
fi
echo "ok   $F is up to date with DESIGN.md"

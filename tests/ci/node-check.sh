#!/usr/bin/env bash
# node --check over every first-party script: every tracked *.js, *.mjs and *.cjs file (git ls-files, so a new
# folder is covered without editing this list), except third-party code in vendor/ folders. Reports every file that
# does not parse and exits 1 if any did. Run: bash tests/ci/node-check.sh   (static.sh step "node-check")
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1
n=0; bad=()
while IFS= read -r -d '' f; do
  n=$((n+1))
  node --check "$f" || bad+=("$f")
done < <(git ls-files -z -- '*.js' '*.mjs' '*.cjs' ':(exclude,glob)**/vendor/**')
for f in "${bad[@]}"; do echo "FAIL: $f does not parse"; done
echo "node --check: $n files, ${#bad[@]} failed"
[ "$n" -gt 0 ] && [ "${#bad[@]}" -eq 0 ]

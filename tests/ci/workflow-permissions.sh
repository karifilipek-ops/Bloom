#!/usr/bin/env bash
# Workflow permissions (static.sh step "workflow-permissions"): every workflow in .github/workflows/
#  - declares a top-level permissions block (without one, every job gets the repository's default token
#    permissions, which can be read and write);
#  - never asks for write-all (top level or in a job);
#  - asks for a write scope only where allowed below: Supplement Check commits its data (contents), ops-watch and
#    the members nightly open issues (issues). Anything else, contents: write included, fails.
# Run: bash tests/ci/workflow-permissions.sh
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1
allowed_writes() {
  case "$1" in
    supplement-check.yml) echo "contents" ;;
    ops-watch.yml | members-nightly.yml) echo "issues" ;;
    *) echo "" ;;
  esac
}
SCOPES='actions|attestations|checks|contents|deployments|discussions|id-token|issues|models|packages|pages|pull-requests|repository-projects|security-events|statuses'
bad=0; n=0
for f in .github/workflows/*.yml .github/workflows/*.yaml; do
  [ -e "$f" ] || continue
  n=$((n+1)); name=$(basename "$f")
  if ! grep -qE '^permissions[[:space:]]*:' "$f"; then
    echo "FAIL: $f has no top-level permissions block (its jobs would get the repository's default token permissions)"; bad=1
  fi
  if grep -nE "permissions[[:space:]]*:[[:space:]]*[\"']?write-all" "$f"; then echo "FAIL: $f asks for write-all"; bad=1; fi
  allowed=$(allowed_writes "$name")
  for scope in $(grep -oE "(^|[^[:alnum:]_-])($SCOPES)[[:space:]]*:[[:space:]]*[\"']?write([^[:alnum:]_-]|$)" "$f" | grep -oE "($SCOPES)" | sort -u); do
    case " $allowed " in
      *" $scope "*) ;;
      *) grep -nE "(^|[^[:alnum:]_-])$scope[[:space:]]*:[[:space:]]*[\"']?write" "$f"
         echo "FAIL: $f asks for $scope: write (write scopes allowed for $name: ${allowed:-none})"; bad=1 ;;
    esac
  done
done
[ "$n" -gt 0 ] || { echo "FAIL: no workflow files found in .github/workflows/"; bad=1; }
[ "$bad" -eq 0 ] && echo "workflow permissions ok ($n files)"
exit $bad

#!/usr/bin/env bash
# The static-unit CI job: every Node test that needs no database and no browser, run in three time zones, plus the
# repo-wide static checks. Run from anywhere: bash tests/ci/static.sh
# Each step's output is written to test-output/static-<step>.log (npm test entries write their own logs).
# Every step runs even when an earlier one fails; the script exits 1 if any step failed.
source "$(dirname "${BASH_SOURCE[0]}")/bootstrap.sh"

FAILED=()
step() {  # step <name> <shell command>
  local name="$1"; shift
  echo; echo "=== $name"
  if node tests/run-suite.mjs "static-$name" bash -c "$*"; then echo "--- $name: ok"; else echo "--- $name: FAIL"; FAILED+=("$name"); fi
}

# Unit tests (npm test) in three time zones; each run keeps its own logs.
step npm-test-utc 'TZ=UTC RUN_SUITE_TAG=utc npm test'
step npm-test-los-angeles 'TZ=America/Los_Angeles RUN_SUITE_TAG=los-angeles npm test'
step npm-test-auckland 'TZ=Pacific/Auckland RUN_SUITE_TAG=auckland npm test'

# Syntax of every first-party browser script and serverless function.
step node-check 'set -e; n=0; for f in $(git ls-files "assets/js/*.js" "api/*.js" "api/*.mjs" ":!assets/js/vendor/*"); do node --check "$f"; n=$((n+1)); done; echo "node --check: $n files"; test "$n" -gt 0'

# JSON config files parse.
step json-parse 'node -e "for (const f of [\"vercel.json\", \"habits/manifest.webmanifest\"]) { JSON.parse(require(\"fs\").readFileSync(f, \"utf8\")); console.log(\"ok   \" + f); }"'

# No merge conflict markers anywhere in tracked files.
step conflict-markers 'if git grep -nE "^(<<<<<<<|>>>>>>>)( |$)"; then echo "FAIL: conflict markers"; exit 1; fi; echo "no conflict markers"'

# .impeccable/design.json is regenerated from DESIGN.md.
step design-json 'bash tests/ci/design-json-check.sh'

# supabase/staging/setup-all.sql is up to date with its parts.
step staging-setup 'node tools/build-staging-setup.mjs --check'

# No secrets in tracked files. Test fixtures may only use sb_secret_test_ literals.
step secrets 'set -o pipefail
if git grep -nE "sb_secret_[A-Za-z0-9_-]{20,}|BEGIN (RSA|EC|OPENSSH) PRIVATE KEY|VAPID_PRIVATE_KEY=[A-Za-z0-9_-]{30,}" -- ":!tests/**" ":!assets/js/vendor/**"; then echo "FAIL: secret-like value above"; exit 1; fi
bad=$(git grep -noE "sb_secret_[A-Za-z0-9_-]+" -- "tests/**" | grep -vE ":sb_secret_test_[A-Za-z0-9_-]*$" || true)
if [ -n "$bad" ]; then echo "$bad"; echo "FAIL: an sb_secret_ literal under tests/ does not start with sb_secret_test_"; exit 1; fi
echo "no secrets"'

# Every test file is run by some CI job; ci.yml is the only test workflow; the CI guards themselves go red when the
# thing they guard is broken.
step list-tests 'node tests/ci/list-tests.js'
step one-ci 'node tests/ci/one-ci.test.js'
step ci-guards 'node tests/ci/guards.test.js'

# docs/ (when it exists) is kept out of deploys.
step vercelignore-docs 'if [ -d docs ] && ! grep -qxE "/?docs/?" .vercelignore; then echo "FAIL: docs/ exists but is not listed in .vercelignore"; exit 1; fi; echo "ok"'

# Only the Supplement Check workflow may write to the repo.
step workflow-permissions 'bad=0; for f in .github/workflows/*.yml .github/workflows/*.yaml; do [ -e "$f" ] || continue; [ "$(basename "$f")" = supplement-check.yml ] && continue; if grep -nE "contents:[[:space:]]*write" "$f"; then echo "FAIL: $f requests contents: write"; bad=1; fi; done; exit $bad'

echo
if [ ${#FAILED[@]} -gt 0 ]; then echo "static-unit: FAIL (${FAILED[*]})"; exit 1; fi
echo "static-unit: all steps passed"

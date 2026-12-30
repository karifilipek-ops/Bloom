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

# Syntax of every first-party script (every tracked .js, .mjs and .cjs file outside vendor/ folders).
step node-check 'bash tests/ci/node-check.sh'

# JSON config files parse.
step json-parse 'node -e "for (const f of [\"vercel.json\", \"habits/manifest.webmanifest\"]) { JSON.parse(require(\"fs\").readFileSync(f, \"utf8\")); console.log(\"ok   \" + f); }"'

# No merge conflict markers anywhere in tracked files.
step conflict-markers 'if git grep -nE "^(<<<<<<<|>>>>>>>)( |$)"; then echo "FAIL: conflict markers"; exit 1; fi; echo "no conflict markers"'

# .impeccable/design.json is regenerated from DESIGN.md.
step design-json 'bash tests/ci/design-json-check.sh'

# supabase/staging/setup-all.sql is up to date with its parts.
step staging-setup 'node tools/build-staging-setup.mjs --check'

# supabase/ops/verify_production.sql's function lists are generated from the Habits closing grants block (C12).
step verify-allowlist 'node tools/sync-verify-allowlist.mjs --check'

# tools/rehearse.sh and tools/launch-db.sh parse and refuse wrong targets (rehearsal: production/staging; launch: anything but production).
step rehearse-guard 'bash -n tools/rehearse.sh && bash -n tools/launch-db.sh && bash tests/rehearse-guard.test.sh'

# No secrets in tracked files, tests/ included: test fixtures may only use sb_secret_test_ literals, and a fake private
# key only in a tests/fixtures/ file listed in tests/ci/secret-allow.txt.
step secrets 'bash tests/ci/secrets.sh'

# Every test file is run by some CI job; ci.yml is the only test workflow; the CI guards themselves go red when the
# thing they guard is broken.
step list-tests 'node tests/ci/list-tests.js'
step one-ci 'node tests/ci/one-ci.test.js'
step ci-guards 'node tests/ci/guards.test.js'

# docs/ (when it exists) is kept out of deploys.
step vercelignore-docs 'if [ -d docs ] && ! grep -qxE "/?docs/?" .vercelignore; then echo "FAIL: docs/ exists but is not listed in .vercelignore"; exit 1; fi; echo "ok"'

# Every workflow has a top-level permissions block and no write-all; only the Supplement Check workflow may write to the
# repo (contents), and only ops-watch and the members nightly may open issues.
step workflow-permissions 'bash tests/ci/workflow-permissions.sh'

echo
if [ ${#FAILED[@]} -gt 0 ]; then echo "static-unit: FAIL (${FAILED[*]})"; exit 1; fi
echo "static-unit: all steps passed"

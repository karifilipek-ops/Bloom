#!/usr/bin/env bash
# The db CI job: every suite that needs a real Postgres (npm run test:db). Run from anywhere: bash tests/ci/db.sh
# Postgres is required here: REQUIRE_PG defaults to 1, so a missing server fails with "FAIL: Postgres required"
# instead of skipping. Connection settings come from the usual PG* variables (PGHOST, PGUSER, PGPASSWORD).
# Logs are written to test-output/<suite>.log. The ops suites (tests/ops/db.test.js, tests/ops/api.test.mjs) and tests/migrations.test.js run inside test:db.
source "$(dirname "${BASH_SOURCE[0]}")/bootstrap.sh"
export REQUIRE_PG="${REQUIRE_PG:-1}"

npm run test:db || { echo; echo "db: FAIL"; exit 1; }
echo; echo "db: all suites passed"

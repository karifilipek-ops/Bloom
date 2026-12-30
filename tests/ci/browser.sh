#!/usr/bin/env bash
# The browser CI job for one shard: bash tests/ci/browser.sh <shard>   (shards: node tests/run-browser.js --list)
# Serves the repo on PORT (default 8765) and runs the shard's Playwright suites; logs go to test-output/.
# Browsers are not installed here: CI runners install Chromium in the workflow; cloud sessions have it already.
source "$(dirname "${BASH_SOURCE[0]}")/bootstrap.sh"
[ -n "$1" ] || { echo "usage: bash tests/ci/browser.sh <shard>"; exit 2; }
exec node tests/run-browser.js "$1"

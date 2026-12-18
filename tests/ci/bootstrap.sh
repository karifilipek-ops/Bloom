# Sourced by the tests/ci/*.sh scripts: moves to the repo root and installs the pinned dependencies from
# package-lock.json (npm ci) when they are missing. It never installs browsers.
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1
if [ ! -d node_modules/playwright ] || [ ! -d node_modules/axe-core ] || [ ! -d node_modules/@supabase/supabase-js ] || [ ! -d node_modules/web-push ] || [ ! -d node_modules/posthog-js ]; then
  echo "node_modules is incomplete: npm ci --no-audit --no-fund"
  npm ci --no-audit --no-fund || { echo "FAIL: npm ci failed"; exit 1; }
fi
mkdir -p test-output

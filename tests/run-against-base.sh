#!/usr/bin/env bash
# The one "failed before the fix" tool (W13, C22): runs today's tests against an older commit and against HEAD, and
# writes a table of every check with its result on each.
#   bash tests/run-against-base.sh <base-sha> <suite> [<suite> ...]
#   e.g. bash tests/run-against-base.sh 993ecb1 tests/trend.test.js tests/members.browser.js
# How: makes a git worktree of <base-sha> in a temp folder, copies HEAD's tests/ folder into it (the new and changed
# test files, tests/lib and the harnesses; the base keeps its own fixture files), links HEAD's node_modules, serves each tree on its own port and runs each
# suite in both. A check is a line starting "ok" or "FAIL" (the suites' own report lines); text in brackets at the end
# of a line (counts, measured values) is left out when matching a check across the two runs.
# Output: test-output/run-against-base.md (the table) plus the raw logs in test-output/run-against-base/.
# Columns: check | base | HEAD, where a result is ok, FAIL, or "absent" (the suite stopped or never printed it).
# Ports: PORT (default 8765) serves HEAD and PORT+2 serves the base. Exit 0 always unless the arguments are wrong;
# read the table. Needs: git, node, python3. Never touches the main worktree's files.
set -uo pipefail
[ $# -ge 2 ] || { echo "usage: bash tests/run-against-base.sh <base-sha> <suite> [<suite> ...]"; exit 2; }
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
BASE_SHA=$(git -C "$ROOT" rev-parse --verify "$1^{commit}") || { echo "unknown commit: $1"; exit 2; }
shift
HEAD_SHA=$(git -C "$ROOT" rev-parse HEAD)
PORT=${PORT:-8765}; BPORT=$((PORT + 2))
OUT="$ROOT/test-output/run-against-base"; mkdir -p "$OUT"
TMP=$(mktemp -d); WT="$TMP/base"
cleanup() { [ -n "${S1:-}" ] && kill "$S1" 2>/dev/null; [ -n "${S2:-}" ] && kill "$S2" 2>/dev/null; git -C "$ROOT" worktree remove --force "$WT" >/dev/null 2>&1; rm -rf "$TMP"; }
trap cleanup EXIT
git -C "$ROOT" worktree add --detach "$WT" "$BASE_SHA" >/dev/null 2>&1 || { echo "could not make a worktree at $BASE_SHA"; exit 2; }
# test code comes from HEAD; fixture files the base already has stay as they were (a fixture such as seed-1200.sql can
# be the thing under test), and fixtures only HEAD has are added
mv "$WT/tests" "$TMP/base-tests" 2>/dev/null; cp -R "$ROOT/tests" "$WT/tests"; rm -rf "$WT/tests/node_modules"
[ -d "$TMP/base-tests/fixtures" ] && cp -R "$TMP/base-tests/fixtures/." "$WT/tests/fixtures/"
[ -d "$ROOT/node_modules" ] && ln -s "$ROOT/node_modules" "$WT/node_modules"
# a test that reads package.json for its pins gets HEAD's
cp "$ROOT/package.json" "$WT/package.json"
serve() { (cd "$1" && exec python3 -m http.server "$2" >/dev/null 2>&1) & echo $!; }
S1=$(serve "$ROOT" "$PORT"); S2=$(serve "$WT" "$BPORT"); sleep 1
for suite in "$@"; do
  name=$(echo "$suite" | tr '/.' '__')
  echo "== $suite"
  ( cd "$ROOT" && PORT=$PORT BASE="http://localhost:$PORT" VERCEL_PORT=$((PORT + 1)) timeout 1800 node "$suite" ) > "$OUT/$name.head.log" 2>&1
  echo "   HEAD exit $?"
  ( cd "$WT" && PORT=$BPORT BASE="http://localhost:$BPORT" VERCEL_PORT=$((BPORT + 1)) timeout 1800 node "$suite" ) > "$OUT/$name.base.log" 2>&1
  echo "   base exit $?"
done
python3 - "$OUT" "$ROOT/test-output/run-against-base.md" "$BASE_SHA" "$HEAD_SHA" "$@" <<'PY'
import re, sys
out, md, base, head, suites = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5:]
line = re.compile(r'^\s*(ok|FAIL)\s+(.*?)\s*$')
def norm(t):
    t = re.sub(r'\s*\([^()]*\)\s*$', '', t)            # trailing (measured values)
    return re.sub(r'\s+', ' ', t).strip()
def checks(path):
    # one entry per printed check: a name repeated in the same run (same text once the trailing values are left out)
    # is kept as its 1st, 2nd, ... occurrence, so the count matches the suite's own "N passed"
    res, seen = {}, {}
    try:
        for l in open(path, encoding='utf8', errors='replace'):
            m = line.match(l)
            if m:
                k = norm(m.group(2)); seen[k] = seen.get(k, 0) + 1
                res[k if seen[k] == 1 else k + ' [#' + str(seen[k]) + ']'] = m.group(1)
    except FileNotFoundError: pass
    return res
rows, flip = [], 0
for s in suites:
    n = s.replace('/', '_').replace('.', '_')
    h, b = checks(f'{out}/{n}.head.log'), checks(f'{out}/{n}.base.log')
    for k in h:
        br = b.get(k, 'absent')
        if h[k] == 'ok' and br != 'ok': flip += 1
        rows.append((s, k, br, h[k]))
with open(md, 'w') as f:
    f.write(f'# Run against base\n\nbase {base[:7]} | HEAD {head[:7]} | {len(rows)} checks, {flip} fail (or are absent) on base and pass at HEAD\n\n')
    f.write('| suite | check | base | HEAD |\n|---|---|---|---|\n')
    for s, k, br, hr in rows:
        f.write(f"| {s} | {k.replace('|', '/')} | {br} | {hr} |\n")
print(f'wrote {md}: {len(rows)} checks, {flip} fail or are absent on base and pass at HEAD')
PY

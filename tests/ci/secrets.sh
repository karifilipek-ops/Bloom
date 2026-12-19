#!/usr/bin/env bash
# No secrets in tracked files (static.sh step "secrets"). Third-party code in vendor/ folders is not scanned.
#  - Supabase secret keys: no sb_secret_ value outside tests/; under tests/ every sb_secret_ literal starts with
#    sb_secret_test_ (the fake keys the harnesses use).
#  - Private keys (any PEM "BEGIN ... PRIVATE KEY" header) and VAPID private keys (VAPID_PRIVATE_KEY= or : with a
#    key-length value): nowhere, tests/ included. A deliberate fake fixture is allowed only when its exact path is
#    listed in tests/ci/secret-allow.txt, and each entry must be a tracked file under tests/fixtures/ that still
#    matches (so the list cannot quietly cover anything else).
# Run: bash tests/ci/secrets.sh
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1
SB='sb_secret_[A-Za-z0-9_-]{20,}'
KEY='BEGIN ([A-Z0-9]+ )*PRIVATE KEY'
VAPID="VAPID_PRIVATE_KEY[\"']?[[:space:]]*[:=][[:space:]]*[\"']?[A-Za-z0-9_-]{30,}"
VENDOR=':(exclude,glob)**/vendor/**'
ALLOW_FILE=tests/ci/secret-allow.txt
bad=0

# found <regex> <pathspec...>: prints the matching lines; true when there is a match, or when git grep itself failed.
found() {
  local re="$1"; shift
  git grep -nE "$re" -- "$@"; local s=$?
  [ "$s" -le 1 ] || echo "FAIL: git grep exited $s"
  [ "$s" -ne 1 ]
}

if found "$SB" . ':(exclude)tests/**' "$VENDOR"; then echo "FAIL: a Supabase secret key above"; bad=1; fi
out=$(git grep -noE 'sb_secret_[A-Za-z0-9_-]+' -- 'tests/**' "$VENDOR"); s=$?
if [ "$s" -gt 1 ]; then echo "FAIL: git grep exited $s"; bad=1; fi
hits=$(printf '%s\n' "$out" | grep -vE '(^$|:sb_secret_test_[A-Za-z0-9_-]*$)')
if [ -n "$hits" ]; then echo "$hits"; echo "FAIL: an sb_secret_ literal under tests/ does not start with sb_secret_test_"; bad=1; fi

allowed=()
if [ -f "$ALLOW_FILE" ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    entry=$(printf '%s' "${line%%#*}" | tr -d '[:space:]')
    [ -n "$entry" ] || continue
    if ! [[ "$entry" =~ ^tests/fixtures/[A-Za-z0-9._/-]+$ ]] || [[ "$entry" == *..* ]]; then
      echo "FAIL: $ALLOW_FILE: '$entry' is not an exact file path under tests/fixtures/"; bad=1; continue
    fi
    # exactly one tracked file: a folder entry (with or without the slash) would exempt every file under it, now and later
    if [ "$(git ls-files -- ":(literal)$entry")" != "$entry" ]; then echo "FAIL: $ALLOW_FILE: $entry is not a tracked file"; bad=1; continue; fi
    if ! git grep -qE "$KEY|$VAPID" -- ":(literal)$entry"; then echo "FAIL: $ALLOW_FILE: $entry holds no private key any more; remove the entry"; bad=1; continue; fi
    allowed+=(":(exclude,literal)$entry")
  done < "$ALLOW_FILE"
fi
if found "$KEY|$VAPID" . "$VENDOR" "${allowed[@]}"; then
  echo "FAIL: a private key above (a deliberate fake fixture goes under tests/fixtures/ and into $ALLOW_FILE)"; bad=1
fi

[ "$bad" -eq 0 ] && echo "no secrets (allow-listed fake fixtures: ${#allowed[@]})"
exit $bad

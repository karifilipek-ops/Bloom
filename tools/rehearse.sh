#!/usr/bin/env bash
# bodymath.io launch rehearsal in one command (launch runbook Phase 2: S17, L5 steps 4 to 11 and 18, and the access check
# that replaced the Preview steps 12 to 17).
#
#   bash tools/rehearse.sh
#
# It asks for two database connection strings and hides what you paste (nothing is echoed or written to a log):
#   PROD_DB_URL        production (ibuoklisbfeomrtjedui). Used ONLY for a read-only, schema-only pg_dump of the public
#                      schema (S17): no data, nothing changes. Skipped when tests/fixtures/prod-schema.sql already exists
#                      and you just press Enter.
#   REHEARSAL_DB_URL   the throwaway project bodymath-rehearsal. Everything else runs here.
# Both can also be set as environment variables beforehand. Use the "Session pooler" URI from Supabase > Connect, with
# the database password filled in.
#
# Guards: refuses to write to production (ibuoklisbfeomrtjedui) or staging (ybhxqpeylfomfprdbkud); every psql call
# stops at the first error (ON_ERROR_STOP); the raw production dump stays in a temporary folder outside the repo and is
# deleted at the end. At the end it prints the Rehearsal results rows it covers, ready to paste to the session.
#
# Needs: psql and pg_dump 17 or newer, node, and the Supabase CLI (npx runs it when it isn't installed).
set -uo pipefail

PROD_REF=ibuoklisbfeomrtjedui
STAGING_REF=ybhxqpeylfomfprdbkud
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 2
FIXTURE=tests/fixtures/prod-schema.sql
TMP="$(mktemp -d "${TMPDIR:-/tmp}/bm-rehearsal.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
TEST_MODE="${REHEARSE_TEST_MODE:-}"   # the session's local test on a stand-in Postgres (no Supabase refs, cron stand-in)

# Results by check id. Plain variables (R_L7_2 for L7.2): the bash that comes with a Mac is 3.2 and has no "declare -A".
result() { printf -v "R_$(printf %s "$1" | tr -c 'A-Za-z0-9' _)" '%s' "$2"; }
result_of() { local v; v="R_$(printf %s "$1" | tr -c 'A-Za-z0-9' _)"; printf %s "${!v:-not run}"; }
NOTE=""
pass() { result "$1" "PASS"; echo "  PASS  [$1] $2"; }
fail() { result "$1" "FAIL"; echo "  FAIL  [$1] $2"; finish 1; }
say() { echo; echo "== $*"; }

table() {
  echo
  echo "Rehearsal results ($(date -u +%Y-%m-%d), tools/rehearse.sh). Paste this whole block to the session."
  echo "| # | Check | Result |"
  echo "|---|---|---|"
  local rows=(
    "S17|Production schema fixture made and normalised (0 CREATE SCHEMA public, 0 restrict lines, 0 COMMENT ON SCHEMA public)"
    "2|Fixture restore exits 0; select count(*) from public.profiles returns 0"
    "3|Existing four migration files re-run on the restore, each in one transaction: exit 0; anon table grants in public count 0"
    "4|Preflight on rehearsal exits 0, read only, marker absent"
    "5|Marker bootstrap reads production before the migrations"
    "6|Migration repair: the four existing versions applied on the remote, newer ones local only"
    "7|Migration versions equal the README manifest; habit_config mode off"
    "AC|Access check (supabase/ops/rehearsal_access_check.sql): anon denied on every public table; authenticated sees and changes only its own rows; habit_config mode off, push off; rolled back"
    "8|cron.job lists exactly habits-cleanup, ops-check, ops-retention"
    "9|setup-all.sql refuses with STAGING ONLY; nothing changed"
    "26|verify_production.sql every row ok"
  )
  for r in "${rows[@]}"; do echo "| ${r%%|*} | ${r#*|} | $(result_of "${r%%|*}") |"; done
  [ -n "$NOTE" ] && echo "Note: $NOTE"
}
finish() { table; exit "$1"; }

need() { command -v "$1" >/dev/null 2>&1 || { echo "Missing: $1. $2"; exit 2; }; }
ask() {  # ask VAR "prompt": hidden input unless already set in the environment
  local v="$1"
  if [ -z "${!v:-}" ]; then printf '%s' "$2"; IFS= read -rs "$v"; echo; fi
  export "$v"
}
refof() { printf '%s' "$1" | sed -nE 's/.*postgres\.([a-z]{20})[:@].*/\1/p; s/.*db\.([a-z]{20})\.supabase\.co.*/\1/p' | head -n 1; }

echo "bodymath launch rehearsal (database part). Nothing you paste is shown."
ask REHEARSAL_DB_URL "Rehearsal project connection string (bodymath-rehearsal), then Enter: "
[ -n "$REHEARSAL_DB_URL" ] || { echo "No rehearsal connection string given."; exit 2; }
case "$REHEARSAL_DB_URL" in *"$PROD_REF"*|*"$STAGING_REF"*) echo "REFUSED: that is the production or staging project, not bodymath-rehearsal. Nothing changed."; exit 3;; esac
RREF=$(refof "$REHEARSAL_DB_URL")
if [ -z "$TEST_MODE" ] && [ -z "$RREF" ]; then echo "REFUSED: no Supabase project ref found in the rehearsal connection string (use the Session pooler URI)."; exit 3; fi
echo "Rehearsal project ref: ${RREF:-(local test)}"

# tools are checked only after the guards, so a wrong project is refused first
need psql "On a Mac: brew install libpq && brew link --force libpq"
need pg_dump "On a Mac: brew install libpq && brew link --force libpq"
need node "Install Node.js 20 or newer from nodejs.org"
PGV=$(pg_dump --version | sed -E 's/[^0-9]*([0-9]+).*/\1/')
if [ -z "$TEST_MODE" ] && [ "$PGV" -lt 17 ]; then echo "pg_dump $PGV is older than the server (17). On a Mac: brew upgrade libpq"; exit 2; fi
if command -v supabase >/dev/null 2>&1; then SB=(supabase); else need npx "Install Node.js 20 or newer from nodejs.org"; SB=(npx -y supabase@2); fi

if [ ! -f "$FIXTURE" ] || [ -n "${PROD_DB_URL:-}" ]; then
  ask PROD_DB_URL "Production connection string (read-only schema copy; Enter to skip if the fixture exists): "
fi
R() { psql "$REHEARSAL_DB_URL" -X -q -v ON_ERROR_STOP=1 "$@"; }
R1() { psql "$REHEARSAL_DB_URL" -X -tA -v ON_ERROR_STOP=1 -c "$1"; }
DBURL_ENC="$REHEARSAL_DB_URL"

# ---- S17: read-only schema-only dump of production's public schema, normalised into the fixture ----
say "S17: production schema copy (read only)"
if [ -n "${PROD_DB_URL:-}" ]; then
  case "$PROD_DB_URL" in *"$STAGING_REF"*) echo "REFUSED: that is staging, not production."; exit 3;; esac
  if [ -z "$TEST_MODE" ]; then case "$PROD_DB_URL" in *"$PROD_REF"*) ;; *) echo "REFUSED: that is not the production project ($PROD_REF)."; exit 3;; esac; fi
  # schema only, public only, in a read-only transaction: pg_dump never writes, and Postgres refuses writes anyway
  if ! PGOPTIONS="-c default_transaction_read_only=on" pg_dump --schema-only --no-owner --schema=public -f "$TMP/raw.sql" "$PROD_DB_URL"; then fail S17 "pg_dump of production failed"; fi
  node tools/normalize-prod-schema.mjs "$TMP/raw.sql" "$FIXTURE" || fail S17 "the normaliser refused the dump"
  rm -f "$TMP/raw.sql"
  NOTE="tests/fixtures/prod-schema.sql was written: the session commits it."
else
  echo "  skipped: using the existing $FIXTURE"
fi
c1=$(grep -c '^CREATE SCHEMA public;' "$FIXTURE"); c2=$(grep -cE '^\\(un)?restrict' "$FIXTURE"); c3=$(grep -c 'COMMENT ON SCHEMA public' "$FIXTURE")
[ "$c1$c2$c3" = "000" ] && pass S17 "fixture normalised" || fail S17 "fixture checks: CREATE SCHEMA public $c1, restrict $c2, COMMENT $c3 (all must be 0)"

# ---- step 4: restore the fixture ----
say "Step 4: restore the public-schema fixture"
R -f "$FIXTURE" >/dev/null || fail 2 "restore failed (stopped at the first error)"
n=$(R1 "select count(*) from public.profiles") && [ "$n" = "0" ] && pass 2 "restore exit 0, profiles count 0" || fail 2 "profiles count: '$n'"

# ---- step 5: re-run the four existing migration files, each in one transaction ----
say "Step 5: the four existing migrations again"
for f in 20261202000000_saved_results 20261203000000_delete_my_account 20261203120000_profiles_weight_log 20261204000000_weight_tracker; do
  R --single-transaction -f "supabase/migrations/$f.sql" >/dev/null || fail 3 "$f failed"
done
n=$(R1 "select count(*) from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public'")
[ "$n" = "0" ] && pass 3 "four files exit 0, anon grants in public 0" || fail 3 "anon grants in public: $n"

# ---- step 6: preflight ----
say "Step 6: preflight (read only)"
R -A -F '|' -f supabase/ops/preflight_production.sql > "$TMP/pre1.txt" || fail 4 "preflight failed"
grep -qx 'preflight|transaction_read_only|on' "$TMP/pre1.txt" && grep -qx 'environment marker|bm_private.environment|(table absent)' "$TMP/pre1.txt" \
  && pass 4 "read only on, marker (table absent)" || { grep -E 'read_only|marker' "$TMP/pre1.txt"; fail 4 "unexpected preflight rows"; }

# ---- step 7: the production marker, before any new migration ----
say "Step 7: marker bootstrap"
R -c "create schema if not exists bm_private; revoke all on schema bm_private from public, anon, authenticated; create table if not exists bm_private.environment(id boolean primary key default true check (id), name text not null check (name in ('production','staging'))); revoke all on table bm_private.environment from public, anon, authenticated; insert into bm_private.environment values (true,'production') on conflict (id) do nothing;" >/dev/null || fail 5 "marker SQL failed"
[ "$(R1 "select name from bm_private.environment")" = "production" ] && pass 5 "marker reads production" || fail 5 "marker does not read production"

# ---- step 8: migration repair (the Supabase CLI, as on production) ----
say "Step 8: migration repair"
OLD="20261202000000 20261203000000 20261203120000 20261204000000"
# shellcheck disable=SC2086
"${SB[@]}" migration repair --db-url "$DBURL_ENC" --status applied $OLD --yes >"$TMP/repair.log" 2>&1 || { sed -E 's#postgres(ql)?://[^ ]*#<url>#g' "$TMP/repair.log" | tail -5; fail 6 "supabase migration repair failed"; }
have=$(R1 "select string_agg(version, ' ' order by version) from supabase_migrations.schema_migrations")
[ "$have" = "$OLD" ] && pass 6 "the four existing versions recorded, newer ones local only" || fail 6 "remote versions after repair: $have"

# ---- step 9: db push ----
say "Step 9: supabase db push"
"${SB[@]}" db push --db-url "$DBURL_ENC" --yes >"$TMP/push.log" 2>&1 || { sed -E 's#postgres(ql)?://[^ ]*#<url>#g' "$TMP/push.log" | tail -8; fail 7 "supabase db push failed"; }
if grep -qE 'Applying migration (20261202000000|20261203000000|20261203120000|20261204000000)' "$TMP/push.log"; then fail 7 "push re-applied a repaired version"; fi
want=$(sed -nE 's/^\| ([0-9]{14}) \|.*/\1/p' supabase/migrations/README.md | sort | tr '\n' ' ' | sed 's/ $//')
have=$(R1 "select string_agg(version, ' ' order by version) from supabase_migrations.schema_migrations")
mode=$(R1 "select mode from habit_config")
[ "$have" = "$want" ] && [ "$mode" = "off" ] && pass 7 "versions equal the manifest ($(echo "$want" | wc -w | tr -d ' ')), habit_config off" || fail 7 "versions or mode differ (mode '$mode')"

# ---- access check (replaces the Preview steps 12-17, cut 2026-12-22): anon denied, own rows only, Track A switches ----
say "Access check: anon, own rows only, Track A switches (two throwaway accounts, rolled back)"
out=$(R -tA -f supabase/ops/rehearsal_access_check.sql 2>&1)
if printf '%s\n' "$out" | grep -qx 'ACCESS CHECK OK'; then pass AC "anon denied, account A sees and changes only its own rows, habit_config off / push off"
else printf '%s\n' "$out" | grep -o 'ACCESS CHECK FAILED.*' | head -1; fail AC "access check failed (above)"; fi

# ---- step 10: pg_cron and pg_net, then the ops cron jobs (never scheduler_enable.sql: Track A) ----
say "Step 10: extensions and ops cron jobs"
if [ -n "$TEST_MODE" ]; then R -f tests/lib/cron-stub.sql >/dev/null || fail 8 "cron stand-in failed"
else R -c "create extension if not exists pg_cron; create extension if not exists pg_net with schema extensions;" >/dev/null || fail 8 "enabling pg_cron / pg_net failed (enable both under Database > Extensions, then run this again)"; fi
R -f supabase/ops/ops_cron_enable.sql >/dev/null || fail 8 "ops_cron_enable.sql failed"
jobs=$(R1 "select string_agg(jobname, ',' order by jobname) from cron.job")
[ "$jobs" = "habits-cleanup,ops-check,ops-retention" ] && pass 8 "cron.job: $jobs" || fail 8 "cron.job: $jobs"

# ---- step 11: the staging script must refuse, and change nothing ----
say "Step 11: staging guard"
R -A -F '|' -f supabase/ops/preflight_production.sql | grep -v '^preflight|run_at_utc|' > "$TMP/pre2.txt" || fail 9 "preflight before failed"
if R -f supabase/staging/setup-all.sql >/dev/null 2>"$TMP/stg.err"; then fail 9 "setup-all.sql ran on a production-marked database"; fi
grep -q 'STAGING ONLY' "$TMP/stg.err" || { head -3 "$TMP/stg.err"; fail 9 "setup-all.sql failed, but not with STAGING ONLY"; }
R -A -F '|' -f supabase/ops/preflight_production.sql | grep -v '^preflight|run_at_utc|' > "$TMP/pre3.txt" || fail 9 "preflight after failed"
diff -q "$TMP/pre2.txt" "$TMP/pre3.txt" >/dev/null && pass 9 "refused with STAGING ONLY, preflight identical" || fail 9 "preflight changed after setup-all.sql"

# ---- step 18: verify_production.sql against the expected platform output ----
say "Step 18: verify_production.sql"
R -A -t -F '|' -f supabase/ops/verify_production.sql | cut -d'|' -f1-3 > "$TMP/verify.txt" || fail 26 "verify_production.sql failed"
if diff "$TMP/verify.txt" supabase/ops/verify_production.platform.expected > "$TMP/verify.diff"; then pass 26 "every row ok"
else
  cat "$TMP/verify.diff"
  if [ -n "$TEST_MODE" ] && ! grep -E '^<' "$TMP/verify.diff" | grep -vqE '^< (extension: (pg_cron|pg_net|vault)|storage: )'; then
    result 26 "PASS (local: extension/storage rows n/a)"; echo "  PASS  [26] only the extension and storage rows differ (they can't exist on a local stand-in)"
  else fail 26 "verify rows differ (above)"; fi
fi

say "Done: every database check passed."
finish 0

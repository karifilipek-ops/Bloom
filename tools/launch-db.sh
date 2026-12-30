#!/usr/bin/env bash
# bodymath.io launch day, production database, in one command (launch runbook Phase 3, steps 3 to 10 and 13, plus S17).
#
#   bash tools/launch-db.sh --schema-only   (A) read only: preflight and the schema fixture; send the fixture to the session
#   bash tools/launch-db.sh --apply         (C) after the session has replayed the migrations on that fixture: the rest
#   bash tools/launch-db.sh                 (A) and (C) in one run, if the replay step (B) is skipped
#
# It asks for the PRODUCTION connection string ("Session pooler" URI from Supabase > Connect, password filled in) and
# hides what you paste. Nothing is echoed or logged. Everything it saves goes to ~/bodymath-launch-<date>/, outside the
# repo, except the normalised schema fixture tests/fixtures/prod-schema.sql (schema only, no data).
#
# Order (each step stops the run on any error; psql uses ON_ERROR_STOP):
#   1  preflight BEFORE (read only)                       -> preflight-before.txt
#   2  backups: schema of public, auth and storage, and the data of public (disaster recovery only, kept off the repo)
#   3  S17: read-only schema-only dump of public, normalised into tests/fixtures/prod-schema.sql
#   -- you type LAUNCH to go on; nothing has changed on production up to here --
#   4  the 'production' marker, before any migration
#   5  pg_cron and pg_net
#   6  migration repair of the four existing versions (only if the preflight lacks them)
#   7  supabase db push; versions equal the README manifest; habit_config mode off; Habits tables present
#   8  ops_cron_enable.sql: exactly habits-cleanup, ops-check, ops-retention (never scheduler_enable.sql: Track A)
#   9  verify_production.sql (saved) and its diff against the expected platform output
#   10 preflight AFTER; every public table that existed before still holds exactly as many rows
#   11 the weight date guard refuses a future weigh-in (in a transaction that rolls back)
# At the end it prints the L7 rows, ready to paste to the session.
#
# Guards: production only (refuses staging and any other project); the existing data is never changed; a failed
# migration file rolls back on its own (each runs in one transaction) and the site keeps running the old code until the
# launch PR is merged.
# Needs: psql and pg_dump 17 or newer, node, and the Supabase CLI (npx runs it when it isn't installed).
set -uo pipefail
MODE=all
case "${1:-}" in --schema-only) MODE=schema;; --apply) MODE=apply;; "") ;; *) echo "Unknown option ${1}. Use --schema-only, --apply or nothing."; exit 2;; esac

PROD_REF=ibuoklisbfeomrtjedui
STAGING_REF=ybhxqpeylfomfprdbkud
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 2
FIXTURE=tests/fixtures/prod-schema.sql
TEST_MODE="${LAUNCH_DB_TEST_MODE:-}"   # the session's local test on a stand-in Postgres (no Supabase ref, cron stand-in)
OUT="${LAUNCH_DB_OUT:-$HOME/bodymath-launch-$(date -u +%Y-%m-%d)}"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/bm-launch.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

# Results by check id. Plain variables (R_L7_2 for L7.2): the bash that comes with a Mac is 3.2 and has no "declare -A".
result() { printf -v "R_$(printf %s "$1" | tr -c 'A-Za-z0-9' _)" '%s' "$2"; }
result_of() { local v; v="R_$(printf %s "$1" | tr -c 'A-Za-z0-9' _)"; printf %s "${!v:-not run}"; }
pass() { result "$1" "PASS"; echo "  PASS  [$1] $2"; }
fail() { result "$1" "FAIL"; echo "  FAIL  [$1] $2"; finish 1; }
say() { echo; echo "== $*"; }
table() {
  echo
  echo "Launch database results ($(date -u '+%Y-%m-%d %H:%M') UTC, tools/launch-db.sh). Paste this whole block to the session."
  echo "| # | Check | Result |"
  echo "|---|---|---|"
  local rows=(
    "L7.2|Preflight BEFORE: read only, saved"
    "L7.1|Backups written outside the repo (schema of public/auth/storage, data of public), pg_dump headers present"
    "S17|Schema fixture written and normalised (0 CREATE SCHEMA public, 0 restrict lines, 0 COMMENT ON SCHEMA public)"
    "L7.6|Marker reads production before any migration"
    "L7.3|pg_cron, pg_net and Vault installed"
    "L7.4|Migration repair: the four existing versions recorded (or already there)"
    "L7.5|db push: versions equal the README manifest; habit_config mode off; Habits tables present"
    "L7.6b|cron.job lists exactly habits-cleanup, ops-check, ops-retention"
    "L7.7|verify_production.sql: every row ok, no diff from the expected platform output"
    "L7.7b|Preflight AFTER: every table that existed before holds the same number of rows"
    "L7.13|Weight date guard refuses a weigh-in dated after tomorrow (rolled back)"
  )
  for r in "${rows[@]}"; do echo "| ${r%%|*} | ${r#*|} | $(result_of "${r%%|*}") |"; done
  echo "Saved in: $OUT"
}
finish() { table; exit "$1"; }
need() { command -v "$1" >/dev/null 2>&1 || { echo "Missing: $1. $2"; exit 2; }; }

echo "bodymath launch: production database. Nothing you paste is shown."
if [ -z "${PROD_DB_URL:-}" ]; then printf 'Production connection string (Session pooler URI with the password), then Enter: '; IFS= read -rs PROD_DB_URL; echo; fi
export PROD_DB_URL
[ -n "$PROD_DB_URL" ] || { echo "No connection string given."; exit 2; }
case "$PROD_DB_URL" in *"$STAGING_REF"*) echo "REFUSED: that is the staging project. This script is for production only. Nothing changed."; exit 3;; esac
if [ -z "$TEST_MODE" ]; then case "$PROD_DB_URL" in *"$PROD_REF"*) ;; *) echo "REFUSED: that is not the production project ($PROD_REF). Nothing changed."; exit 3;; esac; fi

need psql "On a Mac: brew install libpq && brew link --force libpq"
need pg_dump "On a Mac: brew install libpq && brew link --force libpq"
need node "Install Node.js 20 or newer from nodejs.org"
PGV=$(pg_dump --version | sed -E 's/[^0-9]*([0-9]+).*/\1/')
if [ -z "$TEST_MODE" ] && [ "$PGV" -lt 17 ]; then echo "pg_dump $PGV is older than the server (17). On a Mac: brew upgrade libpq"; exit 2; fi
if command -v supabase >/dev/null 2>&1; then SB=(supabase); else need npx "Install Node.js 20 or newer from nodejs.org"; SB=(npx -y supabase@2); fi
mkdir -p "$OUT" && chmod 700 "$OUT" || { echo "Cannot create $OUT"; exit 2; }

P() { psql "$PROD_DB_URL" -X -q -v ON_ERROR_STOP=1 "$@"; }
P1() { psql "$PROD_DB_URL" -X -tA -v ON_ERROR_STOP=1 -c "$1"; }
mask() { sed -E 's#postgres(ql)?://[^ ]*#<url>#g'; }
preflight() { P -A -F '|' -f supabase/ops/preflight_production.sql; }

# ---- 1: preflight BEFORE ----
say "1: preflight before (read only)"
# An earlier run of --apply that stopped partway leaves production marked, with some of the new versions recorded. Then the
# schema rightly differs from the fixture, and this run carries on from there. Nothing saved earlier is overwritten.
fresh_name() { local f="$1"; [ -e "$f" ] && f="${f%.*}-$(date -u +%H%M%S).${f##*.}"; printf %s "$f"; }
resuming() {
  [ "$(P1 "select name from bm_private.environment" 2>/dev/null)" = production ] || return 1
  local got want v new=0
  got=$(P1 "select string_agg(version, ' ' order by version) from supabase_migrations.schema_migrations" 2>/dev/null) || return 1
  want=" $(sed -nE 's/^\| ([0-9]{14}) \|.*/\1/p' supabase/migrations/README.md | tr '\n' ' ') "
  for v in $got; do case "$want" in *" $v "*) ;; *) return 1;; esac; [ "$v" -gt 20261204000000 ] && new=$((new+1)); done
  [ "$new" -gt 0 ]
}
RESUME=""; if [ "$MODE" = apply ] && resuming; then RESUME=1; echo "An earlier run stopped partway. This one carries on from there."; fi
PRE="$OUT/preflight-before.txt"; [ "$MODE" = apply ] && PRE=$(fresh_name "$OUT/preflight-before-apply.txt")
preflight > "$PRE" || fail L7.2 "preflight failed"
grep -qx 'preflight|transaction_read_only|on' "$PRE" && pass L7.2 "read only, saved to $(basename "$PRE")" || fail L7.2 "preflight was not read only"
if grep -qx 'environment marker|bm_private.environment|staging' "$PRE"; then echo "REFUSED: this database is marked staging."; fail L7.2 "marked staging"; fi

# ---- 3: S17 fixture (schema only, public only). --schema-only writes it; --apply refuses unless production still matches it ----
say "3: schema fixture"
PGOPTIONS="-c default_transaction_read_only=on" pg_dump --schema-only --no-owner --schema=public -f "$TMP/raw.sql" "$PROD_DB_URL" || fail S17 "schema dump failed"
if [ "$MODE" = apply ]; then
  [ -f "$FIXTURE" ] || fail S17 "no $FIXTURE: run --schema-only first"
  node tools/normalize-prod-schema.mjs "$TMP/raw.sql" "$TMP/now.sql" >/dev/null || fail S17 "the normaliser refused the dump"
  h1=$(shasum -a 256 "$FIXTURE" 2>/dev/null || sha256sum "$FIXTURE"); h2=$(shasum -a 256 "$TMP/now.sql" 2>/dev/null || sha256sum "$TMP/now.sql")
  if [ -n "$RESUME" ]; then pass S17 "carrying on after an earlier run (that run checked the schema before it changed anything)"
  else [ "${h1%% *}" = "${h2%% *}" ] && pass S17 "production's schema still matches the replayed fixture (sha256 ${h1:0:12})" || fail S17 "production's schema changed since --schema-only: run --schema-only again and send the new file. Nothing changed."; fi
else
  node tools/normalize-prod-schema.mjs "$TMP/raw.sql" "$FIXTURE" || fail S17 "the normaliser refused the dump"
  c1=$(grep -c '^CREATE SCHEMA public;' "$FIXTURE"); c2=$(grep -cE '^\\(un)?restrict' "$FIXTURE"); c3=$(grep -c 'COMMENT ON SCHEMA public' "$FIXTURE")
  [ "$c1$c2$c3" = "000" ] && pass S17 "tests/fixtures/prod-schema.sql written (sha256 $( (shasum -a 256 "$FIXTURE" 2>/dev/null || sha256sum "$FIXTURE") | cut -c1-12))" || fail S17 "fixture checks: $c1 $c2 $c3"
fi
if [ "$MODE" = schema ]; then say "Read-only part done. Nothing changed. Send tests/fixtures/prod-schema.sql and this table to the session, and wait for its OK before running --apply."; finish 0; fi

# ---- 2: backups (disaster recovery only) ----
say "2: backups (kept in $OUT, never in the repo)"
D=$(date -u +%Y-%m-%d); { [ -e "$OUT/prod-schema-$D.sql" ] || [ -e "$OUT/prod-data-$D.sql" ]; } && D="$D-$(date -u +%H%M%S)"
PGOPTIONS="-c default_transaction_read_only=on" pg_dump --schema-only --no-owner --schema=public --schema=auth --schema=storage -f "$OUT/prod-schema-$D.sql" "$PROD_DB_URL" 2>"$TMP/b1.err" || { mask < "$TMP/b1.err" | tail -3; fail L7.1 "schema backup failed"; }
PGOPTIONS="-c default_transaction_read_only=on" pg_dump --data-only --no-owner --schema=public -f "$OUT/prod-data-$D.sql" "$PROD_DB_URL" 2>"$TMP/b2.err" || { mask < "$TMP/b2.err" | tail -3; fail L7.1 "data backup failed"; }
chmod 600 "$OUT"/prod-*.sql
head -n 5 "$OUT/prod-schema-$D.sql" | grep -q 'PostgreSQL database dump' && head -n 5 "$OUT/prod-data-$D.sql" | grep -q 'PostgreSQL database dump' \
  && pass L7.1 "prod-schema-$D.sql $(wc -c < "$OUT/prod-schema-$D.sql" | tr -d ' ') bytes, prod-data-$D.sql $(wc -c < "$OUT/prod-data-$D.sql" | tr -d ' ') bytes" || fail L7.1 "a backup has no pg_dump header"

# ---- the one confirmation: everything above only read ----
say "Nothing on production has changed yet. The next steps add the new tables and functions (existing data is kept)."
if [ -z "$TEST_MODE" ]; then printf 'Type LAUNCH and press Enter to go on (anything else stops here): '; IFS= read -r ok; [ "$ok" = "LAUNCH" ] || { echo "Stopped. Nothing changed."; finish 0; }; fi

# at LAUNCH time, check once more that production's schema is still the one the session replayed
if [ "$MODE" = apply ] && [ -z "$RESUME" ]; then
  PGOPTIONS="-c default_transaction_read_only=on" pg_dump --schema-only --no-owner --schema=public -f "$TMP/raw2.sql" "$PROD_DB_URL" || fail S17 "schema dump failed"
  node tools/normalize-prod-schema.mjs "$TMP/raw2.sql" "$TMP/now2.sql" >/dev/null || fail S17 "the normaliser refused the dump"
  h1=$(shasum -a 256 "$FIXTURE" 2>/dev/null || sha256sum "$FIXTURE"); h3=$(shasum -a 256 "$TMP/now2.sql" 2>/dev/null || sha256sum "$TMP/now2.sql")
  [ "${h1%% *}" = "${h3%% *}" ] || fail S17 "production's schema changed while waiting at LAUNCH: run --schema-only again. Nothing changed."
fi

# ---- 4: marker ----
say "4: production marker"
P -c "create schema if not exists bm_private; revoke all on schema bm_private from public, anon, authenticated; create table if not exists bm_private.environment(id boolean primary key default true check (id), name text not null check (name in ('production','staging'))); revoke all on table bm_private.environment from public, anon, authenticated; insert into bm_private.environment values (true,'production') on conflict (id) do nothing;" >/dev/null || fail L7.6 "marker SQL failed"
[ "$(P1 "select name from bm_private.environment")" = "production" ] && pass L7.6 "marker reads production" || fail L7.6 "marker does not read production"

# ---- 5: extensions ----
say "5: pg_cron and pg_net"
if [ -n "$TEST_MODE" ]; then P -f tests/lib/cron-stub.sql >/dev/null || fail L7.3 "cron stand-in failed"; pass L7.3 "local: cron stand-in"
else
  P -c "create extension if not exists pg_cron; create extension if not exists pg_net with schema extensions;" >/dev/null || fail L7.3 "enable pg_cron and pg_net under Database > Extensions, then run this again"
  n=$(P1 "select count(*) from pg_extension where extname in ('pg_cron','pg_net','supabase_vault')")
  [ "$n" = "3" ] && pass L7.3 "pg_cron, pg_net, supabase_vault" || fail L7.3 "only $n of pg_cron, pg_net, supabase_vault installed"
fi

# ---- 6: migration repair, only if needed ----
say "6: migration history"
OLD="20261202000000 20261203000000 20261203120000 20261204000000"
have=$(P1 "select coalesce((select string_agg(version, ' ' order by version) from supabase_migrations.schema_migrations where version in ('20261202000000','20261203000000','20261203120000','20261204000000')), '')" 2>/dev/null || echo "")
if [ "$have" = "$OLD" ]; then pass L7.4 "the four existing versions were already recorded (repair not needed)"
else
  # shellcheck disable=SC2086
  "${SB[@]}" migration repair --db-url "$PROD_DB_URL" --status applied $OLD --yes >"$TMP/repair.log" 2>&1 || { mask < "$TMP/repair.log" | tail -5; fail L7.4 "supabase migration repair failed"; }
  have=$(P1 "select string_agg(version, ' ' order by version) from supabase_migrations.schema_migrations where version in ('20261202000000','20261203000000','20261203120000','20261204000000')")
  [ "$have" = "$OLD" ] && pass L7.4 "the four existing versions recorded" || fail L7.4 "versions after repair: $have"
fi

# ---- 7: db push ----
say "7: supabase db push"
"${SB[@]}" db push --db-url "$PROD_DB_URL" --yes >"$TMP/push.log" 2>&1 || { mask < "$TMP/push.log" | tail -8; fail L7.5 "supabase db push failed (the failing file rolled back; nothing after it ran)"; }
mask < "$TMP/push.log" > "$OUT/db-push.log"
want=$(sed -nE 's/^\| ([0-9]{14}) \|.*/\1/p' supabase/migrations/README.md | sort | tr '\n' ' ' | sed 's/ $//')
have=$(P1 "select string_agg(version, ' ' order by version) from supabase_migrations.schema_migrations")
mode=$(P1 "select mode from habit_config"); ht=$(P1 "select count(*) from pg_tables where schemaname = 'public' and tablename like 'habit%'")
[ "$have" = "$want" ] && [ "$mode" = "off" ] && [ "$ht" -ge 12 ] && pass L7.5 "$(echo "$want" | wc -w | tr -d ' ') versions = manifest, habit_config off, $ht Habits tables" || fail L7.5 "versions, mode ('$mode') or Habits tables ($ht) not as expected"

# ---- 8: ops cron jobs ----
say "8: ops cron jobs"
P -f supabase/ops/ops_cron_enable.sql >/dev/null || fail L7.6b "ops_cron_enable.sql failed"
jobs=$(P1 "select string_agg(jobname, ',' order by jobname) from cron.job")
[ "$jobs" = "habits-cleanup,ops-check,ops-retention" ] && pass L7.6b "cron.job: $jobs" || fail L7.6b "cron.job: $jobs"

# ---- 9: verify ----
say "9: verify_production.sql"
P -f supabase/ops/verify_production.sql > "$OUT/verify-production.txt" || fail L7.7 "verify_production.sql failed"
P -A -t -F '|' -f supabase/ops/verify_production.sql | cut -d'|' -f1-3 > "$TMP/verify.txt" || fail L7.7 "verify_production.sql failed"
if diff "$TMP/verify.txt" supabase/ops/verify_production.platform.expected > "$TMP/verify.diff"; then pass L7.7 "every row ok, no diff"
else
  cat "$TMP/verify.diff"
  if [ -n "$TEST_MODE" ] && ! grep -E '^<' "$TMP/verify.diff" | grep -vqE '^< (extension: (pg_cron|pg_net|vault)|storage: )'; then result L7.7 "PASS (local: extension/storage rows n/a)"; echo "  PASS  [L7.7] local: only extension/storage rows differ"
  else fail L7.7 "verify rows differ (above)"; fi
fi

# ---- 10: preflight AFTER, no row lost ----
say "10: preflight after"
preflight > "$OUT/preflight-after.txt" || fail L7.7b "preflight after failed"
lost=""
while IFS= read -r line; do grep -qxF "$line" "$OUT/preflight-after.txt" || lost="$lost ${line#public table rows|}"; done < <(grep '^public table rows|[a-z_0-9]*|' "$PRE")
[ -z "$lost" ] && pass L7.7b "every table from before holds the same row count ($(grep -c '^public table rows|[a-z_0-9]*|' "$PRE") tables)" || fail L7.7b "row counts changed:$lost"

# ---- 11: weight date guard ----
say "11: weight date guard"
out=$(P -c "begin; insert into public.weight_log (user_id, logged_on, weight, unit) select id, current_date + 2, 80, 'kg' from auth.users limit 1; rollback;" 2>&1)
if printf '%s' "$out" | grep -q 'weigh-in date is in the future'; then pass L7.13 "refused: weigh-in date is in the future"
elif [ "$(P1 "select count(*) from auth.users")" = "0" ]; then result L7.13 "n/a (no account yet)"; echo "  n/a   [L7.13] no account exists to test with"
else printf '%s\n' "$out" | mask | tail -2; fail L7.13 "the future weigh-in was not refused with the expected message"; fi

say "Done: the production database is ready for the launch PR."
finish 0

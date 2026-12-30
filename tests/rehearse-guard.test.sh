#!/usr/bin/env bash
# tools/rehearse.sh and tools/launch-db.sh must refuse wrong targets before touching any tool or database.
# tools/rehearse.sh must refuse production and staging as the rehearsal target before it touches any tool or database,
# and refuse staging (or anything not production) as the schema-copy source. No database is needed.
cd "$(dirname "$0")/.." || exit 1
pass=0; fail=0
check() { local want="$1" label="$2"; shift 2; local script=tools/rehearse.sh; case "$label" in launch-db:*) script=tools/launch-db.sh;; esac; out=$(env -i PATH="$PATH" HOME="$HOME" "$@" bash "$script" </dev/null 2>&1); code=$?
  if [ "$code" = "$want" ] && ! printf '%s' "$out" | grep -q 'secretpw'; then pass=$((pass+1)); echo "  ok   $label"; else fail=$((fail+1)); echo "  FAIL $label (exit $code)"; printf '%s\n' "$out" | tail -3; fi; }
P=ibuoklisbfeomrtjedui; S=ybhxqpeylfomfprdbkud
check 3 "target = production (pooler URI) refused" REHEARSAL_DB_URL="postgresql://postgres.$P:secretpw@aws-0-us-east-2.pooler.supabase.com:5432/postgres"
check 3 "target = production (direct URI) refused" REHEARSAL_DB_URL="postgresql://postgres:secretpw@db.$P.supabase.co:5432/postgres"
check 3 "target = staging refused" REHEARSAL_DB_URL="postgresql://postgres.$S:secretpw@aws-0-us-east-1.pooler.supabase.com:5432/postgres"
check 3 "target without a Supabase ref refused" REHEARSAL_DB_URL="postgresql://postgres:secretpw@localhost:5432/postgres"
check 2 "empty target refused" REHEARSAL_DB_URL=""
check 3 "launch-db: staging refused" PROD_DB_URL="postgresql://postgres.$S:secretpw@aws-0-us-east-1.pooler.supabase.com:5432/postgres"
check 3 "launch-db: a project that is not production refused" PROD_DB_URL="postgresql://postgres.abcdefghijklmnopqrst:secretpw@aws-0-us-east-2.pooler.supabase.com:5432/postgres"
check 2 "launch-db: empty connection string refused" PROD_DB_URL=""
# Tony runs these with the bash that comes with a Mac (3.2): nothing newer may slip in
new=$(grep -nE '^[^#]*(mapfile|readarray|(declare|local) -[A-Za-z]*[Ang]|\$\{[A-Za-z_]+(,|\^)|&>>|coproc)' tools/launch-db.sh tools/rehearse.sh)
if [ -z "$new" ]; then pass=$((pass+1)); echo "  ok   both scripts run on a Mac's own bash 3.2"; else fail=$((fail+1)); echo "  FAIL needs a newer bash than a Mac has: $new"; fi
echo "$pass passed, $fail failed"
[ "$fail" = 0 ]

#!/usr/bin/env bash
# Hostinger: the one way a database change reaches Eternity's live database. A migration file (supabase/migrations/NNNN_*.sql)
# is applied to the SANDBOX first, the SQL self-tests are run there and compared with the last full run (a test that passed
# before and fails now stops it), and only then is it applied to live and written in the ledger (app.migration_ledger: file
# name, content hash, when, how long). The same file is never applied twice; a changed file under an applied name is refused.
#
#   migrate.sh <file.sql> [--tests test-a.sql,test-b.sql]   the whole suite, and these named tests must pass
#   migrate.sh <file.sql> --sandbox-only                    try it on the sandbox, stop there
#   migrate.sh <file.sql> ... --as-admin                    run it as supabase_admin (only for what postgres may not do)
#   migrate.sh <file.sql> --tests ... --quick               only the named tests on the sandbox, not the whole suite (the owner's
#                                                           fast path; the ledger says so, and the whole suite runs afterwards)
#   migrate.sh --baseline <folder>                          record every file in <folder> as applied before the ledger existed
#   migrate.sh --list                                       the ledger, newest first
#
# Files with their own begin/commit run as written; files without run in one transaction (-1). A file that must run outside a
# transaction (create index concurrently) says so on a line "-- migrate: no-transaction".
# Locks: live statements wait at most 5 s for a lock (lock_timeout), so a change never queues behind a long query while the
# apps queue behind it; it fails instead, and can be run again.
set -euo pipefail
S=/srv/eternity
TESTS=$S/data/tests/scripts
LIVE=eternity-db SBX=eternity-sbx-db
psql_on() { local c=$1; shift; docker exec -i "$c" psql -U supabase_admin -d postgres -X -v ON_ERROR_STOP=1 "$@"; }
# Migrations run as postgres, as they did on the cloud (its Management API is postgres, not a superuser): objects get the same
# owner as everything before them, and the apps' event triggers (audit trail, write guards), which Supabase skips for
# superusers, act on new tables. --as-admin (rare: something only a superuser may do) runs as supabase_admin instead.
MIG_USER=postgres
apply_on() { local c=$1; shift; docker exec -i "$c" psql -U "$MIG_USER" -d postgres -X -v ON_ERROR_STOP=1 "$@"; }
ledger_sql="set client_min_messages = warning;
create table if not exists app.migration_ledger (
  name text primary key, sha256 text not null, applied_at timestamptz not null default now(), by text not null,
  ms integer, note text);
revoke all on app.migration_ledger from public, anon, authenticated;"
for c in $LIVE; do echo "$ledger_sql" | psql_on $c -q; done

case "${1:-}" in
  --list) psql_on $LIVE -c "select name, left(sha256, 12) sha, applied_at, by, ms, note from app.migration_ledger order by applied_at desc, name desc limit ${2:-30}"; exit 0 ;;
  --baseline)
    dir="${2:?folder}"
    for f in "$dir"/*.sql; do
      h=$(sha256sum "$f" | cut -d' ' -f1); b=$(basename "$f")
      echo "insert into app.migration_ledger (name, sha256, applied_at, by, note) values ('$b', '$h', '2026-12-06 04:13+05:30', 'baseline',
        'applied before the ledger existed (on the Supabase cloud, carried over in the move)') on conflict (name) do nothing;"
    done | psql_on $LIVE -q
    echo "baseline: $(psql_on $LIVE -At -c "select count(*) from app.migration_ledger where by = 'baseline'") files recorded as applied before the ledger"; exit 0 ;;
  ""|-*) sed -n '2,18p' "$0"; exit 1 ;;
esac

f="$1"; shift; b=$(basename "$f"); h=$(sha256sum "$f" | cut -d' ' -f1)
tests=""; sbx_only=0; quick=0
while [ $# -gt 0 ]; do case "$1" in --tests) tests="$2"; shift 2 ;; --sandbox-only) sbx_only=1; shift ;; --as-admin) MIG_USER=supabase_admin; shift ;; --quick) quick=1; shift ;; *) echo "unknown: $1"; exit 1 ;; esac; done
[[ "$b" =~ ^[0-9]{4}[a-z]?_[a-z0-9_]+\.sql$ ]] || { echo "name must look like NNNN_words.sql: $b"; exit 1; }
have=$(psql_on $LIVE -At -c "select sha256 from app.migration_ledger where name = '$b'")
if [ -n "$have" ]; then
  [ "$have" = "$h" ] && { echo "$b: already applied to live (same content)"; exit 0; }
  echo "$b: a DIFFERENT file with this name was applied to live ($have): write a new migration instead"; exit 1
fi
# Two branches once used the same numbers (0812-0815 on main and on eternity-core): a number already in the ledger under
# another name is refused, so the order of changes stays unambiguous.
same=$(psql_on $LIVE -At -c "select string_agg(name, ', ') from app.migration_ledger where split_part(name, '_', 1) = '${b%%_*}'")
[ -n "$same" ] && { echo "$b: number ${b%%_*} is already used by $same: take the next free number (./migrate.sh --list)"; exit 1; }
mode=(-1); grep -qiE '^\s*begin\s*;' "$f" && mode=(); grep -q -- '-- migrate: no-transaction' "$f" && mode=()

# One sandbox user at a time (sandbox.sh refresh and its fixtures take the same lock).
exec 9> "$S/data/.sandbox.lock"; flock -w 7200 9 || { echo "the sandbox is busy (lock held for 2 h)"; exit 1; }
echo "== sandbox"
[ "$(docker inspect -f '{{.State.Running}}' $SBX 2>/dev/null)" = true ] || "$S/sandbox/sandbox.sh" start >/dev/null
t=$(date +%s%3N)
apply_on $SBX -q "${mode[@]}" < "$f" > /dev/null
echo "applied to the sandbox in $(( $(date +%s%3N) - t )) ms"
# A change that schedules a job switches it on: the sandbox never runs jobs (nothing there may reach anyone or anything).
on=$(psql_on $SBX -At -c "select count(*) from cron.job where active")
[ "$on" = 0 ] || { psql_on $SBX -qAt -c "select cron.alter_job(jobid, active := false) from cron.job where active" > /dev/null; echo "switched off $on scheduled job(s) on the sandbox"; }
base="$TESTS/results.tsv"
if [ $quick = 1 ]; then
  [ -n "$tests" ] || { echo "--quick needs --tests (the change's own tests)"; exit 1; }
  for t in ${tests//,/ }; do
    DB=$SBX "$S/sandbox/run-tests.py" "$TESTS" --only "$t" --out "$S/data/tests/quick-$t.tsv" > /dev/null \
      || { echo "STOPPED: the named test $t did not pass:"; cat "$S/data/tests/quick-$t.tsv" 2>/dev/null; exit 1; }
    echo "passed: $t"
  done
  echo "quick: the whole suite was not run for $b"
else
# The whole suite always runs (a change reaches live only after it); --tests names tests that must pass as well, usually the
# change's own new test, which the last full run does not have yet.
[ -s "$base" ] || { echo "no full self-test run to compare with ($base): run sandbox/run-tests.py on the sandbox first"; exit 1; }
DB=$SBX "$S/sandbox/run-tests.py" "$TESTS" --out "$S/data/tests/last-$b.tsv" > "$S/data/tests/last-$b.log" || true
tail -1 "$S/data/tests/last-$b.log"
for t in ${tests//,/ }; do
  grep -qP "^\Q$t\E\tPASS\t" "$S/data/tests/last-$b.tsv" || { echo "STOPPED: the named test $t did not pass:"; grep -F "$t" "$S/data/tests/last-$b.tsv" || echo "  (not found in $TESTS)"; exit 1; }
done
broke=$(join -t $'\t' <(sort "$base" | cut -f1,2) <(sort "$S/data/tests/last-$b.tsv" | cut -f1,2) | awk -F'\t' '$2=="PASS" && $3!="PASS" {print $1}')
# A test that newly fails is run once more on its own: passing then, it is flaky (named, not blocking); failing again, it
# stops the change.
if [ -n "$broke" ]; then
  still=""
  for t in $broke; do
    if DB=$SBX "$S/sandbox/run-tests.py" "$TESTS" --only "$t" --out "$S/data/tests/retry-$t.tsv" > /dev/null; then echo "flaky (passed on a second run): $t"
    else still="$still $t"; fi
  done
  if [ -n "$still" ]; then echo "STOPPED: tests that passed before and fail now (twice):$still"; exit 1; fi
fi
echo "no test that passed before fails now"
fi
[ $sbx_only = 1 ] && { echo "sandbox only: live untouched"; exit 0; }

echo "== live"
# The hourly backup (pg_dump, at :20) holds a lock on every table it reads; a change that needs a table lock would time out
# behind it, so wait for it to finish (at most 30 minutes).
for i in $(seq 1 180); do
  [ "$(psql_on $LIVE -qAt -c "select count(*) from pg_stat_activity where application_name like 'pg_dump%'")" = 0 ] && break
  [ $i = 1 ] && echo "a backup is running: waiting for it"
  sleep 10
done
t=$(date +%s%3N)
{ echo "set lock_timeout = '5s';"; cat "$f"; } | apply_on $LIVE -q "${mode[@]}" > /dev/null
ms=$(( $(date +%s%3N) - t ))
# create index concurrently that hits the lock timeout leaves an invalid index behind, and "if not exists" would then skip it on
# a re-run: refuse to record such a change.
bad=$(psql_on $LIVE -qAt -c "select string_agg(indexrelid::regclass::text, ', ') from pg_index where not indisvalid or not indisready")
if [ -n "$bad" ]; then echo "STOPPED: invalid indexes on live after $b (drop them and run again): $bad"; exit 1; fi
note=null; [ $quick = 1 ] && note="'quick: own tests only ($tests); whole suite to run after'"
psql_on $LIVE -q -c "insert into app.migration_ledger (name, sha256, by, ms, note) values ('$b', '$h', '${MIGRATE_BY:-$(logname 2>/dev/null || echo root)}', $ms, $note)"
echo "$b applied to live in $ms ms and recorded"
# The file as applied, kept: sandbox/fixtures.sh replays every change since 8 Dec on the self-tests' sample data.
mkdir -p "$S/data/migrations/applied"; cp "$f" "$S/data/migrations/applied/$b"
# Tests that pass now join the comparison baseline (a test the change fixed is guarded from here on); the previous baseline
# is kept beside it.
if [ $quick = 0 ] && [ -s "$S/data/tests/last-$b.tsv" ]; then
  cp "$base" "$base.before-$b"
  awk -F'\t' -v OFS='\t' 'NR == FNR { if ($2 == "PASS") pass[$1] = $0; next }
       ($1 in pass) { print pass[$1]; delete pass[$1]; next } { print } END { for (k in pass) print pass[k] }' \
    "$S/data/tests/last-$b.tsv" "$base.before-$b" > "$base.new" && mv "$base.new" "$base"
  echo "baseline: $(grep -c $'\tPASS\t' "$base") tests pass"
fi

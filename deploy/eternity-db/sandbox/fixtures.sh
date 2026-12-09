#!/usr/bin/env bash
# Hostinger: the self-tests' sample data, for the SANDBOX only. The demo institutions, organisations and logins the SQL
# self-tests were written against (demo, snm, greenfield, lakeview, meridian, riverside, st-aldric, westbridge-*, srm*) were
# removed from live on 8 Dec 2026 (once/2026-12-07-remove-demo-data.sql); the sandbox, rebuilt from live's backups, has none
# either. The last backup taken before that removal (hourly/eternity-20261208-1130, kept here in data/fixtures/ because R2
# keeps hourly ones for 2 days only) is the fixtures' source.
#
#   fixtures.sh build    sandbox <- that backup, then every migration live's ledger has and it lacks (data/migrations/applied/,
#                        each checked against the ledger's hash), then its rows dumped as data/fixtures/fixtures.sql.zst.
#                        Leaves the sandbox holding the old copy: sandbox.sh refresh afterwards (refresh does all this itself).
#   fixtures.sh load     adds the fixture's rows to the sandbox, on top of live's copy: a row whose key (or any unique value) is
#                        already there is left as it is; sequences are moved past the added rows.
#   fixtures.sh current  exit 0 when the fixture was built with every migration in live's ledger (else refresh rebuilds it).
#
# Never live: every command refuses any container other than eternity-sbx-db of the Docker project eternity-sandbox.
set -euo pipefail
S=/srv/eternity
F=$S/data/fixtures
SRC="$F/eternity-20261208-1130.tar.zst.enc"
OUT="$F/fixtures.sql.zst"
META="$F/fixtures.migrations"   # the ledger names whose changes the fixture's tables carry
APPLIED=$S/data/migrations/applied
SBX=eternity-sbx-db LIVE=eternity-db

guard() {
  [ "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' $SBX 2>/dev/null)" = eternity-sandbox ] \
    || { echo "refusing: $SBX is not the sandbox's container"; exit 1; }
  [ "$(docker inspect -f '{{.State.Running}}' $SBX 2>/dev/null)" = true ] || { echo "the sandbox is not running"; exit 1; }
}
sbx() { guard; docker exec -i $SBX psql -U supabase_admin -d postgres -X "$@"; }
# Live is only ever read here: its ledger says which migrations exist.
live_ledger() { docker exec $LIVE psql -U supabase_admin -d postgres -XAt -F ' ' -c "select name, sha256 from app.migration_ledger order by applied_at, name"; }
lock() {
  [ -n "${SANDBOX_LOCKED:-}" ] && return 0
  exec 9> "$S/data/.sandbox.lock"; flock -w 7200 9 || { echo "the sandbox is busy (lock held for 2 h)"; exit 1; }
  export SANDBOX_LOCKED=1
}

case "${1:-}" in
  current)
    [ -s "$OUT" ] && [ -s "$META" ] || exit 1
    missing=$(live_ledger | cut -d' ' -f1 | sort | comm -23 - <(sort "$META"))
    [ -z "$missing" ] || { echo "fixture predates: $(echo $missing)"; exit 1; }
    exit 0 ;;

  build)
    lock
    [ -s "$SRC" ] || { echo "missing $SRC"; exit 1; }
    NO_FIXTURES=1 "$S/sandbox/sandbox.sh" refresh "$SRC"
    guard
    had=$(sbx -At -c "select name from app.migration_ledger" | sort)
    n=0
    while read -r name sha; do
      grep -qxF "$name" <<< "$had" && continue
      f="$APPLIED/$name"
      [ -f "$f" ] || { echo "STOPPED: $f is missing (migrate.sh keeps a copy of every file it applies)"; exit 1; }
      [ "$(sha256sum "$f" | cut -d' ' -f1)" = "$sha" ] || { echo "STOPPED: $f differs from what live's ledger recorded"; exit 1; }
      mode=(-1); grep -qiE '^\s*begin\s*;' "$f" && mode=(); grep -q -- '-- migrate: no-transaction' "$f" && mode=()
      # As migrate.sh: as postgres; the rare change that needed --as-admin is retried as supabase_admin.
      if ! docker exec -i $SBX psql -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 "${mode[@]}" < "$f" > /dev/null 2> "$F/.replay.err"; then
        docker exec -i $SBX psql -U supabase_admin -d postgres -X -q -v ON_ERROR_STOP=1 "${mode[@]}" < "$f" > /dev/null 2>> "$F/.replay.err" \
          || { echo "STOPPED: $name does not apply to the old copy:"; grep ERROR "$F/.replay.err" | head -3; exit 1; }
      fi
      n=$((n + 1))
    done < <(live_ledger)
    rm -f "$F/.replay.err"
    sbx -qAt -c "select cron.alter_job(jobid, active := false) from cron.job where active" > /dev/null
    echo "fixture source: the 8 Dec 11:30 copy with $n later migration(s) replayed"
    # Every row of the 15 schemas and of auth (not its sign-in sessions, tokens and logs), as inserts that skip a row already
    # present; no sequence positions (load.sh moves them past the rows instead).
    schemas=(); for s in acad alum app audit comms core desk exam fees fin hr ops plc public talk auth; do schemas+=(--schema="$s"); done
    guard
    docker exec $SBX pg_dump -U supabase_admin -d postgres --data-only --column-inserts --rows-per-insert=200 --on-conflict-do-nothing \
      "${schemas[@]}" --exclude-table=auth.schema_migrations --exclude-table=auth.sessions --exclude-table=auth.refresh_tokens \
      --exclude-table=auth.audit_log_entries --exclude-table=auth.flow_state --exclude-table=auth.one_time_tokens \
      --exclude-table=auth.mfa_challenges --exclude-table=auth.mfa_amr_claims --exclude-table=app.migration_ledger \
      | grep -v '^SELECT pg_catalog.setval(' | zstd -q -10 > "$OUT.new"
    ( umask 077; live_ledger | cut -d' ' -f1 > "$META.new" )
    mv "$OUT.new" "$OUT"; mv "$META.new" "$META"; chmod 600 "$OUT" "$META"
    echo "fixture built: $(du -h "$OUT" | cut -f1) ($(zstd -dc "$OUT" | grep -c '^INSERT INTO') inserts); the sandbox now holds the OLD copy: run sandbox.sh refresh"
    exit 0 ;;

  load)
    lock; guard
    [ -s "$OUT" ] || { echo "no fixture yet: fixtures.sh build"; exit 1; }
    "$0" current > /dev/null || echo "note: the fixture is older than live's newest migrations (tables they changed may not take it)"
    t0=$(date +%s)
    # Replica mode: no triggers (audit, bells, outbox) and no foreign-key checks while rows go in, in any order. A statement that
    # fails (a table changed since the fixture was built) is reported and the rest still load.
    errs=$( { echo "set session_replication_role = replica; set statement_timeout = 0; set client_min_messages = warning;"
              zstd -dc "$OUT"
              cat <<'SQL'
do $$
declare r record; m bigint;
begin
  for r in select s.oid::regclass as seq, d.refobjid::regclass as tbl, a.attname as col
           from pg_class s join pg_depend d on d.classid = 'pg_class'::regclass and d.objid = s.oid
             and d.refclassid = 'pg_class'::regclass and d.deptype in ('a', 'i')
           join pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid
           join pg_namespace n on n.oid = s.relnamespace
           where s.relkind = 'S' and n.nspname in ('acad','alum','app','audit','comms','core','desk','exam','fees','fin','hr','ops','plc','public','talk','auth')
  loop
    execute format('select max(%I)::bigint from %s', r.col, r.tbl) into m;
    if m is not null and m > coalesce(pg_sequence_last_value(r.seq), 0) then perform setval(r.seq, m); end if;
  end loop;
end $$;
set session_replication_role = origin;
SQL
            } | docker exec -i $SBX psql -U supabase_admin -d postgres -X -q -o /dev/null 2>&1 | grep 'ERROR:' || true)
    ne=$(printf '%s' "$errs" | grep -c 'ERROR:' || true)
    sbx -At -c "select 'fixtures loaded in $(( $(date +%s) - t0 )) s: ' || count(*) || ' institutions (' || string_agg(slug, ', ' order by id) || '), '
                || (select count(*) from auth.users) || ' logins; $ne statement(s) failed' from public.school"
    [ "$ne" = 0 ] || { echo "$errs" | head -5; echo "(rebuild: fixtures.sh build, then sandbox.sh refresh)"; }
    exit 0 ;;
  *) sed -n '2,16p' "$0"; exit 1 ;;
esac

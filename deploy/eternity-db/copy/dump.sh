#!/usr/bin/env bash
# Hostinger: copies Eternity's cloud database (project uiakimzaixtfcklqlwqz) into a folder, for load.sh. Read-only on the cloud
# (it signs in as eternity_copy: pg_read_all_data and bypassrls, nothing else; made 2026-12-06 for the move, dropped after it).
#
#   dump.sh /srv/eternity/move/copy/<name>
#   SOURCE=local dump.sh <folder>     the same copy of OUR database (backups; load.sh restores it into a fresh one)
#
# Everything is taken from ONE snapshot of the cloud database, so the copy and the cloud's fingerprint describe the same instant
# even while people use the apps: after load.sh, ours must give the very same fingerprint.
#
#   schema.sql          every table, function, policy, grant and trigger of the 15 schemas (acad alum app audit comms core desk
#                       exam fees fin hr ops plc public talk);
#   auth-triggers.sql   the apps' 13 triggers on auth.users, auth.identities and auth.mfa_factors (in the auth schema, so not above);
#   event-triggers.sql  the apps' 5 event triggers (alum/desk/fin/plc autoattach, desk autocover): pg_dump leaves them out when it
#                       copies chosen schemas; made after the load so they never fire during it;
#   data.sql            every row of the 15 schemas and of auth, but not auth.schema_migrations (the sign-in service's own record
#                       of its set-up: identical already, 85 steps), plus storage.buckets (2 empty buckets);
#   cron.sql            the scheduled jobs, made again with cron.schedule; cron-active.sql their on/off as on the cloud;
#   publication.sql     the tables whose changes are sent live (Realtime);
#   fingerprint.cloud.txt   fingerprint.sql on the cloud, in the same snapshot.
# Not copied here: vault (its values are encrypted with the cloud's own key: vault.sh re-creates them decrypted, from the laptop),
# pg_net's queue and pg_cron's run history (passing), Realtime's own tables (it rebuilds them), storage files (there are none).
set -euo pipefail
OUT="${1:?usage: dump.sh <folder>}"
HERE="$(cd "$(dirname "$0")" && pwd)"
IMAGE=supabase/postgres:17.6.1.178
if [ "${SOURCE:-cloud}" = local ]; then
  CLOUD_DB_PASSWORD=$(grep '^POSTGRES_PASSWORD=' /srv/eternity/.env | cut -d= -f2- | tr -d "'")
  CLOUD="host=db port=5432 dbname=postgres user=supabase_admin sslmode=disable"
  NETOPT="--network eternity_inside"
else
  set -a; . /srv/eternity/secrets/cloud-copy.env; set +a
  # The cloud's own address (IPv6; this machine has it): whole sessions, as pg_dump and the snapshot need.
  CLOUD="host=db.uiakimzaixtfcklqlwqz.supabase.co port=5432 dbname=postgres user=eternity_copy sslmode=require"
  NETOPT="--network host"
fi
: "${CLOUD_DB_PASSWORD:?no database password}"
mkdir -p "$OUT"
chmod 700 "$OUT"
OUT="$(cd "$OUT" && pwd)"
cp "$HERE/fingerprint.sql" "$OUT/.fingerprint.sql"
SCHEMAS=(acad alum app audit comms core desk exam fees fin hr ops plc public talk)
S_ARGS=(); for s in "${SCHEMAS[@]}"; do S_ARGS+=(--schema="$s"); done

docker run -d --userns=host --name "eternity-copy-$$" $NETOPT -v "$OUT":/out -e PGPASSWORD="$CLOUD_DB_PASSWORD" \
  --entrypoint sleep "$IMAGE" infinity > /dev/null
trap 'docker rm -f "eternity-copy-$$" > /dev/null 2>&1 || true' EXIT
run() { docker exec -i "eternity-copy-$$" "$@"; }

coproc HOLD { run psql "$CLOUD" -qAt -v ON_ERROR_STOP=1; }
echo "begin isolation level repeatable read read only; select pg_export_snapshot();" >&"${HOLD[1]}"
read -r SNAP <&"${HOLD[0]}"
[ -n "$SNAP" ] || { echo "no snapshot"; exit 1; }
echo "snapshot $SNAP"

run pg_dump "$CLOUD" --snapshot="$SNAP" --schema-only "${S_ARGS[@]}" --no-publications --no-subscriptions -f /out/schema.sql < /dev/null
run pg_dump "$CLOUD" --snapshot="$SNAP" --data-only "${S_ARGS[@]}" --schema=auth --exclude-table=auth.schema_migrations \
  -f /out/data.sql < /dev/null
if [ "${SOURCE:-cloud}" = local ]; then
  # Our database runs no storage API, so it has no storage tables: an empty record in the same form.
  printf -- '-- no storage buckets here (the storage API is not run)\n-- PostgreSQL database dump complete\n' > "$OUT/buckets.sql"
else
  run pg_dump "$CLOUD" --snapshot="$SNAP" --data-only --table=storage.buckets -f /out/buckets.sql < /dev/null
fi
cat >&"${HOLD[1]}" <<'SQL'
\o /out/auth-triggers.sql
set search_path = '';
select pg_get_triggerdef(t.oid) || ';' || case when t.tgenabled <> 'O' then format(' alter table %s %s trigger %I;', t.tgrelid::regclass,
       case t.tgenabled when 'D' then 'disable' when 'A' then 'enable always' when 'R' then 'enable replica' end, t.tgname) else '' end
from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'auth' and not t.tgisinternal order by t.tgname;
\o /out/event-triggers.sql
select format('create event trigger %I on %s%s execute function %s; alter event trigger %I owner to %I;%s',
  evtname, evtevent, case when evttags is null then '' else ' when tag in (' || (select string_agg(quote_literal(x), ', ') from unnest(evttags) x) || ')' end,
  evtfoid::regproc::text || '()', evtname, pg_get_userbyid(evtowner),
  case evtenabled when 'D' then format(' alter event trigger %I disable;', evtname) when 'A' then format(' alter event trigger %I enable always;', evtname)
       when 'R' then format(' alter event trigger %I enable replica;', evtname) else '' end)
from pg_event_trigger where pg_get_userbyid(evtowner) <> 'supabase_admin' order by evtname;
\o /out/cron.sql
select format('select cron.schedule(%L, %L, %L);', jobname, schedule, command) from cron.job order by jobid;
\o /out/cron-active.sql
select format('select cron.alter_job((select jobid from cron.job where jobname = %L), active := %L);', jobname, active)
from cron.job order by jobid;
\o /out/publication.sql
select format('alter publication supabase_realtime add table %I.%I;', schemaname, tablename)
from pg_publication_tables where pubname = 'supabase_realtime' order by schemaname, tablename;
\o /out/fingerprint.cloud.txt
\i /out/.fingerprint.sql
\o
commit;
select 'eternity-done';
SQL
done=0
while read -r line <&"${HOLD[0]}"; do [ "$line" = eternity-done ] && { done=1; break; }; done
[ "$done" = 1 ] || { echo "the snapshot session stopped before the end: nothing usable was copied"; exit 1; }
echo '\q' >&"${HOLD[1]}"
wait "$HOLD_PID" 2>/dev/null || true
rm -f "$OUT/.fingerprint.sql"
grep -q '^rows hr\.' "$OUT/fingerprint.cloud.txt" || { echo "the cloud's fingerprint is empty"; exit 1; }
for f in data.sql schema.sql buckets.sql; do
  tail -c 200 "$OUT/$f" | grep -q 'PostgreSQL database dump complete' || { echo "$f is incomplete"; exit 1; }
done
echo "copied: schema $(wc -c < "$OUT/schema.sql") bytes, $(grep -c 'CREATE TRIGGER' "$OUT/auth-triggers.sql") auth triggers," \
  "$(grep -c 'create event trigger' "$OUT/event-triggers.sql") event triggers, data $(wc -c < "$OUT/data.sql") bytes," \
  "$(grep -c 'cron.schedule' "$OUT/cron.sql") scheduled jobs, $(grep -c 'add table' "$OUT/publication.sql") live-update tables," \
  "fingerprint $(wc -l < "$OUT/fingerprint.cloud.txt") lines"

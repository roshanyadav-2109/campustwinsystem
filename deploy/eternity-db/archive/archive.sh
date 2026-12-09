#!/usr/bin/env bash
# Hostinger: moves a CLOSED institution's rows out of the live database into the cold archive database (compose.yml here),
# after its grace period, and brings them back on request. Migrations 0930 (closing) and 0931 (the database side) explain the
# rules; this script carries the rows across, checks them and keeps a copy in R2 before anything is deleted from live.
#
#   archive.sh run                          the scheduled job (eternity-archive.timer): every closure whose grace has ended,
#                                           not on legal hold (core.archive_due on live)
#   archive.sh archive <closure> [--sandbox [--force]]
#                                           one closure. --sandbox: from the sandbox database into archive_sandbox (tests);
#                                           --force (sandbox only): before its grace ends
#   archive.sh restore <closure> [--sandbox] [--by <name>]
#                                           from the archive back into live (same ids), for our team
#   archive.sh status [--sandbox]           the batches in the archive
#   archive.sh start | stop | psql [--sandbox]
#
# Steps of an archive (any failure stops it, the closure goes back to 'closed' with the error, live is untouched):
#   1. core.archive_begin on the source: grace over, no legal hold, nothing from other institutions blocking
#   2. every row as JSON (core.archive_rows) streamed into archive.item, in dependency order
#   3. per table and kind: row count and checksum on both sides must be equal (core.archive_manifest)
#   4. the batch packed, encrypted (the backups' passphrase) and stored in R2 eternity-db-backups/archive/ (live only), size checked
#   5. core.archive_purge on the source: recomputes the manifest inside its own transaction, deletes only if it still equals
#      the archive's, keeps the school / university / organisation / account rows as tombstones ('archived')
set -euo pipefail
S=/srv/eternity
A=$S/archive
ARCH=eternity-archive
mode=live; force=false; by=archive-job
args=()
while [ $# -gt 0 ]; do case "$1" in
  --sandbox) mode=sandbox; shift ;; --force) force=true; shift ;; --by) by="$2"; shift 2 ;; *) args+=("$1"); shift ;; esac; done
set -- "${args[@]}"
if [ $mode = sandbox ]; then SRC=eternity-sbx-db ADB=archive_sandbox; else SRC=eternity-db ADB=archive; fi
[ "$force" = true ] && [ $mode != sandbox ] && { echo "--force is for the sandbox only"; exit 1; }
log() { echo "$(TZ=Asia/Kolkata date '+%F %T') $*"; }

# sql text first, then psql -v name=value pairs (read from stdin, so psql fills :'name' in safely)
src() { local q="$1"; shift; printf '%s\n' "$q" | docker exec -i $SRC psql -U supabase_admin -d postgres -X -v ON_ERROR_STOP=1 -qAt "$@"; }
arc() { local q="$1"; shift; printf '%s\n' "$q" | docker exec -i $ARCH psql -U postgres -d "$ADB" -X -v ON_ERROR_STOP=1 -qAt "$@"; }
arc0() { local q="$1"; shift; printf '%s\n' "$q" | docker exec -i $ARCH psql -U postgres -d postgres -X -v ON_ERROR_STOP=1 -qAt "$@"; }

start() {
  [ "$(docker inspect -f '{{.State.Running}}' $ARCH 2>/dev/null)" = true ] && return 0
  if [ ! -d "$S/data/archive-db" ]; then
    mkdir -p "$S/data/archive-db"
    # Docker here maps container users (userns-remap): the container's root is 100000 on this machine
    chown 100000:100000 "$S/data/archive-db"; chmod 700 "$S/data/archive-db"
  fi
  docker compose -f "$A/compose.yml" up -d db > /dev/null 2>&1
  for i in $(seq 1 60); do
    [ "$(docker inspect -f '{{.State.Health.Status}}' $ARCH 2>/dev/null)" = healthy ] && break
    sleep 2
  done
  [ "$(docker inspect -f '{{.State.Health.Status}}' $ARCH)" = healthy ] || { echo "$ARCH did not become healthy"; exit 1; }
  for d in archive archive_sandbox; do
    [ "$(arc0 "select count(*) from pg_database where datname = '$d'")" = 1 ] || arc0 "create database $d"
    docker exec -i $ARCH psql -U postgres -d $d -X -v ON_ERROR_STOP=1 -q <<'SQL'
create schema if not exists archive;
create table if not exists archive.batch (
  id uuid primary key, closure_id bigint not null, source text not null, kind text, label text, scope jsonb, reason text,
  closed_at timestamptz, closure jsonb, status text not null check (status in ('copying', 'verified', 'purged', 'restored', 'abandoned')),
  rows bigint, manifest jsonb, r2_object text, created_at timestamptz not null default now(), verified_at timestamptz,
  purged_at timestamptz, restored_at timestamptz, note text);
create table if not exists archive.item (batch_id uuid not null references archive.batch(id), ord int not null, tbl text not null,
  kind text not null, data jsonb not null);
create index if not exists item_batch on archive.item (batch_id, tbl, kind);
create table if not exists archive.log (id bigint generated always as identity primary key, batch_id uuid, closure_id bigint,
  at timestamptz not null default now(), step text not null, detail text);
SQL
  done
}
stop() { docker compose -f "$A/compose.yml" stop db > /dev/null 2>&1 || true; }
alog() { arc "insert into archive.log (batch_id, closure_id, step, detail) values (nullif(:'b', '')::uuid, :'c'::bigint, :'s', nullif(:'d', ''))" -v b="$1" -v c="$2" -v s="$3" -v d="${4:-}"; }

fail() {   # closure batch message
  log "closure $1: FAILED: $3"
  src "select core.archive_fail(:'c'::bigint, :'e')" -v c="$1" -v e="$3" > /dev/null || true
  if [ -n "$2" ]; then
    arc "delete from archive.item where batch_id = :'b'::uuid; update archive.batch set status = 'abandoned', note = 'failed' where id = :'b'::uuid and status <> 'purged'" -v b="$2" || true
    alog "$2" "$1" failed "$3" || true
  fi
  return 1
}

archive_one() {
  local c=$1 batch r m_live m_arc obj
  batch=$(python3 -c 'import uuid; print(uuid.uuid4())')
  log "closure $c: archive ($mode) batch $batch"
  r=$(src "select core.archive_begin(:'c'::bigint, :'b'::uuid, :'f'::boolean)" -v c="$c" -v b="$batch" -v f="$force")
  if ! python3 -c 'import json,sys; sys.exit(0 if json.loads(sys.argv[1]).get("ok") else 1)' "$r"; then
    log "closure $c: not archived: $r"; return 1
  fi
  # the closure as it stands, kept with the batch
  src "select row_to_json(c) from core.closure c where id = :'c'::bigint" -v c="$c" > "$work/closure.json"
  arc "insert into archive.batch (id, closure_id, source, kind, label, scope, reason, closed_at, closure, status)
    select :'b'::uuid, :'c'::bigint, :'s', j ->> 'kind', j ->> 'label', j -> 'scope', j ->> 'reason', (j ->> 'closed_at')::timestamptz, j, 'copying'
    from (select :'j'::jsonb as j) x" -v b="$batch" -v c="$c" -v s="$mode" -v j="$(cat "$work/closure.json")"
  alog "$batch" "$c" copying
  # 2. the rows, streamed (no file on disk, no network between the containers)
  if ! { docker exec $SRC psql -U supabase_admin -d postgres -X -v ON_ERROR_STOP=1 -qAt -c "set statement_timeout = 0" \
           -c "copy (select batch, ord, tbl, kind, data from core.archive_rows($c, '$batch')) to stdout" \
         | docker exec -i $ARCH psql -U postgres -d "$ADB" -X -v ON_ERROR_STOP=1 -q -c "copy archive.item (batch_id, ord, tbl, kind, data) from stdin"; }; then
    fail "$c" "$batch" "copy failed"; return 1
  fi
  # 3. the same rows on both sides
  m_live=$(src "set statement_timeout = 0; select core.archive_manifest($c)")
  m_arc=$(arc "select coalesce(jsonb_object_agg(k, v), '{}') from (select tbl || '|' || kind as k,
    jsonb_build_array(count(*), sum(hashtextextended(data::text, 0))::text) as v from archive.item where batch_id = :'b'::uuid group by tbl, kind) x" -v b="$batch")
  if [ "$m_live" != "$m_arc" ]; then fail "$c" "$batch" "row counts or checksums differ between live and the archive"; return 1; fi
  rows=$(arc "select count(*) from archive.item where batch_id = :'b'::uuid and kind = 'row'" -v b="$batch")
  arc "update archive.batch set status = 'verified', verified_at = now(), manifest = :'m'::jsonb, rows = :'n'::bigint where id = :'b'::uuid" -v b="$batch" -v m="$m_arc" -v n="$rows"
  src "select core.archive_copied(:'c'::bigint, :'d'::jsonb)" -v c="$c" -v d="{\"batch\": \"$batch\", \"rows\": $rows}" > /dev/null
  alog "$batch" "$c" verified "$rows rows"
  log "closure $c: $rows rows copied and checked"
  # 4. a copy of the batch outside this server before anything leaves live
  if [ $mode = live ]; then
    set -a; . "$S/secrets/r2-backup.env"; set +a
    export RCLONE_CONFIG_R2_TYPE=s3 RCLONE_CONFIG_R2_PROVIDER=Cloudflare RCLONE_CONFIG_R2_ACCESS_KEY_ID="$AWS_ACCESS_KEY_ID" \
      RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$AWS_SECRET_ACCESS_KEY" RCLONE_CONFIG_R2_ENDPOINT="$R2_ENDPOINT" RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true
    obj="archive-$(TZ=Asia/Kolkata date +%Y%m%d-%H%M)-closure$c-$batch.tar.zst.enc"
    mkdir "$work/b"
    arc "copy (select row_to_json(b) from archive.batch b where id = :'b'::uuid) to stdout" -v b="$batch" > "$work/b/batch.json"
    arc "copy (select batch_id, ord, tbl, kind, data from archive.item where batch_id = :'b'::uuid order by ord, tbl) to stdout" -v b="$batch" > "$work/b/items.copy"
    tar -C "$work" -cf - b | zstd -q -10 -T2 | openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt \
      -pass file:"$S/secrets/backup-passphrase" -out "$work/$obj"
    rclone copyto "$work/$obj" "r2:$R2_BUCKET/archive/$obj" --s3-no-check-bucket
    stored=$(rclone size --json "r2:$R2_BUCKET/archive/$obj" | python3 -c "import json,sys; print(json.load(sys.stdin)['bytes'])")
    [ "$stored" = "$(stat -c %s "$work/$obj")" ] || { fail "$c" "$batch" "R2 copy of the batch is incomplete"; return 1; }
    arc "update archive.batch set r2_object = :'o' where id = :'b'::uuid" -v b="$batch" -v o="archive/$obj"
    alog "$batch" "$c" r2_copy "archive/$obj"
    log "closure $c: batch kept in R2 as archive/$obj"
  fi
  # 5. out of live, in one transaction, only if live still equals the archive
  if ! src "set statement_timeout = 0; set lock_timeout = '5s'; select core.archive_purge(:'c'::bigint, :'b'::uuid, :'m'::jsonb)" \
        -v c="$c" -v b="$batch" -v m="$m_arc" > "$work/purge.out" 2>&1; then
    fail "$c" "$batch" "purge refused: $(grep -m1 ERROR "$work/purge.out" || tail -1 "$work/purge.out")"; return 1
  fi
  arc "update archive.batch set status = 'purged', purged_at = now() where id = :'b'::uuid" -v b="$batch"
  alog "$batch" "$c" purged "$(cat "$work/purge.out")"
  log "closure $c: archived ($(cat "$work/purge.out"))"
}

restore_one() {
  local c=$1 batch m r
  read -r batch st < <(src "select archive_batch, status from core.closure where id = :'c'::bigint" -F ' ' -v c="$c")
  [ "$st" = archived ] || { echo "closure $c is '$st', not archived"; exit 1; }
  [ "$(arc "select status from archive.batch where id = :'b'::uuid" -v b="$batch")" = purged ] || { echo "batch $batch is not in $ADB"; exit 1; }
  m=$(arc "select manifest from archive.batch where id = :'b'::uuid" -v b="$batch")
  log "closure $c: restore ($mode) from batch $batch"
  src "delete from app.archive_inbox where batch = :'b'::uuid" -v b="$batch"
  docker exec $ARCH psql -U postgres -d "$ADB" -X -v ON_ERROR_STOP=1 -qAt -c "copy (select batch_id, ord, tbl, kind, data from archive.item where batch_id = '$batch') to stdout" \
    | docker exec -i $SRC psql -U supabase_admin -d postgres -X -v ON_ERROR_STOP=1 -q -c "copy app.archive_inbox (batch, ord, tbl, kind, data) from stdin"
  if ! r=$(src "set statement_timeout = 0; set lock_timeout = '5s'; select core.archive_restore(:'c'::bigint, :'b'::uuid, :'m'::jsonb, :'by')" \
        -v c="$c" -v b="$batch" -v m="$m" -v by="$by" 2>&1); then
    src "delete from app.archive_inbox where batch = :'b'::uuid" -v b="$batch" || true
    alog "$batch" "$c" restore_failed "$r"; echo "restore failed (live unchanged): $r"; exit 1
  fi
  arc "update archive.batch set status = 'restored', restored_at = now() where id = :'b'::uuid" -v b="$batch"
  alog "$batch" "$c" restored "$r"
  log "closure $c: restored into $SRC: $r (the archive keeps the batch, marked restored)"
}

case "${1:-}" in
  start) start; echo "archive up"; exit 0 ;;
  stop) stop; exit 0 ;;
  psql) start; exec docker exec -it $ARCH psql -U postgres -d "$ADB" ;;
  status) start; arc "select id, closure_id, label, status, rows, created_at::date, r2_object from archive.batch order by created_at desc limit 50" -F ' | '; exit 0 ;;
  run|archive|restore) ;;
  *) sed -n '2,19p' "$0"; exit 1 ;;
esac
# one archive run at a time
exec 8> "$S/data/.archive.lock"; flock -n 8 || { echo "another archive run is working"; exit 1; }
work=$(mktemp -d "$S/data/archive-work.XXXXXX"); chmod 700 "$work"
trap 'rm -rf "$work"; stop' EXIT
start
case "$1" in
  run)
    [ $mode = live ] || { echo "run is the live job; use archive <closure> --sandbox"; exit 1; }
    due=$(src "select string_agg(x::text, ' ') from core.archive_due() x")
    [ -n "$due" ] || { log "nothing due"; exit 0; }
    rc=0
    for c in $due; do archive_one "$c" || rc=1; done
    exit $rc ;;
  archive) [[ "${2:-}" =~ ^[0-9]+$ ]] || { echo "closure id?"; exit 1; }; archive_one "$2" ;;
  restore) [[ "${2:-}" =~ ^[0-9]+$ ]] || { echo "closure id?"; exit 1; }; restore_one "$2" ;;
esac

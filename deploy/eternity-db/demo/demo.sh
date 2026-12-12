#!/usr/bin/env bash
# Hostinger: Eternity's DEMO environment (compose.yml here says how it is walled off from live). A persistent copy of live for
# walking through the products end to end and for testers: https://<slug>-sbx.campustwin.org, console-sbx, finance-sbx, ...
# (deploy/eternity-db/README.md, "The demo environment"). Unlike ../sandbox/ (the throwaway copy migrate.sh wipes), nothing
# here is touched by migrations or tests: it changes only when someone uses it or runs `demo.sh seed`.
#
#   demo.sh seed [<backup in R2 hourly/ or daily/, or /path/to/backup.tar.zst.enc>]   wipe the demo and load a live backup into it
#                                       (default: the newest hourly one), then after-seed.sql (demo marker, jobs, logins list)
#   demo.sh migrate <file.sql>          apply one migration file to the demo (as postgres, one transaction), e.g. after live got it
#   demo.sh up | stop | status          start everything / stop everything (frees ~1.5 GB) / what runs
#   demo.sh logins                      re-run after-seed.sql + demo-logins.sql (marker, jobs, the one-click sign-in list)
#   demo.sh psql [psql arguments]       the demo database as supabase_admin
#   demo.sh env                         (re)write .env and kong.yml from secrets/demo/ (keys are made once, never printed)
set -euo pipefail
cd /srv/eternity/demo
S=/srv/eternity
D=$S/demo
dc() { docker compose -f compose.yml --env-file "$D/.env" "$@"; }
psqld() { docker exec -i eternity-demo-db psql -U supabase_admin -d postgres "$@"; }
wait_healthy() {
  for i in $(seq 1 80); do
    [ "$(docker inspect -f '{{.State.Health.Status}}' "$1" 2>/dev/null)" = healthy ] && return 0
    sleep 3
  done
  echo "$1 did not become healthy"; exit 1
}
make_env() {
  python3 "$D/demo-env.py"
  # live's gateway config with the demo's names: Realtime's container, and the jobs lane on the one data API (no eternity-jobs here)
  sed -e 's/realtime-dev\.eternity-realtime/realtime-dev.eternity-demo-realtime/g' \
      -e 's#http://rest-jobs:3000/#http://rest:3000/#g' "$S/volumes/api/kong.yml" > "$D/kong.yml.part"
  mv "$D/kong.yml.part" "$D/kong.yml"; chmod 644 "$D/kong.yml"
}
case "${1:-}" in
  env) make_env; exit 0 ;;
  up) [ -s "$D/.env" ] || make_env; dc up -d; exit 0 ;;
  stop) dc stop; exit 0 ;;
  status) dc ps --format 'table {{.Name}}\t{{.Status}}'; exit 0 ;;
  psql) shift; exec docker exec -i eternity-demo-db psql -U supabase_admin -d postgres "$@" ;;
  migrate)
    f="${2:?usage: demo.sh migrate <file.sql>}"
    { echo '\set ON_ERROR_STOP on'; echo 'begin;'; echo 'set local role postgres;'; cat "$f"; echo 'commit;'; } | psqld -q
    echo "demo: $(basename "$f") applied"; exit 0 ;;
  logins)
    # the demo marker, jobs and the one-click sign-in list again (after a change to after-seed.sql or demo-logins.sql)
    b=$(psqld -Atc 'select source_backup from sandbox.marker')
    cat "$D/after-seed.sql" "$D/demo-logins.sql" | psqld -q -o /dev/null -v ON_ERROR_STOP=1 -v backup="$b"
    psqld -c 'select sort, role, label, host, path from sandbox.demo_login order by sort'; exit 0 ;;
  seed) ;;
  *) sed -n '2,15p' "$0"; exit 1 ;;
esac

exec 9> "$S/data/.demo.lock"; flock -n 9 || { echo "a demo seed is already running"; exit 1; }
[ -s "$D/.env" ] || make_env
make_env >/dev/null
set -a; . "$S/secrets/r2-backup.env"; set +a
export RCLONE_CONFIG_R2_TYPE=s3 RCLONE_CONFIG_R2_PROVIDER=Cloudflare RCLONE_CONFIG_R2_ACCESS_KEY_ID="$AWS_ACCESS_KEY_ID" \
  RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$AWS_SECRET_ACCESS_KEY" RCLONE_CONFIG_R2_ENDPOINT="$R2_ENDPOINT" RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true
file="${2:-$(rclone lsf --files-only "r2:$R2_BUCKET/hourly" | sort | tail -1)}"
where=hourly; case "$file" in daily/*) where=daily; file=${file#daily/} ;; hourly/*) file=${file#hourly/} ;; esac
work=$(mktemp -d "$S/data/demo-work.XXXXXX"); chmod 700 "$work"
trap 'rm -rf "$work"' EXIT
t0=$(date +%s)
case "$file" in
  /*) where=local; cp "$file" "$work/"; file=$(basename "$file") ;;
  *) rclone copyto "r2:$R2_BUCKET/$where/$file" "$work/$file" ;;
esac
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass file:"$S/secrets/backup-passphrase" -in "$work/$file" | zstd -dq | tar -C "$work" -x
dir=$(find "$work" -mindepth 1 -maxdepth 1 -type d -name 'eternity-*' | head -1)
[ -n "$dir" ] || { echo "the backup holds no eternity-* folder"; exit 1; }
echo "backup $where/$file downloaded and opened"
dc down --remove-orphans >/dev/null 2>&1 || true
rm -rf "$S/data/demo-db"; mkdir -p "$S/data/demo-db"
# Docker here maps container users (userns-remap): the database's own user is 100105 on this machine.
chown 100105:100000 "$S/data/demo-db"; chmod 700 "$S/data/demo-db"
dc up -d db >/dev/null 2>&1; wait_healthy eternity-demo-db
# The sign-in service and Realtime make their own schemas first, as on live.
dc up -d auth realtime >/dev/null 2>&1; wait_healthy eternity-demo-auth; wait_healthy realtime-dev.eternity-demo-realtime
psqld -q -v ON_ERROR_STOP=1 < "$S/parity.sql"
DB=eternity-demo-db "$S/copy/load.sh" "$dir"
if ! out=$(DB=eternity-demo-db "$S/copy/verify.sh" "$dir" --jobs-off 2>&1); then
  echo "$out" | tail -20
  # a demo copy tolerates only sequence counters that moved while live was being backed up (busy sweeps); anything else stops
  if echo "$out" | grep -E "^[<>] " | grep -qv "^[<>] sequence "; then echo "verify: real differences, stopping"; exit 1; fi
  echo "verify: only sequence counters differ (live kept running during the backup); fine for a demo copy"
else echo "$out" | tail -2; fi
# Vault: only the HR field-encryption keys (the copied HR records are unreadable without them). Every outbound credential
# (notification dispatch, webhook relays, the transport function's key) is left out: nothing here may reach anyone.
if [ -s "$dir/vault.json" ]; then
  mkdir -p "$work/vault"
  python3 - "$dir/vault.json" "$work/vault/vault.json" <<'PY'
import json, sys
keep = [r for r in json.load(open(sys.argv[1])) if (r.get('name') or '').startswith('hr-pii:')]
json.dump(keep, open(sys.argv[2], 'w'))
print(f'vault: {len(keep)} HR encryption keys kept, every outbound credential left out')
PY
  DB=eternity-demo-db "$S/copy/vault-restore.sh" "$work/vault"
fi
cat "$D/after-seed.sql" "$D/demo-logins.sql" | psqld -q -o /dev/null -v ON_ERROR_STOP=1 -v backup="$where/$file"
dc up -d >/dev/null 2>&1
wait_healthy eternity-demo-kong
jobs=$(psqld -Atc "select count(*) filter (where active) || ' on of ' || count(*) from cron.job")
echo "demo ready from $where/$file in $(( $(date +%s) - t0 )) s: https://db-sbx.campustwin.org; scheduled jobs $jobs"

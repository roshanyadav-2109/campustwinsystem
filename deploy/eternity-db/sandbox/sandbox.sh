#!/usr/bin/env bash
# Hostinger: Eternity's sandbox, a throwaway copy of the live database rebuilt from an R2 backup (compose.yml here says what
# keeps it apart from live). Every rebuild is also the restore drill: the backup is downloaded, decrypted, loaded into a fresh
# database, checked line by line against the fingerprint taken with it, and vault is re-created and checked.
#
#   sandbox.sh refresh [<backup file name in R2 hourly/ or daily/>]   (default: the newest hourly one)
#   sandbox.sh stop                                                    (frees its memory; the files stay)
#   sandbox.sh start
#   sandbox.sh psql [psql arguments]
#   sandbox.sh rig-up | rig-token [role] | rig-down             (test rig: data API on the server's 127.0.0.1:8301)
set -euo pipefail
cd /srv/eternity/sandbox
S=/srv/eternity
dc() { docker compose -f compose.yml --env-file "$S/.env" "$@"; }
wait_healthy() {
  for i in $(seq 1 80); do
    [ "$(docker inspect -f '{{.State.Health.Status}}' "$1" 2>/dev/null)" = healthy ] && return 0
    sleep 3
  done
  echo "$1 did not become healthy"; exit 1
}
case "${1:-}" in
  stop) dc stop; exit 0 ;;
  start) dc up -d db; wait_healthy eternity-sbx-db; echo "sandbox up"; exit 0 ;;
  psql) shift; exec docker exec -i eternity-sbx-db psql -U supabase_admin -d postgres "$@" ;;
  # The test rig's data API: its own signing secret (made once, kept in secrets/), and a service-role token for the laptop.
  rig-up)
    R="$S/secrets/sandbox-rig.env"
    [ -s "$R" ] || { umask 077; echo "RIG_JWT_SECRET=$(openssl rand -hex 32)" > "$R"; }
    set -a; . "$R"; set +a
    dc up -d db rest; wait_healthy eternity-sbx-db
    echo "rig up: data API on the server's 127.0.0.1:8301 (tunnel it); token: sandbox.sh rig-token"; exit 0 ;;
  rig-token)
    set -a; . "$S/secrets/sandbox-rig.env"; set +a
    python3 - "${2:-service_role}" <<'PY'
import base64, hashlib, hmac, json, os, sys, time
b = lambda x: base64.urlsafe_b64encode(x).rstrip(b'=').decode()
h = b(json.dumps({'alg': 'HS256', 'typ': 'JWT'}).encode())
p = b(json.dumps({'role': sys.argv[1], 'iss': 'eternity-sandbox-rig', 'iat': int(time.time()), 'exp': int(time.time()) + 7 * 86400}).encode())
s = b(hmac.new(os.environ['RIG_JWT_SECRET'].encode(), f'{h}.{p}'.encode(), hashlib.sha256).digest())
print(f'{h}.{p}.{s}')
PY
    exit 0 ;;
  rig-down) dc stop rest; dc rm -f rest; exit 0 ;;
  refresh) ;;
  *) sed -n '2,10p' "$0"; exit 1 ;;
esac
set -a; . "$S/secrets/r2-backup.env"; set +a
export RCLONE_CONFIG_R2_TYPE=s3 RCLONE_CONFIG_R2_PROVIDER=Cloudflare RCLONE_CONFIG_R2_ACCESS_KEY_ID="$AWS_ACCESS_KEY_ID" \
  RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$AWS_SECRET_ACCESS_KEY" RCLONE_CONFIG_R2_ENDPOINT="$R2_ENDPOINT" RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true
file="${2:-$(rclone lsf --files-only "r2:$R2_BUCKET/hourly" | sort | tail -1)}"
where=hourly; case "$file" in daily/*) where=daily; file=${file#daily/} ;; hourly/*) file=${file#hourly/} ;; esac
work=$(mktemp -d "$S/data/sandbox-work.XXXXXX"); chmod 700 "$work"
trap 'rm -rf "$work"' EXIT
t0=$(date +%s)
rclone copyto "r2:$R2_BUCKET/$where/$file" "$work/$file"
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass file:"$S/secrets/backup-passphrase" -in "$work/$file" | zstd -dq | tar -C "$work" -x
dir=$(find "$work" -mindepth 1 -maxdepth 1 -type d -name 'eternity-*' | head -1)
[ -n "$dir" ] || { echo "the backup holds no eternity-* folder"; exit 1; }
echo "backup $where/$file downloaded and opened"
dc down --remove-orphans >/dev/null 2>&1 || true
rm -rf "$S/data/sandbox-db"; mkdir -p "$S/data/sandbox-db"
# Docker here maps container users (userns-remap): the database's own user is 100105 on this machine.
chown 100105:100000 "$S/data/sandbox-db"; chmod 700 "$S/data/sandbox-db"
dc up -d db >/dev/null 2>&1; wait_healthy eternity-sbx-db
dc up -d auth realtime >/dev/null 2>&1; wait_healthy eternity-sbx-auth; wait_healthy realtime-dev.eternity-sbx-realtime
docker exec -i eternity-sbx-db psql -U supabase_admin -d postgres -q -v ON_ERROR_STOP=1 < "$S/parity.sql"
DB=eternity-sbx-db "$S/copy/load.sh" "$dir"
# The scheduled jobs stay off here, always (cron-active.sql is never applied): on/off is the one thing allowed to differ.
DB=eternity-sbx-db "$S/copy/verify.sh" "$dir" --jobs-off
if [ -s "$dir/vault.json" ]; then DB=eternity-sbx-db "$S/copy/vault-restore.sh" "$dir"; else echo "this backup has no vault.json (older than 2026-12-06 13:32 IST)"; fi
on=$(docker exec eternity-sbx-db psql -U supabase_admin -d postgres -Atc 'select count(*) from cron.job where active')
[ "$on" = 0 ] || { echo "SANDBOX HAS $on JOBS ON: switching them off"; docker exec eternity-sbx-db psql -U supabase_admin -d postgres -qc 'select cron.alter_job(jobid, active := false) from cron.job'; }
dc stop auth realtime >/dev/null 2>&1
echo "sandbox ready from $where/$file in $(( $(date +%s) - t0 )) s (restore drill passed); jobs off; no internet"

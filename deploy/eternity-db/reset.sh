#!/usr/bin/env bash
# Hostinger: a fresh, empty Eternity database, before a copy (keeps .env and every key). Stops Eternity's containers (Docker
# project "eternity" only), deletes Eternity's database files, starts the database, the sign-in service and Realtime (they make
# their own schemas), and applies parity.sql. Touches nothing of Quiz Space's, SSP's or tid's.
#
#   reset.sh --yes
#
# Refuses once Eternity runs live here (COMPOSE_FILE in .env names compose.live.yml): that database is the real one.
set -euo pipefail
cd /srv/eternity
[ "${1:-}" = --yes ] || { echo "usage: reset.sh --yes   (deletes Eternity's database on this machine)"; exit 1; }
if grep -q '^COMPOSE_FILE=.*compose.live.yml' .env; then echo "Eternity runs live from this database: refusing to delete it"; exit 1; fi
wait_healthy() {
  for i in $(seq 1 80); do
    [ "$(docker inspect -f '{{.State.Health.Status}}' "$1" 2>/dev/null)" = healthy ] && return 0
    sleep 3
  done
  echo "$1 did not become healthy"; exit 1
}
docker compose down
rm -rf data/db
mkdir -p data/db
# Docker here maps container users (userns-remap): the database's own user is 100105 on this machine.
chown 100105:100000 data/db
chmod 700 data/db
docker compose up -d db
wait_healthy eternity-db
docker compose up -d auth realtime
wait_healthy eternity-auth
wait_healthy realtime-dev.eternity-realtime
docker exec -i eternity-db psql -U supabase_admin -d postgres -q -v ON_ERROR_STOP=1 < parity.sql
steps=$(docker exec eternity-db psql -U supabase_admin -d postgres -Atc "select count(*) || ' / ' || max(version) from auth.schema_migrations")
echo "fresh: sign-in schema at $steps (the cloud: 85 / 20261116120000)"

#!/usr/bin/env bash
# Hostinger: fingerprint.sql on the cloud as it is now (as eternity_copy, read-only), into a file. At the switch it proves nothing
# was written to the cloud after the copy: it must equal the copy's own fingerprint.cloud.txt line for line.
#
#   cloud-fingerprint.sh <file>
set -euo pipefail
OUT="${1:?usage: cloud-fingerprint.sh <file>}"
HERE="$(cd "$(dirname "$0")" && pwd)"
set -a; . /srv/eternity/secrets/cloud-copy.env; set +a
{ echo 'begin isolation level repeatable read read only;'; cat "$HERE/fingerprint.sql"; echo 'commit;'; } \
  | docker run --rm -i --userns=host --network host -e PGPASSWORD="$CLOUD_DB_PASSWORD" --entrypoint psql supabase/postgres:17.6.1.178 \
    "host=db.uiakimzaixtfcklqlwqz.supabase.co port=5432 dbname=postgres user=eternity_copy sslmode=require" -qAt -v ON_ERROR_STOP=1 > "$OUT"
grep -q '^rows hr\.' "$OUT" || { echo "the cloud's fingerprint is empty"; exit 1; }

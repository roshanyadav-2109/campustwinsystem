#!/usr/bin/env bash
# Hostinger (eternity-backup.timer, every hour): a full logical copy of Eternity's database (copy/dump.sh SOURCE=local: one
# snapshot, the same files a move uses, with their fingerprint) packed, compressed and encrypted, to R2 bucket
# eternity-db-backups in the Eternitysaas Cloudflare account. Kept: the newest 48 hourly ones, and one a day (the 00:xx IST
# copy) for 30 days. Its R2 key can reach only that bucket (secrets/r2-backup.env).
#
# Encrypted with secrets/backup-passphrase (AES-256, openssl, PBKDF2). Keep a copy of that passphrase OFF this machine: without
# it no backup can be opened.  Restore: see README.md.
set -euo pipefail
cd /srv/eternity
set -a; . secrets/r2-backup.env; set +a
export RCLONE_CONFIG_R2_TYPE=s3 RCLONE_CONFIG_R2_PROVIDER=Cloudflare RCLONE_CONFIG_R2_ACCESS_KEY_ID="$AWS_ACCESS_KEY_ID" \
  RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$AWS_SECRET_ACCESS_KEY" RCLONE_CONFIG_R2_ENDPOINT="$R2_ENDPOINT" RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true
[ -s secrets/backup-passphrase ] || { umask 077; openssl rand -base64 48 > secrets/backup-passphrase; }
stamp=$(TZ=Asia/Kolkata date +%Y%m%d-%H%M)
work=$(mktemp -d /srv/eternity/data/backup-work.XXXXXX)
trap 'rm -rf "$work"' EXIT
SOURCE=local ./copy/dump.sh "$work/eternity-$stamp" > "$work/dump.log" 2>&1 || { cat "$work/dump.log"; exit 1; }
file="eternity-$stamp.tar.zst.enc"
tar -C "$work" -cf - "eternity-$stamp" | zstd -q -10 -T2 | openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt \
  -pass file:secrets/backup-passphrase -out "$work/$file"
size=$(stat -c %s "$work/$file")
rclone copyto "$work/$file" "r2:$R2_BUCKET/hourly/$file" --s3-no-check-bucket
stored=$(rclone size --json "r2:$R2_BUCKET/hourly/$file" | python3 -c "import json,sys; print(json.load(sys.stdin)['bytes'])")
[ "$stored" = "$size" ] || { echo "R2 holds $stored bytes of $file, expected $size"; exit 1; }
# The first copy after midnight IST is also kept as the day's.
if [ "$(TZ=Asia/Kolkata date +%H)" = 00 ]; then rclone copyto "r2:$R2_BUCKET/hourly/$file" "r2:$R2_BUCKET/daily/$file"; fi
rclone lsf --files-only "r2:$R2_BUCKET/hourly" | sort | head -n -48 > "$work/old-h.txt"
[ -s "$work/old-h.txt" ] && rclone delete "r2:$R2_BUCKET/hourly" --files-from "$work/old-h.txt"
rclone lsf --files-only "r2:$R2_BUCKET/daily" 2>/dev/null | sort | head -n -30 > "$work/old-d.txt" || true
[ -s "$work/old-d.txt" ] && rclone delete "r2:$R2_BUCKET/daily" --files-from "$work/old-d.txt"
echo "backup $file: $size bytes in R2; $(grep -o 'fingerprint [0-9]* lines' "$work/dump.log")"

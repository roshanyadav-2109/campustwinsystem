#!/usr/bin/env bash
# DRY=1 ./run.sh sandbox ... rolls back instead of committing (development)
# usage: run.sh <sandbox|live> <module.sql>... [-- slug ...]   (default: all 8 QA campuses, one transaction each)
set -euo pipefail
cd "$(dirname "$0")"
T=$1; shift
case $T in sandbox) C=eternity-sbx-db;; live) C=eternity-db;; *) echo "target?"; exit 1;; esac
MODS=(); SLUGS=()
while [ $# -gt 0 ]; do [ "$1" = "--" ] && { shift; SLUGS=("$@"); break; }; MODS+=("$1"); shift; done
[ ${#SLUGS[@]} -eq 0 ] && SLUGS=(qa-vps-jaipur qa-vps-ajmer qa-vps-kota qa-vcc-jaipur qa-vcs-udaipur qa-vnu-jaipur qa-vnu-jodhpur qa-vnu-bikaner)
KEY="${QA_SSH_KEY:-$HOME/.ssh/quizspace_vps}"
for s in "${SLUGS[@]}"; do
  for m in "${MODS[@]}"; do
    echo "== $s $m"
    { cat 00-prelude.sql "$m"; if [ -n "${DRY:-}" ]; then echo "rollback;"; else echo "commit;"; fi; } | ssh -i "$KEY" -o BatchMode=yes root@62.72.29.5 "docker exec -i $C psql -X -q -U supabase_admin -d postgres -v slug=$s -At" 2>&1
  done
done

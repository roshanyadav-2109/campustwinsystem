#!/usr/bin/env bash
# Hostinger (eternity-heartbeat.timer, every minute): Eternity's own health, sent to the watch (status.campustwin.org/heartbeat,
# apps/watch). It lists problems; the watch alerts when the list is not empty two minutes running, or when no report arrives
# for 3 minutes (this machine, its network or this timer down). Never sends data, only these facts.
set -uo pipefail
cd /srv/eternity
. secrets/watch.env
problems=()
add() { problems+=("$1"); }
q() { docker exec eternity-db psql -U supabase_admin -d postgres -XAt -c "$1" 2>/dev/null; }

# Every live container up, and healthy where it has a health check.
for c in eternity-db eternity-auth eternity-rest realtime-dev.eternity-realtime eternity-functions eternity-meta eternity-studio eternity-kong eternity-tunnel; do
  s=$(docker inspect -f '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$c" 2>/dev/null || echo "missing -")
  case "$s" in "running healthy"|"running none") ;; *) add "container $c: $s" ;; esac
done

# Memory of Eternity's slice against its hard limit; the data disk; this machine's main disk.
cur=$(systemctl show eternity.slice -p MemoryCurrent --value); max=$(systemctl show eternity.slice -p MemoryMax --value)
[[ "$cur" =~ ^[0-9]+$ && "$max" =~ ^[0-9]+$ ]] && [ $((cur * 100 / max)) -ge 90 ] && add "memory $((cur * 100 / max))% of Eternity's limit"
dp=$(df --output=pcent /srv/eternity/data | tail -1 | tr -dc 0-9); [ "${dp:-0}" -ge 85 ] && add "Eternity's data disk ${dp}% full"
rp=$(df --output=pcent / | tail -1 | tr -dc 0-9); [ "${rp:-0}" -ge 90 ] && add "the machine's disk ${rp}% full"

# The last good backup (backup.sh writes the time after R2 confirms the upload).
last=$(cat data/.last-backup-ok 2>/dev/null || echo 0); age=$(( $(date +%s) - last ))
[ $age -gt 7800 ] && add "no good backup for $((age / 60)) minutes"

# The database: answers; scheduled jobs that failed in the last 15 minutes; long transactions; connections; calls out failing.
if [ "$(q 'select 1')" != 1 ]; then add "the database does not answer"; else
  f=$(q "select string_agg(distinct j.jobname, ', ') from cron.job_run_details d join cron.job j using (jobid) where d.status = 'failed' and d.start_time > now() - interval '15 minutes'")
  [ -n "$f" ] && add "scheduled jobs failed: $f"
  l=$(q "select count(*) from pg_stat_activity where backend_type = 'client backend' and state <> 'idle' and xact_start < now() - interval '10 minutes'")
  [ "${l:-0}" -gt 0 ] && add "$l transaction(s) open over 10 minutes"
  n=$(q "select count(*) from pg_stat_activity"); [ "${n:-0}" -ge 70 ] && add "$n database connections (limit 80)"
  e=$(q "select count(*) from net._http_response where created > now() - interval '15 minutes' and (error_msg is not null or status_code >= 500)")
  [ "${e:-0}" -ge 5 ] && add "$e calls out from the database failed in 15 minutes"
fi

body=$(python3 -c 'import json,sys; print(json.dumps({"problems": sys.argv[1:], "facts": {}}))' "${problems[@]}")
curl -s -m 20 -o /dev/null -w '%{http_code}' -X POST https://status.campustwin.org/heartbeat \
  -H "authorization: Bearer $HEARTBEAT_TOKEN" -H 'content-type: application/json' --data-binary "$body" | grep -q 200 \
  || { echo "heartbeat not accepted"; exit 1; }
[ ${#problems[@]} -gt 0 ] && printf 'problem: %s\n' "${problems[@]}"
exit 0

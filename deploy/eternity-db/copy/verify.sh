#!/usr/bin/env bash
# Hostinger: compares Eternity's own database with the cloud's fingerprint from the copy, line by line. Exit 0 only when every
# differing line is one expected-differences.txt names.
#
#   verify.sh <folder> [--rehearsal | --jobs-off]
#
# --rehearsal (the cloud still takes changes, and our jobs are off) also allows: a scheduled job's on/off, and a counter that
# moved on after the snapshot (ours behind the cloud is right then: above every copied row, which the row lines prove). At the
# switch the cloud is read-only and our jobs are set as the cloud's: every line must be equal.
set -euo pipefail
# The database container: Eternity's live one unless DB names another (the sandbox: DB=eternity-sbx-db).
DB="${DB:-eternity-db}"
IN="${1:?usage: verify.sh <folder> [--rehearsal]}"
HERE="$(cd "$(dirname "$0")" && pwd)"
[ -s "$IN/fingerprint.cloud.txt" ] || { echo "missing $IN/fingerprint.cloud.txt"; exit 1; }
docker exec -i "$DB" psql -U supabase_admin -d postgres -qAt -v ON_ERROR_STOP=1 < "$HERE/fingerprint.sql" > "$IN/fingerprint.ours.txt"
cloud="$IN/fingerprint.cloud.txt"
ours="$IN/fingerprint.ours.txt"
# --jobs-off (the switch, before our jobs are switched on): only a scheduled job's on/off may differ; every other line, counters
# included, must be equal.
if [ "${2:-}" = --rehearsal ] || [ "${2:-}" = --jobs-off ]; then
  sed -E 's/^(cron .*) (true|false) as /\1 as /' "$cloud" > "$IN/.cloud.cmp"
  sed -E 's/^(cron .*) (true|false) as /\1 as /' "$ours" > "$IN/.ours.cmp"
  cloud="$IN/.cloud.cmp"
  ours="$IN/.ours.cmp"
fi
differing=$(diff "$cloud" "$ours" | grep '^[<>] ' || true)
unexpected=$(printf '%s\n' "$differing" | grep -v '^$' | grep -Fxv -f <(grep '^[<>] ' "$HERE/expected-differences.txt" || echo '#none') || true)
if [ "${2:-}" = --rehearsal ]; then
  unexpected=$(printf '%s\n' "$unexpected" | grep -v '^$' | awk '
    /^[<>] sequence / { key = $3; val = $5 + 0; if ($1 == "<") cloud[key] = val; else ours[key] = val; line[$1 key] = $0; next }
    { print }
    END { for (k in cloud) if ((k in ours) && ours[k] <= cloud[k]) continue; else { print line["<" k]; if (k in ours) print line[">" k] }
          for (k in ours) if (!(k in cloud)) print line[">" k] }' || true)
fi
rm -f "$IN/.cloud.cmp" "$IN/.ours.cmp"
lines=$(wc -l < "$IN/fingerprint.ours.txt")
if [ -n "$unexpected" ]; then
  echo "NOT THE SAME: $(printf '%s\n' "$unexpected" | wc -l) unexpected differing lines (of $lines compared):"
  printf '%s\n' "$unexpected" | cut -c1-220 | head -60
  exit 1
fi
echo "the same: $lines lines compared, $(printf '%s\n' "$differing" | grep -c '^[<>]' || true) differing lines, all expected"

#!/usr/bin/env bash
# Hostinger: re-creates vault from a backup's vault.json (backup.sh) in this server's database, encrypted with this server's
# own vault key exactly as vault.create_secret does, with the original ids (the id is part of what is encrypted). Then checks
# every value against the file by hash. Never prints a value.
#
#   copy/vault-restore.sh <unpacked backup folder>
set -euo pipefail
# The database container: Eternity's live one unless DB names another (the sandbox: DB=eternity-sbx-db).
DB="${DB:-eternity-db}"
f="$1/vault.json"; [ -s "$f" ] || { echo "no $f"; exit 1; }
python3 - "$f" <<'PY' | docker exec -i "$DB" psql -U supabase_admin -d postgres -qAt -v ON_ERROR_STOP=1
import json, sys
def lit(s): return 'null' if s is None else "'" + s.replace("'", "''") + "'"
print('begin;'); print('delete from vault.secrets;')
for r in json.load(open(sys.argv[1])):
    print(f"insert into vault.secrets (id, secret, name, description) values ({lit(r['id'])}::uuid, {lit(r['decrypted_secret'])}, "
          f"{lit(r['name'])}, {lit(r['description'] or '')});")
    print("update vault.secrets s set secret = encode(vault._crypto_aead_det_encrypt(message := convert_to(s.secret, 'utf8'), "
          "additional := convert_to(s.id::text, 'utf8'), key_id := 0, context := 'pgsodium'::bytea, nonce := s.nonce), 'base64') "
          f"where id = {lit(r['id'])}::uuid;")
print('commit;')
PY
docker exec "$DB" psql -U supabase_admin -d postgres -At -F '|' -c \
  "select name, encode(extensions.digest(coalesce(decrypted_secret, ''), 'sha256'), 'hex') from vault.decrypted_secrets" > /tmp/vault-have.$$
python3 - "$f" /tmp/vault-have.$$ <<'PY'
import hashlib, json, sys
want = {r['name']: hashlib.sha256((r['decrypted_secret'] or '').encode()).hexdigest() for r in json.load(open(sys.argv[1]))}
have = dict(l.strip().split('|', 1) for l in open(sys.argv[2]) if '|' in l)
bad = [n for n in want if have.get(n) != want[n]]
print(f'vault: {len(want) - len(bad)} of {len(want)} values restored and identical' + (f'; DIFFERENT: {bad}' if bad else ''))
sys.exit(1 if bad or len(have) != len(want) else 0)
PY
rc=$?; rm -f /tmp/vault-have.$$; exit $rc

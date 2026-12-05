#!/usr/bin/env python3
"""Laptop: copies the cloud project's vault secrets into Eternity's own database on Hostinger, re-encrypted with the new
server's own vault key (a dump would carry values only the cloud can decrypt). Same id, name and description; never prints a
value. Run after load.sh (and again at the switch).

    vault-copy.py <supabase management token file>
"""
import json, subprocess, sys, urllib.request

tok = open(sys.argv[1]).read().strip()
req = urllib.request.Request(
    'https://api.supabase.com/v1/projects/uiakimzaixtfcklqlwqz/database/query',
    data=json.dumps({'query': 'select id::text, name, description, decrypted_secret from vault.decrypted_secrets order by name'}).encode(),
    headers={'Authorization': f'Bearer {tok}', 'Content-Type': 'application/json', 'User-Agent': 'eternity-move'})
rows = json.load(urllib.request.urlopen(req))
def lit(s):
    return 'null' if s is None else "'" + s.replace("'", "''") + "'"
sql = ['\\set ON_ERROR_STOP on', 'begin;', 'delete from vault.secrets;']
for r in rows:
    # Made with the cloud's id from the start, then encrypted exactly as vault.create_secret does (the id is part of what is
    # encrypted, so it cannot be changed afterwards).
    sql.append(f"insert into vault.secrets (id, secret, name, description) values ({lit(r['id'])}::uuid, "
               f"{lit(r['decrypted_secret'])}, {lit(r['name'])}, {lit(r['description'] or '')});")
    sql.append("update vault.secrets s set secret = encode(vault._crypto_aead_det_encrypt(message := convert_to(s.secret, 'utf8'), "
               "additional := convert_to(s.id::text, 'utf8'), key_id := 0, context := 'pgsodium'::bytea, nonce := s.nonce), 'base64') "
               f"where id = {lit(r['id'])}::uuid;")
sql += ['commit;',
        "select count(*) || ' secrets, ' || count(*) filter (where decrypted_secret is not null) || ' readable' from vault.decrypted_secrets;"]
out = subprocess.run(['ssh', '-i', '/Users/tejashmishra/.ssh/quizspace_vps', 'root@62.72.29.5',
                      'docker exec -i eternity-db psql -U supabase_admin -d postgres -qAt'],
                     input='\n'.join(sql) + '\n', capture_output=True, text=True)
print(out.stdout.strip()); print(('psql said: ' + out.stderr.strip()[:600]) if out.stderr.strip() else '')
# Check: every value on the new server equals the cloud's (compared by hash, never shown).
import hashlib
want = {r['name']: hashlib.sha256((r['decrypted_secret'] or '').encode()).hexdigest() for r in rows}
got = subprocess.run(['ssh', '-i', '/Users/tejashmishra/.ssh/quizspace_vps', 'root@62.72.29.5',
                      "docker exec eternity-db psql -U supabase_admin -d postgres -At -F '|' -c "
                      "\"select name, encode(extensions.digest(coalesce(decrypted_secret,''), 'sha256'), 'hex') from vault.decrypted_secrets\""],
                     capture_output=True, text=True).stdout.split()
have = dict(x.split('|', 1) for x in got if '|' in x)
bad = [n for n in want if have.get(n) != want[n]]
print(f'vault check: {len(want) - len(bad)} of {len(want)} values identical to the cloud' + (f'; DIFFERENT: {bad}' if bad else ''))
sys.exit(1 if bad else 0)

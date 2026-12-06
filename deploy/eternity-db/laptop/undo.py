#!/usr/bin/env python3
"""Laptop: undo of switch.py. The 7 apps go back to the exact versions they ran before the switch (built with the cloud's
address), and the cloud is made writable again. Whatever was written on Hostinger after the switch is NOT carried back by
this: compare the two databases first and carry it over by hand if it matters.

Only meaningful while the cloud is still a faithful copy: once a schema change has been made on Hostinger (the first live
migration after the switch), going back to the cloud would lose it and this script must not be used. Restore from a backup
instead (README, "Restore a backup").

Tokens: ~/.config/eternity/cf (Cloudflare, account Eternitysaas) and ~/.config/eternity/sbp (Supabase), mode 600.

    undo.py --yes
"""
import json, os, subprocess, sys, urllib.request
if sys.argv[1:] != ['--yes']: sys.exit(__doc__)
CFG = os.path.expanduser('~/.config/eternity')
REPO = os.path.expanduser('~/Downloads/campustwinsystem')
# The last version of each Worker before the switch (2026-12-05 21:43 UTC); the switch deployed at 22:43 UTC.
BEFORE = {
    'tsnms-erp': '2fc79900-0ef1-4d12-9120-44e54d20b837',
    'eternity-hr': '9a56cebf-e8e3-4da1-b016-d883b7300e0d',
    'eternity-finance': '6bef4a88-0cfd-42fb-af50-63f9ea889cca',
    'eternity-alumni': 'e33a14fe-08ce-401c-b0bf-7201b9fe3d99',
    'eternity-desk': '67a9fc60-1060-4e86-bc97-d61bd4d9bfc6',
    'eternity-ops': '2897c5fd-1ef1-496c-9fb0-18b39fdab099',
    'eternity-placement': 'fb2b7b1a-116e-4fd3-b65c-d1f8ab3b04f0',
}
env = dict(os.environ, CLOUDFLARE_API_TOKEN=open(f'{CFG}/cf').read().strip(), CLOUDFLARE_ACCOUNT_ID='dae828deb36c7235d47873fe2a952d65')
wr = f'{REPO}/apps/hr/node_modules/.bin/wrangler'
failed = 0
for w, v in BEFORE.items():
    p = subprocess.run([wr, 'rollback', v, '--name', w, '-m', 'undo of the database move', '-y'], cwd=f'{REPO}/apps/hr', env=env, capture_output=True, text=True)
    failed += p.returncode != 0
    print(w, f'back to {v[:8]}' if p.returncode == 0 else 'ROLLBACK FAILED: ' + (p.stdout + p.stderr)[-300:])
tok = open(f'{CFG}/sbp').read().strip()
q = 'set default_transaction_read_only = off; alter database postgres reset default_transaction_read_only;'
req = urllib.request.Request('https://api.supabase.com/v1/projects/uiakimzaixtfcklqlwqz/database/query', data=json.dumps({'query': q}).encode(),
                             headers={'Authorization': f'Bearer {tok}', 'Content-Type': 'application/json', 'User-Agent': 'eternity-move'})
print('cloud:', urllib.request.urlopen(req).read().decode()[:200], '(writable again)')
sys.exit(1 if failed else 0)

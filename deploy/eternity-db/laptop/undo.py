#!/usr/bin/env python3
"""Laptop: undo of switch.py. The 7 apps back to the versions they ran before the switch (on the cloud's address) and the cloud
writable again. Whatever was written on Hostinger after the switch is NOT carried back by this: look at it first (compare the
two databases) and carry it over by hand if it matters.

    undo.py --yes
"""
import json, os, subprocess, sys, urllib.request
if sys.argv[1:] != ['--yes']: sys.exit(__doc__)
ET = '/private/tmp/claude-501/s/226608811202/scratchpad/et'
REPO = '/Users/tejashmishra/Downloads/campustwinsystem'
env = dict(os.environ, CLOUDFLARE_API_TOKEN=open(f'{ET}/.cf').read().strip(), CLOUDFLARE_ACCOUNT_ID='dae828deb36c7235d47873fe2a952d65')
wr = f'{REPO}/apps/hr/node_modules/.bin/wrangler'
for w in ['tsnms-erp', 'eternity-hr', 'eternity-finance', 'eternity-alumni', 'eternity-desk', 'eternity-ops', 'eternity-placement']:
    p = subprocess.run([wr, 'rollback', '--name', w, '-m', 'undo of the database move', '-y'], cwd=f'{REPO}/apps/hr', env=env, capture_output=True, text=True)
    print(w, 'rolled back' if p.returncode == 0 else 'ROLLBACK FAILED: ' + (p.stdout + p.stderr)[-300:])
tok = open(f'{ET}/.sbp').read().strip()
q = 'set default_transaction_read_only = off; alter database postgres reset default_transaction_read_only;'
req = urllib.request.Request('https://api.supabase.com/v1/projects/uiakimzaixtfcklqlwqz/database/query', data=json.dumps({'query': q}).encode(),
                             headers={'Authorization': f'Bearer {tok}', 'Content-Type': 'application/json', 'User-Agent': 'eternity-move'})
print('cloud:', urllib.request.urlopen(req).read().decode()[:200], '(writable again)')

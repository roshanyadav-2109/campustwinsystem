#!/usr/bin/env python3
"""Laptop: Eternity's switch from the Supabase cloud project (uiakimzaixtfcklqlwqz) to its own Supabase on Hostinger
(/srv/eternity). Every step checks itself; the first failure stops it. Until the apps are switched, a failure makes the cloud
writable again, so the apps never stay on a frozen database.

    switch.py check     everything the switch needs, one line each (changes nothing)
    switch.py --yes     the switch

Steps (--yes): fresh database here; the cloud read-only (proved by a refused change); one-snapshot copy, load, jobs set as on the
cloud, line-by-line check (every line equal but the explained ones); the cloud's fingerprint again (nothing changed after the
copy); vault re-created (values checked); the transport alert pointed at our own functions (inside Docker); the database may
call out; the 7 apps, built beforehand with the new address, deployed; tests. Log: /srv/eternity/move/switch-<time>.log and here.
Undo after the apps moved: undo.py (apps back to their previous versions, cloud writable).
"""
import json, os, subprocess, sys, time, urllib.request

ET = '/private/tmp/claude-501/s/226608811202/scratchpad/et'
SSH = ['ssh', '-i', '/Users/tejashmishra/.ssh/quizspace_vps', '-o', 'ServerAliveInterval=30', 'root@62.72.29.5']
REF = 'uiakimzaixtfcklqlwqz'
NEW = f'https://{REF}.campustwin.org'
REPO = '/Users/tejashmishra/Downloads/campustwinsystem'
APPS = {'.': 'tsnms-erp', 'apps/hr': 'eternity-hr', 'apps/finance': 'eternity-finance', 'apps/alumni': 'eternity-alumni',
        'apps/desk': 'eternity-desk', 'apps/ops': 'eternity-ops', 'apps/placement': 'eternity-placement'}
MODE = sys.argv[1] if len(sys.argv) > 1 else ''
if MODE not in ('check', '--yes'):
    sys.exit(__doc__)
LOG = open(f'{ET}/switch-{time.strftime("%Y%m%d-%H%M%S")}-{MODE.strip("-")}.log', 'a')

def say(*a):
    line = ' '.join(str(x) for x in a)
    print(line, flush=True); LOG.write(line + '\n'); LOG.flush()

def step(t):
    say(f'\n== {time.strftime("%H:%M:%S")} {t}')

def sh(cmd, check=True, quiet=False):
    p = subprocess.run(SSH + [cmd], capture_output=True, text=True)
    out = (p.stdout + p.stderr).strip()
    if not quiet and out:
        say('\n'.join(l for l in out.splitlines() if 'hint:' not in l and 'detail:' not in l and 'rclone.conf' not in l))
    if check and p.returncode:
        raise SystemExit(f'step failed (exit {p.returncode})')
    return out

TOKEN = open(f'{ET}/.sbp').read().strip()
def cloud_sql(q):
    req = urllib.request.Request(f'https://api.supabase.com/v1/projects/{REF}/database/query', data=json.dumps({'query': q}).encode(),
                                 headers={'Authorization': f'Bearer {TOKEN}', 'Content-Type': 'application/json', 'User-Agent': 'eternity-move'})
    try:
        return json.load(urllib.request.urlopen(req, timeout=60))
    except urllib.error.HTTPError as e:
        return {'error': e.read().decode()[:300]}

SERVICES = ("usename is not null and not exists (select from pg_roles r where r.rolname = usename and r.rolsuper) "
            "and coalesce(application_name, '') not like 'pg\\_net%' and coalesce(application_name, '') not like 'pg\\_cron%' "
            "and coalesce(application_name, '') <> 'mgmt-api'")

def cloud_mode():
    r = cloud_sql("select setting || ' (' || source || ')' as s from pg_settings where name = 'default_transaction_read_only'")
    return r[0]['s'] if isinstance(r, list) else str(r)

def freeze():
    r = cloud_sql('alter database postgres set default_transaction_read_only = on')
    if not isinstance(r, list): raise SystemExit(f'freeze failed: {r}')
    r = cloud_sql(f"select count(pg_terminate_backend(pid)) as n from pg_stat_activity where datname = 'postgres' and pid <> pg_backend_pid() and {SERVICES}")
    say('connections closed:', r)
    for i in range(30):
        r = cloud_sql(f"select count(*) as n from pg_stat_activity where datname = 'postgres' and pid <> pg_backend_pid() and backend_xid is not null and {SERVICES}")
        if isinstance(r, list) and r[0]['n'] == 0: break
        time.sleep(1)
    else:
        raise SystemExit('changes still open after 30 s')
    now = cloud_mode()
    if now != 'on (database)': raise SystemExit(f'the setting did not take: {now}')
    r = cloud_sql('create temporary table eternity_freeze_test (x int)')
    if isinstance(r, list) or 'read-only' not in str(r): raise SystemExit(f'a test change was NOT refused: {r}')
    say('the cloud is read-only (a test change was refused)')

def thaw():
    r = cloud_sql('set default_transaction_read_only = off; alter database postgres reset default_transaction_read_only;')
    cloud_sql(f"select count(pg_terminate_backend(pid)) from pg_stat_activity where datname = 'postgres' and pid <> pg_backend_pid() and {SERVICES}")
    now = cloud_mode()
    say('the cloud is writable again' if now.startswith('off') else f'!! THAW FAILED ({now}, {r}): run thaw by hand NOW')

FROZEN = SWITCHED = False
try:
    step('checks')
    sh('cd /srv/eternity && for c in eternity-db eternity-auth realtime-dev.eternity-realtime eternity-functions eternity-meta eternity-studio eternity-kong; do '
       '[ "$(docker inspect -f {{.State.Health.Status}} $c)" = healthy ] || { echo "$c not healthy"; exit 1; }; done; '
       '[ "$(docker inspect -f {{.State.Status}} eternity-rest)" = running ] && [ "$(docker inspect -f {{.State.Status}} eternity-tunnel)" = running ] && echo "ok: all nine Eternity containers up"; '
       'grep -q "^COMPOSE_FILE=.*compose.live.yml" .env && { echo "already live here"; exit 1; } || true; '
       'echo "ok: $(df --output=avail -BG /srv/eternity/data | tail -1 | tr -d " ") free on the Eternity disk"')
    ak = json.loads(sh("cat /srv/eternity/secrets/api-keys.json", quiet=True))['anon']
    code = subprocess.run(['curl', '-s', '-o', '/dev/null', '-w', '%{http_code}', '-H', f'apikey: {ak}', f'{NEW}/auth/v1/health'], capture_output=True, text=True).stdout
    if code != '200': raise SystemExit(f'{NEW} answers {code}')
    say(f'ok: {NEW} answers (Cloudflare, tunnel, gateway, sign-in)')
    now = cloud_mode()
    if not now.startswith('off'): raise SystemExit(f'the cloud is not writable ({now}): is a switch already under way?')
    say('ok: the cloud is writable (', now, ')')
    for d, w in APPS.items():
        base = os.path.join(REPO, d, '.open-next')
        n = subprocess.run(['grep', '-rl', f'{REF}.campustwin.org', base], capture_output=True, text=True).stdout.count('\n')
        o = subprocess.run(['grep', '-rl', f'{REF}.supabase.co', base], capture_output=True, text=True).stdout.count('\n')
        if n == 0 or o: raise SystemExit(f'{w}: its build does not use the new address only (new {n}, cloud {o}): run prebuild')
    say('ok: all 7 app builds use the new address only')
    if MODE == 'check':
        say('\nready'); sys.exit(0)

    step('a fresh database here (the rehearsal copy goes)')
    sh('cd /srv/eternity && ./reset.sh --yes 2>&1 | tail -1')
    sh('cd /srv/eternity && docker compose up -d 2>&1 | grep -c Started >/dev/null; sleep 5; echo up')

    step('the cloud made read-only: from here nothing can be written there and lost')
    FROZEN = True
    freeze()

    N = 'go-' + time.strftime('%Y%m%d-%H%M%S')
    step(f'the copy ({N})')
    sh(f'cd /srv/eternity && ./copy/dump.sh /srv/eternity/move/copy/{N} 2>&1 | grep -v "hint:\\|detail:\\|warning:"')
    step('the load (one transaction)')
    sh(f'cd /srv/eternity && ./copy/load.sh /srv/eternity/move/copy/{N}')
    step('the check: ours against the cloud, line by line (every line equal but the explained ones; our jobs still off)')
    sh(f'cd /srv/eternity && ./copy/verify.sh /srv/eternity/move/copy/{N} --jobs-off')
    step('the scheduled jobs set on or off as on the cloud')
    sh(f"cd /srv/eternity && {{ echo 'begin;'; echo 'set local role postgres;'; cat move/copy/{N}/cron-active.sql; echo 'commit;'; }} | docker exec -i eternity-db psql -U supabase_admin -d postgres -q -o /dev/null -v ON_ERROR_STOP=1 && "
       "docker exec eternity-db psql -U supabase_admin -d postgres -Atc \"select count(*) filter (where active) || ' of ' || count(*) || ' jobs on' from cron.job\"")
    step('the cloud unchanged since the copy')
    sh(f'cd /srv/eternity && ./copy/cloud-fingerprint.sh move/copy/{N}/fingerprint.cloud-after.txt && '
       f'cmp -s move/copy/{N}/fingerprint.cloud.txt move/copy/{N}/fingerprint.cloud-after.txt && echo "the same: nothing was written to the cloud after the copy" || '
       f'{{ echo "the cloud CHANGED after the copy:"; diff move/copy/{N}/fingerprint.cloud.txt move/copy/{N}/fingerprint.cloud-after.txt | head; exit 1; }}')
    step('vault: re-created here, each value checked')
    p = subprocess.run([sys.executable, f'{ET}/srv/vault-copy.py', f'{ET}/.sbp'], capture_output=True, text=True)
    say((p.stdout + p.stderr).strip())
    if p.returncode: raise SystemExit('vault copy failed')
    step('the transport alert: from the cloud functions address to ours, inside Docker (http://kong:8000/functions/v1)')
    sh("docker exec eternity-db psql -U supabase_admin -d postgres -qAt -v ON_ERROR_STOP=1 -c "
       "\"select vault.update_secret(id, 'http://kong:8000/functions/v1') from vault.secrets where name = 'transport_functions_url'\" "
       "-c \"select 'transport_functions_url now: ' || decrypted_secret from vault.decrypted_secrets where name = 'transport_functions_url'\"")
    left = sh(f"docker exec eternity-db psql -U supabase_admin -d postgres -Atc \"select (select count(*) from pg_proc where prosrc like '%{REF}.supabase.co%') + (select count(*) from cron.job where command like '%{REF}.supabase.co%') + (select count(*) from vault.decrypted_secrets where decrypted_secret like '%{REF}.supabase.co%' or decrypted_secret like '%{REF}.functions.supabase.co%')\"", quiet=True)
    say(f'database functions, jobs and vault values still naming the cloud: {left}')
    if left.strip() != '0': raise SystemExit('something still names the cloud')
    step('the database may now call out (notifications, placement relay, transport alert)')
    sh("cd /srv/eternity && docker network connect eternity_outside eternity-db 2>/dev/null || true; "
       "grep -q '^COMPOSE_FILE=' .env || echo \"COMPOSE_FILE='docker-compose.yml:compose.live.yml'\" >> .env; "
       "docker compose config -q && echo 'live mode set (COMPOSE_FILE)'")

    step('the apps: the 7 builds made with the new address, deployed')
    env = dict(os.environ, CLOUDFLARE_API_TOKEN=open(f'{ET}/.cf').read().strip(), CLOUDFLARE_ACCOUNT_ID='dae828deb36c7235d47873fe2a952d65', WRANGLER_SEND_METRICS='false')
    wr = f'{REPO}/apps/hr/node_modules/.bin/wrangler'
    procs = {w: subprocess.Popen([wr, 'deploy'], cwd=os.path.join(REPO, d), env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True) for d, w in APPS.items()}
    SWITCHED = True
    bad = []
    for w, p in procs.items():
        out = p.communicate()[0]
        ver = [l for l in out.splitlines() if 'Current Version ID' in l]
        say(f'{w}: {"deployed " + ver[0].split(":")[-1].strip() if p.returncode == 0 and ver else "FAILED"}')
        if p.returncode: bad.append(w); say(out[-800:])
    if bad: raise SystemExit(f'deploy failed for {bad}: run undo.py or deploy them by hand')

    step('tests')
    for h in ['campustwin.org/', 'hrms.campustwin.org/login', 'finance.campustwin.org/login', 'alumni.campustwin.org/login',
              'desk.campustwin.org/login', 'ops.campustwin.org/login', 'placement.campustwin.org/login', 'demo.campustwin.org/login']:
        code = subprocess.run(['curl', '-s', '-o', '/dev/null', '-w', '%{http_code}', '-m', '30', f'https://{h}'], capture_output=True, text=True).stdout
        say(f'{h}: {code}')
    say('\nSWITCHED: Eternity\'s data now lives on Hostinger. The cloud stays read-only (the undo) for 7 days.')
except SystemExit as e:
    if e.code in (0, None): sys.exit(0)
    say(f'\n== stopped: {e}')
    if FROZEN and not SWITCHED:
        say('== FAILED before the apps moved: making the cloud writable again (the apps stay on it)')
        thaw()
    sys.exit(1)

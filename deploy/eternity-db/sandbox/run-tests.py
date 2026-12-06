#!/usr/bin/env python3
"""Hostinger: runs the repository's SQL self-tests (scripts/test-*.sql) against the SANDBOX (never live), each in its own
transaction that is always rolled back, as scripts/dry-run.py did on the cloud. Prints one line per test and a summary, and
writes results.tsv next to the tests.

    run-tests.py <folder with test-*.sql> [name filter] [--only file,file] [--out results.tsv]

A test passes when it finishes without error, or when it ends by raising its own '..._PASSED' exception (some tests end that
way so that nothing can be kept). An error whose text contains SKIP is a skip (the sample data it needs is absent).
"""
import concurrent.futures as cf, glob, os, re, subprocess, sys, time
DB = os.environ.get('DB', 'eternity-sbx-db')
if DB == 'eternity-db': sys.exit('refusing: the self-tests run on the sandbox only')
folder = sys.argv[1]
pat = sys.argv[2] if len(sys.argv) > 2 and not sys.argv[2].startswith('--') else ''
files = sorted(f for f in glob.glob(os.path.join(folder, 'test-*.sql')) if pat in os.path.basename(f))
if '--only' in sys.argv: files = [os.path.join(folder, x) for x in sys.argv[sys.argv.index('--only') + 1].split(',')]
out_file = sys.argv[sys.argv.index('--out') + 1] if '--out' in sys.argv else os.path.join(folder, 'results.tsv')

def body(path):
    s = open(path, encoding='utf-8').read()
    s = re.sub(r'(?m)^\s*notify pgrst.*$', '', s)
    s = re.sub(r'(?mi)^\s*(begin|commit|rollback|end)\s*;\s*$', lambda m: '' if m.group(1).lower() != 'end' else m.group(0), s)
    return s

def run(path):
    sql = "\\set ON_ERROR_STOP on\nset statement_timeout = '180s';\nbegin;\n" + body(path) + "\nrollback;\n"
    t = time.time()
    try:
        p = subprocess.run(# Connected as postgres, the role the team ran them with on the cloud (the Management API is postgres, not a superuser):
        # Supabase skips the apps' event triggers (audit trail, write guards) for superusers, and many tests "reset role".
        ['docker', 'exec', '-i', DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-qAt', '-X'],
                           input=sql, capture_output=True, text=True, timeout=300)
        out, rc = (p.stderr or '') + (p.stdout or ''), p.returncode
    except subprocess.TimeoutExpired:
        out, rc = 'TIMEOUT after 300 s', 9
    secs = time.time() - t
    errs = [l for l in out.splitlines() if 'ERROR:' in l]
    err = errs[0].split('ERROR:', 1)[1].strip() if errs else ''
    if rc == 0 and not errs: verdict = 'PASS'
    elif re.search(r'[A-Z0-9_]*PASSED', err): verdict = 'PASS'
    elif 'SKIP' in err: verdict = 'SKIP'
    else: verdict = 'FAIL'
    if rc != 0 and not err: err = out.strip().splitlines()[-1] if out.strip() else f'exit {rc}'
    return os.path.basename(path), verdict, secs, err

results = []
# One at a time: many tests use the same sample school, and parallel transactions would block or fail on each other.
with cf.ThreadPoolExecutor(1) as ex:
    for name, verdict, secs, err in ex.map(run, files):
        results.append((name, verdict, secs, err))
        print(f'{verdict:4} {secs:6.1f}s {name}' + (f'  {err[:200]}' if verdict != 'PASS' else ''), flush=True)
with open(out_file, 'w') as f:
    for r in results: f.write('\t'.join([r[0], r[1], f'{r[2]:.1f}', r[3].replace('\t', ' ')]) + '\n')
n = {v: sum(1 for r in results if r[1] == v) for v in ('PASS', 'FAIL', 'SKIP')}
print(f"\n{len(results)} tests: {n['PASS']} pass, {n['FAIL']} fail, {n['SKIP']} skip")
sys.exit(1 if n['FAIL'] else 0)

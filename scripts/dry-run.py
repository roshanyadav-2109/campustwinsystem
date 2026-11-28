# Dry-run: a migration plus self-tests in one transaction, rolled back. Usage: python scripts/dry-run.py <migration.sql> <test.sql>...
import sys, os, json, subprocess, re
def body(path, strip_tx=True):
    s = open(path, encoding='utf-8').read()
    s = re.sub(r"(?m)^\s*notify pgrst.*$", "", s)
    s = re.sub(r"(?m)^\s*(begin|commit|rollback);\s*$", "", s)
    return s
q = "begin;\n" + "\n".join(body(p) for p in sys.argv[1:]) + "\nrollback;\n"
r = subprocess.run(['curl', '-s', '-m', '180', '-X', 'POST', f"https://api.supabase.com/v1/projects/{os.environ['SUPABASE_REF']}/database/query",
                    '-H', 'Authorization: Bearer ' + os.environ['SUPABASE_ACCESS_TOKEN'], '-H', 'Content-Type: application/json', '--data-binary', '@-'],
                   input=json.dumps({'query': q}), capture_output=True, text=True)
out = r.stdout.strip()
print('DRY RUN OK' if out.startswith('[') else 'DRY RUN FAILED: ' + out[:1500])

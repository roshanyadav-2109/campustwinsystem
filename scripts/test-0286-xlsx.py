# Builds three real .xlsx punch files with openpyxl and checks that the HR app's reader
# (apps/hr/src/lib/punch-file.ts, with read-excel-file) reads every punch time right.
# Run from the repo root: python scripts/test-0286-xlsx.py   (needs: pip install openpyxl; Node 22+)
import datetime as dt, os, subprocess, sys, tempfile, json
import openpyxl

d = tempfile.mkdtemp(prefix="punchxlsx")
wb = openpyxl.Workbook(); ws = wb.active
ws.append(["Employee Code", "Punch DateTime"])
ws.append([1001, dt.datetime(2026, 3, 2, 9, 5, 30)]); ws.append(["E12", dt.datetime(2026, 3, 2, 18, 10)]); ws.append([1001, dt.datetime(2026, 3, 3, 22, 0)])
wb.save(d + "/combined.xlsx")
wb = openpyxl.Workbook(); ws = wb.active
ws.append(["User ID", "Date", "Time"])
ws.append([7, dt.date(2026, 3, 2), dt.time(9, 0)]); ws.append([7, dt.date(2026, 3, 2), dt.time(17, 45, 10)]); ws.append([None, None, None]); ws.append([8, dt.datetime(2026, 3, 31), dt.time(6, 0)])
wb.save(d + "/split.xlsx")
wb = openpyxl.Workbook(); ws = wb.active
ws.append(["Code", "Stamp"]); ws.append(["A1", 46083.375]); ws.append(["A1", "02/03/2026 18:30"]); ws.append(["A2", "2026-03-02 09:00:00"]); ws.append(["A3", 46083.5])
wb.save(d + "/serial.xlsx")

js = """
import readXlsxFile from "read-excel-file/node";
import { tableToRows, readStamp } from "../src/lib/punch-file.ts";
const dir = process.argv[2], out = {};
for (const [f, stamp, time] of [["combined.xlsx", 1, -1], ["split.xlsx", 1, 2], ["serial.xlsx", 1, -1]]) {
  const rows = tableToRows(await readXlsxFile(dir + "/" + f));
  out[f] = rows.slice(1).map((r) => r[0] + " " + readStamp(r, stamp, time, "dmy"));
}
console.log(JSON.stringify(out));
"""
runner = os.path.join("apps", "hr", "scripts", "_punch_xlsx_check.mjs")
os.makedirs(os.path.dirname(runner), exist_ok=True)
open(runner, "w").write(js)
try:
    r = subprocess.run(["node", "--no-warnings", "_punch_xlsx_check.mjs", d], cwd=os.path.join("apps", "hr", "scripts"), capture_output=True, text=True)
finally:
    os.remove(runner)
    try: os.rmdir(os.path.dirname(runner))
    except OSError: pass
if r.returncode: print(r.stderr); sys.exit(1)
got = json.loads(r.stdout.strip().splitlines()[-1])
want = {
  "combined.xlsx": ["1001 2026-03-02T09:05:30+05:30", "E12 2026-03-02T18:10:00+05:30", "1001 2026-03-03T22:00:00+05:30"],
  "split.xlsx": ["7 2026-03-02T09:00:00+05:30", "7 2026-03-02T17:45:10+05:30", "8 2026-03-31T06:00:00+05:30"],
  "serial.xlsx": ["A1 2026-03-02T09:00:00+05:30", "A1 2026-03-02T18:30:00+05:30", "A2 2026-03-02T09:00:00+05:30", "A3 2026-03-02T12:00:00+05:30"],
}
assert got == want, (got, want)
print("XLSX_PUNCH_FILES_OK")

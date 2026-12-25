"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { readSpreadsheet, SpreadsheetError } from "@/lib/xlsx-read";
import { parseCsv } from "@/app/dashboard/students/manage/rules";
import { importStaff, type StaffImportRow } from "@/app/dashboard/settings/teachers/actions";
import { Btn } from "@/ui/parts";
import { Icon, Sign, StateButton } from "@/ui/kit";
import { FilePick } from "@/components/student/file-pick";
import type { StaffRole } from "@/lib/session";
import { GENDER_WORDS, parseGender } from "@/lib/gender";

const HEADERS = ["Full name", "Gender", "Role", "Employee code", "Email", "Phone"];
type Checked = { line: number; row: StaffImportRow; errors: string[] };

// The words people actually write in a sheet, turned into a role.
export function roleOf(raw: string): StaffRole | null {
  const s = raw.trim().toLowerCase();
  if (!s || /^(subject )?teacher|^tgt|^pgt|^prt|faculty|lecturer/.test(s)) return "subject_teacher";
  if (/class ?teacher/.test(s)) return "class_teacher";
  if (/principal|head ?(master|mistress)|headmaster|director/.test(s)) return "principal";
  if (/office|clerk|account|admin|reception|cashier/.test(s)) return "office";
  if (/driver|conductor|transport|attendant/.test(s)) return "transport";
  return null;
}
const norm = (h: string) => h.toLowerCase().replace(/[^a-z]/g, "");
const COL: Record<string, keyof StaffImportRow> = {
  fullname: "fullName", name: "fullName", staffname: "fullName", teachername: "fullName",
  gender: "gender", sex: "gender",
  role: "role", designation: "role", post: "role",
  employeecode: "employeeCode", empcode: "employeeCode", code: "employeeCode", employeeid: "employeeCode", staffid: "employeeCode",
  email: "email", emailaddress: "email", mail: "email",
  phone: "phone", mobile: "phone", phonenumber: "phone", mobileno: "phone", contact: "phone",
};

function check(cells: string[][]): { rows: Checked[]; problem: string | null } {
  if (!cells.length) return { rows: [], problem: "The file is empty." };
  const head = cells[0].map((h) => COL[norm(h ?? "")]);
  if (!head.includes("fullName")) return { rows: [], problem: "The first row should be the headings, including Full name. Download the template to see them." };
  if (!head.includes("gender")) return { rows: [], problem: `The file needs a "Gender" column. Write ${GENDER_WORDS} for every person.` };
  const seen = new Set<string>();
  const rows = cells.slice(1).map((c, i): Checked => {
    const get = (k: keyof StaffImportRow) => { const idx = head.indexOf(k); return idx >= 0 ? String(c[idx] ?? "").trim() : ""; };
    const errors: string[] = [];
    const fullName = get("fullName");
    if (!fullName) errors.push("Name is missing");
    const roleText = get("role");
    const role = roleOf(roleText);
    if (!role) errors.push(`Role "${roleText}" is not one of Teacher, Class teacher, Principal, Office, Transport`);
    const genderText = get("gender"), gender = parseGender(genderText);
    if (gender === "bad") errors.push(`Gender "${genderText}" should be ${GENDER_WORDS}`);
    else if (!gender) errors.push(`Gender is missing. Write ${GENDER_WORDS}`);
    const email = get("email").toLowerCase();
    if (email && !/^\S+@\S+\.\S+$/.test(email)) errors.push("Email does not look right");
    const code = get("employeeCode");
    const key = code ? `c:${code.toUpperCase()}` : email ? `e:${email}` : "";
    if (key) { if (seen.has(key)) errors.push("Appears twice in the file"); seen.add(key); }
    return { line: i + 2, row: { fullName, gender: gender && gender !== "bad" ? gender : "", role: role ?? "subject_teacher", employeeCode: code, email, phone: get("phone") }, errors };
  });
  return { rows, problem: rows.length ? null : "No staff rows were found under the headings." };
}

function downloadTemplate() {
  const blob = new Blob(["﻿" + HEADERS.join(",") + "\r\nAnita Sharma,Female,Teacher,T-014,anita@gmail.com,9876543210\r\n"], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = "staff-template.csv";
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

/** Add or update many staff from one Excel or CSV file, inside the side panel: the template, the file, what was read, then Import. */
export function StaffImport() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<Checked[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();

  async function choose(f: File | null) {
    setFile(f); setRows(null); setProblem(null); setDone(null);
    if (!f) return;
    if (f.size > 3 * 1024 * 1024) { setProblem("This file is too big. Import at most 1000 staff at a time."); return; }
    try {
      const res = check(await readSpreadsheet(f, parseCsv));
      if (res.problem) { setProblem(res.problem); return; }
      setRows(res.rows);
    } catch (e) {
      setProblem(e instanceof SpreadsheetError ? e.message : "We could not read this file. Check that it is an Excel or CSV file.");
    }
  }
  const good = rows?.filter((r) => !r.errors.length) ?? [];
  const bad = rows?.filter((r) => r.errors.length) ?? [];
  function run() {
    setProblem(null);
    start(async () => {
      const res = await importStaff(good.map((r) => r.row));
      if (!res.ok) { setProblem(res.error); return; }
      setRows(null); setFile(null);
      setDone([res.added && `${res.added} added`, res.updated && `${res.updated} updated`].filter(Boolean).join(", ") || "Nothing changed");
      router.refresh();
    });
  }
  return (
    <div className="space-y-6">
      <div>
        <p className="kc-label mb-2 font-semibold">1. Fill in the template</p>
        <Btn icon="download-simple" onClick={downloadTemplate}>Download template</Btn>
        <p className="mt-3">Or use your own sheet with these headings: {HEADERS.join(", ")}. For the role write Teacher, Class teacher, Principal, Office, Driver or Conductor. For gender write {GENDER_WORDS} (M and F work too).</p>
      </div>
      <div>
        <p className="kc-label mb-2 font-semibold">2. Choose the file</p>
        <FilePick file={file} label="Excel or CSV file" accept=".xlsx,.csv,text/csv,.xls" onPick={choose} disabled={pending} />
      </div>
      {problem && <p role="alert" className="kc-warn"><Icon name="warning-circle" size={18} />{problem}</p>}
      {done && <p role="status" className="kc-fine"><Sign kind="ok" size={18} />{done}</p>}
      {rows && (
        <div className="space-y-4">
          <p className="kc-label font-semibold">3. Import {good.length} staff</p>
          {bad.length > 0 && (
            <>
              <p className="kc-warn"><Icon name="warning-circle" size={18} />{bad.length} {bad.length === 1 ? "row has a problem and is" : "rows have a problem and are"} left out.</p>
              <div className="max-h-72 overflow-y-auto">
                <table className="kc-table w-full text-left"><thead><tr><th scope="col">Row</th><th scope="col">What to correct</th></tr></thead>
                  <tbody>{bad.slice(0, 200).map((r) => <tr key={r.line}><th scope="row">{r.line}</th><td>{r.row.fullName && <b className="block font-semibold">{r.row.fullName}</b>}{r.errors.join("; ")}</td></tr>)}</tbody></table>
              </div>
            </>
          )}
          <p>People already here, with the same employee code or email, are updated. An empty cell never removes anything.</p>
          <StateButton state={pending ? "working" : "ready"} ready={`Import ${good.length} staff`} working="Importing" done="Imported" disabled={!good.length} onClick={run} />
        </div>
      )}
    </div>
  );
}

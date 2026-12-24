"use client";
import { readSpreadsheet, SpreadsheetError } from "@/lib/xlsx-read";
import { useState, useTransition } from "react";
import { FilePick } from "@/components/student/file-pick";
import { Facts } from "@/components/student/record-list";
import { Btn, Note } from "@/ui/parts";
import { importStudentDetails } from "@/app/dashboard/students/manage/actions";
import { parseCsv } from "@/app/dashboard/students/manage/rules";
import { DETAILS_TEMPLATE, readDetails, type DetailsRow } from "@/app/dashboard/students/manage/details-rules";

function downloadTemplate() {
  const blob = new Blob(["﻿" + DETAILS_TEMPLATE.join(",") + "\r\n"], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = "student-details-template.csv";
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

// Add details to students already on the roll: admission no plus any of the
// profile columns. Empty cells leave what is saved alone.
export function DetailsUpload() {
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<DetailsRow[] | null>(null);
  const [columns, setColumns] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  async function choose(file: File | undefined) {
    setRows(null); setMsg(null);
    if (!file) return;
    try {
      const res = readDetails(await readSpreadsheet(file, parseCsv));
      if (res.problem) { setMsg({ ok: false, text: res.problem }); return; }
      if (res.rows.length > 3000) { setMsg({ ok: false, text: "Upload at most 3000 students at a time." }); return; }
      setRows(res.rows); setColumns(res.columns);
    } catch (e) {
      setMsg({ ok: false, text: e instanceof SpreadsheetError ? e.message : "We could not read this file. Check it is an Excel or CSV file." });
    }
  }
  const bad = rows?.filter((r) => r.errors.length) ?? [];
  const save = () => rows && start(async () => {
    const res = await importStudentDetails(rows);
    if (!res.ok) { setMsg({ ok: false, text: res.error }); return; }
    setRows(null);
    setMsg({ ok: true, text: `Details saved for ${res.updated} ${res.updated === 1 ? "student" : "students"}.${res.unknown.length ? ` Not found: ${res.unknown.slice(0, 10).join(", ")}${res.unknown.length > 10 ? ` and ${res.unknown.length - 10} more` : ""}.` : ""}` });
  });

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <p>One row for a student: the admission number, then any details to change, such as address, blood group, APAAR ID, PEN or Aadhaar. An empty cell changes nothing. Only the last 4 digits of Aadhaar are kept.</p>
        <Btn icon="download" onClick={downloadTemplate}>Download the template</Btn>
      </div>
      <FilePick label="Excel or CSV file" accept=".xlsx,.csv,text/csv" file={file} required disabled={pending} onPick={(f) => { setFile(f); void choose(f ?? undefined); }} />
      {rows && (
        <div className="space-y-4">
          <Facts facts={[["Students in the file", rows.length], ["Columns of details", columns.length], ["Rows with problems", bad.length || null]]} />
          {bad.length > 0 && <ul className="max-h-64 space-y-2 overflow-y-auto">{bad.slice(0, 100).map((r) => <li key={r.line}><b className="font-semibold">Line {r.line}, {r.admissionNo || "no admission no"}</b><span className="block">{r.errors.join("; ")}</span></li>)}</ul>}
          <Btn kind="primary" disabled={pending || bad.length > 0} onClick={save}>{pending ? "Saving" : "Save the details"}</Btn>
        </div>
      )}
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
    </div>
  );
}

"use client";
import { readSpreadsheet, SpreadsheetError } from "@/lib/xlsx-read";
import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FilePick } from "@/components/student/file-pick";
import { Notice, type Said } from "@/components/student/records";
import tb from "@/components/teacher/teacher.module.css";
import { Btn, Card, Fld, Note, Select } from "@/ui/parts";
import { Icon } from "@/ui/kit";
import { downloadXlsx } from "@/lib/xlsx";
import { genderLabel } from "@/lib/gender";
import { findExistingAdmissionNos, importStudents, studentsForEdit } from "@/app/dashboard/students/manage/actions";
import { parseCsv, readImport, templateCsv, TEMPLATE_HEADERS, type ImportRow, type SectionRef } from "@/app/dashboard/students/manage/rules";

const SHOW_MAX = 500;

function downloadTemplate() {
  // The BOM makes Excel open the file as UTF-8, so Hindi names survive.
  const blob = new Blob(["﻿" + templateCsv()], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "students-template.csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// Bulk upload: read a CSV in the browser, show every row with its problems,
// then add or update the good rows by admission no.
export function BulkUpload({ sections }: { sections: SectionRef[] }) {
  const inputId = useId(), router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [said, setSaid] = useState<Said>(null);
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const [cells, setCells] = useState<string[][]>([]);
  const [editSection, setEditSection] = useState("");
  const [fetching, setFetching] = useState(false);
  const [existing, setExisting] = useState<Set<string>>(new Set());
  const [problem, setProblem] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [pending, start] = useTransition();

  const labelOf = new Map(sections.map((s) => [s.id, s.label]));

  async function choose(file: File | undefined) {
    setRows(null);
    setProblem(null);
    setExisting(new Set());
    if (!file) return;
    setFileName(file.name);
    if (file.size > 5 * 1024 * 1024) { setProblem("This file is too big. Upload at most 2000 students at a time."); return; }
    setReading(true);
    try {
      const table = await readSpreadsheet(file, parseCsv);
      setCells(table);
      const result = readImport(table, sections);
      if (result.problem) { setProblem(result.problem); return; }
      if (result.rows.length > 2000) { setProblem("Upload at most 2000 students at a time."); return; }
      const good = result.rows.filter((r) => !r.errors.length).map((r) => r.admissionNo);
      const found = good.length ? await findExistingAdmissionNos(good) : [];
      setExisting(new Set(found.map((a) => a.toUpperCase())));
      setRows(result.rows);
    } catch (e) {
      setProblem(e instanceof SpreadsheetError ? e.message : "We could not read this file. Check it is an Excel or CSV file.");
    } finally {
      setReading(false);
    }
  }

  const good = rows?.filter((r) => !r.errors.length) ?? [];
  const bad = rows ? rows.length - good.length : 0;
  const updates = good.filter((r) => existing.has(r.admissionNo.toUpperCase())).length;
  // Rows with problems first, so they are the first thing the office sees.
  const shown = rows ? [...rows].sort((a, b) => Number(!a.errors.length) - Number(!b.errors.length) || a.line - b.line).slice(0, SHOW_MAX) : [];

  // The skipped rows as they were typed, with what is wrong, to fix and upload again.
  function downloadProblems() {
    const badRows = (rows ?? []).filter((r) => r.errors.length);
    if (!badRows.length || !cells.length) return;
    const width = Math.max(...cells.map((r) => r.length));
    const pad = (r: string[]) => Array.from({ length: width }, (_, i) => r[i] ?? "");
    downloadXlsx(`Students to fix ${fileName.replace(/\.[^.]+$/, "")}`, [...pad(cells[0]), "Problem"],
      badRows.map((r) => [...pad(cells[r.line - 1] ?? []), r.errors.join("; ")]), "To fix");
  }

  // This year's students of one class (or all) in the upload format: change them in Excel, upload it back.
  function downloadForEdit() {
    setProblem(null);
    setFetching(true);
    const sec = Number(editSection) || null;
    void studentsForEdit(sec).then((res) => {
      setFetching(false);
      if (!res.ok) { setProblem(res.error); return; }
      if (!res.rows.length) { setProblem("There are no current students there."); return; }
      const label = sec ? sections.find((x) => x.id === sec)?.label ?? "class" : "all classes";
      downloadXlsx(`Students ${label}`, [...TEMPLATE_HEADERS], res.rows, "Students");
    });
  }

  function runImport() {
    setProblem(null);
    start(async () => {
      const res = await importStudents(good);
      if (!res.ok) { setProblem(res.error); return; }
      const parts = [];
      if (res.added) parts.push(`${res.added} new ${res.added === 1 ? "student" : "students"} added`);
      if (res.updated) parts.push(`${res.updated} updated`);
      setSaid({ ok: true, text: `Upload finished: ${parts.join(", ")}.` });
      setRows(null); setFile(null); router.refresh();
    });
  }

  return (
    <>
      {problem && <div className="mb-5"><Note ok={false}>{problem}</Note></div>}
      {!rows ? (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Card title="New students">
            <div className="space-y-5">
              <p>One student in a row. Write the class like VIII-A and dates like 15/08/2012. Every student needs a gender: Male, Female, Other or Prefer not to say. A student whose admission number is already here is updated.</p>
              <Btn icon="download" onClick={downloadTemplate}>Download the template</Btn>
              <FilePick label="Excel or CSV file" accept=".csv,text/csv,.xlsx,.xls" file={file} required disabled={reading} onPick={(f) => { setFile(f); void choose(f ?? undefined); }} />
              {reading && <p role="status">Reading the file</p>}
            </div>
          </Card>
          <Card title="Change many at once">
            <div className="space-y-5">
              <p>Download the students, change them in Excel, then choose that file under New students.</p>
              <Fld label="Students of" htmlFor={inputId}><Select id={inputId} value={editSection} onChange={(e) => setEditSection(e.target.value)}><option value="">Every class</option>{sections.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</Select></Fld>
              <Btn icon="download" disabled={fetching} onClick={downloadForEdit}>{fetching ? "Preparing" : "Download to change"}</Btn>
            </div>
          </Card>
        </div>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <p className="mr-auto"><b className="font-semibold">{good.length - updates}</b> new, <b className="font-semibold">{updates}</b> to update{bad > 0 && <>, <b className="font-semibold text-[var(--k-alert)]">{bad}</b> with problems (left out)</>}</p>
            <Btn disabled={pending} onClick={() => { setRows(null); setFile(null); }}>Another file</Btn>
            {bad > 0 && <Btn icon="download" onClick={downloadProblems}>{`Download the ${bad} to correct`}</Btn>}
            <Btn kind="primary" disabled={!good.length || pending} onClick={runImport}>{pending ? "Importing" : `Import ${good.length} ${good.length === 1 ? "student" : "students"}`}</Btn>
          </div>
          <div className="overflow-x-auto">
            <table className={`w-full text-left ${tb.table}`}>
              <thead><tr><th>Line</th><th>Name</th><th>Admission no</th><th>Class</th><th className="max-lg:hidden">Born</th><th className="max-lg:hidden">Gender</th><th className="max-lg:hidden">Roll</th><th className="max-lg:hidden">Parent</th><th className="max-lg:hidden">Phone</th><th>What happens</th></tr></thead>
              <tbody>{shown.map((r) => (
                <tr key={r.line}>
                  <td className="tabular-nums">{r.line}</td><th scope="row" className="font-normal">{r.fullName}</th><td>{r.admissionNo}</td><td>{r.sectionId ? labelOf.get(r.sectionId) : r.sectionLabel}</td>
                  <td className="tabular-nums max-lg:hidden">{r.dob ? r.dob.split("-").reverse().join("/") : ""}</td><td className="max-lg:hidden">{genderLabel(r.gender)}</td><td className="tabular-nums max-lg:hidden">{r.rollNo ?? ""}</td>
                  <td className="max-lg:hidden">{r.parentName ? `${r.parentName}${r.relation ? ` (${r.relation})` : ""}` : ""}</td><td className="tabular-nums max-lg:hidden">{r.phone}</td>
                  <td>{r.errors.length ? <span className="kc-warn"><Icon name="warning-circle" size={18} />{r.errors.join("; ")}</span> : existing.has(r.admissionNo.toUpperCase()) ? "Updated" : "Added"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          {rows.length > SHOW_MAX && <p className="mt-3">The first {SHOW_MAX} of {rows.length} rows are shown. Every good row is imported.</p>}
        </>
      )}
      <Notice said={said} onClose={() => setSaid(null)} />
    </>
  );
}

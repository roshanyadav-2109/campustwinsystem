"use client";
import { useId, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { readSpreadsheet, SpreadsheetError } from "@/lib/xlsx-read";
import { downloadXlsx } from "@/lib/xlsx";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/field";
import { ExcelIcon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { parseCsv, readImport, TEMPLATE_HEADERS, type SectionRef } from "@/app/dashboard/students/manage/rules";
import { findExistingAdmissionNos, importStudents } from "@/app/dashboard/students/manage/actions";
import { importStaff } from "@/app/dashboard/settings/teachers/actions";
import { roleOf } from "@/components/manage/teachers/staff-import";
import { importBooks } from "@/app/dashboard/library/actions";
import { cleanBook } from "@/components/library/shared";
import { SPECS, SOURCES, mapFile, templateRows, type Kind, type Mapped, type Source } from "./specs";
import { ctImport, noteExistingImport } from "./actions";

type Outcome = { line: number; action: "new" | "update" | "same" | "error"; errors: string[] };
const SHOW = 400;
const ACTION_TEXT = { new: "New", update: "Will update", same: "Already there", error: "Problem" } as const;

function downloadCsv(name: string, headers: string[], example: string[]) {
  const q = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const blob = new Blob(["﻿" + headers.map(q).join(",") + "\r\n" + example.map(q).join(",") + "\r\n"], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

// Choose what to import and where the file comes from, check every row, then import the good ones.
export function ImportWizard({ kinds, sections }: { kinds: Kind[]; sections: SectionRef[] }) {
  const router = useRouter();
  const inputId = useId();
  const [kind, setKind] = useState<Kind>(kinds[0]);
  const [source, setSource] = useState<Source>("generic");
  const [fileName, setFileName] = useState("");
  const [mapped, setMapped] = useState<Mapped | null>(null);
  const [outcomes, setOutcomes] = useState<Outcome[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, start] = useTransition();
  const spec = useMemo(() => SPECS.find((s) => s.kind === kind)!, [kind]);
  const src = SOURCES.find((s) => s.id === source)!;

  function reset() { setMapped(null); setOutcomes(null); setProblem(null); setDone(null); setFileName(""); }

  // Students: the existing upload's own checks (readImport) on a sheet rebuilt with the template headings.
  function studentRows(m: Mapped) {
    const grid = [[...TEMPLATE_HEADERS] as string[], ...m.rows.map((r) => spec.columns.map((c) => r[c.key] ?? ""))];
    const res = readImport(grid, sections);
    return res.rows.map((x, i) => ({ ...x, line: m.rows[i]?.line ?? x.line }));
  }
  function staffRows(m: Mapped) {
    const seen = new Set<string>();
    return m.rows.map((r) => {
      const errors: string[] = [];
      if (!r.fullName) errors.push("Name is missing");
      const role = roleOf(r.role ?? "");
      if (!role) errors.push(`Role "${r.role}" is not one of Teacher, Class teacher, Principal, Office, Transport`);
      const email = (r.email ?? "").toLowerCase();
      if (email && !/^\S+@\S+\.\S+$/.test(email)) errors.push("Email does not look right");
      const key = r.employeeCode ? `c:${r.employeeCode.toUpperCase()}` : email ? `e:${email}` : "";
      if (key) { if (seen.has(key)) errors.push("Appears twice in the file"); seen.add(key); }
      return { line: r.line, errors, row: { fullName: r.fullName, role: role ?? "subject_teacher" as const, employeeCode: r.employeeCode ?? "", email, phone: r.phone ?? "" } };
    });
  }
  function bookRows(m: Mapped) {
    const seen = new Set<string>();
    return m.rows.map((r) => {
      const { book, errors } = cleanBook(r as unknown as Parameters<typeof cleanBook>[0]);
      if (book.accessionNo && seen.has(book.accessionNo)) errors.push("Accession no appears twice in the file");
      seen.add(book.accessionNo);
      return { line: r.line, book, errors };
    });
  }

  async function choose(file: File | undefined) {
    reset();
    if (!file) return;
    setFileName(file.name);
    if (file.size > 8 * 1024 * 1024) { setProblem("This file is too big. Split it into files of at most 2000 rows."); return; }
    setBusy(true);
    try {
      const m = mapFile(spec, await readSpreadsheet(file, parseCsv), source);
      setMapped(m);
      if (m.problem) { setProblem(m.problem); return; }
      let out: Outcome[];
      if (kind === "students") {
        const rows = studentRows(m);
        const good = rows.filter((r) => !r.errors.length).map((r) => r.admissionNo);
        const have = new Set((good.length ? await findExistingAdmissionNos(good) : []).map((a) => a.toUpperCase()));
        out = rows.map((r) => ({ line: r.line, errors: r.errors, action: r.errors.length ? "error" : have.has(r.admissionNo.toUpperCase()) ? "update" : "new" }));
      } else if (kind === "staff") {
        out = staffRows(m).map((r) => ({ line: r.line, errors: r.errors, action: r.errors.length ? "error" : "new" }));
      } else if (kind === "library") {
        out = bookRows(m).map((r) => ({ line: r.line, errors: r.errors, action: r.errors.length ? "error" : "new" }));
      } else {
        const res = await ctImport(kind, m.rows, false, source, file.name);
        if (!res.ok) { setProblem(res.error); return; }
        out = res.rows;
      }
      setOutcomes(out);
    } catch (e) {
      setProblem(e instanceof SpreadsheetError ? e.message : "We could not read this file. Please check it is an Excel or CSV file.");
    } finally {
      setBusy(false);
    }
  }

  const goodLines = new Set((outcomes ?? []).filter((o) => o.action !== "error").map((o) => o.line));
  const counts = { new: 0, update: 0, same: 0, error: 0 };
  for (const o of outcomes ?? []) counts[o.action]++;
  const toWrite = counts.new + counts.update;

  function run() {
    if (!mapped) return;
    setProblem(null);
    start(async () => {
      const rows = mapped.rows.filter((r) => goodLines.has(r.line));
      if (kind === "students") {
        const good = studentRows({ ...mapped, rows }).filter((r) => !r.errors.length);
        const res = await importStudents(good);
        if (!res.ok) { setProblem(res.error); return; }
        await noteExistingImport("students", source, fileName, mapped.rows.length, res.added, res.updated, counts.error);
        setDone(`${res.added} added, ${res.updated} updated${counts.error ? `, ${counts.error} skipped (problems)` : ""}.`);
      } else if (kind === "staff") {
        const res = await importStaff(staffRows({ ...mapped, rows }).filter((r) => !r.errors.length).map((r) => r.row));
        if (!res.ok) { setProblem(res.error); return; }
        await noteExistingImport("staff", source, fileName, mapped.rows.length, res.added, res.updated, counts.error);
        setDone(`${res.added} added, ${res.updated} updated${counts.error ? `, ${counts.error} skipped (problems)` : ""}.`);
      } else if (kind === "library") {
        const res = await importBooks(bookRows({ ...mapped, rows }).filter((r) => !r.errors.length).map((r) => r.book));
        if (!res.ok) { setProblem(res.error); return; }
        await noteExistingImport("library", source, fileName, mapped.rows.length, res.added, 0, counts.error);
        setDone(`${res.added} added, ${res.skipped} already in the catalogue (left as they are)${counts.error ? `, ${counts.error} skipped (problems)` : ""}.`);
      } else {
        const res = await ctImport(kind, rows, true, source, fileName);
        if (!res.ok) { setProblem(res.error); return; }
        setDone(`${res.added} added, ${res.updated} updated, ${res.unchanged} already there${res.failed || counts.error ? `, ${res.failed || counts.error} skipped (problems)` : ""}.`);
      }
      setOutcomes(null); setMapped(null);
      router.refresh();
    });
  }

  const display = spec.columns.filter((c) => c.required).slice(0, 4);
  const byLine = new Map((mapped?.rows ?? []).map((r) => [r.line, r]));
  const shown = outcomes ? [...outcomes].sort((a, b) => Number(a.action !== "error") - Number(b.action !== "error") || a.line - b.line).slice(0, SHOW) : [];
  const t = templateRows(spec);

  return (
    <Card>
      <CardHeader title="Import a file" />
      <CardBody>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="What are you importing?" htmlFor={`${inputId}-k`}>
            <Select required data-twin="import-kind" id={`${inputId}-k`} value={kind} onChange={(e) => { setKind(e.target.value as Kind); reset(); }}>
              {kinds.map((k) => <option key={k} value={k}>{SPECS.find((s) => s.kind === k)!.title}</option>)}
            </Select>
          </Field>
          <Field label="Where is the file from?" htmlFor={`${inputId}-s`} hint={src.note}>
            <Select required id={`${inputId}-s`} value={source} onChange={(e) => { setSource(e.target.value as Source); reset(); }}>
              {SOURCES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </Select>
          </Field>
        </div>

        <p className="mt-4 text-[14px] text-ink-900">{spec.what}</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[13px] text-ink-700">
          {spec.notes.map((n) => <li key={n}>{n}</li>)}
          <li>Columns: {spec.columns.map((c, i) => <span key={c.key}>{i ? ", " : ""}<span className={c.required ? "font-medium text-ink-900" : ""}>{c.label}</span></span>)} (the darker ones are needed).</li>
        </ul>
        <div className="mt-3 flex flex-wrap items-center gap-4 text-[13px]">
          <button type="button" onClick={() => downloadXlsx(`${kind}-template.xlsx`, t.headers, [t.example], "Template")} className="inline-flex items-center gap-1 font-medium text-[#2a5ee0] hover:underline"><ExcelIcon size={15} />Excel template</button>
          <button type="button" onClick={() => downloadCsv(`${kind}-template.csv`, t.headers, t.example)} className="font-medium text-[#2a5ee0] hover:underline">CSV template</button>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <label htmlFor={inputId} className="inline-flex h-10 cursor-pointer items-center rounded-sm border border-hair bg-panel px-4 text-[14px] font-medium text-ink-900 hover:bg-gold-100">Choose file</label>
          <input id={inputId} data-twin="import-file" type="file" accept=".csv,text/csv,.xlsx,.xls" className="sr-only" onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ""; }} />
          <span className="text-[13px] text-ink-500">{busy ? "Checking the file…" : fileName || "No file chosen"}</span>
        </div>

        {mapped && mapped.matched.length > 0 && (
          <details className="mt-3 text-[13px]" open={!!mapped.problem}>
            <summary className="cursor-pointer text-ink-700">How the file&apos;s columns were matched</summary>
            <ul className="mt-1 grid gap-x-6 gap-y-0.5 pl-1 sm:grid-cols-2">
              {mapped.matched.map((m) => <li key={m.key}><span className="text-ink-900">{m.label}</span>: <span className={m.header ? "text-ink-700" : "text-ink-500"}>{m.header ?? "not in the file"}</span></li>)}
            </ul>
            {mapped.ignored.length > 0 && <p className="mt-1 text-ink-500">Not used: {mapped.ignored.join(", ")}</p>}
          </details>
        )}

        {problem && <p role="alert" className="mt-3 text-[13px] font-medium text-down">{problem}</p>}
        {done && <p role="status" data-twin="import-done" className="mt-3 text-[13px] font-medium text-up">Import finished: {done}</p>}

        {outcomes && (
          <div className="mt-5" data-twin="import-preview">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[14px] text-ink-900">
                <span className="font-semibold tabular">{counts.new}</span> new <span className="font-semibold tabular">{counts.update}</span> to update
                {counts.same > 0 && <> <span className="tabular">{counts.same}</span> already there</>}
                {counts.error > 0 && <> <span className="font-semibold tabular text-down">{counts.error}</span> <span className="text-down">with problems, will be skipped</span></>}
              </p>
              <Button data-twin="import-run" disabled={!toWrite || pending} onClick={run}>{pending ? "Importing…" : `Import ${toWrite} ${toWrite === 1 ? "row" : "rows"}`}</Button>
            </div>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[720px] text-[13px]">
                <thead>
                  <tr className="text-left text-ink-700">
                    <th className="py-2 font-semibold">Line</th>
                    {display.map((c) => <th key={c.key} className="py-2 font-semibold">{c.label}</th>)}
                    <th className="py-2 font-semibold">Check</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((o) => (
                    <tr key={o.line} className={cn("border-t border-hair", o.action === "error" && "bg-down-soft")}>
                      <td className="py-1.5 tabular text-ink-900">{o.line}</td>
                      {display.map((c) => <td key={c.key} className="py-1.5 text-ink-900">{byLine.get(o.line)?.[c.key] || "—"}</td>)}
                      <td className="py-1.5">
                        {o.errors.length ? <ul className="space-y-0.5 font-medium text-down">{o.errors.map((e) => <li key={e}>{e}</li>)}</ul>
                          : <span className={o.action === "new" ? "font-medium text-up" : "text-ink-700"}>{ACTION_TEXT[o.action]}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {outcomes.length > SHOW && <p className="mt-2 text-[13px] text-ink-500">First {SHOW} of {outcomes.length} rows shown, problems first. All good rows are imported.</p>}
          </div>
        )}
      </CardBody>
    </Card>
  );
}

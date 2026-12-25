"use client";
import { useId, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { readSpreadsheet, SpreadsheetError } from "@/lib/xlsx-read";
import { downloadXlsx } from "@/lib/xlsx";
import { Btn } from "@/ui/parts";
import { Field, Select } from "@/components/ui/field";
import { FileName, Icon, Sign, StateButton } from "@/ui/kit";
import { FactBlocks, Facts, None, PanelButton, Records } from "@/components/student/record-list";
import { State } from "@/components/student/records";
import { FormGroup, SettingsHead, Views, Whole } from "@/components/settings/kit";
import { parseCsv, readImport, TEMPLATE_HEADERS, type SectionRef } from "@/app/dashboard/students/manage/rules";
import { findExistingAdmissionNos, importStudents } from "@/app/dashboard/students/manage/actions";
import { importStaff } from "@/app/dashboard/settings/teachers/actions";
import { GENDER_WORDS, parseGender } from "@/lib/gender";
import { roleOf } from "@/components/manage/teachers/staff-import";
import { importBooks } from "@/app/dashboard/library/actions";
import { cleanBook } from "@/components/library/shared";
import { SPECS, SOURCES, mapFile, templateRows, type Kind, type Mapped, type Source } from "./specs";
import { ctImport, noteExistingImport } from "./actions";

type Outcome = { line: number; action: "new" | "update" | "same" | "error"; errors: string[] };
const SHOW = 400;
const ACTION_TEXT = { new: "New", update: "Will be updated", same: "Already here", error: "Left out" } as const;
export type RunRow = { id: number; when: string; what: string; file: string; total: number; added: number; updated: number; failed: number };

function downloadCsv(name: string, headers: string[], example: string[]) {
  const q = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const blob = new Blob(["﻿" + headers.map(q).join(",") + "\r\n" + example.map(q).join(",") + "\r\n"], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

/** Bringing in a file, and the files brought in before. finance: where opening balances are brought in when Finance keeps the fees. */
export function ImportPage({ kinds, sections, runs, finance, children }: { kinds: Kind[]; sections: SectionRef[]; runs: RunRow[]; finance: string | null; children?: React.ReactNode }) {
  return (
    <div>
      <SettingsHead title="Data import" />
      {children}
      <Views label="Data import" items={[
        { id: "file", label: "Bring in a file", body: <>
          {kinds.length ? <ImportWizard kinds={kinds} sections={sections} /> : <None>There is nothing here that your role can bring in.</None>}
          {finance && <p className="mt-6">What families still owe from before is brought in through <a href={finance} className="underline underline-offset-2">Eternity Finance</a>.</p>}
        </> },
        { id: "before", label: "Earlier files", body: (
          <Records label="Earlier files" none="Nothing brought in yet."
            columns={[{ label: "What", width: "26%" }, { label: "When" }, { label: "File", wide: true }, { label: "Rows", align: "right" }, { label: "Added", align: "right" }, { label: "Updated", align: "right" }, { label: "Left out", align: "right" }]}
            rows={runs.map((r) => ({ id: r.id, name: r.what, cells: [r.what, r.when, r.file, r.total, r.added, r.updated, r.failed ? <State key="f" kind="act" word={String(r.failed)} /> : 0],
              body: <Facts facts={[["When", r.when], ["File", r.file], ["Rows", r.total], ["Added", r.added], ["Updated", r.updated], ["Left out", r.failed]]} /> }))} />
        ) },
      ]} />
    </div>
  );
}

// Choose what the file has and where it comes from, check every row, then bring in the good ones. Nothing is saved before the last step.
function ImportWizard({ kinds, sections }: { kinds: Kind[]; sections: SectionRef[] }) {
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
      const gender = parseGender(r.gender ?? "");
      if (gender === "bad") errors.push(`Gender "${r.gender}" should be ${GENDER_WORDS}`);
      else if (!gender) errors.push(`Gender is missing. Write ${GENDER_WORDS}`);
      const email = (r.email ?? "").toLowerCase();
      if (email && !/^\S+@\S+\.\S+$/.test(email)) errors.push("Email does not look right");
      const key = r.employeeCode ? `c:${r.employeeCode.toUpperCase()}` : email ? `e:${email}` : "";
      if (key) { if (seen.has(key)) errors.push("Appears twice in the file"); seen.add(key); }
      return { line: r.line, errors, row: { fullName: r.fullName, gender: gender && gender !== "bad" ? gender : "", role: role ?? "subject_teacher" as const, employeeCode: r.employeeCode ?? "", email, phone: r.phone ?? "" } };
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
        setDone(`${res.added} added, ${res.updated} updated${counts.error ? `, ${counts.error} left out` : ""}.`);
      } else if (kind === "staff") {
        const res = await importStaff(staffRows({ ...mapped, rows }).filter((r) => !r.errors.length).map((r) => r.row));
        if (!res.ok) { setProblem(res.error); return; }
        await noteExistingImport("staff", source, fileName, mapped.rows.length, res.added, res.updated, counts.error);
        setDone(`${res.added} added, ${res.updated} updated${counts.error ? `, ${counts.error} left out` : ""}.`);
      } else if (kind === "library") {
        const res = await importBooks(bookRows({ ...mapped, rows }).filter((r) => !r.errors.length).map((r) => r.book));
        if (!res.ok) { setProblem(res.error); return; }
        await noteExistingImport("library", source, fileName, mapped.rows.length, res.added, 0, counts.error);
        setDone(`${res.added} added, ${res.skipped} already in the catalogue (left as they are)${counts.error ? `, ${counts.error} left out` : ""}.`);
      } else {
        const res = await ctImport(kind, rows, true, source, fileName);
        if (!res.ok) { setProblem(res.error); return; }
        setDone(`${res.added} added, ${res.updated} updated, ${res.unchanged} already there${res.failed || counts.error ? `, ${res.failed || counts.error} left out` : ""}.`);
      }
      setOutcomes(null); setMapped(null);
      router.refresh();
    });
  }

  const display = spec.columns.filter((c) => c.required).slice(0, 4);
  const byLine = new Map((mapped?.rows ?? []).map((r) => [r.line, r]));
  const shown = outcomes ? [...outcomes].sort((a, b) => Number(a.action !== "error") - Number(b.action !== "error") || a.line - b.line).slice(0, SHOW) : [];
  const t = templateRows(spec);

  const rowsWord = (n: number) => `${n} ${n === 1 ? "row" : "rows"}`;
  return (
    <div>
      <FormGroup title="1. What it is">
        <Field label="What does the file have?" htmlFor={`${inputId}-k`}>
          <Select required data-twin="import-kind" id={`${inputId}-k`} value={kind} disabled={pending} onChange={(e) => { setKind(e.target.value as Kind); reset(); }}>{kinds.map((k) => <option key={k} value={k}>{SPECS.find((s) => s.kind === k)!.title}</option>)}</Select>
        </Field>
        <Field label="Where is it from?" htmlFor={`${inputId}-s`} hint={src.id === "generic" ? undefined : src.note}>
          <Select required id={`${inputId}-s`} value={source} disabled={pending} onChange={(e) => { setSource(e.target.value as Source); reset(); }}>{SOURCES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select>
        </Field>
      </FormGroup>
      <FormGroup title="2. The sheet">
        <Whole>
          <p>{spec.what}</p>
          {spec.notes.map((n) => <p key={n} className="mt-1">{n}</p>)}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Btn icon="download-simple" onClick={() => downloadXlsx(`${kind}-template.xlsx`, t.headers, [t.example], "Template")}>Empty sheet, Excel</Btn>
            <Btn icon="download-simple" onClick={() => downloadCsv(`${kind}-template.csv`, t.headers, t.example)}>Empty sheet, CSV</Btn>
            <PanelButton key={kind} label="See the headings" title={`Headings for ${spec.title.toLowerCase()}`} kind="quiet">
              <p className="mb-4">Your own sheet works too, if it has these headings. Common spellings are understood.</p>
              <table className="kc-table w-full text-left"><thead><tr><th scope="col">Heading</th><th scope="col">Such as</th><th scope="col" className="text-center">Needed</th></tr></thead>
                <tbody>{spec.columns.map((c, i) => <tr key={c.key}><th scope="row">{c.label}</th><td>{t.example[i]}</td><td className="text-center">{c.required && <Sign kind="ok" label="Needed" />}</td></tr>)}</tbody></table>
            </PanelButton>
          </div>
        </Whole>
      </FormGroup>
      <FormGroup title="3. The file">
        <Whole>
          <label htmlFor={inputId} className="flex min-h-[46px] max-w-[440px] cursor-pointer items-center gap-2.5 rounded-lg bg-panel px-3.5 hover:bg-[var(--k-sec2)] has-[+input:focus-visible]:outline-2 has-[+input:focus-visible]:outline-ink-900">
            {fileName ? <><span className="min-w-0 flex-1"><FileName name={fileName} /></span><span>Choose another</span></> : <><Icon name="upload-simple" size={18} />Choose an Excel or CSV file</>}
          </label>
          <input id={inputId} data-twin="import-file" type="file" accept=".csv,text/csv,.xlsx,.xls" className="sr-only" disabled={busy || pending} onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ""; }} />
          {busy && <p role="status" className="mt-3">Checking the file. Nothing is saved yet.</p>}
          {problem && <p role="alert" className="kc-warn mt-3"><Icon name="warning-circle" size={18} />{problem}</p>}
          {done && <p role="status" data-twin="import-done" className="kc-fine mt-3"><Sign kind="ok" size={18} />Finished. {done}</p>}
          {mapped && mapped.matched.length > 0 && (
            <div className="mt-3">
              <PanelButton key={fileName} label="How the columns were read" kind="quiet" startOpen={!!mapped.problem}>
                <table className="kc-table w-full text-left"><thead><tr><th scope="col">Heading</th><th scope="col">In your file</th></tr></thead>
                  <tbody>{mapped.matched.map((m) => <tr key={m.key}><th scope="row">{m.label}</th><td>{m.header ?? "Not in the file"}</td></tr>)}</tbody></table>
                {mapped.ignored.length > 0 && <p className="mt-4">Not used: {mapped.ignored.join(", ")}</p>}
              </PanelButton>
            </div>
          )}
        </Whole>
      </FormGroup>
      {outcomes && (
        <section data-twin="import-preview" aria-label="Check and bring in" className="pt-3">
          <div className="mb-4 flex flex-wrap items-center gap-4">
            <h2 className="t-h2 mr-auto text-ink-900">4. Look it over</h2>
            <StateButton data-twin="import-run" state={pending ? "working" : "ready"} ready={`Bring in ${rowsWord(toWrite)}`} working="Bringing in" done="Done" disabled={!toWrite} onClick={run} />
          </div>
          <FactBlocks facts={[["New", counts.new], ["Will be updated", counts.update], ["Already here", counts.same || null], ["Left out", counts.error ? <State key="e" kind="act" word={String(counts.error)} /> : null]]} />
          <div className="mt-5 overflow-x-auto">
            <table className="kc-table w-full min-w-[720px] text-left" aria-label="Rows of the file">
              <thead><tr><th scope="col" style={{ width: 80 }}>Row</th>{display.map((c) => <th key={c.key} scope="col">{c.label}</th>)}<th scope="col" style={{ width: "34%" }}>What happens</th></tr></thead>
              <tbody>{shown.map((o) => (
                <tr key={o.line}><th scope="row" className="tabular">{o.line}</th>{display.map((c) => <td key={c.key}>{byLine.get(o.line)?.[c.key]}</td>)}
                  <td>{o.errors.length ? <span className="kc-warn items-start"><Icon name="warning-circle" size={18} /><span>{o.errors.map((e) => <span key={e} className="block">{e}</span>)}</span></span> : ACTION_TEXT[o.action]}</td></tr>
              ))}</tbody>
            </table>
          </div>
          {outcomes.length > SHOW && <p className="mt-3">The first {SHOW} of {outcomes.length} rows, problems first. Every good row is brought in.</p>}
        </section>
      )}
    </div>
  );
}

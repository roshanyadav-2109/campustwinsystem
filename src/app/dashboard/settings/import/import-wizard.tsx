"use client";
import { useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { readSpreadsheet, SpreadsheetError } from "@/lib/xlsx-read";
import { downloadXlsx } from "@/lib/xlsx";
import { Btn } from "@/ui/parts";
import { Field, Select } from "@/components/ui/field";
import { FileName, Icon, Sign, StateButton } from "@/ui/kit";
import { FactBlocks, Facts, None, PanelButton, Records } from "@/components/student/record-list";
import { State } from "@/components/student/records";
import { FormGroup, SettingsHead, Views, Whole } from "@/components/settings/kit";
import { parseCsv, readImport, TEMPLATE_HEADERS, type ImportRow, type SectionRef } from "@/app/dashboard/students/manage/rules";
import { findExistingAdmissionNos, importStudents } from "@/app/dashboard/students/manage/actions";
import { importStaff, type StaffImportRow } from "@/app/dashboard/settings/teachers/actions";
import { GENDER_WORDS, parseGender } from "@/lib/gender";
import { roleOf } from "@/components/manage/teachers/staff-import";
import { importBooks } from "@/app/dashboard/library/actions";
import { phoneProblem, savedPhone } from "@/lib/phone";
import { cleanBook } from "@/components/library/shared";
import { PhotoBulkUpload } from "@/components/students/student-photo";
import { SPECS, SOURCES, squash, templateRows, type Kind, type KindSpec, type Source } from "./specs";
import {
  autoMatch, buildRows, countTargets, EXTRA, extraOf, fieldsFor, inParts, OUT, PERSON_KINDS, readSheet, rowMark, safeValue, staffMore, studentParts, unsavedExtras,
  type Row, type Sheet, type StudentParts,
} from "./match";
import { booksOnFile, ctImport, ctImportPart, historyRows, keepRows, openRun, runRows, saveMatching, staffDetails, studentsMore, whoHasLeft, type KeptRow, type Totals } from "./actions";

type Outcome = { line: number; action: "new" | "update" | "same" | "error"; errors: string[] };
type Item = Outcome & { row: Row; parts?: StudentParts; student?: ImportRow; staff?: StaffImportRow; book?: ReturnType<typeof cleanBook>["book"] };
type Report = Totals & { total: number; matched: number; extra: number; out: number; left: { line: number; reason: string }[]; notes: string[]; headings: string[]; raw: { line: number; raw: string[] }[] };
const SHOW = 200;
const ACTION_TEXT = { new: "New", update: "Will be updated", same: "Already here", error: "Left out" } as const;
export type RunRow = { id: number; when: string; what: string; file: string; total: number; added: number; updated: number; failed: number; same: number; columns: number[] | null };
export type Remembered = Record<string, Record<string, string>>;
// the order in which another software's records come in: what later files point at comes first
const ORDER: Kind[] = ["classes", "programmes", "subjects", "courses", "staff", "students", "past_classes", "left_students", "fee_heads", "opening_balances",
  "marks", "results", "student_other", "library", "hostel_rooms", "hostel_allocations", "routes", "riders"];

function downloadCsv(name: string, headers: string[], example: string[]) {
  const q = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const blob = new Blob(["\uFEFF" + headers.map(q).join(",") + "\r\n" + example.map(q).join(",") + "\r\n"], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}
const received = (headings: string[], rows: { line: number; raw: string[] }[]) =>
  downloadXlsx("what-we-received.xlsx", ["Row", ...headings], rows.map((r) => [r.line, ...r.raw]), "Received");
const leftOut = (headings: string[], rows: { line: number; reason: string; raw: string[] }[]) =>
  downloadXlsx("what-was-left-out.xlsx", ["Row", "Why", ...headings], rows.map((r) => [r.line, r.reason, ...r.raw]), "Left out");

/** Bringing in a file, and the files brought in before. finance: where opening balances are brought in when Finance keeps the fees. */
export function ImportPage({ kinds, sections, runs, brought, photos, remembered, finance, children }: {
  kinds: Kind[]; sections: SectionRef[]; runs: RunRow[]; brought: Record<string, number>; photos: number | null; remembered: Remembered; finance: string | null; children?: React.ReactNode;
}) {
  const [kind, setKind] = useState<Kind>(kinds[0]);
  return (
    <div>
      <SettingsHead title="Data import" />
      {children}
      <Views label="Data import" items={[
        { id: "file", label: "Bring in a file", body: <>
          {kinds.length > 1 && <Moving kinds={kinds} brought={brought} photos={photos} kind={kind} onPick={setKind} />}
          {kinds.length ? <ImportWizard key={kind} kind={kind} setKind={setKind} kinds={kinds} sections={sections} remembered={remembered} /> : <None>There is nothing here that your role can bring in.</None>}
          {finance && <p className="mt-6">What families still owe from before is brought in through <a href={finance} className="underline underline-offset-2">Eternity Finance</a>.</p>}
        </> },
        { id: "before", label: "Earlier files", body: <Earlier runs={runs} /> },
      ]} />
    </div>
  );
}

function Moving({ kinds, brought, photos, kind, onPick }: { kinds: Kind[]; brought: Record<string, number>; photos: number | null; kind: Kind; onPick: (k: Kind) => void }) {
  const list = ORDER.filter((k) => kinds.includes(k));
  const cell = "flex min-h-[52px] items-center gap-3 rounded-lg border border-[#e3e5e4] px-3.5 py-2 text-left";
  return (
    <section aria-label="Moving from another software" className="mb-8">
      <h2 className="t-h2 mb-3 text-ink-900">Moving from another software</h2>
      <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {list.map((k, i) => (
          <li key={k}>
            <button type="button" aria-pressed={k === kind} onClick={() => onPick(k)} className={`${cell} w-full cursor-pointer hover:bg-panel ${k === kind ? "border-ink-900" : ""}`}>
              <span className="tabular w-5 shrink-0">{brought[k] ? <Sign kind="ok" label="Brought in" /> : i + 1}</span>
              <span className="min-w-0 flex-1">{SPECS.find((s) => s.kind === k)!.title}{brought[k] ? <span className="tabular block text-[12.5px]">{brought[k].toLocaleString("en-IN")} records</span> : null}</span>
            </button>
          </li>
        ))}
        {photos !== null && (
          <li className={cell}>
            <span className="tabular w-5 shrink-0">{photos ? <Sign kind="ok" label="Brought in" /> : list.length + 1}</span>
            <span className="min-w-0 flex-1">Student photos{photos ? <span className="tabular block text-[12.5px]">{photos.toLocaleString("en-IN")} students</span> : null}</span>
            <PanelButton label="Upload" title="Upload student photos" kind="quiet" size={28}><PhotoBulkUpload /></PanelButton>
          </li>
        )}
      </ol>
    </section>
  );
}

function Earlier({ runs }: { runs: RunRow[] }) {
  return (
    <Records label="Earlier files" none="Nothing brought in yet."
      columns={[{ label: "What", width: "26%" }, { label: "When" }, { label: "File", wide: true }, { label: "Rows", align: "right" }, { label: "Added", align: "right" }, { label: "Updated", align: "right" }, { label: "Left out", align: "right" }]}
      rows={runs.map((r) => ({ id: r.id, name: r.what, cells: [r.what, r.when, r.file, r.total, r.added, r.updated, r.failed ? <State key="f" kind="act" word={String(r.failed)} /> : 0],
        body: <>
          <Facts facts={[["When", r.when], ["File", r.file], ["Rows", r.total], ["Added", r.added], ["Updated", r.updated], ["Already here", r.same || null], ["Left out", r.failed],
            ["Columns matched", r.columns?.[0]], ["Columns kept as extra", r.columns?.[1]], ["Columns left out by choice", r.columns?.[2]]]} />
          {r.columns && <Downloads run={r.id} />}
        </> }))} />
  );
}

function Downloads({ run }: { run: number }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function get(onlyLeft: boolean) {
    setBusy(true); setProblem(null);
    let headings: string[] = [];
    const rows: { line: number; raw: string[]; reason: string; outcome: string }[] = [];
    for (let after = 0; ;) {
      const res = await runRows(run, after);
      if (!res.ok) { setProblem(res.error); setBusy(false); return; }
      headings = res.headings;
      rows.push(...res.rows.map((x) => ({ line: x.line, raw: x.raw, reason: x.note ?? "", outcome: x.outcome })));
      if (res.rows.length < 1000) break;
      after = res.rows[res.rows.length - 1].line;
    }
    setBusy(false);
    const wanted = onlyLeft ? rows.filter((r) => r.outcome === "error") : rows;
    if (!wanted.length) { setProblem(onlyLeft ? "Nothing was left out." : "The rows are shown only to the office and whoever brought the file in."); return; }
    if (onlyLeft) leftOut(headings, wanted); else received(headings, wanted);
  }
  return (
    <div className="mt-4 flex flex-wrap gap-2">
      <Btn icon="download-simple" disabled={busy} onClick={() => void get(false)}>What we received</Btn>
      <Btn icon="download-simple" disabled={busy} onClick={() => void get(true)}>What was left out</Btn>
      {problem && <p role="status" className="w-full">{problem}</p>}
    </div>
  );
}

function staffItems(rows: Row[]): Item[] {
  const seen = new Set<string>();
  return rows.map((row) => {
    const r = row.v, errors: string[] = [];
    if (!r.fullName) errors.push("Name is missing");
    const role = roleOf(r.role ?? "");
    if (!role) errors.push(`Role "${r.role ?? ""}" is not one of Teacher, Class teacher, Principal, Office, Transport`);
    const gender = parseGender(r.gender ?? "");
    if (gender === "bad") errors.push(`Gender "${r.gender}" should be ${GENDER_WORDS}`);
    else if (!gender) errors.push(`Gender is missing. Write ${GENDER_WORDS}`);
    const email = (r.email ?? "").toLowerCase();
    if (email && !/^\S+@\S+\.\S+$/.test(email)) errors.push("Email does not look right");
    const key = r.employeeCode ? `c:${r.employeeCode.toUpperCase()}` : email ? `e:${email}` : "";
    if (key) { if (seen.has(key)) errors.push("Appears twice in the file"); seen.add(key); }
    return { line: row.line, row, errors, action: errors.length ? "error" as const : "new" as const,
      staff: { fullName: r.fullName ?? "", gender: gender && gender !== "bad" ? gender : "", role: role ?? "subject_teacher" as const, employeeCode: r.employeeCode ?? "", email, phone: r.phone ?? "" } };
  });
}

const dbRow = (i: Item) => ({ line: i.line, ...i.row.v });

// Read the file, say what every row would do. Nothing is saved.
async function checkRows(spec: KindSpec, rows: Row[], sections: SectionRef[], source: Source, fileName: string): Promise<Item[] | string> {
  const kind = spec.kind;
  if (kind === "students") {
    const parts = rows.map((r) => studentParts(spec, r));
    const read = readImport([[...TEMPLATE_HEADERS] as string[], ...parts.map((p) => p.base)], sections);
    const by = new Map(read.rows.map((x) => [x.line - 2, x]));
    const good = read.rows.filter((r) => !r.errors.length).map((r) => r.admissionNo);
    const have = new Set<string>(), left = new Set<string>();
    for (const some of inParts(good, 5000)) {
      for (const a of await findExistingAdmissionNos(some)) have.add(a.toUpperCase());
      for (const a of await whoHasLeft(some)) left.add(a);
    }
    return rows.map((row, n) => {
      const x = by.get(n);
      const errors = x ? [...x.errors] : ["Name is missing"];
      const adm = (x?.admissionNo ?? "").toUpperCase();
      if (!errors.length && left.has(adm)) errors.push("This student has left. Bring them back first");
      return { line: row.line, row, parts: parts[n], student: x ? { ...x, line: row.line } : undefined, errors, action: errors.length ? "error" : have.has(adm) ? "update" : "new" };
    });
  }
  if (kind === "staff") return staffItems(rows);
  if (kind === "library") {
    const seen = new Set<string>();
    const items = rows.map((row): Item => {
      const { book, errors } = cleanBook(row.v as unknown as Parameters<typeof cleanBook>[0]);
      if (book.accessionNo && seen.has(book.accessionNo)) errors.push("Accession no appears twice in the file");
      seen.add(book.accessionNo);
      return { line: row.line, row, book, errors, action: errors.length ? "error" : "new" };
    });
    const have = new Set<string>();
    for (const some of inParts(items.map((i) => i.book!.accessionNo), 5000)) for (const a of await booksOnFile(some)) have.add(a);
    return items.map((i) => (i.action === "new" && have.has(i.book!.accessionNo) ? { ...i, action: "same" } : i));
  }
  if (kind === "student_other") {
    const have = new Set<string>();
    for (const some of inParts(rows.map((r) => r.v.admission_no ?? "").filter(Boolean), 5000)) for (const a of await findExistingAdmissionNos(some)) have.add(a.toUpperCase());
    return rows.map((row) => {
      const adm = row.v.admission_no ?? "";
      const errors = !adm ? ["Admission no is missing"] : have.has(adm.toUpperCase()) ? [] : [`No student with admission no ${adm}`];
      return { line: row.line, row, errors, action: errors.length ? "error" : "update" };
    });
  }
  // gender and phone as we save them; a gender we cannot read is kept as an extra detail, not lost
  if (kind === "left_students") {
    for (const r of rows) {
      const g = parseGender(r.v.gender ?? "");
      if (g === "bad") { r.extras.push(extraOf(r.from.gender, r.v.gender)); delete r.v.gender; } else if (g) r.v.gender = g;
      if (r.v.phone && !phoneProblem(r.v.phone)) r.v.phone = savedPhone(r.v.phone) ?? r.v.phone;
    }
  }
  const outcomes = new Map<number, Outcome>();
  const plainRows = rows.map((r) => ({ line: r.line, ...r.v }));
  for (const some of inParts(plainRows, kind === "left_students" || kind === "past_classes" ? 500 : 1000)) {
    const res = kind === "left_students" || kind === "past_classes" ? await historyRows(kind, some, false) : await ctImport(kind, some, false, source, fileName);
    if (!res.ok) return res.error;
    for (const o of res.rows) outcomes.set(o.line, o);
  }
  return rows.map((row) => ({ row, ...(outcomes.get(row.line) ?? { line: row.line, action: "error" as const, errors: ["This row could not be checked"] }) }));
}

// Choose what the file has and where it comes from, match the columns, check every row, then bring in the good ones.
function ImportWizard({ kind, setKind, kinds, sections, remembered }: { kind: Kind; setKind: (k: Kind) => void; kinds: Kind[]; sections: SectionRef[]; remembered: Remembered }) {
  const router = useRouter();
  const inputId = useId();
  const [source, setSource] = useState<Source>("generic");
  const [fileName, setFileName] = useState("");
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [targets, setTargets] = useState<string[]>([]);
  const [items, setItems] = useState<Item[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState("");
  const [pending, start] = useTransition();
  const latest = useRef(0);
  const spec = useMemo(() => SPECS.find((s) => s.kind === kind)!, [kind]);
  const src = SOURCES.find((s) => s.id === source)!;
  const person = PERSON_KINDS.includes(kind);
  useEffect(() => () => { latest.current++; }, []);

  function reset() { latest.current++; setSheet(null); setItems(null); setProblem(null); setReport(null); setFileName(""); setStep(""); }

  async function check(s: Sheet, t: string[], file: string) {
    const mine = ++latest.current;
    setItems(null); setProblem(null); setBusy(true);
    try {
      const built = buildRows(spec, s, t);
      const out = built.problem ?? await checkRows(spec, built.rows, sections, source, file);
      if (mine !== latest.current) return;
      if (typeof out === "string") setProblem(out); else setItems(out);
    } finally {
      if (mine === latest.current) setBusy(false);
    }
  }

  async function choose(file: File | undefined) {
    reset();
    if (!file) return;
    setFileName(file.name);
    if (file.size > 40 * 1024 * 1024) { setProblem("This file is too big. Save it as CSV and try again."); return; }
    setBusy(true);
    try {
      const s = readSheet(await readSpreadsheet(file, parseCsv));
      if (!s.headings.length) { setProblem("The file is empty."); return; }
      if (s.headings.length > 400) { setProblem("This file has more than 400 columns."); return; }
      const t = autoMatch(spec, s.headings, source, remembered[`${kind}|${source}`]);
      setSheet(s); setTargets(t);
      await check(s, t, file.name);
    } catch (e) {
      setProblem(e instanceof SpreadsheetError ? e.message : "We could not read this file. Please check it is an Excel or CSV file.");
    } finally {
      setBusy(false);
    }
  }

  function change(at: number, to: string) {
    if (!sheet) return;
    // a field takes one column: the one that had it is kept instead
    const next = targets.map((t, i) => (i === at ? to : t === to && to !== EXTRA && to !== OUT ? EXTRA : t));
    setTargets(next);
    void check(sheet, next, fileName);
  }

  const counts = { new: 0, update: 0, same: 0, error: 0 };
  for (const o of items ?? []) counts[o.action]++;
  const toWrite = counts.new + counts.update;

  // one part of the file: save the good rows the usual way, then keep every row as it was received
  async function bringPart(run: number, part: Item[], twice: Set<string>, notes: string[]): Promise<Totals | string> {
    const good = part.filter((i) => i.action !== "error");
    const kept: KeptRow[] = part.map((i) => ({ line: i.line, raw: i.row.raw, outcome: i.action, note: i.errors.join(". ") || undefined }));
    const keep = new Map(kept.map((k) => [k.line, k]));
    if (kind === "students") {
      if (good.length) {
        const res = await importStudents(good.map((i) => i.student!));
        if (!res.ok) return res.error;
        const unsaved = new Map<number, string[]>();
        const more = good.filter((i) => i.parts!.hasMore);
        for (const some of inParts(more.map((i) => ({ line: i.line, ...i.parts!.more })), 200)) {
          const m = await studentsMore(some);
          if (!m.ok) return m.error;
          for (const o of m.rows) {
            unsaved.set(o.line, o.unsaved ?? []);
            for (const n of o.notes ?? []) notes.push(n);
          }
        }
        for (const i of good) {
          const k = keep.get(i.line)!;
          const own = i.parts!.notes;
          notes.push(...own);
          k.note = own.join(". ") || undefined;
          k.who = { admission_no: i.student!.admissionNo };
          k.extras = [...i.parts!.extras, ...unsavedExtras(i.parts!, unsaved.get(i.line) ?? [])];
        }
      }
    } else if (kind === "staff") {
      if (good.length) {
        const res = await importStaff(good.map((i) => i.staff!));
        if (!res.ok) return res.error;
        const details = good.map((i) => ({ i, more: staffMore(i.row), who: { employee_code: i.staff!.employeeCode, email: i.staff!.email, full_name: i.staff!.fullName.trim(), phone: savedPhone(i.staff!.phone) ?? "" } }));
        const some = details.filter((d) => d.more.qualification || d.more.appointment || d.more.joined_on);
        if (some.length) {
          const m = await staffDetails(some.map((d) => ({ ...d.who, qualification: d.more.qualification, appointment: d.more.appointment, joined_on: d.more.joined_on })));
          if (!m.ok) return m.error;
        }
        for (const d of details) { const k = keep.get(d.i.line)!; k.who = d.who; k.extras = d.more.extras; }
      }
    } else if (kind === "library") {
      const fresh = good.filter((i) => i.action === "new");
      if (fresh.length) {
        const res = await importBooks(fresh.map((i) => i.book!));
        if (!res.ok) return res.error;
      }
    } else if (kind !== "student_other") {
      if (good.length) {
        const res = kind === "left_students" || kind === "past_classes"
          ? await historyRows(kind, good.map(dbRow), true)
          : await ctImportPart(run, kind, good.map(dbRow), source, fileName);
        if (!res.ok) return res.error;
        for (const o of res.rows) { const k = keep.get(o.line); if (k) { k.outcome = o.action; k.note = o.errors.join(". ") || undefined; } }
      }
    }
    if (person && kind !== "students" && kind !== "staff") {
      for (const i of good) {
        const k = keep.get(i.line)!;
        const adm = i.row.v.admission_no ?? "";
        k.who = { admission_no: adm };
        k.extras = i.row.extras;
        k.entry = kind === "past_classes" ? i.row.v.academic_year : twice.has(adm.toUpperCase()) ? `Line ${rowMark(i.row.raw)}` : "";
      }
    }
    const res = await keepRows(run, kept);
    return res.ok ? res.totals : res.error;
  }

  function bring() {
    if (!items || !sheet) return;
    setProblem(null);
    start(async () => {
      const columns = countTargets(targets);
      const map = Object.fromEntries(sheet.headings.map((h, i) => [squash(h), targets[i]]).filter(([h]) => h));
      const opened = await openRun(kind, source, fileName, items.length, sheet.headings, { ...columns, map });
      if (!opened.ok) { setProblem(opened.error); return; }
      await saveMatching(kind, source, map);
      // a student with several lines in one file keeps each as its own entry
      const seen = new Set<string>(), twice = new Set<string>();
      if (kind === "student_other") for (const i of items) { const a = (i.row.v.admission_no ?? "").toUpperCase(); if (seen.has(a)) twice.add(a); seen.add(a); }
      const notes: string[] = [];
      let totals: Totals = { added: 0, updated: 0, same: 0, failed: 0 }, done = 0;
      for (const part of inParts(items, kind === "staff" ? 40 : 300, 350_000)) {
        setStep(`${done} of ${items.length} rows`);
        const res = await bringPart(opened.run, part, twice, notes);
        if (typeof res === "string") { setStep(""); setProblem(`${res}${done ? ` The first ${done} rows are saved. Choose the same file again to finish.` : ""}`); router.refresh(); return; }
        totals = res; done += part.length;
      }
      setStep("");
      setReport({ ...totals, ...columns, total: items.length, headings: sheet.headings, raw: items.map((i) => ({ line: i.line, raw: i.row.raw })),
        left: items.filter((i) => i.action === "error").map((i) => ({ line: i.line, reason: i.errors.join(". ") })), notes: [...new Set(notes)] });
      setItems(null); setSheet(null);
      router.refresh();
    });
  }

  const fields = useMemo(() => fieldsFor(spec), [spec]);
  const display = spec.columns.filter((c) => c.required).slice(0, 4);
  const shown = items ? [...items].sort((a, b) => Number(a.action !== "error") - Number(b.action !== "error") || a.line - b.line).slice(0, SHOW) : [];
  const t = templateRows(spec);
  const keepWord = person ? "Keep as extra detail" : "Keep with this file";

  const rowsWord = (n: number) => `${n} ${n === 1 ? "row" : "rows"}`;
  return (
    <div>
      <FormGroup title="1. What it is">
        <Field label="What does the file have?" htmlFor={`${inputId}-k`}>
          <Select required data-twin="import-kind" id={`${inputId}-k`} value={kind} disabled={pending} onChange={(e) => setKind(e.target.value as Kind)}>{kinds.map((k) => <option key={k} value={k}>{SPECS.find((s) => s.kind === k)!.title}</option>)}</Select>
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
              <p className="mb-4">Your own sheet works too. Any heading of yours can be matched by hand.</p>
              <table className="kc-table w-full text-left"><thead><tr><th scope="col">Heading</th><th scope="col">Such as</th><th scope="col" className="text-center">Needed</th></tr></thead>
                <tbody>{fields.filter((f) => !f.key.startsWith("@")).map((f) => <tr key={f.key}><th scope="row">{f.label}</th><td>{t.example[spec.columns.findIndex((c) => c.key === f.key)] ?? ""}</td><td className="text-center">{f.required && <Sign kind="ok" label="Needed" />}</td></tr>)}</tbody></table>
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
          {step && <p role="status" className="mt-3">Bringing in. {step}. Keep this page open.</p>}
          {problem && !sheet && <p role="alert" className="kc-warn mt-3"><Icon name="warning-circle" size={18} />{problem}</p>}
        </Whole>
      </FormGroup>
      {report && <Finished report={report} person={person} />}
      {sheet && (
        <section aria-label="Match the columns" className="pt-3">
          <h2 className="t-h2 mb-3 text-ink-900">4. Match the columns</h2>
          {problem && <p role="alert" className="kc-warn mb-3"><Icon name="warning-circle" size={18} />{problem}</p>}
          <div className="grid max-h-[480px] gap-2 overflow-y-auto sm:grid-cols-2 xl:grid-cols-3">
            {sheet.headings.map((h, i) => {
              const sample = safeValue(h, sheet.data.find((r) => r.cells[i])?.cells[i] ?? "");
              return (
                <div key={h} className="rounded-lg border border-[#e3e5e4] px-3.5 py-2.5">
                  <label htmlFor={`${inputId}-c${i}`} className="block font-medium text-ink-900">{h}</label>
                  <span className="mb-1.5 block h-[18px] truncate text-[12.5px]">{sample}</span>
                  <Select required id={`${inputId}-c${i}`} value={targets[i]} disabled={pending} onChange={(e) => change(i, e.target.value)}>
                    <option value={EXTRA}>{keepWord}</option>
                    <option value={OUT}>Leave out</option>
                    {fields.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
                  </Select>
                </div>
              );
            })}
          </div>
        </section>
      )}
      {items && (
        <section data-twin="import-preview" aria-label="Check and bring in" className="pt-6">
          <div className="mb-4 flex flex-wrap items-center gap-4">
            <h2 className="t-h2 mr-auto text-ink-900">5. Look it over</h2>
            <StateButton data-twin="import-run" state={pending ? "working" : "ready"} ready={`Bring in ${rowsWord(toWrite)}`} working="Bringing in" done="Done" disabled={!toWrite} onClick={bring} />
          </div>
          <FactBlocks facts={[["New", counts.new], ["Will be updated", counts.update], ["Already here", counts.same || null], ["Left out", counts.error ? <State key="e" kind="act" word={String(counts.error)} /> : null]]} />
          <div className="mt-5 overflow-x-auto">
            <table className="kc-table w-full min-w-[720px] text-left" aria-label="Rows of the file">
              <thead><tr><th scope="col" style={{ width: 80 }}>Row</th>{display.map((c) => <th key={c.key} scope="col">{c.label}</th>)}<th scope="col" style={{ width: "34%" }}>What happens</th></tr></thead>
              <tbody>{shown.map((o) => (
                <tr key={o.line}><th scope="row" className="tabular">{o.line}</th>{display.map((c) => <td key={c.key}>{o.row.v[c.key]}</td>)}
                  <td>{o.errors.length ? <span className="kc-warn items-start"><Icon name="warning-circle" size={18} /><span>{o.errors.map((e) => <span key={e} className="block">{e}</span>)}</span></span> : ACTION_TEXT[o.action]}</td></tr>
              ))}</tbody>
            </table>
          </div>
          {items.length > SHOW && <p className="mt-3">The first {SHOW} of {items.length} rows, problems first. Every good row is brought in.</p>}
        </section>
      )}
    </div>
  );
}

function Finished({ report, person }: { report: Report; person: boolean }) {
  const raw = new Map(report.raw.map((r) => [r.line, r.raw]));
  return (
    <section data-twin="import-done" aria-label="Finished" className="mt-2 rounded-xl border border-[#e3e5e4] p-4">
      <p role="status" className="kc-fine mb-3"><Sign kind="ok" size={18} />Finished. {report.added} added, {report.updated} updated{report.same ? `, ${report.same} already there` : ""}{report.failed ? `, ${report.failed} left out` : ""}.</p>
      <FactBlocks facts={[["Rows in the file", report.total], ["Added", report.added], ["Updated", report.updated], ["Left out", report.failed]]} />
      <FactBlocks facts={[["Columns matched", report.matched], [person ? "Columns kept as extra" : "Columns kept with the file", report.extra], ["Columns left out by choice", report.out]]} />
      {report.left.length > 0 && <ul className="mt-3 max-h-48 overflow-y-auto">{report.left.slice(0, 100).map((l) => <li key={l.line}>Row {l.line}: {l.reason}</li>)}</ul>}
      {report.notes.length > 0 && <ul className="mt-3 max-h-48 overflow-y-auto">{report.notes.slice(0, 50).map((n) => <li key={n}>{n}</li>)}</ul>}
      <div className="mt-4 flex flex-wrap gap-2">
        <Btn icon="download-simple" onClick={() => received(report.headings, report.raw)}>What we received</Btn>
        {report.left.length > 0 && <Btn icon="download-simple" onClick={() => leftOut(report.headings, report.left.map((l) => ({ ...l, raw: raw.get(l.line) ?? [] })))}>What was left out</Btn>}
      </div>
    </section>
  );
}

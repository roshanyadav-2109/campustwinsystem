"use client";
// Government returns (NAAC, AISHE) and the affiliating university. The counts are the page, one subject at a time; sending internal
// marks, bringing in the university's results and its register numbers open at the side.
import { logDownload } from "@/lib/access-log-client";
import { useRef, useState } from "react";
import tb from "@/components/teacher/teacher.module.css";
import { Btn, Empty, Fld, Note, PageHead, Select } from "@/ui/parts";
import { Bar, Choices, FactsRow, SidePanel } from "@/ui/kit";
import { TableHead, useAct } from "@/components/exams/desk-parts";
import { count, num } from "@/components/exams/fmt";
import { internalMarks, importUniversityResults, setRegisterNumbers, type ImportRow } from "@/app/dashboard/returns/actions";

export type Stats = { students: number; by_gender: Record<string, number>; by_programme: { programme: string; year: number | null; students: number; female: number; sc?: number; st?: number; obc?: number; ews?: number; pwd?: number }[];
  gender_by_category?: Record<string, Record<string, number>>; outgoing?: { year: string; programme: string; appeared: number; passed: number }[];
  staff: number; staff_by_title: Record<string, number>; pass_rates: { semester: string; students: number; all_passed: number }[]; programmes: number; departments: number;
  by_category?: Record<string, number>; by_minority?: Record<string, number>; pwd?: number; by_state?: Record<string, number>;
  intake?: { programme: string; intake: number | null; admitted: number }[]; final_year?: { programme: string; appeared: number; passed: number }[];
  staff_by_gender?: Record<string, number>; staff_by_qualification?: Record<string, number>; staff_by_appointment?: Record<string, number> };
type Opt = { id: number; label: string };

const esc = (v: unknown) => { let s = v == null ? "" : String(v); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
function saveCsv(name: string, header: string[], rows: unknown[][]) {
  const text = "\ufeff" + [header, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a"); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url);
  logDownload("CSV", name, { rows: rows.length });
}
// a simple CSV reader: quoted fields, commas inside quotes
function parseCsv(text: string): string[][] {
  const out: string[][] = []; let row: string[] = []; let f = ""; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(f); f = ""; if (row.some((x) => x.trim())) out.push(row); row = []; }
    else f += c;
  }
  row.push(f); if (row.some((x) => x.trim())) out.push(row);
  return out;
}

// "sc" is SC, "not_set" is Not set
const word = (k: string) => { const t = k.replaceAll("_", " "); return t.length <= 3 ? t.toUpperCase() : `${t[0].toUpperCase()}${t.slice(1)}`; };
const pctOf = (k: number, of: number) => (of > 0 ? Math.round((100 * k) / of) : 0);
const total = (o?: Record<string, number>) => Object.values(o ?? {}).reduce((a, b) => a + Number(b), 0);
type View = "students" | "teachers" | "programmes" | "results";
type Panel = "marks" | "results" | "register" | null;

export function Returns({ stats, semesters, sections, canImport, collegeCode, board }: { stats: Stats | null; semesters: Opt[]; sections: Opt[]; canImport: boolean; collegeCode: string; board: string }) {
  const [view, setView] = useState<View>("students");
  const [panel, setPanel] = useState<Panel>(null);
  return (
    <div>
      <PageHead title="Government returns">
        {canImport && <Btn onClick={() => setPanel("register")}>Register numbers</Btn>}
        <Btn kind={canImport ? "secondary" : "primary"} onClick={() => setPanel("marks")}>Internal marks</Btn>
        {canImport && <Btn kind="primary" icon="upload-simple" onClick={() => setPanel("results")}>Import results</Btn>}
      </PageHead>
      <FactsRow facts={[["Affiliated to", board], ["College code", board ? collegeCode : null], ...(stats ? [["Students", num(stats.students)], ["Teaching staff", num(stats.staff)], ["Programmes", num(stats.programmes)], ["Departments", num(stats.departments)]] as [string, string][] : [])]} />
      {!stats ? <Empty title="No counts to show" /> : <>
        <div className="flex flex-wrap items-center gap-3">
          <Choices label="Counts of" value={view} onChange={([v]) => setView(v as View)} options={[{ value: "students", label: "Students" }, { value: "programmes", label: "Programmes" }, { value: "results", label: "Results" }, { value: "teachers", label: "Teachers" }]} />
          <Btn className="ml-auto" icon="download-simple" onClick={() => saveCsv("Enrolment by programme.csv", ["Programme", "Year", "Students", "Female", "SC", "ST", "OBC", "EWS", "PwD"], stats.by_programme.map((p) => [p.programme, p.year ?? "", p.students, p.female, p.sc ?? "", p.st ?? "", p.obc ?? "", p.ews ?? "", p.pwd ?? ""]))}>Download enrolment</Btn>
        </div>
        {view === "students" && <Students s={stats} />}
        {view === "programmes" && <Programmes s={stats} />}
        {view === "results" && <ResultCounts s={stats} />}
        {view === "teachers" && <div className="mt-6 grid gap-x-10 gap-y-8 lg:grid-cols-2"><Split title="Position" of={stats.staff_by_title} /><Split title="Gender" of={stats.staff_by_gender} /><Split title="Qualification" of={stats.staff_by_qualification} /><Split title="Appointment" of={stats.staff_by_appointment} /></div>}
      </>}
      <SidePanel open={!!panel} onClose={() => setPanel(null)} title={panel === "marks" ? "Internal marks" : panel === "register" ? "Register numbers" : "Import results"}>
        {panel === "marks" && <InternalMarks semesters={semesters} sections={sections} collegeCode={collegeCode} />}
        {panel === "results" && <ImportResults semesters={semesters} />}
        {panel === "register" && <RegisterNumbers />}
      </SidePanel>
    </div>
  );
}

// One count split by a word: the largest first, each with its share.
function Split({ title, of }: { title: string; of?: Record<string, number> }) {
  const rows = Object.entries(of ?? {}).sort((a, b) => b[1] - a[1]), sum = total(of);
  if (!rows.length) return null;
  return (
    <section>
      <h2 className="mb-3 text-[15.5px] font-semibold leading-[22px]">{title}</h2>
      <table className="kc-table w-full">
        <thead><tr><th>{title}</th><th className="w-[40%] max-sm:hidden">Share</th><th className="w-24 text-right">Number</th></tr></thead>
        <tbody>{rows.map(([k, v]) => <tr key={k}><th scope="row">{word(k)}</th><td className="max-sm:hidden"><Bar pct={pctOf(v, sum)} label={`${word(k)}: ${pctOf(v, sum)}%`} /></td><td className="text-right tabular-nums">{num(v)}</td></tr>)}</tbody>
      </table>
    </section>
  );
}

function Students({ s }: { s: Stats }) {
  const has = (k: "sc" | "st" | "obc" | "ews" | "pwd") => s.by_programme.some((p) => p[k] != null);
  const cols = (["sc", "st", "obc", "ews", "pwd"] as const).filter(has);
  const cats = Object.entries(s.gender_by_category ?? {});
  const genders = [...new Set(cats.flatMap(([, g]) => Object.keys(g)))];
  return (
    <>
      <TableHead title="Enrolment" />
      {!s.by_programme.length ? <Empty art="no-students" icon="students" title="No students yet" /> : (
        <table className={`w-full text-left ${tb.table}`}>
          <thead><tr><th>Programme</th><th className="text-center">Year</th><th className="text-right">Students</th><th className="text-right">Female</th>{cols.map((c) => <th key={c} className="text-right max-lg:hidden">{c === "pwd" ? "With disability" : c.toUpperCase()}</th>)}</tr></thead>
          <tbody>{s.by_programme.map((p, i) => <tr key={i}><th scope="row">{p.programme}</th><td className="text-center tabular-nums">{p.year}</td><td className="text-right tabular-nums">{num(p.students)}</td><td className="text-right tabular-nums">{num(p.female)}</td>{cols.map((c) => <td key={c} className="text-right tabular-nums max-lg:hidden">{p[c] == null ? "" : num(p[c])}</td>)}</tr>)}</tbody>
        </table>
      )}
      <div className="mt-9 grid gap-x-10 gap-y-8 lg:grid-cols-2">
        <Split title="Gender" of={s.by_gender} />
        {cats.length ? (
          <section>
            <h2 className="mb-3 text-[15.5px] font-semibold leading-[22px]">Category</h2>
            <table className="kc-table w-full">
              <thead><tr><th>Category</th>{genders.map((g) => <th key={g} className="text-right">{word(g)}</th>)}<th className="text-right">Total</th></tr></thead>
              <tbody>{cats.map(([c, g]) => <tr key={c}><th scope="row">{word(c)}</th>{genders.map((k) => <td key={k} className="text-right tabular-nums">{num(g[k] ?? 0)}</td>)}<td className="text-right tabular-nums">{num(s.by_category?.[c] ?? total(g))}</td></tr>)}</tbody>
            </table>
          </section>
        ) : <Split title="Category" of={s.by_category} />}
        <Split title="State of residence" of={s.by_state} />
        <Split title="Minority" of={s.by_minority} />
        <p className="font-semibold lg:col-span-2">{count(s.pwd ?? 0, "student")} with a disability</p>
      </div>
    </>
  );
}

function Programmes({ s }: { s: Stats }) {
  const rows = s.intake ?? [];
  return (
    <>
      <TableHead title="Intake and admissions" />
      {!rows.length ? <Empty title="No programmes yet" /> : (
        <table className={`w-full text-left ${tb.table}`}>
          <thead><tr><th>Programme</th><th className="text-right">Sanctioned intake</th><th className="text-right">Admitted, first year</th><th className="w-[30%] max-lg:hidden">Seats filled</th></tr></thead>
          <tbody>{rows.map((p) => <tr key={p.programme}><th scope="row">{p.programme}</th><td className="text-right tabular-nums">{p.intake == null ? "Not set" : num(p.intake)}</td><td className="text-right tabular-nums">{num(p.admitted)}</td>
            <td className="max-lg:hidden">{p.intake ? <span className="flex items-center gap-3"><Bar pct={Math.min(100, pctOf(p.admitted, p.intake))} label={`${pctOf(p.admitted, p.intake)}% of seats filled`} /><span className="w-10 shrink-0 text-right tabular-nums">{pctOf(p.admitted, p.intake)}%</span></span> : null}</td></tr>)}</tbody>
        </table>
      )}
    </>
  );
}

function PassTable({ title, first, rows }: { title: string; first: string; rows: { key: string; name: string; programme?: string; appeared: number; passed: number }[] }) {
  if (!rows.length) return null;
  const prog = rows.some((r) => r.programme);
  return (
    <>
      <TableHead title={title} />
      <table className={`w-full text-left ${tb.table}`}>
        <thead><tr><th>{first}</th>{prog && <th>Programme</th>}<th className="text-right">Appeared</th><th className="text-right">Passed</th><th className="w-[30%] max-lg:hidden">Pass rate</th></tr></thead>
        <tbody>{rows.map((r) => { const p = pctOf(r.passed, r.appeared); return <tr key={r.key}><th scope="row">{r.name}</th>{prog && <td>{r.programme}</td>}<td className="text-right tabular-nums">{num(r.appeared)}</td><td className="text-right tabular-nums">{num(r.passed)}</td><td className="max-lg:hidden"><span className="flex items-center gap-3"><Bar pct={p} label={`${p}% passed`} /><span className="w-10 shrink-0 text-right tabular-nums">{p}%</span></span></td></tr>; })}</tbody>
      </table>
    </>
  );
}
function ResultCounts({ s }: { s: Stats }) {
  const none = !s.pass_rates.length && !s.final_year?.length && !s.outgoing?.length;
  if (none) return <div className="mt-6"><Empty art="results-not-published" icon="exams" title="Results aren't out yet" /></div>;
  return (
    <>
      <PassTable title="Passed everything" first="Semester" rows={s.pass_rates.map((p) => ({ key: p.semester, name: word(p.semester), appeared: p.students, passed: p.all_passed }))} />
      <PassTable title="Final year" first="Programme" rows={(s.final_year ?? []).map((p) => ({ key: p.programme, name: p.programme, appeared: p.appeared, passed: p.passed }))} />
      <PassTable title="Outgoing students, final semester" first="Year" rows={(s.outgoing ?? []).map((o, i) => ({ key: String(i), name: o.year, programme: o.programme, appeared: o.appeared, passed: o.passed }))} />
    </>
  );
}

const Pick = ({ id, label, value, onChange, options }: { id: string; label: string; value: number; onChange: (v: number) => void; options: Opt[] }) => (
  <Fld label={label} htmlFor={id}><Select id={id} required value={value} onChange={(e) => onChange(Number(e.target.value))}>{options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</Select></Fld>
);

function InternalMarks({ semesters, sections, collegeCode }: { semesters: Opt[]; sections: Opt[]; collegeCode: string }) {
  const [sem, setSem] = useState(semesters[0]?.id ?? 0), [sec, setSec] = useState(sections[0]?.id ?? 0);
  const { pending, run, note } = useAct();
  const download = () => run(async () => {
    const r = await internalMarks(sem, sec);
    if (!r.ok) return r;
    if (!r.rows.length) return { ok: false, error: "No internal marks for this section yet." };
    saveCsv(`Internal marks ${sections.find((s) => s.id === sec)?.label ?? ""}.csv`, ["College code", "Admission no.", "Student", "Course code", "Course", "Internal marks", "Out of"],
      r.rows.map((x) => [collegeCode, x.admission_no, x.student_name, x.course_code, x.course_name, x.cia ?? "AB", x.cia_max ?? ""]));
    return { ok: true, message: `Downloaded ${count(r.rows.length, "row")}` };
  });
  return (
    <div className="flex flex-col gap-5">
      <Pick id="im-sem" label="Semester" value={sem} onChange={setSem} options={semesters} />
      <Pick id="im-sec" label="Section" value={sec} onChange={setSec} options={sections} />
      <Btn kind="primary" icon="download-simple" className="self-start" disabled={pending || !sem || !sec} onClick={download}>{pending ? "Preparing…" : "Download CSV"}</Btn>
      {note}
    </div>
  );
}

// Reads a chosen CSV file and gives its rows with the headings in small letters ("Register No." is register_no).
function CsvFile({ label, chosen, disabled, onRead }: { label: string; chosen: string | null; disabled: boolean; onRead: (name: string, head: string[], rows: string[][]) => void }) {
  const file = useRef<HTMLInputElement>(null);
  return (
    <div>
      <input ref={file} type="file" accept=".csv,text/csv" className="sr-only" tabIndex={-1} aria-hidden disabled={disabled} onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
        const rows = parseCsv((await f.text()).replace(/^\ufeff/, "")), head = (rows.shift() ?? []).map((h) => h.trim().toLowerCase().replace(/[^a-z]+/g, "_").replace(/^_|_$/g, ""));
        onRead(f.name, head, rows);
      }} />
      <Btn icon="upload-simple" disabled={disabled} onClick={() => file.current?.click()}>{chosen ? "Choose another file" : label}</Btn>
      {chosen && <p className="mt-2 break-all">{chosen}</p>}
    </div>
  );
}
function Columns({ rows }: { rows: [string, string][] }) {
  return <table className="kc-table w-full"><thead><tr><th>Column</th><th>What goes in it</th></tr></thead><tbody>{rows.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>)}</tbody></table>;
}

function ImportResults({ semesters }: { semesters: Opt[] }) {
  const [sem, setSem] = useState(semesters[0]?.id ?? 0);
  const [kind, setKind] = useState<"regular" | "supplementary">("regular");
  const [data, setData] = useState<{ name: string; rows: ImportRow[] } | null>(null);
  const [bad, setBad] = useState<string | null>(null);
  const { setMsg, pending, run, note } = useAct();
  const read = (name: string, head: string[], rows: string[][]) => {
    setMsg(null); setData(null);
    const at = (k: string) => head.indexOf(k), cell = (r: string[], k: string) => (at(k) >= 0 ? r[at(k)]?.trim() || null : null);
    if ((at("admission_no") < 0 && at("register_no") < 0) || at("course_code") < 0 || at("grade") < 0) { setBad("The first row needs the headings register_no or admission_no, course_code and grade."); return; }
    setBad(null);
    setData({ name, rows: rows.map((r) => { const p = cell(r, "point"), y = cell(r, "passed"); return { admission_no: cell(r, "admission_no"), register_no: cell(r, "register_no"), course_code: cell(r, "course_code") ?? "", grade: cell(r, "grade") ?? "", point: p ? Number(p) : null, passed: y == null ? null : /^(y|yes|p|pass|passed|true|1)$/i.test(y) }; }) });
  };
  return (
    <div className="flex flex-col gap-5">
      <Fld label="Results of"><Choices label="Results of" value={kind} onChange={([v]) => setKind(v as typeof kind)} options={[{ value: "regular", label: "Semester exam" }, { value: "supplementary", label: "Supplementary exam" }]} /></Fld>
      <Pick id="ir-sem" label={kind === "supplementary" ? "Semester the courses belong to" : "Semester"} value={sem} onChange={setSem} options={semesters} />
      <CsvFile label="Choose the CSV file" chosen={data?.name ?? null} disabled={pending} onRead={read} />
      {bad && <Note ok={false}>{bad}</Note>}
      {data && <Btn kind="primary" className="self-start" disabled={pending || !sem || !data.rows.length} onClick={() => run(() => importUniversityResults(sem, data.rows, kind), () => setData(null))}>{pending ? "Importing…" : `Import ${count(data.rows.length, "result")}`}</Btn>}
      {note}
      <p>{kind === "regular" ? "Each row sets the student's first result in that course. An earlier one is kept in the record of changes." : "Each row adds a new attempt for a course not yet passed. The same file twice adds nothing."} SGPA and CGPA are worked out again and students are told.</p>
      <Columns rows={[["register_no", "Or admission_no"], ["course_code", "As in CampusTwin"], ["grade", "AB is absent, WH is withheld by the university"], ["point", "Grade point, if you have it"], ["passed", "Yes or no, if you have it"]]} />
    </div>
  );
}

function RegisterNumbers() {
  const [data, setData] = useState<{ name: string; rows: { admission_no: string; register_no: string }[] } | null>(null);
  const [bad, setBad] = useState<string | null>(null);
  const { setMsg, pending, run, note } = useAct();
  const read = (name: string, head: string[], rows: string[][]) => {
    setMsg(null); setData(null);
    const a = head.indexOf("admission_no"), g = head.indexOf("register_no");
    if (a < 0 || g < 0) { setBad("The first row needs the headings admission_no and register_no."); return; }
    setBad(null);
    setData({ name, rows: rows.map((r) => ({ admission_no: r[a]?.trim() ?? "", register_no: r[g]?.trim() ?? "" })).filter((r) => r.admission_no) });
  };
  return (
    <div className="flex flex-col gap-5">
      <CsvFile label="Choose the CSV file" chosen={data?.name ?? null} disabled={pending} onRead={read} />
      {bad && <Note ok={false}>{bad}</Note>}
      {data && <Btn kind="primary" className="self-start" disabled={pending || !data.rows.length} onClick={() => run(() => setRegisterNumbers(data.rows), () => setData(null))}>{pending ? "Saving…" : `Save ${count(data.rows.length, "number")}`}</Btn>}
      {note}
      <Columns rows={[["admission_no", "Your admission number"], ["register_no", "The university's register number"]]} />
    </div>
  );
}

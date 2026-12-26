"use client";
import { useState } from "react";
import type { Stats } from "@/components/courses/returns";
import { saveCsv } from "@/components/accreditation/csv";
import { Facts, PanelButton, usePanelOpen } from "@/components/student/record-list";
import { Records, State } from "@/components/student/records";
import { Btn, BtnRow, Filter, FilterBar } from "@/ui/parts";
import { SidePanel } from "@/ui/kit";
import { rupees, type ResearchTotals } from "@/components/research/totals";

// NAAC SSR and AQAR data templates from what CampusTwin holds, metric by metric, with the missing-data list.
// Metric numbers, checked 1 Dec 2026 against:
//  - "Manual for Universities", NAAC Revised Assessment and Accreditation Framework, January 2019 (copy hosted by
//    Kakatiya University IQAC: kakatiya.ac.in/web/iqac_uploads/University-Manual-NAAC.pdf) - every "uni" number below;
//  - NAAC "Standard Operating Procedure (SOP) for Data Validation and Verification of Affiliated Colleges Manual"
//    (copy hosted by Lal Baba College) - the "col" numbers marked verified.
// "col" numbers not in that SOP are marked check: draft format, check against the current template. NAAC is moving
// to binary accreditation and maturity levels; when the owner supplies the current templates (5.4 is still owed),
// update the numbers here. AQAR uses the same metric numbers as the SSR for one year.
export type ObeSummary = { year: string | null; direct_weight: number; target_level: number; tests_with_questions: number; courses_with_questions: number;
  rubrics: number; courses_with_rubrics: number; surveys: Record<string, { surveys: number; answers: number }>; courses_with_exit_survey: number;
  actions: number; actions_open: number; actions_done: number; pos_with_target: number; cos_mapped: number; cos: number } | null;
type S = Stats & { phd_students: number; library_books: number; programmes_with_pos: number; courses: number; courses_with_cos: number; courses_tagged: number;
  placement?: { source: string; placed: string; higher: string; exams: string; nirf: string } | null;
  research?: ResearchTotals;
  /** 0637: NAAC 2.5.1 and 2.5.2 from exam dates, result dates and revaluation requests. */
  exam?: { exams_counted: number; avg_days_to_result: number | null; appeared: number; grievance_students: number; grievance_requests: number } | null };
type Metric = { uni: string; col: string; colChecked: boolean; title: string; value: string | number; source: string; missing?: boolean };

const sum = (o?: Record<string, number>, test?: (k: string) => boolean) => Object.entries(o ?? {}).filter(([k]) => !test || test(k)).reduce((a, [, v]) => a + v, 0);
const pct = (a: number, b: number) => (b ? `${Math.round((1000 * a) / b) / 10}%` : "-");

function metrics(s: S, o: ObeSummary): Metric[] {
  const female = sum(s.by_gender, (k) => /^f/i.test(k));
  const phd = sum(s.staff_by_qualification, (k) => /ph\.?\s?d/i.test(k));
  const intake = (s.intake ?? []).reduce((a, p) => ({ i: a.i + (p.intake ?? 0), ad: a.ad + p.admitted }), { i: 0, ad: 0 });
  const fy = (s.final_year ?? []).reduce((a, p) => ({ ap: a.ap + p.appeared, pa: a.pa + p.passed }), { ap: 0, pa: 0 });
  const sv = (k: string) => o?.surveys?.[k] ?? { surveys: 0, answers: 0 };
  const reserved = Object.entries(s.by_category ?? {}).filter(([k]) => !/^gen/i.test(k));
  return [
    { uni: "EP 1.1", col: "EP", colChecked: false, title: "Programmes offered", value: s.programmes, source: "CampusTwin (programmes)" },
    { uni: "EP 2.1", col: "EP", colChecked: false, title: "Students on roll (this year)", value: `${s.students} (female ${female})`, source: "CampusTwin (enrolments)" },
    { uni: "EP 3.1", col: "EP", colChecked: false, title: "Courses in all programmes", value: s.courses, source: "CampusTwin (courses)" },
    { uni: "EP 3.2", col: "EP", colChecked: false, title: "Full-time teachers", value: s.staff, source: "CampusTwin (staff)" },
    { uni: "1.4.1", col: "1.4.1", colChecked: true, title: "Structured feedback from stakeholders (students, teachers, employers, alumni)",
      value: `Course exit ${sv("course_exit").answers}, programme exit ${sv("programme_exit").answers}, alumni ${sv("alumni").answers}, employer ${sv("employer").answers} answers`,
      source: sv("course_exit").answers + sv("alumni").answers + sv("employer").answers ? "CampusTwin outcome surveys; teachers' feedback on the syllabus is not kept" : "Missing: run outcome surveys (NBA tab and Course outcomes)",
      missing: !(sv("course_exit").answers + sv("alumni").answers + sv("employer").answers) },
    { uni: "2.1.2", col: "2.1.1", colChecked: true, title: intake.i ? "Seats available / students admitted (first year)" : "Students admitted (first year)", value: intake.i ? `${intake.i} / ${intake.ad} (${pct(intake.ad, intake.i)})` : intake.ad,
      source: intake.i ? "CampusTwin (sanctioned intake, admissions)" : "Missing: set sanctioned intake per programme", missing: !intake.i },
    { uni: "2.1.3", col: "2.1.2", colChecked: true, title: "Students admitted from reserved categories", value: reserved.map(([k, v]) => `${k.toUpperCase()} ${v}`).join(", ") || "-",
      source: reserved.length ? "CampusTwin (student category); seats earmarked per category are not kept" : "Missing: fill students' category", missing: !reserved.length },
    { uni: "2.2.2", col: "2.2.x", colChecked: false, title: "Student : full-time teacher ratio", value: s.staff ? `${Math.round(s.students / s.staff)} : 1` : "-", source: "CampusTwin" },
    { uni: "2.2.3", col: "-", colChecked: false, title: "Differently abled students on roll", value: `${s.pwd ?? 0} (${pct(s.pwd ?? 0, s.students)})`, source: "CampusTwin (student records)" },
    { uni: "2.4.1", col: "2.4.1", colChecked: true, title: "Full-time teachers against sanctioned posts", value: `${s.staff} / -`, source: "Missing: sanctioned posts are not kept in CampusTwin (HR)", missing: true },
    { uni: "2.4.2", col: "2.4.2", colChecked: true, title: "Full-time teachers with Ph.D. (college manual also counts NET/SET/SLET)", value: `${phd} (${pct(phd, s.staff)})`,
      source: phd ? "CampusTwin (staff qualification)" : "Missing: fill teachers' qualification in staff records", missing: !phd },
    { uni: "2.6.1", col: "2.6.1", colChecked: false, title: "POs, PSOs and COs stated and communicated", value: `${s.programmes_with_pos} of ${s.programmes} programmes with POs; ${s.courses_with_cos} of ${s.courses} courses with COs`,
      source: s.courses_with_cos < s.courses || s.programmes_with_pos < s.programmes ? "Missing: outcomes for the rest (NBA tab, Course outcomes)" : "CampusTwin (OBE)", missing: s.courses_with_cos < s.courses || s.programmes_with_pos < s.programmes },
    { uni: "2.6.2", col: "2.6.1", colChecked: false, title: "Attainment of POs, PSOs and COs evaluated",
      value: `${s.courses_tagged} courses measured by tests; ${o?.courses_with_questions ?? 0} by question-wise marks; ${o?.courses_with_rubrics ?? 0} by rubrics; ${o?.courses_with_exit_survey ?? 0} with course-exit surveys; direct/indirect ${o?.direct_weight ?? 80}/${100 - (o?.direct_weight ?? 80)}; ${o?.actions ?? 0} action plans (${o?.actions_done ?? 0} done)`,
      source: s.courses_tagged < s.courses ? "Missing: measure the remaining courses (tag tests, question marks or rubrics)" : "CampusTwin (OBE)", missing: s.courses_tagged < s.courses },
    { uni: "2.5.1", col: "2.5.1", colChecked: false, title: "Average days from the last exam paper to the results (last five regular exams)",
      value: s.exam?.avg_days_to_result != null ? `${s.exam.avg_days_to_result} days (${s.exam.exams_counted} exam${s.exam.exams_counted === 1 ? "" : "s"})` : "-",
      source: s.exam?.exams_counted ? "CampusTwin (exam timetable, result publishing)" : "Missing: no regular exam with published results yet", missing: !s.exam?.exams_counted },
    { uni: "2.5.2", col: "2.5.2", colChecked: false, title: "Students with evaluation grievances (revaluation or re-totalling), last 12 months",
      value: s.exam?.appeared ? `${s.exam.grievance_students} of ${s.exam.appeared} (${pct(s.exam.grievance_students, s.exam.appeared)}), ${s.exam.grievance_requests} requests` : "-",
      source: "CampusTwin (revaluation requests, published results)", missing: !s.exam?.appeared },
    { uni: "2.6.3", col: "2.6.2", colChecked: true, title: "Pass percentage of final-year students", value: fy.ap ? `${fy.pa} of ${fy.ap} (${pct(fy.pa, fy.ap)})` : "-",
      source: fy.ap ? "CampusTwin (published results)" : "Missing: no published final-year results this year", missing: !fy.ap },
    { uni: "2.7.1", col: "2.7.1", colChecked: true, title: "Student satisfaction survey", value: "-", source: "Run online by NAAC; not from CampusTwin" },
    { uni: "3.4.x", col: "3.x", colChecked: false, title: "Publications, patents, PhDs awarded, research guides", value: s.research ? `${s.research.publications} publications (${s.research.indexed} in Scopus, Web of Science or UGC-CARE), ${s.research.patents} patents, ${s.research.phds} PhDs awarded, ${s.phd_students} PhD scholars enrolled` : `${s.phd_students} PhD scholars enrolled`,
      source: s.research ? "CampusTwin (Research, confirmed records of the last five years)" : "Missing: no confirmed research records yet (Research)", missing: !s.research },
    { uni: "3.2.x", col: "3.x", colChecked: false, title: "Funded research projects and grants", value: s.research ? `${s.research.projects} projects${s.research.grants != null ? `, ${rupees(s.research.grants)}` : ""}` : "-",
      source: s.research ? "CampusTwin (Research, confirmed records of the last five years)" : "Missing: no confirmed research records yet (Research)", missing: !s.research },
    { uni: "3.5.x", col: "3.x", colChecked: false, title: "Consultancy", value: s.research ? `${s.research.consultancy}${s.research.earned != null ? `, ${rupees(s.research.earned)}` : ""}` : "-",
      source: s.research ? "CampusTwin (Research, confirmed records of the last five years)" : "Missing: no confirmed research records yet (Research)", missing: !s.research },
    { uni: "4.2.x", col: "4.2.x", colChecked: false, title: "Library (books, e-resources, spending)", value: `${s.library_books} books`, source: "CampusTwin library (count only); spending from Finance", missing: false },
    { uni: "5.1.1", col: "5.1.1", colChecked: true, title: "Students benefited by scholarships and freeships", value: "-", source: "Missing: scholarship beneficiaries are not reported yet (Fees concessions hold part of it)", missing: true },
    { uni: "5.2.1", col: "5.2.1", colChecked: true, title: "Placement of outgoing students (college manual: and progression to higher education)", value: s.placement?.placed ?? "-", source: s.placement?.source ?? "Comes from the Placement product" },
    { uni: "5.2.2", col: "5.2.1", colChecked: true, title: "Progression to higher education", value: s.placement?.higher ?? "-", source: s.placement?.source ?? "Comes from the Placement product" },
    { uni: "5.2.3", col: "5.2.2", colChecked: true, title: "Students qualifying in state / national / international examinations", value: s.placement?.exams ?? "-", source: s.placement?.source ?? "Missing: not kept in CampusTwin", missing: !s.placement },
    { uni: "5.4.1", col: "5.4.1", colChecked: false, title: "Alumni association contributes to the institution", value: `${sv("alumni").answers} alumni survey answers`,
      source: "Template owed by the owner (NAAC 5.4); alumni records are in the Alumni product", missing: true },
    { uni: "5.4.2", col: "-", colChecked: false, title: "Alumni contribution (amount)", value: "-", source: "Comes from the Alumni product later" },
  ];
}

/** What CampusTwin holds for NAAC, metric by metric; `criteria` is the same by criterion. */
export function NaacExport({ summary, obe, criteria }: { summary: S; obe: ObeSummary; criteria: DataRow[] }) {
  const [kind, setKind] = useState("college");
  const [mode, setMode] = useState("aqar");
  const [show, setShow] = useState("");
  const [open, setOpen] = usePanelOpen<string>(null);
  const rows = metrics(summary, obe), missing = rows.filter((r) => r.missing), M = mode.toUpperCase();
  const num = (m: Metric) => (kind === "university" ? m.uni : m.col) + (kind === "university" || m.colChecked ? "" : " (check)");
  const year = obe?.year ?? "this year", period = mode === "aqar" ? year : `${year} (CampusTwin holds the years since it was set up; earlier years from records)`;
  const header = ["Metric", "Title", mode === "aqar" ? "Year" : "Period", "Value", "Source"];
  const line = (m: Metric) => [num(m), m.title, period, m.value, m.source];
  const now = rows.find((m) => `${m.uni}-${m.title}` === open);
  const views = <Filter label="Show" value={show} changed={!!show} onChange={(v) => { setOpen(null); setShow(v); }} options={[{ value: "", label: "Every metric" }, { value: "missing", label: `Missing (${missing.length})` }, { value: "criteria", label: "By criterion" }]} />;
  if (show === "criteria") return <DataTable rows={criteria} file="NAAC data by criterion.csv" title="NAAC by criterion" lead={views} />;
  const list = show === "missing" ? missing : rows;
  return (
    <>
      <FilterBar label="NAAC filters" clear={show ? () => setShow("") : null} right={<BtnRow>
        <PanelButton kind="secondary" label="About the numbers"><p>Metric numbers follow the NAAC Revised Accreditation Framework manuals: the University manual of January 2019 and the data validation manual for affiliated colleges. Those marked (check) are a draft format: check them against the current template. The NAAC 5.4 template is still to come. Values are for {year}.</p></PanelButton>
        <Btn icon="download" onClick={() => (show === "missing" ? saveCsv("NAAC missing data.csv", ["Metric", "Title", "What is missing"], missing.map((m) => [num(m), m.title, m.source])) : saveCsv(`NAAC ${M} data.csv`, header, rows.map(line)))}>{show === "missing" ? "Download the missing" : "Download all"}</Btn></BtnRow>}>
        {views}
        <Filter label="Report" value={mode} onChange={setMode} options={[{ value: "aqar", label: "AQAR (one year)" }, { value: "ssr", label: "SSR (cycle)" }]} />
        <Filter label="Manual" value={kind} onChange={setKind} options={[{ value: "college", label: "Affiliated or constituent college" }, { value: "university", label: "University" }]} />
      </FilterBar>
      <Records title="NAAC metrics" rows={list} rowKey={(m) => `${m.uni}-${m.title}`} name={(m) => m.title} none="Nothing missing among the metrics CampusTwin can fill" page={40} open={open} onOpen={setOpen}
        cols={[{ head: "Number", cell: num, width: "12%" }, { head: "Metric", cell: (m) => m.title, lead: true }, { head: "Value", cell: (m) => (m.value === "-" ? "" : m.value), width: "30%" }, { head: "Data", cell: (m) => (m.missing ? <State kind="act" word="Missing" /> : <State kind="word" word={m.value === "-" ? "Elsewhere" : "Ready"} />), width: "13%" }]} />
      <SidePanel open={!!now} onClose={() => setOpen(null)} title={now ? `Metric ${num(now)}` : ""}>
        {now && <div className="space-y-6"><p className="font-semibold">{now.title}</p>
          <Facts facts={[[mode === "aqar" ? "Year" : "Period", period], ["Value", now.value === "-" ? null : now.value], [now.missing ? "What is missing" : "Comes from", now.source.replace(/^Missing: /, "")]]} />
          <Btn icon="download" onClick={() => saveCsv(`NAAC ${M} ${num(now).replace(" (check)", "")} - ${now.title.slice(0, 40)}.csv`, header, [line(now)])}>Download this metric</Btn></div>}
      </SidePanel>
    </>
  );
}

export type DataRow = [criterion: string, metric: string, value: string | number, source: string];
/** Rows of a report by criterion, with where each value comes from. */
export function DataTable({ rows, file, title, lead }: { rows: DataRow[]; file: string; title: string; lead?: React.ReactNode }) {
  const [only, setOnly] = useState("");
  const gone = (r: DataRow) => /^Missing/.test(r[3]), missing = rows.filter(gone).length;
  const group = (r: DataRow, i: number, list: DataRow[]) => (i && list[i - 1][0] === r[0] ? "" : r[0]);
  const list = rows.filter((r) => !only || gone(r));
  return (
    <>
      <FilterBar label={title} right={<Btn icon="download" onClick={() => saveCsv(file, ["Criterion", "Metric", "Value", "Source"], rows)}>Download</Btn>}>{lead}{missing > 0 && <Filter label="Data" value={only} changed={!!only} onChange={setOnly} options={[{ value: "", label: "All" }, { value: "1", label: `Missing (${missing})` }]} />}</FilterBar>
      <Records title={title} rows={list} rowKey={(r) => r[1]} name={(r) => r[1]} none="" page={60}
        cols={[{ head: "Criterion", cell: (r) => <b className="font-semibold">{group(r, list.indexOf(r), list)}</b>, width: "21%" }, { head: "Metric", cell: (r) => r[1], lead: true }, { head: "Value", cell: (r) => (r[2] === "-" ? "" : r[2]), width: "24%" }, { head: "Comes from", cell: (r) => (gone(r) ? <State kind="act" word={r[3].replace(/^Missing: (.)/, (_, c: string) => c.toUpperCase())} /> : r[3]), width: "28%" }]} />
    </>
  );
}

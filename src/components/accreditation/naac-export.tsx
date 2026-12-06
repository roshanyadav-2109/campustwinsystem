"use client";
import { useState } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import type { Stats } from "@/components/courses/returns";
import { saveCsv } from "@/components/accreditation/csv";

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
    { uni: "3.4.x", col: "3.x", colChecked: false, title: "Publications, patents, PhDs awarded, research guides", value: `${s.phd_students} PhD scholars enrolled`, source: "Missing: research output is not kept in CampusTwin", missing: true },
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

export function NaacExport({ summary, obe }: { summary: S; obe: ObeSummary }) {
  const [kind, setKind] = useState<"college" | "university">("college");
  const [mode, setMode] = useState<"ssr" | "aqar">("aqar");
  const rows = metrics(summary, obe);
  const num = (m: Metric) => (kind === "university" ? m.uni : m.col);
  const flag = (m: Metric) => (kind === "university" || m.colChecked ? "" : " (check)");
  const missing = rows.filter((r) => r.missing);
  const header = ["Metric", "Title", mode === "aqar" ? "Year" : "Period", "Value", "Source"];
  const period = mode === "aqar" ? obe?.year ?? "this year" : `${obe?.year ?? "this year"} (CampusTwin holds the years since it was set up; earlier years from records)`;
  const row = (m: Metric) => [num(m) + flag(m), m.title, period, m.value, m.source];
  const file = (m: Metric) => `NAAC ${mode.toUpperCase()} ${num(m)} - ${m.title.slice(0, 40)}.csv`;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title={`NAAC ${mode === "ssr" ? "SSR" : "AQAR"} data by metric`} action={<Button size="sm" variant="subtle" onClick={() => saveCsv(`NAAC ${mode.toUpperCase()} data.csv`, header, rows.map(row))}>Download all (CSV)</Button>} />
        <CardBody className="space-y-3 text-[13px]">
          <div className="flex flex-wrap gap-2">
            <label>Report<Select className="mt-1" value={mode} onChange={(e) => setMode(e.target.value as "ssr" | "aqar")}><option value="aqar">AQAR (one year)</option><option value="ssr">SSR (cycle)</option></Select></label>
            <label>Manual<Select className="mt-1" value={kind} onChange={(e) => setKind(e.target.value as "college" | "university")}><option value="college">Affiliated / constituent college</option><option value="university">University</option></Select></label>
          </div>
          <p className="text-ink-500">Numbers follow the NAAC Revised Accreditation Framework manuals (University manual, January 2019; Affiliated colleges data-validation SOP). Numbers marked (check) are a draft format: check them against the current template. The NAAC 5.4 template is still to come from the owner. Values are for {obe?.year ?? "this year"}.</p>
          {missing.length > 0 && <p className="text-down">{missing.length} metric{missing.length > 1 ? "s" : ""} still missing data in CampusTwin (list below).</p>}
          <div className="overflow-x-auto"><table className="w-full"><thead><tr className="text-left text-ink-500"><th className="py-1 pr-2 font-medium">Metric</th><th className="py-1 pr-2 font-medium">Title</th><th className="py-1 pr-2 font-medium">Value</th><th className="py-1 pr-2 font-medium">Source</th><th /></tr></thead>
            <tbody>{rows.map((m, i) => <tr key={i} className="border-t border-hair align-top"><td className="tabular py-1 pr-2 font-medium">{num(m)}<span className="font-normal text-ink-500">{flag(m)}</span></td>
              <td className="py-1 pr-2">{m.title}</td><td className="tabular py-1 pr-2">{m.value}</td>
              <td className={`py-1 pr-2 ${m.missing ? "text-down" : "text-ink-500"}`}>{m.source}</td>
              <td className="py-1 text-right"><button type="button" className="text-[12px] text-[#2a5ee0] hover:underline" onClick={() => saveCsv(file(m), header, [row(m)])}>CSV</button></td></tr>)}</tbody></table></div>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Missing data" action={missing.length > 0 && <Button size="sm" variant="subtle" onClick={() => saveCsv("NAAC missing data.csv", ["Metric", "Title", "What is missing"], missing.map((m) => [num(m) + flag(m), m.title, m.source]))}>Download</Button>} />
        <CardBody className="text-[13px]">
          {missing.length === 0 ? <p className="text-ink-500">Nothing missing among the metrics CampusTwin can fill.</p> :
            <ul className="list-disc space-y-1 pl-5">{missing.map((m, i) => <li key={i}><span className="font-medium">{num(m)}{flag(m)}</span> {m.title}: {m.source.replace(/^Missing: /, "")}</li>)}</ul>}
        </CardBody>
      </Card>
    </div>
  );
}

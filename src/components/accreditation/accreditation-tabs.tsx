"use client";
import { useState } from "react";
import type { Stats } from "@/components/courses/returns";
import { CourseOutcomes } from "@/components/accreditation/course-outcomes";
import { saveAccreditationSettings } from "@/app/dashboard/accreditation/actions";
import { saveObeSettings } from "@/app/dashboard/accreditation/obe-actions";
import { ProgrammeObe } from "@/components/accreditation/programme-obe";
import { DataTable, NaacExport, type DataRow, type ObeSummary } from "@/components/accreditation/naac-export";
import { VisionMission } from "@/components/accreditation/vision-mission";
import { Notice, useAct } from "@/components/student/records";
import { Btn, Fld, Input, Note } from "@/ui/parts";
import { Checkbox } from "@/ui/kit";
import { researchLine, type ResearchTotals } from "@/components/research/totals";

export type Summary = Stats & { phd_students: number; library_books: number; programmes_with_pos: number; courses: number; courses_with_cos: number; courses_tagged: number;
  obe_target_percent: number; registrar_does: boolean; can_edit: boolean;
  /** LINK-D (0591): placement figures from Eternity Placement when that link is on. */
  placement?: { source: string; placed: string; higher: string; exams: string; nirf: string } | null;
  /** 1117: confirmed research records of the last five years */ research?: ResearchTotals;
  exam?: { exams_counted: number; avg_days_to_result: number | null; appeared: number; grievance_students: number; grievance_requests: number } | null };
type Opt = { id: number; label: string };
type Row = DataRow;

const sum = (o?: Record<string, number>, test?: (k: string) => boolean) => Object.entries(o ?? {}).filter(([k]) => !test || test(k)).reduce((a, [, v]) => a + v, 0);
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "-");

function naacRows(s: Summary): Row[] {
  const female = sum(s.by_gender, (k) => /^f/i.test(k));
  const phdStaff = sum(s.staff_by_qualification, (k) => /ph\.?\s?d/i.test(k));
  const lastPass = s.pass_rates[0];
  const outgoing = (s.outgoing ?? []).reduce((a, o) => ({ ap: a.ap + o.appeared, pa: a.pa + o.passed }), { ap: 0, pa: 0 });
  return [
    ["1 Curricular aspects", "Programmes offered", s.programmes, "CampusTwin"],
    ["1 Curricular aspects", "Courses with course outcomes (CO)", `${s.courses_with_cos}/${s.courses}`, s.courses_with_cos < s.courses ? "Missing: add COs for the rest (Course outcomes)" : "CampusTwin"],
    ["1 Curricular aspects", "Programmes with programme outcomes (PO)", `${s.programmes_with_pos}/${s.programmes}`, s.programmes_with_pos < s.programmes ? "Missing: add POs (NBA)" : "CampusTwin"],
    ["2 Teaching-learning", "Students enrolled", s.students, "CampusTwin"],
    ["2 Teaching-learning", "Female students", `${female} (${pct(female, s.students)})`, "CampusTwin"],
    ["2 Teaching-learning", "Teaching staff", s.staff, "CampusTwin"],
    ["2 Teaching-learning", "Student : teacher ratio", s.staff ? `${Math.round(s.students / s.staff)} : 1` : "-", "CampusTwin"],
    ["2 Teaching-learning", "Teachers with PhD", `${phdStaff} (${pct(phdStaff, s.staff)})`, phdStaff ? "CampusTwin (staff qualification)" : "Missing: fill teachers' qualification in staff records"],
    ["2 Teaching-learning", "Courses measuring CO attainment", `${s.courses_tagged}/${s.courses}`, s.courses_tagged < s.courses ? "Missing: tag tests with COs" : "CampusTwin"],
    ["2 Teaching-learning", "Latest semester pass rate", lastPass ? `${pct(lastPass.all_passed, lastPass.students)} (${lastPass.semester})` : "-", lastPass ? "CampusTwin" : "Missing: no published results yet"],
    ["3 Research", "PhD scholars enrolled", s.phd_students, "CampusTwin"],
    ["3 Research", "Publications, patents, funded projects", researchLine(s.research) || "-", s.research ? "CampusTwin (Research, confirmed records)" : "Missing: no confirmed research records yet (Research)"],
    ["4 Infrastructure", "Library books", s.library_books, "CampusTwin (library)"],
    ["4 Infrastructure", "Classrooms, labs, ICT", "-", "Not kept in CampusTwin: from the estate office"],
    ["5 Student support", "Outgoing students passed", outgoing.ap ? `${outgoing.pa}/${outgoing.ap}` : "-", "CampusTwin"],
    ["5 Student support", "Students with disability", s.pwd ?? 0, "CampusTwin"],
    ["5 Student support", "Placements and higher studies", s.placement ? `Placed ${s.placement.placed}; higher studies ${s.placement.higher}` : "-", s.placement?.source ?? "Comes from the Placement product (link it in Settings, Linked products)"],
    ["6 Governance", "Staff by position", Object.entries(s.staff_by_title).map(([k, v]) => `${k} ${v}`).join(", ") || "-", "CampusTwin"],
    ["6 Governance", "Finance, audit, staff development", "-", "From the Finance and HR products"],
    ["7 Institutional values", "Students by category", Object.entries(s.by_category ?? {}).map(([k, v]) => `${k.toUpperCase()} ${v}`).join(", ") || "-", "CampusTwin"],
  ];
}

function nirfRows(s: Summary): Row[] {
  const female = sum(s.by_gender, (k) => /^f/i.test(k));
  const phdStaff = sum(s.staff_by_qualification, (k) => /ph\.?\s?d/i.test(k));
  const intake = (s.intake ?? []).reduce((a, p) => ({ i: a.i + (p.intake ?? 0), ad: a.ad + p.admitted }), { i: 0, ad: 0 });
  const states = Object.keys(s.by_state ?? {}).length;
  const topState = Object.entries(s.by_state ?? {}).sort((a, b) => b[1] - a[1])[0];
  const fy = (s.final_year ?? []).reduce((a, p) => ({ ap: a.ap + p.appeared, pa: a.pa + p.passed }), { ap: 0, pa: 0 });
  return [
    ["TLR Teaching, learning, resources", "Sanctioned intake / admitted (first year)", intake.i ? `${intake.i} / ${intake.ad}` : `- / ${intake.ad}`, intake.i ? "CampusTwin" : "Missing: set sanctioned intake per programme"],
    ["TLR Teaching, learning, resources", "Total students", s.students, "CampusTwin"],
    ["TLR Teaching, learning, resources", "PhD scholars", s.phd_students, "CampusTwin"],
    ["TLR Teaching, learning, resources", "Faculty / faculty with PhD", `${s.staff} / ${phdStaff}`, "CampusTwin"],
    ["TLR Teaching, learning, resources", "Financial resources (capital, operational spend)", "-", "From the Finance product"],
    ["RP Research and professional practice", "Publications, citations, IPR, projects", researchLine(s.research) || "-", s.research ? "CampusTwin (Research); NIRF takes citations from Scopus and Web of Science" : "Missing: no confirmed research records yet (Research)"],
    ["GO Graduation outcomes", "Final-year students passed", fy.ap ? `${fy.pa}/${fy.ap} (${pct(fy.pa, fy.ap)})` : "-", "CampusTwin"],
    ["GO Graduation outcomes", "Median salary, placed, higher studies", s.placement?.nirf ?? "-", s.placement?.source ?? "Comes from the Placement product (link it in Settings, Linked products)"],
    ["OI Outreach and inclusivity", "Female students", `${female} (${pct(female, s.students)})`, "CampusTwin"],
    ["OI Outreach and inclusivity", "States students come from", topState ? `${states} (most from ${topState[0]})` : "-", topState ? "CampusTwin" : "Missing: fill students' state of residence"],
    ["OI Outreach and inclusivity", "Students with disability", s.pwd ?? 0, "CampusTwin"],
    ["OI Outreach and inclusivity", "Economically and socially challenged", Object.entries(s.by_category ?? {}).map(([k, v]) => `${k.toUpperCase()} ${v}`).join(", ") || "-", "CampusTwin"],
    ["PR Perception", "Peer and employer perception", "-", "Survey by NIRF"],
  ];
}

function Settings({ s, canSwitch, switchNote, obe }: { s: Summary; canSwitch: boolean; switchNote: string | null; obe: ObeSummary }) {
  const [f, setF] = useState({ reg: s.registrar_does, target: String(s.obe_target_percent), weight: String(obe?.direct_weight ?? 80), level: String(obe?.target_level ?? 2) });
  const { pending, run, problem, said, hush } = useAct();
  return (
    <form noValidate className="space-y-6 rounded-[8px] bg-panel p-6" onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await saveAccreditationSettings(f.reg, Number(f.target)); if (!r.ok) return r; const o = await saveObeSettings(Number(f.weight), Number(f.level)); return o.ok ? r : { ok: false, error: o.error }; }, undefined, "Saved."); }}>
      <Checkbox label="The Registrar handles accreditation" help={`Every Registrar then gets this page without the IQAC title.${switchNote ? ` ${switchNote}` : ""}`} checked={f.reg} disabled={!canSwitch} onChange={(e) => setF({ ...f, reg: e.target.checked })} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Fld label="Marks to reach an outcome, %" htmlFor="ac-t"><Input id="ac-t" type="number" min={1} max={100} value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })} /></Fld>
        <Fld label="Weight of direct, %" hint={`Surveys get ${Math.max(0, 100 - (Number(f.weight) || 0))}%`} htmlFor="ac-w"><Input id="ac-w" type="number" min={0} max={100} value={f.weight} onChange={(e) => setF({ ...f, weight: e.target.value })} /></Fld>
        <Fld label="Usual target, 0 to 3" hint="An outcome can have its own" htmlFor="ac-l"><Input id="ac-l" type="number" min={0} max={3} step="0.1" value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })} /></Fld>
      </div>
      {problem && <Note ok={false}>{problem}</Note>}
      <Btn type="submit" kind="primary" disabled={pending}>{pending ? "Saving" : "Save"}</Btn>
      <Notice said={said} onClose={hush} />
    </form>
  );
}

export function AccreditationTabs({ summary, obe, programmes, courses, canSwitch, switchNote, tab }: { summary: Summary; obe: ObeSummary; programmes: Opt[]; courses: Opt[]; canSwitch: boolean; switchNote: string | null; tab: string }) {
  if (tab === "nba") return <ProgrammeObe programmes={programmes} canEdit={summary.can_edit} weight={Number(obe?.direct_weight ?? 80)} />;
  if (tab === "nirf") return <DataTable rows={nirfRows(summary)} file="NIRF data sheet.csv" title="NIRF data sheet" />;
  if (tab === "outcomes") return <CourseOutcomes courses={courses} canDeleteActions={summary.can_edit} />;
  if (tab === "vision") return <VisionMission />;
  if (tab === "settings" && summary.can_edit) return <Settings s={summary} canSwitch={canSwitch} switchNote={switchNote} obe={obe} />;
  return <NaacExport summary={summary} obe={obe} criteria={naacRows(summary)} />;
}

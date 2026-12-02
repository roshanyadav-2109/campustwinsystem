"use client";
import { useState, useTransition } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import type { Stats } from "@/components/courses/returns";
import { CourseOutcomes } from "@/components/accreditation/course-outcomes";
import { saveCsv } from "@/components/accreditation/csv";
import { saveAccreditationSettings } from "@/app/dashboard/accreditation/actions";
import { saveObeSettings } from "@/app/dashboard/accreditation/obe-actions";
import { ProgrammeObe } from "@/components/accreditation/programme-obe";
import { NaacExport, type ObeSummary } from "@/components/accreditation/naac-export";

export type Summary = Stats & { phd_students: number; library_books: number; programmes_with_pos: number; courses: number; courses_with_cos: number; courses_tagged: number;
  obe_target_percent: number; registrar_does: boolean; can_edit: boolean;
  /** LINK-D (0591): placement figures from Eternity Placement when that link is on. */
  placement?: { source: string; placed: string; higher: string; exams: string; nirf: string } | null;
  exam?: { exams_counted: number; avg_days_to_result: number | null; appeared: number; grievance_students: number; grievance_requests: number } | null };
type Opt = { id: number; label: string };
type Row = [string, string, string | number, string];
const TABS = [["naac", "NAAC"], ["nba", "NBA (outcomes)"], ["nirf", "NIRF"], ["outcomes", "Course outcomes"]] as const;
type Tab = (typeof TABS)[number][0] | "settings";

const sum = (o?: Record<string, number>, test?: (k: string) => boolean) => Object.entries(o ?? {}).filter(([k]) => !test || test(k)).reduce((a, [, v]) => a + v, 0);
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "-");

function naacRows(s: Summary): Row[] {
  const female = sum(s.by_gender, (k) => /^f/i.test(k));
  const phdStaff = sum(s.staff_by_qualification, (k) => /ph\.?\s?d/i.test(k));
  const lastPass = s.pass_rates[0];
  const outgoing = (s.outgoing ?? []).reduce((a, o) => ({ ap: a.ap + o.appeared, pa: a.pa + o.passed }), { ap: 0, pa: 0 });
  return [
    ["1 Curricular aspects", "Programmes offered", s.programmes, "CampusTwin"],
    ["1 Curricular aspects", "Courses with course outcomes (CO)", `${s.courses_with_cos} of ${s.courses}`, s.courses_with_cos < s.courses ? "Missing: add COs for the rest (Course outcomes tab)" : "CampusTwin"],
    ["1 Curricular aspects", "Programmes with programme outcomes (PO)", `${s.programmes_with_pos} of ${s.programmes}`, s.programmes_with_pos < s.programmes ? "Missing: add POs (NBA tab)" : "CampusTwin"],
    ["2 Teaching-learning", "Students enrolled", s.students, "CampusTwin"],
    ["2 Teaching-learning", "Female students", `${female} (${pct(female, s.students)})`, "CampusTwin"],
    ["2 Teaching-learning", "Teaching staff", s.staff, "CampusTwin"],
    ["2 Teaching-learning", "Student : teacher ratio", s.staff ? `${Math.round(s.students / s.staff)} : 1` : "-", "CampusTwin"],
    ["2 Teaching-learning", "Teachers with PhD", `${phdStaff} (${pct(phdStaff, s.staff)})`, phdStaff ? "CampusTwin (staff qualification)" : "Missing: fill teachers' qualification in staff records"],
    ["2 Teaching-learning", "Courses measuring CO attainment", `${s.courses_tagged} of ${s.courses}`, s.courses_tagged < s.courses ? "Missing: tag tests with COs" : "CampusTwin"],
    ["2 Teaching-learning", "Latest semester pass rate", lastPass ? `${pct(lastPass.all_passed, lastPass.students)} (${lastPass.semester})` : "-", lastPass ? "CampusTwin" : "Missing: no published results yet"],
    ["3 Research", "PhD scholars enrolled", s.phd_students, "CampusTwin"],
    ["3 Research", "Publications, patents, funded projects", "-", "Not kept in CampusTwin: collect from departments"],
    ["4 Infrastructure", "Library books", s.library_books, "CampusTwin (library)"],
    ["4 Infrastructure", "Classrooms, labs, ICT", "-", "Not kept in CampusTwin: from the estate office"],
    ["5 Student support", "Outgoing students passed", outgoing.ap ? `${outgoing.pa} of ${outgoing.ap}` : "-", "CampusTwin"],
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
    ["RP Research and professional practice", "Publications, citations, IPR, projects", "-", "Not kept in CampusTwin"],
    ["GO Graduation outcomes", "Final-year students passed", fy.ap ? `${fy.pa} of ${fy.ap} (${pct(fy.pa, fy.ap)})` : "-", "CampusTwin"],
    ["GO Graduation outcomes", "Median salary, placed, higher studies", s.placement?.nirf ?? "-", s.placement?.source ?? "Comes from the Placement product (link it in Settings, Linked products)"],
    ["OI Outreach and inclusivity", "Female students", `${female} (${pct(female, s.students)})`, "CampusTwin"],
    ["OI Outreach and inclusivity", "States students come from", topState ? `${states} (most from ${topState[0]})` : "-", topState ? "CampusTwin" : "Missing: fill students' state of residence"],
    ["OI Outreach and inclusivity", "Students with disability", s.pwd ?? 0, "CampusTwin"],
    ["OI Outreach and inclusivity", "Economically and socially challenged", Object.entries(s.by_category ?? {}).map(([k, v]) => `${k.toUpperCase()} ${v}`).join(", ") || "-", "CampusTwin"],
    ["PR Perception", "Peer and employer perception", "-", "Survey by NIRF"],
  ];
}

function RowsTable({ rows, file, title }: { rows: Row[]; file: string; title: string }) {
  const missing = rows.filter((r) => /^Missing/.test(r[3])).length;
  return (
    <Card>
      <CardHeader title={title} action={<Button size="sm" variant="subtle" onClick={() => saveCsv(file, ["Criterion", "Metric", "Value", "Source"], rows)}>Download CSV</Button>} />
      <CardBody className="space-y-2 text-[13px]">
        {missing > 0 && <p className="text-down">{missing} item{missing > 1 ? "s" : ""} still missing data in CampusTwin.</p>}
        <div className="overflow-x-auto"><table className="w-full"><thead><tr className="text-left text-ink-500"><th className="py-1 font-medium">Criterion</th><th className="py-1 font-medium">Metric</th><th className="py-1 font-medium">Value</th><th className="py-1 font-medium">Source</th></tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-hair align-top"><td className="py-1 pr-2 text-ink-500">{r[0]}</td><td className="py-1 pr-2">{r[1]}</td><td className="tabular py-1 pr-2 font-medium">{r[2]}</td>
            <td className={`py-1 ${/^Missing/.test(r[3]) ? "text-down" : "text-ink-500"}`}>{r[3]}</td></tr>)}</tbody></table></div>
      </CardBody>
    </Card>
  );
}

function Settings({ s, canSwitch, switchNote, obe }: { s: Summary; canSwitch: boolean; switchNote: string | null; obe: ObeSummary }) {
  const [reg, setReg] = useState(s.registrar_does);
  const [target, setTarget] = useState(String(s.obe_target_percent));
  const [weight, setWeight] = useState(String(obe?.direct_weight ?? 80));
  const [level, setLevel] = useState(String(obe?.target_level ?? 2));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <Card>
      <CardHeader title="Accreditation settings" />
      <CardBody className="space-y-3 text-[13px]">
        <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={reg} disabled={!canSwitch} onChange={(e) => setReg(e.target.checked)} />
          <span><span className="font-medium">Registrar handles accreditation</span><br /><span className="text-ink-500">Some colleges run NAAC and IQAC work from the Registrar&apos;s office. With this on, every Registrar gets this page without a separate IQAC title.{switchNote ? ` ${switchNote}` : ""}</span></span></label>
        <label className="block w-48">CO target (% marks)<Input className="mt-1" type="number" min={1} max={100} value={target} onChange={(e) => setTarget(e.target.value)} /></label>
        {msg && <p role={msg.ok ? "status" : "alert"} className={`font-medium ${msg.ok ? "text-up" : "text-down"}`}>{msg.text}</p>}
        <div className="flex flex-wrap gap-3">
          <label className="block w-56">Direct attainment weight (%)<Input className="mt-1" type="number" min={0} max={100} value={weight} onChange={(e) => setWeight(e.target.value)} />
            <span className="text-ink-500">Indirect (surveys) gets {Math.max(0, 100 - (Number(weight) || 0))}%. Common: 80/20.</span></label>
          <label className="block w-56">Default target level (0-3)<Input className="mt-1" type="number" min={0} max={3} step="0.1" value={level} onChange={(e) => setLevel(e.target.value)} />
            <span className="text-ink-500">A CO or PO can have its own.</span></label>
        </div>
        <Button size="sm" disabled={pending} onClick={() => start(async () => {
          const r = await saveAccreditationSettings(reg, Number(target));
          if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
          const o = await saveObeSettings(Number(weight), Number(level));
          setMsg(o.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: o.error });
        })}>Save</Button>
      </CardBody>
    </Card>
  );
}

export function AccreditationTabs({ summary, obe, programmes, courses, canSwitch, switchNote, initial }: { summary: Summary; obe: ObeSummary; programmes: Opt[]; courses: Opt[]; canSwitch: boolean; switchNote: string | null; initial?: string }) {
  const [tab, setTab] = useState<Tab>((["naac", "nba", "nirf", "outcomes", "settings"].includes(initial ?? "") ? initial : "naac") as Tab);
  const tabs: [Tab, string][] = [...TABS.map(([k, l]) => [k, l] as [Tab, string]), ...(summary.can_edit ? [["settings", "Settings"] as [Tab, string]] : [])];
  return (
    <div className="space-y-4">
      <div role="tablist" className="flex flex-wrap gap-1 border-b border-hair">
        {tabs.map(([k, l]) => <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)}
          className={`-mb-px border-b-2 px-3 py-2 text-[13px] font-medium ${tab === k ? "border-[#0F6CBD] text-ink-900" : "border-transparent text-ink-500 hover:text-ink-900"}`}>{l}</button>)}
      </div>
      {tab === "naac" && <NaacExport summary={summary} obe={obe} />}
      {tab === "naac" && <RowsTable rows={naacRows(summary)} file="NAAC data by criterion.csv" title="NAAC: summary by criterion" />}
      {tab === "nba" && <ProgrammeObe programmes={programmes} canEdit={summary.can_edit} weight={Number(obe?.direct_weight ?? 80)} />}
      {tab === "nirf" && <RowsTable rows={nirfRows(summary)} file="NIRF data sheet.csv" title="NIRF data sheet" />}
      {tab === "outcomes" && <CourseOutcomes courses={courses} canDeleteActions={summary.can_edit} />}
      {tab === "settings" && summary.can_edit && <Settings s={summary} canSwitch={canSwitch} switchNote={switchNote} obe={obe} />}
    </div>
  );
}

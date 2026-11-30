"use client";
import { useEffect, useState, useTransition } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import type { Stats } from "@/components/courses/returns";
import { CourseOutcomes } from "@/components/accreditation/course-outcomes";
import { saveCsv } from "@/components/accreditation/csv";
import { loadProgramme, savePo, deletePo, saveAccreditationSettings, type Po } from "@/app/dashboard/accreditation/actions";

export type Summary = Stats & { phd_students: number; library_books: number; programmes_with_pos: number; courses: number; courses_with_cos: number; courses_tagged: number;
  obe_target_percent: number; registrar_does: boolean; can_edit: boolean };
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
    ["5 Student support", "Placements and higher studies", "-", "Comes from the Placement product later"],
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
    ["GO Graduation outcomes", "Median salary, placed, higher studies", "-", "Comes from the Placement product later"],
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

function ProgrammeOutcomes({ programmes, canEdit }: { programmes: Opt[]; canEdit: boolean }) {
  const [prog, setProg] = useState(programmes[0]?.id ?? 0);
  const [pos, setPos] = useState<Po[] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [kind, setKind] = useState<"po" | "pso">("po"); const [code, setCode] = useState(""); const [stmt, setStmt] = useState("");
  const [pending, start] = useTransition();
  const load = (id: number) => start(async () => { const r = await loadProgramme(id); if (r.ok) setPos(r.pos); else setMsg({ ok: false, text: r.error }); });
  const run = (p: Promise<{ ok: boolean; message?: string; error?: string }>) => start(async () => {
    const r = await p; setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error ?? "Failed." });
    if (r.ok) { const d = await loadProgramme(prog); if (d.ok) setPos(d.pos); }
  });
  useEffect(() => { if (prog) load(prog); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const label = programmes.find((p) => p.id === prog)?.label ?? "Programme";
  if (!programmes.length) return <p className="text-[13px] text-ink-500">No programmes yet. Add them in Settings → Programmes.</p>;
  return (
    <Card>
      <CardHeader title="Programme outcomes and attainment"
        action={pos && pos.length > 0 && <Button size="sm" variant="subtle" onClick={() => saveCsv(`PO attainment - ${label}.csv`, ["Type", "Code", "Statement", "COs mapped", "COs measured", "Attainment (0-3)"],
          pos.map((p) => [p.kind.toUpperCase(), p.code, p.statement, p.mapped_cos ?? 0, p.measured_cos ?? 0, p.attainment ?? "not measured yet"]))}>Download CSV</Button>} />
      <CardBody className="space-y-3 text-[13px]">
        <label className="block max-w-md">Programme<Select className="mt-1" value={prog} onChange={(e) => { const id = Number(e.target.value); setProg(id); setPos(null); setMsg(null); load(id); }}>
          {programmes.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</Select></label>
        {msg && <p role={msg.ok ? "status" : "alert"} className={`font-medium ${msg.ok ? "text-up" : "text-down"}`}>{msg.text}</p>}
        <p className="text-ink-500">A PO&apos;s attainment is the mapping-weighted average of the levels of the COs mapped to it (0 to 3). It fills in as teachers tag tests with COs.</p>
        {pos && (pos.length === 0 ? <p className="text-ink-500">No programme outcomes yet. NBA programmes usually have 12 POs and 2 to 3 PSOs.</p> :
          <table className="w-full"><thead><tr className="text-left text-ink-500"><th className="py-1 font-medium">Code</th><th className="py-1 font-medium">Statement</th><th className="py-1 text-right font-medium">COs mapped</th><th className="py-1 text-right font-medium">Attainment</th><th /></tr></thead>
            <tbody>{pos.map((p) => <tr key={p.id} className="border-t border-hair align-top"><td className="py-1 font-medium">{p.code}<span className="ml-1 text-[11px] text-ink-500">{p.kind.toUpperCase()}</span></td><td className="py-1">{p.statement}</td>
              <td className="tabular py-1 text-right">{p.mapped_cos ?? 0}</td><td className={`tabular py-1 text-right ${p.attainment == null ? "text-ink-500" : ""}`}>{p.attainment ?? "not measured yet"}</td>
              <td className="py-1 text-right">{canEdit && <button type="button" className="text-[12px] text-down hover:underline" disabled={pending} onClick={() => run(deletePo(p.id))}>Remove</button>}</td></tr>)}</tbody></table>)}
        {canEdit && <div className="flex flex-wrap items-end gap-2">
          <label>Type<Select className="mt-1" value={kind} onChange={(e) => setKind(e.target.value as "po" | "pso")}><option value="po">PO</option><option value="pso">PSO</option></Select></label>
          <label className="w-24">Code<Input className="mt-1" value={code} maxLength={12} placeholder={kind === "po" ? "PO1" : "PSO1"} onChange={(e) => setCode(e.target.value)} /></label>
          <label className="min-w-[16rem] flex-1">Statement<Input className="mt-1" value={stmt} maxLength={600} onChange={(e) => setStmt(e.target.value)} /></label>
          <Button size="sm" disabled={pending} onClick={() => { run(savePo(prog, kind, code, stmt)); setCode(""); setStmt(""); }}>Add</Button>
        </div>}
      </CardBody>
    </Card>
  );
}

function Settings({ s, canSwitch, switchNote }: { s: Summary; canSwitch: boolean; switchNote: string | null }) {
  const [reg, setReg] = useState(s.registrar_does);
  const [target, setTarget] = useState(String(s.obe_target_percent));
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
        <Button size="sm" disabled={pending} onClick={() => start(async () => { const r = await saveAccreditationSettings(reg, Number(target)); setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error }); })}>Save</Button>
      </CardBody>
    </Card>
  );
}

export function AccreditationTabs({ summary, programmes, courses, canSwitch, switchNote, initial }: { summary: Summary; programmes: Opt[]; courses: Opt[]; canSwitch: boolean; switchNote: string | null; initial?: string }) {
  const [tab, setTab] = useState<Tab>((["naac", "nba", "nirf", "outcomes", "settings"].includes(initial ?? "") ? initial : "naac") as Tab);
  const tabs: [Tab, string][] = [...TABS.map(([k, l]) => [k, l] as [Tab, string]), ...(summary.can_edit ? [["settings", "Settings"] as [Tab, string]] : [])];
  return (
    <div className="space-y-4">
      <div role="tablist" className="flex flex-wrap gap-1 border-b border-hair">
        {tabs.map(([k, l]) => <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)}
          className={`-mb-px border-b-2 px-3 py-2 text-[13px] font-medium ${tab === k ? "border-[#0F6CBD] text-ink-900" : "border-transparent text-ink-500 hover:text-ink-900"}`}>{l}</button>)}
      </div>
      {tab === "naac" && <RowsTable rows={naacRows(summary)} file="NAAC data by criterion.csv" title="NAAC: data by criterion" />}
      {tab === "nba" && <ProgrammeOutcomes programmes={programmes} canEdit={summary.can_edit} />}
      {tab === "nirf" && <RowsTable rows={nirfRows(summary)} file="NIRF data sheet.csv" title="NIRF data sheet" />}
      {tab === "outcomes" && <CourseOutcomes courses={courses} />}
      {tab === "settings" && summary.can_edit && <Settings s={summary} canSwitch={canSwitch} switchNote={switchNote} />}
    </div>
  );
}

"use client";
// Teachers' weekly hours this semester: too much, too little and timetable clashes first. The limits are set in the side panel.
// Hours come from the courses each teacher is allotted (lecture, tutorial and practical hours; a teacher of one part gets that
// part's hours, each lab batch is its own session, an elective taught to several sections together counts once).
import { useState } from "react";
import { saveWorkloadLimits } from "@/app/dashboard/workload/actions";
import { CsvButton } from "@/components/courses/csv-button";
import { FactBlocks, Facts, PanelButton, useClosePanel, usePanelOpen } from "@/components/student/record-list";
import { Notice, Records, State, useAct } from "@/components/student/records";
import { Btn, Fld, Input, Note, PageHead } from "@/ui/parts";
import { Bar, Insight, InsightRow, SidePanel } from "@/ui/kit";
import { StaffName } from "@/ui/student-name";

export type WorkloadRow = { staff_id: number; staff_name: string; department: string | null; courses: string | null; sections: number; planned_hours: number; timetabled_periods: number; clashes: number; load: string };

function Limits({ min, max, done }: { min: number; max: number; done: (words: string) => void }) {
  const close = useClosePanel();
  const [lo, setLo] = useState(String(min));
  const [hi, setHi] = useState(String(max));
  const { pending, run, problem } = useAct();
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); run(() => saveWorkloadLimits(lo, hi), () => { done("Limits saved."); close(); }); }}>
      <div className="grid grid-cols-2 gap-4">
        <Fld label="Fewest hours a week" htmlFor="wl-lo"><Input id="wl-lo" inputMode="numeric" required value={lo} onChange={(e) => setLo(e.target.value)} /></Fld>
        <Fld label="Most hours a week" htmlFor="wl-hi"><Input id="wl-hi" inputMode="numeric" required value={hi} onChange={(e) => setHi(e.target.value)} /></Fld>
      </div>
      {problem && <Note ok={false}>{problem}</Note>}
      <Btn type="submit" kind="primary" disabled={pending}>{pending ? "Saving" : "Save limits"}</Btn>
    </form>
  );
}

const clashes = (n: number) => `${n} ${n === 1 ? "clash" : "clashes"}`;
const LOAD: Record<string, string> = { over: "Too many hours", under: "Few hours" };

export function WorkloadTable({ rows, min, max, semester, file, canSet }: { rows: WorkloadRow[]; min: number; max: number; semester: string; file: string; canSet: boolean }) {
  const [open, setOpen] = usePanelOpen<string>(null);
  const { said, setSaid, hush } = useAct();
  const over = rows.filter((r) => r.load === "over").length, under = rows.filter((r) => r.load === "under").length, clash = rows.filter((r) => r.clashes > 0).length;
  const list = [...rows].sort((a, b) => Number(b.clashes > 0) - Number(a.clashes > 0) || Number(b.load === "over") - Number(a.load === "over") || Number(b.planned_hours) - Number(a.planned_hours));
  const top = Math.max(max, ...rows.map((r) => Number(r.planned_hours)));
  const now = rows.find((r) => String(r.staff_id) === open) ?? null;
  const departments = [...new Set(rows.map((r) => r.department).filter((d): d is string => !!d))].sort();
  return (
    <>
      <PageHead title="Workload">
        {rows.length > 0 && <CsvButton filename={file} headers={["Teacher", "Department", "Courses", "Sections", "Hours a week", "Timetabled periods", "Clashes", "Load"]} rows={rows.map((r) => [r.staff_name, r.department, r.courses, r.sections, r.planned_hours, r.timetabled_periods, r.clashes, r.load])} />}
        {canSet && <PanelButton label="Set the limits" title="Hours a week" kind="secondary"><Limits key={`${min}-${max}`} min={min} max={max} done={(text) => setSaid({ ok: true, text })} /></PanelButton>}
      </PageHead>
      <FactBlocks facts={[["Semester", semester], ["Hours a week", `${min} to ${max}`]]} />
      {rows.length > 0 && (
        <InsightRow>
          <Insight title="Too many hours" figure={over} bad={over > 0} word={over === 1 ? "teacher" : "teachers"} />
          <Insight title="Few hours" figure={under} word={under === 1 ? "teacher" : "teachers"} />
          <Insight title="Timetable clashes" figure={clash} bad={clash > 0} word={clash === 1 ? "teacher" : "teachers"} />
          <Insight title="Teachers" figure={rows.length} />
        </InsightRow>
      )}
      <Records<WorkloadRow> title="Teachers" rows={list} page={30} none="No courses are allotted this semester." rowKey={(r) => String(r.staff_id)} name={(r) => r.staff_name} open={open} onOpen={setOpen}
        filters={[
          { key: "load", label: "Show", all: "All teachers", options: [{ value: "over", label: "Too many hours" }, { value: "under", label: "Few hours" }, { value: "clash", label: "Timetable clashes" }], test: (r, v) => (v === "clash" ? r.clashes > 0 : r.load === v) },
          ...(departments.length > 1 ? [{ key: "dept", label: "Department", all: "All", options: departments.map((d) => ({ value: d, label: d })), test: (r: WorkloadRow, v: string) => r.department === v }] : []),
        ]}
        cols={[
          { head: "Teacher", lead: true, width: "17%", cell: (r) => <StaffName id={r.staff_id} name={r.staff_name} /> }, { head: "Department", cell: (r) => r.department ?? "" }, { head: "Sections", align: "r", width: "88px", cell: (r) => r.sections },
          { head: "Hours a week", width: "19%", cell: (r) => <span className="flex items-center gap-3"><span className="w-8 text-right tabular-nums">{Number(r.planned_hours)}</span><Bar pct={(100 * Number(r.planned_hours)) / top} mark={(100 * max) / top} bad={r.load === "over"} label={`${Number(r.planned_hours)} hours, at most ${max}`} width={110} /></span> },
          { head: "Timetabled", align: "r", width: "115px", cell: (r) => r.timetabled_periods },
          { head: "Look at", width: "13%", cell: (r) => (r.clashes ? <State kind="act" word={clashes(r.clashes)} /> : r.load === "over" ? <State kind="act" word={LOAD.over} /> : LOAD[r.load] ?? "") },
        ]} />
      <SidePanel open={!!now} onClose={() => setOpen(null)} title={now?.staff_name ?? ""}>
        {now && <Facts facts={[["Teacher", <StaffName key="t" id={now.staff_id} name={now.staff_name} />], ["Department", now.department], ["Courses", now.courses], ["Sections", String(now.sections)], ["Hours a week", `${Number(now.planned_hours)}${LOAD[now.load] ? `, ${LOAD[now.load].toLowerCase()}` : ""}`], ["Timetabled", `${now.timetabled_periods} periods`], ["Clashes", now.clashes ? clashes(now.clashes) : null]]} />}
      </SidePanel>
      <Notice said={said} onClose={hush} />
    </>
  );
}

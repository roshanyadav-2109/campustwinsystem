"use client";
import { useEffect, useState } from "react";
import { loadCourse, saveCo, deleteCo, setMapping, setTag, type Co, type CourseData, type Test } from "@/app/dashboard/accreditation/actions";
import { saveCsv } from "@/components/accreditation/csv";
import { setTarget } from "@/app/dashboard/accreditation/obe-actions";
import { AttainmentCharts } from "@/components/accreditation/obe-charts";
import { QuestionMarks } from "@/components/accreditation/question-marks";
import { Rubrics } from "@/components/accreditation/rubrics";
import { Surveys } from "@/components/accreditation/surveys";
import { ActionPlans } from "@/components/accreditation/action-plans";
import { Met, Said, lv, useRun, type Msg } from "@/components/accreditation/obe-ui";
import { Facts, PanelButton, usePanelOpen } from "@/components/student/record-list";
import { Records } from "@/components/student/records";
import { Btn, BtnRow, Empty, Filter, FilterBar, Fld, Input, Note, Select, Textarea } from "@/ui/parts";
import { Bar, Choices, ConfirmDialog, SidePanel } from "@/ui/kit";

type Opt = { id: number; label: string };
const BLOOM = ["remember", "understand", "apply", "analyse", "evaluate", "create"];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const VIEWS = [["attain", "Outcomes and attainment"], ["map", "Links to programme outcomes"], ["tests", "Tests that measure them"], ["questions", "Marks by question"], ["rubrics", "Rubrics"], ["survey", "Course exit survey"], ["actions", "Action plans"]] as const;
const STRENGTH = [{ value: "0", label: "None" }, { value: "1", label: "1 low" }, { value: "2", label: "2 medium" }, { value: "3", label: "3 high" }];

/** The word of a target typed at the side, and its button. */
export function TargetField({ target, busy, onSave }: { target: number; busy: boolean; onSave: (v: number | null) => void }) {
  const [v, setV] = useState(String(target));
  return <Fld label="Target, 0 to 3" hint="Empty: the usual target" htmlFor="ob-t"><span className="flex gap-2"><Input id="ob-t" inputMode="decimal" className="w-24!" value={v} onChange={(e) => setV(e.target.value)} /><Btn disabled={busy || v === String(target)} onClick={() => onSave(v.trim() === "" ? null : Number(v))}>Save target</Btn></span></Fld>;
}

// One course's outcomes: the COs, how they map to the programme's POs, which tests measure each, and attainment.
// Used by the IQAC on the Accreditation page and by teachers on "Course outcomes".
export function CourseOutcomes({ courses, canDeleteActions = false }: { courses: Opt[]; canDeleteActions?: boolean }) {
  const [course, setCourse] = useState(courses[0]?.id ?? 0);
  const [view, setView] = useState<string>("attain");
  const [data, setData] = useState<CourseData | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [open, setOpen] = usePanelOpen<string>(null);       // a row, or "new"
  const [f, setF] = useState({ code: "", stmt: "", bloom: "" });
  const [sure, setSure] = useState(false);
  const read = async () => { const r = await loadCourse(course); if (r.ok) setData(r); else { setData(null); setMsg({ ok: false, text: r.error }); } };
  const { pending, start, run } = useRun(read, setMsg);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (course) start(read); }, [course]);
  if (!courses.length) return <Empty icon="classes" title="No courses yet" line="They appear once the office allots them." />;
  const label = courses.find((c) => c.id === course)?.label ?? "Course", bad = msg && !msg.ok ? msg.text : null;
  const show = (id: string | null) => { setMsg(null); setF({ code: "", stmt: "", bloom: "" }); setOpen(id); };
  const picker = (
    <>
      <Filter label="Course" value={String(course)} onChange={(v) => { show(null); setData(null); setCourse(Number(v)); }} options={courses.map((c) => ({ value: String(c.id), label: c.label }))} />
      <Filter label="Show" value={view} onChange={(v) => { show(null); setView(v); }} options={VIEWS.map(([value, l]) => ({ value, label: l }))} />
    </>
  );
  if (!data) return <><FilterBar label="Course outcomes">{picker}</FilterBar><Said msg={msg} onClose={() => setMsg(null)} />{pending && <p role="status">Opening the course</p>}</>;
  if (view === "questions") return <QuestionMarks key={course} tests={data.tests} picker={picker} />;
  if (view === "rubrics") return <Rubrics key={course} courseId={course} cos={data.cos} picker={picker} />;
  if (view === "survey") return <Surveys key={course} scope={{ course }} picker={picker} />;
  if (view === "actions") return <><FilterBar label="Course outcomes">{picker}</FilterBar><ActionPlans key={course} kind="co" title={`CO action plans - ${label}`} canPlan canDelete={canDeleteActions} outcomes={data.cos.map((c) => ({ id: c.co_id, code: c.code, final: c.final, target: Number(c.target), met: c.met }))} /></>;

  const level = (co: number, po: number) => data.map.find((m) => m.co_id === co && m.po_id === po)?.level ?? 0;
  const co = view === "tests" ? undefined : data.cos.find((c) => String(c.co_id) === open), test = view === "tests" ? data.tests.find((t) => String(t.id) === open) : undefined;
  const add = () => run((async () => { const r = await saveCo(course, f.code, f.stmt, f.bloom || null); if (r.ok) setOpen(null); return r; })(), "Outcome added.");
  const right = view === "attain" && (
    <BtnRow>
      <PanelButton kind="secondary" label="How we work this out"><dl className="space-y-4">
        <div><dt className="font-semibold">Direct</dt><dd>A student reaches an outcome with at least {data.target}% of the marks that measure it: question marks where entered, else the tests chosen for it, and rubrics. Level 3 when 70% of students reach it, 2 at 60%, 1 at 50%.</dd></div>
        <div><dt className="font-semibold">Indirect</dt><dd>The course exit survey.</dd></div><div><dt className="font-semibold">Final</dt><dd>Direct and indirect by the institution&apos;s weights; direct only until someone answers.</dd></div></dl></PanelButton>
      {data.cos.length > 0 && <Btn icon="download" onClick={() => saveCsv(`CO attainment - ${label}.csv`, ["CO", "Statement", "Bloom level", "Measured by", "Students", `Reached ${data.target}%`, "% of students", "Direct (0-3)", "Indirect (0-3)", "Survey answers", "Final (0-3)", "Target", "Met"],
        data.cos.map((c) => [c.code, c.statement, c.bloom ?? "", c.tests, c.students, c.reached, c.pct ?? "", c.level ?? "", c.indirect ?? "", c.answers, c.final ?? "", c.target, c.met == null ? "" : c.met ? "yes" : "no"]))}>Download</Btn>}
      <Btn kind="primary" icon="new" onClick={() => show("new")}>Add an outcome</Btn>
    </BtnRow>
  );
  const none = "No course outcomes yet, usually 4 to 6 for a course";
  return (
    <>
      <FilterBar label="Course outcomes" right={right || undefined}>{picker}</FilterBar>
      {!open && <Said msg={msg} onClose={() => setMsg(null)} />}
      {view === "attain" && <>
        <AttainmentCharts data={data.cos.map((c) => ({ code: c.code, attained: c.final, target: Number(c.target) }))} />
        <Records title="Course outcomes" rows={data.cos} rowKey={(c) => String(c.co_id)} name={(c) => `${c.code} ${c.statement}`} none={none} page={30} open={open} onOpen={show}
          cols={[{ head: "Code", cell: (c) => c.code, width: "8%" }, { head: "Students will be able to", cell: (c) => c.statement, lead: true }, { head: "Students reaching it", cell: (c) => (c.students ? <Bar pct={Number(c.pct ?? 0)} label={`${c.reached} of ${c.students} students`} /> : ""), width: "18%" },
            { head: "Final", cell: (c) => lv(c.final), align: "r", width: "8%" }, { head: "Target", cell: (c) => lv(c.target), align: "r", width: "8%" }, { head: "State", cell: (c) => <Met met={c.met} />, align: "c", width: "14%" }]} />
      </>}
      {view === "map" && (data.cos.length === 0 ? <Empty icon="classes" title={none} /> : !data.programmes.length ? <Empty icon="classes" title="This course is not in any programme yet" /> : data.programmes.map((p) => (
        p.pos.length === 0 ? <p key={p.id} className="mb-5">{p.code}: no programme outcomes yet. The IQAC or programme coordinator adds them on the Accreditation page.</p>
          : <div key={p.id} className="overflow-x-auto"><Records title={p.code} named rows={data.cos} rowKey={(c) => String(c.co_id)} name={(c) => c.code} none="" page={30} open={open} onOpen={show} cols={[{ head: "Outcome", cell: (c) => c.code, lead: true }, ...p.pos.map((po) => ({ head: po.code, cell: (c: Co) => level(c.co_id, po.id) || "", align: "c" as const }))]} /></div>
      )))}
      {view === "tests" && (data.cos.length === 0 ? <Empty icon="classes" title={none} /> : <Records art="no-exams" title="Tests" rows={data.tests} rowKey={(t) => String(t.id)} name={(t) => t.name} none="No tests for this course this year yet" page={30} open={open} onOpen={show}
        cols={[{ head: "Test", cell: (t: Test) => t.name, lead: true }, { head: "Section", cell: (t) => t.section, width: "20%" }, { head: "Marks", cell: (t) => t.max_marks, align: "r", width: "11%" }, { head: "Measures", cell: (t) => data.cos.filter((c) => t.cos.includes(c.co_id)).map((c) => c.code).join(", ") || "Nothing here yet", width: "32%" }]} />)}

      <SidePanel open={open === "new" || !!co || !!test} onClose={() => setOpen(null)} title={co ? co.code : test ? test.name : "Add a course outcome"} foot={open === "new" && <Btn kind="primary" disabled={pending || !f.code.trim() || !f.stmt.trim()} onClick={add}>{pending ? "Saving" : "Add"}</Btn>}>
        <div className="space-y-6">
          {msg && !sure && <Note ok={msg.ok}>{msg.text}</Note>}
          {open === "new" && <>
            <Fld label="Code" htmlFor="co-c"><Input required id="co-c" maxLength={12} placeholder="CO1" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></Fld>
            <Fld label="Statement" htmlFor="co-s"><Textarea required id="co-s" rows={3} maxLength={600} placeholder="Students will be able to" value={f.stmt} onChange={(e) => setF({ ...f, stmt: e.target.value })} /></Fld>
            <Fld label="Bloom level" htmlFor="co-b"><Select id="co-b" value={f.bloom} onChange={(e) => setF({ ...f, bloom: e.target.value })}><option value="">Not set</option>{BLOOM.map((b) => <option key={b} value={b}>{cap(b)}</option>)}</Select></Fld>
          </>}
          {co && <p>{co.statement}</p>}
          {co && view === "attain" && <>
            <Facts facts={[["Bloom level", co.bloom && cap(co.bloom)], ["Measured by", `${co.tests} test${co.tests === 1 ? "" : "s"}`], ["Students reaching it", co.students ? `${co.reached}/${co.students} (${co.pct}%)` : null], ["Direct", lv(co.level)], ["Indirect", co.answers ? `${lv(co.indirect)} from ${co.answers} answer${co.answers === 1 ? "" : "s"}` : "No answers yet"], ["Final", lv(co.final)], ["Open action plans", co.open_actions || null]]} />
            <TargetField key={`${co.co_id}-${co.target}`} target={co.target} busy={pending} onSave={(v) => run(setTarget("co", co.co_id, v), "Target saved.")} />
            <Btn kind="danger" disabled={pending} onClick={() => { setMsg(null); setSure(true); }}>Remove the outcome</Btn>
          </>}
          {co && view === "map" && data.programmes.filter((p) => p.pos.length).map((p) => <section key={p.id} className="space-y-4">{data.programmes.length > 1 && <h3 className="text-[16px] font-semibold">{p.code}</h3>}{p.pos.map((po) => <Fld key={po.id} label={po.code} hint={po.statement}><Choices label={`${co.code} to ${po.code}`} disabled={pending} value={String(level(co.co_id, po.id))} onChange={([v]) => run(setMapping(co.co_id, po.id, Number(v)))} options={STRENGTH} /></Fld>)}</section>)}
          {test && <Fld label="This test measures"><Choices many label="This test measures" disabled={pending} value={test.cos.map(String)} options={data.cos.map((c) => ({ value: String(c.co_id), label: c.code }))}
            onChange={(next) => { const was = test.cos.map(String), id = next.find((x) => !was.includes(x)) ?? was.find((x) => !next.includes(x)); if (id) run(setTag(test.id, Number(id), next.includes(id))); }} /></Fld>}
        </div>
      </SidePanel>
      {co && <ConfirmDialog open={sure} onClose={() => setSure(false)} title={`Remove ${co.code}?`} confirm="Remove" busy={pending} error={bad} onConfirm={() => run((async () => { const r = await deleteCo(co.co_id); if (r.ok) { setSure(false); setOpen(null); } return r; })(), "Outcome removed.")} />}
    </>
  );
}

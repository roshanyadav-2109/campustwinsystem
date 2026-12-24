"use client";
import { useEffect, useState } from "react";
import { savePo, deletePo } from "@/app/dashboard/accreditation/actions";
import { programmeObe, setTarget, type PoRow, type ProgCo, type MatrixCell } from "@/app/dashboard/accreditation/obe-actions";
import { saveCsv } from "@/components/accreditation/csv";
import { AttainmentCharts } from "@/components/accreditation/obe-charts";
import { TargetField } from "@/components/accreditation/course-outcomes";
import { Surveys } from "@/components/accreditation/surveys";
import { ActionPlans } from "@/components/accreditation/action-plans";
import { type Msg, Met, Said, useRun, lv } from "@/components/accreditation/obe-ui";
import { Facts, PanelButton, usePanelOpen } from "@/components/student/record-list";
import { Records } from "@/components/student/records";
import { Btn, BtnRow, Empty, Filter, FilterBar, Fld, Input, Note, Textarea } from "@/ui/parts";
import { Choices, ConfirmDialog, SidePanel } from "@/ui/kit";

type Opt = { id: number; label: string };
const VIEWS = [["po", "Programme outcomes"], ["matrix", "Courses and programme outcomes"], ["cos", "Outcomes of all courses"], ["surveys", "Exit, alumni, employer surveys"], ["actions", "Action plans"]] as const;

// NBA tab (0270 + 0490/0491): POs and PSOs with direct, indirect and final attainment against targets, the
// course-PO matrix and every course's CO attainment (the SAR tables), programme surveys and action plans.
export function ProgrammeObe({ programmes, canEdit, weight }: { programmes: Opt[]; canEdit: boolean; weight: number }) {
  const [msg, setMsg] = useState<Msg>(null);
  const [prog, setProg] = useState(programmes[0]?.id ?? 0);
  const [view, setView] = useState<string>("po");
  const [d, setD] = useState<{ pos: PoRow[]; cos: ProgCo[]; matrix: MatrixCell[] } | null>(null);
  const [open, setOpen] = usePanelOpen<string>(null);
  const [f, setF] = useState({ kind: "po" as "po" | "pso", code: "", stmt: "" });
  const [sure, setSure] = useState(false);
  const load = async () => { const r = await programmeObe(prog); if (r.ok) setD(r.data); else { setD(null); setMsg({ ok: false, text: r.error }); } };
  const { pending, start, run } = useRun(load, setMsg);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (prog) start(load); }, [prog]);
  if (!programmes.length) return <Empty icon="classes" title="No programmes yet" line="Add them in Settings, Programmes." />;
  const label = programmes.find((p) => p.id === prog)?.label ?? "Programme";
  const show = (id: string | null) => { setMsg(null); setF({ kind: "po", code: "", stmt: "" }); setOpen(id); };
  const picker = (
    <>
      <Filter label="Programme" value={String(prog)} onChange={(v) => { show(null); setD(null); setProg(Number(v)); }} options={programmes.map((p) => ({ value: String(p.id), label: p.label }))} />
      <Filter label="Show" value={view} onChange={(v) => { show(null); setView(v); }} options={VIEWS.map(([value, l]) => ({ value, label: l }))} />
    </>
  );
  if (view === "surveys") return <Surveys key={prog} scope={{ programme: prog }} picker={picker} />;
  if (!d) return <><FilterBar label="NBA">{picker}</FilterBar><Said msg={msg} onClose={() => setMsg(null)} />{pending && <p role="status">Opening the programme</p>}</>;
  if (view === "actions") return <><FilterBar label="NBA">{picker}</FilterBar><ActionPlans key={prog} kind="po" title={`PO action plans - ${label}`} canPlan={canEdit} canDelete={canEdit} outcomes={d.pos.map((p) => ({ id: p.po_id, code: p.code, final: p.final, target: Number(p.target), met: p.met }))} /></>;

  const courses = [...new Map(d.matrix.map((m) => [m.course_id, m])).values()], now = d.pos.find((p) => String(p.po_id) === open);
  const strength = (course: number, po: number) => d.matrix.find((m) => m.course_id === course && m.po_id === po)?.strength;
  const add = () => run((async () => { const r = await savePo(prog, f.kind, f.code, f.stmt); if (r.ok) setOpen(null); return r; })(), "Outcome added.");
  const right = view === "po" ? (
    <BtnRow>
      <PanelButton kind="secondary" label="How it is worked out"><dl className="space-y-4"><div><dt className="font-semibold">Direct</dt><dd>The average of the course outcomes linked to each programme outcome, by the strength of the link.</dd></div><div><dt className="font-semibold">Indirect</dt><dd>Programme exit, alumni and employer surveys.</dd></div><div><dt className="font-semibold">Final</dt><dd>{weight}% direct and {100 - weight}% indirect; direct only until someone answers.</dd></div></dl></PanelButton>
      {d.pos.length > 0 && <Btn icon="download" onClick={() => saveCsv(`PO attainment - ${label}.csv`, ["Type", "Code", "Statement", "COs mapped", "COs measured", "Direct (0-3)", "Indirect (0-3)", "Survey answers", `Final (${weight}/${100 - weight})`, "Target", "Met"],
        d.pos.map((p) => [p.kind.toUpperCase(), p.code, p.statement, p.mapped_cos, p.measured_cos, p.direct ?? "", p.indirect ?? "", p.answers, p.final ?? "", p.target, p.met == null ? "" : p.met ? "yes" : "no"]))}>Download</Btn>}
      {canEdit && <Btn kind="primary" icon="new" onClick={() => show("new")}>Add an outcome</Btn>}
    </BtnRow>
  ) : view === "matrix" ? courses.length > 0 && <Btn icon="download" onClick={() => saveCsv(`NBA SAR course-PO matrix - ${label}.csv`, ["Semester", "Course", ...d.pos.map((p) => p.code)], courses.map((c) => [c.semester_no ?? "", `${c.course_code} ${c.course_name}`, ...d.pos.map((p) => strength(c.course_id, p.po_id) ?? "")]))}>Download</Btn>
    : d.cos.length > 0 && <Btn icon="download" onClick={() => saveCsv(`NBA SAR CO attainment - ${label}.csv`, ["Semester", "Course", "CO", "Statement", "Measured by", "Direct", "Indirect", "Final", "Target", "Met"],
      d.cos.map((c) => [c.semester_no ?? "", `${c.course_code} ${c.course_name}`, c.co_code, c.statement, c.measures, c.direct ?? "", c.indirect ?? "", c.final ?? "", c.target, c.met == null ? "" : c.met ? "yes" : "no"]))}>Download</Btn>;
  return (
    <>
      <FilterBar label="NBA" right={right || undefined}>{picker}</FilterBar>
      {!open && <Said msg={msg} onClose={() => setMsg(null)} />}
      {view === "po" && <>
        <AttainmentCharts data={d.pos.map((p) => ({ code: p.code, attained: p.final, target: Number(p.target) }))} />
        <Records title="Programme outcomes" rows={d.pos} rowKey={(p) => String(p.po_id)} name={(p) => `${p.code} ${p.statement}`} none="No programme outcomes yet. NBA programmes usually have 12, and 2 to 3 of their own (PSO)" page={30} open={open} onOpen={show}
          cols={[{ head: "Code", cell: (p) => p.code, width: "9%" }, { head: "Outcome", cell: (p) => p.statement, lead: true }, { head: "Course outcomes measured", cell: (p) => `${p.measured_cos} of ${p.mapped_cos}`, align: "r", width: "18%" }, { head: "Final", cell: (p) => lv(p.final), align: "r", width: "8%" }, { head: "Target", cell: (p) => lv(p.target), align: "r", width: "8%" }, { head: "State", cell: (p) => <Met met={p.met} />, align: "c", width: "14%" }]} />
      </>}
      {view === "matrix" && <>
        {courses.length > 0 && <p className="mb-4">1 to 3: how strongly the course supports the outcome, on average. Draft format: check it against the current SAR template.</p>}
        <div className="overflow-x-auto"><Records title="Courses and programme outcomes" rows={courses} rowKey={(c) => String(c.course_id)} name={(c) => c.course_name} none="No course outcomes linked to programme outcomes yet" page={60} cols={[{ head: "Course", cell: (c) => `${c.course_code} ${c.course_name}`, lead: true }, { head: "Semester", cell: (c) => c.semester_no ?? "", align: "r" }, ...d.pos.map((p) => ({ head: p.code, cell: (c: MatrixCell) => lv(strength(c.course_id, p.po_id)), align: "c" as const }))]} /></div>
      </>}
      {view === "cos" && <>
        {d.cos.length > 0 && <p className="mb-4">Draft format: check it against the current SAR template.</p>}
        <Records title="Outcomes of all courses" rows={d.cos} rowKey={(c) => String(c.co_id)} name={(c) => `${c.course_code} ${c.co_code}`} none="No course outcomes in this programme yet" page={40}
          filters={[{ key: "met", label: "State", all: "All", options: [{ value: "no", label: "Below target" }, { value: "yes", label: "Target met" }, { value: "none", label: "Not measured" }], test: (c, v) => (c.met == null ? v === "none" : c.met === (v === "yes")) }]}
          cols={[{ head: "Course", cell: (c) => `${c.course_code} ${c.course_name}`, width: "24%" }, { head: "Outcome", cell: (c) => `${c.co_code} ${c.statement}`, lead: true }, { head: "Direct", cell: (c) => lv(c.direct), align: "r", width: "8%" }, { head: "Indirect", cell: (c) => lv(c.indirect), align: "r", width: "8%" }, { head: "Final", cell: (c) => lv(c.final), align: "r", width: "7%" }, { head: "Target", cell: (c) => lv(c.target), align: "r", width: "7%" }, { head: "State", cell: (c) => <Met met={c.met} />, align: "c", width: "12%" }]} />
      </>}
      <SidePanel open={open === "new" || !!now} onClose={() => setOpen(null)} title={now?.code ?? "Add a programme outcome"} foot={open === "new" && <Btn kind="primary" disabled={pending || !f.code.trim() || !f.stmt.trim()} onClick={add}>{pending ? "Saving" : "Add"}</Btn>}>
        <div className="space-y-6">
          {msg && !sure && <Note ok={msg.ok}>{msg.text}</Note>}
          {open === "new" && <>
            <Fld label="Kind"><Choices label="Kind" value={f.kind} onChange={([k]) => setF({ ...f, kind: k as "po" | "pso" })} options={[{ value: "po", label: "Programme outcome (PO)" }, { value: "pso", label: "Programme specific (PSO)" }]} /></Fld>
            <Fld label="Code" htmlFor="po-c"><Input required id="po-c" maxLength={12} placeholder={f.kind === "po" ? "PO1" : "PSO1"} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></Fld>
            <Fld label="Statement" htmlFor="po-s"><Textarea required id="po-s" rows={3} maxLength={600} value={f.stmt} onChange={(e) => setF({ ...f, stmt: e.target.value })} /></Fld>
          </>}
          {now && <>
            <p>{now.statement}</p>
            <Facts facts={[["Kind", now.kind.toUpperCase()], ["Course outcomes linked", now.mapped_cos], ["Measured", now.measured_cos], ["Direct", lv(now.direct)], ["Indirect", now.answers ? `${lv(now.indirect)} from ${now.answers} answer${now.answers === 1 ? "" : "s"}` : "No answers yet"], ["Final", lv(now.final)], ["Target", canEdit ? null : lv(now.target)], ["Open action plans", now.open_actions || null]]} />
            {canEdit && <><TargetField key={`${now.po_id}-${now.target}`} target={now.target} busy={pending} onSave={(v) => run(setTarget("po", now.po_id, v), "Target saved.")} /><Btn kind="danger" disabled={pending} onClick={() => { setMsg(null); setSure(true); }}>Remove the outcome</Btn></>}
          </>}
        </div>
      </SidePanel>
      {now && <ConfirmDialog open={sure} onClose={() => setSure(false)} title={`Remove ${now.code}?`} confirm="Remove" busy={pending} error={msg && !msg.ok ? msg.text : null} onConfirm={() => run((async () => { const r = await deletePo(now.po_id); if (r.ok) { setSure(false); setOpen(null); } return r; })(), "Outcome removed.")} />}
    </>
  );
}

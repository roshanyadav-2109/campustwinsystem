"use client";
// The exams of this year, one row for each exam of a class. An exam covers every section of the class and the subjects ticked for it, so
// a change or a deletion reaches all of them. "Create an exam" and each exam open in the side panel.
import { useState } from "react";
import { Btn } from "@/ui/parts";
import { Field, Input, Select } from "@/components/ui/field";
import { Checkbox, Choices, ConfirmDialog } from "@/ui/kit";
import { Facts, PanelButton, Records, useClosePanel } from "@/components/student/record-list";
import { Notice, useAct } from "@/components/student/records";
import { PanelForm, SettingsHead } from "@/components/settings/kit";
import { createExam, updateExam, deleteExam } from "@/app/dashboard/settings/exams/actions";

export type ExamGroup = {
  key: string; classId: number; className: string; classLevel: number; name: string; terms: number[]; dateFrom: string; dateTo: string; maxMarks: number[];
  sections: string[]; sectionTotal: number; subjects: string[]; papers: number; marks: number; papersWithMarks: number;
};
export type ClassOpt = { id: number; name: string; sectionCount: number; subjects: { id: number; name: string }[] };
type Act = ReturnType<typeof useAct>;

const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const fmt = (d: string) => dateFmt.format(new Date(d));
const today = () => new Date().toISOString().slice(0, 10);
const when = (e: ExamGroup) => (e.dateFrom === e.dateTo ? fmt(e.dateFrom) : `${fmt(e.dateFrom)} to ${fmt(e.dateTo)}`);
const sectionsOf = (e: ExamGroup) => `${e.sections.join(", ")}${e.sections.length < e.sectionTotal ? ` (${e.sections.length}/${e.sectionTotal})` : ""}`;

export function ExamsAdmin({ yearName, exams, classes, allSubjects, terms = 2 }: { terms?: number; yearName: string; exams: ExamGroup[]; classes: ClassOpt[]; allSubjects: { id: number; name: string }[] }) {
  const act = useAct();
  return (
    <div>
      <SettingsHead title={`Exams, ${yearName}`} actions={<PanelButton label="Create an exam" icon="plus"><CreateForm terms={terms} act={act} classes={classes} allSubjects={allSubjects} /></PanelButton>} />
      <Records art="no-exams" label="Exams this year" search="Exam" none="No exams this year yet." onOpen={() => act.setProblem(null)}
        filters={[{ key: "class", label: "Class", options: [{ value: "", label: "All" }, ...classes.map((c) => ({ value: String(c.id), label: c.name }))] }]}
        columns={[{ label: "Exam", width: "24%" }, { label: "Class" }, { label: "Term", align: "center" }, { label: "Date" }, { label: "Out of", align: "right" }, { label: "Subjects", align: "right" }, { label: "Papers with marks", align: "right" }]}
        rows={exams.map((e) => ({
          id: e.key, name: e.name, find: e.className, tags: { class: String(e.classId) },
          cells: [e.name, e.className, e.terms.join(", "), when(e), e.maxMarks.join(" / "), e.subjects.length, `${e.papersWithMarks}/${e.papers}`],
          body: <ExamPanel key={JSON.stringify([e.name, e.dateFrom, e.dateTo, e.maxMarks])} e={e} act={act} />,
        }))} />
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

function ExamPanel({ e, act }: { e: ExamGroup; act: Act }) {
  const oneDate = e.dateFrom === e.dateTo, oneMax = e.maxMarks.length === 1;
  const close = useClosePanel();
  const [name, setName] = useState(e.name);
  const [date, setDate] = useState(oneDate ? e.dateFrom : "");
  const [max, setMax] = useState(oneMax ? String(e.maxMarks[0]) : "");
  const [asking, setAsking] = useState(false);
  // An empty date or maximum keeps what each paper has now. A new name makes a new row, so the panel closes.
  const save = () => act.run(() => updateExam({ classId: e.classId, oldName: e.name, name, date: date || null, max: max ? Number(max) : null }), close, `${name.trim()} saved for class ${e.className}, in every section`);
  return (
    <div className="space-y-7">
      <Facts facts={[["Class", e.className], ["Sections", sectionsOf(e)], ["Subjects", e.subjects.join(", ")], ["Marks entered", `${e.marks}, in ${e.papersWithMarks}/${e.papers} papers`]]} />
      <PanelForm act={act} save="Save" ready={!!name.trim()} onSave={save}>
        <Field label="Exam name" htmlFor="ex-name" hint="Changes reach every section and subject of this exam."><Input id="ex-name" required value={name} maxLength={60} onChange={(x) => setName(x.target.value)} /></Field>
        <div className="grid items-start gap-3 sm:grid-cols-2">
          <Field label="Date" htmlFor="ex-date" hint={oneDate ? undefined : "The subjects have different dates. Leave empty to keep them."}><Input id="ex-date" type="date" value={date} onChange={(x) => setDate(x.target.value)} /></Field>
          <Field label="Out of" htmlFor="ex-max" hint={oneMax ? undefined : "The subjects differ. Leave empty to keep them."}><Input id="ex-max" type="number" min={1} max={100} value={max} onChange={(x) => setMax(x.target.value)} /></Field>
        </div>
      </PanelForm>
      {e.marks > 0 ? <p>It cannot be deleted, because marks have been entered.</p> : <Btn kind="danger" icon="trash" onClick={() => { act.setProblem(null); setAsking(true); }}>Delete this exam</Btn>}
      <ConfirmDialog open={asking} onClose={() => { act.setProblem(null); setAsking(false); }} title={`Delete ${e.name} for class ${e.className}?`} confirm="Delete" busy={act.pending} error={act.problem}
        onConfirm={() => act.run(() => deleteExam({ classId: e.classId, name: e.name }), () => { setAsking(false); close(); }, `${e.name} deleted for class ${e.className}`)}>
        It goes from all {e.sections.length} {e.sections.length === 1 ? "section" : "sections"} and {e.subjects.length} {e.subjects.length === 1 ? "subject" : "subjects"}.
      </ConfirmDialog>
    </div>
  );
}

function CreateForm({ act, classes, allSubjects, terms }: { act: Act; terms: number; classes: ClassOpt[]; allSubjects: { id: number; name: string }[] }) {
  const close = useClosePanel();
  const [classId, setClassId] = useState(classes[0]?.id ?? 0);
  const [name, setName] = useState("");
  const [term, setTerm] = useState("1");
  const [max, setMax] = useState("20");
  const [date, setDate] = useState(today);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const cls = classes.find((c) => c.id === classId) ?? null;
  const usingAll = !!cls && cls.subjects.length === 0;
  const subjects = cls ? (usingAll ? allSubjects : cls.subjects) : [];
  const all = subjects.length > 0 && picked.size === subjects.length;
  const flip = (id: number) => setPicked((was) => { const next = new Set(was); if (!next.delete(id)) next.add(id); return next; });
  const save = () => cls && act.run(async () => {
    const r = await createExam({ classId: cls.id, name: name.trim(), term: Number(term), max: Number(max), date, subjectIds: [...picked] });
    if (!r.ok) return r;
    if (r.created === 0) return { ok: false, error: `Class ${cls.name} already has ${name.trim()} for the subjects you ticked.` };
    const extra = r.skipped ? ` ${r.skipped} ${r.skipped === 1 ? "subject" : "subjects"} already had it.` : "";
    return { ok: true, message: `${name.trim()} created for class ${cls.name}, ${r.created} ${r.created === 1 ? "paper" : "papers"} in its sections.${extra}` };
  }, close);
  return (
    <PanelForm act={act} save="Create the exam" working="Creating" ready={!!cls && cls.sectionCount > 0 && !!name.trim() && picked.size > 0} onSave={save}>
      <Field label="Class" htmlFor="new-class" hint={!cls ? undefined : cls.sectionCount === 0 ? "This class has no sections yet. Add one under Classes and subjects first." : `All ${cls.sectionCount} ${cls.sectionCount === 1 ? "section" : "sections"} get the exam.`}>
        <Select id="new-class" required value={classId || ""} onChange={(e) => { setClassId(Number(e.target.value) || 0); setPicked(new Set()); act.setProblem(null); }}>
          <option value="">Choose a class</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
      </Field>
      <Field label="Exam name" htmlFor="new-name"><Input id="new-name" required value={name} maxLength={60} placeholder="Periodic Test 1" onChange={(e) => setName(e.target.value)} /></Field>
      <div><p className="kc-label mb-2 font-semibold">Term</p><Choices label="Term" value={term} onChange={([v]) => setTerm(v)} options={Array.from({ length: terms }, (_, i) => ({ value: String(i + 1), label: `Term ${i + 1}` }))} /></div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date" htmlFor="new-date"><Input id="new-date" required type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Out of" htmlFor="new-max"><Input id="new-max" required type="number" min={1} max={100} value={max} onChange={(e) => setMax(e.target.value)} /></Field>
      </div>
      {cls && (
        <fieldset>
          <legend className="kc-label mb-1 font-semibold">Subjects</legend>
          {usingAll && <p className="mb-1">No subjects are ticked for this class yet, so all are shown.</p>}
          <Checkbox label="All subjects" checked={all} some={!all && picked.size > 0} onChange={() => setPicked(all ? new Set() : new Set(subjects.map((s) => s.id)))} />
          <div className="mt-1 grid gap-x-4 rounded-[8px] bg-panel px-4 py-2 sm:grid-cols-2">{subjects.map((s) => <Checkbox key={s.id} label={s.name} checked={picked.has(s.id)} onChange={() => flip(s.id)} />)}</div>
        </fieldset>
      )}
    </PanelForm>
  );
}

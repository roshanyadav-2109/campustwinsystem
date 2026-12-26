"use client";
// Report cards: the designs (one for each board or pattern) and which class uses which. A design opens in place of the list, in four
// parts, with one Save for all of them.
import { useInst } from "@/i18n/provider";
import { useState } from "react";
import { Btn, IconBtn } from "@/ui/parts";
import { Field, Input, Select } from "@/components/ui/field";
import { Checkbox, ConfirmDialog, SidePanel } from "@/ui/kit";
import { Facts, None, Records, useClosePanel } from "@/components/student/record-list";
import { Notice, useAct } from "@/components/student/records";
import { FormGroup, Problem, SaveBar, SettingsHead, useDraft, Views, Whole } from "./kit";
import { saveScheme, deleteScheme, setAssignment, type SchemeInput } from "@/app/dashboard/settings/report-cards/actions";

export type SchemeView = SchemeInput & { id: number };
export type Option = { id: number; name: string };
export type ClassOpt = { id: number; name: string; schemeId: number | null; sections: { id: number; name: string; schemeId: number | null }[] };
type Act = ReturnType<typeof useAct>;
type SubjectMode = "counted" | "not_counted" | "hidden";

const RULES = [{ value: "sum", label: "Add the tests together" }, { value: "average", label: "Average of the tests" }, { value: "best", label: "Best of the tests" }] as const;
const MODES = [{ value: "counted", label: "In the total" }, { value: "not_counted", label: "Shown, not in the total" }, { value: "hidden", label: "Not on the card" }] as const;
const blank = (): SchemeInput => ({
  id: null, name: "", board: "", pass_percent: "", overall_pass_percent: "", show_marks: true, show_grades: true, show_percent: true,
  final_label: "Final result", terms: [{ term: 1, name: "Term 1", starts_on: "", ends_on: "" }], components: [], bands: [], areas: [], subjects: [],
});
const copyOf = (s: SchemeView): SchemeInput => ({ ...s, id: null, name: `${s.name} (copy)`, components: s.components.map((c) => ({ ...c, id: null })), areas: s.areas.map((a) => ({ ...a, id: null })) });

export function ReportSchemesAdmin({ yearName, schemes, examTypes, subjects, classes }: { yearName: string; schemes: SchemeView[]; examTypes: Option[]; subjects: Option[]; classes: ClassOpt[] }) {
  const inst = useInst();
  const act = useAct();
  const [editing, setEditing] = useState<{ key: number; design: SchemeInput } | null>(null);
  const edit = (design: SchemeInput) => { act.setProblem(null); act.hush(); setEditing((was) => ({ key: (was?.key ?? 0) + 1, design })); window.scrollTo({ top: 0 }); };
  if (editing) return <Editor key={editing.key} initial={editing.design} examTypes={examTypes} subjects={subjects} onClose={(said) => { setEditing(null); if (said) act.setSaid({ ok: true, text: said }); }} />;
  const used = (id: number) => classes.flatMap((c) => [...(c.schemeId === id ? [c.name] : []), ...c.sections.filter((s) => s.schemeId === id).map((s) => `${c.name}-${s.name}`)]);
  return (
    <div>
      <SettingsHead title="Report cards" actions={<Btn kind="primary" icon="plus" onClick={() => edit(blank())}>New report card</Btn>} />
      <Views label="Report cards" items={[
        { id: "cards", label: "Report cards", body: (
          <Records art="no-report-card" label="Report cards" none={`No report cards yet. Make one for each board or pattern your ${inst} follows.`} onOpen={() => act.setProblem(null)}
            columns={[{ label: "Report card", width: "32%" }, { label: "Board" }, { label: "Terms" }, { label: `Used by, ${yearName}` }]}
            rows={schemes.map((s) => ({
              id: s.id, name: s.name, cells: [s.name, s.board, s.terms.map((t) => t.name).join(", "), used(s.id).join(", ") || "Nobody yet"],
              body: <Panel s={s} act={act} used={used(s.id)} onEdit={edit} />,
            }))} />
        ) },
        { id: "classes", label: "Which class uses which", body: <Uses act={act} classes={classes} schemes={schemes} /> },
      ]} />
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

function Panel({ s, act, used, onEdit }: { s: SchemeView; act: Act; used: string[]; onEdit: (s: SchemeInput) => void }) {
  const close = useClosePanel();
  const [asking, setAsking] = useState(false);
  return (
    <div className="space-y-7">
      <Facts facts={[["Board", s.board], ["Terms", s.terms.map((t) => t.name).join(", ")], ["Tests that count", s.components.length || "None yet"], ["Grades", s.bands.map((b) => b.grade).join(", ")], ["Other areas", s.areas.map((a) => a.name).join(", ")], ["Used by", used.join(", ") || "Nobody yet"]]} />
      <div className="flex flex-wrap gap-2">
        <Btn kind="primary" icon="pencil-simple" onClick={() => onEdit(s)}>Change it</Btn>
        <Btn onClick={() => onEdit(copyOf(s))}>Make a copy</Btn>
        <Btn kind="danger" icon="trash" onClick={() => { act.setProblem(null); setAsking(true); }}>Delete</Btn>
      </div>
      <ConfirmDialog open={asking} onClose={() => { act.setProblem(null); setAsking(false); }} title={`Delete ${s.name}, with its grades?`} confirm="Delete" busy={act.pending} error={act.problem}
        onConfirm={() => act.run(() => deleteScheme(s.id), () => { setAsking(false); close(); }, `${s.name} deleted`)}>
        {used.length ? `${used.join(", ")} will have no report card until you choose another.` : "No class uses it."}
      </ConfirmDialog>
    </div>
  );
}

function Uses({ act, classes, schemes }: { act: Act; classes: ClassOpt[]; schemes: SchemeView[] }) {
  if (!classes.length) return <None art="no-students">No classes yet.</None>;
  if (!schemes.length) return <None>Make a report card first.</None>;
  const assign = (classId: number, sectionId: number | null, value: string) => act.run(() => setAssignment({ classId, sectionId, schemeId: value ? Number(value) : null }), undefined, "Saved");
  const options = schemes.map((s) => <option key={s.id} value={s.id}>{s.name}</option>);
  const most = Math.max(...classes.map((c) => c.sections.length));
  return (
    <>
      <Problem act={act} className="mb-4" />
      <div className="overflow-x-auto">
        <table className="kc-table w-full text-left" aria-label="Which class uses which report card">
          <thead><tr><th scope="col">Class</th><th scope="col">Report card</th>{most > 1 && <th scope="col">Sections with another one</th>}</tr></thead>
          <tbody>{classes.map((c) => (
            <tr key={c.id}>
              <th scope="row">{c.name}</th>
              <td><Select className="h-9 w-full! max-w-[300px]" aria-label={`Report card of class ${c.name}`} value={c.schemeId ?? ""} disabled={act.pending} onChange={(e) => assign(c.id, null, e.target.value)}><option value="">None yet</option>{options}</Select></td>
              {most > 1 && <td>{(c.sections.length > 1 || c.sections.some((s) => s.schemeId)) && <div className="flex flex-wrap gap-x-5 gap-y-2 py-1.5">{c.sections.map((s) => (
                <label key={s.id} className="flex items-center gap-2">{c.name}-{s.name}
                  <Select className="h-9 w-48!" aria-label={`Report card of section ${c.name}-${s.name}`} value={s.schemeId ?? ""} disabled={act.pending} onChange={(e) => assign(c.id, s.id, e.target.value)}><option value="">Same as the class</option>{options}</Select></label>
              ))}</div>}</td>}
            </tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ one report card
type Lists = "terms" | "components" | "bands" | "areas";
const cell = "h-9 w-full!";
/** The rows of a list that can be added to and taken from; a red star at a column that has to be filled in. */
function Rows({ title, help, heads, add, onAdd, onRemove, rows, wide }: { title: string; help: string; heads: [label: string, needed?: boolean, width?: string][]; add: string; onAdd: () => void; onRemove: (i: number) => void; rows: React.ReactNode[][]; wide?: boolean }) {
  return (
    <section aria-label={title}>
      <h2 className="t-h2 text-ink-900">{title}</h2>
      <p className="mb-3 mt-1 max-w-[680px]">{help}</p>
      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className={`kc-table w-full text-left ${wide ? "min-w-[940px]" : ""}`}>
            <thead><tr>{heads.map(([h, needed, width]) => <th key={h} scope="col" style={width ? { width } : undefined}>{h}{needed && <span className="text-down" aria-hidden> *</span>}</th>)}<th className="w-14"><span className="sr-only">Remove</span></th></tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, n) => <td key={n}>{c}</td>)}<td><IconBtn icon="trash" label={`Remove row ${i + 1} of ${title}`} onClick={() => onRemove(i)} /></td></tr>)}</tbody>
          </table>
        </div>
      )}
      <Btn className="mt-3" icon="plus" onClick={onAdd}>{add}</Btn>
    </section>
  );
}

function Editor({ initial, examTypes, subjects, onClose }: { initial: SchemeInput; examTypes: Option[]; subjects: Option[]; onClose: (said?: string) => void }) {
  const act = useAct();
  const draft = useDraft<SchemeInput>(initial);
  const [picking, setPicking] = useState<number | null>(null);
  const [leaving, setLeaving] = useState(false);
  const s = draft.value;
  const fresh = !s.id, dirty = draft.changed || fresh;
  const set = <K extends keyof SchemeInput>(k: K, v: SchemeInput[K]) => draft.set((x) => ({ ...x, [k]: v }));
  const upd = <K extends Lists>(k: K, i: number, patch: Partial<SchemeInput[K][number]>) => draft.set((x) => ({ ...x, [k]: (x[k] as unknown[]).map((r, j) => (j === i ? { ...(r as object), ...patch } : r)) }));
  const del = (k: Lists) => (i: number) => draft.set((x) => ({ ...x, [k]: (x[k] as unknown[]).filter((_, j) => j !== i) }));
  const subj = (id: number) => s.subjects.find((x) => x.subject_id === id) ?? { subject_id: id, mode: "counted" as SubjectMode, sort: 0 };
  const setSubj = (id: number, patch: Partial<{ mode: SubjectMode; sort: number }>) => set("subjects", [...s.subjects.filter((y) => y.subject_id !== id), { ...subj(id), ...patch }]);
  const part = picking === null ? null : s.components[picking];
  // Back to the list once saved: the next change then starts from what the server holds, with the ids of the new rows.
  const save = () => act.run(() => saveScheme(s), () => onClose(`${s.name.trim()} saved`));
  const text = (k: "name" | "board" | "final_label" | "pass_percent" | "overall_pass_percent", label: string, more: { required?: boolean; hint?: string; number?: boolean } = {}) => (
    <Field label={label} htmlFor={`rc-${k}`} hint={more.hint}><Input id={`rc-${k}`} required={more.required} inputMode={more.number ? "decimal" : undefined} value={s[k]} onChange={(e) => set(k, e.target.value)} /></Field>
  );
  return (
    <div>
      <SettingsHead title={initial.id ? initial.name : s.name.trim() || "New report card"} back={{ href: "/dashboard/settings/report-cards", label: "Report cards" }} actions={<Btn onClick={() => (draft.changed ? setLeaving(true) : onClose())}>All report cards</Btn>} />
      <Views label="Parts of the report card" items={[
        { id: "card", label: "The card", body: <>
          <FormGroup title="Name">
            {text("name", "Name of this report card", { required: true, hint: "Such as CBSE Classes VI to VIII." })}
            {text("board", "Board")}
            {text("final_label", "What the year-end result is called")}
          </FormGroup>
          <FormGroup title="To pass">
            {text("pass_percent", "In each subject, %", { number: true, hint: "Leave empty for no pass mark." })}
            {text("overall_pass_percent", "In all together, %", { number: true, hint: "Leave empty for no pass mark." })}
          </FormGroup>
          <FormGroup title="Shown on the card">
            <Whole><div className="flex flex-wrap gap-x-8">{([["show_marks", "Marks"], ["show_grades", "Grades"], ["show_percent", "Percent"]] as const).map(([k, l]) => <Checkbox key={k} label={l} checked={s[k]} onChange={(e) => set(k, e.target.checked)} />)}</div></Whole>
          </FormGroup>
        </> },
        { id: "tests", label: "Terms and tests", body: (
          <div className="space-y-11">
            <Rows title="Terms" help="The number is the term chosen when an exam is created. With the days filled in, attendance is counted for the term." add="Add a term"
              heads={[["Number", true, "110px"], ["Name", true], ["First day", false, "180px"], ["Last day", false, "180px"]]} onRemove={del("terms")}
              onAdd={() => set("terms", [...s.terms, { term: Math.max(0, ...s.terms.map((t) => t.term)) + 1, name: `Term ${s.terms.length + 1}`, starts_on: "", ends_on: "" }])}
              rows={s.terms.map((t, i) => [
                <Input key="n" className={cell} aria-label={`Term ${i + 1} number`} inputMode="numeric" value={t.term} onChange={(e) => upd("terms", i, { term: Number(e.target.value) || 0 })} />,
                <Input key="t" className={cell} aria-label={`Term ${i + 1} name`} value={t.name} onChange={(e) => upd("terms", i, { name: e.target.value })} />,
                <Input key="s" className={cell} type="date" aria-label={`Term ${i + 1} first day`} value={t.starts_on} onChange={(e) => upd("terms", i, { starts_on: e.target.value })} />,
                <Input key="e" className={cell} type="date" aria-label={`Term ${i + 1} last day`} value={t.ends_on} onChange={(e) => upd("terms", i, { ends_on: e.target.value })} />,
              ])} />
            <Rows wide title="What counts" help="Each row takes one kind of exam in a term and turns it into marks out of the number you give." add="Add a row"
              heads={[["Term", true, "13%"], ["Name on the card", true], ["Kind of exam", true, "17%"], ["If there are several", false, "19%"], ["How many", false, "92px"], ["Out of", true, "92px"], ["Subjects", false, "130px"]]} onRemove={del("components")}
              onAdd={() => set("components", [...s.components, { id: null, term: s.terms[0]?.term ?? 1, name: "", assessment_type_id: 0, rule: "sum", best_n: "", out_of: "100", sort: s.components.length, subject_ids: [] }])}
              rows={s.components.map((c, i) => [
                <Select key="t" className={cell} aria-label={`Row ${i + 1} term`} value={c.term} onChange={(e) => upd("components", i, { term: Number(e.target.value) })}>{s.terms.map((t) => <option key={t.term} value={t.term}>{t.name}</option>)}</Select>,
                <Input key="n" className={cell} aria-label={`Row ${i + 1} name on the card`} value={c.name} onChange={(e) => upd("components", i, { name: e.target.value })} />,
                <Select key="k" className={cell} aria-label={`Row ${i + 1} kind of exam`} value={c.assessment_type_id || ""} onChange={(e) => upd("components", i, { assessment_type_id: Number(e.target.value) })}><option value="">Choose</option>{examTypes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select>,
                <Select key="r" className={cell} aria-label={`Row ${i + 1}, if there are several`} value={c.rule} onChange={(e) => upd("components", i, { rule: e.target.value as "sum" | "average" | "best" })}>{RULES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</Select>,
                c.rule === "best" && <Input key="b" className={cell} aria-label={`Row ${i + 1}, best how many`} inputMode="numeric" value={c.best_n} onChange={(e) => upd("components", i, { best_n: e.target.value })} />,
                <Input key="o" className={cell} aria-label={`Row ${i + 1} out of`} inputMode="decimal" value={c.out_of} onChange={(e) => upd("components", i, { out_of: e.target.value })} />,
                <Btn key="s" size={28} kind="quiet" aria-expanded={picking === i} onClick={() => setPicking(i)}>{c.subject_ids.length ? `${c.subject_ids.length} chosen` : "All"}</Btn>,
              ])} />
          </div>
        ) },
        { id: "grades", label: "Grades", body: (
          <div className="space-y-11">
            <Rows title="Grades" help="A grade starts at its lowest percent and goes up to the next one." add="Add a grade" heads={[["From, %", true, "120px"], ["Grade", true, "120px"], ["Grade point", false, "130px"], ["Remark"]]} onRemove={del("bands")}
              onAdd={() => set("bands", [...s.bands, { min_percent: "", grade: "", grade_point: "", remark: "" }])}
              rows={s.bands.map((b, i) => [
                <Input key="m" className={cell} aria-label={`Grade ${i + 1} from percent`} inputMode="decimal" value={b.min_percent} onChange={(e) => upd("bands", i, { min_percent: e.target.value })} />,
                <Input key="g" className={cell} aria-label={`Grade ${i + 1}`} value={b.grade} onChange={(e) => upd("bands", i, { grade: e.target.value })} />,
                <Input key="p" className={cell} aria-label={`Grade ${i + 1} point`} inputMode="decimal" value={b.grade_point} onChange={(e) => upd("bands", i, { grade_point: e.target.value })} />,
                <Input key="r" className={cell} aria-label={`Grade ${i + 1} remark`} value={b.remark} onChange={(e) => upd("bands", i, { remark: e.target.value })} />,
              ])} />
            <Rows title="Art, sport, discipline and the like" help="The class teacher gives these grades each term. Removing one also removes the grades already given." add="Add one" heads={[["Name", true], ["Grades to choose from", true]]} onRemove={del("areas")}
              onAdd={() => set("areas", [...s.areas, { id: null, name: "", grades: ["A", "B", "C"], sort: s.areas.length }])}
              rows={s.areas.map((a, i) => [
                <Input key="n" className={cell} aria-label={`Area ${i + 1} name`} value={a.name} onChange={(e) => upd("areas", i, { name: e.target.value })} />,
                <Input key="g" className={cell} aria-label={`Area ${i + 1} grades`} value={a.grades.join(",")} placeholder="A,B,C" onChange={(e) => upd("areas", i, { grades: e.target.value.split(",") })} />,
              ])} />
          </div>
        ) },
        { id: "subjects", label: "Subjects", body: subjects.length === 0 ? <None>No subjects yet. Add them under Classes and subjects.</None> : (
          <table className="kc-table w-full text-left" aria-label="Subjects on the card">
            <thead><tr><th scope="col">Subject</th><th scope="col">On the card</th><th scope="col" style={{ width: 130 }}>Place in the list</th></tr></thead>
            <tbody>{subjects.map((b) => (
              <tr key={b.id}><th scope="row">{b.name}</th>
                <td><Select className={cell} aria-label={`${b.name} on the card`} value={subj(b.id).mode} onChange={(e) => setSubj(b.id, { mode: e.target.value as SubjectMode })}>{MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</Select></td>
                <td><Input className={cell} aria-label={`Place of ${b.name} in the list`} inputMode="numeric" value={subj(b.id).sort} onChange={(e) => setSubj(b.id, { sort: Number(e.target.value) || 0 })} /></td></tr>
            ))}</tbody>
          </table>
        ) },
      ]} />
      <SaveBar changed={dirty} act={act} words={fresh ? "Not saved yet" : undefined} disabled={!s.name.trim()} onUndo={draft.changed ? draft.undo : undefined} onSave={save} />
      <SidePanel open={!!part} onClose={() => setPicking(null)} title={part?.name.trim() ? `Subjects for ${part.name}` : "Subjects for this row"}>
        {part && picking !== null && <div><p className="mb-3">Tick none, and it counts in every subject.</p><div className="grid">{subjects.map((b) => <Checkbox key={b.id} label={b.name} checked={part.subject_ids.includes(b.id)} onChange={(e) => upd("components", picking, { subject_ids: e.target.checked ? [...part.subject_ids, b.id] : part.subject_ids.filter((x) => x !== b.id) })} />)}</div></div>}
      </SidePanel>
      <ConfirmDialog open={leaving} onClose={() => setLeaving(false)} title="Leave without saving?" confirm="Leave" keep="Stay" onConfirm={() => onClose()}>What you changed in this report card is lost.</ConfirmDialog>
    </div>
  );
}

"use client";
import { StudentName } from "@/ui/student-name";
import { useEffect, useState } from "react";
import { coursePairs, courseRubrics, rubricSheet, saveRubric, deleteRubric, savePartMarks, type Pair, type RubricRow, type RubricSheet } from "@/app/dashboard/accreditation/obe-actions";
import { type Msg, Said, useRun } from "@/components/accreditation/obe-ui";
import { usePanelOpen } from "@/components/student/record-list";
import tb from "@/components/teacher/teacher.module.css";
import { Btn, BtnRow, Empty, Filter, FilterBar, Fld, Input, Note, Select } from "@/ui/parts";
import { ConfirmDialog, SidePanel } from "@/ui/kit";

const KINDS = ["assignment", "project", "lab", "presentation", "seminar", "viva", "other"];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
type Crit = { id?: number; label: string; description: string; max_marks: string; co_id: string };
type Draft = { id: number | null; pair: string; title: string; kind: string; levels: string; crit: Crit[] };
const blank = (): Crit => ({ label: "", description: "", max_marks: "", co_id: "" });

// Rubrics (0490) for assignments, projects, labs: criteria mapped to COs, each scored on named levels.
// A level k of n gives the criterion's weight x k / n, and that feeds the CO attainment.
export function Rubrics({ courseId, cos, picker }: { courseId: number; cos: { co_id: number; code: string }[]; picker: React.ReactNode }) {
  const [msg, setMsg] = useState<Msg>(null);
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [list, setList] = useState<RubricRow[] | null>(null);
  const [now, setNow] = useState<RubricSheet | null>(null);
  const [panel, setPanel] = usePanelOpen<"edit">(null);
  const [f, setF] = useState<Draft>({ id: null, pair: "", title: "", kind: "assignment", levels: "", crit: [] });
  const [scores, setScores] = useState<Record<string, number | null>>({});
  const [sure, setSure] = useState(false);
  const show = async (id: number) => {
    const r = await rubricSheet(id);
    if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
    setNow(r.data);
    setScores(Object.fromEntries(r.data.students.flatMap((s) => Object.entries(s.levels).map(([pid, l]) => [`${s.id}:${pid}`, l]))));
  };
  const refresh = async (id?: number | null) => {
    const [p, l] = await Promise.all([coursePairs(courseId), courseRubrics(courseId)]);
    if (p.ok) setPairs(p.data);
    if (!l.ok) { setList([]); setMsg({ ok: false, text: l.error }); return; }
    setList(l.data);
    const next = id ?? l.data[0]?.id;
    if (next && l.data.some((r) => r.id === next)) await show(next); else setNow(null);
  };
  const { pending, start, run } = useRun(undefined, setMsg);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { start(() => refresh()); }, [courseId]);
  const label = (sec: number, sub: number) => pairs.find((p) => p.section_id === sec && p.subject_id === sub)?.label ?? "";
  const startNew = () => { const p = pairs.find((x) => x.mine) ?? pairs[0]; setMsg(null); setF({ id: null, pair: p ? `${p.section_id}:${p.subject_id}` : "", title: "", kind: "assignment", levels: "Beginning, Developing, Proficient, Exemplary", crit: [blank()] }); setPanel("edit"); };
  const startEdit = (o: RubricSheet) => { setMsg(null); setF({ id: o.id, pair: `${o.section_id}:${o.subject_id}`, title: o.title, kind: o.kind, levels: o.levels.join(", "), crit: o.criteria.map((c) => ({ id: c.id, label: c.label, description: c.description ?? "", max_marks: String(c.max_marks), co_id: c.co_id ? String(c.co_id) : "" })) }); setPanel("edit"); };
  const put = (i: number, p: Partial<Crit>) => setF({ ...f, crit: f.crit.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  const save = () => {
    const [sec, sub] = f.pair.split(":").map(Number);
    run((async () => {
      const r = await saveRubric(f.id, { section_id: sec, subject_id: sub, title: f.title, kind: f.kind, levels: f.levels.split(",").map((x) => x.trim()).filter(Boolean),
        criteria: f.crit.filter((c) => c.label.trim()).map((c) => ({ id: c.id, label: c.label.trim(), description: c.description.trim() || null, max_marks: Number(c.max_marks), co_id: c.co_id ? Number(c.co_id) : null })) });
      if (r.ok) { setPanel(null); await refresh(r.data); }
      return r;
    })(), "Rubric saved.");
  };
  const saveScores = () => {
    if (!now) return;
    const rows = now.students.flatMap((s) => now.criteria.map((c) => ({ part_id: c.id, student_id: s.id, level: scores[`${s.id}:${c.id}`] ?? null, before: s.levels[String(c.id)] ?? null }))).filter((r) => r.level !== r.before).map(({ part_id, student_id, level }) => ({ part_id, student_id, level }));
    if (!rows.length) { setMsg({ ok: true, text: "Nothing changed." }); return; }
    run((async () => { const r = await savePartMarks(rows); if (r.ok) await show(now.id); return r; })(), `Saved ${rows.length} score${rows.length > 1 ? "s" : ""}.`);
  };
  const add = (first: boolean) => pairs.length > 0 && <Btn kind={first ? "primary" : "secondary"} icon="new" onClick={startNew}>New rubric</Btn>;
  return (
    <>
      <FilterBar label="Rubrics" right={list && list.length > 0 && <BtnRow>{add(false)}{now?.can_edit && <><Btn onClick={() => startEdit(now)}>Edit</Btn><Btn kind="primary" disabled={pending} onClick={saveScores}>{pending ? "Saving" : "Save scores"}</Btn></>}</BtnRow>}>
        {picker}{list && list.length > 0 && <Filter label="Rubric" value={String(now?.id ?? "")} onChange={(v) => { setMsg(null); start(() => show(Number(v))); }} options={list.map((r) => ({ value: String(r.id), label: `${r.title} ${label(r.section_id, r.subject_id)}` }))} />}
      </FilterBar>
      {!panel && !sure && <Said msg={msg} onClose={() => setMsg(null)} />}
      {!list ? <p role="status">Opening the rubrics</p> : !list.length ? <Empty icon="exams" title="No rubrics yet" line={pairs.length ? "For assignments, projects, labs and presentations: each criterion tests one outcome." : "This course has no section this year that you can mark."} action={add(true)} /> : now && (
        <div className="overflow-x-auto"><table className={`w-full text-left ${tb.table}`}>
          <thead><tr><th className="w-px">Roll</th><th>Student</th>{now.criteria.map((c) => <th key={c.id} title={c.description ?? undefined}>{c.label}<span className="block font-normal">{c.max_marks} marks{c.co_id ? ` ${now.cos.find((o) => o.id === c.co_id)?.code ?? ""}` : ""}</span></th>)}</tr></thead>
          <tbody>{now.students.map((s) => <tr key={s.id}><td className="tabular-nums">{s.roll ?? ""}</td><td><StudentName id={s.id} name={s.name} /></td>{now.criteria.map((c) => <td key={c.id}><Select aria-label={`${s.name} ${c.label}`} disabled={!now.can_edit} value={scores[`${s.id}:${c.id}`] ?? ""} onChange={(e) => setScores({ ...scores, [`${s.id}:${c.id}`]: e.target.value ? Number(e.target.value) : null })}><option value="">Not scored</option>{now.levels.map((l, i) => <option key={i} value={i + 1}>{l}</option>)}</Select></td>)}</tr>)}</tbody></table></div>
      )}
      <SidePanel open={!!panel} onClose={() => setPanel(null)} title={f.id ? "Edit rubric" : "New rubric"} foot={<Btn kind="primary" disabled={pending} onClick={save}>{pending ? "Saving" : "Save rubric"}</Btn>}>
        <div className="space-y-5">
          {msg && !msg.ok && <Note ok={false}>{msg.text}</Note>}
          {!f.id && <Fld label="Section" htmlFor="rb-s"><Select required id="rb-s" value={f.pair} onChange={(e) => setF({ ...f, pair: e.target.value })}>{pairs.map((p) => <option key={`${p.section_id}:${p.subject_id}`} value={`${p.section_id}:${p.subject_id}`}>{p.label}</option>)}</Select></Fld>}
          <Fld label="Title" htmlFor="rb-t"><Input required id="rb-t" maxLength={160} placeholder="Mini project review" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Fld>
          <Fld label="Kind" htmlFor="rb-k"><Select id="rb-k" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{KINDS.map((k) => <option key={k} value={k}>{cap(k)}</option>)}</Select></Fld>
          <Fld label="Levels, lowest first" hint="2 to 6, with commas. Level 2 of 4 gives half the marks" htmlFor="rb-l"><Input required id="rb-l" value={f.levels} onChange={(e) => setF({ ...f, levels: e.target.value })} /></Fld>
          {f.crit.map((c, i) => (
            <fieldset key={c.id ?? `n${i}`} className="space-y-3 rounded-[8px] bg-panel p-4"><legend className="sr-only">Criterion {i + 1}</legend>
              <div className="flex items-center gap-3"><b className="mr-auto font-semibold">Criterion {i + 1}</b><Btn size={28} onClick={() => setF({ ...f, crit: f.crit.filter((_, j) => j !== i) })}>Remove</Btn></div>
              <Input required aria-label="Criterion" placeholder="What is judged" maxLength={80} value={c.label} onChange={(e) => put(i, { label: e.target.value })} />
              <Input aria-label="What good looks like" placeholder="What good looks like" maxLength={600} value={c.description} onChange={(e) => put(i, { description: e.target.value })} />
              <div className="grid grid-cols-2 gap-3"><Fld label="Marks" htmlFor={`rb-m${i}`}><Input required id={`rb-m${i}`} type="number" min={0} value={c.max_marks} onChange={(e) => put(i, { max_marks: e.target.value })} /></Fld><Fld label="Outcome" htmlFor={`rb-c${i}`}><Select id={`rb-c${i}`} value={c.co_id} onChange={(e) => put(i, { co_id: e.target.value })}><option value="">None</option>{cos.map((o) => <option key={o.co_id} value={o.co_id}>{o.code}</option>)}</Select></Fld></div>
            </fieldset>
          ))}
          <div className="flex flex-wrap gap-2"><Btn icon="new" onClick={() => setF({ ...f, crit: [...f.crit, blank()] })}>Add a criterion</Btn>{f.id && <Btn kind="danger" onClick={() => { setMsg(null); setSure(true); }}>Remove the rubric</Btn>}</div>
        </div>
      </SidePanel>
      <ConfirmDialog open={sure} onClose={() => setSure(false)} title="Remove this rubric and its scores?" confirm="Remove" busy={pending} error={msg && !msg.ok ? msg.text : null} onConfirm={() => run((async () => { const r = await deleteRubric(f.id!); if (r.ok) { setSure(false); setPanel(null); await refresh(); } return r; })(), "Rubric removed.")} />
    </>
  );
}

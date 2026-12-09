"use client";
import { useEffect, useState } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { coursePairs, courseRubrics, rubricSheet, saveRubric, deleteRubric, savePartMarks, type Pair, type RubricRow, type RubricSheet } from "@/app/dashboard/accreditation/obe-actions";
import { Note, useRun, th } from "@/components/accreditation/obe-ui";

const KINDS = ["assignment", "project", "lab", "presentation", "seminar", "viva", "other"];
type Crit = { id?: number; label: string; description: string; max_marks: string; co_id: string };
const blank = (): Crit => ({ label: "", description: "", max_marks: "", co_id: "" });

// Rubrics (0490) for assignments, projects, labs: criteria mapped to COs, each scored on named levels.
// A level k of n gives the criterion's weight x k / n, and that feeds the CO attainment.
export function Rubrics({ courseId, cos }: { courseId: number; cos: { co_id: number; code: string }[] }) {
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [list, setList] = useState<RubricRow[]>([]);
  const [open, setOpen] = useState<RubricSheet | null>(null);
  const [edit, setEdit] = useState<null | { id: number | null; pair: string; title: string; kind: string; levels: string; crit: Crit[] }>(null);
  const [scores, setScores] = useState<Record<string, number | null>>({});
  const refresh = async () => {
    const [p, l] = await Promise.all([coursePairs(courseId), courseRubrics(courseId)]);
    if (p.ok) setPairs(p.data); if (l.ok) setList(l.data); else setMsg({ ok: false, text: l.error });
    if (open) await show(open.id);
  };
  const { msg, setMsg, pending, start, run } = useRun(refresh);
  // a different course starts with nothing open (state reset while rendering, not in an effect)
  const [shownCourse, setShownCourse] = useState(courseId);
  if (shownCourse !== courseId) { setShownCourse(courseId); setOpen(null); setEdit(null); }
  useEffect(() => { start(refresh); }, [courseId]); // eslint-disable-line react-hooks/exhaustive-deps
  async function show(id: number) {
    const r = await rubricSheet(id);
    if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
    setOpen(r.data);
    const g: Record<string, number | null> = {};
    for (const s of r.data.students) for (const [pid, lvl] of Object.entries(s.levels)) g[`${s.id}:${pid}`] = lvl;
    setScores(g);
  }
  const pairLabel = (sec: number, sub: number) => pairs.find((p) => p.section_id === sec && p.subject_id === sub)?.label ?? "";
  const canMake = pairs.length > 0;
  const startNew = () => setEdit({ id: null, pair: pairs.find((p) => p.mine) ? `${pairs.find((p) => p.mine)!.section_id}:${pairs.find((p) => p.mine)!.subject_id}` : pairs[0] ? `${pairs[0].section_id}:${pairs[0].subject_id}` : "",
    title: "", kind: "assignment", levels: "Beginning, Developing, Proficient, Exemplary", crit: [blank()] });
  const saveEdit = () => {
    if (!edit) return;
    const [sec, sub] = edit.pair.split(":").map(Number);
    run((async () => {
      const r = await saveRubric(edit.id, { section_id: sec, subject_id: sub, title: edit.title, kind: edit.kind, levels: edit.levels.split(",").map((x) => x.trim()).filter(Boolean),
        criteria: edit.crit.filter((c) => c.label.trim()).map((c) => ({ id: c.id, label: c.label.trim(), description: c.description.trim() || null, max_marks: Number(c.max_marks), co_id: c.co_id ? Number(c.co_id) : null })) });
      if (r.ok) { setEdit(null); await show(r.data); }
      return r;
    })(), "Rubric saved.");
  };
  const saveScores = () => {
    if (!open) return;
    const rows: { part_id: number; student_id: number; level: number | null }[] = [];
    for (const s of open.students) for (const c of open.criteria) {
      const now = scores[`${s.id}:${c.id}`] ?? null; const before = s.levels[String(c.id)] ?? null;
      if (now !== before) rows.push({ part_id: c.id, student_id: s.id, level: now });
    }
    if (!rows.length) { setMsg({ ok: true, text: "Nothing changed." }); return; }
    run(savePartMarks(rows), `Saved ${rows.length} score${rows.length > 1 ? "s" : ""}.`);
  };

  return (
    <div className="space-y-4">
      <Note msg={msg} />
      <Card>
        <CardHeader title="Rubrics" action={canMake && !edit && <Button size="sm" onClick={startNew}>New rubric</Button>} />
        <CardBody className="space-y-2 text-[13px]">
          <p className="text-ink-500">For assignments, projects, labs and presentations. Each criterion tests one CO and carries a weight in marks; a student placed at level k of n gets weight × k / n.</p>
          {!canMake && <p className="text-ink-500">This course has no sections allotted this year that you can mark.</p>}
          {list.length === 0 ? <p className="text-ink-500">No rubrics yet.</p> :
            <table className="w-full"><thead><tr className="text-ink-500"><th className={th}>Title</th><th className={th}>Kind</th><th className={th}>Section</th><th /></tr></thead>
              <tbody>{list.map((r) => <tr key={r.id} className="border-t border-hair"><td className="py-1 pr-2">{r.title}</td><td className="py-1 pr-2">{r.kind}</td>
                <td className="py-1 pr-2">{pairLabel(r.section_id, r.subject_id)}</td>
                <td className="py-1 text-right"><button type="button" className="text-[12px] text-[#2a5ee0] hover:underline" onClick={() => start(() => show(r.id))}>Open</button></td></tr>)}</tbody></table>}
        </CardBody>
      </Card>

      {edit && <Card>
        <CardHeader title={edit.id ? "Edit rubric" : "New rubric"} action={<div className="flex gap-2"><Button size="sm" variant="ghost" onClick={() => setEdit(null)}>Cancel</Button><Button size="sm" disabled={pending} onClick={saveEdit}>Save rubric</Button></div>} />
        <CardBody className="space-y-3 text-[13px]">
          <div className="flex flex-wrap gap-2">
            {!edit.id && <label>Section<Select required className="mt-1" value={edit.pair} onChange={(e) => setEdit({ ...edit, pair: e.target.value })}>
              {pairs.map((p) => <option key={`${p.section_id}:${p.subject_id}`} value={`${p.section_id}:${p.subject_id}`}>{p.label}</option>)}</Select></label>}
            <label className="min-w-[14rem] flex-1">Title<Input required className="mt-1" value={edit.title} maxLength={160} placeholder="Mini project review" onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></label>
            <label>Kind<Select className="mt-1" value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value })}>{KINDS.map((k) => <option key={k} value={k}>{k}</option>)}</Select></label>
          </div>
          <label className="block">Levels, lowest first (2 to 6, comma separated)<Input required className="mt-1" value={edit.levels} onChange={(e) => setEdit({ ...edit, levels: e.target.value })} /></label>
          <table className="w-full"><thead><tr className="text-ink-500"><th className={th}>Criterion <span className="text-cx-bad">*</span></th><th className={th}>What good looks like</th><th className={th}>Weight <span className="text-cx-bad">*</span></th><th className={th}>CO</th><th /></tr></thead>
            <tbody>{edit.crit.map((c, i) => <tr key={c.id ?? `n${i}`} className="border-t border-hair">
              <td className="py-1 pr-2"><Input required aria-label="Criterion" value={c.label} maxLength={80} onChange={(e) => setEdit({ ...edit, crit: edit.crit.map((x, j) => j === i ? { ...x, label: e.target.value } : x) })} /></td>
              <td className="py-1 pr-2"><Input aria-label="Description" value={c.description} maxLength={600} onChange={(e) => setEdit({ ...edit, crit: edit.crit.map((x, j) => j === i ? { ...x, description: e.target.value } : x) })} /></td>
              <td className="w-20 py-1 pr-2"><Input required aria-label="Weight" type="number" min={0} value={c.max_marks} onChange={(e) => setEdit({ ...edit, crit: edit.crit.map((x, j) => j === i ? { ...x, max_marks: e.target.value } : x) })} /></td>
              <td className="w-28 py-1 pr-2"><Select aria-label="CO" value={c.co_id} onChange={(e) => setEdit({ ...edit, crit: edit.crit.map((x, j) => j === i ? { ...x, co_id: e.target.value } : x) })}>
                <option value="">-</option>{cos.map((o) => <option key={o.co_id} value={o.co_id}>{o.code}</option>)}</Select></td>
              <td className="py-1 text-right"><button type="button" className="text-[12px] text-down hover:underline" onClick={() => setEdit({ ...edit, crit: edit.crit.filter((_, j) => j !== i) })}>Remove</button></td>
            </tr>)}</tbody></table>
          <Button size="sm" variant="subtle" onClick={() => setEdit({ ...edit, crit: [...edit.crit, blank()] })}>Add criterion</Button>
        </CardBody>
      </Card>}

      {open && !edit && <Card>
        <CardHeader title={`${open.title} ${open.section}`} action={<div className="flex gap-2">
          {open.can_edit && <Button size="sm" variant="ghost" onClick={() => setEdit({ id: open.id, pair: `${open.section_id}:${open.subject_id}`, title: open.title, kind: open.kind, levels: open.levels.join(", "),
            crit: open.criteria.map((c) => ({ id: c.id, label: c.label, description: c.description ?? "", max_marks: String(c.max_marks), co_id: c.co_id ? String(c.co_id) : "" })) })}>Edit</Button>}
          {open.can_edit && <Button size="sm" variant="ghost" disabled={pending} onClick={() => { if (confirm("Remove this rubric and its scores?")) run((async () => { const r = await deleteRubric(open.id); if (r.ok) setOpen(null); return r; })(), "Rubric removed."); }}>Remove</Button>}
          {open.can_edit && <Button size="sm" disabled={pending} onClick={saveScores}>Save scores</Button>}</div>} />
        <CardBody className="text-[13px]">
          <div className="overflow-x-auto"><table className="w-full text-[12.5px]"><thead><tr className="text-ink-500"><th className={th}>Roll</th><th className={th}>Student</th>
            {open.criteria.map((c) => <th key={c.id} className="px-1 py-1 text-left font-medium" title={c.description ?? undefined}>{c.label}<br /><span className="font-normal">{c.max_marks} marks{c.co_id ? ` ${open.cos.find((o) => o.id === c.co_id)?.code ?? ""}` : ""}</span></th>)}</tr></thead>
            <tbody>{open.students.map((s) => <tr key={s.id} className="border-t border-hair"><td className="py-1 pr-2 tabular">{s.roll ?? ""}</td><td className="py-1 pr-2">{s.name}</td>
              {open.criteria.map((c) => <td key={c.id} className="px-1 py-0.5"><select aria-label={`${s.name} ${c.label}`} disabled={!open.can_edit} className="rounded-sm border border-hair bg-transparent px-1 py-0.5"
                value={scores[`${s.id}:${c.id}`] ?? ""} onChange={(e) => setScores({ ...scores, [`${s.id}:${c.id}`]: e.target.value ? Number(e.target.value) : null })}>
                <option value="">-</option>{open.levels.map((l, i) => <option key={i} value={i + 1}>{l}</option>)}</select></td>)}
            </tr>)}</tbody></table></div>
        </CardBody>
      </Card>}
    </div>
  );
}

"use client";
// Every subject and the classes that study it, in one table: tick or clear a class, or a whole class at its heading. Ticks are kept
// until Save. A subject opens in the side panel to change its name or code; "Add subject" opens the same panel empty.
import { useState } from "react";
import { Btn } from "@/ui/parts";
import { Field, Input } from "@/components/ui/field";
import { OpenButton, SidePanel } from "@/ui/kit";
import { Notice, useAct } from "@/components/student/records";
import { None, usePanelOpen } from "@/components/student/record-list";
import { PanelForm, SaveBar } from "@/components/settings/kit";
import { addSubject, saveClassSubjects, updateSubject } from "@/app/dashboard/settings/classes/actions";

export type SubjectRow = { id: number; name: string; code: string };
const keyOf = (classId: number, subjectId: number) => `${classId}:${subjectId}`;

export function ClassSubjectGrid({ classes, subjects, pairs }: { classes: { id: number; name: string }[]; subjects: SubjectRow[]; pairs: string[] }) {
  const ticksAct = useAct(), act = useAct();
  const [saved, setSaved] = useState(() => new Set(pairs));
  const [ticks, setTicks] = useState(() => new Set(pairs));
  const [open, setOpen] = usePanelOpen<number | "add">(null);
  const show = (to: number | "add" | null) => { if (act.pending) return; act.setProblem(null); setOpen(to); };
  const subject = typeof open === "number" ? subjects.find((s) => s.id === open) : undefined;

  const add = [...ticks].filter((k) => !saved.has(k)), remove = [...saved].filter((k) => !ticks.has(k));
  const changes = add.length + remove.length;
  const flip = (keys: string[], on: boolean) => { ticksAct.setProblem(null); setTicks((was) => { const next = new Set(was); keys.forEach((k) => (on ? next.add(k) : next.delete(k))); return next; }); };
  const split = (k: string) => { const [classId, subjectId] = k.split(":").map(Number); return { classId, subjectId }; };
  const save = () => { const now = new Set(ticks); ticksAct.run(() => saveClassSubjects({ add: add.map(split), remove: remove.map(split) }), () => setSaved(now), "Saved"); };

  return (
    <section aria-label="Subjects" className="mt-9">
      <div className="mb-3 flex min-h-11 items-center gap-3"><h2 className="t-h2 mr-auto text-ink-900">Subjects, and who studies them</h2><Btn icon="plus" aria-expanded={open === "add"} onClick={() => show("add")}>Add subject</Btn></div>
      {subjects.length === 0 ? <None>No subjects yet. Add the first one.</None> : (
        <div className="overflow-x-auto">
          <table className="kc-table w-full text-left [&_:is(th,td):not(:first-child)]:px-1.5!">
            <thead>
              <tr>
                <th scope="col" className="min-w-36">Subject</th>
                <th scope="col" className="w-16">Code</th>
                {classes.map((c) => {
                  const keys = subjects.map((s) => keyOf(c.id, s.id)), n = keys.filter((k) => ticks.has(k)).length;
                  return (
                    <th key={c.id} scope="col" className="text-center">
                      <label className="inline-flex cursor-pointer items-center gap-1.5" title={`All subjects for class ${c.name}`}>
                        <input type="checkbox" aria-label={`All subjects for class ${c.name}`} checked={n === keys.length} ref={(el) => { if (el) el.indeterminate = n > 0 && n < keys.length; }} onChange={() => flip(keys, n !== keys.length)} />{c.name}
                      </label>
                    </th>
                  );
                })}
                <th className="kc-go"><span className="sr-only">Change</span></th>
              </tr>
            </thead>
            <tbody>
              {subjects.map((s) => (
                <tr key={s.id}>
                  <th scope="row">{s.name}</th>
                  <td>{s.code}</td>
                  {classes.map((c) => { const k = keyOf(c.id, s.id); return <td key={c.id} className="text-center"><input type="checkbox" aria-label={`Class ${c.name} studies ${s.name}`} checked={ticks.has(k)} onChange={(e) => flip([k], e.target.checked)} /></td>; })}
                  <td className="kc-go"><OpenButton label={`Change ${s.name}`} open={open === s.id} onClick={() => show(s.id)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <SaveBar changed={changes > 0} act={ticksAct} words={`${changes} ${changes === 1 ? "change" : "changes"} not saved`} onUndo={() => setTicks(new Set(saved))} onSave={save} />
      <SidePanel open={open === "add" || !!subject} onClose={() => show(null)} title={subject ? subject.name : "Add subject"}>
        {(open === "add" || subject) && (
          <SubjectForm key={subject?.id ?? "add"} initial={subject} act={act}
            onSave={(v) => act.run(() => (subject ? updateSubject(subject.id, v) : addSubject(v)), () => setOpen(null), subject ? "Saved" : `${v.name.trim()} added. Tick the classes that study it.`)} />
        )}
      </SidePanel>
      <Notice said={ticksAct.said ?? act.said} onClose={() => { ticksAct.hush(); act.hush(); }} />
    </section>
  );
}

function SubjectForm({ initial, act, onSave }: { initial?: SubjectRow; act: ReturnType<typeof useAct>; onSave: (v: { name: string; code: string }) => void }) {
  const [name, setName] = useState(initial?.name ?? "");
  const [code, setCode] = useState(initial?.code ?? "");
  const same = !!initial && initial.name === name && initial.code === code;
  return (
    <PanelForm act={act} save={initial ? "Save" : "Add subject"} ready={!!name.trim() && !!code.trim() && !same} onSave={() => onSave({ name, code })}>
      <Field label="Subject name" htmlFor="subject-name"><Input id="subject-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Mathematics" maxLength={60} required /></Field>
      <Field label="Short code" htmlFor="subject-code" hint="Each subject has its own code."><Input id="subject-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="MATH" maxLength={20} required /></Field>
    </PanelForm>
  );
}

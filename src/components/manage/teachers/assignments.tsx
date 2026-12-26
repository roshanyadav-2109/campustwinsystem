"use client";
// Who teaches what this year: one row for each section, opened in the side panel. There the class teacher is chosen (a new one takes
// the place of the old one) and each subject gets its teacher. Teachers can be chosen from everyone except office and transport staff.
import { useMemo, useState } from "react";
import { Btn, Face, IconBtn } from "@/ui/parts";
import { Field, Select } from "@/components/ui/field";
import { ConfirmDialog, StateButton } from "@/ui/kit";
import { Records } from "@/components/student/record-list";
import { State, type useAct } from "@/components/student/records";
import { Problem } from "@/components/settings/kit";
import type { StaffRole } from "@/lib/session";
import { addAssignment, removeAssignment, setClassTeacher, removeClassTeacher } from "@/app/dashboard/settings/teachers/actions";

export type AssignRow = { id: number; staffId: number; sectionId: number; subjectId: number | null; isClassTeacher: boolean };
export type SectionOpt = { id: number; name: string; classId: number; className: string; classLevel: number };
export type SubjectOpt = { id: number; name: string; code: string };
type StaffOpt = { id: number; fullName: string; role: StaffRole; photoUrl?: string | null; gender?: string | null };
type Act = ReturnType<typeof useAct>;

const Person = ({ p }: { p?: StaffOpt }) => p ? <span className="flex min-w-0 items-center gap-3"><Face name={p.fullName} photo={p.photoUrl} gender={p.gender} size={28} />{p.fullName}</span> : <>The teacher</>;

export const sectionName = (s: SectionOpt) => `${s.className}-${s.name}`;

export function Assignments({ act, staff, sections, subjects, classSubjects, rows }: {
  act: Act; staff: StaffOpt[]; sections: SectionOpt[]; subjects: SubjectOpt[]; classSubjects: [number, number][]; rows: AssignRow[];
}) {
  const staffById = useMemo(() => new Map(staff.map((s) => [s.id, s])), [staff]);
  const teachers = useMemo(() => staff.filter((s) => s.role !== "office" && s.role !== "transport"), [staff]);
  const classes = [...new Map(sections.map((s) => [s.classId, s.className])).entries()];
  const taughtBy = teachers.filter((t) => rows.some((r) => r.staffId === t.id));
  // the class's own subjects; a class with none ticked yet offers every subject
  const own = (classId: number) => { const ids = new Set(classSubjects.filter(([c]) => c === classId).map(([, s]) => s)); return subjects.filter((s) => ids.has(s.id)); };
  return (
    <Records art="no-students" label="Who teaches what" size={40} none="No sections yet. Add them under Classes and subjects first." onOpen={() => act.setProblem(null)}
      filters={[
        { key: "class", label: "Class", options: [{ value: "", label: "All classes" }, ...classes.map(([id, name]) => ({ value: String(id), label: `Class ${name}` }))] },
        { key: "teacher", label: "Teacher", options: [{ value: "", label: "All teachers" }, ...taughtBy.map((t) => ({ value: String(t.id), label: t.fullName }))] },
      ]}
      columns={[{ label: "Section", width: "18%" }, { label: "Class teacher" }, { label: "Subjects with a teacher" }]}
      rows={sections.map((s) => {
        const mine = rows.filter((r) => r.sectionId === s.id), ct = mine.find((r) => r.isClassTeacher) ?? null;
        const set = own(s.classId), taught = new Set(mine.map((r) => r.subjectId)), have = set.filter((x) => taught.has(x.id)).length;
        const taughtCount = new Set(mine.filter((r) => r.subjectId !== null).map((r) => r.subjectId)).size;
        return {
          id: s.id, name: sectionName(s), tags: { class: String(s.classId), teacher: mine.map((r) => r.staffId).join("|") },
          cells: [sectionName(s), ct ? <Person key="t" p={staffById.get(ct.staffId)} /> : <State key="c" kind="act" word="Not chosen" />,
            set.length ? (have < set.length ? <State key="s" kind="act" word={`${have}/${set.length}`} /> : `${have}/${set.length}`) : taughtCount || "None yet"],
          body: <SectionPanel section={s} act={act} mine={mine} ct={ct} teachers={teachers} subjects={set.length ? set : subjects} listed={set.length > 0} all={subjects} staffById={staffById} />,
        };
      })} />
  );
}

function SectionPanel({ section, act, mine, ct, teachers, subjects, listed, all, staffById }: {
  section: SectionOpt; act: Act; mine: AssignRow[]; ct: AssignRow | null; teachers: StaffOpt[]; subjects: SubjectOpt[]; /** the class has its own list of subjects */ listed: boolean; all: SubjectOpt[]; staffById: Map<number, StaffOpt>;
}) {
  const [head, setHead] = useState(0);
  const [asking, setAsking] = useState<{ kind: "ct" } | { kind: "row"; row: AssignRow } | null>(null);
  const [who, setWho] = useState(0);
  const free = subjects.find((x) => !mine.some((r) => r.subjectId === x.id));
  const [picked, setPicked] = useState<number | null>(null);
  const subjectId = picked ?? free?.id ?? 0;
  const name = sectionName(section);
  const nameOf = (id: number) => staffById.get(id)?.fullName ?? "The teacher", subjectOf = (id: number | null) => all.find((x) => x.id === id)?.name ?? "the subject";
  const taught = mine.filter((r) => r.subjectId !== null).sort((a, b) => subjectOf(a.subjectId).localeCompare(subjectOf(b.subjectId)));
  const missing = !listed ? [] : subjects.filter((x) => !taught.some((r) => r.subjectId === x.id));
  return (
    <>
      <section className="space-y-3">
        <h3 className="t-h2">Class teacher</h3>
        {ct && (
          <div className="flex min-h-[52px] items-center gap-3 rounded-[8px] bg-[#f4f4f4] py-1.5 pl-4 pr-2">
            <b className="min-w-0 flex-1 text-[14px] font-semibold"><Person p={staffById.get(ct.staffId)} /></b>
            <IconBtn icon="trash" label={`Remove ${nameOf(ct.staffId)} as class teacher`} disabled={act.pending} onClick={() => { act.setProblem(null); setAsking({ kind: "ct" }); }} />
          </div>
        )}
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1"><Field label={ct ? "Change to" : "Choose"} htmlFor={`ct-${section.id}`}>
            <Select id={`ct-${section.id}`} value={head || ""} onChange={(e) => setHead(Number(e.target.value) || 0)}>
              <option value="">Choose a teacher</option>{teachers.filter((t) => t.id !== ct?.staffId).map((t) => <option key={t.id} value={t.id}>{t.fullName}</option>)}
            </Select>
          </Field></div>
          <Btn disabled={!head || act.pending} onClick={() => act.run(() => setClassTeacher({ sectionId: section.id, staffId: head }), () => setHead(0), `${nameOf(head)} is now class teacher of ${name}`)}>Save</Btn>
        </div>
        {ct && head !== 0 && <p>{nameOf(ct.staffId)} will no longer be class teacher of {name}.</p>}
      </section>
      <section className="space-y-3" aria-label="Subjects">
        {(taught.length > 0 || missing.length > 0) && (
          <table className="kc-table w-full text-left">
            <thead><tr><th scope="col">Subject</th><th scope="col">Teacher</th><th className="kc-go"><span className="sr-only">Remove</span></th></tr></thead>
            <tbody>
              {taught.map((r) => (
                <tr key={r.id}><th scope="row">{subjectOf(r.subjectId)}</th><td><Person p={staffById.get(r.staffId)} /></td>
                  <td className="kc-go"><IconBtn icon="trash" label={`Remove ${nameOf(r.staffId)} from ${subjectOf(r.subjectId)}`} disabled={act.pending} onClick={() => { act.setProblem(null); setAsking({ kind: "row", row: r }); }} /></td></tr>
              ))}
              {missing.map((x) => <tr key={`m${x.id}`}><th scope="row">{x.name}</th><td>No teacher yet</td><td className="kc-go" /></tr>)}
            </tbody>
          </table>
        )}
        <form className="space-y-4 pt-2" onSubmit={(e) => { e.preventDefault(); if (who && subjectId) act.run(() => addAssignment({ staffId: who, sectionId: section.id, subjectId }), () => { setPicked(null); setWho(0); }, `${nameOf(who)} teaches ${subjectOf(subjectId)} in ${name}`); }}>
          <Field label="Subject" htmlFor={`sub-${section.id}`}>
            <Select id={`sub-${section.id}`} required value={subjectId || ""} onChange={(e) => setPicked(Number(e.target.value) || 0)}><option value="">Choose a subject</option>{subjects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
          </Field>
          <Field label="Teacher" htmlFor={`who-${section.id}`}>
            <Select id={`who-${section.id}`} required value={who || ""} onChange={(e) => setWho(Number(e.target.value) || 0)}><option value="">Choose a teacher</option>{teachers.map((t) => <option key={t.id} value={t.id}>{t.fullName}</option>)}</Select>
          </Field>
          {!asking && <Problem act={act} />}
          <StateButton type="submit" state={act.pending ? "working" : "ready"} ready="Add teacher" working="Saving" done="Saved" disabled={!who || !subjectId} />
        </form>
      </section>
      <ConfirmDialog open={!!asking} onClose={() => { act.setProblem(null); setAsking(null); }} busy={act.pending} error={act.problem}
        title={asking?.kind === "row" ? `Remove ${nameOf(asking.row.staffId)} from ${subjectOf(asking.row.subjectId)} in ${name}?` : `Remove ${ct ? nameOf(ct.staffId) : ""} as class teacher of ${name}?`} confirm="Remove"
        onConfirm={() => {
          if (asking?.kind === "row") { const r = asking.row; act.run(() => removeAssignment(r.id), () => setAsking(null), `${nameOf(r.staffId)} no longer teaches ${subjectOf(r.subjectId)} in ${name}`); }
          else act.run(() => removeClassTeacher(section.id), () => setAsking(null), `${name} has no class teacher now`);
        }}>
        {asking?.kind === "ct" && "The subjects they teach stay as they are."}
      </ConfirmDialog>
    </>
  );
}

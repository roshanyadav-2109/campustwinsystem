"use client";
// The courses of one section, for the head and the office at a college: which parts a course has, who takes a part, and the
// attendance it needs. One table; a course opens its settings in the side panel.
import { useState } from "react";
import { addPartAllotment, removePartAllotment, setSubjectAttendance, setSubjectParts } from "@/app/dashboard/lectures/actions";
import { Facts, usePanelOpen } from "@/components/student/record-list";
import { Notice, Records, useAct } from "@/components/student/records";
import { PickOne } from "@/components/lead/pick";
import { Btn, Fld, IconBtn, Input, Note, Select } from "@/ui/parts";
import { Choices, SidePanel } from "@/ui/kit";
import { StaffFace, StaffName } from "@/ui/student-name";

const PART: Record<string, string> = { theory: "Theory", practical: "Practical", tutorial: "Tutorial" };
export type SetupCourse = { id: number; name: string; parts: string[]; count: string; minimum: number | null; partMin: Record<string, number>; byExams: boolean };
export type PartTeacher = { id: number; staff_id?: number; staff: string; subject_id: number; component: string; batch: string | null };
type Say = (words: string) => void;

function Parts({ c, say }: { c: SetupCourse; say: Say }) {
  const [parts, setParts] = useState(c.parts);
  const { pending, run, problem } = useAct();
  return (
    <section className="space-y-3">
      <h3 className="ct-h2">Parts</h3>
      <Choices many label={`Parts of ${c.name}`} options={Object.entries(PART).map(([value, label]) => ({ value, label }))} value={parts} onChange={setParts} />
      {problem && <Note ok={false}>{problem}</Note>}
      <Btn size={28} disabled={pending} onClick={() => run(() => setSubjectParts(c.id, parts), () => say("Parts saved."))}>{pending ? "Saving" : "Save parts"}</Btn>
    </section>
  );
}

function Teachers({ c, sectionId, teachers, staff, batches, say }: { c: SetupCourse; sectionId: number; teachers: PartTeacher[]; staff: { id: number; name: string }[]; batches: string[]; say: Say }) {
  const [who, setWho] = useState("");
  const [part, setPart] = useState("practical");
  const [batch, setBatch] = useState("");
  const { pending, run, problem } = useAct();
  return (
    <section className="space-y-3">
      <h3 className="ct-h2">Who takes a part</h3>
      {teachers.length > 0 && <ul className="space-y-1">{teachers.map((a) => (
        <li key={a.id} className="flex items-center gap-3 rounded-[8px] bg-panel py-1 pl-4 pr-1"><span className="flex min-w-0 flex-1 items-center gap-3"><StaffFace id={a.staff_id} name={a.staff} /><span className="min-w-0">{a.staff}<span className="block">{PART[a.component]}{a.batch ? `, batch ${a.batch}` : ""}</span></span></span>
          <IconBtn icon="trash" label={`Remove ${a.staff}, ${PART[a.component]}`} disabled={pending} onClick={() => run(() => removePartAllotment(a.id), () => say(`${a.staff} removed.`))} /></li>))}</ul>}
      <PickOne label="Teacher" options={staff.map((x) => ({ value: String(x.id), label: x.name }))} value={who} onChange={setWho} />
      <div className="grid grid-cols-2 gap-4">
        <Fld label="Part" htmlFor="cs-part"><Select id="cs-part" value={part} onChange={(e) => setPart(e.target.value)}>{Object.entries(PART).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Fld>
        <Fld label="Students" htmlFor="cs-batch"><Select id="cs-batch" value={batch} onChange={(e) => setBatch(e.target.value)}><option value="">Whole section</option>{batches.map((l) => <option key={l} value={l}>Batch {l}</option>)}</Select></Fld>
      </div>
      {problem && <Note ok={false}>{problem}</Note>}
      <Btn size={28} disabled={pending || !who} onClick={() => run(() => addPartAllotment({ staffId: Number(who), sectionId, subjectId: c.id, component: part, batch }), () => { setWho(""); say("Teacher added."); })}>{pending ? "Saving" : "Add this teacher"}</Btn>
    </section>
  );
}

// Empty means the institution's own minimum. Counted separately, each part must reach its minimum too. The examinations
// department's setting stands over the teacher's.
function Rule({ c, minimum, say }: { c: SetupCourse; minimum: number; say: Say }) {
  const multi = c.parts.length > 1;
  const [count, setCount] = useState(c.count);
  const [min, setMin] = useState(c.minimum == null ? "" : String(Number(c.minimum)));
  const [pm, setPm] = useState<Record<string, string>>(Object.fromEntries(Object.entries(c.partMin ?? {}).map(([k, v]) => [k, String(v)])));
  const { pending, run, problem } = useAct();
  const save = () => {
    const parts = count === "separately" ? Object.fromEntries(Object.entries(pm).filter(([k, v]) => c.parts.includes(k) && v.trim() !== "").map(([k, v]) => [k, Number(v)])) : {};
    run(() => setSubjectAttendance(c.id, multi ? count : "together", min.trim() === "" ? null : Number(min), parts, true), () => say("Attendance rule saved."));
  };
  return (
    <section className="space-y-3">
      <h3 className="ct-h2">Attendance needed</h3>
      {multi && <Choices label="How the parts count" options={[{ value: "together", label: "Parts together" }, { value: "separately", label: "Each part on its own" }]} value={count} onChange={(v) => setCount(v[0])} />}
      <div className="grid grid-cols-2 gap-4">
        <Fld label="Minimum, in %" htmlFor="cs-min" hint={`Empty: ${minimum}%, as everywhere`}><Input id="cs-min" inputMode="decimal" placeholder={String(minimum)} value={min} onChange={(e) => setMin(e.target.value)} /></Fld>
        {multi && count === "separately" && c.parts.map((p) => <Fld key={p} label={`${PART[p] ?? p}, in %`} htmlFor={`cs-${p}`}><Input id={`cs-${p}`} inputMode="decimal" placeholder={min || String(minimum)} value={pm[p] ?? ""} onChange={(e) => setPm({ ...pm, [p]: e.target.value })} /></Fld>)}
      </div>
      {problem && <Note ok={false}>{problem}</Note>}
      <Btn size={28} disabled={pending} onClick={save}>{pending ? "Saving" : "Save the rule"}</Btn>
    </section>
  );
}

export function CourseSetup({ sectionId, courses, teachers, staff, batches, minimum, canRule }: {
  sectionId: number; courses: SetupCourse[]; teachers: PartTeacher[]; staff: { id: number; name: string }[]; batches: string[]; minimum: number; /** the examinations department, or the head and the office */ canRule: boolean;
}) {
  const [open, setOpen] = usePanelOpen<string>(null);
  const { said, setSaid, hush } = useAct();
  const say: Say = (text) => setSaid({ ok: true, text });
  const now = courses.find((c) => String(c.id) === open) ?? null;
  const parts = (c: SetupCourse) => c.parts.map((p) => PART[p] ?? p).join(", ");
  const need = (c: SetupCourse) => `${Number(c.minimum ?? minimum)}%${c.count === "separately" && c.parts.length > 1 ? ", each part on its own" : ""}`;
  const takes = (c: SetupCourse) => teachers.filter((a) => a.subject_id === c.id);
  return (
    <>
      <Records<SetupCourse> title="Courses" rows={courses} page={40} none="No courses in this section yet." rowKey={(c) => String(c.id)} name={(c) => c.name} open={open} onOpen={setOpen}
        cols={[
          { head: "Course", lead: true, width: "34%", cell: (c) => c.name }, { head: "Parts", width: "22%", cell: parts },
          { head: "Teachers of a part", cell: (c) => takes(c).length ? <span className="flex flex-col gap-1">{takes(c).map((a) => <StaffName key={a.id} id={a.staff_id} name={a.staff} size={24} />)}</span> : "" }, { head: "Attendance needed", width: "20%", cell: need },
        ]} />
      <SidePanel open={!!now} onClose={() => setOpen(null)} title={now?.name ?? ""}>
        {now && <div key={`${now.id}-${JSON.stringify(now)}`} className="space-y-8">
          {!canRule && <Facts facts={[["Attendance needed", need(now)], ["Set by", now.byExams ? "The examinations department" : null]]} />}
          <Parts c={now} say={say} />
          <Teachers c={now} sectionId={sectionId} teachers={takes(now)} staff={staff} batches={batches} say={say} />
          {canRule && <Rule c={now} minimum={minimum} say={say} />}
        </div>}
      </SidePanel>
      <Notice said={said} onClose={hush} />
    </>
  );
}

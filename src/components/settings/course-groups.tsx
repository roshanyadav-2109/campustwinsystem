"use client";
// Two parts of Programmes and courses: the specialisations of each programme with their own compulsory courses (1120), and the rules
// that place students into course groups by themselves (1121). A row opens at the side.
import { StudentFace } from "@/ui/student-name";
import { useEffect, useState } from "react";
import { Btn } from "@/ui/parts";
import { Checkbox, ConfirmDialog } from "@/ui/kit";
import { Field, Input, Select } from "@/components/ui/field";
import { Facts, PanelButton, Records, useClosePanel } from "@/components/student/record-list";
import { day, State, useAct } from "@/components/student/records";
import { PanelForm, Problem } from "./kit";
import { placeInSpecialisation, removeGroupRule, removeSpecialisation, runGroupRules, saveGroupRule, saveSpecialisation, setLanguage, studentsToPlace, type PlaceRow } from "@/app/dashboard/settings/programmes/group-actions";
import type { ProgrammeView } from "./programmes";

export type Specialisation = { id: number; programme_id: number; code: string; name: string; from_semester: number; seats: number | null; choose_from: string | null; choose_until: string | null; students: number; courses: number[] };
export type GroupRule = {
  id: number; programme_course_id: number; programme_id: number; programme: string; semester_no: number; group: string; course: string; code: string; section_id: number | null; section: string | null;
  specialisation_id: number | null; specialisation: string | null; language: string | null; /** taught in the semester that runs now */ now: boolean; counts: Partial<Record<"place" | "has" | "needs" | "full" | "credits", number>>;
};
export type GroupRules = { semester_id: number | null; /** electives are allotted from rankings, not done yet */ ranked: boolean; languages: string[]; rules: GroupRule[] };
type Act = ReturnType<typeof useAct>;
type Section = { id: number; name: string; programme_id: number | null; year_no: number | null };
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

// ------------------------------------------------------------------ specialisations
export function Specialisations({ act, programmes, list, canEdit }: { act: Act; programmes: ProgrammeView[]; list: Specialisation[]; canEdit: boolean }) {
  const prog = new Map(programmes.map((p) => [p.id, p]));
  return (
    <Records label="Specialisations" none={programmes.length ? "No specialisations yet. Add one when a programme has branches with their own courses." : "Add a programme first, then its specialisations."} onOpen={() => act.setProblem(null)}
      right={canEdit && programmes.length > 0 && <PanelButton label="Add a specialisation" kind="secondary" icon="plus"><SpecialisationForm act={act} programmes={programmes} /></PanelButton>}
      filters={programmes.length > 1 && list.length > 0 ? [{ key: "prog", label: "Programme", options: [{ value: "", label: "All" }, ...programmes.map((p) => ({ value: String(p.id), label: p.name }))] }] : []}
      columns={[{ label: "Specialisation", width: "30%" }, { label: "Programme" }, { label: "Starts in semester", align: "center" }, { label: "Courses", align: "right" }, { label: "Students", align: "right" }]}
      rows={list.map((s) => {
        const p = prog.get(s.programme_id), courses = (p?.courses ?? []).filter((c) => s.courses.includes(c.id));
        return {
          id: s.id, name: s.name, find: s.code, tags: { prog: String(s.programme_id) }, cells: [s.name, p?.name, s.from_semester, s.courses.length, s.seats ? `${s.students}/${s.seats}` : s.students],
          body: (
            <div className="space-y-8">
              {canEdit && p ? <SpecialisationForm key={JSON.stringify(s)} act={act} programmes={[p]} s={s} />
                : <Facts facts={[["Code", s.code], ["Programme", p?.name], ["Starts in semester", s.from_semester], ["Courses", courses.map((c) => c.course?.name).join(", ")], ["Students choose until", s.choose_until && day(s.choose_until)]]} />}
              {canEdit && p && <PlaceStudents act={act} what="specialisation" programme={p} names={new Map(list.filter((x) => x.programme_id === p.id).map((x) => [x.id, x.name]))} target={s.id}
                title={`Students of ${s.name}`} put={(l) => placeInSpecialisation(s.id, p.id, l)} take={(l) => placeInSpecialisation(null, p.id, l)} />}
              {canEdit && <Remove act={act} label="Remove this specialisation" title={`Remove ${s.name}?`} go={() => removeSpecialisation(s.id)}>Its courses stay in the programme, and everyone then takes them.</Remove>}
            </div>
          ),
        };
      })} />
  );
}

function SpecialisationForm({ act, programmes, s }: { act: Act; programmes: ProgrammeView[]; s?: Specialisation }) {
  const close = useClosePanel();
  const [programmeId, setProgrammeId] = useState(s?.programme_id ?? programmes[0].id);
  const [f, setF] = useState({ code: s?.code ?? "", name: s?.name ?? "", from: String(s?.from_semester ?? 1), seats: s?.seats == null ? "" : String(s.seats), chooseFrom: s?.choose_from ?? "", chooseUntil: s?.choose_until ?? "" });
  const [courses, setCourses] = useState<number[]>(s?.courses ?? []);
  const p = programmes.find((x) => x.id === programmeId) ?? programmes[0], uid = s ? `sp${s.id}` : "sp";
  const open = p.courses.filter((c) => !c.elective_group && c.semester_no >= Number(f.from)).sort((a, b) => a.semester_no - b.semester_no || (a.course?.name ?? "").localeCompare(b.course?.name ?? ""));
  const semesters = [...new Set(open.map((c) => c.semester_no))];
  const input = (k: keyof typeof f, label: string, more?: React.ComponentProps<typeof Input>) => <Field label={label} htmlFor={`${uid}-${k}`}><Input id={`${uid}-${k}`} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...more} /></Field>;
  return (
    <PanelForm act={act} save={s ? "Save" : "Add the specialisation"} ready={!!f.name.trim() && !!f.code.trim()}
      onSave={() => act.run(() => saveSpecialisation(s?.id ?? null, { ...f, programmeId, courses: courses.filter((c) => open.some((o) => o.id === c)) }), s ? undefined : close)}>
      {!s && <Field label="Programme" htmlFor={`${uid}-prog`}><Select id={`${uid}-prog`} required value={programmeId} onChange={(e) => { setProgrammeId(Number(e.target.value)); setCourses([]); setF({ ...f, from: "1" }); }}>{programmes.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>}
      {input("name", "Name", { required: true, maxLength: 100, placeholder: "Artificial Intelligence" })}
      <div className="grid grid-cols-2 items-start gap-x-3 gap-y-5">
        {input("code", "Short code", { required: true, maxLength: 16, placeholder: "AI" })}
        <Field label="Starts in semester" htmlFor={`${uid}-from`}><Select id={`${uid}-from`} required value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })}>{upTo(p.semesters).map((n) => <option key={n} value={n}>{n}</option>)}</Select></Field>
        {input("chooseFrom", "Students choose from", { type: "date" })}
        {input("chooseUntil", "Students choose until", { type: "date", min: f.chooseFrom || undefined })}
        {input("seats", "Seats", { inputMode: "numeric", placeholder: "No limit" })}
      </div>
      {!f.chooseUntil && <p>Without a last day, only the office places students.</p>}
      <fieldset>
        <legend className="kc-label mb-2 font-semibold">Courses only its students take</legend>
        {open.length === 0 ? <p>No compulsory courses from semester {f.from} yet. Add them under Courses.</p> : semesters.map((n) => (
          <div key={n} className="mb-3"><p className="mb-1">Semester {n}</p>
            <div className="rounded-[8px] bg-panel px-4 py-2">{open.filter((c) => c.semester_no === n).map((c) => <Checkbox key={c.id} label={`${c.course?.name ?? ""}, ${c.course?.code ?? ""}`} checked={courses.includes(c.id)} onChange={() => setCourses((l) => (l.includes(c.id) ? l.filter((x) => x !== c.id) : [...l, c.id]))} />)}</div>
          </div>))}
      </fieldset>
    </PanelForm>
  );
}

// ------------------------------------------------------------------ the students of a programme, to tick
function PlaceStudents({ act, what, programme, target, names, title, put, take }: {
  act: Act; what: "specialisation" | "language"; programme: { id: number }; target: number | string | null; names?: Map<number, string>; title?: string;
  put: (list: number[]) => Promise<{ ok: true; message: string } | { ok: false; error: string }>; take: (list: number[]) => Promise<{ ok: true; message: string } | { ok: false; error: string }>;
}) {
  const [rows, setRows] = useState<PlaceRow[] | null>(null);
  const [bad, setBad] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const [section, setSection] = useState("");
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<number[]>([]);
  const id = programme.id;
  useEffect(() => {
    let live = true;
    studentsToPlace(id, what).then((r) => { if (!live) return; if (r.ok) { setRows(r.rows); setBad(null); } else setBad(r.error); }, () => { if (live) setBad("The students could not be read. Try again."); });
    return () => { live = false; };
  }, [id, what, round]);
  if (bad) return <p role="alert">{bad}</p>;
  if (!rows) return <p>Reading the students</p>;
  const sections = [...new Set(rows.map((r) => r.section))], find = q.trim().toLowerCase();
  const word = (r: PlaceRow) => (r.now == null ? "" : typeof r.now === "number" ? names?.get(r.now) ?? "" : r.now);
  const shown = rows.filter((r) => (!section || r.section === section) && (!find || `${r.name} ${r.admission_no}`.toLowerCase().includes(find)));
  const here = (r: PlaceRow) => (typeof target === "string" ? String(r.now ?? "").toLowerCase() === target.trim().toLowerCase() : r.now === target);
  const chosen = rows.filter((r) => picked.includes(r.student_id));
  const all = shown.length > 0 && shown.every((r) => picked.includes(r.student_id));
  const done = () => { setPicked([]); setRound((n) => n + 1); };
  return (
    <section>
      {title && <h3 className="t-h2 mb-3 text-ink-900">{title}</h3>}
      <div className="mb-3 grid grid-cols-2 gap-3">
        <Field label="Section" htmlFor={`pl-${what}-sec`}><Select id={`pl-${what}-sec`} value={section} onChange={(e) => setSection(e.target.value)}><option value="">All</option>{sections.map((s) => <option key={s} value={s}>{s}</option>)}</Select></Field>
        <Field label="Find" htmlFor={`pl-${what}-q`}><Input id={`pl-${what}-q`} placeholder="Name or admission no" value={q} onChange={(e) => setQ(e.target.value)} /></Field>
      </div>
      {shown.length === 0 ? <p>No students here.</p> : (
        <div className="max-h-[340px] overflow-y-auto rounded-[8px] bg-panel px-4 py-2">
          <Checkbox label={`All ${shown.length}`} checked={all} some={!all && shown.some((r) => picked.includes(r.student_id))} onChange={() => setPicked(all ? [] : shown.slice(0, 500).map((r) => r.student_id))} />
          {shown.slice(0, 500).map((r) => <span key={r.student_id} className="flex items-center gap-3"><StudentFace id={r.student_id} name={r.name} size={24} /><Checkbox label={`${r.name}, ${r.section}${word(r) ? `, ${word(r)}` : ""}`} checked={picked.includes(r.student_id)} onChange={() => setPicked((l) => (l.includes(r.student_id) ? l.filter((x) => x !== r.student_id) : [...l, r.student_id]))} /></span>)}
        </div>
      )}
      <Problem act={act} className="mt-3" />
      <div className="mt-3 flex flex-wrap gap-2">
        <Btn kind="primary" disabled={act.pending || !target || !chosen.some((r) => !here(r)) || chosen.length > 500} onClick={() => act.run(() => put(chosen.filter((r) => !here(r)).map((r) => r.student_id)), done)}>{act.pending ? "Saving" : "Place the ticked students"}</Btn>
        {chosen.some((r) => r.now != null) && <Btn disabled={act.pending} onClick={() => act.run(() => take(chosen.filter((r) => r.now != null).map((r) => r.student_id)), done)}>Take them out</Btn>}
      </div>
    </section>
  );
}

function Remove({ act, label, title, go, children }: { act: Act; label: string; title: string; go: () => Promise<{ ok: true; message: string } | { ok: false; error: string }>; children: React.ReactNode }) {
  const close = useClosePanel();
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Btn kind="danger" icon="trash" onClick={() => { act.setProblem(null); setAsking(true); }}>{label}</Btn>
      <ConfirmDialog open={asking} onClose={() => { act.setProblem(null); setAsking(false); }} title={title} confirm="Remove" busy={act.pending} error={act.problem} onConfirm={() => act.run(go, () => { setAsking(false); close(); })}>{children}</ConfirmDialog>
    </>
  );
}

// ------------------------------------------------------------------ rules for course groups
const who = (r: GroupRule) => [r.section && `Section ${r.section}`, r.specialisation, r.language && `Language ${r.language}`].filter(Boolean).join(", ") || "Everyone";
export function CourseGroups({ act, programmes, sections, specialisations, data }: { act: Act; programmes: ProgrammeView[]; sections: Section[]; specialisations: Specialisation[]; data: GroupRules }) {
  const withGroups = programmes.filter((p) => p.courses.some((c) => c.elective_group));
  const waiting = data.rules.reduce((n, r) => n + (r.counts.place ?? 0), 0);
  const forms = { act, programmes: withGroups, sections, specialisations };
  return (
    <Records label="Course groups" title="Students placed by rule" none={withGroups.length ? "No rules yet. A rule puts matching students into one course of a choice group when they register." : "Add courses with a choice group first."} onOpen={() => act.setProblem(null)}
      right={withGroups.length > 0 && <div className="flex flex-wrap gap-2">
        <PanelButton label="Languages of students" kind="secondary"><Languages act={act} programmes={withGroups} known={[...new Set([...data.languages, ...data.rules.map((r) => r.language ?? "")])].filter(Boolean)} /></PanelButton>
        <PanelButton label="Add a rule" kind="secondary" icon="plus"><RuleForm {...forms} /></PanelButton>
        {waiting > 0 && !data.ranked && <Btn kind="primary" disabled={act.pending} onClick={() => act.run(runGroupRules)}>{act.pending ? "Placing" : `Place ${waiting} ${waiting === 1 ? "student" : "students"}`}</Btn>}
      </div>}
      filters={withGroups.length > 1 && data.rules.length > 0 ? [{ key: "prog", label: "Programme", options: [{ value: "", label: "All" }, ...withGroups.map((p) => ({ value: String(p.id), label: p.name }))] }] : []}
      columns={[{ label: "Course", width: "26%" }, { label: "Choice group" }, { label: "Programme" }, { label: "Semester", align: "center" }, { label: "Students" }, { label: "Placed", align: "right" }, { label: "Waiting", align: "right" }]}
      rows={data.rules.map((r) => {
        const c = r.counts, stuck = (c.full ?? 0) + (c.needs ?? 0) + (c.credits ?? 0);
        return {
          id: r.id, name: r.course, find: `${r.code} ${r.group} ${who(r)}`, tags: { prog: String(r.programme_id) }, cells: [r.course, r.group, r.programme, r.semester_no, who(r), r.now ? c.has ?? 0 : null, r.now ? (c.place ?? 0) + stuck : <State key="s" kind="word" word="Not this semester" />],
          body: (
            <div className="space-y-8">
              {r.now && <Facts facts={[["Already in the group", c.has ?? 0], ["Can be placed now", c.place ?? 0], ["No seat left", c.full || null], ["Another course is needed first", c.needs || null], ["Over the most credits a semester", c.credits || null]]} />}
              <RuleForm key={r.id} {...forms} r={r} />
              <Remove act={act} label="Remove this rule" title="Remove this rule?" go={() => removeGroupRule(r.id)}>Students placed by it keep their course.</Remove>
            </div>
          ),
        };
      })} />
  );
}

function RuleForm({ act, programmes, sections, specialisations, r }: { act: Act; programmes: ProgrammeView[]; sections: Section[]; specialisations: Specialisation[]; r?: GroupRule }) {
  const close = useClosePanel();
  const [programmeId, setProgrammeId] = useState(r?.programme_id ?? programmes[0].id);
  const [f, setF] = useState({ courseId: r?.programme_course_id ?? 0, sectionId: r?.section_id ?? 0, specialisationId: r?.specialisation_id ?? 0, language: r?.language ?? "" });
  const p = programmes.find((x) => x.id === programmeId) ?? programmes[0], uid = r ? `ru${r.id}` : "ru";
  const courses = p.courses.filter((c) => c.elective_group).sort((a, b) => a.semester_no - b.semester_no || (a.elective_group ?? "").localeCompare(b.elective_group ?? ""));
  const c = courses.find((x) => x.id === f.courseId), perYear = p.years > 0 ? Math.max(1, Math.round(p.semesters / p.years)) : 2;
  const secs = sections.filter((s) => s.programme_id === p.id && c && s.year_no === Math.ceil(c.semester_no / perYear)), specs = specialisations.filter((s) => s.programme_id === p.id);
  return (
    <PanelForm act={act} save={r ? "Save" : "Add the rule"} ready={f.courseId > 0} onSave={() => act.run(() => saveGroupRule(r?.id ?? null, { courseId: f.courseId, sectionId: f.sectionId || null, specialisationId: f.specialisationId || null, language: f.language }), r ? undefined : close)}>
      <Field label="Programme" htmlFor={`${uid}-prog`}><Select id={`${uid}-prog`} required value={p.id} onChange={(e) => { setProgrammeId(Number(e.target.value)); setF({ courseId: 0, sectionId: 0, specialisationId: 0, language: f.language }); }}>{programmes.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
      <Field label="Course they get" htmlFor={`${uid}-course`}><Select id={`${uid}-course`} required value={f.courseId || ""} onChange={(e) => setF({ ...f, courseId: Number(e.target.value), sectionId: 0 })}><option value="" disabled>Choose</option>
        {courses.map((x) => <option key={x.id} value={x.id}>Semester {x.semester_no}, {x.elective_group}: {x.course?.name}</option>)}</Select></Field>
      <Field label="Section" htmlFor={`${uid}-sec`}><Select id={`${uid}-sec`} disabled={!c} value={f.sectionId || ""} onChange={(e) => setF({ ...f, sectionId: Number(e.target.value) })}><option value="">Every section</option>{secs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
      {specs.length > 0 && <Field label="Specialisation" htmlFor={`${uid}-spec`}><Select id={`${uid}-spec`} value={f.specialisationId || ""} onChange={(e) => setF({ ...f, specialisationId: Number(e.target.value) })}><option value="">Any</option>{specs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>}
      <Field label="Language choice" htmlFor={`${uid}-lang`} hint="Leave empty for any. Students then choose their language on their Courses page."><Input id={`${uid}-lang`} maxLength={40} placeholder="French" value={f.language} onChange={(e) => setF({ ...f, language: e.target.value })} /></Field>
      <p>When two rules fit a student, the more exact one is used. A course they already have in the group stays.</p>
    </PanelForm>
  );
}

function Languages({ act, programmes, known }: { act: Act; programmes: ProgrammeView[]; known: string[] }) {
  const [programmeId, setProgrammeId] = useState(programmes[0].id);
  const [language, setLang] = useState("");
  return (
    <div className="space-y-5">
      <Field label="Programme" htmlFor="la-prog"><Select id="la-prog" value={programmeId} onChange={(e) => setProgrammeId(Number(e.target.value))}>{programmes.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
      <Field label="Language" htmlFor="la-lang"><Input id="la-lang" required maxLength={40} list="la-known" placeholder="French" value={language} onChange={(e) => setLang(e.target.value)} /></Field>
      <datalist id="la-known">{known.map((l) => <option key={l} value={l} />)}</datalist>
      <PlaceStudents key={programmeId} act={act} what="language" programme={{ id: programmeId }} target={language.trim() || null} put={(l) => setLanguage(l, language)} take={(l) => setLanguage(l, "")} />
    </div>
  );
}

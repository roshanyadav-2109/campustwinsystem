"use client";
// Programmes and courses (colleges and universities). Three lists: the programmes, every course with its rules (what is needed first,
// seats shared between programmes, how a failed course is cleared), and the semesters of the year with the classes. Each row opens at
// the side; adding uses the same place.
import { useState } from "react";
import { termInText, termKinds, termName } from "@/lib/terms";
import { Btn } from "@/ui/parts";
import { Field, Input, Select } from "@/components/ui/field";
import { ConfirmDialog } from "@/ui/kit";
import { Facts, PanelButton, Records, useClosePanel } from "@/components/student/record-list";
import { Notice, State, useAct } from "@/components/student/records";
import { PanelForm, Problem, SettingsHead, Views } from "./kit";
import { CourseGroups, Specialisations, type GroupRules, type Specialisation } from "./course-groups";
import { addCourse, addDepartment, addPrerequisite, addProgramme, addSemester, removeFromProgramme, removePrerequisite, setClassProgramme, setCurrentSemester, setIntake, setTermsPerYear, setSharedSeats } from "@/app/dashboard/settings/programmes/actions";
import { setBacklogMode, type BacklogMode, type ModeRow } from "@/app/dashboard/courses/backlog-actions";

export type DeptView = { id: number; code: string; name: string };
type CourseIn = { id: number; semester_no: number; elective_group: string | null; course: { code: string; name: string; kind: string; lecture: number; tutorial: number; practical: number; credits: number; /** attended only: no credits, marks or grade (1119) */ audit?: boolean } | null };
export type ProgrammeView = { intake?: number | null; id: number; department_id: number | null; code: string; name: string; level: string; regulation: string; years: number; semesters: number; total_credits: number | null; courses: CourseIn[] };
export type SemesterView = { id: number; kind: string; starts_on: string; ends_on: string; is_current: boolean };
export type CourseOpt = { id: number; code: string; name: string; shared_seat_limit: number | null; programmes: string[] };
export type Prereq = { id: number; course_id: number; needs_course_id: number; kind: "passed" | "taken" };
export type ClassYearRow = { id: number; name: string; programme_id: number | null; year_no: number | null };
type Act = ReturnType<typeof useAct>;

const LEVEL: Record<string, string> = { diploma: "Diploma", ug: "UG", pg: "PG", phd: "PhD" };
const KIND: Record<string, string> = { core: "Core", elective: "Elective", lab: "Lab", project: "Project", aec: "Ability enhancement (AEC)", sec: "Skill enhancement (SEC)", vac: "Value added (VAC)" };
const BACKLOG: { v: BacklogMode; l: string }[] = [{ v: "with_juniors", l: "Classes with a junior section" }, { v: "separate", l: "A class of its own" }, { v: "exam_only", l: "Only the supplementary exam" }];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dmy = (d: string) => { const [y, m, n] = d.slice(0, 10).split("-").map(Number); return `${n} ${MON[m - 1]} ${y}`; };
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
// Of several electives in one group a student takes one, so the group counts once.
const creditsIn = (p: ProgrammeView, sem: number) => {
  const list = p.courses.filter((c) => c.semester_no === sem);
  const groups = new Map<string, number>();
  for (const c of list) if (c.elective_group) groups.set(c.elective_group, Math.max(groups.get(c.elective_group) ?? 0, Number(c.course?.credits ?? 0)));
  return list.filter((c) => !c.elective_group).reduce((n, c) => n + Number(c.course?.credits ?? 0), 0) + [...groups.values()].reduce((a, b) => a + b, 0);
};

export function ProgrammesPage({ departments, programmes, semesters, courses, prereqs, classes, modes, canEdit, terms = 2, specialisations = [], groups = null, sections = [] }: {
  departments: DeptView[]; programmes: ProgrammeView[]; semesters: SemesterView[]; courses: CourseOpt[]; prereqs: Prereq[]; classes: ClassYearRow[]; modes: ModeRow[]; canEdit: boolean; terms?: number;
  specialisations?: Specialisation[]; /** the rules for course groups; null: this person may not see them */ groups?: GroupRules | null; sections?: { id: number; name: string; programme_id: number | null; year_no: number | null }[];
}) {
  const act = useAct();
  return (
    <div>
      <SettingsHead title="Programmes and courses" actions={canEdit && <>
        <PanelButton label="Add a department" kind="secondary"><DepartmentForm act={act} /></PanelButton>
        <PanelButton label="Add a programme" icon="plus"><ProgrammeForm act={act} departments={departments} /></PanelButton>
      </>} />
      <Views label="Programmes and courses" items={[
        { id: "programmes", label: "Programmes", body: <Programmes act={act} departments={departments} programmes={programmes} canEdit={canEdit} /> },
        { id: "courses", label: "Courses", body: <Courses act={act} {...{ programmes, courses, prereqs, modes, canEdit }} /> },
        { id: "specialisations", label: "Specialisations", body: <Specialisations act={act} programmes={programmes} list={specialisations} canEdit={canEdit} /> },
        ...(groups ? [{ id: "groups", label: "Course groups", body: <CourseGroups act={act} programmes={programmes} sections={sections} specialisations={specialisations} data={groups} /> }] : []),
        { id: "year", label: "Semesters and classes", body: <div className="space-y-12"><Semesters act={act} semesters={semesters} canEdit={canEdit} terms={terms} /><Classes act={act} classes={classes} programmes={programmes} canEdit={canEdit} /></div> },
      ]} />
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

// ------------------------------------------------------------------ programmes
function Programmes({ act, departments, programmes, canEdit }: { act: Act; departments: DeptView[]; programmes: ProgrammeView[]; canEdit: boolean }) {
  const dept = new Map(departments.map((d) => [d.id, d]));
  const rows = [...programmes].sort((a, b) => (dept.get(a.department_id ?? 0)?.name ?? "~").localeCompare(dept.get(b.department_id ?? 0)?.name ?? "~") || a.name.localeCompare(b.name));
  return (
    <Records label="Programmes" search="Programme or code" none={departments.length ? "No programmes yet. Add the first one." : "Nothing here yet. Add a department first, then its programmes."} onOpen={() => act.setProblem(null)}
      filters={departments.length > 1 ? [{ key: "dept", label: "Department", options: [{ value: "", label: "All" }, ...departments.map((d) => ({ value: String(d.id), label: d.name }))] }] : []}
      columns={[{ label: "Programme", width: "26%" }, { label: "Department" }, { label: "Level" }, { label: "Length" }, { label: "Credits", align: "right" }, { label: "Seats each year", align: "right" }]}
      rows={rows.map((p) => {
        const total = upTo(p.semesters).reduce((n, s) => n + creditsIn(p, s), 0), d = dept.get(p.department_id ?? 0);
        const credits = p.total_credits ? `${total}/${Number(p.total_credits)}` : String(total), long = `${p.years} ${p.years === 1 ? "year" : "years"}, ${p.semesters} semesters`;
        return {
          id: p.id, name: p.name, find: `${p.code} ${d?.name ?? ""}`, tags: { dept: String(p.department_id ?? "") },
          cells: [`${p.name}, ${p.code}`, d?.name, LEVEL[p.level] ?? p.level, long, credits, p.intake],
          body: (
            <div className="space-y-7">
              <Facts facts={[["Code", p.code], ["Department", d && `${d.name}, ${d.code}`], ["Level", LEVEL[p.level] ?? p.level], ["Regulation", p.regulation], ["Length", long], ["Credits", credits], ["Seats each year", !canEdit && p.intake]]} />
              {canEdit && <Intake key={p.intake ?? ""} act={act} p={p} />}
              <table className="kc-table w-full text-left">
                <thead><tr><th scope="col">Semester</th><th scope="col" className="text-right">Courses</th><th scope="col" className="text-right">Credits</th></tr></thead>
                <tbody>{upTo(p.semesters).map((s) => <tr key={s}><th scope="row">{s}</th><td className="text-right tabular">{p.courses.filter((c) => c.semester_no === s).length}</td><td className="text-right tabular">{creditsIn(p, s)}</td></tr>)}</tbody>
              </table>
            </div>
          ),
        };
      })} />
  );
}

function Intake({ act, p }: { act: Act; p: ProgrammeView }) {
  const now = p.intake == null ? "" : String(p.intake);
  const [v, setV] = useState(now);
  return (
    <PanelForm act={act} save="Save" ready={v.trim() !== now} onSave={() => act.run(() => setIntake(p.id, v), undefined, "Saved")}>
      <Field label="Seats each year" htmlFor="prog-intake" hint="The approved number of students."><Input id="prog-intake" inputMode="numeric" value={v} onChange={(e) => setV(e.target.value)} /></Field>
    </PanelForm>
  );
}

function DepartmentForm({ act }: { act: Act }) {
  const close = useClosePanel();
  const [d, setD] = useState({ code: "", name: "" });
  return (
    <PanelForm act={act} save="Add the department" ready={!!d.code.trim() && !!d.name.trim()} onSave={() => act.run(() => addDepartment(d.code, d.name), close, `${d.name.trim()} added`)}>
      <Field label="Department name" htmlFor="dep-name"><Input id="dep-name" required placeholder="Computer Science" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></Field>
      <Field label="Short code" htmlFor="dep-code"><Input id="dep-code" required placeholder="CSE" value={d.code} onChange={(e) => setD({ ...d, code: e.target.value })} /></Field>
    </PanelForm>
  );
}

function ProgrammeForm({ act, departments }: { act: Act; departments: DeptView[] }) {
  const close = useClosePanel();
  const [p, setP] = useState({ departmentId: departments[0]?.id ?? null, code: "", name: "", level: "ug", regulation: "R2024", years: "3", semesters: "6", credits: "", minPerSem: "", maxPerSem: "" } as { departmentId: number | null; code: string; name: string; level: string; regulation: string; years: string; semesters: string; credits: string; minPerSem: string; maxPerSem: string });
  const text = (k: "code" | "name" | "regulation" | "years" | "semesters" | "credits" | "minPerSem" | "maxPerSem", label: string, required?: boolean, placeholder?: string) => (
    <Field label={label} htmlFor={`pr-${k}`}><Input id={`pr-${k}`} required={required} placeholder={placeholder} inputMode={["code", "name", "regulation"].includes(k) ? undefined : "numeric"} value={p[k]} onChange={(e) => setP({ ...p, [k]: e.target.value })} /></Field>
  );
  return (
    <PanelForm act={act} save="Add the programme" ready={!!p.code.trim() && !!p.name.trim() && !!p.years.trim() && !!p.semesters.trim()} onSave={() => act.run(() => addProgramme(p), close, `${p.name.trim()} added`)}>
      {text("name", "Programme name", true, "B.Tech Computer Science")}
      <div className="grid grid-cols-2 items-start gap-x-3 gap-y-5">
        {text("code", "Short code", true, "BTCS")}
        <Field label="Level" htmlFor="pr-level"><Select id="pr-level" required value={p.level} onChange={(e) => setP({ ...p, level: e.target.value })}>{Object.entries(LEVEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
        <div className="col-span-2"><Field label="Department" htmlFor="pr-dep"><Select id="pr-dep" value={p.departmentId ?? ""} onChange={(e) => setP({ ...p, departmentId: e.target.value ? Number(e.target.value) : null })}><option value="">None</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field></div>
        {text("years", "Years", true)}{text("semesters", "Semesters", true)}
        {text("regulation", "Regulation")}{text("credits", "Credits in all")}
        {text("minPerSem", "Least credits a semester")}{text("maxPerSem", "Most credits a semester")}
      </div>
    </PanelForm>
  );
}

// ------------------------------------------------------------------ courses
function Courses({ act, programmes, courses, prereqs, modes, canEdit }: { act: Act; programmes: ProgrammeView[]; courses: CourseOpt[]; prereqs: Prereq[]; modes: ModeRow[]; canEdit: boolean }) {
  const byCode = new Map(courses.map((c) => [c.code, c])), byId = new Map(courses.map((c) => [c.id, c])), modeOf = new Map(modes.map((m) => [m.course_id, m]));
  const many = programmes.length > 1, most = Math.max(0, ...programmes.map((p) => p.semesters));
  const needs = (c?: CourseOpt) => prereqs.filter((x) => x.course_id === c?.id);
  const rules = (c?: CourseOpt) => c && <CourseRules act={act} course={c} courses={courses} needs={needs(c)} byId={byId} mode={modeOf.get(c.id)} canEdit={canEdit} />;
  const rows = programmes.flatMap((p) => [...p.courses].sort((a, b) => a.semester_no - b.semester_no || (a.course?.code ?? "").localeCompare(b.course?.code ?? "")).map((x) => {
    const c = byCode.get(x.course?.code ?? ""), k = x.course?.audit ? "Audit" : KIND[x.course?.kind ?? ""] ?? x.course?.kind;
    return {
      id: x.id, name: x.course?.name ?? "", find: `${x.course?.code ?? ""} ${x.elective_group ?? ""}`, tags: { prog: String(p.id), sem: String(x.semester_no) },
      cells: [x.course?.name, x.course?.code, ...(many ? [p.code] : []), x.semester_no, k, Number(x.course?.credits ?? 0), needs(c).map((n) => byId.get(n.needs_course_id)?.code).filter(Boolean).join(", ")],
      body: (
        <div className="space-y-7">
          <Facts facts={[["Code", x.course?.code], ["Programme", p.name], ["Semester", x.semester_no], ["Type", k], ["Students choose one of", x.elective_group], ["Credits", Number(x.course?.credits ?? 0)],
            ["Hours a week", `${x.course?.lecture ?? 0} lecture, ${x.course?.tutorial ?? 0} tutorial, ${x.course?.practical ?? 0} practical`]]} />
          {rules(c)}
          {canEdit && <RemoveCourse act={act} link={x} programme={p.name} />}
        </div>
      ),
    };
  }));
  const loose = courses.filter((c) => !c.programmes.length).map((c) => ({
    id: `c${c.id}`, name: c.name, find: c.code, tags: { prog: "none", sem: "" }, cells: [c.name, c.code, ...(many ? [""] : []), "", "", "", needs(c).map((n) => byId.get(n.needs_course_id)?.code).filter(Boolean).join(", ")],
    body: <div className="space-y-7"><Facts facts={[["Code", c.code], ["Programme", "None yet"]]} />{rules(c)}</div>,
  }));
  return (
    <Records label="Courses" search="Course or code" none={programmes.length ? "No courses yet. Add the first one." : "Add a programme first, then its courses."} onOpen={() => act.setProblem(null)}
      right={canEdit && programmes.length > 0 && <PanelButton label="Add a course" kind="secondary" icon="plus"><CourseForm act={act} programmes={programmes} /></PanelButton>}
      filters={[
        ...(many || loose.length ? [{ key: "prog", label: "Programme", options: [{ value: "", label: "All" }, ...programmes.map((p) => ({ value: String(p.id), label: p.name })), ...(loose.length ? [{ value: "none", label: "In no programme" }] : [])] }] : []),
        { key: "sem", label: "Semester", options: [{ value: "", label: "All" }, ...upTo(most).map((s) => ({ value: String(s), label: String(s) }))] },
      ]}
      columns={[{ label: "Course", width: "28%" }, { label: "Code" }, ...(many ? [{ label: "Programme", wide: true }] : []), { label: "Semester", align: "center" as const }, { label: "Type" }, { label: "Credits", align: "right" as const }, { label: "Needs first", wide: true }]}
      rows={[...rows, ...loose]} />
  );
}

function RemoveCourse({ act, link, programme }: { act: Act; link: CourseIn; programme: string }) {
  const close = useClosePanel();
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Btn kind="danger" icon="trash" onClick={() => { act.setProblem(null); setAsking(true); }}>Take it out of the programme</Btn>
      <ConfirmDialog open={asking} onClose={() => { act.setProblem(null); setAsking(false); }} title={`Take ${link.course?.name ?? "this course"} out of ${programme}?`} confirm="Take it out" busy={act.pending} error={act.problem}
        onConfirm={() => act.run(() => removeFromProgramme(link.id), () => { setAsking(false); close(); }, "Taken out of the programme")}>Semester {link.semester_no} will no longer have it.</ConfirmDialog>
    </>
  );
}

function CourseRules({ act, course, courses, needs, byId, mode, canEdit }: { act: Act; course: CourseOpt; courses: CourseOpt[]; needs: Prereq[]; byId: Map<number, CourseOpt>; mode?: ModeRow; canEdit: boolean }) {
  const [first, setFirst] = useState(0);
  const [kind, setKind] = useState<"passed" | "taken">("passed");
  const seatsNow = course.shared_seat_limit == null ? "" : String(course.shared_seat_limit);
  const [seats, setSeats] = useState(seatsNow);
  const shared = course.programmes.length > 1 || course.shared_seat_limit != null;
  return (
    <>
      <section>
        <h3 className="t-h2 mb-1 text-ink-900">Needed first</h3>
        <p className="mb-3">Students can&apos;t choose this course before these. Your office can still register them.</p>
        {needs.length > 0 ? (
          <ul className="mb-3 grid gap-2">{needs.map((n) => (
            <li key={n.id} className="flex min-h-[46px] items-center gap-3 rounded-[8px] bg-panel py-1.5 pl-3.5 pr-1.5">
              <span className="min-w-0 flex-1">{byId.get(n.needs_course_id)?.name ?? "A course"}, {n.kind === "passed" ? "passed" : "taken"}</span>
              {canEdit && <Btn kind="quiet" size={28} disabled={act.pending} onClick={() => act.run(() => removePrerequisite(n.id), undefined, "Removed")}>Remove</Btn>}
            </li>))}</ul>
        ) : !canEdit && <p>None.</p>}
        {canEdit && (
          <div className="grid gap-2">
            <Select aria-label="Course needed first" value={first || ""} onChange={(e) => setFirst(Number(e.target.value))}><option value="">Choose a course</option>{courses.filter((c) => c.id !== course.id && !needs.some((n) => n.needs_course_id === c.id)).map((c) => <option key={c.id} value={c.id}>{c.code} {c.name}</option>)}</Select>
            {first > 0 && <div className="flex gap-2"><Select aria-label="Passed or taken" value={kind} onChange={(e) => setKind(e.target.value as "passed" | "taken")}><option value="passed">Must be passed</option><option value="taken">Must be taken, passed or not</option></Select>
              <Btn disabled={act.pending} onClick={() => act.run(() => addPrerequisite(course.id, first, kind), () => setFirst(0), "Added")}>Add</Btn></div>}
          </div>
        )}
      </section>
      {shared && (
        <section>
          <h3 className="t-h2 mb-1 text-ink-900">Seats for all programmes together</h3>
          <p className="mb-3">Offered in {course.programmes.join(", ")}.</p>
          {canEdit ? (
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); act.run(() => setSharedSeats(course.id, seats), undefined, "Saved"); }}>
              <Input inputMode="numeric" aria-label={`Seats in ${course.name} for all programmes together`} placeholder="No limit" value={seats} onChange={(e) => setSeats(e.target.value)} />
              <Btn type="submit" disabled={act.pending || seats.trim() === seatsNow}>Save</Btn>
            </form>
          ) : <p>{course.shared_seat_limit != null ? `${course.shared_seat_limit} seats in all.` : "Each programme has its own limit."}</p>}
        </section>
      )}
      {mode && (
        <Field label="When a student fails it" htmlFor="c-backlog" hint="Re-registering is turned on under Course registration.">
          <Select id="c-backlog" disabled={!mode.can_change || act.pending} value={mode.backlog_mode} onChange={(e) => act.run(() => setBacklogMode(course.id, e.target.value as BacklogMode), undefined, "Saved")}>{BACKLOG.map((m) => <option key={m.v} value={m.v}>{m.l}</option>)}</Select>
        </Field>
      )}
      <Problem act={act} />
    </>
  );
}

function CourseForm({ act, programmes }: { act: Act; programmes: ProgrammeView[] }) {
  const blank = { semester: "1", code: "", name: "", kind: "core", l: "3", t: "1", p: "0", credits: "4", group: "", seats: "" };
  const [programmeId, setProgrammeId] = useState(programmes[0].id);
  const [c, setC] = useState(blank);
  const p = programmes.find((x) => x.id === programmeId) ?? programmes[0];
  const text = (k: keyof typeof blank, label: string, required?: boolean, placeholder?: string, hint?: string) => (
    <Field label={label} htmlFor={`co-${k}`} hint={hint}><Input id={`co-${k}`} required={required} placeholder={placeholder} inputMode={k === "credits" ? "decimal" : ["l", "t", "p", "seats"].includes(k) ? "numeric" : undefined} value={c[k]} onChange={(e) => setC({ ...c, [k]: e.target.value })} /></Field>
  );
  // The panel stays open: a semester's courses are usually added one after another.
  return (
    <PanelForm act={act} save="Add the course" ready={!!c.code.trim() && !!c.name.trim() && (c.kind === "audit" || !!c.credits.trim())} onSave={() => act.run(() => addCourse({ programmeId: p.id, ...c }), () => setC({ ...blank, semester: c.semester }), `${c.name.trim()} added. Add the next one, or close.`)}>
      <Field label="Programme" htmlFor="co-prog"><Select id="co-prog" required value={p.id} onChange={(e) => { setProgrammeId(Number(e.target.value)); setC({ ...c, semester: "1" }); }}>{programmes.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
      {text("name", "Course name", true)}
      <div className="grid grid-cols-2 items-start gap-x-3 gap-y-5">
        {text("code", "Code", true)}
        <Field label="Semester" htmlFor="co-sem"><Select id="co-sem" required value={c.semester} onChange={(e) => setC({ ...c, semester: e.target.value })}>{upTo(p.semesters).map((s) => <option key={s} value={s}>{s}</option>)}</Select></Field>
        <Field label="Type" htmlFor="co-kind"><Select id="co-kind" required value={c.kind} onChange={(e) => setC({ ...c, kind: e.target.value })}>{Object.entries(KIND).map(([v, l]) => <option key={v} value={v}>{l}</option>)}<option value="audit">Audit, attendance only</option></Select></Field>
        {c.kind !== "audit" && text("credits", "Credits", true)}
      </div>
      <div className="grid grid-cols-3 items-start gap-3">{text("l", "Lecture hours")}{text("t", "Tutorial hours")}{text("p", "Practical hours")}</div>
      <div className="grid grid-cols-2 items-start gap-3">
        {text("group", "Choice group", false, "Elective 1", "Electives with the same name: students take one.")}
        {text("seats", "Seats", false, "No limit")}
      </div>
      {c.kind === "audit" && <p>Students attend it and get no credits, marks or grade. The grade card says Audit.</p>}
    </PanelForm>
  );
}

// ------------------------------------------------------------------ semesters and classes
function Semesters({ act, semesters, canEdit, terms }: { act: Act; semesters: SemesterView[]; canEdit: boolean; terms: number }) {
  return (
    <Records label="Semesters this year" title="Semesters this year" none="No semesters yet. Add the one that runs now." onOpen={() => act.setProblem(null)}
      right={canEdit && <div className="flex flex-wrap gap-2">
        <PanelButton label="Terms in a year" kind="secondary"><TermsForm key={terms} act={act} terms={terms} /></PanelButton>
        <PanelButton label="Add a semester" kind="secondary" icon="plus"><SemesterForm key={terms} act={act} terms={terms} /></PanelButton>
      </div>}
      columns={[{ label: "Semester", width: "30%" }, { label: "Starts" }, { label: "Ends" }, { label: "Runs now", align: "center" }]}
      rows={semesters.map((s) => ({
        id: s.id, name: termName(s.kind), cells: [termName(s.kind).replace(" semester", ""), dmy(s.starts_on), dmy(s.ends_on), s.is_current && <State key="s" kind="ok" word="Runs now" />],
        body: <div className="space-y-7"><Facts facts={[["Starts", dmy(s.starts_on)], ["Ends", dmy(s.ends_on)], ["Runs now", s.is_current ? "Yes" : "No"]]} />{canEdit && !s.is_current && <MakeCurrent act={act} s={s} />}</div>,
      }))} />
  );
}
function MakeCurrent({ act, s }: { act: Act; s: SemesterView }) {
  const [asking, setAsking] = useState(false);
  const name = termInText(s.kind);
  return (
    <>
      <Btn onClick={() => { act.setProblem(null); setAsking(true); }}>Make this the current semester</Btn>
      <ConfirmDialog open={asking} onClose={() => { act.setProblem(null); setAsking(false); }} title={`Make ${name} the current one?`} confirm="Make it current" busy={act.pending} error={act.problem}
        onConfirm={() => act.run(() => setCurrentSemester(s.id), () => setAsking(false), `${name.charAt(0).toUpperCase()}${name.slice(1)} is now the current one`)}>Everyone then sees the courses and attendance of this semester.</ConfirmDialog>
    </>
  );
}
function TermsForm({ act, terms }: { act: Act; terms: number }) {
  const close = useClosePanel();
  const [n, setN] = useState(String(terms));
  return (
    <PanelForm act={act} save="Save" ready={Number(n) !== terms} onSave={() => act.run(() => setTermsPerYear(Number(n)), close, "Terms in a year saved")}>
      <Field label="Terms in a year" htmlFor="terms-n" hint="You can't change this once students register for courses">
        <Select id="terms-n" required value={n} onChange={(e) => setN(e.target.value)}><option value="2">2 semesters, odd and even</option><option value="3">3 trimesters</option><option value="4">4 quarters</option></Select>
      </Field>
    </PanelForm>
  );
}
function SemesterForm({ act, terms }: { act: Act; terms: number }) {
  const close = useClosePanel();
  const [f, setF] = useState({ kind: terms === 2 ? "even" : termKinds(terms)[0], startsOn: "", endsOn: "", closes: "" });
  return (
    <PanelForm act={act} save="Add the semester" ready={!!f.startsOn && !!f.endsOn} onSave={() => act.run(() => addSemester(f.kind, f.startsOn, f.endsOn, f.closes), close, "Semester added")}>
      <Field label="Semester" htmlFor="sem-kind"><Select id="sem-kind" required value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{termKinds(terms).map((v) => <option key={v} value={v}>{termName(v).replace(" semester", "")}</option>)}</Select></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Starts" htmlFor="sem-s"><Input id="sem-s" required type="date" value={f.startsOn} onChange={(e) => setF({ ...f, startsOn: e.target.value })} /></Field>
        <Field label="Ends" htmlFor="sem-e"><Input id="sem-e" required type="date" min={f.startsOn || undefined} value={f.endsOn} onChange={(e) => setF({ ...f, endsOn: e.target.value })} /></Field>
      </div>
      <Field label="Last day to choose courses" htmlFor="sem-c"><Input id="sem-c" type="date" value={f.closes} onChange={(e) => setF({ ...f, closes: e.target.value })} /></Field>
    </PanelForm>
  );
}

function Classes({ act, classes, programmes, canEdit }: { act: Act; classes: ClassYearRow[]; programmes: ProgrammeView[]; canEdit: boolean }) {
  const nameOf = new Map(programmes.map((p) => [p.id, p.name]));
  return (
    <Records art="no-students" label="Programme and year of each class" title="Programme and year of each class" none="No classes yet. Add them under Classes and subjects." onOpen={() => act.setProblem(null)}
      columns={[{ label: "Class", width: "30%" }, { label: "Programme" }, { label: "Year" }]}
      rows={classes.map((c) => ({
        id: c.id, name: c.name, cells: [c.name, c.programme_id ? nameOf.get(c.programme_id) : <State key="p" kind="act" word="Not set" />, c.year_no && `Year ${c.year_no}`],
        body: canEdit ? <ClassForm key={`${c.programme_id}:${c.year_no}`} act={act} c={c} programmes={programmes} /> : <Facts facts={[["Programme", c.programme_id && nameOf.get(c.programme_id)], ["Year", c.year_no]]} />,
      }))} />
  );
}
function ClassForm({ act, c, programmes }: { act: Act; c: ClassYearRow; programmes: ProgrammeView[] }) {
  const [prog, setProg] = useState(c.programme_id ?? 0);
  const [year, setYear] = useState(c.year_no ?? 0);
  const years = programmes.find((p) => p.id === prog)?.years ?? 0;
  return (
    <PanelForm act={act} save="Save" ready={prog !== (c.programme_id ?? 0) || year !== (c.year_no ?? 0)} onSave={() => act.run(() => setClassProgramme(c.id, prog || null, year || null), undefined, `${c.name} saved`)}>
      <Field label="Programme" htmlFor="cy-prog" hint="Fees, results and graduation use this."><Select id="cy-prog" value={prog || ""} onChange={(e) => { setProg(Number(e.target.value)); setYear(0); }}><option value="">No programme</option>{programmes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
      <Field label="Year" htmlFor="cy-year"><Select id="cy-year" disabled={!prog} value={year || ""} onChange={(e) => setYear(Number(e.target.value))}><option value="">Choose a year</option>{upTo(years).map((y) => <option key={y} value={y}>Year {y}</option>)}</Select></Field>
    </PanelForm>
  );
}

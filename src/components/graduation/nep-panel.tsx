"use client";
// NEP options: minors, honours, honours with research, and leaving early with an award. What waits is first; awards already given
// second; the programme's own rules (graduation admins only) third. Nothing applies to a programme until an option is switched on.
import { StudentName } from "@/ui/student-name";
import { useState } from "react";
import { onControl } from "@/components/teacher/go-row";
import tb from "@/components/teacher/teacher.module.css";
import { day, num, NEP_KIND } from "@/components/graduation/bits";
import type { Opt } from "@/components/graduation/staff-graduation";
import { CourseField, Loading, OnOff, PartList, SaveBtn, useDesk, type Act, type Head } from "@/components/graduation/frame";
import { loadNepRules, saveNepSetting, saveExitLevel, removeExitLevel, saveMinor, setMinorCourse, loadNepDesk, decideNep, recordExit, reenter,
  type NepRules, type NepSetting, type NepRequest, type NepAward } from "@/app/dashboard/graduation/nep-actions";
import { Btn, Chip, Empty, Filter, FilterBar, Fld, IconBtn, Input, Note, Select } from "@/ui/parts";
import { Checkbox, Choices, FactsRow, FactsTable, OpenButton, SidePanel } from "@/ui/kit";

type View = "requests" | "awards" | "rules";
type P = { pending: boolean; act: Act; note: React.ReactNode };
const what = (r: NepRequest) => (r.kind === "minor" ? `Minor in ${r.minor ?? "a course"}` : r.kind === "exit" ? `Exit after year ${r.exit_year}` : NEP_KIND[r.kind]);
const waitsFor = (r: NepRequest) => (r.kind === "exit" || r.kind === "reentry" ? "the office" : "the HoD or the office");
const ReqState = ({ r }: { r: NepRequest }) => (r.status === "pending" ? r.can_decide ? <Chip tone="bad">To decide</Chip> : <Chip>{`Waiting for ${waitsFor(r)}`}</Chip> : <Chip tone={r.status === "approved" ? "ok" : "neutral"}>{r.status === "approved" ? "Approved" : r.status === "rejected" ? "Rejected" : "Withdrawn"}</Chip>);

export function NepPanel({ admin, programmes, courses, years, head }: { admin: boolean; programmes: Opt[]; courses: Opt[]; years: Opt[]; head: Head }) {
  const [view, setView] = useState<View>("requests");
  const choice = <div className="mb-4"><Choices label="Show" value={view} onChange={([v]) => setView(v as View)} options={[{ value: "requests", label: "Requests" }, { value: "awards", label: "Exit awards" }, ...(admin ? [{ value: "rules", label: "Options of a programme" }] : [])]} /></div>;
  if (view === "rules" && admin) return <Rules programmes={programmes} courses={courses} head={head} choice={choice} />;
  return <Desk view={view} admin={admin} years={years} head={head} choice={choice} />;
}

// ---------- requests and exit awards ----------
function Desk({ view, admin, years, head, choice }: { view: View; admin: boolean; years: Opt[]; head: Head; choice: React.ReactNode }) {
  const [which, setWhich] = useState<"pending" | "all">("pending");
  const { data, error, msg, setMsg, pending, act, note } = useDesk(() => loadNepDesk(which), which);
  const [panel, setPanel] = useState<"exit" | { req: number } | { award: number } | null>(null);
  const show = (p: typeof panel) => { setMsg(null); setPanel(p); };
  const req = panel && typeof panel === "object" && "req" in panel ? data?.requests.find((r) => r.id === panel.req) : undefined;
  const award = panel && typeof panel === "object" && "award" in panel ? data?.awards.find((a) => a.id === panel.award) : undefined;
  const press = (e: React.MouseEvent, p: typeof panel) => { if (!onControl(e) && !window.getSelection()?.toString()) show(p); };
  return (
    <>
      {head(admin && view === "awards" && <Btn kind="primary" icon="plus" onClick={() => show("exit")}>Record an exit</Btn>)}
      {choice}
      {view === "requests" && <FilterBar><Filter label="Status" value={which} changed={which !== "pending"} onChange={(v) => setWhich(v as typeof which)} options={[{ value: "pending", label: "Waiting" }, { value: "all", label: "All" }]} /></FilterBar>}
      {msg && !req && !award && panel !== "exit" && <div className="mb-4">{note}</div>}
      {error ? <Note ok={false}>{error}</Note> : !data ? <Loading /> : view === "requests" ? !data.requests.length ? <Empty art="no-requests" icon="exams" title={which === "pending" ? "Nothing waiting" : "No requests yet"} /> : (
        <table className={`kc-stick w-full text-left ${tb.table}`}>
          <thead><tr><th>Student</th><th className="max-lg:hidden">Admission no</th><th className="max-lg:hidden">Programme</th><th>Asked for</th><th className="text-center max-lg:hidden">CGPA</th><th className="max-lg:hidden">Asked on</th><th>Status</th><th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
          <tbody>{data.requests.map((r) => <tr key={r.id} data-row="" onClick={(e) => press(e, { req: r.id })}><th scope="row"><StudentName id={r.student_id} name={r.full_name} /></th><td className="whitespace-nowrap max-lg:hidden">{r.admission_no}</td><td className="max-lg:hidden">{r.programme_code}{r.year_no ? `, year ${r.year_no}` : ""}</td><td>{what(r)}</td><td className="text-center tabular-nums max-lg:hidden">{r.gate_cgpa}</td><td className="whitespace-nowrap tabular-nums max-lg:hidden">{day(r.created_at)}</td><td><ReqState r={r} /></td>
            <td className="kc-go"><OpenButton label={`${what(r)}, ${r.full_name}`} open={req?.id === r.id} onClick={() => show({ req: r.id })} /></td></tr>)}</tbody>
        </table>
      ) : !data.awards.length ? <Empty icon="exams" title="No exit awards yet" /> : (
        <table className={`kc-stick w-full text-left ${tb.table}`}>
          <thead><tr><th>Student</th><th className="max-lg:hidden">Admission no</th><th className="max-lg:hidden">Programme</th><th>Award</th><th className="text-center max-lg:hidden">Credits</th><th className="text-center max-lg:hidden">CGPA</th><th className="max-lg:hidden">Given on</th><th className="max-lg:hidden">Coming back</th><th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
          <tbody>{data.awards.map((a) => <tr key={a.id} data-row="" onClick={(e) => press(e, { award: a.id })}><th scope="row"><StudentName id={a.student_id} name={a.full_name} /></th><td className="whitespace-nowrap max-lg:hidden">{a.admission_no}</td><td className="max-lg:hidden">{a.programme_code}</td><td>{a.title}</td><td className="text-center tabular-nums max-lg:hidden">{num(a.credits)}</td><td className="text-center tabular-nums max-lg:hidden">{a.cgpa}</td><td className="whitespace-nowrap tabular-nums max-lg:hidden">{day(a.awarded_on)}</td>
            <td className="whitespace-nowrap max-lg:hidden">{a.reentered_at ? <Chip tone="ok">{`Came back ${day(a.reentered_at)}`}</Chip> : a.reentry_until ? `Until ${day(a.reentry_until)}` : ""}</td><td className="kc-go"><OpenButton label={`${a.title}, ${a.full_name}`} open={award?.id === a.id} onClick={() => show({ award: a.id })} /></td></tr>)}</tbody>
        </table>
      )}
      <SidePanel open={panel === "exit" ? admin : !!req || !!award} onClose={() => setPanel(null)} title={req?.full_name ?? award?.full_name ?? "Record an exit"}>
        {panel === "exit" && <RecordExit pending={pending} act={act} note={note} />}
        {req && <RequestPanel key={req.id} r={req} pending={pending} act={act} note={note} onAwards={admin} />}
        {award && <AwardPanel key={award.id} a={award} admin={admin} years={years} pending={pending} act={act} note={note} />}
      </SidePanel>
    </>
  );
}

function RequestPanel({ r, onAwards, pending, act, note }: P & { r: NepRequest; onAwards: boolean }) {
  const [text, setText] = useState(""), [dues, setDues] = useState(false);
  return (
    <div className="flex flex-col gap-6">
      <FactsTable facts={[["Asked for", what(r)], ["Award", r.kind === "exit" ? r.exit_title : null], ["Admission no", r.admission_no], ["Programme", `${r.programme_code ?? ""}${r.year_no ? `, year ${r.year_no}` : ""}`], ["CGPA", r.gate_cgpa], ["Student's note", r.note], ["Asked on", day(r.created_at)], ["Status", <ReqState key="s" r={r} />], ["Our note", r.decision_note]]} />
      {r.status === "pending" && r.kind === "reentry" && <p>{onAwards ? "Re-admit the student from Exit awards." : "The office re-admits the student."}</p>}
      {r.status === "pending" && r.kind !== "reentry" && r.can_decide && <>
        <Fld label="Note" htmlFor="nr-n" hint="Needed to reject"><Input id="nr-n" value={text} onChange={(e) => setText(e.target.value)} /></Fld>
        {r.kind === "exit" && <Checkbox label="Approve even with open dues" help="Only the head can" checked={dues} onChange={(e) => setDues(e.target.checked)} />}
        <div className="flex gap-2"><Btn kind="primary" disabled={pending} onClick={() => act(() => decideNep(r.id, true, text, dues))}>Approve</Btn><Btn disabled={pending || !text.trim()} onClick={() => act(() => decideNep(r.id, false, text, false))}>Reject</Btn></div>
      </>}
      {note}
    </div>
  );
}

function AwardPanel({ a, admin, years, pending, act, note }: P & { a: NepAward; admin: boolean; years: Opt[] }) {
  const [secs, setSecs] = useState<{ id: number; label: string }[] | null>(null), [open, setOpen] = useState(false);
  const [sec, setSec] = useState(0), [yr, setYr] = useState(0), [text, setText] = useState("");
  const start = async () => { setOpen(true); const r = await loadNepRules(a.programme_id); const s = r.ok ? r.sections.filter((x) => x.year_no === a.year_no + 1) : []; setSecs(s); setSec(s[0]?.id ?? 0); };
  return (
    <div className="flex flex-col gap-6">
      <FactsTable facts={[["Award", a.title], ["After year", a.year_no], ["Admission no", a.admission_no], ["Programme", a.programme_code], ["Credits", num(a.credits)], ["CGPA", a.cgpa], ["Given on", day(a.awarded_on)], ["May come back until", !a.reentered_at && a.reentry_until ? day(a.reentry_until) : null], ["Came back on", a.reentered_at && day(a.reentered_at)]]} />
      {admin && !a.reentered_at && !open && <Btn kind="primary" className="self-start" disabled={pending} onClick={start}>Re-admit</Btn>}
      {open && !a.reentered_at && <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); act(() => reenter(a.id, sec, yr, text), () => setOpen(false)); }}>
        <Fld label={`Section in year ${a.year_no + 1}`} htmlFor="ra-s"><Select id="ra-s" required value={sec} onChange={(e) => setSec(Number(e.target.value))}>{!secs ? <option value={0}>Loading</option> : !secs.length ? <option value={0}>{`No section in year ${a.year_no + 1}`}</option> : secs.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Fld>
        <Fld label="Comes back in" htmlFor="ra-y"><Select id="ra-y" required value={yr} onChange={(e) => setYr(Number(e.target.value))}><option value={0}>Choose a year</option>{years.map((y) => <option key={y.id} value={y.id}>{y.label}</option>)}</Select></Fld>
        <Fld label="Note" htmlFor="ra-n"><Input id="ra-n" value={text} onChange={(e) => setText(e.target.value)} /></Fld>
        <div className="flex gap-2"><SaveBtn pending={pending} disabled={!sec || !yr}>Re-admit</SaveBtn><Btn onClick={() => setOpen(false)}>Cancel</Btn></div>
      </form>}
      {note}
    </div>
  );
}

// For a student who did not apply here.
function RecordExit({ pending, act, note }: P) {
  const [f, setF] = useState({ admissionNo: "", year: 1, note: "", confirmDues: false });
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); act(() => recordExit(f), () => setF({ ...f, admissionNo: "", note: "" })); }}>
      <Fld label="Admission number" htmlFor="rx-a"><Input id="rx-a" required autoComplete="off" value={f.admissionNo} onChange={(e) => setF({ ...f, admissionNo: e.target.value })} /></Fld>
      <Fld label="Leaves after year"><Choices label="Leaves after year" value={String(f.year)} onChange={([v]) => setF({ ...f, year: Number(v) })} options={["1", "2", "3", "4"].map((y) => ({ value: y, label: y }))} /></Fld>
      <Fld label="Note" htmlFor="rx-n"><Input id="rx-n" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Fld>
      <Checkbox label="Even with open dues" help="Only the head can" checked={f.confirmDues} onChange={(e) => setF({ ...f, confirmDues: e.target.checked })} />
      <SaveBtn pending={pending} disabled={!f.admissionNo.trim()}>Record exit</SaveBtn>
      {note}
    </form>
  );
}

// ---------- a programme's options (graduation admins) ----------
function Rules({ programmes, courses, head, choice }: { programmes: Opt[]; courses: Opt[]; head: Head; choice: React.ReactNode }) {
  const [prog, setProg] = useState<number>(programmes[0]?.id ?? 0);
  const { data, error, msg, setMsg, pending, act, note } = useDesk(() => loadNepRules(prog), prog);
  const [panel, setPanel] = useState<"options" | "level" | "newMinor" | number | null>(null);
  const show = (p: typeof panel) => { setMsg(null); setPanel(p); };
  const close = () => setPanel(null);
  if (!programmes.length) return <>{head()}{choice}<Empty title="No programmes yet. Add them in Settings, Programmes and courses." /></>;
  const s = data?.setting, minor = typeof panel === "number" ? data?.minors.find((m) => m.id === panel) : undefined;
  const dept = (id: number | null) => data?.departments.find((d) => d.id === id)?.name ?? "";
  return (
    <>
      {head(data && <Btn kind="primary" onClick={() => show("options")}>Change options</Btn>)}
      {choice}
      <FilterBar><Filter label="Programme" value={String(prog)} changed={prog !== programmes[0].id} onChange={(v) => { setProg(Number(v)); show(null); }} options={programmes.map((p) => ({ value: String(p.id), label: p.label }))} /></FilterBar>
      {error ? <Note ok={false}>{error}</Note> : !data || !s ? <Loading /> : <>
        <FactsRow facts={[["Minor", s.minor_on ? `${s.minor_credits} credits` : "Off"], ["Honours", s.honours_on ? s.honours_min_cgpa != null ? `CGPA ${s.honours_min_cgpa} or more` : "By application" : "Off"], ["Honours with research", s.research_on ? `CGPA ${s.research_min_cgpa} or more` : "Off"], ["Exits with an award", s.exits_on ? `Back within ${s.reentry_years} years` : "Off"]]} />
        {msg && !panel && <div className="mt-4">{note}</div>}
        {s.exits_on && <PartList title="Exits with an award" button={<Btn icon="plus" onClick={() => show("level")}>Add award</Btn>} columns={["After", "Award", "Credits needed", "Exit course"]} pending={pending} empty="No awards set yet."
          rows={data.levels.map((l) => ({ key: l.id, name: `Year ${l.year_no}`, cells: [l.title, num(l.min_credits), l.exit_course_id ? courses.find((c) => c.id === l.exit_course_id)?.label : ""], remove: () => act(() => removeExitLevel(l.id)) }))} />}
        <section className="mt-9">
          <div className="mb-3 flex min-h-[34px] flex-wrap items-center gap-2"><h2 className="mr-auto text-[15.5px] font-semibold leading-[22px]">Minors, for all programmes</h2><Btn icon="plus" onClick={() => show("newMinor")}>Add minor</Btn></div>
          {!data.minors.length ? <p>No minors yet.</p> : (
            <table className={`w-full text-left ${tb.table}`}><thead><tr><th>Minor</th><th className="max-lg:hidden">Offered by</th><th className="text-center max-lg:hidden">Courses</th><th>Status</th><th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
              <tbody>{data.minors.map((m) => <tr key={m.id} data-row="" onClick={(e) => { if (!onControl(e) && !window.getSelection()?.toString()) show(m.id); }}><th scope="row">{m.name}</th><td className="max-lg:hidden">{dept(m.department_id)}</td><td className="text-center tabular-nums max-lg:hidden">{m.courses.length}</td><td><MinorState m={m} /></td><td className="kc-go"><OpenButton label={m.name} open={panel === m.id} onClick={() => show(m.id)} /></td></tr>)}</tbody></table>
          )}
        </section>
      </>}
      <SidePanel open={!!data && (typeof panel === "number" ? !!minor : !!panel)} onClose={close} title={panel === "options" ? "Options" : panel === "level" ? "Add an award" : panel === "newMinor" ? "Add a minor" : minor?.name ?? ""}>
        {panel === "options" && s && <Options key={prog} s={s} pending={pending} note={note} onSave={(x) => act(() => saveNepSetting(prog, x))} />}
        {panel === "level" && <LevelForm courses={courses} pending={pending} note={note} onAdd={(x) => act(() => saveExitLevel(prog, x), close)} />}
        {panel === "newMinor" && data && <MinorForm departments={data.departments} pending={pending} note={note} onAdd={(x) => act(() => saveMinor(x), close)} />}
        {minor && <MinorPanel key={minor.id} m={minor} dept={dept(minor.department_id)} courses={courses} pending={pending} act={act} note={note} />}
      </SidePanel>
    </>
  );
}
const MinorState = ({ m }: { m: NepRules["minors"][number] }) => (!m.active ? <Chip>Not offered</Chip> : m.courses.length ? <Chip tone="ok">Offered</Chip> : <Chip tone="bad">Needs courses</Chip>);

function Options({ s, pending, note, onSave }: { s: NepSetting; pending: boolean; note: React.ReactNode; onSave: (x: Partial<NepSetting>) => void }) {
  const [v, setV] = useState({ minor_on: s.minor_on, honours_on: s.honours_on, research_on: s.research_on, exits_on: s.exits_on });
  const [t, setT] = useState({ minor_credits: String(s.minor_credits), minor_from_semester: String(s.minor_from_semester), honours_min_cgpa: s.honours_min_cgpa == null ? "" : String(s.honours_min_cgpa),
    research_min_cgpa: String(s.research_min_cgpa), research_credits: String(s.research_credits), gate_semester: String(s.gate_semester), reentry_years: String(s.reentry_years), research_title: s.research_title ?? "" });
  const n = Number;
  const bad = [t.minor_credits, t.minor_from_semester, t.research_min_cgpa, t.research_credits, t.gate_semester, t.reentry_years].some((x) => x.trim() === "" || !Number.isFinite(n(x))) || (t.honours_min_cgpa.trim() !== "" && !Number.isFinite(n(t.honours_min_cgpa)));
  const box = (k: keyof typeof t, label: string, need = true) => <Fld label={label} htmlFor={`no-${k}`}><Input id={`no-${k}`} required={need} inputMode="decimal" className="w-28!" value={t[k]} onChange={(e) => setT({ ...t, [k]: e.target.value })} /></Fld>;
  const save = () => onSave({ ...v, minor_credits: n(t.minor_credits), minor_from_semester: n(t.minor_from_semester), honours_min_cgpa: t.honours_min_cgpa.trim() === "" ? null : n(t.honours_min_cgpa),
    research_min_cgpa: n(t.research_min_cgpa), research_credits: n(t.research_credits), gate_semester: n(t.gate_semester), reentry_years: n(t.reentry_years), research_title: t.research_title.trim() || null });
  return (
    <form className="flex flex-col gap-7" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div className="flex flex-col gap-4"><OnOff label="Minor" on={v.minor_on} onChange={(x) => setV({ ...v, minor_on: x })} />{v.minor_on && <>{box("minor_credits", "Credits needed")}{box("minor_from_semester", "Chosen from semester")}</>}</div>
      <div className="flex flex-col gap-4"><OnOff label="Honours by application" on={v.honours_on} onChange={(x) => setV({ ...v, honours_on: x })} />{v.honours_on && <>{box("honours_min_cgpa", "CGPA at least", false)}<p>Students need an approved application for the final award. Without it, they can only take an exit award.</p></>}</div>
      <div className="flex flex-col gap-4"><OnOff label="Honours with research" on={v.research_on} onChange={(x) => setV({ ...v, research_on: x })} />{v.research_on && <>
        <Fld label="Degree title with research" htmlFor="no-title"><Input id="no-title" placeholder="B.Sc. (Honours with Research) Physics" value={t.research_title} onChange={(e) => setT({ ...t, research_title: e.target.value })} /></Fld>{box("research_min_cgpa", "CGPA at least")}{box("research_credits", "Project credits needed")}</>}</div>
      {(v.honours_on || v.research_on) && box("gate_semester", "CGPA is checked after semester")}
      <div className="flex flex-col gap-4"><OnOff label="Exits with an award" on={v.exits_on} onChange={(x) => setV({ ...v, exits_on: x })} />{v.exits_on && box("reentry_years", "May come back within, years")}</div>
      <SaveBtn pending={pending} disabled={bad}>Save options</SaveBtn>
      {note}
    </form>
  );
}

function LevelForm({ courses, pending, note, onAdd }: { courses: Opt[]; pending: boolean; note: React.ReactNode; onAdd: (x: { year: number; title: string; minCredits: string; courseId: number | null }) => void }) {
  const [f, setF] = useState({ year: 1, title: "", minCredits: "" }), [course, setCourse] = useState(0);
  const usual = ["", "certificate", "diploma", "degree", "degree"][f.year];
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); onAdd({ ...f, courseId: course || null }); }}>
      <Fld label="After year"><Choices label="After year" value={String(f.year)} onChange={([v]) => setF({ ...f, year: Number(v) })} options={["1", "2", "3", "4"].map((y) => ({ value: y, label: y }))} /></Fld>
      <Fld label="Award" htmlFor="lv-t"><Input id="lv-t" required placeholder={`UG ${usual} in Physics`} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Fld>
      <Fld label="Credits needed" htmlFor="lv-c"><Input id="lv-c" required inputMode="decimal" className="w-28!" value={f.minCredits} onChange={(e) => setF({ ...f, minCredits: e.target.value })} /></Fld>
      <CourseField label="Exit course" courses={courses} onChange={setCourse} hint="If one must be passed, often a vocational course or an internship" />
      <SaveBtn pending={pending} disabled={!f.title.trim() || !f.minCredits.trim()}>Add award</SaveBtn>
      {note}
    </form>
  );
}

function MinorForm({ departments, pending, note, onAdd }: { departments: { id: number; name: string }[]; pending: boolean; note: React.ReactNode; onAdd: (x: { id: null; name: string; departmentId: number | null; active: boolean }) => void }) {
  const [name, setName] = useState(""), [dept, setDept] = useState(0);
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); onAdd({ id: null, name, departmentId: dept || null, active: true }); }}>
      <Fld label="Name" htmlFor="mn-n"><Input id="mn-n" required placeholder="Economics" value={name} onChange={(e) => setName(e.target.value)} /></Fld>
      <Fld label="Offered by" htmlFor="mn-d" hint="Its own students can't take it"><Select id="mn-d" value={dept} onChange={(e) => setDept(Number(e.target.value))}><option value={0}>No department</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Fld>
      <SaveBtn pending={pending} disabled={!name.trim()}>Add minor</SaveBtn>
      {note}
    </form>
  );
}

function MinorPanel({ m, dept, courses, pending, act, note }: P & { m: NepRules["minors"][number]; dept: string; courses: Opt[] }) {
  const [course, setCourse] = useState(0), [round, setRound] = useState(0);
  return (
    <div className="flex flex-col gap-7">
      <FactsTable facts={[["Offered by", dept], ["Status", <MinorState key="s" m={m} />]]} />
      <section>
        <h3 className="mb-3 text-[15.5px] font-semibold">Courses</h3>
        {m.courses.length > 0 && <table className="kc-table mb-4 w-full"><tbody>{m.courses.map((c) => <tr key={c.course_id}><th scope="row" className="w-28">{c.code}</th><td>{c.name}</td><td className="kc-go"><IconBtn icon="trash" label={`Remove ${c.code}`} disabled={pending} onClick={() => act(() => setMinorCourse(m.id, c.course_id, false))} /></td></tr>)}</tbody></table>}
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (course) act(() => setMinorCourse(m.id, course, true), () => { setCourse(0); setRound(round + 1); }); }}>
          <CourseField key={round} label="Add a course" courses={courses} onChange={setCourse} />
          <SaveBtn pending={pending} disabled={!course}>Add course</SaveBtn>
        </form>
      </section>
      <Btn className="self-start" disabled={pending} onClick={() => act(() => saveMinor({ id: m.id, name: m.name, departmentId: m.department_id, active: !m.active }))}>{m.active ? "Stop offering" : "Offer again"}</Btn>
      {note}
    </div>
  );
}

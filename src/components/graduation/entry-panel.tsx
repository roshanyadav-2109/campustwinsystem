"use client";
// Students who joined a programme late: from a diploma (lateral entry) or by transfer. Who they are comes first, then the credits
// they bring and how the programme counts them. Their earlier semesters count in the degree audit and in promotion.
import { useState } from "react";
import { num } from "@/components/graduation/bits";
import type { Opt } from "@/components/graduation/staff-graduation";
import { CourseField, Loading, OnOff, PartList, SaveBtn, useDesk, type Head } from "@/components/graduation/frame";
import { loadEntries, saveEntries, saveLateralRule, removeLateralRule, setBridgeCourse, saveBridgeSetting, addTransfer, removeTransfer, type BridgeSetting } from "@/app/dashboard/graduation/actions";
import { Face, Btn, Empty, Filter, FilterBar, Fld, Input, Note, Select, Textarea } from "@/ui/parts";
import { SidePanel } from "@/ui/kit";

type Panel = "students" | "transfer" | "credits" | "bridge" | "bridgeRules" | null;
const TITLE: Record<string, string> = { students: "Add late joiners", transfer: "Add credits brought", credits: "Credits for lateral entry", bridge: "Add a bridge course", bridgeRules: "How bridge courses count" };

export function EntryPanel({ programmes, courses, head }: { programmes: Opt[]; courses: Opt[]; head: Head }) {
  const [prog, setProg] = useState<number>(programmes[0]?.id ?? 0);
  const { data, error, msg, setMsg, pending, act, note } = useDesk(() => loadEntries(prog), prog);
  const [panel, setPanel] = useState<Panel>(null);
  const show = (p: Panel) => { setMsg(null); setPanel(p); };
  const close = () => setPanel(null);
  if (!programmes.length) return <>{head()}<Empty title="No programmes yet" line="Add them in Settings, Programmes and courses." /></>;
  const auto = (sem: number) => num(data?.auto[sem] ?? 0);
  return (
    <>
      {head(data && <Btn kind="primary" icon="plus" onClick={() => show("students")}>Add late joiners</Btn>)}
      <FilterBar><Filter label="Programme" value={String(prog)} changed={prog !== programmes[0].id} onChange={(v) => { setProg(Number(v)); show(null); }} options={programmes.map((p) => ({ value: String(p.id), label: p.label }))} /></FilterBar>
      {error ? <Note ok={false}>{error}</Note> : !data ? <Loading /> : <>
        {msg && !panel && <div className="mt-4">{note}</div>}
        <PartList title="Students who joined late" columns={["Student", "Admission no", "Joined by", "In semester", "From"]} pending={pending} empty="Nobody joined this programme late." removeWord="Make regular" question={(n) => `Make ${n} a regular student?`}
          rows={data.entries.map((e) => ({ key: e.student_id, name: e.student?.full_name ?? "Student", face: <Face name={e.student?.full_name ?? "Student"} photo={e.student?.photo_path} gender={e.student?.gender} size={28} />, cells: [e.student?.admission_no, e.kind === "lateral" ? "Lateral entry" : "Transfer", e.entry_semester, e.came_from], remove: e.student ? () => act(() => saveEntries(`${e.student?.admission_no}, regular`)) : undefined }))} />
        <PartList title="Credits brought by transfer students" button={<Btn icon="plus" onClick={() => show("transfer")}>Add credits</Btn>} columns={["Student", "Course passed elsewhere", "Credits", "Grade", "Counts as", "From"]} pending={pending} empty="None"
          rows={data.transfers.map((t) => ({ key: t.id, name: t.student?.full_name ?? "Student", face: <Face name={t.student?.full_name ?? "Student"} photo={t.student?.photo_path} gender={t.student?.gender} size={28} />, cells: [t.title, num(t.credits), t.grade, t.course?.code ?? "Total only", t.from_institution], remove: () => act(() => removeTransfer(t.id)) }))} />
        <PartList title="Credits counted for lateral entry" button={<Btn icon="plus" onClick={() => show("credits")}>Set credits</Btn>} columns={["Joining in", "Credits counted"]} pending={pending} empty={`Automatic: every course of the semesters before they joined. Joining in semester 3 counts ${auto(3)} credits.`}
          rows={data.rules.map((r) => ({ key: r.id, name: `Semester ${r.entry_semester}`, cells: [r.exempt_credits == null ? `${auto(r.entry_semester)}, automatic` : num(r.exempt_credits)], remove: () => act(() => removeLateralRule(r.id)) }))} />
        <PartList title="Bridge courses" button={<><Btn onClick={() => show("bridgeRules")}>How they count</Btn><Btn icon="plus" onClick={() => show("bridge")}>Add course</Btn></>} columns={["Course", "Name"]} pending={pending} empty="None. Lateral entrants must pass the courses listed here."
          rows={data.bridges.map((b) => ({ key: b.id, name: b.code, cells: [b.name], remove: () => act(() => setBridgeCourse(prog, b.course_id, false)) }))} />
      </>}
      <SidePanel open={!!panel && !!data} onClose={close} title={panel ? TITLE[panel] : ""}>
        {panel === "students" && <StudentsForm pending={pending} note={note} onSave={(t, done) => act(() => saveEntries(t), done)} />}
        {panel === "transfer" && <TransferForm courses={courses} pending={pending} note={note} onAdd={(x, done) => act(() => addTransfer(x), done)} />}
        {panel === "credits" && <CreditsForm pending={pending} note={note} onAdd={(sem, c) => act(() => saveLateralRule(prog, sem, c), close)} />}
        {panel === "bridge" && <BridgeForm courses={courses} pending={pending} note={note} onAdd={(id) => act(() => setBridgeCourse(prog, id, true), close)} />}
        {panel === "bridgeRules" && data && <BridgeRules s={data.bridgeSetting} categories={data.categories} pending={pending} note={note} onSave={(x) => act(() => saveBridgeSetting(prog, x))} />}
      </SidePanel>
    </>
  );
}
type P = { pending: boolean; note: React.ReactNode };

function StudentsForm({ pending, note, onSave }: P & { onSave: (text: string, done: () => void) => void }) {
  const [text, setText] = useState("");
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); onSave(text, () => setText("")); }}>
      <Fld label="One student on each line" htmlFor="ep-t" hint="You can paste from a spreadsheet"><Textarea id="ep-t" required rows={7} value={text} onChange={(e) => setText(e.target.value)} placeholder={"BT24L001, lateral, 3, Govt Polytechnic\nBT24T002, transfer, 3, ABC College"} /></Fld>
      <SaveBtn pending={pending} disabled={!text.trim()}>Save</SaveBtn>
      {note}
      <table className="kc-table w-full"><thead><tr><th>In this order</th><th>Write</th></tr></thead><tbody><tr><th scope="row">1</th><td>Admission number</td></tr><tr><th scope="row">2</th><td>lateral or transfer, or regular to undo</td></tr><tr><th scope="row">3</th><td>Semester they joined</td></tr><tr><th scope="row">4</th><td>Where they came from</td></tr></tbody></table>
    </form>
  );
}

function TransferForm({ courses, pending, note, onAdd }: P & { courses: Opt[]; onAdd: (x: { admissionNo: string; title: string; credits: string; courseId: number | null; grade: string; from: string }, done: () => void) => void }) {
  const [f, setF] = useState({ admissionNo: "", title: "", credits: "", grade: "", from: "" });
  const [course, setCourse] = useState(0), [round, setRound] = useState(0);
  const box = (k: keyof typeof f, label: string, req?: boolean, more?: { inputMode?: "decimal"; className?: string }) => <Fld label={label} htmlFor={`tc-${k}`}><Input id={`tc-${k}`} required={req} {...more} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Fld>;
  // the student and the college stay for the next course
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); onAdd({ ...f, courseId: course || null }, () => { setF({ ...f, title: "", credits: "", grade: "" }); setCourse(0); setRound(round + 1); }); }}>
      {box("admissionNo", "Admission number", true)}{box("from", "College or university they came from")}{box("title", "Course passed there", true)}
      <div className="grid grid-cols-2 gap-3">{box("credits", "Credits", true, { inputMode: "decimal" })}{box("grade", "Grade")}</div>
      <CourseField key={round} label="Counts as our course" courses={courses} onChange={setCourse} hint="It then counts as passed. Leave empty to add to the total only." />
      <SaveBtn pending={pending} disabled={!f.admissionNo.trim() || !f.title.trim() || !f.credits.trim()}>Add credits</SaveBtn>
      {note}
    </form>
  );
}

function CreditsForm({ pending, note, onAdd }: P & { onAdd: (sem: number, credits: string) => void }) {
  const [sem, setSem] = useState("3"), [credits, setCredits] = useState("");
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); onAdd(Number(sem), credits); }}>
      <Fld label="Joining in semester" htmlFor="lc-s"><Input id="lc-s" required inputMode="numeric" className="w-28!" value={sem} onChange={(e) => setSem(e.target.value)} /></Fld>
      <Fld label="Credits counted" htmlFor="lc-c" hint="Leave empty to count them automatically"><Input id="lc-c" inputMode="decimal" className="w-28!" value={credits} onChange={(e) => setCredits(e.target.value)} /></Fld>
      <SaveBtn pending={pending} disabled={!(Number(sem) >= 2)}>Save</SaveBtn>
      {note}
    </form>
  );
}
function BridgeForm({ courses, pending, note, onAdd }: P & { courses: Opt[]; onAdd: (id: number) => void }) {
  const [id, setId] = useState(0);
  return <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); if (id) onAdd(id); }}><CourseField label="Course" courses={courses} onChange={setId} /><SaveBtn pending={pending} disabled={!id}>Add course</SaveBtn>{note}</form>;
}
function BridgeRules({ s, categories, pending, note, onSave }: P & { s: BridgeSetting; categories: { id: number; name: string }[]; onSave: (x: BridgeSetting) => void }) {
  return (
    <div className="flex flex-col gap-5">
      <OnOff label="Count in the degree's credits" on={s.in_credits} disabled={pending} onChange={(v) => onSave({ ...s, in_credits: v })} />
      <OnOff label="Count in CGPA" on={s.in_cgpa} disabled={pending} onChange={(v) => onSave({ ...s, in_cgpa: v })} />
      <OnOff label="Count in the semester's SGPA" on={s.in_sgpa} disabled={pending} onChange={(v) => onSave({ ...s, in_sgpa: v })} />
      <Fld label="Credit category they fill" htmlFor="br-c" hint={categories.length ? undefined : "Add categories in Rules first"}><Select id="br-c" disabled={pending} value={s.fill_category_id ?? 0} onChange={(e) => onSave({ ...s, fill_category_id: Number(e.target.value) || null })}><option value={0}>None</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Fld>
      {note}
    </div>
  );
}

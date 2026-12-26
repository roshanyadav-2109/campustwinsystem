"use client";
// One student's medical record as the school nurse keeps it: the facts that matter in an emergency on top, then one part of the
// record at a time as tables, each with its own "Add" at the side. A parent (family) reads the same record and can only add documents.
// The database released everything shown.
import { useState, useTransition } from "react";
import { showPhone } from "@/lib/phone";
import { useRouter } from "next/navigation";
import type { MedicalRecord } from "@/lib/data/medical";
import { addCheckup, addCondition, addDocument, addNote, addVaccination, documentLink, setConditionActive, setFitness, signMedicalUpload } from "@/app/dashboard/health-room/actions";
import { EmergencyCardButton } from "@/components/medical/emergency-card";
import { FactBlocks, Facts, PanelButton, Records } from "@/components/student/record-list";
import { Btn, Fld, Input, Note, PageHead, Select, Textarea } from "@/ui/parts";
import { Checkbox, Choices, Icon, Sign, StateButton } from "@/ui/kit";

const KINDS: [string, string][] = [["asthma", "Asthma"], ["diabetes", "Diabetes"], ["epilepsy", "Epilepsy or seizures"], ["heart", "Heart condition"], ["allergy", "Allergy"], ["other", "Other"]];
const kindOf = (k: string) => KINDS.find((x) => x[0] === k)?.[1] ?? k;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (iso: string | null) => { if (!iso) return ""; const [y, m, d] = iso.slice(0, 10).split("-"); return `${Number(d)} ${MON[Number(m) - 1]} ${y}`; };
type Ev = React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>;

function useAct() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, done: string, after?: () => void) => start(async () => {
    const r = await fn();
    setMsg(r.ok ? { ok: true, text: done } : { ok: false, text: r.error ?? "Not saved. Try again." });
    if (r.ok) { after?.(); router.refresh(); }
  });
  return { pending, run, say: msg && <Note ok={msg.ok}>{msg.text}</Note> };
}
/** The state of one form: its fields, putting them back, and a field's change. */
function useForm<T extends Record<string, string>>(empty: T) {
  const [f, setF] = useState(empty);
  return { f, reset: () => setF(empty), set: (k: keyof T) => (e: Ev) => setF((x) => ({ ...x, [k]: e.target.value })) };
}
const Form = ({ children, onSave, pending, say, label = "Save" }: { children: React.ReactNode; onSave: () => void; pending: boolean; say: React.ReactNode; label?: string }) => (
  <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); onSave(); }}>{children}<StateButton type="submit" state={pending ? "working" : "ready"} ready={label} working="Saving" done="Saved" />{say}</form>
);
const Two = ({ children }: { children: React.ReactNode }) => <div className="grid grid-cols-2 gap-3">{children}</div>;
const Add = ({ label, children }: { label: string; children: React.ReactNode }) => <PanelButton kind="secondary" size={28} label={label}>{children}</PanelButton>;

const PARTS = [["care", "Conditions"], ["checks", "Vaccines and checkups"], ["papers", "Notes and documents"], ["visits", "Visits and medicines"]] as const;

export function MedicalDesk({ record, family }: { record: MedicalRecord; family?: { /** the parent's children, to change over */ kids: React.ReactNode } }) {
  const edit = !family;
  const [part, setPart] = useState<string>("care");
  const s = record.student, fit = record.fitness;
  return (
    <div>
      {family ? <><PageHead title="Health record"><EmergencyCardButton studentId={s.id} size="md" /><PanelButton label="Add a document" icon="new"><AddFile sid={s.id} /></PanelButton></PageHead>{family.kids}</>
        : <PageHead title={s.name} back={{ href: "/dashboard/health-room", label: "Health room" }}><EmergencyCardButton studentId={s.id} size="md" /></PageHead>}
      <FactBlocks facts={[[family ? "Child" : "Class", family ? [s.name, s.class].filter(Boolean).join(", ") : s.class], ["Blood group", s.blood_group || "Not recorded"], ["Allergies", s.allergies ? <span key="a" className="kc-word"><Icon name="warning-circle" size={18} />{s.allergies}</span> : "None recorded"],
        ["In an emergency", [s.emergency_name, showPhone(s.emergency_phone)].filter(Boolean).join(", ") || "No contact yet"]]} />
      {s.medical_notes && <p className="kc-warn mb-5"><Icon name="warning-circle" size={18} />{s.medical_notes}</p>}
      <div className="mb-6"><Choices label="Part of the record" value={part} onChange={([v]) => setPart(v)} options={PARTS.map(([value, label]) => ({ value, label }))} /></div>
      <div className="space-y-9">
        {part === "care" && <><Conditions sid={s.id} rows={record.conditions} edit={edit} /><Sports sid={s.id} fitness={fit} edit={edit} /></>}
        {part === "checks" && <><Vaccines sid={s.id} rows={record.vaccinations} edit={edit} /><Checkups sid={s.id} rows={record.checkups} edit={edit} /></>}
        {part === "papers" && <><Notes sid={s.id} rows={record.notes} edit={edit} /><Documents sid={s.id} rows={record.documents} edit={edit} /></>}
        {part === "visits" && (
          <>
            <Records art="no-health-visits" label="Health room visits" title="Health room visits" none="No visits." columns={[{ label: "Day", width: "16%" }, { label: "What was wrong" }, { label: "What was done", width: "32%" }, { label: "Went", width: "16%" }]}
              rows={record.visits.map((v, i) => ({ id: i, name: v.complaint, cells: [day(v.visited_at), v.complaint, v.action_taken ?? "", v.sent_home ? "Home" : "Back to class"], body: <Facts facts={[["Day", day(v.visited_at)], ["What was done", v.action_taken], ["Went", v.sent_home ? "Home" : "Back to class"]]} /> }))} />
            <Records label="Medicines at school" title="Medicines at school" none="No medicines." columns={[{ label: "Medicine" }, { label: "Dose", width: "14%" }, { label: "Times", width: "16%" }, { label: "From", width: "14%" }, { label: "Until", width: "14%" }, { label: "Status", width: "13%" }]}
              rows={record.medicines.map((m) => { const at = m.times.map((t) => t.slice(0, 5)).join(", "), st = m.status === "active" ? "Being given" : "Stopped"; return { id: m.id, name: m.medicine, cells: [m.medicine, m.dose, at, day(m.from), day(m.to), st], body: <Facts facts={[["Status", st], ["Dose", m.dose], ["Times", at], ["From", day(m.from)], ["Until", day(m.to)], ["Doctor", m.doctor]]} /> }; })} />
          </>
        )}
      </div>
    </div>
  );
}

function Conditions({ sid, rows, edit }: { sid: number; rows: MedicalRecord["conditions"]; edit: boolean }) {
  return (
    <Records label="Conditions and care plans" title="Conditions and care plans" none="No conditions recorded." right={edit && <Add label="Add a condition"><AddCondition sid={sid} /></Add>}
      columns={[{ label: "Condition", width: "22%" }, { label: "Kind", width: "16%", wide: true }, { label: "In an emergency" }, { label: "Care plan", width: "26%", wide: true }, { label: "Now", width: "13%" }]}
      rows={rows.map((c) => ({ id: c.id, name: c.name, cells: [c.name, kindOf(c.kind), c.emergency_instruction ?? "", c.care_plan ?? "", c.active ? "Current" : "Past"],
        body: <Facts facts={[["Kind", kindOf(c.kind)], ["In an emergency", c.emergency_instruction], ["Care plan", c.care_plan], ["Now", c.active ? "Current" : "Past"]]} />, foot: edit ? <Current sid={sid} c={c} /> : undefined }))} />
  );
}
function Current({ sid, c }: { sid: number; c: MedicalRecord["conditions"][number] }) {
  const { pending, run, say } = useAct();
  return <><Btn disabled={pending} onClick={() => run(() => setConditionActive(c.id, sid, !c.active), c.active ? "Marked as past" : "Marked as current")}>{c.active ? "No longer current" : "Current again"}</Btn>{say}</>;
}
function AddCondition({ sid }: { sid: number }) {
  const { pending, run, say } = useAct();
  const { f, set, reset } = useForm({ kind: "asthma", name: "", carePlan: "", instruction: "" });
  return (
    <Form pending={pending} say={say} onSave={() => run(() => addCondition({ studentId: sid, ...f }), "Condition added", reset)}>
      <Fld label="Kind" htmlFor="co-kind"><Select id="co-kind" value={f.kind} onChange={set("kind")}>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Fld>
      <Fld label="Name" htmlFor="co-name"><Input id="co-name" required minLength={2} placeholder="Peanut allergy" value={f.name} onChange={set("name")} /></Fld>
      <Fld label="In an emergency" htmlFor="co-do"><Input id="co-do" placeholder="Two puffs of the inhaler, call the nurse" value={f.instruction} onChange={set("instruction")} /></Fld>
      <Fld label="Care plan for every day" htmlFor="co-plan"><Textarea id="co-plan" rows={3} value={f.carePlan} onChange={set("carePlan")} /></Fld>
    </Form>
  );
}

function Sports({ sid, fitness, edit }: { sid: number; fitness: MedicalRecord["fitness"]; edit: boolean }) {
  return (
    <section>
      <h2 className="t-h2 mb-3 text-ink-900">Sports</h2>
      <div className="flex flex-wrap items-center gap-4">
        <p className="kc-word">{fitness && <Sign kind={fitness.fit ? "ok" : "no"} size={18} />}{fitness ? `${fitness.fit ? "Fit for sports" : "Not fit for sports"}${fitness.valid_until ? ` until ${day(fitness.valid_until)}` : ""}${fitness.note ? `. ${fitness.note}` : ""}` : "Not recorded"}</p>
        {edit && <Add label="Change"><SportsForm sid={sid} fitness={fitness} /></Add>}
      </div>
    </section>
  );
}
function SportsForm({ sid, fitness }: { sid: number; fitness: MedicalRecord["fitness"] }) {
  const { pending, run, say } = useAct();
  const [fit, setFit] = useState(fitness?.fit ?? true);
  const { f, set } = useForm({ until: fitness?.valid_until ?? "", note: fitness?.note ?? "" });
  return (
    <Form pending={pending} say={say} onSave={() => run(() => setFitness({ studentId: sid, fit, validUntil: f.until, note: f.note }), "Saved")}>
      <Checkbox label="Fit for sports" checked={fit} onChange={(e) => setFit(e.target.checked)} />
      <Fld label="Until" htmlFor="sp-until"><Input id="sp-until" type="date" value={f.until} onChange={set("until")} /></Fld>
      <Fld label="Note" htmlFor="sp-note"><Input id="sp-note" value={f.note} onChange={set("note")} /></Fld>
    </Form>
  );
}

function Vaccines({ sid, rows, edit }: { sid: number; rows: MedicalRecord["vaccinations"]; edit: boolean }) {
  return (
    <Records label="Vaccinations" title="Vaccinations" none="No vaccinations recorded." right={edit && <Add label="Add a vaccination"><AddVaccine sid={sid} /></Add>}
      columns={[{ label: "Vaccine" }, { label: "Dose", width: "18%" }, { label: "Given", width: "18%" }, { label: "Next due", width: "18%" }]}
      rows={rows.map((v) => ({ id: v.id, name: v.vaccine, cells: [v.vaccine, v.dose ?? "", day(v.given_on), day(v.next_due)], body: <Facts facts={[["Dose", v.dose], ["Given", day(v.given_on)], ["Next due", day(v.next_due)], ["Note", v.notes]]} /> }))} />
  );
}
function AddVaccine({ sid }: { sid: number }) {
  const { pending, run, say } = useAct();
  const { f, set, reset } = useForm({ vaccine: "", dose: "", givenOn: "", nextDue: "", notes: "" });
  return (
    <Form pending={pending} say={say} onSave={() => run(() => addVaccination({ studentId: sid, ...f }), "Vaccination added", reset)}>
      <Fld label="Vaccine" htmlFor="va-name"><Input id="va-name" required minLength={2} value={f.vaccine} onChange={set("vaccine")} /></Fld>
      <Fld label="Dose" htmlFor="va-dose"><Input id="va-dose" placeholder="Booster" value={f.dose} onChange={set("dose")} /></Fld>
      <Two><Fld label="Given on" htmlFor="va-on"><Input id="va-on" type="date" value={f.givenOn} onChange={set("givenOn")} /></Fld><Fld label="Next due" htmlFor="va-next"><Input id="va-next" type="date" value={f.nextDue} onChange={set("nextDue")} /></Fld></Two>
    </Form>
  );
}

function Checkups({ sid, rows, edit }: { sid: number; rows: MedicalRecord["checkups"]; edit: boolean }) {
  const cm = (n: number | null) => (n == null ? "" : `${n} cm`), kg = (n: number | null) => (n == null ? "" : `${n} kg`);
  return (
    <Records label="Yearly checkups" title="Yearly checkups" none="No checkups yet." right={edit && <Add label="Add a checkup"><AddCheckup sid={sid} /></Add>}
      columns={[{ label: "Day", width: "16%" }, { label: "Height", width: "12%", align: "right" }, { label: "Weight", width: "12%", align: "right" }, { label: "Body mass index", width: "14%", align: "right" }, { label: "Left eye", width: "11%", wide: true }, { label: "Right eye", width: "11%", wide: true }, { label: "Notes" }]}
      rows={rows.map((c) => ({ id: c.id, name: `Checkup, ${day(c.checked_on)}`, cells: [day(c.checked_on), cm(c.height_cm), kg(c.weight_kg), c.bmi, c.vision_left, c.vision_right, c.notes],
        body: <Facts facts={[["Height", cm(c.height_cm)], ["Weight", kg(c.weight_kg)], ["Body mass index", c.bmi], ["Left eye", c.vision_left], ["Right eye", c.vision_right], ["Dental", c.dental], ["Hearing", c.hearing], ["Notes", c.notes], ["Doctor", c.doctor]]} /> }))} />
  );
}
function AddCheckup({ sid }: { sid: number }) {
  const { pending, run, say } = useAct();
  const { f, set, reset } = useForm({ checkedOn: "", height: "", weight: "", visionLeft: "", visionRight: "", dental: "", hearing: "", notes: "", doctor: "" });
  return (
    <Form pending={pending} say={say} onSave={() => run(() => addCheckup({ studentId: sid, ...f }), "Checkup saved", reset)}>
      <Fld label="Day" htmlFor="ch-day"><Input id="ch-day" required type="date" value={f.checkedOn} onChange={set("checkedOn")} /></Fld>
      <Two><Fld label="Height in cm" htmlFor="ch-h"><Input id="ch-h" inputMode="decimal" value={f.height} onChange={set("height")} /></Fld><Fld label="Weight in kg" htmlFor="ch-w"><Input id="ch-w" inputMode="decimal" value={f.weight} onChange={set("weight")} /></Fld></Two>
      <Two><Fld label="Left eye" htmlFor="ch-l"><Input id="ch-l" placeholder="6/6" value={f.visionLeft} onChange={set("visionLeft")} /></Fld><Fld label="Right eye" htmlFor="ch-r"><Input id="ch-r" placeholder="6/6" value={f.visionRight} onChange={set("visionRight")} /></Fld></Two>
      <Two><Fld label="Dental" htmlFor="ch-d"><Input id="ch-d" value={f.dental} onChange={set("dental")} /></Fld><Fld label="Hearing" htmlFor="ch-e"><Input id="ch-e" value={f.hearing} onChange={set("hearing")} /></Fld></Two>
      <Fld label="Notes" htmlFor="ch-n"><Input id="ch-n" value={f.notes} onChange={set("notes")} /></Fld>
      <Fld label="Doctor" htmlFor="ch-doc"><Input id="ch-doc" value={f.doctor} onChange={set("doctor")} /></Fld>
    </Form>
  );
}

function Notes({ sid, rows, edit }: { sid: number; rows: MedicalRecord["notes"]; edit: boolean }) {
  const kind = (k: string) => (k === "prescription" ? "Prescription" : "Note");
  return (
    <Records label="Doctor's notes and prescriptions" title="Doctor's notes and prescriptions" none="No notes yet." right={edit && <Add label="Add a note"><AddNote sid={sid} /></Add>}
      columns={[{ label: "Day", width: "16%" }, { label: "Kind", width: "16%" }, { label: "Note" }, { label: "Doctor", width: "20%" }]}
      rows={rows.map((n) => ({ id: n.id, name: `${kind(n.kind)}, ${day(n.noted_on)}`, cells: [day(n.noted_on), kind(n.kind), <span key="b" className="line-clamp-1">{n.body}</span>, n.doctor ?? ""], body: <><Facts facts={[["Doctor", n.doctor]]} /><p className="whitespace-pre-wrap">{n.body}</p></> }))} />
  );
}
function AddNote({ sid }: { sid: number }) {
  const { pending, run, say } = useAct();
  const [kind, setKind] = useState<"note" | "prescription">("note");
  const { f, set, reset } = useForm({ body: "", doctor: "" });
  return (
    <Form pending={pending} say={say} onSave={() => run(() => addNote({ studentId: sid, kind, ...f }), "Saved", reset)}>
      <Fld label="Kind"><Choices label="Kind" value={kind} onChange={([v]) => setKind(v as typeof kind)} options={[{ value: "note", label: "Note" }, { value: "prescription", label: "Prescription" }]} /></Fld>
      <Fld label={kind === "note" ? "Note" : "Prescription"} htmlFor="no-body"><Textarea id="no-body" required minLength={2} rows={5} value={f.body} onChange={set("body")} /></Fld>
      <Fld label="Doctor" htmlFor="no-doc"><Input id="no-doc" value={f.doctor} onChange={set("doctor")} /></Fld>
    </Form>
  );
}

function Documents({ sid, rows, edit }: { sid: number; rows: MedicalRecord["documents"]; edit: boolean }) {
  return (
    <Records label="Documents" title="Documents" none="No documents." right={edit && <Add label="Add a document"><AddFile sid={sid} /></Add>}
      columns={[{ label: "Document" }, { label: "Added", width: "20%" }]}
      rows={rows.map((d) => ({ id: d.id, name: d.title, cells: [d.title, day(d.uploaded_at)], body: <Facts facts={[["Added", day(d.uploaded_at)]]} />, foot: <OpenFile id={d.id} /> }))} />
  );
}
function OpenFile({ id }: { id: number }) {
  const [err, setErr] = useState<string | null>(null);
  return <><Btn kind="primary" onClick={async () => { const r = await documentLink(id); if (r.ok) window.open(r.url, "_blank", "noopener,noreferrer"); else setErr(r.error); }}>Open the document</Btn>{err && <Note ok={false}>{err}</Note>}</>;
}
function AddFile({ sid }: { sid: number }) {
  const { pending, run, say } = useAct();
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [n, setN] = useState(0);
  const upload = async (): Promise<{ ok: boolean; error?: string }> => {
    if (!file) return { ok: false, error: "Choose a file." };
    const s = await signMedicalUpload(sid, file.type, file.size);
    if (!s.ok) return s;
    const put = await fetch(s.uploadUrl, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
    if (!put.ok) return { ok: false, error: "The file did not upload. Try again." };
    return addDocument({ studentId: sid, title, key: s.key, mime: file.type, size: file.size });
  };
  return (
    <Form pending={pending} say={say} label="Upload" onSave={() => run(upload, "Document added", () => { setTitle(""); setFile(null); setN((x) => x + 1); })}>
      <Fld label="Name" htmlFor="do-name"><Input id="do-name" required minLength={2} placeholder="Doctor's certificate" value={title} onChange={(e) => setTitle(e.target.value)} /></Fld>
      <Fld label="File" htmlFor="do-file" hint="PDF, JPG or PNG"><input key={n} id="do-file" required type="file" accept="application/pdf,image/jpeg,image/png" className="block min-h-10 w-full text-[14px]" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Fld>
    </Form>
  );
}

"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/field";
import {
  addCheckup, addCondition, addDocument, addNote, addVaccination, documentLink, setConditionActive, setFitness, signMedicalUpload,
} from "@/app/dashboard/health-room/actions";
import { EmergencyCardButton } from "@/components/medical/emergency-card";

// A student's medical record. The nurse sees add forms (canEdit); the family can add
// documents (canUpload). Everything shown here was released by the database.
type Rec = {
  student: { id: number; name: string; class: string | null; blood_group: string | null; allergies: string | null; medical_notes: string | null; emergency_name: string | null; emergency_phone: string | null };
  conditions: { id: number; kind: string; name: string; care_plan: string | null; emergency_instruction: string | null; active: boolean }[];
  vaccinations: { id: number; vaccine: string; dose: string | null; given_on: string | null; next_due: string | null; notes: string | null }[];
  checkups: { id: number; checked_on: string; height_cm: number | null; weight_kg: number | null; bmi: number | null; vision_left: string | null; vision_right: string | null; dental: string | null; hearing: string | null; notes: string | null; doctor: string | null }[];
  notes: { id: number; noted_on: string; kind: string; body: string; doctor: string | null }[];
  documents: { id: number; title: string; mime: string; size: number | null; uploaded_at: string }[];
  fitness: { fit: boolean; valid_until: string | null; note: string | null } | null;
  visits: { visited_at: string; complaint: string; action_taken: string | null; sent_home: boolean }[];
  medicines: { id: number; medicine: string; dose: string; times: string[]; from: string; to: string; status: string; doctor: string | null }[];
};

const KINDS: [string, string][] = [["asthma", "Asthma"], ["diabetes", "Diabetes"], ["epilepsy", "Epilepsy / seizures"], ["heart", "Heart condition"], ["allergy", "Allergy"], ["other", "Other"]];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (iso: string | null) => { if (!iso) return "—"; const [y, m, d] = iso.slice(0, 10).split("-"); return `${d} ${MON[Number(m) - 1]} ${y}`; };

function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="rounded-sm border border-hair bg-surface p-4">
      <div className="mb-3 flex items-center justify-between gap-2"><h2 className="text-[15px] font-semibold text-ink-900">{title}</h2>{action}</div>
      {children}
    </section>
  );
}

function useAct() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, done: string, after?: () => void) => start(async () => {
    const r = await fn();
    setMsg(r.ok ? { ok: true, text: done } : { ok: false, text: (r as { error: string }).error });
    if (r.ok) { after?.(); router.refresh(); }
  });
  return { pending, msg, run };
}
const Note = ({ msg }: { msg: { ok: boolean; text: string } | null }) => msg ? <p className={`mt-2 text-[12px] font-medium ${msg.ok ? "text-up" : "text-down"}`} role="status">{msg.text}</p> : null;

export function MedicalRecordView({ record, canEdit, canUpload }: { record: Rec; canEdit: boolean; canUpload: boolean }) {
  const s = record.student;
  const sid = s.id;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-sm border border-hair bg-surface p-4">
        <div className="rounded-sm border-2 border-down px-3 py-1 text-center"><div className="text-[11px] text-ink-500">Blood</div><div className="text-[18px] font-bold text-down">{s.blood_group || "?"}</div></div>
        <div className="min-w-0 flex-1 text-[13px]">
          <div><b>Allergies:</b> {s.allergies || "None recorded"}</div>
          <div><b>Emergency contact:</b> {s.emergency_name || "—"} {s.emergency_phone ? <span className="tabular">({s.emergency_phone})</span> : null}</div>
          {s.medical_notes && <div><b>Notes from the profile:</b> {s.medical_notes}</div>}
        </div>
        <EmergencyCardButton studentId={sid} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Conditions sid={sid} rows={record.conditions} canEdit={canEdit} />
        <Fitness sid={sid} fitness={record.fitness} canEdit={canEdit} />
        <Vaccinations sid={sid} rows={record.vaccinations} canEdit={canEdit} />
        <Checkups sid={sid} rows={record.checkups} canEdit={canEdit} />
        <Notes sid={sid} rows={record.notes} canEdit={canEdit} />
        <Documents sid={sid} rows={record.documents} canUpload={canUpload} />
        <Section title="Health room visits">
          {record.visits.length ? <ul className="space-y-1.5 text-[13px]">{record.visits.map((v, i) => (
            <li key={i}><span className="tabular text-ink-500">{day(v.visited_at)}</span> <b>{v.complaint}</b>{v.action_taken ? ` — ${v.action_taken}` : ""}{v.sent_home ? <span className="ml-1 text-down">(sent home)</span> : null}</li>
          ))}</ul> : <p className="text-[13px] text-ink-500">No visits.</p>}
        </Section>
        <Section title="Medicines at school">
          {record.medicines.length ? <ul className="space-y-1.5 text-[13px]">{record.medicines.map((m) => (
            <li key={m.id}><b>{m.medicine}</b> {m.dose} at {m.times.map((t) => t.slice(0, 5)).join(", ")} {day(m.from)} to {day(m.to)}{m.status !== "active" ? " (stopped)" : ""}</li>
          ))}</ul> : <p className="text-[13px] text-ink-500">None.</p>}
        </Section>
      </div>
    </div>
  );
}

function Conditions({ sid, rows, canEdit }: { sid: number; rows: Rec["conditions"]; canEdit: boolean }) {
  const { pending, msg, run } = useAct();
  const [f, setF] = useState({ kind: "asthma", name: "", carePlan: "", instruction: "" });
  return (
    <Section title="Conditions and care plans">
      {rows.length ? <ul className="space-y-2 text-[13px]">{rows.map((c) => (
        <li key={c.id} className={c.active ? "" : "text-ink-500 line-through"}>
          <b>{c.name}</b> <span className="text-ink-500">({KINDS.find((k) => k[0] === c.kind)?.[1] ?? c.kind})</span>
          {c.care_plan && <div>Care plan: {c.care_plan}</div>}
          {c.emergency_instruction && <div className="text-down">In an emergency: {c.emergency_instruction}</div>}
          {canEdit && <button type="button" disabled={pending} className="text-[12px] text-[#2a5ee0] hover:underline" onClick={() => run(() => setConditionActive(c.id, sid, !c.active), c.active ? "Marked as no longer current." : "Marked as current.")}>{c.active ? "No longer current" : "Current again"}</button>}
        </li>
      ))}</ul> : <p className="text-[13px] text-ink-500">None recorded.</p>}
      {canEdit && (
        <div className="mt-3 grid gap-2 border-t border-hair pt-3">
          <div className="grid grid-cols-2 gap-2">
            <Select aria-label="Kind" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
            <label className="grid gap-1 text-[12px] text-ink-500">Name<Input required placeholder="e.g. Asthma, Peanut allergy" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          </div>
          <Textarea aria-label="Care plan" rows={2} placeholder="Care plan (day to day)" value={f.carePlan} onChange={(e) => setF({ ...f, carePlan: e.target.value })} />
          <Input aria-label="Emergency instruction" placeholder="In an emergency (e.g. two puffs of inhaler, call the nurse)" value={f.instruction} onChange={(e) => setF({ ...f, instruction: e.target.value })} />
          <div><Button size="sm" disabled={pending} onClick={() => run(() => addCondition({ studentId: sid, ...f }), "Condition added.", () => setF({ kind: "asthma", name: "", carePlan: "", instruction: "" }))}>Add condition</Button></div>
        </div>
      )}
      <Note msg={msg} />
    </Section>
  );
}

function Fitness({ sid, fitness, canEdit }: { sid: number; fitness: Rec["fitness"]; canEdit: boolean }) {
  const { pending, msg, run } = useAct();
  const [until, setUntil] = useState(fitness?.valid_until ?? "");
  const [note, setNote] = useState(fitness?.note ?? "");
  return (
    <Section title="Fit for sports">
      <p className="text-[14px]">{fitness ? (fitness.fit ? <span className="font-semibold text-up">Fit</span> : <span className="font-semibold text-down">Not fit</span>) : "Not recorded"}
        {fitness?.valid_until ? <span className="text-ink-500"> until {day(fitness.valid_until)}</span> : null}{fitness?.note ? <span className="text-ink-500"> {fitness.note}</span> : null}</p>
      {canEdit && (
        <div className="mt-3 grid gap-2 border-t border-hair pt-3 sm:grid-cols-2">
          <Input type="date" aria-label="Valid until" value={until} onChange={(e) => setUntil(e.target.value)} />
          <Input aria-label="Note" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex gap-2 sm:col-span-2">
            <Button size="sm" disabled={pending} onClick={() => run(() => setFitness({ studentId: sid, fit: true, validUntil: until, note }), "Saved: fit for sports.")}>Mark fit</Button>
            <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => setFitness({ studentId: sid, fit: false, validUntil: until, note }), "Saved: not fit for sports.")}>Mark not fit</Button>
          </div>
        </div>
      )}
      <Note msg={msg} />
    </Section>
  );
}

function Vaccinations({ sid, rows, canEdit }: { sid: number; rows: Rec["vaccinations"]; canEdit: boolean }) {
  const { pending, msg, run } = useAct();
  const empty = { vaccine: "", dose: "", givenOn: "", nextDue: "", notes: "" };
  const [f, setF] = useState(empty);
  return (
    <Section title="Vaccinations">
      {rows.length ? <ul className="space-y-1.5 text-[13px]">{rows.map((v) => (
        <li key={v.id}><b>{v.vaccine}</b>{v.dose ? ` (${v.dose})` : ""} given {day(v.given_on)}{v.next_due ? <span className="text-ink-500"> next due {day(v.next_due)}</span> : null}{v.notes ? <span className="text-ink-500"> {v.notes}</span> : null}</li>
      ))}</ul> : <p className="text-[13px] text-ink-500">None recorded.</p>}
      {canEdit && (
        <div className="mt-3 grid gap-2 border-t border-hair pt-3 sm:grid-cols-2">
          <label className="grid gap-1 text-[12px] text-ink-500">Vaccine<Input required placeholder="Vaccine" value={f.vaccine} onChange={(e) => setF({ ...f, vaccine: e.target.value })} /></label>
          <Input aria-label="Dose" placeholder="Dose (e.g. Booster)" value={f.dose} onChange={(e) => setF({ ...f, dose: e.target.value })} />
          <label className="text-[12px] text-ink-500">Given on<Input type="date" value={f.givenOn} onChange={(e) => setF({ ...f, givenOn: e.target.value })} /></label>
          <label className="text-[12px] text-ink-500">Next due<Input type="date" value={f.nextDue} onChange={(e) => setF({ ...f, nextDue: e.target.value })} /></label>
          <div className="sm:col-span-2"><Button size="sm" disabled={pending} onClick={() => run(() => addVaccination({ studentId: sid, ...f }), "Vaccination added.", () => setF(empty))}>Add vaccination</Button></div>
        </div>
      )}
      <Note msg={msg} />
    </Section>
  );
}

function Checkups({ sid, rows, canEdit }: { sid: number; rows: Rec["checkups"]; canEdit: boolean }) {
  const { pending, msg, run } = useAct();
  const empty = { checkedOn: "", height: "", weight: "", visionLeft: "", visionRight: "", dental: "", hearing: "", notes: "", doctor: "" };
  const [f, setF] = useState(empty);
  return (
    <Section title="Yearly checkups">
      {rows.length ? (
        <div className="overflow-x-auto"><table className="w-full text-[13px]">
          <thead><tr className="text-left text-ink-500"><th className="py-1 pr-2 font-semibold">Date</th><th className="pr-2 font-semibold">Height</th><th className="pr-2 font-semibold">Weight</th><th className="pr-2 font-semibold">BMI</th><th className="pr-2 font-semibold">Vision L/R</th><th className="font-semibold">Notes</th></tr></thead>
          <tbody>{rows.map((c) => (
            <tr key={c.id} className="border-t border-hair"><td className="py-1 pr-2 tabular">{day(c.checked_on)}</td><td className="pr-2 tabular">{c.height_cm ?? "—"}{c.height_cm ? " cm" : ""}</td><td className="pr-2 tabular">{c.weight_kg ?? "—"}{c.weight_kg ? " kg" : ""}</td><td className="pr-2 tabular">{c.bmi ?? "—"}</td><td className="pr-2">{c.vision_left || "—"} / {c.vision_right || "—"}</td><td>{[c.dental && `Dental: ${c.dental}`, c.hearing && `Hearing: ${c.hearing}`, c.notes, c.doctor && `Dr: ${c.doctor}`].filter(Boolean).join(" ")}</td></tr>
          ))}</tbody>
        </table></div>
      ) : <p className="text-[13px] text-ink-500">No checkups yet.</p>}
      {canEdit && (
        <div className="mt-3 grid gap-2 border-t border-hair pt-3 sm:grid-cols-3">
          <label className="text-[12px] text-ink-500">Date<Input required type="date" value={f.checkedOn} onChange={(e) => setF({ ...f, checkedOn: e.target.value })} /></label>
          <label className="text-[12px] text-ink-500">Height (cm)<Input inputMode="decimal" value={f.height} onChange={(e) => setF({ ...f, height: e.target.value })} /></label>
          <label className="text-[12px] text-ink-500">Weight (kg)<Input inputMode="decimal" value={f.weight} onChange={(e) => setF({ ...f, weight: e.target.value })} /></label>
          <Input aria-label="Vision left" placeholder="Vision left (6/6)" value={f.visionLeft} onChange={(e) => setF({ ...f, visionLeft: e.target.value })} />
          <Input aria-label="Vision right" placeholder="Vision right (6/6)" value={f.visionRight} onChange={(e) => setF({ ...f, visionRight: e.target.value })} />
          <Input aria-label="Doctor" placeholder="Doctor" value={f.doctor} onChange={(e) => setF({ ...f, doctor: e.target.value })} />
          <Input aria-label="Dental" placeholder="Dental" value={f.dental} onChange={(e) => setF({ ...f, dental: e.target.value })} />
          <Input aria-label="Hearing" placeholder="Hearing" value={f.hearing} onChange={(e) => setF({ ...f, hearing: e.target.value })} />
          <Input aria-label="Notes" placeholder="Notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
          <div className="sm:col-span-3"><Button size="sm" disabled={pending} onClick={() => run(() => addCheckup({ studentId: sid, ...f }), "Checkup saved.", () => setF(empty))}>Save checkup</Button></div>
        </div>
      )}
      <Note msg={msg} />
    </Section>
  );
}

function Notes({ sid, rows, canEdit }: { sid: number; rows: Rec["notes"]; canEdit: boolean }) {
  const { pending, msg, run } = useAct();
  const [f, setF] = useState<{ kind: "note" | "prescription"; body: string; doctor: string }>({ kind: "note", body: "", doctor: "" });
  return (
    <Section title="Doctor's notes and prescriptions">
      {rows.length ? <ul className="space-y-2 text-[13px]">{rows.map((n) => (
        <li key={n.id}><span className="tabular text-ink-500">{day(n.noted_on)}</span> <b>{n.kind === "prescription" ? "Prescription" : "Note"}</b>{n.doctor ? ` (Dr ${n.doctor})` : ""}<div className="whitespace-pre-wrap">{n.body}</div></li>
      ))}</ul> : <p className="text-[13px] text-ink-500">None.</p>}
      {canEdit && (
        <div className="mt-3 grid gap-2 border-t border-hair pt-3">
          <div className="grid grid-cols-2 gap-2">
            <Select aria-label="Kind" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as "note" | "prescription" })}><option value="note">Note</option><option value="prescription">Prescription</option></Select>
            <Input aria-label="Doctor" placeholder="Doctor" value={f.doctor} onChange={(e) => setF({ ...f, doctor: e.target.value })} />
          </div>
          <label className="grid gap-1 text-[12px] text-ink-500">Note<Textarea required rows={3} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></label>
          <div><Button size="sm" disabled={pending} onClick={() => run(() => addNote({ studentId: sid, ...f }), "Saved.", () => setF({ kind: "note", body: "", doctor: "" }))}>Add</Button></div>
        </div>
      )}
      <Note msg={msg} />
    </Section>
  );
}

function Documents({ sid, rows, canUpload }: { sid: number; rows: Rec["documents"]; canUpload: boolean }) {
  const { pending, msg, run } = useAct();
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const open = async (id: number) => { const r = await documentLink(id); if (r.ok) window.open(r.url, "_blank", "noopener,noreferrer"); };
  const upload = async (): Promise<{ ok: boolean; error?: string }> => {
    if (!file) return { ok: false, error: "Choose a file." };
    const s = await signMedicalUpload(sid, file.type, file.size);
    if (!s.ok) return s;
    const put = await fetch(s.uploadUrl, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
    if (!put.ok) return { ok: false, error: "The file did not upload. Try again." };
    return addDocument({ studentId: sid, title, key: s.key, mime: file.type, size: file.size });
  };
  return (
    <Section title="Documents">
      {rows.length ? <ul className="space-y-1.5 text-[13px]">{rows.map((d) => (
        <li key={d.id}><button type="button" className="font-medium text-[#2a5ee0] hover:underline" onClick={() => open(d.id)}>{d.title}</button> <span className="text-ink-500">{day(d.uploaded_at)}</span></li>
      ))}</ul> : <p className="text-[13px] text-ink-500">No documents.</p>}
      {canUpload && (
        <div className="mt-3 grid gap-2 border-t border-hair pt-3">
          <label className="grid gap-1 text-[12px] text-ink-500">Document name<Input required placeholder="e.g. Doctor's certificate" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
          <label className="grid gap-1 text-[12px] text-ink-500">File<input required type="file" accept="application/pdf,image/jpeg,image/png" className="text-[13px] text-ink-900" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
          <div><Button size="sm" disabled={pending} onClick={() => run(upload, "Document added.", () => { setTitle(""); setFile(null); })}>Upload</Button></div>
        </div>
      )}
      <Note msg={msg} />
    </Section>
  );
}

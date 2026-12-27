"use client";
// Medicines in the health room: today's doses with "Given" in the row, and what is being given, with adding and stopping at the side.
import { StudentName } from "@/ui/student-name";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addMedicine, recordDose, stopMedicine } from "@/app/dashboard/front-desk/medicine-actions";
import type { DueDose, MedicineRow } from "@/components/front-desk/medicines";
import { Facts, PanelButton, Records } from "@/components/student/record-list";
import { Face, Btn, Fld, Input, Note } from "@/ui/parts";
import { Checkbox, Icon, Sign, StateButton } from "@/ui/kit";
import { istToday } from "@/lib/clock";

type Msg = { ok: boolean; text: string } | null;
const Say = ({ m }: { m: Msg }) => (m ? <Note ok={m.ok}>{m.text}</Note> : null);
const hm = (t: string) => t.slice(0, 5);
const dmy = (d: string) => d.split("-").reverse().join("/");
const STATE: Record<string, string> = { given: "Given", refused: "Refused", missed: "Missed" };

export function NurseMedicines({ due, active }: { due: DueDose[]; active: MedicineRow[] }) {
  const state = (d: DueDose) => (d.status === "given" ? <span className="kc-word"><Sign kind="ok" size={18} />Given</span> : d.status ? <span className="kc-word"><Sign kind="no" size={18} />{STATE[d.status] ?? d.status}</span> : "To give");
  return (
    <div id="medicines" className="space-y-9">
      <Records label="Medicines today" title="Medicines today" none="No medicines today." right={<PanelButton kind="secondary" size={28} label="Add a medicine"><AddMedicine /></PanelButton>}
        columns={[{ label: "Time", width: "9%" }, { label: "Student", width: "20%" }, { label: "Class", width: "10%", wide: true }, { label: "Medicine" }, { label: "Allergies", width: "17%" }, { label: "Status", width: "13%" }, { label: "Done", width: "11%" }]}
        rows={[...due].sort((a, b) => Number(!!a.status) - Number(!!b.status) || a.due_at.localeCompare(b.due_at)).map((d) => ({
          id: `${d.medicine_id}|${d.due_at}`, name: d.student_name,
          cells: [hm(d.due_at), <StudentName key="n" id={d.student_id} name={d.student_name} />, d.class_label, `${d.medicine}, ${d.dose}`, d.allergies && <span key="a" className="kc-word"><Icon name="warning-circle" size={16} />{d.allergies}</span>, <span key="s">{state(d)}</span>, !d.status && <Given key="g" d={d} />],
          body: (
            <>
              <Facts facts={[["Status", state(d)], ["Time", hm(d.due_at)], ["Class", d.class_label], ["Medicine", d.medicine], ["Dose", d.dose], ["How", d.instructions], ["Allergies", d.allergies], ["Given by", d.given_by], ["Note", d.note]]} />
              {!d.status && <Dose d={d} />}
            </>
          ),
        }))} />
      {active.length > 0 && (
        <Records label="Being given now" title="Being given now" size={10}
          columns={[{ label: "Student", width: "22%" }, { label: "Medicine" }, { label: "Times", width: "16%" }, { label: "From", width: "13%", wide: true }, { label: "Until", width: "13%" }, { label: "Doctor", width: "15%", wide: true }]}
          rows={active.map((m) => ({ id: m.id, name: m.student?.full_name ?? "Student", cells: [<span key="n" className="flex items-center gap-3"><Face name={m.student?.full_name ?? "Student"} photo={m.student?.photo_path} gender={m.student?.gender} size={28} />{m.student?.full_name ?? ""}</span>, `${m.medicine}, ${m.dose}`, m.times.map(hm).join(", "), dmy(m.from_date), dmy(m.to_date), m.doctor ?? ""],
            body: <Facts facts={[["Medicine", m.medicine], ["Dose", m.dose], ["Times", m.times.map(hm).join(", ")], ["From", dmy(m.from_date)], ["Until", dmy(m.to_date)], ["How", m.instructions], ["Doctor", m.doctor]]} />, foot: <Stop id={m.id} /> }))} />
      )}
    </div>
  );
}

function useDose(d: DueDose) {
  const router = useRouter();
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const act = (status: "given" | "refused" | "missed", note: string) => start(async () => { const r = await recordDose(d.medicine_id, d.due_at, status, note); setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error }); if (r.ok) router.refresh(); });
  return { msg, pending, act };
}
function Given({ d }: { d: DueDose }) {
  const { msg, pending, act } = useDose(d);
  return <span className="relative z-10 flex flex-col items-start gap-1"><Btn size={28} disabled={pending} aria-label={`Given, ${d.student_name}, ${hm(d.due_at)}`} onClick={() => act("given", "")}>{pending ? "Saving" : "Given"}</Btn>{msg && !msg.ok && <Say m={msg} />}</span>;
}
function Dose({ d }: { d: DueDose }) {
  const { msg, pending, act } = useDose(d);
  const [note, setNote] = useState("");
  return (
    <div className="flex flex-col gap-4">
      <Fld label="Note" htmlFor="dose-note"><Input id="dose-note" value={note} onChange={(e) => setNote(e.target.value)} /></Fld>
      <div className="flex flex-wrap gap-2"><Btn kind="primary" disabled={pending} onClick={() => act("given", note)}>Given</Btn><Btn disabled={pending} onClick={() => act("refused", note)}>Refused</Btn><Btn disabled={pending} onClick={() => act("missed", note)}>Missed</Btn></div>
      <Say m={msg} />
    </div>
  );
}
function Stop({ id }: { id: number }) {
  const router = useRouter();
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  return <><Btn disabled={pending} onClick={() => start(async () => { const r = await stopMedicine(id); setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error }); router.refresh(); })}>Stop this medicine</Btn><Say m={msg} /></>;
}

function AddMedicine() {
  const router = useRouter();
  const today = istToday();
  const [f, setF] = useState({ adm: "", medicine: "", dose: "", times: "10:30", from: today, to: today, instructions: "", doctor: "", consent: false });
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const set = (k: "adm" | "medicine" | "dose" | "times" | "from" | "to" | "instructions" | "doctor") => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        const r = await addMedicine({ studentId: null, admissionNo: f.adm, medicine: f.medicine, dose: f.dose, times: f.times.split(/[,\s]+/).filter(Boolean), from: f.from, to: f.to, instructions: f.instructions, doctor: f.doctor, consent: f.consent });
        setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
        if (r.ok) { setF({ ...f, medicine: "", dose: "", instructions: "", doctor: "", consent: false }); router.refresh(); }
      });
    }}>
      <Fld label="Admission number" htmlFor="md-adm"><Input required id="md-adm" value={f.adm} onChange={set("adm")} /></Fld>
      <div className="grid grid-cols-[minmax(0,1fr)_130px] gap-3">
        <Fld label="Medicine" htmlFor="md-name"><Input required id="md-name" value={f.medicine} onChange={set("medicine")} /></Fld>
        <Fld label="Dose" htmlFor="md-dose"><Input required id="md-dose" placeholder="5 ml" value={f.dose} onChange={set("dose")} /></Fld>
      </div>
      <Fld label="Times" htmlFor="md-times"><Input required id="md-times" placeholder="10:30, 13:00" value={f.times} onChange={set("times")} /></Fld>
      <div className="grid grid-cols-2 gap-3">
        <Fld label="From" htmlFor="md-from"><Input required type="date" id="md-from" value={f.from} onChange={set("from")} /></Fld>
        <Fld label="Until" htmlFor="md-to"><Input required type="date" id="md-to" value={f.to} onChange={set("to")} /></Fld>
      </div>
      <Fld label="How to give it" htmlFor="md-how"><Input id="md-how" placeholder="After lunch" value={f.instructions} onChange={set("instructions")} /></Fld>
      <Fld label="Doctor" htmlFor="md-doc"><Input id="md-doc" value={f.doctor} onChange={set("doctor")} /></Fld>
      <Checkbox label="The parent has given written consent" checked={f.consent} onChange={(e) => setF({ ...f, consent: e.target.checked })} />
      <StateButton type="submit" state={pending ? "working" : "ready"} ready="Add the medicine" working="Saving" done="Added" />
      <Say m={msg} />
    </form>
  );
}

"use client";
// Pick-up and medicines as a parent uses them (schools): asking for an early pick-up on the page, beside who else may pick the child
// up; under them what was asked, the medicines at school and the health room visits. The office's side is front-desk.tsx.
import { useState, useTransition } from "react";
import { showPhone } from "@/lib/phone";
import { PhoneInput } from "@/ui/phone-input";
import { useRouter } from "next/navigation";
import { useChosenChild } from "@/lib/chosen-child";
import { useInst } from "@/i18n/provider";
import { higherWords } from "@/i18n/translate";
import { istToday } from "@/lib/clock";
import { decideGatePass, removePickup, requestGatePass, savePickup } from "@/app/dashboard/front-desk/actions";
import { addMedicine, stopMedicine } from "@/app/dashboard/front-desk/medicine-actions";
import type { HealthRow, PassRow, PickupRow } from "@/components/front-desk/front-desk";
import type { DoseRow, MedicineRow } from "@/components/front-desk/medicines";
import { AskButton } from "@/components/student/ask-button";
import { Facts, PanelButton, Records } from "@/components/student/record-list";
import { Face, Card, Fld, Input, Note, PageHead, Select } from "@/ui/parts";
import { Checkbox, Sign, StateButton } from "@/ui/kit";

type Kid = { id: number; name: string };
type Msg = { ok: boolean; text: string } | null;
const Say = ({ m }: { m: Msg }) => (m ? <Note ok={m.ok}>{m.text}</Note> : null);
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
const hm = (t: string) => t.slice(0, 5);
const dmy = (d: string) => d.split("-").reverse().join("/");
const STATUS: Record<string, string> = { requested: "Waiting for the office", approved: "Approved", rejected: "Not approved", left: "Left school", cancelled: "Cancelled" };
const DOSE: Record<string, string> = { given: "Given", refused: "Refused", missed: "Missed" };

/** A parent's form starts on the child chosen on Home, or the only child. */
function useKid(kids: Kid[]) {
  const chosen = useChosenChild();
  const [picked, setPicked] = useState<number | null>(null);
  return { id: picked ?? kids.find((k) => k.id === chosen)?.id ?? (kids.length === 1 ? kids[0].id : 0), set: setPicked };
}
const Child = ({ id, kids, value, onChange }: { id: string; kids: Kid[]; value: number; onChange: (id: number) => void }) => (
  <Fld label="Child" htmlFor={id}><Select id={id} required value={value || ""} onChange={(e) => onChange(Number(e.target.value))}><option value="">Choose</option>{kids.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</Select></Fld>
);

export function FamilyDesk({ kids, passes, visits, pickups, active, doses }: { kids: Kid[]; passes: PassRow[]; visits: HealthRow[]; /** null: not a parent */ pickups: PickupRow[] | null; active: MedicineRow[]; doses: DoseRow[] }) {
  const inst = useInst();
  const parent = pickups !== null && kids.length > 0, many = kids.length > 1;
  const nameOf = (id: number) => kids.find((k) => k.id === id)?.name ?? "";
  const state = (p: PassRow) => { const w = higherWords(STATUS[p.status] ?? p.status, inst); return p.status === "approved" ? <span className="kc-word"><Sign kind="ok" size={18} />{w}</span> : p.status === "rejected" ? <span className="kc-word"><Sign kind="no" size={18} />{w}</span> : w; };
  const child = <T,>(cell: T) => (many ? [cell] : []);
  return (
    <div>
      <PageHead title="Pick-up and medicines" />
      {parent && (
        <div className="mb-9 grid items-start gap-4 lg:grid-cols-[minmax(0,540px)_minmax(0,1fr)]">
          <Card title="Ask for an early pick-up"><AskPickup kids={kids} /></Card>
          <Card title="Who may pick up" right={<PanelButton kind="secondary" size={28} label="Add a person"><AddPerson kids={kids} /></PanelButton>}>
            <p>You and the other parents on record always can. Anyone who is not here waits at the gate until their ID is checked and a parent is called.</p>
            {pickups.length > 0 && (
              <ul className="mt-4 space-y-2">{pickups.map((r) => (
                <li key={r.id} className="flex items-center gap-3 rounded-[8px] bg-white px-4 py-2.5">
                  <span className="min-w-0 flex-1"><b className="block font-semibold">{r.name}</b>{[r.relation, showPhone(r.phone), many && `for ${nameOf(r.student_id)}`].filter(Boolean).join(", ")}</span>
                  <AskButton size={28} kind="danger" icon="trash" label="Remove" name={`Remove ${r.name}`} ask={`Remove ${r.name}?`} act={() => removePickup(r.id)}>They will be stopped at the gate.</AskButton>
                </li>))}</ul>
            )}
          </Card>
        </div>
      )}
      <div className="space-y-9">
        <Records label="Early pick-ups" title="Early pick-ups" none="No early pick-ups yet." size={10}
          columns={[{ label: "Leaving", width: "17%" }, ...child({ label: "Child", width: "18%" }), { label: "Reason" }, { label: "Picked up by", width: "20%", wide: true }, { label: "Status", width: "20%" }]}
          rows={passes.map((p) => ({ id: p.id, name: `${p.student?.full_name ?? "Pick-up"}, ${when(p.leave_at)}`, cells: [when(p.leave_at), ...child(p.student ? <span key="p" className="flex items-center gap-3"><Face name={p.student.full_name} photo={p.student.photo_path} gender={p.student.gender} size={28} />{p.student.full_name}</span> : ""), p.reason, p.pickup_name, <span key="s">{state(p)}</span>],
            body: <Facts facts={[["Status", state(p)], ["Note", p.decision_note], ["Leaving", when(p.leave_at)], ["Reason", p.reason], ["Picked up by", [p.pickup_name, p.pickup_relation, showPhone(p.pickup_phone)].filter(Boolean).join(", ")], ["Left at", when(p.left_at)]]} />,
            foot: p.status === "requested" ? <AskButton label="Cancel this request" ask="Cancel this pick-up?" confirm="Cancel the pick-up" act={() => decideGatePass(p.id, "cancelled", "")} /> : undefined }))} />
        {parent && (
          <Records label="Medicines at school" title="Medicines at school" none="No medicine is being given." size={10} right={<PanelButton kind="secondary" size={28} label="Ask for a medicine"><AskMedicine kids={kids} /></PanelButton>}
            columns={[{ label: "Medicine" }, ...child({ label: "Child", width: "18%" }), { label: "Dose", width: "14%" }, { label: "Times", width: "16%" }, { label: "From", width: "13%" }, { label: "Until", width: "13%" }]}
            rows={active.map((m) => { const given = doses.filter((d) => d.medicine_id === m.id).slice(0, 20); return { id: m.id, name: m.medicine, cells: [m.medicine, ...child(nameOf(m.student_id)), m.dose, m.times.map(hm).join(", "), dmy(m.from_date), dmy(m.to_date)],
              body: <><Facts facts={[["Child", many && nameOf(m.student_id)], ["Dose", m.dose], ["Times", m.times.map(hm).join(", ")], ["From", dmy(m.from_date)], ["Until", dmy(m.to_date)], ["How", m.instructions], ["Doctor", m.doctor]]} />
                {given.length > 0 && <section><h3 className="mb-3 text-[15.5px] font-semibold">Given so far</h3><Facts facts={given.map((d) => [`${dmy(d.due_on)}, ${hm(d.due_at)}`, `${DOSE[d.status] ?? d.status}${d.note ? `, ${d.note}` : ""}`])} /></section>}</>,
              foot: <AskButton label="Stop this medicine" ask={`Stop ${m.medicine}?`} confirm="Stop the medicine" act={() => stopMedicine(m.id)} /> }; })} />
        )}
        {parent && doses.length > 0 && (
          <Records label="Doses given" title="Doses given" size={10}
            columns={[{ label: "Day", width: "16%" }, { label: "Time", width: "12%" }, { label: "Medicine" }, { label: "Status", width: "16%" }, { label: "Note", width: "28%" }]}
            rows={doses.slice(0, 20).map((d) => { const m = active.find((x) => x.id === d.medicine_id)?.medicine ?? "Medicine", st = <span className="kc-word"><Sign kind={d.status === "given" ? "ok" : "no"} size={18} />{DOSE[d.status] ?? d.status}</span>; return { id: d.id, name: m, cells: [dmy(d.due_on), hm(d.due_at), m, st, d.note ?? ""], body: <Facts facts={[["Status", st], ["Day", dmy(d.due_on)], ["Time", hm(d.due_at)], ["Note", d.note]]} /> }; })} />
        )}
        <Records art="no-health-visits" label="Health room visits" title="Health room visits" none="No visits." size={10}
          columns={[{ label: "When", width: "17%" }, ...child({ label: "Child", width: "18%" }), { label: "What was wrong" }, { label: "What was done", width: "32%" }]}
          rows={visits.map((v) => ({ id: v.id, name: v.complaint, cells: [when(v.visited_at), ...child(v.student ? <span key="p" className="flex items-center gap-3"><Face name={v.student.full_name} photo={v.student.photo_path} gender={v.student.gender} size={28} />{v.student.full_name}</span> : ""), v.complaint, v.action_taken ?? ""],
            body: <Facts facts={[["Child", v.student?.full_name], ["When", when(v.visited_at)], ["What was done", v.action_taken], ["Went", v.sent_home ? "Home" : "Back to class"]]} /> }))} />
      </div>
    </div>
  );
}

function useSend() {
  const router = useRouter();
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const send = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>, after: () => void) => start(async () => { const r = await fn(); setMsg(r.ok ? { ok: true, text: r.message ?? "Saved" } : { ok: false, text: r.error ?? "Not saved. Try again." }); if (r.ok) { after(); router.refresh(); } });
  return { msg, pending, send };
}

function AskPickup({ kids }: { kids: Kid[] }) {
  const kid = useKid(kids);
  const blank = { reason: "", pickupName: "", relation: "", phone: "", leaveAt: "" };
  const [f, setF] = useState(blank);
  const { msg, pending, send } = useSend();
  const set = (k: keyof typeof blank) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); send(() => requestGatePass({ studentId: kid.id, ...f }), () => setF(blank)); }}>
      {kids.length > 1 && <Child id="ep-kid" kids={kids} value={kid.id} onChange={kid.set} />}
      <Fld label="Leaving at" htmlFor="ep-at"><Input id="ep-at" required type="datetime-local" value={f.leaveAt} onChange={set("leaveAt")} /></Fld>
      <Fld label="Reason" htmlFor="ep-why"><Input id="ep-why" required value={f.reason} onChange={set("reason")} /></Fld>
      <Fld label="Picked up by" htmlFor="ep-who"><Input id="ep-who" required placeholder="Full name" value={f.pickupName} onChange={set("pickupName")} /></Fld>
      <div className="grid grid-cols-2 gap-3">
        <Fld label="Relation" htmlFor="ep-rel"><Input id="ep-rel" value={f.relation} onChange={set("relation")} /></Fld>
        <Fld label="Their phone" htmlFor="ep-ph"><PhoneInput id="ep-ph" value={f.phone} onChange={(phone) => setF({ ...f, phone })} /></Fld>
      </div>
      <StateButton type="submit" state={pending ? "working" : "ready"} ready="Send to the office" working="Sending" done="Sent" disabled={!kid.id} />
      <Say m={msg} />
    </form>
  );
}

function AddPerson({ kids }: { kids: Kid[] }) {
  const kid = useKid(kids);
  const [f, setF] = useState({ name: "", relation: "", phone: "" });
  const { msg, pending, send } = useSend();
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); send(() => savePickup(kid.id, f.name, f.relation, f.phone), () => setF({ name: "", relation: "", phone: "" })); }}>
      {kids.length > 1 && <Child id="pp-kid" kids={kids} value={kid.id} onChange={kid.set} />}
      <Fld label="Full name" htmlFor="pp-name"><Input id="pp-name" required minLength={2} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Fld>
      <Fld label="Relation" htmlFor="pp-rel"><Input id="pp-rel" placeholder="Driver" value={f.relation} onChange={(e) => setF({ ...f, relation: e.target.value })} /></Fld>
      <Fld label="Phone" htmlFor="pp-ph"><PhoneInput id="pp-ph" value={f.phone} onChange={(phone) => setF({ ...f, phone })} /></Fld>
      <StateButton type="submit" state={pending ? "working" : "ready"} ready="Add" working="Saving" done="Added" disabled={!kid.id || f.name.trim().length < 2} />
      <Say m={msg} />
    </form>
  );
}

function AskMedicine({ kids }: { kids: Kid[] }) {
  const today = istToday();
  const kid = useKid(kids);
  const [f, setF] = useState({ medicine: "", dose: "", times: "10:30", from: today, to: today, instructions: "", doctor: "", consent: false });
  const { msg, pending, send } = useSend();
  const set = (k: "medicine" | "dose" | "times" | "from" | "to" | "instructions" | "doctor") => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); send(() => addMedicine({ studentId: kid.id, admissionNo: "", medicine: f.medicine, dose: f.dose, times: f.times.split(/[,\s]+/).filter(Boolean), from: f.from, to: f.to, instructions: f.instructions, doctor: f.doctor, consent: f.consent }),
      () => setF({ ...f, medicine: "", dose: "", instructions: "", doctor: "", consent: false })); }}>
      {kids.length > 1 && <Child id="am-kid" kids={kids} value={kid.id} onChange={kid.set} />}
      <div className="grid grid-cols-[minmax(0,1fr)_130px] gap-3">
        <Fld label="Medicine" htmlFor="am-name"><Input id="am-name" required value={f.medicine} onChange={set("medicine")} /></Fld>
        <Fld label="Dose" htmlFor="am-dose"><Input id="am-dose" required placeholder="5 ml" value={f.dose} onChange={set("dose")} /></Fld>
      </div>
      <Fld label="Times" htmlFor="am-times"><Input id="am-times" required placeholder="10:30, 13:00" value={f.times} onChange={set("times")} /></Fld>
      <div className="grid grid-cols-2 gap-3">
        <Fld label="From" htmlFor="am-from"><Input id="am-from" required type="date" value={f.from} onChange={set("from")} /></Fld>
        <Fld label="Until" htmlFor="am-to"><Input id="am-to" required type="date" value={f.to} onChange={set("to")} /></Fld>
      </div>
      <Fld label="How to give it" htmlFor="am-how"><Input id="am-how" placeholder="After lunch" value={f.instructions} onChange={set("instructions")} /></Fld>
      <Fld label="Doctor" htmlFor="am-doc"><Input id="am-doc" value={f.doctor} onChange={set("doctor")} /></Fld>
      <Checkbox label="I ask the school to give this medicine" help="Send it in its original pack." checked={f.consent} onChange={(e) => setF({ ...f, consent: e.target.checked })} />
      <StateButton type="submit" state={pending ? "working" : "ready"} ready="Send" working="Sending" done="Sent" disabled={!kid.id} />
      <Say m={msg} />
    </form>
  );
}

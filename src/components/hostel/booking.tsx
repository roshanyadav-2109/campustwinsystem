"use client";
// Hostel booking (Eternity Operations 0909): what became of the application, then each open booking with its form beside the rooms,
// their fees and the seats left. Up to three choices in order and an optional roommate. Fees are paid in Fees.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { applyHostel, withdrawHostel } from "@/app/dashboard/hostel/family-actions";
import { AskButton } from "@/components/student/ask-button";
import { Facts, None, PanelButton } from "@/components/student/record-list";
import { Btn, Card, Fld, Input, Note, Select, Textarea } from "@/ui/parts";
import { Icon, Sign, StateButton } from "@/ui/kit";

export type BookingView = {
  on: boolean;
  windows: { id: number; name: string; opens_at: string; closes_at: string; check_in: string | null; max_choices: number; roommates: boolean; booking_fee: number;
    pay_first: boolean; note: string | null; state: string; why_not: string | null; applied: boolean;
    options: { id: number; hostel: string; kind: string; sharing: number; label: string; fee: number; seats_left: number }[] }[];
  apps: { id: number; window_id: number; window: string; status: string; rank: number | null; reason: string | null; submitted_at: string; checked_in_at: string | null;
    check_in: string | null; open: boolean; choice_ids: number[]; choices: string[]; roommate: string | null; room: string | null; roommates: string[] | null;
    booking_bill: number | null; booking_state: string | null; fee_bill: number | null }[];
};
type App = BookingView["apps"][number];
type Win = BookingView["windows"][number];

const when = (s: string) => new Date(s).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
const day = (s: string) => new Date(`${s}T00:00:00+05:30`).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short" });
const rs = (n: number) => `₹${Number(n).toLocaleString("en-IN")}`;
const STEPS = ["Applied", "Waiting list", "Room offered", "Room given", "Checked in"];

function step(a: App): [number, string] {
  switch (a.status) {
    case "submitted": return [0, "Rooms are given after booking closes."];
    case "waitlisted": return [1, `${a.rank ? `Number ${a.rank} on` : "On"} the waiting list. You are told as soon as a room is free.`];
    case "allotted": return [2, `${a.room ?? "A room"} is offered. The hostel office will confirm it.`];
    case "confirmed": return [3, `${a.room ?? "A room"} is given.${a.check_in ? ` Check in from ${day(a.check_in)}.` : ""}`];
    case "checked_in": return [4, `${a.room ?? "Room"}${a.checked_in_at ? `, checked in ${when(a.checked_in_at)}` : ""}`];
    case "rejected": return [-1, `Not accepted${a.reason ? `. ${a.reason}` : ""}`];
    default: return [-1, "Withdrawn"];
  }
}

export function HostelBooking({ studentId, view, isParent }: { studentId: number; view: BookingView; isParent: boolean }) {
  if (!view.on) return <None>Hostel booking is not used here. Ask the hostel office for a room.</None>;
  if (!view.windows.length && !view.apps.length) return <None>No hostel booking is open now. The hostel office opens booking before each session.</None>;
  return (
    <div className="space-y-9">
      {view.apps.length > 0 && <div className="grid items-start gap-4 lg:grid-cols-2">{view.apps.map((a) => <Application key={a.id} a={a} />)}</div>}
      {view.windows.map((w) => <Booking key={w.id} w={w} mine={view.apps.find((x) => x.window_id === w.id)} studentId={studentId} isParent={isParent} />)}
    </div>
  );
}

function Application({ a }: { a: App }) {
  const [at, text] = step(a);
  const toPay = (!!a.booking_bill && a.booking_state !== "paid" && a.booking_state !== "cancelled") || !!a.fee_bill;
  return (
    <Card title={a.window}>
      <div className="space-y-5">
        {at >= 0 && (
          <ol className="flex flex-wrap gap-x-5 gap-y-2">{STEPS.map((s, i) => (i === 1 && at !== 1 ? null : (
            <li key={s} aria-current={i === at ? "step" : undefined} className={`kc-word ${i === at ? "font-semibold" : ""}`}>{i < at || at === 4 ? <Sign kind="ok" size={18} /> : null}{s}</li>)))}</ol>
        )}
        <p className="text-[16px] font-semibold">{text}</p>
        <Facts facts={[["Choices", a.choices.join("; ")], ["Roommate asked for", a.roommate], ["Roommates", a.roommates?.join(", ")],
          ["Booking fee", a.booking_bill && (a.booking_state === "paid" ? "Paid" : a.booking_state === "cancelled" ? "Cancelled" : "To pay")], ["Hostel fee", a.fee_bill && "In Fees"]]} />
        <div className="flex flex-wrap gap-2">
          {toPay && <Btn kind="primary" href="/dashboard/fees">Pay in Fees</Btn>}
          {["submitted", "waitlisted", "allotted", "confirmed"].includes(a.status) && <AskButton label="Withdraw" className="bg-white!" ask="Withdraw this hostel application?" act={() => withdrawHostel(a.id)} />}
        </div>
      </div>
    </Card>
  );
}

function Booking({ w, mine, studentId, isParent }: { w: Win; mine?: App; studentId: number; isParent: boolean }) {
  const may = !w.why_not && w.state === "open" && (!mine || ["submitted", "waitlisted", "withdrawn"].includes(mine.status));
  const applied = !!mine && mine.status !== "withdrawn";
  const form = <Apply w={w} picks={mine?.choice_ids ?? []} studentId={studentId} change={applied} />;
  return (
    <section>
      <div className="mb-3 flex min-h-9 flex-wrap items-center gap-2"><h2 className="t-h2 mr-auto text-ink-900">{w.name}</h2>{may && applied && <PanelButton kind="secondary" size={28} label="Change choices">{form}</PanelButton>}</div>
      {w.why_not && <p className="kc-warn mb-4"><Icon name="warning-circle" size={18} />{w.why_not}</p>}
      <div className={`grid items-start gap-4 ${may && !applied ? "lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)]" : ""}`}>
        {may && !applied && <Card title={isParent ? "Apply for a room" : "Apply"}>{form}</Card>}
        <div className="min-w-0 space-y-4">
          <Facts facts={[[w.state === "upcoming" ? "Opens" : "Open until", when(w.state === "upcoming" ? w.opens_at : w.closes_at)], ["Check in from", w.check_in && day(w.check_in)],
            ["Booking fee", Number(w.booking_fee) > 0 && `${rs(w.booking_fee)}${w.pay_first ? ", to be paid before a room is given" : ""}`], ["Note", w.note]]} />
          <div className="overflow-x-auto"><table className="w-full" aria-label={`Rooms, ${w.name}`}>
            <thead><tr><th scope="col" className="text-left">Hostel</th><th scope="col" className="text-left">Room</th><th scope="col" className="text-right">In a room</th><th scope="col" className="text-right">Fee</th><th scope="col" className="text-right">Seats left</th></tr></thead>
            <tbody>{w.options.map((o) => <tr key={o.id}><th scope="row" className="text-left">{o.hostel}</th><td>{o.label}</td><td className="text-right tabular-nums">{o.sharing}</td><td className="text-right tabular-nums">{rs(o.fee)}</td><td className="text-right tabular-nums">{o.seats_left}</td></tr>)}</tbody>
          </table></div>
        </div>
      </div>
    </section>
  );
}

const ORDER = ["First choice", "Second choice", "Third choice"];
function Apply({ w, picks: first, studentId, change }: { w: Win; picks: number[]; studentId: number; change: boolean }) {
  const router = useRouter();
  const [picks, setPicks] = useState<number[]>(first);
  const [mate, setMate] = useState("");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const chosen = picks.filter((x) => x > 0);
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await applyHostel(studentId, w.id, chosen, mate, note); setMsg(r.ok ? { ok: true, text: r.message ?? "Sent" } : { ok: false, text: r.error }); if (r.ok) router.refresh(); }); }}>
      {Array.from({ length: w.max_choices }, (_, i) => (
        <Fld key={i} label={ORDER[i] ?? `Choice ${i + 1}`} htmlFor={`hb-${w.id}-${i}`}>
          <Select id={`hb-${w.id}-${i}`} required={i === 0} value={picks[i] || ""} onChange={(e) => { const p = Array.from({ length: w.max_choices }, (_, n) => picks[n] ?? 0); p[i] = Number(e.target.value); setPicks(p); }}>
            <option value="">{i === 0 ? "Choose" : "None"}</option>
            {w.options.map((o) => <option key={o.id} value={o.id} disabled={picks.some((x, n) => n !== i && x === o.id)}>{o.hostel}, {o.label}, {rs(o.fee)}</option>)}
          </Select>
        </Fld>
      ))}
      {w.roommates && <Fld label="Roommate's admission or university number" htmlFor={`hb-${w.id}-m`}><Input id={`hb-${w.id}-m`} maxLength={40} value={mate} onChange={(e) => setMate(e.target.value)} /></Fld>}
      <Fld label="Anything the hostel office should know" htmlFor={`hb-${w.id}-n`}><Textarea id={`hb-${w.id}-n`} rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Fld>
      <StateButton type="submit" state={pending ? "working" : "ready"} ready={change ? "Send the new choices" : "Send"} working="Sending" done="Sent" disabled={!chosen.length} />
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
    </form>
  );
}

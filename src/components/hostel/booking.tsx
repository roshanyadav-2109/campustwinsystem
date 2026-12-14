"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/ui/hover-link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/field";
import { applyHostel, withdrawHostel } from "@/app/dashboard/hostel/family-actions";

// Hostel booking on CampusTwin (Eternity Operations 0909): open bookings the student may apply to, room types with fees and seats
// left, up to three choices in order and an optional roommate; then the application's path: Applied, Waiting list #n,
// Room offered, Allotted (room, roommates, check-in day), Checked in. Fees are paid in Fees.
export type BookingView = {
  on: boolean;
  windows: { id: number; name: string; opens_at: string; closes_at: string; check_in: string | null; max_choices: number; roommates: boolean; booking_fee: number;
    pay_first: boolean; note: string | null; state: string; why_not: string | null; applied: boolean;
    options: { id: number; hostel: string; kind: string; sharing: number; label: string; fee: number; seats_left: number }[] }[];
  apps: { id: number; window_id: number; window: string; status: string; rank: number | null; reason: string | null; submitted_at: string; checked_in_at: string | null;
    check_in: string | null; open: boolean; choice_ids: number[]; choices: string[]; roommate: string | null; room: string | null; roommates: string[] | null;
    booking_bill: number | null; booking_state: string | null; fee_bill: number | null }[];
};

const when = (s: string) => new Date(s).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
const day = (s: string) => new Date(`${s}T00:00:00+05:30`).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short" });
const STEPS = ["Applied", "Waiting list", "Room offered", "Allotted", "Checked in"];
type Msg = { ok: boolean; text: string } | null;
const Req = () => <span data-req className="text-down" aria-hidden="true"> *</span>;

function step(a: BookingView["apps"][number]): [number, string] {
  switch (a.status) {
    case "submitted": return [0, "Applied. Rooms are given after booking closes."];
    case "waitlisted": return [1, `On the waiting list${a.rank ? `, number ${a.rank}` : ""}. You are told as soon as a room is free.`];
    case "allotted": return [2, `Room offered: ${a.room ?? ""}. The hostel office will confirm it.`];
    case "confirmed": return [3, `Allotted: ${a.room ?? ""}.${a.check_in ? ` Check in from ${day(a.check_in)}.` : ""}`];
    case "checked_in": return [4, `Checked in: ${a.room ?? ""}${a.checked_in_at ? ` on ${when(a.checked_in_at)}` : ""}.`];
    case "rejected": return [-1, `Not accepted${a.reason ? `: ${a.reason}` : "."}`];
    default: return [-1, "Withdrawn."];
  }
}

export function HostelBooking({ studentId, view, isParent }: { studentId: number; view: BookingView; isParent: boolean }) {
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const [form, setForm] = useState<{ w: number; picks: number[]; mate: string; note: string } | null>(null);
  const done = (r: { ok: true; message?: string } | { ok: false; error: string }) => { setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error }); if (r.ok) { setForm(null); router.refresh(); } };
  if (!view.on) return <Card><CardBody className="text-[13px] text-ink-700">Hostel booking is not used here. Ask the hostel office for a room.</CardBody></Card>;
  const editable = (w: BookingView["windows"][number]) => { const a = view.apps.find((x) => x.window_id === w.id); return !a || ["submitted", "waitlisted", "withdrawn"].includes(a.status); };
  return (
    <div className="space-y-4 text-[13px]">
      {msg && <p role={msg.ok ? "status" : "alert"} className={`font-medium ${msg.ok ? "text-up" : "text-down"}`}>{msg.text}</p>}
      {view.apps.map((a) => {
        const [at, text] = step(a);
        return (
          <Card key={a.id}>
            <CardHeader title={a.window} />
            <CardBody className="space-y-3">
              {at >= 0 && (
                <ol className="flex flex-wrap gap-1.5">
                  {STEPS.map((s, i) => (i === 1 && at !== 1 ? null : (
                    <li key={s} className={`rounded-sm px-2 py-1 text-[12px] ${i === at ? "bg-ink-900 text-white" : i < at ? "bg-[#f4f5f5] text-ink-700" : "border border-hair text-ink-500"}`}>{i === 1 && a.rank ? `Waiting list #${a.rank}` : s}</li>)))}
                </ol>
              )}
              <p className="text-ink-900">{text}</p>
              {a.roommates && a.roommates.length > 0 && <p className="text-ink-700">Roommates: {a.roommates.join(", ")}</p>}
              <p className="text-ink-500">Choices: {a.choices.join("; ")}{a.roommate ? `. Roommate asked: ${a.roommate}` : ""}.</p>
              {(a.booking_bill || a.fee_bill) && (
                <p className="text-ink-700">{a.booking_bill ? `Booking fee: ${a.booking_state === "paid" ? "paid" : a.booking_state === "cancelled" ? "cancelled" : "to pay"}. ` : ""}{a.fee_bill ? "The hostel fee is in Fees. " : ""}
                  {(a.booking_bill && a.booking_state !== "paid" && a.booking_state !== "cancelled") || a.fee_bill ? <Link prefetch={false} href="/dashboard/fees" className="text-[#2a5ee0] hover:underline">Pay in Fees</Link> : null}</p>
              )}
              {["submitted", "waitlisted", "allotted", "confirmed"].includes(a.status) && (
                <button type="button" disabled={pending} className="text-[12px] text-ink-500 hover:text-down"
                  onClick={() => { if (window.confirm("Withdraw this hostel application?")) start(async () => done(await withdrawHostel(a.id))); }}>Withdraw</button>
              )}
            </CardBody>
          </Card>
        );
      })}
      {view.windows.map((w) => {
        const mine = view.apps.find((x) => x.window_id === w.id);
        const f = form?.w === w.id ? form : null;
        return (
          <Card key={w.id}>
            <CardHeader title={w.name} />
            <CardBody className="space-y-3">
              <p className="text-ink-700">{w.state === "upcoming" ? `Opens ${when(w.opens_at)}` : `Open until ${when(w.closes_at)}`}{w.check_in ? `. Check-in from ${day(w.check_in)}` : ""}.
                {Number(w.booking_fee) > 0 ? ` Booking fee ₹${Number(w.booking_fee).toLocaleString("en-IN")}${w.pay_first ? ", to be paid before a room is given" : ""}.` : ""}</p>
              {w.note && <p className="text-ink-500">{w.note}</p>}
              <table className="w-full"><thead><tr className="text-left text-[12px] text-ink-500"><th className="py-1 font-medium">Hostel</th><th className="font-medium">Room</th><th className="text-right font-medium">Fee</th><th className="text-right font-medium">Seats left</th></tr></thead>
                <tbody>{w.options.map((o) => (
                  <tr key={o.id} className="border-t border-hair"><td className="py-1.5">{o.hostel}</td><td>{o.label} <span className="text-ink-500">({o.sharing} a room)</span></td>
                    <td className="text-right">₹{Number(o.fee).toLocaleString("en-IN")}</td><td className="text-right">{o.seats_left}</td></tr>))}</tbody></table>
              {w.why_not ? <p className="text-ink-500">{w.why_not}.</p> : w.state === "open" && editable(w) && !f && (
                <Button size="sm" onClick={() => setForm({ w: w.id, picks: mine?.choice_ids ?? [], mate: "", note: "" })}>{mine && mine.status !== "withdrawn" ? "Change choices" : isParent ? "Apply for a room" : "Apply"}</Button>
              )}
              {f && (
                <div className="space-y-2">
                  {Array.from({ length: w.max_choices }, (_, i) => (
                    <label key={i} className="flex items-center gap-2">Choice {i + 1}{i === 0 && <Req />}
                      <Select required={i === 0} className="h-8 max-w-sm" value={f.picks[i] ?? ""} onChange={(e) => {
                        const p = [...f.picks]; p[i] = Number(e.target.value); setForm({ ...f, picks: p.slice(0, w.max_choices) });
                      }}>
                        <option value="">{i === 0 ? "Choose" : "None"}</option>
                        {w.options.map((o) => <option key={o.id} value={o.id}>{o.hostel}, {o.label} (₹{Number(o.fee).toLocaleString("en-IN")})</option>)}
                      </Select></label>
                  ))}
                  {w.roommates && <label className="flex items-center gap-2">Roommate&apos;s admission or university number<Input className="h-8 max-w-[200px]" maxLength={40} value={f.mate} onChange={(e) => setForm({ ...f, mate: e.target.value })} /></label>}
                  <Textarea className="min-h-12" placeholder="Anything the hostel office should know (optional)" maxLength={300} value={f.note} onChange={(e) => setForm({ ...f, note: e.target.value })} />
                  <div className="flex gap-2">
                    <Button size="sm" disabled={pending || !f.picks.filter((x) => x > 0).length}
                      onClick={() => start(async () => done(await applyHostel(studentId, w.id, f.picks.filter((x) => x > 0), f.mate, f.note)))}>Send</Button>
                    <Button size="sm" variant="ghost" onClick={() => setForm(null)}>Cancel</Button>
                  </div>
                </div>
              )}
            </CardBody>
          </Card>
        );
      })}
      {!view.windows.length && !view.apps.length && <Card><CardBody className="text-[13px] text-ink-700">No hostel booking is open now. The hostel office opens booking before each session.</CardBody></Card>}
    </div>
  );
}

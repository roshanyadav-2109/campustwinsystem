"use client";
// The forms of staff leave, each in the side panel: applying, taking back a request, and deciding one.
import { useId, useState, useTransition } from "react";
import { applyStaffLeave, cancelStaffLeave, decideStaffLeave } from "@/app/dashboard/hr/actions";
import { useClosePanel } from "@/components/student/record-list";
import { Btn, Fld, Input, Note, Select, Textarea } from "@/ui/parts";
import { Checkbox, ConfirmDialog, StateButton } from "@/ui/kit";

export type LeaveTypeOption = { id: number; name: string; code: string; isPaid: boolean; remaining: number };

// The server works out the days and checks the balance; the figures here are only a guide.
export function ApplyLeaveForm({ types }: { types: LeaveTypeOption[] }) {
  const id = useId();
  const [typeId, setTypeId] = useState<number>(types[0]?.id ?? 0);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [halfDay, setHalfDay] = useState(false);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const type = types.find((t) => t.id === typeId);
  const oneDay = !!from && (!to || to === from);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const bad = (text: string) => setMsg({ ok: false, text });
    const last = to || from;
    if (!typeId) return bad("Choose a leave type.");
    if (!from) return bad("Enter the first day of the leave.");
    if (last < from) return bad("The last day cannot be before the first day.");
    if (reason.trim().length < 3) return bad("Give a short reason for the leave.");
    start(async () => {
      const res = await applyStaffLeave({ typeId, fromDate: from, toDate: last, halfDay: halfDay && oneDay, reason });
      if (!res.ok) { bad(res.error); return; }
      setFrom(""); setTo(""); setReason(""); setHalfDay(false); setMsg({ ok: true, text: "Request sent" });
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <Fld label="Type of leave" htmlFor={`${id}-type`} hint={type ? (type.isPaid ? `${type.remaining} ${type.remaining === 1 ? "day" : "days"} left this year` : "Unpaid. Pay is reduced for these days.") : undefined}>
        <Select required id={`${id}-type`} value={typeId} onChange={(e) => setTypeId(Number(e.target.value))}>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select>
      </Fld>
      <div className="grid grid-cols-2 gap-3">
        <Fld label="From" htmlFor={`${id}-from`}><Input required id={`${id}-from`} type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Fld>
        <Fld label="To" htmlFor={`${id}-to`} hint="Empty: one day"><Input id={`${id}-to`} type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></Fld>
      </div>
      <Checkbox label="Half day" help="Only for a single day" checked={halfDay && oneDay} disabled={!oneDay} onChange={(e) => setHalfDay(e.target.checked)} />
      <Fld label="Reason" htmlFor={`${id}-reason`} hint="Sundays are not counted as leave."><Textarea required minLength={3} id={`${id}-reason`} rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Fld>
      <StateButton type="submit" state={pending ? "working" : "ready"} ready="Send request" working="Sending" done="Sent" disabled={!types.length} />
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
    </form>
  );
}

// Take back a request that has not been decided yet.
export function CancelLeaveButton({ id }: { id: number }) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = () => { setError(null); start(async () => { const res = await cancelStaffLeave(id); if (!res.ok) setError(res.error); setAsking(false); }); };
  return (
    <>
      {error && <Note ok={false}>{error}</Note>}
      <Btn kind="danger" onClick={() => setAsking(true)}>Cancel request</Btn>
      <ConfirmDialog open={asking} onClose={() => setAsking(false)} onConfirm={run} busy={pending} title="Cancel this leave request?" confirm="Cancel request" keep="Keep it" />
    </>
  );
}

// Approve or reject a waiting request, with a note to the staff member if there is one.
export function LeaveDecision({ id }: { id: number }) {
  const close = useClosePanel();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const decide = (status: "approved" | "rejected") => { setError(null); start(async () => { const res = await decideStaffLeave(id, status, note); if (res.ok) close(); else setError(res.error); }); };
  return (
    <div className="flex w-full flex-col gap-3">
      <Fld label="Note to them" htmlFor={`dec-${id}`}><Input id={`dec-${id}`} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Fld>
      <div className="flex gap-2"><Btn kind="primary" className="flex-1" disabled={pending} onClick={() => decide("approved")}>Approve</Btn><Btn className="flex-1" disabled={pending} onClick={() => decide("rejected")}>Reject</Btn></div>
      {error && <Note ok={false}>{error}</Note>}
    </div>
  );
}

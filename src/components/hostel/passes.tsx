"use client";
import { StudentName, StudentFace } from "@/ui/student-name";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { passStep, markRoll, setWarden } from "@/app/dashboard/hostel/pass-actions";
import { nowMs } from "@/lib/clock";

type Msg = { ok: boolean; text: string } | null;
const Note = ({ m }: { m: Msg }) => (m ? <p role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</p> : null);
const when = (s: string) => new Date(s).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const STATUS: Record<string, string> = { pending: "Waiting", approved: "Approved", declined: "Declined", cancelled: "Cancelled", out: "Out now", back: "Back" };
export type PassRow = { id: number; student_id: number; kind: string; reason: string; out_at: string; back_by: string; status: string; decision_note: string | null; left_at: string | null; returned_at: string | null; needs_parent?: boolean; parent_ok_at?: string | null; student?: { full_name: string; photo_path?: string | null; gender?: string | null } | null };

// The warden (or office): passes to approve, students to mark out and back.
export function WardenPasses({ passes }: { passes: PassRow[] }) {
  const [note, setNote] = useState<Record<number, string>>({});
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const step = (id: number, s: string) => start(async () => { const r = await passStep(id, s, note[id] ?? ""); setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error }); router.refresh(); });
  const late = (p: PassRow) => p.status === "out" && new Date(p.back_by).getTime() < nowMs();
  return (
    <Card><CardHeader title="Hostel passes" /><CardBody className="space-y-2 text-[13px]">
      <Note m={msg} />
      {passes.length === 0 ? <p className="text-ink-500">No passes waiting or out.</p> : passes.map((p) => (
        <div key={p.id} className="flex flex-wrap items-center gap-2 border-t border-hair pt-2 first:border-0 first:pt-0">
          <StudentName id={p.student_id} name={p.student?.full_name ?? ""}><b>{p.student?.full_name}</b></StudentName><span>{p.kind === "home" ? "Home" : "Outing"}: {p.reason}</span><span className="text-ink-500">{when(p.out_at)} to {when(p.back_by)}</span>
          <span className={late(p) ? "font-medium text-down" : "text-ink-700"}>{late(p) ? "Late" : STATUS[p.status]}</span>
          {p.status === "pending" && <>
            <Input className="h-8 w-44 text-[12px]" aria-label={`Note for ${p.student?.full_name}`} placeholder="Note (needed to decline)" value={note[p.id] ?? ""} onChange={(e) => setNote({ ...note, [p.id]: e.target.value })} />
            <Button size="sm" disabled={pending} onClick={() => step(p.id, "approve")}>Approve</Button>
            <Button size="sm" variant="ghost" disabled={pending || !(note[p.id] ?? "").trim()} onClick={() => step(p.id, "decline")}>Decline</Button></>}
          {p.status === "approved" && <Button size="sm" variant="subtle" disabled={pending} onClick={() => step(p.id, "left")}>Left now</Button>}
          {p.status === "out" && <Button size="sm" variant="subtle" disabled={pending} onClick={() => step(p.id, "back")}>Back now</Button>}
        </div>))}
    </CardBody></Card>
  );
}

// Tonight's roll call: tap the absent; students away on a pass are filled in.
export function RollCall({ hostelId, day, rows }: { hostelId: number; day: string; rows: { student_id: number; student_name: string; room: string; status: string | null; on_pass: boolean }[] }) {
  const [absent, setAbsent] = useState<Set<number>>(new Set(rows.filter((r) => r.status === "absent").map((r) => r.student_id)));
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const marked = rows.some((r) => r.status);
  return (
    <Card><CardHeader title={`Roll call ${marked ? "(taken; you can correct it)" : ""}`} /><CardBody className="space-y-2 text-[13px]">
      <Note m={msg} />
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">{rows.map((r) => (
        <button key={r.student_id} type="button" disabled={r.on_pass} aria-pressed={absent.has(r.student_id)} aria-label={`${r.student_name}: absent`}
          onClick={() => setAbsent((s) => { const n = new Set(s); if (n.has(r.student_id)) n.delete(r.student_id); else n.add(r.student_id); return n; })}
          className={`rounded-sm border px-2 py-1.5 text-left ${r.on_pass ? "border-hair bg-[#f5f5f5] text-ink-500" : absent.has(r.student_id) ? "border-down bg-down text-white" : "border-hair bg-white"}`}>
          <span className="block text-[11px] opacity-70">{r.room}</span><StudentFace id={r.student_id} name={r.student_name} size={24} still /> {r.student_name}{r.on_pass ? " on pass" : ""}</button>))}</div>
      <Button size="sm" disabled={pending || !rows.length} onClick={() => start(async () => { const r = await markRoll(hostelId, day, [...absent]); setMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error }); router.refresh(); })}>Save the roll ({absent.size} absent)</Button>
    </CardBody></Card>
  );
}

export function Wardens({ hostels, staff }: { hostels: { id: number; name: string; warden_staff_id: number | null }[]; staff: { id: number; name: string }[] }) {
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Card><CardHeader title="Wardens" /><CardBody className="space-y-1.5 text-[13px]">
      <Note m={msg} />
      {hostels.map((h) => (
        <div key={h.id} className="flex items-center gap-2"><span className="w-40">{h.name}</span>
          <Select className="h-8 w-56" aria-label={`Warden of ${h.name}`} defaultValue={h.warden_staff_id ?? ""} disabled={pending}
            onChange={(e) => start(async () => { const r = await setWarden(h.id, e.target.value ? Number(e.target.value) : null); setMsg(r.ok ? { ok: true, text: "Warden saved." } : { ok: false, text: r.error }); router.refresh(); })}>
            <option value="">No warden</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></div>))}
    </CardBody></Card>
  );
}

export type LateRow = { id: number; student_id: number; student_name: string; kind: string; out_at: string; back_by: string; returned_at: string | null; late_minutes: number; what: string };
const late = (m: number) => (m >= 120 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);

// The warden: late returns (still out past the time given, outings not back by the end of their day, back late recently).
export function LateReturns({ rows }: { rows: LateRow[] }) {
  if (!rows.length) return null;
  return (
    <Card>
      <CardHeader title={`Late returns (${rows.length})`} />
      <CardBody className="p-0">
        <table className="w-full text-[13px]"><tbody>{rows.map((r) => (
          <tr key={r.id} className="border-t border-hair first:border-t-0">
            <td className="px-4 py-1.5 font-medium"><StudentName id={r.student_id} name={r.student_name} /></td>
            <td className="px-4 py-1.5 text-ink-700">{r.kind === "home" ? "Home" : "Outing"}, due back {when(r.back_by)}</td>
            <td className={`px-4 py-1.5 ${r.what === "back_late" ? "text-ink-700" : "font-medium text-down"}`}>
              {r.what === "not_back_overnight" ? "Outing not back by the end of the day" : r.what === "not_back" ? "Not back yet" : `Back ${when(r.returned_at!)}`}, {late(r.late_minutes)} late</td>
          </tr>))}</tbody></table>
      </CardBody>
    </Card>
  );
}

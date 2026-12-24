"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { rejectChoice, registerCore, approveAll } from "@/app/dashboard/courses/actions";

export type ElectiveRow = { id: number; programme: string; semester: number; group: string; seats: number | null; code: string; name: string; used: number };
export type PendingRow = { id: number; student: string; adm: string; course: string };
export type MyCourse = { id: number; group: string | null; seats: number | null; used: number; status: string | null; code: string; name: string; kind: string; credits: number; needs?: string | null;
  // 0470: timetable clashes, the place on the waiting list, and a registration waiting for its fee
  clash?: string | null; waitPlace?: number | null; pay?: { state: string; amount: number | null; due: string | null; paid: boolean } | null };

function useAct() {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>, after?: () => void) => start(async () => {
    const r = await fn(); setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error ?? "Failed." }); if (r.ok) { after?.(); router.refresh(); }
  });
  return { msg, pending, run };
}
function Msg({ m }: { m: { ok: boolean; text: string } | null }) {
  if (!m) return null;
  return <span role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</span>;
}

// Approvals: course choices waiting (office, or a lead for their programmes). Tick some, or approve all; reject with a reason.
export function ChoiceApprovals({ semesterId, pending: waiting, canApprove, more = false }: { semesterId: number; pending: PendingRow[]; canApprove: boolean; more?: boolean }) {
  const { msg, pending, run } = useAct();
  const [sel, setSel] = useState<Set<number>>(new Set());
  const shown = waiting.slice(0, 200);
  const ids = sel.size ? [...sel] : waiting.map((w) => w.id);
  return (
    <Card>
      <CardHeader title={`Course choices to approve (${more ? "500+" : waiting.length})`}
        action={canApprove ? <span className="flex items-center gap-2"><Msg m={msg} /><Button size="sm" disabled={pending} onClick={() => run(() => approveAll(semesterId, ids), () => setSel(new Set()))}>
          {sel.size ? `Approve ${sel.size}` : "Approve all"}</Button></span> : undefined} />
      <ul className="text-[13px]">
        {canApprove && shown.length > 1 && <li className="flex items-center gap-2 border-b border-hair px-4 py-1.5 text-[12px] text-ink-500">
          <input type="checkbox" aria-label="Select all course choices" checked={shown.every((w) => sel.has(w.id))} onChange={(e) => setSel(e.target.checked ? new Set(shown.map((w) => w.id)) : new Set())} />Select</li>}
        {shown.map((w) => <ChoiceRow key={w.id} w={w} semesterId={semesterId} canApprove={canApprove} on={sel.has(w.id)}
          flip={() => setSel((s) => { const n = new Set(s); if (n.has(w.id)) n.delete(w.id); else n.add(w.id); return n; })} />)}
      </ul>
      {waiting.length > shown.length && <p className="border-t border-hair px-4 py-2 text-[12px] text-ink-500">Showing {shown.length} of {waiting.length}. Approve all covers all {waiting.length}.</p>}
    </Card>
  );
}

function ChoiceRow({ w, semesterId, canApprove, on, flip }: { w: PendingRow; semesterId: number; canApprove: boolean; on: boolean; flip: () => void }) {
  const [reason, setReason] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const { msg, pending, run } = useAct();
  return (
    <li className="flex flex-wrap items-center gap-2 border-b border-hair px-4 py-1.5 last:border-b-0">
      {canApprove && <input type="checkbox" aria-label={`Select ${w.student}, ${w.course}`} checked={on} onChange={flip} />}
      <span className="min-w-0 flex-1"><span className="font-medium text-ink-900">{w.student}</span> <span className="text-ink-500">{w.adm}</span> {w.course}</span>
      {canApprove && !rejecting && <span className="inline-flex gap-1">
        <Button size="sm" variant="ghost" disabled={pending} aria-label={`Approve ${w.student}, ${w.course}`} onClick={() => run(() => approveAll(semesterId, [w.id]))}>Approve</Button>
        <Button size="sm" variant="ghost" disabled={pending} aria-label={`Reject ${w.student}, ${w.course}`} onClick={() => setRejecting(true)}>Reject</Button></span>}
      {rejecting && <span className="inline-flex items-center gap-1">
        <Input autoFocus className="h-8 w-48 text-[12px]" aria-label={`Reason to reject ${w.student}`} placeholder="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
        <Button size="sm" disabled={pending} onClick={() => run(() => rejectChoice(semesterId, w.id, reason))}>Reject</Button>
        <Button size="sm" variant="ghost" onClick={() => setRejecting(false)}>Cancel</Button></span>}
      <Msg m={msg} />
    </li>
  );
}

// Setup (office): add every student's core courses for the semester; running it again adds only what's missing.
export function CoreCourses({ semesterId }: { semesterId: number }) {
  const { msg, pending, run } = useAct();
  return (
    <Card>
      <CardHeader title="Core courses" action={<Msg m={msg} />} />
      <CardBody className="flex flex-wrap items-center gap-3 text-[13px]">
        <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => registerCore(semesterId))}>Register core courses</Button>
        <span className="text-ink-500">Adds only what&apos;s missing.</span>
      </CardBody>
    </Card>
  );
}

// Reports: seats taken in each elective, by programme and choice group.
export function ElectiveSeats({ electives }: { electives: ElectiveRow[] }) {
  if (!electives.length) return <p className="px-4 py-3 text-[13px] text-ink-500">No electives. Add a course with a choice group in Settings, Programmes.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[32rem] text-[13px]"><thead className="text-left text-[12px] text-ink-500"><tr><th className="px-4 py-2 font-medium">Course</th><th className="px-4 py-2 font-medium">Programme</th><th className="px-4 py-2 font-medium">Group</th><th className="px-4 py-2 text-right font-medium">Taken</th></tr></thead>
        <tbody>{electives.map((e) => (
          <tr key={e.id} className="border-t border-hair"><td className="px-4 py-1.5"><b>{e.code}</b> {e.name}</td><td className="px-4 py-1.5">{e.programme} sem {e.semester}</td><td className="px-4 py-1.5">{e.group}</td>
            <td className={`px-4 py-1.5 text-right tabular ${e.seats != null && e.used >= e.seats ? "text-down" : ""}`}>{e.used}{e.seats != null ? ` / ${e.seats}` : ""}</td></tr>))}
        </tbody></table>
    </div>
  );
}

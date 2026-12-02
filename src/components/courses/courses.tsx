"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { rejectChoice, registerCore, chooseCourse, dropCourse, approveAll } from "@/app/dashboard/courses/actions";
import { savePreferences } from "@/app/dashboard/courses/options-actions";
import { joinWaitlist } from "@/app/dashboard/courses/cbcs-actions";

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
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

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
      <span className="min-w-0 flex-1"><span className="font-medium text-ink-900">{w.student}</span> <span className="text-ink-500">{w.adm}</span> · {w.course}</span>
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

export function MyCourses({ semesterId, studentId, courses, locked = false, mode = "choose", prefs = {}, allotted = false, showCredits = true }: { semesterId: number; studentId: number; courses: MyCourse[]; locked?: boolean;
  mode?: "choose" | "preference"; prefs?: Record<string, number[]>; allotted?: boolean; showCredits?: boolean }) {
  const { msg, pending, run } = useAct();
  const core = courses.filter((c) => !c.group);
  const groups = [...new Set(courses.filter((c) => c.group).map((c) => c.group!))];
  const credits = courses.filter((c) => c.status).reduce((n, c) => n + Number(c.credits), 0);
  return (
    <div className="space-y-4">
      {(showCredits || msg) && <p className="text-[13px] text-ink-700">{showCredits ? <><b className="tabular">{credits}</b> credits registered. </> : null}<Msg m={msg} /></p>}
      {core.length > 0 && <Card>
        <CardHeader title="Core courses" action={core.some((c) => c.status) ? undefined : <span className="text-[13px] text-ink-500">Added when you register</span>} />
        <table className="w-full text-[13px]"><tbody>{core.map((c) => (
          <tr key={c.id} className="border-t border-hair first:border-t-0"><td className="w-24 px-4 py-1.5 font-medium">{c.code}</td><td className="px-2 py-1.5">{c.name}</td><td className="px-2 py-1.5 text-right tabular text-ink-500">{Number(c.credits)} cr</td>
            <td className="w-24 px-4 py-1.5 text-right">{c.status === "approved" ? <span className="text-up">Approved</span> : c.status ? <span className="text-ink-700">Registered</span> : null}</td></tr>))}
        </tbody></table>
      </Card>}
      {groups.map((g) => mode === "preference" && !courses.some((c) => c.group === g && c.status) ? (
        <RankGroup key={g} group={g} courses={courses.filter((c) => c.group === g)} saved={prefs[g] ?? []} semesterId={semesterId} studentId={studentId} closed={locked || allotted} />
      ) : (
        <Card key={g}>
          <CardHeader title={`Choose one: ${g}`} action={courses.some((c) => c.group === g && c.status) ? <span className="text-[13px] text-ink-500">Chosen</span> : undefined} />
          <ul>{courses.filter((c) => c.group === g).map((c) => {
            const full = c.seats != null && c.used >= c.seats && !c.status;
            return (
              <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-hair px-4 py-2 text-[13px] last:border-b-0">
                <span className="w-20 font-medium">{c.code}</span>
                <span className="min-w-0 flex-1">{c.name} <span className="tabular text-ink-500">· {Number(c.credits)} cr</span>
                  {c.needs ? <span className="block text-[12px] text-ink-500">Needs {c.needs}</span> : null}
                  {c.clash ? <span className="block text-[12px] text-[#7A4A00]">Clashes with {c.clash}</span> : null}
                  {c.status && c.pay?.state === "provisional" ? <span className="block text-[12px] text-[#7A4A00]">Pay Rs {Number(c.pay.amount ?? 0)}{c.pay.due ? ` by ${c.pay.due.split("-").reverse().join("/")}` : ""} in Fees to keep this seat</span> : null}
                  {c.status && c.pay?.state === "confirmed" ? <span className="block text-[12px] text-ink-500">Fee paid</span> : null}</span>
                {!c.status && c.seats != null && <span className="tabular text-ink-500">{Math.max(c.seats - c.used, 0)} left</span>}
                {c.status ? <>
                  <span className={c.status === "approved" ? "text-up" : "text-ink-900"}>{c.status === "approved" ? "Approved" : "Chosen"}</span>
                  {c.status !== "approved" && !locked && mode === "choose" && <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => dropCourse(semesterId, studentId, c.id))}>Drop</Button>}</>
                  : c.waitPlace ? <span className="text-ink-700">{ordinal(c.waitPlace)} on waiting list</span>
                  : !locked && mode === "choose" && (full
                    ? <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => joinWaitlist(semesterId, studentId, c.id))}>Full: join waiting list</Button>
                    : <Button size="sm" disabled={pending} onClick={() => run(() => chooseCourse(semesterId, studentId, c.id))}>Choose</Button>)}
              </li>
            );
          })}</ul>
        </Card>
      ))}
    </div>
  );
}

// Electives by preference: rank the courses of a choice group (best first); the office allots seats from the rankings.
function RankGroup({ group, courses, saved, semesterId, studentId, closed }: { group: string; courses: MyCourse[]; saved: number[]; semesterId: number; studentId: number; closed: boolean }) {
  const { msg, pending, run } = useAct();
  const [order, setOrder] = useState<number[]>(() => [...saved.filter((id) => courses.some((c) => c.id === id)), ...courses.map((c) => c.id).filter((id) => !saved.includes(id))]);
  const [picked, setPicked] = useState<Set<number>>(() => new Set(saved.length ? saved : courses.map((c) => c.id)));
  const by = new Map(courses.map((c) => [c.id, c]));
  const move = (i: number, d: number) => setOrder((o) => { const n = [...o]; const j = i + d; if (j < 0 || j >= n.length) return o; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const ranked = order.filter((id) => picked.has(id));
  return (
    <Card>
      <CardHeader title={`Rank: ${group}`} action={<Msg m={msg} />} />
      <CardBody className="space-y-2 p-0 pb-3 text-[13px]">
        <p className="px-4 pt-3 text-ink-500">{closed ? "Seats are allotted. Ask the office to change yours." : saved.length ? "Saved. You can change it until seats are allotted." : "First choice on top. Untick courses you won't take."}</p>
        <ol>{order.map((id, i) => { const c = by.get(id)!; const on = picked.has(id); return (
          <li key={id} className={`flex flex-wrap items-center gap-2 border-t border-hair px-4 py-1.5 ${on ? "" : "text-ink-500"}`}>
            <span className="w-6 tabular">{on ? ranked.indexOf(id) + 1 : "-"}</span>
            {!closed && <input type="checkbox" aria-label={`Rank ${c.code}`} checked={on} onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(id); else n.delete(id); return n; })} />}
            <span className="w-20 font-medium">{c.code}</span><span className="flex-1">{c.name} <span className="tabular text-ink-500">· {Number(c.credits)} cr{c.seats != null ? ` · ${c.seats} seats` : ""}</span>{c.needs ? <span className="block text-[12px] text-ink-500">Needs {c.needs}</span> : null}</span>
            {!closed && <span className="inline-flex gap-1">
              <Button size="sm" variant="ghost" aria-label={`Move ${c.code} up`} disabled={i === 0} onClick={() => move(i, -1)}>Up</Button>
              <Button size="sm" variant="ghost" aria-label={`Move ${c.code} down`} disabled={i === order.length - 1} onClick={() => move(i, 1)}>Down</Button></span>}
          </li>); })}</ol>
        {!closed && <div className="px-4"><Button size="sm" disabled={pending || !ranked.length} onClick={() => run(() => savePreferences(semesterId, studentId, group, ranked))}>Save ranking</Button></div>}
      </CardBody>
    </Card>
  );
}

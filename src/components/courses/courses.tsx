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
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) => start(async () => {
    const r = await fn(); setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error ?? "Failed." }); if (r.ok) router.refresh();
  });
  return { msg, pending, run };
}
function Msg({ m }: { m: { ok: boolean; text: string } | null }) {
  if (!m) return null;
  return <span role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</span>;
}

export function CourseOffice({ semesterId, electives, pending: waiting, canEdit, canApprove = canEdit }: { semesterId: number; electives: ElectiveRow[]; pending: PendingRow[]; canEdit: boolean; canApprove?: boolean }) {
  const { msg, pending, run } = useAct();
  return (
    <div className="space-y-4">
      {canEdit && (
        <Card>
          <CardHeader title="Core courses" action={<Msg m={msg} />} />
          <CardBody className="flex flex-wrap items-center gap-3">
            <p className="text-[13px] text-ink-700">Register every student for the core courses of their semester. Running it again only adds what is missing.</p>
            <Button disabled={pending} onClick={() => run(() => registerCore(semesterId))}>Register core courses</Button>
          </CardBody>
        </Card>
      )}
      <Card>
        <CardHeader title="Electives" />
        <CardBody className="p-0">
          {electives.length === 0 ? <p className="px-4 py-3 text-[13px] text-ink-500">No electives yet. Add courses with a choice group in Settings, Programmes and courses.</p> : (
            <table className="w-full text-[13px]"><thead className="bg-[#fafafa] text-left text-ink-500"><tr><th className="px-4 py-2 font-medium">Programme</th><th className="px-4 py-2 font-medium">Sem</th><th className="px-4 py-2 font-medium">Choice group</th><th className="px-4 py-2 font-medium">Course</th><th className="px-4 py-2 text-right font-medium">Taken</th></tr></thead>
              <tbody>{electives.map((e) => (
                <tr key={e.id} className="border-t border-hair"><td className="px-4 py-1.5">{e.programme}</td><td className="px-4 py-1.5">{e.semester}</td><td className="px-4 py-1.5">{e.group}</td><td className="px-4 py-1.5">{e.code} {e.name}</td>
                  <td className={`px-4 py-1.5 text-right tabular ${e.seats != null && e.used >= e.seats ? "text-down" : ""}`}>{e.used}{e.seats != null ? ` / ${e.seats}` : ""}</td></tr>))}
              </tbody></table>
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={`Waiting for approval (${waiting.length})`} action={canApprove && waiting.length > 0 ? <Button size="sm" disabled={pending} onClick={() => run(() => approveAll(semesterId, waiting.map((w) => w.id)))}>Approve all</Button> : undefined} />
        <CardBody className="p-0">
          {waiting.length === 0 ? <p className="px-4 py-3 text-[13px] text-ink-500">Nothing waiting.</p> : (
            <ul>{waiting.slice(0, 200).map((w) => <ChoiceRow key={w.id} w={w} semesterId={semesterId} canApprove={canApprove} />)}</ul>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

export function MyCourses({ semesterId, studentId, courses, locked = false, mode = "choose", prefs = {}, allotted = false }: { semesterId: number; studentId: number; courses: MyCourse[]; locked?: boolean;
  mode?: "choose" | "preference"; prefs?: Record<string, number[]>; allotted?: boolean }) {
  const { msg, pending, run } = useAct();
  const core = courses.filter((c) => !c.group);
  const groups = [...new Set(courses.filter((c) => c.group).map((c) => c.group!))];
  const credits = courses.filter((c) => c.status).reduce((n, c) => n + Number(c.credits), 0);
  return (
    <div className="space-y-4">
      <p className="text-[13px] text-ink-700">{credits} credits registered. <Msg m={msg} /></p>
      <Card>
        <CardHeader title="Core courses" />
        <CardBody className="p-0">
          <table className="w-full text-[13px]"><tbody>{core.map((c) => (
            <tr key={c.id} className="border-t border-hair first:border-t-0"><td className="px-4 py-1.5 font-medium">{c.code}</td><td className="px-4 py-1.5">{c.name}</td><td className="px-4 py-1.5 text-right tabular">{Number(c.credits)} cr</td>
              <td className="px-4 py-1.5">{c.status === "approved" ? <span className="text-up">Registered</span> : c.status ? "Waiting for approval" : <span className="text-ink-500">Added when you register for the semester</span>}</td></tr>))}
          </tbody></table>
        </CardBody>
      </Card>
      {groups.map((g) => mode === "preference" && !courses.some((c) => c.group === g && c.status) ? (
        <RankGroup key={g} group={g} courses={courses.filter((c) => c.group === g)} saved={prefs[g] ?? []} semesterId={semesterId} studentId={studentId} closed={locked || allotted} />
      ) : (
        <Card key={g}>
          <CardHeader title={`Choose one: ${g}`} />
          <CardBody className="p-0">
            <ul>{courses.filter((c) => c.group === g).map((c) => {
              const full = c.seats != null && c.used >= c.seats && !c.status;
              return (
                <li key={c.id} className="flex flex-wrap items-center gap-3 border-b border-hair px-4 py-2 text-[13px] last:border-b-0">
                  <span className="w-20 font-medium">{c.code}</span><span className="flex-1">{c.name} · {Number(c.credits)} credits{c.needs ? <span className="block text-[12px] text-ink-500">Needs {c.needs}</span> : null}
                    {c.clash ? <span className="block text-[12px] text-[#7A4A00]">Timetable clash with {c.clash}</span> : null}
                    {c.status && c.pay?.state === "provisional" ? <span className="block text-[12px] text-[#7A4A00]">Provisional: pay Rs {Number(c.pay.amount ?? 0)}{c.pay.due ? ` by ${c.pay.due.split("-").reverse().join("/")}` : ""} in Fees to confirm your seat</span> : null}
                    {c.status && c.pay?.state === "confirmed" ? <span className="block text-[12px] text-up">Fee paid, seat confirmed</span> : null}</span>
                  <span className="text-ink-500">{c.seats != null ? `${Math.max(c.seats - c.used, 0)} seats left` : ""}</span>
                  {c.status ? <>
                    <span className="text-up">{c.status === "approved" ? "Registered" : "Chosen, waiting for approval"}</span>
                    {c.status !== "approved" && !locked && mode === "choose" && <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => dropCourse(semesterId, studentId, c.id))}>Drop</Button>}</>
                    : c.waitPlace ? <span className="text-ink-700">Number {c.waitPlace} on the waiting list</span>
                    : !locked && mode === "choose" && (full
                      ? <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => joinWaitlist(semesterId, studentId, c.id))}>Full: join the waiting list</Button>
                      : <Button size="sm" disabled={pending} onClick={() => run(() => chooseCourse(semesterId, studentId, c.id))}>Choose</Button>)}
                </li>
              );
            })}</ul>
          </CardBody>
        </Card>
      ))}
    </div>
  );
}

function ChoiceRow({ w, semesterId, canApprove }: { w: PendingRow; semesterId: number; canApprove: boolean }) {
  const [reason, setReason] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const { msg, pending, run } = useAct();
  return (
    <li className="flex flex-wrap items-center gap-2 border-b border-hair px-4 py-1.5 text-[13px] last:border-b-0">
      <span>{w.student} <span className="text-ink-500">{w.adm}</span>: {w.course}</span>
      {canApprove && !rejecting && <span className="ml-auto inline-flex gap-1">
        <Button size="sm" variant="ghost" disabled={pending} aria-label={`Approve ${w.student}, ${w.course}`} onClick={() => run(() => approveAll(semesterId, [w.id]))}>Approve</Button>
        <Button size="sm" variant="ghost" disabled={pending} aria-label={`Reject ${w.student}, ${w.course}`} onClick={() => setRejecting(true)}>Reject</Button></span>}
      {rejecting && <span className="ml-auto inline-flex items-center gap-1">
        <Input className="h-8 w-56 text-[12px]" aria-label={`Reason to reject ${w.student}`} placeholder="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
        <Button size="sm" disabled={pending} onClick={() => run(() => rejectChoice(semesterId, w.id, reason))}>Reject</Button>
        <Button size="sm" variant="ghost" onClick={() => setRejecting(false)}>Cancel</Button></span>}
      <Msg m={msg} />
    </li>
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
      <CardHeader title={`Rank your choices: ${group}`} action={<Msg m={msg} />} />
      <CardBody className="space-y-2 p-0 pb-3 text-[13px]">
        <p className="px-4 pt-3 text-ink-700">{closed ? "Seats are allotted; ask the office to change yours." : saved.length ? "Your ranking is saved. You can change it until seats are allotted." : "Put the course you want most first. Seats are given from these rankings; untick a course you would not take."}</p>
        <ol>{order.map((id, i) => { const c = by.get(id)!; const on = picked.has(id); return (
          <li key={id} className={`flex flex-wrap items-center gap-2 border-t border-hair px-4 py-1.5 ${on ? "" : "text-ink-500"}`}>
            <span className="w-6 tabular">{on ? ranked.indexOf(id) + 1 : "-"}</span>
            {!closed && <input type="checkbox" aria-label={`Rank ${c.code}`} checked={on} onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(id); else n.delete(id); return n; })} />}
            <span className="w-20 font-medium">{c.code}</span><span className="flex-1">{c.name} · {Number(c.credits)} credits{c.seats != null ? ` · ${c.seats} seats` : ""}{c.needs ? <span className="block text-[12px] text-ink-500">Needs {c.needs}</span> : null}</span>
            {!closed && <span className="inline-flex gap-1">
              <Button size="sm" variant="ghost" aria-label={`Move ${c.code} up`} disabled={i === 0} onClick={() => move(i, -1)}>Up</Button>
              <Button size="sm" variant="ghost" aria-label={`Move ${c.code} down`} disabled={i === order.length - 1} onClick={() => move(i, 1)}>Down</Button></span>}
          </li>); })}</ol>
        {!closed && <div className="px-4"><Button size="sm" disabled={pending || !ranked.length} onClick={() => run(() => savePreferences(semesterId, studentId, group, ranked))}>Save my ranking</Button></div>}
      </CardBody>
    </Card>
  );
}

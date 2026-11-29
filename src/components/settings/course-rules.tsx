"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { setSharedSeats, addPrerequisite, removePrerequisite } from "@/app/dashboard/settings/programmes/actions";

export type CourseOpt = { id: number; code: string; name: string; shared_seat_limit: number | null; programmes: string[] };
export type Prereq = { id: number; course_id: number; needs_course_id: number; kind: "passed" | "taken" };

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

// Prerequisites ("B needs A passed / taken") and one seat limit shared by every programme offering a course.
export function CourseRules({ courses, prereqs, canEdit }: { courses: CourseOpt[]; prereqs: Prereq[]; canEdit: boolean }) {
  const { msg, pending, run } = useAct();
  const [course, setCourse] = useState(0);
  const [needs, setNeeds] = useState(0);
  const [kind, setKind] = useState<"passed" | "taken">("passed");
  const [seats, setSeats] = useState<Record<number, string>>({});
  const by = new Map(courses.map((c) => [c.id, c]));
  const shared = courses.filter((c) => c.programmes.length > 1 || c.shared_seat_limit != null);
  if (!courses.length) return null;
  return (
    <Card>
      <CardHeader title="Prerequisites and shared seats" action={<Msg m={msg} />} />
      <CardBody className="space-y-4 text-[13px]">
        <div className="space-y-2">
          <p className="text-ink-700">A student cannot choose a course without its prerequisites (the office can still register them). Core courses with a missing prerequisite are flagged on the registration board, and only the office or principal can approve that slip.</p>
          {prereqs.length > 0 && <ul className="space-y-1">{prereqs.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2">
              <span><b>{by.get(p.course_id)?.code}</b> needs <b>{by.get(p.needs_course_id)?.code}</b> {p.kind === "passed" ? "passed" : "taken (a result or a registration)"}</span>
              {canEdit && <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => removePrerequisite(p.id))}>Remove</Button>}
            </li>))}</ul>}
          {canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              <Select className="h-9 w-56 text-[13px]" aria-label="Course" value={course} onChange={(e) => setCourse(Number(e.target.value))}>
                <option value={0}>Course</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.code} {c.name}</option>)}</Select>
              <span>needs</span>
              <Select className="h-9 w-56 text-[13px]" aria-label="Needs course" value={needs} onChange={(e) => setNeeds(Number(e.target.value))}>
                <option value={0}>Course needed</option>{courses.filter((c) => c.id !== course).map((c) => <option key={c.id} value={c.id}>{c.code} {c.name}</option>)}</Select>
              <Select className="h-9 w-32 text-[13px]" aria-label="Passed or taken" value={kind} onChange={(e) => setKind(e.target.value as "passed" | "taken")}>
                <option value="passed">passed</option><option value="taken">taken</option></Select>
              <Button size="sm" disabled={pending || !course || !needs} onClick={() => run(() => addPrerequisite(course, needs, kind), () => { setCourse(0); setNeeds(0); })}>Add</Button>
            </div>
          )}
        </div>
        <div className="space-y-2">
          <p className="text-ink-700">A course offered by several programmes (add it to each programme with the same code) can have one seat limit for all of them together.</p>
          {shared.length === 0 ? <p className="text-ink-500">No course is offered by more than one programme yet.</p> : (
            <table className="w-full"><tbody>{shared.map((c) => (
              <tr key={c.id} className="border-t border-hair">
                <td className="py-1.5 pr-3"><b>{c.code}</b> {c.name}</td><td className="py-1.5 pr-3 text-ink-500">{c.programmes.join(", ")}</td>
                <td className="py-1.5 text-right">{canEdit ? <span className="inline-flex items-center gap-1">
                  <Input className="h-8 w-20 text-right text-[12px]" aria-label={`Shared seats for ${c.code}`} placeholder="No limit" value={seats[c.id] ?? (c.shared_seat_limit == null ? "" : String(c.shared_seat_limit))} onChange={(e) => setSeats({ ...seats, [c.id]: e.target.value })} />
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => setSharedSeats(c.id, seats[c.id] ?? (c.shared_seat_limit == null ? "" : String(c.shared_seat_limit))))}>Save</Button></span>
                  : c.shared_seat_limit != null ? `${c.shared_seat_limit} seats in all` : "Each programme's own limit"}</td>
              </tr>))}</tbody></table>
          )}
        </div>
      </CardBody>
    </Card>
  );
}

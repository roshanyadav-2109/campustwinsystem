"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { applySupplementary } from "@/app/dashboard/supplementary/actions";

function useAct() {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string; id?: number }>, after?: (id?: number) => void) => start(async () => {
    const r = await fn(); setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error ?? "Failed." }); if (r.ok) { after?.(r.id); router.refresh(); }
  });
  return { msg, pending, run };
}
function Msg({ m }: { m: { ok: boolean; text: string } | null }) {
  if (!m) return null;
  return <span role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</span>;
}
const n = (v: number | null | undefined) => (v == null ? "-" : Number.isInteger(Number(v)) ? String(Number(v)) : Number(v).toFixed(2));

// A student's (or parent's) view: open backlogs with Apply, what they applied for, outcomes, current standing.
export function MyBacklogs({ studentId, backlogs, attempts, open, applied, standing }: {
  studentId: number;
  backlogs: { course_id: number; semester_id: number; course_code: string; course_name: string; semester_no: number | null; attempts: number; last_grade: string }[];
  attempts: { code: string; name: string; attempt: number; grade: string; passed: boolean }[];
  open: { session_id: number; session_name: string; for_semester_id: number | null; fee_per_course: number | null; registration_closes: string | null; kind?: string; all_semesters?: boolean; course_ids?: number[] | null }[];
  applied: { id: number; session_id: number; session_name: string; course_id: number; course_code: string; status: string; fee_due: number | null }[];
  standing: { cgpa: number | null; credits_earned: number; backlogs: number } | null;
}) {
  const { msg, pending, run } = useAct();
  if (!backlogs.length && !attempts.length && !applied.length) return null;
  return (
    <Card>
      <CardHeader title={backlogs.length ? `Backlogs (${backlogs.length})` : "Supplementary results"} action={<Msg m={msg} />} />
      <CardBody className="space-y-2 text-[13px]">
        {standing && <p className="text-ink-700">Now: CGPA <b>{n(standing.cgpa)}</b>, {n(standing.credits_earned)} credits earned, {standing.backlogs} backlog{standing.backlogs === 1 ? "" : "s"}. Issued grade cards don&apos;t change.</p>}
        {backlogs.map((b) => {
          const mine = applied.find((a) => a.course_id === b.course_id && a.status === "registered");
          const sess = open.find((o) => o.kind !== "improvement" && (o.for_semester_id === b.semester_id || (o.all_semesters && (o.course_ids ?? []).includes(b.course_id))));
          return (
            <div key={b.course_code} className="flex flex-wrap items-center gap-2">
              <span className="text-down"><b>{b.course_code}</b> {b.course_name}{b.semester_no ? `, semester ${b.semester_no}` : ""}: {b.last_grade === "Ab" ? "absent" : "not passed"} after {b.attempts} attempt{b.attempts > 1 ? "s" : ""}</span>
              {mine ? <span className="text-ink-700">Applied for {mine.session_name}{mine.fee_due ? `, fee Rs ${n(mine.fee_due)} due` : ""}</span>
                : sess ? <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => applySupplementary(sess.session_id, studentId, b.course_id))}>
                    Apply for {sess.session_name}{sess.fee_per_course ? ` (Rs ${n(sess.fee_per_course)})` : ""}</Button> : null}
            </div>
          );
        })}
        {attempts.map((a) => <p key={`${a.code}-${a.attempt}`} className={a.passed ? "text-up" : "text-ink-700"}><b>{a.code}</b> {a.name}: attempt {a.attempt}, {a.passed ? `passed with ${a.grade}` : a.grade === "Ab" ? "absent" : "not passed"}</p>)}
      </CardBody>
    </Card>
  );
}

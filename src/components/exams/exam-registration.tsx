"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { saveExamRegistration, examRegistrationSummary, registerEveryone, registerMe, applyBacklog, type RegSummary, type Offer } from "@/app/dashboard/exam-timetable/registration-actions";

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
const dmy = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");
const hm = (t: string) => t.slice(0, 5);
const rs = (v: number | null) => (v == null ? "" : `Rs ${Number(v)}`);

// The exam department: does this regular exam take registrations, the fee, the closing date, and who has registered.
export function ExamRegistrationSettings({ sessionId, on, fee, closes }: { sessionId: number; on: boolean; fee: number | null; closes: string | null }) {
  const [needs, setNeeds] = useState(on);
  const [f, setF] = useState(fee == null ? "" : String(Number(fee)));
  const [c, setC] = useState(closes ?? "");
  const [rows, setRows] = useState<RegSummary[] | null>(null);
  const { msg, pending, run } = useAct();
  useEffect(() => {
    if (!on) return;
    let live = true;
    examRegistrationSummary(sessionId).then((r) => { if (live) setRows(r.ok ? r.rows : []); });
    return () => { live = false; };
  }, [sessionId, on, msg]);
  const total = rows?.reduce((a, r) => ({ e: a.e + r.eligible, g: a.g + r.registered, u: a.u + r.fee_unpaid }), { e: 0, g: 0, u: 0 });
  return (
    <Card>
      <CardHeader title="Exam registration" action={<Msg m={msg} />} />
      <CardBody className="space-y-3 text-[13px]">
        <label className="flex items-center gap-2"><input type="checkbox" checked={needs} onChange={(e) => setNeeds(e.target.checked)} />
          Students must register for this exam (only registered students get hall tickets and seats)</label>
        {needs && (
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-[12px] text-ink-700">Exam fee per student, Rs (optional)<Input className="mt-0.5 h-9 w-28 text-[13px]" value={f} onChange={(e) => setF(e.target.value)} /></label>
            <label className="text-[12px] text-ink-700">Registration closes<Input type="date" className="mt-0.5 h-9 text-[13px]" value={c} onChange={(e) => setC(e.target.value)} /></label>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={pending} onClick={() => run(() => saveExamRegistration(sessionId, needs, f, c))}>Save</Button>
          {on && <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => registerEveryone(sessionId))}>Register every student</Button>}
        </div>
        {on && rows && (rows.length ? (
          <table className="w-full text-[13px]">
            <thead><tr className="text-left text-[12px] text-ink-500"><th className="py-1 pr-3 font-medium">Class</th><th className="py-1 pr-3 text-right font-medium">Students</th><th className="py-1 pr-3 text-right font-medium">Registered</th><th className="py-1 text-right font-medium">Fee unpaid</th></tr></thead>
            <tbody>
              {rows.map((r) => <tr key={r.class_id} className="border-t border-hair"><td className="py-1 pr-3">{r.class_name}</td><td className="py-1 pr-3 text-right tabular">{r.eligible}</td><td className="py-1 pr-3 text-right tabular">{r.registered}</td><td className="py-1 text-right tabular">{r.fee_unpaid}</td></tr>)}
              {total && rows.length > 1 && <tr className="border-t border-hair font-medium"><td className="py-1 pr-3">All</td><td className="py-1 pr-3 text-right tabular">{total.e}</td><td className="py-1 pr-3 text-right tabular">{total.g}</td><td className="py-1 text-right tabular">{total.u}</td></tr>}
            </tbody>
          </table>
        ) : <p className="text-ink-500">Add papers for the classes first; their students can then register.</p>)}
      </CardBody>
    </Card>
  );
}

// A student's (or parent's) exam period: each open exam, its papers, which are theirs, with Register and Apply.
export function MyExamPeriod({ studentId, name, offers }: { studentId: number; name?: string; offers: Offer[] }) {
  const { msg, pending, run } = useAct();
  const [showAll, setShowAll] = useState<Record<number, boolean>>({});
  const sessions = [...new Map(offers.map((o) => [o.session_id, o])).values()];
  if (!sessions.length) return null;
  return (
    <Card>
      <CardHeader title={`Exam registration${name ? `: ${name}` : ""}`} action={<Msg m={msg} />} />
      <CardBody className="space-y-4 text-[13px]">
        {sessions.map((s) => {
          const rows = offers.filter((o) => o.session_id === s.session_id);
          const mine = rows.filter((o) => o.mine);
          const others = rows.filter((o) => !o.mine);
          const backlogs = mine.filter((o) => o.mine === "backlog");
          return (
            <div key={s.session_id} className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <b>{s.session_name}</b>
                <span className="text-ink-500">{s.kind === "regular" ? "Regular exam" : s.kind === "improvement" ? "Improvement exam" : "Supplementary (backlog) exam"}
                  {s.closes ? `, registration closes ${dmy(s.closes)}` : ""}{s.fee ? `, fee ${rs(s.fee)}${s.kind === "regular" ? "" : " a course"}` : ""}</span>
                {s.kind === "regular" && (s.registered
                  ? <span className="font-medium text-up">Registered</span>
                  : <Button size="sm" disabled={pending} onClick={() => run(() => registerMe(s.session_id, studentId))}>Register for this exam</Button>)}
              </div>
              {s.kind !== "regular" && backlogs.length > 0 && (
                <p className="text-down">You have {backlogs.length} backlog{backlogs.length > 1 ? "s" : ""} with a paper in this exam.</p>
              )}
              {mine.length > 0 ? (
                <table className="w-full">
                  <tbody>{mine.map((o) => (
                    <tr key={`${o.session_id}-${o.course_id}-${o.exam_date}-${o.starts_at}`} className="border-t border-hair">
                      <td className="py-1 pr-3 tabular">{dmy(o.exam_date)}</td><td className="py-1 pr-3 tabular">{hm(o.starts_at)} to {hm(o.ends_at)}</td>
                      <td className="py-1 pr-3"><b>{o.course_code}</b> {o.course_name}</td>
                      <td className="py-1 text-right">
                        {o.mine === "applied" ? <span className="text-up">Applied</span>
                          : o.mine === "regular" ? <span className="text-ink-500">Your paper</span>
                          : o.mine === "repeat" ? <span className="text-ink-500">{s.kind === "regular" ? "Course you are taking again" : "Taking this course again: no supplementary"}</span>
                          : o.mine === "backlog" && o.course_id ? <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => applyBacklog(s.session_id, studentId, o.course_id!))}>Apply (backlog)</Button>
                          : o.mine === "improve" ? <span className="text-ink-500">Can improve: apply from Results</span> : null}
                      </td>
                    </tr>))}
                  </tbody>
                </table>
              ) : <p className="text-ink-500">None of your courses has a paper in this exam.</p>}
              {others.length > 0 && (
                <div>
                  <button type="button" className="text-[12px] text-[#0F6CBD] underline" onClick={() => setShowAll((x) => ({ ...x, [s.session_id]: !x[s.session_id] }))}>
                    {showAll[s.session_id] ? "Hide" : "Show"} the other {others.length} papers of this exam</button>
                  {showAll[s.session_id] && (
                    <ul className="mt-1 text-[12px] text-ink-700">{others.map((o) => <li key={`${o.course_id}-${o.exam_date}-${o.starts_at}`}>{dmy(o.exam_date)} {hm(o.starts_at)}: {o.course_code} {o.course_name}</li>)}</ul>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </CardBody>
    </Card>
  );
}

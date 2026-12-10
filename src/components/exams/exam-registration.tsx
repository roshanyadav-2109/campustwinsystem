"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/field";
import { saveExamRegistration, examRegistrationSummary, registerEveryone, registerMe, applyBacklog, saveLateWindows, askLateRegistration, registerLateByOffice,
  type RegSummary, type Offer, type ExamWindow } from "@/app/dashboard/exam-timetable/registration-actions";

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
export function ExamRegistrationSettings({ sessionId, on, fee, closes, late }: { sessionId: number; on: boolean; fee: number | null; closes: string | null;
  late: { lateUntil: string | null; lateFine: number | null; superUntil: string | null; superFine: number | null } }) {
  const [needs, setNeeds] = useState(on);
  const [f, setF] = useState(fee == null ? "" : String(Number(fee)));
  const [c, setC] = useState(closes ?? "");
  const [lu, setLu] = useState(late.lateUntil ?? "");
  const [lf, setLf] = useState(late.lateFine == null ? "" : String(Number(late.lateFine)));
  const [su, setSu] = useState(late.superUntil ?? "");
  const [sf, setSf] = useState(late.superFine == null ? "" : String(Number(late.superFine)));
  const [adm, setAdm] = useState("");
  const [why, setWhy] = useState("");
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
          Students must register (only they get hall tickets and seats)</label>
        {needs && (
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-[12px] text-ink-700">Exam fee per student, Rs (optional)<Input className="mt-0.5 h-9 w-28 text-[13px]" value={f} onChange={(e) => setF(e.target.value)} /></label>
            <label className="text-[12px] text-ink-700">Registration closes<Input type="date" className="mt-0.5 h-9 text-[13px]" value={c} onChange={(e) => setC(e.target.value)} /></label>
          </div>
        )}
        {needs && c && (
          <div className="space-y-1.5">
            <p className="text-[12px] text-ink-500">After the closing date (optional): a late window with a fine, then a very late window with a bigger fine that the principal or the Controller of Examinations approves.</p>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-[12px] text-ink-700">Late till<Input type="date" required={!!lf} className="mt-0.5 h-9 text-[13px]" value={lu} min={c} onChange={(e) => setLu(e.target.value)} /></label>
              <label className="text-[12px] text-ink-700">Late fine, Rs<Input required={!!lu} inputMode="decimal" className="mt-0.5 h-9 w-24 text-[13px]" value={lf} onChange={(e) => setLf(e.target.value)} /></label>
              <label className="text-[12px] text-ink-700">Very late till<Input type="date" required={!!sf} className="mt-0.5 h-9 text-[13px]" value={su} min={lu || c} onChange={(e) => setSu(e.target.value)} /></label>
              <label className="text-[12px] text-ink-700">Very late fine, Rs<Input required={!!su} inputMode="decimal" className="mt-0.5 h-9 w-24 text-[13px]" value={sf} onChange={(e) => setSf(e.target.value)} /></label>
            </div>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={pending} onClick={() => run(async () => {
            const a = await saveExamRegistration(sessionId, needs, f, c);
            if (!a.ok || !needs || !c) return a;
            const b = await saveLateWindows(sessionId, lu, lf, su, sf);
            return b.ok ? a : b;
          })}>Save</Button>
          {on && <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => registerEveryone(sessionId))}>Register every student</Button>}
        </div>
        {on && closes && (
          <div className="space-y-1.5 border-t border-hair pt-3">
            <p className="font-medium">Register one student after the last date</p>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-[12px] text-ink-700">Admission no.<Input required className="mt-0.5 h-9 w-36 text-[13px]" value={adm} onChange={(e) => setAdm(e.target.value)} /></label>
              <label className="min-w-[16rem] flex-1 text-[12px] text-ink-700">Reason (kept in the log)<Input required className="mt-0.5 h-9 text-[13px]" maxLength={500} value={why} onChange={(e) => setWhy(e.target.value)} /></label>
              <Button size="sm" variant="subtle" disabled={pending || !adm.trim() || why.trim().length < 2}
                onClick={() => run(() => registerLateByOffice(sessionId, adm, why), () => { setAdm(""); setWhy(""); })}>Register</Button>
            </div>
            <p className="text-[12px] text-ink-500">The fine of the window that applies is billed with the exam fee.</p>
          </div>
        )}
        {on && rows && (rows.length ? (
          <table className="w-full text-[13px]">
            <thead><tr className="text-left text-[12px] text-ink-500"><th className="py-1 pr-3 font-medium">Class</th><th className="py-1 pr-3 text-right font-medium">Students</th><th className="py-1 pr-3 text-right font-medium">Registered</th><th className="py-1 text-right font-medium">Fee unpaid</th></tr></thead>
            <tbody>
              {rows.map((r) => <tr key={r.class_id} className="border-t border-hair"><td className="py-1 pr-3">{r.class_name}</td><td className="py-1 pr-3 text-right tabular">{r.eligible}</td><td className="py-1 pr-3 text-right tabular">{r.registered}</td><td className="py-1 text-right tabular">{r.fee_unpaid}</td></tr>)}
              {total && rows.length > 1 && <tr className="border-t border-hair font-medium"><td className="py-1 pr-3">All</td><td className="py-1 pr-3 text-right tabular">{total.e}</td><td className="py-1 pr-3 text-right tabular">{total.g}</td><td className="py-1 text-right tabular">{total.u}</td></tr>}
            </tbody>
          </table>
        ) : <p className="text-ink-500">Add papers first, then students can register.</p>)}
      </CardBody>
    </Card>
  );
}

// A student's (or parent's) exam period: each open exam, its papers, which are theirs, with Register and Apply.
export function MyExamPeriod({ studentId, name, offers, windows = [] }: { studentId: number; name?: string; offers: Offer[]; windows?: ExamWindow[] }) {
  const { msg, pending, run } = useAct();
  const [showAll, setShowAll] = useState<Record<number, boolean>>({});
  const [why, setWhy] = useState<Record<number, string>>({});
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
                {s.kind === "regular" && (() => {
                  const w = windows.find((x) => x.session_id === s.session_id);
                  if (s.registered) return <span className="font-medium text-up">Registered{w?.reg_fine ? ` (late fine ${rs(w.reg_fine)})` : ""}</span>;
                  if (!w || w.tier === "normal") return <Button size="sm" disabled={pending} onClick={() => run(() => registerMe(s.session_id, studentId))}>Register for this exam</Button>;
                  if (w.tier === "late") return <Button size="sm" disabled={pending} onClick={() => run(() => registerMe(s.session_id, studentId))}>Register late (fine {rs(w.fine)})</Button>;
                  return null;
                })()}
              </div>
              {s.kind === "regular" && !s.registered && (() => {
                const w = windows.find((x) => x.session_id === s.session_id);
                if (!w || w.tier === "normal") return null;
                if (w.tier === "late") return <p className="text-down">Late registration till {dmy(w.until_day)}: a fine of {rs(w.fine)} is added to the exam fee.</p>;
                if (w.request_status === "pending") return <p className="text-ink-700">Very late request sent: waiting for approval (fine {rs(w.fine)}).</p>;
                if (w.tier === "closed") return <p className="text-down">Registration is closed.{w.request_status === "rejected" && w.request_note ? ` Not approved: ${w.request_note}` : ""}</p>;
                return (
                  <div className="space-y-1.5 rounded-sm border border-hair p-2.5">
                    <p className="text-down">Very late till {dmy(w.until_day)}: needs the approval of the principal or the Controller of Examinations; fine {rs(w.fine)} with the exam fee.</p>
                    {w.request_status === "rejected" && w.request_note && <p className="text-ink-700">Last request not approved: {w.request_note}</p>}
                    <label className="block text-[12px] text-ink-700">Why are you late?<Textarea required rows={2} maxLength={500} className="mt-0.5 text-[13px]"
                      value={why[s.session_id] ?? ""} onChange={(e) => setWhy((x) => ({ ...x, [s.session_id]: e.target.value }))} /></label>
                    <Button size="sm" disabled={pending || (why[s.session_id] ?? "").trim().length < 2}
                      onClick={() => run(() => askLateRegistration(s.session_id, studentId, why[s.session_id] ?? ""), () => setWhy((x) => ({ ...x, [s.session_id]: "" })))}>Ask to register</Button>
                  </div>
                );
              })()}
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
              ) : <p className="text-ink-500">None of your courses has a paper here.</p>}
              {others.length > 0 && (
                <div>
                  <button type="button" className="text-[12px] text-[#2a5ee0] underline" onClick={() => setShowAll((x) => ({ ...x, [s.session_id]: !x[s.session_id] }))}>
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

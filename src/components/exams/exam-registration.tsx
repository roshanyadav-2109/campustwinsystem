"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { saveExamRegistration, examRegistrationSummary, registerEveryone, saveLateWindows, registerLateByOffice, type RegSummary } from "@/app/dashboard/exam-timetable/registration-actions";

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

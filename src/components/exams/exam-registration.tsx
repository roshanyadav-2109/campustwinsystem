"use client";
// Exam registration of one regular exam: how many of each class have registered, and the exam department's rules at the side.
// Off: every student sits. On: only those who register get a hall ticket and a seat. Same actions and rules as before.
import { useEffect, useState } from "react";
import { saveExamRegistration, examRegistrationSummary, registerEveryone, saveLateWindows, registerLateByOffice, type RegSummary } from "@/app/dashboard/exam-timetable/registration-actions";
import tb from "@/components/teacher/teacher.module.css";
import { Btn, Empty, Fld, Input, inr } from "@/ui/parts";
import { Bar, Checkbox, ConfirmDialog, Insight, InsightRow, SidePanel } from "@/ui/kit";
import { useAct } from "./desk-parts";
import { day, num } from "./fmt";

type Late = { lateUntil: string | null; lateFine: number | null; superUntil: string | null; superFine: number | null };
type Props = { sessionId: number; on: boolean; fee: number | null; closes: string | null; late: Late };

export function ExamRegistrationSettings(p: Props) {
  const { sessionId, on, closes } = p;
  const [rows, setRows] = useState<RegSummary[] | null>(null);
  const [panel, setPanel] = useState<"rules" | "one" | null>(null);
  const [asking, setAsking] = useState(false);
  const [tick, setTick] = useState(0);
  const { pending, run, note, setMsg } = useAct();
  const again = () => setTick((n) => n + 1);
  useEffect(() => {
    if (!on) return;
    let live = true;
    examRegistrationSummary(sessionId).then((r) => { if (live) setRows(r.ok ? r.rows : []); });
    return () => { live = false; };
  }, [sessionId, on, tick]);
  const t = (rows ?? []).reduce((a, r) => ({ e: a.e + r.eligible, g: a.g + r.registered, u: a.u + r.fee_unpaid }), { e: 0, g: 0, u: 0 });
  const open = (x: "rules" | "one") => { setMsg(null); setPanel(x); };
  return (
    <section aria-label="Exam registration">
      {!on ? <Empty icon="exams" title="Registration is off" line="Every student sits this exam" action={<Btn onClick={() => open("rules")}>Registration rules</Btn>} /> : <>
        {rows && rows.length > 0 && (
          <InsightRow>
            <Insight title="Registered" figure={num(t.g)} word={`of ${num(t.e)} students`}><Bar pct={t.e ? (t.g / t.e) * 100 : 0} label={`${t.g} of ${t.e} registered`} /></Insight>
            <Insight title="Not registered" figure={num(t.e - t.g)} />
            {p.fee != null && <Insight title="Fee unpaid" figure={num(t.u)} word={`${inr(Number(p.fee))} each`} />}
            <Insight title="Closes" word={closes ? day(closes) : "No last date"}>{p.late.lateUntil && <span>Late until {day(p.late.lateUntil)}</span>}</Insight>
          </InsightRow>
        )}
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Btn size={28} onClick={() => open("rules")}>Registration rules</Btn>
          <Btn size={28} disabled={pending} onClick={() => { setMsg(null); setAsking(true); }}>Register every student</Btn>
          {closes && <Btn size={28} onClick={() => open("one")}>Register one student late</Btn>}
          {panel === null && !asking && note}
        </div>
        {rows === null ? <p>Loading…</p> : !rows.length ? <Empty icon="exams" title="Add papers first" line="Then students can register" /> : (
          <table className={`w-full text-left ${tb.table}`}>
            <thead><tr><th>Class</th><th className="text-right">Students</th><th className="text-right">Registered</th><th className="text-right">Not registered</th>{p.fee != null && <th className="text-right">Fee unpaid</th>}</tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.class_id}><th scope="row">{r.class_name}</th><td className="text-right tabular-nums">{num(r.eligible)}</td><td className="text-right tabular-nums">{num(r.registered)}</td><td className="text-right tabular-nums">{num(r.eligible - r.registered)}</td>{p.fee != null && <td className="text-right tabular-nums">{num(r.fee_unpaid)}</td>}</tr>
            ))}</tbody>
          </table>
        )}
      </>}
      <ConfirmDialog open={asking} onClose={() => setAsking(false)} busy={pending} title="Register every student of this exam?" confirm="Register everyone" keep="Cancel" onConfirm={() => run(() => registerEveryone(sessionId), () => { setAsking(false); again(); })}>
        {note}
      </ConfirmDialog>
      <SidePanel open={panel !== null} onClose={() => { setMsg(null); setPanel(null); }} title={panel === "one" ? "Register one student late" : "Registration rules"}>
        {panel === "rules" && <Rules {...p} onSaved={again} />}
        {panel === "one" && <OneLate sessionId={sessionId} onSaved={again} />}
      </SidePanel>
    </section>
  );
}

function Rules({ sessionId, on, fee, closes, late, onSaved }: Props & { onSaved: () => void }) {
  const text = (n: number | null) => (n == null ? "" : String(Number(n)));
  const [needs, setNeeds] = useState(on);
  const [f, setF] = useState({ fee: text(fee), closes: closes ?? "", lu: late.lateUntil ?? "", lf: text(late.lateFine), su: late.superUntil ?? "", sf: text(late.superFine) });
  const { pending, run, note, setMsg } = useAct();
  const put = (x: Partial<typeof f>) => { setMsg(null); setF({ ...f, ...x }); };
  const save = () => run(async () => {
    const a = await saveExamRegistration(sessionId, needs, f.fee, f.closes);
    if (!a.ok || !needs || !f.closes) return a;
    const b = await saveLateWindows(sessionId, f.lu, f.lf, f.su, f.sf);
    return b.ok ? a : b;
  }, onSaved);
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <Checkbox checked={needs} onChange={(e) => { setMsg(null); setNeeds(e.target.checked); }} label="Students must register" help="Only they get hall tickets and seats" />
      {needs && (
        <div className="grid grid-cols-2 items-end gap-3">
          <Fld label="Last date" htmlFor="rg-close"><Input id="rg-close" type="date" value={f.closes} onChange={(e) => put({ closes: e.target.value })} /></Fld>
          <Fld label="Exam fee, ₹" htmlFor="rg-fee"><Input id="rg-fee" inputMode="decimal" value={f.fee} onChange={(e) => put({ fee: e.target.value })} /></Fld>
        </div>
      )}
      {needs && f.closes && <>
        <fieldset className="grid grid-cols-2 items-end gap-3">
          <legend className="mb-3 text-[15.5px] font-semibold">Late, with a fine</legend>
          <Fld label="Until" htmlFor="rg-lu"><Input id="rg-lu" type="date" required={!!f.lf} min={f.closes} value={f.lu} onChange={(e) => put({ lu: e.target.value })} /></Fld>
          <Fld label="Fine, ₹" htmlFor="rg-lf"><Input id="rg-lf" inputMode="decimal" required={!!f.lu} value={f.lf} onChange={(e) => put({ lf: e.target.value })} /></Fld>
        </fieldset>
        <fieldset className="grid grid-cols-2 items-end gap-3">
          <legend className="mb-3 text-[15.5px] font-semibold">Very late, with approval</legend>
          <Fld label="Until" htmlFor="rg-su"><Input id="rg-su" type="date" required={!!f.sf} min={f.lu || f.closes} value={f.su} onChange={(e) => put({ su: e.target.value })} /></Fld>
          <Fld label="Fine, ₹" htmlFor="rg-sf"><Input id="rg-sf" inputMode="decimal" required={!!f.su} value={f.sf} onChange={(e) => put({ sf: e.target.value })} /></Fld>
          <p className="col-span-2">The principal or the Controller of Examinations approves each one.</p>
        </fieldset>
      </>}
      <Btn type="submit" kind="primary" className="self-start" disabled={pending}>{pending ? "Saving…" : "Save"}</Btn>
      {note}
    </form>
  );
}

function OneLate({ sessionId, onSaved }: { sessionId: number; onSaved: () => void }) {
  const [adm, setAdm] = useState("");
  const [why, setWhy] = useState("");
  const { pending, run, note, setMsg } = useAct();
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); run(() => registerLateByOffice(sessionId, adm, why), () => { setAdm(""); setWhy(""); onSaved(); }); }}>
      <Fld label="Admission number" htmlFor="ro-adm"><Input id="ro-adm" required autoComplete="off" value={adm} onChange={(e) => { setMsg(null); setAdm(e.target.value); }} /></Fld>
      <Fld label="Reason" htmlFor="ro-why" hint="Kept in the log. The fine that applies is billed with the exam fee."><Input id="ro-why" required maxLength={500} value={why} onChange={(e) => { setMsg(null); setWhy(e.target.value); }} /></Fld>
      <Btn type="submit" kind="primary" className="self-start" disabled={pending || !adm.trim() || why.trim().length < 2}>{pending ? "Saving…" : "Register"}</Btn>
      {note}
    </form>
  );
}

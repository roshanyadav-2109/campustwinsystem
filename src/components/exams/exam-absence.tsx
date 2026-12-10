"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/field";
import { signAbsenceProof, askExamAbsence, absenceProofLink, decideExamAbsence, saveAbsenceSettings,
  type MyAbsence, type AbsenceRow, type AbsenceSettings } from "@/app/dashboard/exam-cell/absence-actions";
import { decideLateRequest, type LateRequest } from "@/app/dashboard/exam-timetable/registration-actions";

// Absent on an exam day (0961) and very late exam registrations (0960): the family's side and the exam cell's queues.
const dmy = (iso: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");
const hm = (t: string | null) => (t ? t.slice(0, 5) : "");
const rs = (v: number | null) => (v == null ? "" : `Rs ${Number(v).toLocaleString("en-IN")}`);

function useAct() {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>, after?: () => void) => start(async () => {
    const r = await fn(); setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error ?? "Failed." }); if (r.ok) { after?.(); router.refresh(); }
  });
  return { msg, setMsg, pending, run };
}
function Msg({ m }: { m: { ok: boolean; text: string } | null }) {
  if (!m) return null;
  return <span role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</span>;
}
function outcomeText(r: { status: string | null; outcome: string | null; re_exam_on: string | null; re_exam_at: string | null; re_exam_place: string | null; decision_note: string | null }) {
  if (r.status === "pending") return "Waiting for the exam cell";
  if (r.status === "rejected") return `Not accepted${r.decision_note ? `: ${r.decision_note}` : ""}`;
  if (r.outcome === "re_exam") return `Special exam on ${dmy(r.re_exam_on)}${r.re_exam_at ? ` at ${hm(r.re_exam_at)}` : ""}${r.re_exam_place ? `, ${r.re_exam_place}` : ""}`;
  if (r.outcome === "free_supp") return "Next supplementary free, counted as the first attempt";
  return "";
}
function ProofLink({ id }: { id: number }) {
  const [err, setErr] = useState<string | null>(null);
  return (<>
    <button type="button" className="text-[12px] text-[#2a5ee0] hover:underline" onClick={() => { const w = window.open("about:blank", "_blank"); void absenceProofLink(id).then((r) => { if (r.ok && w) { w.opener = null; w.location.href = r.url; } else { w?.close(); setErr(r.ok ? "Allow pop-ups to open it." : r.error); } }); }}>Open proof</button>
    {err && <span className="ml-2 text-[12px] text-down">{err}</span>}</>);
}

// ---- the family ----
function AskForm({ studentId, row, onDone }: { studentId: number; row: MyAbsence; onDone: () => void }) {
  const [kind, setKind] = useState<"medical" | "duty">("medical");
  const [reason, setReason] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const { msg, setMsg, pending, run } = useAct();
  return (
    <div className="mt-1.5 space-y-2 rounded-sm border border-hair p-2.5">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-[12px] text-ink-700">Why absent<Select required className="mt-0.5 h-9 text-[13px]" value={kind} onChange={(e) => setKind(e.target.value as "medical" | "duty")}>
          <option value="medical">Medical (with a certificate)</option><option value="duty">Duty for the institution: sports, NCC, an event (with the letter)</option></Select></label>
        <label className="text-[12px] text-ink-700">{kind === "medical" ? "Medical certificate (PDF, JPG or PNG)" : "Letter for the duty (PDF, JPG or PNG)"}
          <input required type="file" className="mt-1 block text-[13px]" accept="application/pdf,image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
      </div>
      <label className="block text-[12px] text-ink-700">What happened<Textarea required rows={2} maxLength={500} className="mt-0.5 text-[13px]" value={reason} onChange={(e) => setReason(e.target.value)} /></label>
      <div className="flex items-center gap-3">
        <Button size="sm" disabled={pending || !file || reason.trim().length < 2} onClick={() => run(async () => {
          if (!file) return { ok: false, error: "Attach the proof." };
          const s = await signAbsenceProof(studentId, file.type, file.size);
          if (!s.ok) return s;
          const put = await fetch(s.uploadUrl, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
          if (!put.ok) { setMsg({ ok: false, text: "The upload failed. Try again." }); return { ok: false, error: "The upload failed. Try again." }; }
          return askExamAbsence({ studentId, sessionId: row.session_id, examDate: row.exam_date, startsAt: row.starts_at, kind, reason, fileKey: s.key });
        }, onDone)}>{pending ? "Sending…" : "Send"}</Button>
        <Msg m={msg} />
      </div>
    </div>
  );
}

export function MyExamAbsences({ studentId, name, rows, canAsk }: { studentId: number; name?: string; rows: MyAbsence[]; canAsk: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!rows.length) return null;
  return (
    <Card>
      <CardHeader title={`Absent in an exam${name ? `: ${name}` : ""}`} />
      <CardBody className="space-y-2 text-[13px]">
        {rows.map((r) => {
          const k = `${r.session_id}-${r.exam_date}-${r.starts_at}`;
          return (
            <div key={k} className="border-t border-hair pt-2 first:border-t-0 first:pt-0">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="tabular">{dmy(r.exam_date)} {hm(r.starts_at)}</span>
                <b>{r.papers ?? "Paper"}</b>
                <span className="text-ink-500">{r.session_name}</span>
                {r.request_id ? <span className={r.status === "rejected" ? "text-down" : r.status === "approved" ? "text-up" : "text-ink-700"}>{outcomeText(r)}</span>
                  : r.can_ask && canAsk ? <Button size="sm" variant="subtle" onClick={() => setOpen(open === k ? null : k)}>Send proof (till {dmy(r.last_day)})</Button>
                  : r.can_ask ? <span className="text-ink-500">The student sends the proof till {dmy(r.last_day)}</span> : null}
              </div>
              {open === k && !r.request_id && <AskForm studentId={studentId} row={r} onDone={() => setOpen(null)} />}
            </div>
          );
        })}
      </CardBody>
    </Card>
  );
}

// ---- the exam cell ----
function AbsenceDecision({ row }: { row: AbsenceRow }) {
  const [mode, setMode] = useState<"" | "re_exam" | "reject">("");
  const [note, setNote] = useState(""); const [on, setOn] = useState(""); const [at, setAt] = useState(""); const [place, setPlace] = useState("");
  const { msg, pending, run } = useAct();
  return (
    <div className="space-y-1.5">
      {mode === "" && (
        <div className="flex flex-wrap gap-1.5">
          {row.reexam_ok && <Button size="sm" variant="subtle" disabled={pending} onClick={() => setMode("re_exam")}>Special exam</Button>}
          {row.free_supp_ok && <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => decideExamAbsence(row.id, "free_supp", note))}>Free supplementary</Button>}
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setMode("reject")}>Decline</Button>
        </div>
      )}
      {mode === "re_exam" && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-[12px] text-ink-700">Date<Input required type="date" className="mt-0.5 h-9 text-[13px]" value={on} onChange={(e) => setOn(e.target.value)} /></label>
          <label className="text-[12px] text-ink-700">Time<Input type="time" className="mt-0.5 h-9 text-[13px]" value={at} onChange={(e) => setAt(e.target.value)} /></label>
          <label className="text-[12px] text-ink-700">Place<Input className="mt-0.5 h-9 w-36 text-[13px]" maxLength={120} value={place} onChange={(e) => setPlace(e.target.value)} /></label>
          <Button size="sm" disabled={pending || !on} onClick={() => run(() => decideExamAbsence(row.id, "re_exam", note, on, at, place))}>Save</Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setMode("")}>Back</Button>
        </div>
      )}
      {mode === "reject" && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-[14rem] flex-1 text-[12px] text-ink-700">Why (the family sees this)<Input required autoFocus className="mt-0.5 h-9 text-[13px]" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <Button size="sm" variant="danger" disabled={pending || note.trim().length < 2} onClick={() => run(() => decideExamAbsence(row.id, "reject", note))}>Decline</Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setMode("")}>Back</Button>
        </div>
      )}
      <Msg m={msg} />
    </div>
  );
}

export function AbsenceQueue({ rows }: { rows: AbsenceRow[] }) {
  const waiting = rows.filter((r) => r.status === "pending");
  const done = rows.filter((r) => r.status !== "pending");
  return (
    <Card>
      <CardHeader title={`Absent in an exam${waiting.length ? ` (${waiting.length} waiting)` : ""}`} />
      <CardBody className="p-0">
        {rows.length === 0 ? <p className="px-4 py-3 text-[13px] text-ink-500">No requests.</p> : (
          <table className="w-full text-[13px]">
            <thead className="bg-[#fafafa] text-left text-ink-500"><tr><th className="px-4 py-2 font-medium">Student</th><th className="px-4 py-2 font-medium">Paper</th>
              <th className="px-4 py-2 font-medium">Reason</th><th className="px-4 py-2 font-medium">Decision</th></tr></thead>
            <tbody>{[...waiting, ...done].map((r) => (
              <tr key={r.id} className="border-t border-hair align-top">
                <td className="px-4 py-2"><b>{r.student_name}</b><div className="text-[12px] text-ink-500">{[r.admission_no, r.class_label].filter(Boolean).join(", ")}</div></td>
                <td className="px-4 py-2"><span className="tabular">{dmy(r.exam_date)} {hm(r.starts_at)}</span><div>{r.papers ?? ""}</div><div className="text-[12px] text-ink-500">{r.session_name}</div></td>
                <td className="px-4 py-2"><span className="text-ink-500">{r.kind === "medical" ? "Medical" : "Duty"}:</span> {r.reason}<div><ProofLink id={r.id} /></div></td>
                <td className="px-4 py-2">{r.status === "pending" ? <AbsenceDecision row={r} /> : <span className={r.status === "rejected" ? "text-down" : "text-up"}>{outcomeText(r)}</span>}</td>
              </tr>))}
            </tbody>
          </table>
        )}
      </CardBody>
    </Card>
  );
}

export function AbsenceSettingsCard({ s }: { s: AbsenceSettings }) {
  const [enabled, setEnabled] = useState(s.enabled);
  const [days, setDays] = useState(String(s.proof_days));
  const [reexam, setReexam] = useState(s.allow_reexam);
  const [freeSupp, setFreeSupp] = useState(s.allow_free_supp);
  const [duty, setDuty] = useState(s.allow_duty);
  const [max, setMax] = useState(s.max_per_term == null ? "" : String(s.max_per_term));
  const { msg, pending, run } = useAct();
  return (
    <Card>
      <CardHeader title="Absent in an exam: rules" action={<Msg m={msg} />} />
      <CardBody className="space-y-2.5 text-[13px]">
        <label className="flex items-center gap-2"><input type="checkbox" checked={enabled} disabled={!s.can_edit} onChange={(e) => setEnabled(e.target.checked)} />
          {s.higher_ed ? "Students absent in a paper can send a medical certificate (or a duty letter)" : "Parents can send a medical certificate (or a duty letter) for a missed paper"}</label>
        {enabled && (<>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-[12px] text-ink-700">Days to send the proof<Input required type="number" min={1} max={60} disabled={!s.can_edit} className="mt-0.5 h-9 w-24 text-[13px]" value={days} onChange={(e) => setDays(e.target.value)} /></label>
            <label className="text-[12px] text-ink-700">Most requests a semester (empty: no limit)<Input type="number" min={1} max={20} disabled={!s.can_edit} className="mt-0.5 h-9 w-24 text-[13px]" value={max} onChange={(e) => setMax(e.target.value)} /></label>
          </div>
          <p className="text-[12px] text-ink-500">Outcomes the exam cell may give</p>
          <label className="flex items-center gap-2"><input type="checkbox" checked={reexam} disabled={!s.can_edit} onChange={(e) => setReexam(e.target.checked)} />Special exam</label>
          {s.higher_ed && <label className="flex items-center gap-2"><input type="checkbox" checked={freeSupp} disabled={!s.can_edit} onChange={(e) => setFreeSupp(e.target.checked)} />
            Next supplementary free, counted as the first attempt{s.exam_mode !== "own" ? " (only where we run the exams)" : ""}</label>}
          <label className="flex items-center gap-2"><input type="checkbox" checked={duty} disabled={!s.can_edit} onChange={(e) => setDuty(e.target.checked)} />Also absence on duty for the institution (sports, NCC, events)</label>
        </>)}
        {s.can_edit ? (
          <Button size="sm" disabled={pending} onClick={() => run(() => saveAbsenceSettings({ enabled, proofDays: Number(days), reexam, freeSupp: s.higher_ed && freeSupp, duty, max: max.trim() ? Number(max) : null }))}>Save</Button>
        ) : <p className="text-[12px] text-ink-500">The Controller of Examinations or the head changes these.</p>}
      </CardBody>
    </Card>
  );
}

function LateDecision({ row }: { row: LateRequest }) {
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState("");
  const { msg, pending, run } = useAct();
  return (
    <div className="space-y-1.5">
      {declining ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-[14rem] flex-1 text-[12px] text-ink-700">Why (the family sees this)<Input required autoFocus className="mt-0.5 h-9 text-[13px]" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <Button size="sm" variant="danger" disabled={pending || note.trim().length < 2} onClick={() => run(() => decideLateRequest(row.id, false, note))}>Decline</Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setDeclining(false)}>Back</Button>
        </div>
      ) : (
        <div className="flex gap-1.5">
          <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => decideLateRequest(row.id, true, ""))}>Approve</Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setDeclining(true)}>Decline</Button>
        </div>
      )}
      <Msg m={msg} />
    </div>
  );
}

export function LateRequestQueue({ rows }: { rows: LateRequest[] }) {
  if (!rows.length) return null;
  const waiting = rows.filter((r) => r.status === "pending").length;
  return (
    <Card>
      <CardHeader title={`Very late exam registrations${waiting ? ` (${waiting} waiting)` : ""}`} />
      <CardBody className="p-0">
        <table className="w-full text-[13px]">
          <thead className="bg-[#fafafa] text-left text-ink-500"><tr><th className="px-4 py-2 font-medium">Student</th><th className="px-4 py-2 font-medium">Exam</th>
            <th className="px-4 py-2 font-medium">Reason</th><th className="px-4 py-2 text-right font-medium">Fine</th><th className="px-4 py-2 font-medium">Decision</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id} className="border-t border-hair align-top">
              <td className="px-4 py-2"><b>{r.student_name}</b><div className="text-[12px] text-ink-500">{[r.admission_no, r.class_label].filter(Boolean).join(", ")}</div></td>
              <td className="px-4 py-2">{r.session_name}<div className="text-[12px] text-ink-500">Asked {dmy(r.asked_at)}</div></td>
              <td className="px-4 py-2">{r.reason}</td>
              <td className="px-4 py-2 text-right tabular">{rs(r.fine)}</td>
              <td className="px-4 py-2">{r.status === "pending"
                ? (r.can_decide ? <LateDecision row={r} /> : <span className="text-ink-500">Waiting for the principal or the Controller of Examinations</span>)
                : <span className={r.status === "approved" ? "text-up" : "text-down"}>{r.status === "approved" ? "Approved" : "Declined"}{r.decision_note ? `: ${r.decision_note}` : ""}</span>}</td>
            </tr>))}
          </tbody>
        </table>
      </CardBody>
    </Card>
  );
}

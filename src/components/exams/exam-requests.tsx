"use client";
// Everything that needs a decision of the exam cell, in one table: malpractice reports, very late registrations (0960) and
// absences on an exam day (0961). A row opens at the side with all its facts and the decision. Same actions and rules as before.
import { StudentFace } from "@/ui/student-name";
import { useState } from "react";
import { decideIncident, type Penalty } from "@/app/dashboard/exam-cell/actions";
import { absenceProofLink, decideExamAbsence, saveAbsenceSettings, type AbsenceRow, type AbsenceSettings } from "@/app/dashboard/exam-cell/absence-actions";
import { decideLateRequest, type LateRequest } from "@/app/dashboard/exam-timetable/registration-actions";
import { onControl } from "@/components/teacher/go-row";
import tb from "@/components/teacher/teacher.module.css";
import { Face, Btn, Chip, Empty, Filter, Fld, Input, Note, Textarea, inr } from "@/ui/parts";
import { Checkbox, Choices, FactsTable, OpenButton, SidePanel } from "@/ui/kit";
import { TableHead, useAct } from "./desk-parts";
import { day, hm } from "./fmt";

export type Incident = { id: number; exam_date: string; description: string; status: string; penalty: string | null; student: { full_name: string; admission_no: string; photo_path?: string | null; gender?: string | null } | null; session: { name: string } | null };
const KIND = { report: "Malpractice report", late: "Late registration", absent: "Absent in an exam" } as const;
const PENALTY: Record<string, string> = { warning: "Warning", cancel_paper: "This paper cancelled", cancel_all: "All papers cancelled", debar: "Debarred, result withheld" };
const words = (s: string) => (s ? s[0].toUpperCase() + s.slice(1).replaceAll("_", " ") : "");

type Row = { key: string; waiting: boolean; student: string; photo?: string | null; gender?: string | null; no: string | null; exam: string; date: string; reason: string; word: string; good?: boolean }
  & ({ kind: "report"; raw: Incident } | { kind: "late"; raw: LateRequest } | { kind: "absent"; raw: AbsenceRow });

function outcome(r: AbsenceRow) {
  if (r.status === "rejected") return "Declined";
  if (r.outcome === "re_exam") return `Special exam, ${day(r.re_exam_on)}`;
  return r.outcome === "free_supp" ? "Free supplementary" : "Accepted";
}

export function ExamRequests({ incidents, late, absences, canDecide }: { incidents: Incident[]; late: LateRequest[]; absences: AbsenceRow[]; canDecide: boolean }) {
  const rows: Row[] = [
    ...incidents.map((r): Row => ({ kind: "report", raw: r, key: `r${r.id}`, waiting: r.status === "open", student: r.student?.full_name ?? "Student", photo: r.student?.photo_path, gender: r.student?.gender, no: r.student?.admission_no ?? null, exam: r.session?.name ?? "", date: r.exam_date, reason: r.description,
      word: r.status === "open" ? "Waiting" : r.penalty ? PENALTY[r.penalty] ?? words(r.penalty) : words(r.status), good: r.status === "cleared" })),
    ...late.map((r): Row => ({ kind: "late", raw: r, key: `l${r.id}`, waiting: r.status === "pending", student: r.student_name, no: r.admission_no, exam: r.session_name, date: r.asked_at, reason: r.reason,
      word: r.status === "pending" ? "Waiting" : r.status === "approved" ? "Approved" : "Declined", good: r.status === "approved" })),
    ...absences.map((r): Row => ({ kind: "absent", raw: r, key: `a${r.id}`, waiting: r.status === "pending", student: r.student_name, no: r.admission_no, exam: r.session_name, date: r.exam_date, reason: r.reason,
      word: r.status === "pending" ? "Waiting" : outcome(r), good: r.status === "approved" })),
  ].sort((a, b) => Number(b.waiting) - Number(a.waiting) || (a.waiting ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)));
  const waiting = rows.filter((r) => r.waiting).length;
  const start = waiting ? "waiting" : "";
  const [picked, setPicked] = useState<string | null>(null);
  const [kind, setKind] = useState("");
  const [all, setAll] = useState(false);
  const [openKey, setOpenKey] = useState<string | null>(null);
  if (!rows.length) return null;
  const state = picked ?? start;
  const list = rows.filter((r) => (!kind || r.kind === kind) && (!state || (state === "waiting") === r.waiting));
  const shown = all ? list : list.slice(0, 8);
  const cur = rows.find((r) => r.key === openKey);
  const kinds = (Object.keys(KIND) as (keyof typeof KIND)[]).filter((k) => rows.some((r) => r.kind === k));
  return (
    <section aria-label="Requests and reports">
      <TableHead id="requests" title="Requests and reports">
        {kinds.length > 1 && <Filter label="Type" value={kind} changed={!!kind} onChange={setKind} options={[{ value: "", label: "All" }, ...kinds.map((k) => ({ value: k, label: KIND[k] }))]} />}
        <Filter label="Status" value={state} changed={state !== start} onChange={(v) => { setPicked(v); setAll(false); }} options={[{ value: "waiting", label: "Waiting" }, { value: "decided", label: "Decided" }, { value: "", label: "All" }]} />
      </TableHead>
      {!list.length ? <Empty art="all-done" icon="exams" title={state === "waiting" ? "Nothing waiting" : "Nothing here"} /> : (
        <table className={`w-full text-left ${tb.table}`}>
          <thead><tr><th>Student</th><th>Type</th><th className="max-lg:hidden">Exam</th><th className="max-lg:hidden">Date</th><th className="max-lg:hidden">Reason</th><th>Status</th><th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
          <tbody>{shown.map((r) => (
            <tr key={r.key} data-row="" onClick={(e) => { if (!onControl(e) && !window.getSelection()?.toString()) setOpenKey(r.key); }}>
              <th scope="row"><span className="flex items-center gap-3">{r.kind === "report" ? <Face name={r.student} photo={r.photo} gender={r.gender} size={28} /> : <StudentFace id={r.raw.student_id} name={r.student} />}{r.student}</span></th>
              <td>{KIND[r.kind]}</td>
              <td className="max-lg:hidden">{r.exam}</td>
              <td className="whitespace-nowrap tabular-nums max-lg:hidden">{day(r.date)}</td>
              <td className="max-lg:hidden"><span className="line-clamp-1">{r.reason}</span></td>
              <td>{r.waiting ? <Chip tone="bad">Waiting</Chip> : <Chip tone={r.good ? "ok" : "neutral"}>{r.word}</Chip>}</td>
              <td className="kc-go"><OpenButton label={`${KIND[r.kind]}, ${r.student}`} open={openKey === r.key} onClick={() => setOpenKey(r.key)} /></td>
            </tr>))}
          </tbody>
        </table>
      )}
      {list.length > shown.length && <Btn size={28} className="mt-3" onClick={() => setAll(true)}>Show {list.length - shown.length} more</Btn>}
      <SidePanel open={!!cur} onClose={() => setOpenKey(null)} title={cur?.student ?? "Request"}>
        {cur && <Details key={cur.key} row={cur} canDecide={canDecide} />}
      </SidePanel>
    </section>
  );
}

type Act = ReturnType<typeof useAct>;
function Details({ row, canDecide }: { row: Row; canDecide: boolean }) {
  const act = useAct(); // kept here, so the answer stays after the request is no longer waiting
  return (
    <div className="flex flex-col gap-6">
      {row.kind === "report" && <>
        <FactsTable facts={[["Type", KIND.report], ["Admission no", row.no], ["Exam", row.exam], ["Exam date", day(row.date)], ["What happened", row.reason],
          ["Result", row.waiting ? "Held until decided" : null], ["Decision", row.waiting ? null : row.word]]} />
        {row.waiting && (canDecide ? <ReportDecision id={row.raw.id} act={act} /> : <p>The Controller of Examinations decides.</p>)}
      </>}
      {row.kind === "late" && <>
        <FactsTable facts={[["Type", KIND.late], ["Admission no", row.no], ["Class", row.raw.class_label], ["Exam", row.exam], ["Asked on", day(row.date)], ["Reason", row.reason], ["Fine", row.raw.fine == null ? null : inr(row.raw.fine)],
          ["Decision", row.waiting ? null : row.word], ["Note", row.raw.decision_note]]} />
        {row.waiting && (row.raw.can_decide ? <LateDecision id={row.raw.id} act={act} /> : <p>Waiting for the principal or the Controller of Examinations.</p>)}
      </>}
      {row.kind === "absent" && <>
        <FactsTable facts={[["Type", KIND.absent], ["Admission no", row.no], ["Class", row.raw.class_label], ["Exam", row.exam], ["Paper", row.raw.papers], ["Exam date", `${day(row.date)}${row.raw.starts_at ? `, ${hm(row.raw.starts_at)}` : ""}`],
          ["Why", row.raw.kind === "medical" ? "Medical" : "Duty for the institution"], ["Reason", row.reason], ["Asked on", day(row.raw.asked_at)], ["Decision", row.waiting ? null : row.word],
          ["Time and place", row.raw.outcome === "re_exam" ? [hm(row.raw.re_exam_at), row.raw.re_exam_place].filter(Boolean).join(", ") : null], ["Note", row.raw.decision_note]]} />
        <Proof id={row.raw.id} />
        {row.waiting && <AbsenceDecision row={row.raw} act={act} />}
      </>}
      {act.note}
    </div>
  );
}

function Proof({ id }: { id: number }) {
  const [err, setErr] = useState<string | null>(null);
  return (
    <div>
      {/* the tab is opened at the press, so a pop-up blocker allows it */}
      <Btn icon="external" onClick={() => { const w = window.open("about:blank", "_blank"); void absenceProofLink(id).then((r) => { if (r.ok && w) { w.opener = null; w.location.href = r.url; } else { w?.close(); setErr(r.ok ? "Allow pop-ups to open it." : r.error); } }); }}>Open proof</Btn>
      {err && <div className="mt-2"><Note ok={false}>{err}</Note></div>}
    </div>
  );
}

function ReportDecision({ id, act: { pending, run } }: { id: number; act: Act }) {
  const [pick, setPick] = useState("");
  const [note, setNote] = useState("");
  return (
    <div className="flex flex-col gap-4">
      <Fld label="Decision"><Choices label="Decision" value={pick} required onChange={([v]) => setPick(v)}
        options={[{ value: "cleared", label: "Clear" }, { value: "warning", label: "Warning" }, { value: "cancel_paper", label: "Cancel this paper" }, { value: "cancel_all", label: "Cancel all papers of this exam" }, { value: "debar", label: "Debar, result withheld" }]} /></Fld>
      <Fld label="Note" htmlFor="rd-note"><Textarea id="rd-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Fld>
      <Btn kind="primary" className="self-start" disabled={pending || !pick} onClick={() => run(() => (pick === "cleared" ? decideIncident(id, "cleared", note) : decideIncident(id, "penalised", note, pick as Penalty)))}>{pending ? "Saving…" : "Save decision"}</Btn>
    </div>
  );
}

function LateDecision({ id, act: { pending, run } }: { id: number; act: Act }) {
  const [note, setNote] = useState("");
  return (
    <div className="flex flex-col gap-4">
      <Fld label="Reason if declined" htmlFor="ld-note" hint="The family sees this"><Input id="ld-note" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Fld>
      <div className="flex flex-wrap gap-2">
        <Btn kind="primary" disabled={pending} onClick={() => run(() => decideLateRequest(id, true, ""))}>Approve</Btn>
        <Btn disabled={pending || note.trim().length < 2} onClick={() => run(() => decideLateRequest(id, false, note))}>Decline</Btn>
      </div>
    </div>
  );
}

function AbsenceDecision({ row, act: { pending, run } }: { row: AbsenceRow; act: Act }) {
  const [pick, setPick] = useState<"" | "re_exam" | "free_supp" | "reject">("");
  const [note, setNote] = useState(""); const [on, setOn] = useState(""); const [at, setAt] = useState(""); const [place, setPlace] = useState("");
  const ready = pick === "re_exam" ? !!on : pick === "reject" ? note.trim().length >= 2 : !!pick;
  return (
    <div className="flex flex-col gap-4">
      <Fld label="Decision"><Choices label="Decision" value={pick} required onChange={([v]) => setPick(v as typeof pick)}
        options={[...(row.reexam_ok ? [{ value: "re_exam", label: "Special exam" }] : []), ...(row.free_supp_ok ? [{ value: "free_supp", label: "Free supplementary" }] : []), { value: "reject", label: "Decline" }]} /></Fld>
      {pick === "re_exam" && <>
        <div className="grid grid-cols-2 gap-3">
          <Fld label="Date" htmlFor="ab-on"><Input id="ab-on" required type="date" value={on} onChange={(e) => setOn(e.target.value)} /></Fld>
          <Fld label="Time" htmlFor="ab-at"><Input id="ab-at" type="time" value={at} onChange={(e) => setAt(e.target.value)} /></Fld>
        </div>
        <Fld label="Place" htmlFor="ab-pl"><Input id="ab-pl" maxLength={120} value={place} onChange={(e) => setPlace(e.target.value)} /></Fld>
      </>}
      {pick === "reject" && <Fld label="Reason" htmlFor="ab-why" hint="The family sees this"><Input id="ab-why" required maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Fld>}
      <Btn kind="primary" className="self-start" disabled={pending || !ready}
        onClick={() => pick && run(() => (pick === "re_exam" ? decideExamAbsence(row.id, pick, "", on, at, place) : decideExamAbsence(row.id, pick, pick === "reject" ? note : "")))}>{pending ? "Saving…" : "Save decision"}</Btn>
    </div>
  );
}

/** The rules for a missed exam, behind one button in the title row. */
export function AbsenceRules({ s }: { s: AbsenceSettings }) {
  const [open, setOpen] = useState(false);
  const [enabled, setEnabled] = useState(s.enabled);
  const [days, setDays] = useState(String(s.proof_days));
  const [reexam, setReexam] = useState(s.allow_reexam);
  const [freeSupp, setFreeSupp] = useState(s.allow_free_supp);
  const [duty, setDuty] = useState(s.allow_duty);
  const [max, setMax] = useState(s.max_per_term == null ? "" : String(s.max_per_term));
  const { pending, run, note, setMsg } = useAct();
  const off = !s.can_edit;
  return (
    <>
      <Btn icon="settings" aria-expanded={open} onClick={() => { setMsg(null); setOpen(true); }}>Absence rules</Btn>
      <SidePanel open={open} onClose={() => setOpen(false)} title="Absent in an exam"
        foot={s.can_edit && <Btn kind="primary" disabled={pending} onClick={() => run(() => saveAbsenceSettings({ enabled, proofDays: Number(days), reexam, freeSupp: s.higher_ed && freeSupp, duty, max: max.trim() ? Number(max) : null }))}>{pending ? "Saving…" : "Save"}</Btn>}>
        <div className="flex flex-col gap-5">
          <Checkbox checked={enabled} disabled={off} onChange={(e) => setEnabled(e.target.checked)} label={s.higher_ed ? "Students can send proof for a missed exam" : "Parents can send proof for a missed exam"} help="A medical certificate or a duty letter" />
          {enabled && <>
            <Fld label="Days to send the proof" htmlFor="ar-days"><Input id="ar-days" required type="number" min={1} max={60} disabled={off} className="w-32!" value={days} onChange={(e) => setDays(e.target.value)} /></Fld>
            <Fld label="Most requests in a semester" htmlFor="ar-max" hint="Empty means no limit"><Input id="ar-max" type="number" min={1} max={20} disabled={off} className="w-32!" value={max} onChange={(e) => setMax(e.target.value)} /></Fld>
            <fieldset className="flex flex-col">
              <legend className="ct-label mb-1.5 font-semibold">Allowed</legend>
              <Checkbox checked={reexam} disabled={off} onChange={(e) => setReexam(e.target.checked)} label="Special exam" />
              {s.higher_ed && <Checkbox checked={freeSupp} disabled={off} onChange={(e) => setFreeSupp(e.target.checked)} label="Next supplementary free" help={`Counted as the first attempt${s.exam_mode !== "own" ? ", only where we run the exams" : ""}`} />}
              <Checkbox checked={duty} disabled={off} onChange={(e) => setDuty(e.target.checked)} label="Absence on duty" help="Sports, NCC and events for the institution" />
            </fieldset>
          </>}
          {off && <p>The Controller of Examinations or the head changes these.</p>}
          {note}
        </div>
      </SidePanel>
    </>
  );
}

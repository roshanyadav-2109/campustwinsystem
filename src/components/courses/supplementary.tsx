"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { columnKeys } from "@/components/marks/keys";
import { UnsavedGuard } from "@/components/marks/unsaved-guard";
import { Input, Select } from "@/components/ui/field";
import { createSupplementary, copyBacklogPapers, registerBacklogs, saveSuppMarks, publishSupplementary, applySupplementary, withdrawSupp, closeSupplementary, correctSupp } from "@/app/dashboard/supplementary/actions";

export type SuppRow = { id: number; attempt: number; cia: number | null; cia_max: number | null; ese_marks: number | null; ese_max: number; is_absent: boolean; status: string;
  student: { full_name: string; admission_no: string }; course: { code: string; name: string }; result: { grade: string; passed: boolean } | null };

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

export function NewSupplementary({ semesters }: { semesters: { id: number; label: string }[] }) {
  const [open, setOpen] = useState(false);
  const [sem, setSem] = useState(0);
  const [name, setName] = useState("");
  const [fee, setFee] = useState("");
  const [closes, setCloses] = useState("");
  const [paperMax, setPaperMax] = useState("100");
  const [kind, setKind] = useState<"supplementary" | "improvement">("supplementary");
  const { msg, pending, run } = useAct();
  const router = useRouter();
  if (!open) return <div className="flex items-center gap-3"><Button size="sm" variant="subtle" onClick={() => setOpen(true)}>New supplementary exam</Button><Msg m={msg} /></div>;
  return (
    <Card>
      <CardHeader title="New supplementary exam" action={<Msg m={msg} />} />
      <CardBody className="flex flex-wrap items-end gap-2">
        <Select className="h-9 text-[13px]" aria-label="Kind of exam" value={kind} onChange={(e) => setKind(e.target.value as "supplementary" | "improvement")}><option value="supplementary">Supplementary (backlogs)</option><option value="improvement">Improvement (passed courses)</option></Select>
        <Select className="h-9 text-[13px]" aria-label="For semester" value={sem} onChange={(e) => setSem(Number(e.target.value))}>
          {kind === "supplementary" && <option value={0}>Every semester</option>}
          {semesters.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select>
        <label className="text-[12px] text-ink-700">Exam name<Input required className="h-9 w-64 text-[13px]" aria-label="Exam name" value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="text-[12px] text-ink-700">Fee per course, Rs (optional)<Input className="mt-0.5 h-9 w-28 text-[13px]" value={fee} onChange={(e) => setFee(e.target.value)} /></label>
        <label className="text-[12px] text-ink-700">Applications and fee close<Input type="date" className="mt-0.5 h-9 text-[13px]" value={closes} onChange={(e) => setCloses(e.target.value)} /></label>
        <label className="text-[12px] text-ink-700">Paper out of<Input className="mt-0.5 h-9 w-20 text-[13px]" value={paperMax} onChange={(e) => setPaperMax(e.target.value)} /></label>
        <Button disabled={pending} onClick={() => run(() => createSupplementary({ semesterId: kind === "improvement" && !sem ? semesters[0]?.id ?? 0 : sem, name, fee, closes, paperMax, kind }), (id) => { setOpen(false); if (id) router.push(`?session=${id}`); })}>Create</Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </CardBody>
    </Card>
  );
}

export function SupplementaryDesk({ sessionId, name, kind = "supplementary", semester, fee, rows, openBacklogs, canPublish, regulars = [], papers = 0 }: {
  kind?: string; sessionId: number; name: string; semester: string; fee: number | null; rows: SuppRow[]; openBacklogs: number; canPublish: boolean;
  regulars?: { id: number; name: string }[]; papers?: number;
}) {
  const [from, setFrom] = useState(regulars[0]?.id ?? 0);
  const [marks, setMarks] = useState<Record<number, { marks: string; absent: boolean }>>(
    Object.fromEntries(rows.map((r) => [r.id, { marks: r.ese_marks == null ? "" : String(Number(r.ese_marks)), absent: r.is_absent }])));
  const { msg, pending, run } = useAct();
  const waiting = rows.filter((r) => r.status === "registered");
  const dirty = waiting.filter((r) => { const m = marks[r.id]; return m && (m.absent !== r.is_absent || m.marks !== (r.ese_marks == null ? "" : String(Number(r.ese_marks)))); });
  return (
    <Card>
      <UnsavedGuard dirty={dirty.length > 0 && !pending} what="supplementary marks" />
      <CardHeader title={`${name}: ${semester || "every semester"}`} action={
        <div className="flex flex-wrap items-center gap-2">
          <Msg m={msg} />
          {kind === "supplementary" && <Button size="sm" variant="subtle" disabled={pending} title="Registers every open backlog of the semester and raises the fee" onClick={() => run(() => registerBacklogs(sessionId))}>Register all backlogs</Button>}
          {dirty.length > 0 && <Button size="sm" disabled={pending} onClick={() => run(() => saveSuppMarks(dirty.map((r) => ({ id: r.id, ...marks[r.id] }))))}>Save marks ({dirty.length})</Button>}
          {canPublish && waiting.length > 0 && <Button size="sm" disabled={pending || dirty.length > 0} onClick={() => run(() => publishSupplementary(sessionId))}>Publish results</Button>}
          {canPublish && waiting.length > 0 && <Button size="sm" variant="ghost" disabled={pending || dirty.length > 0} title="Anyone without marks is marked absent, then everything is published" onClick={() => run(() => closeSupplementary(sessionId))}>Close and publish</Button>}
        </div>} />
      <CardBody className="p-0">
        {kind === "supplementary" && regulars.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-hair px-4 py-2 text-[12px]">
            <span className="text-ink-700">Backlog papers on the same date and time as a regular exam:</span>
            <Select className="h-8 text-[12px]" aria-label="Regular exam to copy papers from" value={from} onChange={(e) => setFrom(Number(e.target.value))}>
              {regulars.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>
            <Button size="sm" variant="subtle" disabled={pending || !from} onClick={() => run(() => copyBacklogPapers(sessionId, from))}>Copy papers for courses with backlogs</Button>
          </div>
        )}
        <p className="px-4 py-2 text-[12px] text-ink-500">
          {openBacklogs} open backlog{openBacklogs === 1 ? "" : "s"} {semester ? "in this semester" : `in the ${papers} course${papers === 1 ? "" : "s"} listed in this exam`}; {rows.length} registered{fee ? `, fee Rs ${n(fee)} per course (an invoice per student)` : ""}.
          {!canPublish && " The Controller of Examinations publishes results."}
        </p>
        {rows.length === 0 ? <p className="px-4 pb-3 text-[13px] text-ink-500">Nobody registered. Register all backlogs to start.</p> : (
          <table className="w-full text-[13px]">
            <thead className="bg-[#fafafa] text-left text-ink-500"><tr><th className="px-4 py-2 font-medium">Course</th><th className="px-4 py-2 font-medium">Student</th><th className="px-4 py-2 font-medium">Attempt</th>
              <th className="px-4 py-2 text-right font-medium">Internal (kept)</th><th className="px-4 py-2 font-medium">End-semester marks</th><th className="px-4 py-2 font-medium">Result</th></tr></thead>
            <tbody>{rows.map((r) => {
              const m = marks[r.id] ?? { marks: "", absent: false };
              return (
                <tr key={r.id} className="border-t border-hair">
                  <td className="px-4 py-1.5"><b>{r.course.code}</b> {r.course.name}</td>
                  <td className="px-4 py-1.5">{r.student.full_name} <span className="text-ink-500">{r.student.admission_no}</span></td>
                  <td className="px-4 py-1.5 tabular">{r.attempt}</td>
                  <td className="px-4 py-1.5 text-right tabular">{n(r.cia)}/{n(r.cia_max)}</td>
                  <td className="px-4 py-1.5">{r.status === "published" ? <span className="inline-flex flex-wrap items-center gap-2"><span className="tabular">{r.is_absent ? "Absent" : `${n(r.ese_marks)}/${n(r.ese_max)}`}</span>{canPublish && <Correct r={r} />}</span> : (
                    <span className="inline-flex items-center gap-2">
                      <Input className="h-8 w-20 text-right text-[13px]" aria-label={`Marks for ${r.student.full_name}, ${r.course.code}`} disabled={m.absent} value={m.marks} data-col="supp" inputMode="decimal" enterKeyHint="next" onKeyDown={columnKeys}
                        onChange={(e) => setMarks({ ...marks, [r.id]: { ...m, marks: e.target.value } })} /><span className="text-ink-500">/ {n(r.ese_max)}</span>
                      <label className="flex items-center gap-1 text-[12px]"><input type="checkbox" checked={m.absent} onChange={(e) => setMarks({ ...marks, [r.id]: { ...m, absent: e.target.checked } })} aria-label={`Absent: ${r.student.full_name}, ${r.course.code}`} />Absent</label>
                    </span>)}</td>
                  <td className={`px-4 py-1.5 ${r.result ? (r.result.passed ? "text-up" : "text-down") : "text-ink-500"}`}>{r.result ? (r.result.passed ? `Passed, ${r.result.grade}` : r.result.grade === "Ab" ? "Absent" : "Not passed") : (<span className="inline-flex items-center gap-2">Waiting <Button size="sm" variant="ghost" disabled={pending} aria-label={`Withdraw ${r.student.full_name}, ${r.course.code}`} onClick={() => run(() => withdrawSupp(r.id))}>Withdraw</Button></span>)}</td>
                </tr>
              );
            })}</tbody>
          </table>
        )}
      </CardBody>
    </Card>
  );
}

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

function Correct({ r }: { r: SuppRow }) {
  const [open, setOpen] = useState(false);
  const [marks, setMarks] = useState(r.ese_marks == null ? "" : String(Number(r.ese_marks)));
  const [absent, setAbsent] = useState(r.is_absent);
  const [reason, setReason] = useState("");
  const { msg, pending, run } = useAct();
  if (!open) return <><Button size="sm" variant="ghost" aria-label={`Correct ${r.student.full_name}, ${r.course.code}`} onClick={() => setOpen(true)}>Correct</Button><Msg m={msg} /></>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Input className="h-8 w-16 text-right text-[12px]" aria-label="Corrected marks" disabled={absent} value={marks} onChange={(e) => setMarks(e.target.value)} />
      <label className="flex items-center gap-1 text-[12px]"><input type="checkbox" checked={absent} onChange={(e) => setAbsent(e.target.checked)} />Absent</label>
      <label className="text-[12px] text-ink-700">Reason<Input required className="h-8 w-44 text-[12px]" aria-label="Reason for the correction" value={reason} onChange={(e) => setReason(e.target.value)} /></label>
      <Button size="sm" disabled={pending || reason.trim().length < 3} onClick={() => run(() => correctSupp(r.id, marks, absent, reason), () => setOpen(false))}>Save</Button>
      <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      <Msg m={msg} />
    </span>
  );
}

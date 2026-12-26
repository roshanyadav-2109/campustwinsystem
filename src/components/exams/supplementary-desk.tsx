"use client";
// Supplementary and improvement exams of a college or university, one course at a time: who sits it, a box for each mark, and a bar
// that stays in view with the next step (save, publish). Setting up an exam, copying papers and registering backlogs are in the
// title row. Rules as before: internal marks are kept, a published result is corrected only with a reason.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { columnKeys } from "@/components/marks/keys";
import { UnsavedGuard } from "@/components/marks/unsaved-guard";
import { useNavigate } from "@/components/nav-progress";
import { onControl } from "@/components/teacher/go-row";
import tb from "@/components/teacher/teacher.module.css";
import { Face, Btn, Chip, Empty, Filter, FilterBar, Fld, Input, PageHead, Select, inr } from "@/ui/parts";
import { Checkbox, Choices, ConfirmDialog, FactsRow, FactsTable, Icon, MarkCell, OpenButton, SidePanel, StateButton } from "@/ui/kit";
import { createSupplementary, copyBacklogPapers, registerBacklogs, saveSuppMarks, publishSupplementary, withdrawSupp, closeSupplementary, correctSupp } from "@/app/dashboard/supplementary/actions";
import { ExamFilter, useAct } from "./desk-parts";
import { count, day, num } from "./fmt";

export type SuppRow = { id: number; attempt: number; cia: number | null; cia_max: number | null; ese_marks: number | null; ese_max: number; is_absent: boolean; status: string;
  student: { full_name: string; admission_no: string; photo_path?: string | null; gender?: string | null } | null; course: { code: string; name: string } | null; result: { grade: string; passed: boolean } | null };
export type SuppExam = { id: number; name: string; kind: string; fee: number | null; closes: string | null; semester: string };
type Option = { id: number; name: string };
const n = (v: number | null | undefined) => (v == null ? "" : Number.isInteger(Number(v)) ? String(Number(v)) : Number(v).toFixed(2));
const typed = (r: SuppRow) => ({ marks: r.ese_marks == null ? "" : String(Number(r.ese_marks)), absent: r.is_absent });
const resultWord = (r: SuppRow) => (!r.result ? "" : r.result.passed ? `Passed, ${r.result.grade}` : r.result.grade === "Ab" ? "Absent" : "Not passed");

export function SupplementaryPage({ semesters, sessions, exam, courses, courseId, rows, openBacklogs, canPublish, regulars, papers }: {
  semesters: { id: number; label: string }[]; sessions: Option[]; exam: SuppExam | null; courses: { id: number; code: string; name?: string }[]; courseId: number; rows: SuppRow[]; openBacklogs: number; canPublish: boolean; regulars: Option[]; papers: number;
}) {
  const [panel, setPanel] = useState<"new" | "copy" | number | null>(null);
  const [ask, setAsk] = useState<"register" | "publish" | "close" | null>(null);
  const [marks, setMarks] = useState<Record<number, { marks: string; absent: boolean }>>({});
  const { msg, setMsg, pending, run, note } = useAct();
  const navigate = useNavigate();
  const at = (r: SuppRow) => marks[r.id] ?? typed(r);
  const waiting = rows.filter((r) => r.status === "registered");
  const dirty = waiting.filter((r) => { const m = at(r), o = typed(r); return m.absent !== o.absent || (!m.absent && m.marks !== o.marks); });
  const wrong = (r: SuppRow) => { const m = at(r); if (m.absent || !m.marks.trim()) return false; const v = Number(m.marks); return !Number.isFinite(v) || v < 0 || v > Number(r.ese_max); };
  const bad = waiting.filter(wrong), filled = waiting.filter((r) => at(r).absent || at(r).marks.trim()).length;
  const set = (r: SuppRow, v: Partial<{ marks: string; absent: boolean }>) => { setMsg(null); setMarks({ ...marks, [r.id]: { ...at(r), ...v } }); };
  const supp = exam?.kind === "supplementary", cur = typeof panel === "number" ? rows.find((r) => r.id === panel) : undefined;
  const course = courses.find((c) => c.id === courseId);
  const show = (p: typeof panel) => { setMsg(null); setPanel(p); };
  const act = { register: () => run(() => registerBacklogs(exam!.id), () => setAsk(null)), publish: () => run(() => publishSupplementary(exam!.id), () => setAsk(null)), close: () => run(() => closeSupplementary(exam!.id), () => setAsk(null)) };
  return (
    <div>
      <UnsavedGuard dirty={dirty.length > 0 && !pending} what="supplementary marks" />
      <PageHead title="Supplementary exams">
        {supp && regulars.length > 0 && <Btn onClick={() => show("copy")}>Copy papers</Btn>}
        {supp && <Btn kind={rows.length ? "secondary" : "primary"} disabled={pending} onClick={() => { setMsg(null); setAsk("register"); }}>Register backlogs</Btn>}
        {semesters.length > 0 && <Btn kind={exam ? "secondary" : "primary"} icon="plus" onClick={() => show("new")}>New exam</Btn>}
      </PageHead>
      {!exam ? <Empty art="no-exams" icon="exams" title="No supplementary exam yet" line={semesters.length ? undefined : "You can make one once a semester's results are published."} /> : <>
        <FilterBar>
          <ExamFilter sessions={sessions} sessionId={exam.id} />
          {courses.length > 1 && <Filter label="Course" value={String(courseId)} changed={courseId !== courses[0].id} onChange={(v) => navigate(`?session=${exam.id}&course=${v}`)} options={courses.map((c) => ({ value: String(c.id), label: c.name ? `${c.code} ${c.name}` : c.code }))} />}
        </FilterBar>
        <FactsRow facts={[["Kind", supp ? null : "Improvement"], ["Course", courses.length === 1 ? `${course?.code} ${course?.name ?? ""}` : null], ["For", exam.semester || "Every semester"], ["Fee a course", exam.fee ? inr(exam.fee) : null], ["Applications close", exam.closes ? day(exam.closes) : null],
          [exam.semester || !papers ? "Open backlogs" : `Open backlogs in ${count(papers, "course")}`, num(openBacklogs)], ["Registered", num(rows.length)]]} />
        {msg?.ok && <div className="mb-4">{note}</div>}
        {!rows.length ? <Empty icon="exams" title="Nobody registered yet" /> : (
          <table className={`kc-stick w-full text-left ${tb.table}`}>
            <thead><tr><th>Student</th><th className="max-lg:hidden">Admission no</th>{course ? null : <th className="max-lg:hidden">Course</th>}<th className="text-center max-lg:hidden">Attempt</th><th className="text-center max-lg:hidden">Internal</th><th className="text-center lg:w-[150px]">Marks</th><th className="text-center max-lg:hidden lg:w-[90px]">Out of</th><th className="text-center lg:w-[90px]">Absent</th><th className="max-lg:hidden">Result</th><th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
            <tbody>{rows.map((r) => {
              const m = at(r), open = r.status !== "published", who = r.student?.full_name ?? "Student";
              return (
                <tr key={r.id} data-row="" onClick={(e) => { if (!onControl(e) && !window.getSelection()?.toString()) show(r.id); }}>
                  <th scope="row"><span className="flex items-center gap-3"><Face name={who} photo={r.student?.photo_path} gender={r.student?.gender} size={28} />{who}</span></th><td className="whitespace-nowrap max-lg:hidden">{r.student?.admission_no}</td>
                  {course ? null : <td className="max-lg:hidden">{r.course?.code}</td>}
                  <td className="text-center tabular-nums max-lg:hidden">{r.attempt}</td>
                  <td className="whitespace-nowrap text-center tabular-nums max-lg:hidden">{r.cia == null ? "" : `${n(r.cia)}/${n(r.cia_max)}`}</td>
                  {open ? <td className="kc-mkc"><MarkCell label={`Marks for ${who}`} disabled={m.absent} value={m.absent ? "" : m.marks} problem={wrong(r) ? `0 to ${n(r.ese_max)}` : null} changed={dirty.includes(r)} data-col="supp" enterKeyHint="next" onKeyDown={columnKeys} onChange={(e) => set(r, { marks: e.target.value })} /></td>
                    : <td className="text-center tabular-nums">{r.is_absent ? "Absent" : n(r.ese_marks)}</td>}
                  <td className="text-center tabular-nums max-lg:hidden">{n(r.ese_max)}</td>
                  <td className="text-center">{open && <input type="checkbox" aria-label={`Absent: ${who}`} checked={m.absent} onChange={(e) => set(r, { absent: e.target.checked })} />}</td>
                  <td className="max-lg:hidden">{r.result ? <Chip tone={r.result.passed ? "ok" : "neutral"}>{resultWord(r)}</Chip> : "Waiting"}</td>
                  <td className="kc-go"><OpenButton label={`Details, ${who}`} open={panel === r.id} onClick={() => show(r.id)} /></td>
                </tr>);
            })}</tbody>
          </table>
        )}
        {waiting.length > 0 && (
          <div className={`kc-save ${tb.save}`} role="region" aria-label="Save and publish">
            <p aria-live="polite" className={bad.length || (msg && !msg.ok) ? "kc-warn" : undefined}>
              {bad.length ? <><Icon name="warning-circle" size={18} />{count(bad.length, "mark")} above {n(bad[0].ese_max)} or not a number</> : msg && !msg.ok && !ask ? <><Icon name="warning-circle" size={18} />{msg.text}</>
                : dirty.length ? `${count(dirty.length, "change")} not saved` : `${num(filled)}/${num(waiting.length)} marks entered${canPublish ? "" : ". The Controller of Examinations publishes results"}`}
            </p>
            {canPublish && !dirty.length && <><Btn disabled={pending} onClick={() => setAsk("close")}>Close and publish</Btn><Btn kind="primary" disabled={pending} onClick={() => setAsk("publish")}>Publish results</Btn></>}
            {(dirty.length > 0 || !canPublish) && <StateButton state={pending ? "working" : "ready"} ready="Save marks" working="Saving" done="Saved" disabled={!dirty.length || bad.length > 0} onClick={() => run(() => saveSuppMarks(dirty.map((r) => ({ id: r.id, ...at(r) }))))} />}
          </div>
        )}
      </>}

      <ConfirmDialog open={ask === "register"} onClose={() => setAsk(null)} onConfirm={act.register} busy={pending} error={msg && !msg.ok ? msg.text : null} title="Register every open backlog?" confirm="Register" keep="Not now">
        {num(openBacklogs)} open now.{exam?.fee ? ` Each student is billed ${inr(exam.fee)} a course.` : ""}
      </ConfirmDialog>
      <ConfirmDialog open={ask === "publish"} onClose={() => setAsk(null)} onConfirm={act.publish} busy={pending} error={msg && !msg.ok ? msg.text : null} title={`Publish results of ${exam?.name ?? "this exam"}?`} confirm="Publish results" keep="Not now">
        Every course is published where marks are entered. Students see them at once.
      </ConfirmDialog>
      <ConfirmDialog open={ask === "close"} onClose={() => setAsk(null)} onConfirm={act.close} busy={pending} error={msg && !msg.ok ? msg.text : null} title={`Close ${exam?.name ?? "this exam"}?`} confirm="Close and publish" keep="Not now">
        Anyone without marks is marked absent, then every result is published.
      </ConfirmDialog>
      <SidePanel open={panel === "new" || panel === "copy" || !!cur} onClose={() => setPanel(null)} title={panel === "new" ? "New exam" : panel === "copy" ? "Copy papers" : cur?.student?.full_name ?? "Student"}>
        {panel === "new" && <NewExam semesters={semesters} onDone={() => setPanel(null)} />}
        {panel === "copy" && exam && <CopyPapers sessionId={exam.id} regulars={regulars} />}
        {cur && <Registration key={cur.id} r={cur} canPublish={canPublish} />}
      </SidePanel>
    </div>
  );
}

function NewExam({ semesters, onDone }: { semesters: { id: number; label: string }[]; onDone: () => void }) {
  const [kind, setKind] = useState<"supplementary" | "improvement">("supplementary");
  const [sem, setSem] = useState(0);
  const [name, setName] = useState(""); const [fee, setFee] = useState(""); const [closes, setCloses] = useState(""); const [paperMax, setPaperMax] = useState("100");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const create = () => start(async () => {
    const r = await createSupplementary({ semesterId: kind === "improvement" && !sem ? semesters[0]?.id ?? 0 : sem, name, fee, closes, paperMax, kind });
    if (!r.ok) { setErr(r.error); return; }
    onDone();
    if (r.id) router.push(`?session=${r.id}`); else router.refresh();
  });
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); create(); }}>
      <Fld label="For"><Choices label="Kind of exam" value={kind} onChange={([v]) => setKind(v as typeof kind)} options={[{ value: "supplementary", label: "Backlogs" }, { value: "improvement", label: "Improving a passed course" }]} /></Fld>
      <Fld label="Semester" htmlFor="ne-sem"><Select id="ne-sem" value={kind === "improvement" && !sem ? semesters[0]?.id ?? 0 : sem} onChange={(e) => setSem(Number(e.target.value))}>
        {kind === "supplementary" && <option value={0}>Every semester</option>}{semesters.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Fld>
      <Fld label="Exam name" htmlFor="ne-name" error={err}><Input id="ne-name" required maxLength={80} value={name} onChange={(e) => { setErr(null); setName(e.target.value); }} /></Fld>
      <div className="grid grid-cols-2 gap-3">
        <Fld label="Fee a course, ₹" htmlFor="ne-fee"><Input id="ne-fee" inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} /></Fld>
        <Fld label="Paper out of" htmlFor="ne-max"><Input id="ne-max" inputMode="decimal" value={paperMax} onChange={(e) => setPaperMax(e.target.value)} /></Fld>
      </div>
      <Fld label="Applications and fee close on" htmlFor="ne-close"><Input id="ne-close" type="date" value={closes} onChange={(e) => setCloses(e.target.value)} /></Fld>
      <Btn type="submit" kind="primary" className="self-start" disabled={pending || name.trim().length < 3}>{pending ? "Creating…" : "Create exam"}</Btn>
    </form>
  );
}

function CopyPapers({ sessionId, regulars }: { sessionId: number; regulars: Option[] }) {
  const [from, setFrom] = useState(regulars[0]?.id ?? 0);
  const { pending, run, note } = useAct();
  return (
    <div className="flex flex-col gap-5">
      <Fld label="From" htmlFor="cp-from" hint="Papers of courses with backlogs, on the same date and time"><Select id="cp-from" value={from} onChange={(e) => setFrom(Number(e.target.value))}>{regulars.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select></Fld>
      {note}
      <Btn kind="primary" className="self-start" disabled={pending || !from} onClick={() => run(() => copyBacklogPapers(sessionId, from))}>{pending ? "Copying…" : "Copy papers"}</Btn>
    </div>
  );
}

function Registration({ r, canPublish }: { r: SuppRow; canPublish: boolean }) {
  const [marks, setMarks] = useState(typed(r).marks);
  const [absent, setAbsent] = useState(r.is_absent);
  const [reason, setReason] = useState("");
  const [asking, setAsking] = useState(false);
  const { pending, run, note, msg } = useAct();
  return (
    <div className="flex flex-col gap-6">
      <FactsTable facts={[["Admission no", r.student?.admission_no], ["Course", `${r.course?.code ?? ""} ${r.course?.name ?? ""}`.trim()], ["Attempt", r.attempt], ["Internal", r.cia == null ? null : `${n(r.cia)}/${n(r.cia_max)}, kept`],
        ["End-semester", r.is_absent ? "Absent" : r.ese_marks == null ? null : `${n(r.ese_marks)}/${n(r.ese_max)}`], ["Result", r.result ? resultWord(r) : "Waiting"]]} />
      {r.status === "published" && canPublish && (
        <section className="flex flex-col gap-4">
          <h3 className="text-[15.5px] font-semibold">Correct the result</h3>
          <Fld label={`Marks /${n(r.ese_max)}`} htmlFor="sc-m"><Input id="sc-m" inputMode="decimal" className="w-32!" disabled={absent} value={marks} onChange={(e) => setMarks(e.target.value)} /></Fld>
          <Checkbox label="Absent" checked={absent} onChange={(e) => setAbsent(e.target.checked)} />
          <Fld label="Reason" htmlFor="sc-r"><Input id="sc-r" required value={reason} onChange={(e) => setReason(e.target.value)} /></Fld>
          <Btn kind="primary" className="self-start" disabled={pending || reason.trim().length < 3} onClick={() => run(() => correctSupp(r.id, marks, absent, reason), () => setReason(""))}>{pending ? "Saving…" : "Save correction"}</Btn>
        </section>
      )}
      {!r.result && <Btn className="self-start" disabled={pending} onClick={() => setAsking(true)}>Withdraw from this exam</Btn>}
      {note}
      <ConfirmDialog open={asking} onClose={() => setAsking(false)} busy={pending} error={msg && !msg.ok ? msg.text : null} title={`Withdraw ${r.student?.full_name ?? "the student"}?`} confirm="Withdraw" onConfirm={() => run(() => withdrawSupp(r.id), () => setAsking(false))}>The fee is reduced.</ConfirmDialog>
    </div>
  );
}

"use client";
// Course feedback as a teacher reads it: each round of feedback, and in one round the teacher's own courses with the score of every
// question and the comments at the side. Scores show only after the round closes and above the fewest answers; the database checks.
import { useState, useTransition } from "react";
import { CFB_KIND, fmtWhen, pct, type CfbReport, type CfbWindow } from "@/lib/course-feedback-shared";
import { loadComments } from "@/app/dashboard/course-feedback/actions";
import { FactBlocks, Facts, Records } from "@/components/student/record-list";
import { Btn, Note, PageHead } from "@/ui/parts";
import { Bar } from "@/ui/kit";
import { StaffName } from "@/ui/student-name";

const BASE = "/dashboard/course-feedback";
const state = (w: CfbWindow) => (w.closed ? "Closed" : w.status === "open" ? "Open" : "Not open yet");

export function TeacherRounds({ windows }: { windows: CfbWindow[] }) {
  return (
    <div>
      <PageHead title="Course feedback" />
      <Records label="Course feedback" none="No feedback to show yet."
        columns={[{ label: "Feedback" }, { label: "Opens", width: "18%", wide: true }, { label: "Closes", width: "18%" }, { label: "Answered", width: "22%" }, { label: "Status", width: "13%" }]}
        rows={windows.map((w) => ({ id: w.id, name: `${CFB_KIND[w.kind]}, ${w.semester}`, href: `${BASE}?w=${w.id}`,
          cells: [`${CFB_KIND[w.kind]}, ${w.semester}`, fmtWhen(w.opensAt), fmtWhen(w.closesAt), <span key="a" className="block max-w-[200px]">{w.done}/{w.due}<Bar pct={pct(w.done, w.due)} label={`${w.done}/${w.due} answered`} /></span>, state(w)] }))} />
    </div>
  );
}

export function TeacherResults({ w, report }: { w: CfbWindow; report: CfbReport }) {
  return (
    <div>
      <PageHead title={`${CFB_KIND[w.kind]} feedback, ${w.semester}`} back={{ href: BASE, label: "Course feedback" }} />
      <FactBlocks facts={[["Answered", `${w.done}/${w.due}`], ["Status", state(w)], [w.closed ? "Closed" : "Closes", fmtWhen(w.closesAt)]]} />
      <Records label="My courses" none="Nothing to show yet."
        columns={[{ label: "Course" }, { label: "Answered", width: "24%" }, { label: "Score /5", width: "24%" }, { label: "Comments", width: "13%", align: "right" }]}
        rows={report.rows.map((r) => ({
          id: `${r.courseId}:${r.staffId}`, name: `${r.code} ${r.course}`,
          cells: [r.mine ? `${r.code} ${r.course}` : <span key="c" className="block">{r.code} {r.course}<span className="mt-1 block"><StaffName id={r.staffId} name={r.teacher} size={24} /></span></span>, `${r.done}/${r.due}`, r.shown && r.average != null ? <span key="v" className="block max-w-[200px]"><b className="font-semibold">{r.average.toFixed(2)}</b><Bar pct={(r.average / 5) * 100} label={`${r.average.toFixed(2)} out of 5`} /></span> : report.closed ? `Fewer than ${report.minResponses} answers` : "After it closes", r.shown ? r.commentCount ?? 0 : ""],
          body: (
            <>
              <Facts facts={[["Answered", `${r.done}/${r.due}`], ["Score /5", r.shown && r.average?.toFixed(2)]]} />
              {r.shown && r.byQuestion && (
                <section><h3 className="mb-3 text-[15.5px] font-semibold">Each question</h3>
                  <ul className="space-y-4">{report.questions.map((q) => { const v = r.byQuestion?.[q.k]; return v == null ? null : <li key={q.k}><span className="mb-1.5 flex gap-3"><span className="min-w-0 flex-1">{q.prompt}</span><b className="font-semibold tabular-nums">{v.toFixed(2)}</b></span><Bar pct={(v / 5) * 100} label={`${v.toFixed(2)} out of 5`} /></li>; })}</ul>
                </section>
              )}
              {r.shown && !!r.commentCount && <Said windowId={report.id} courseId={r.courseId} staffId={r.staffId} count={r.commentCount} />}
            </>
          ),
        }))} />
      {!report.closed && <p className="mt-4 text-[13px] text-[var(--ct-muted)]">Scores and comments show after the feedback closes, once at least {report.minResponses} students have answered.</p>}
    </div>
  );
}

function Said({ windowId, courseId, staffId, count }: { windowId: number; courseId: number; staffId: number; count: number }) {
  const [list, setList] = useState<string[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (list) return <section><h3 className="mb-3 text-[15.5px] font-semibold">Comments</h3><ul className="space-y-2">{list.map((c, i) => <li key={i} className="whitespace-pre-wrap rounded-[8px] bg-panel px-4 py-3">{c}</li>)}</ul></section>;
  return <div className="space-y-3"><Btn disabled={pending} onClick={() => start(async () => { const r = await loadComments(windowId, courseId, staffId); if (r.ok) setList(r.comments); else setErr(r.error); })}>{pending ? "Loading" : `Read ${count} ${count === 1 ? "comment" : "comments"}`}</Btn>{err && <Note ok={false}>{err}</Note>}</div>;
}

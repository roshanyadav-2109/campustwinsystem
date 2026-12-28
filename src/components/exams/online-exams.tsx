"use client";
// Every timetable paper, and whether it runs online. A paper that is online opens at the side: its questions, invigilators,
// live view and results. A paper that is not online has one button.
import { useState } from "react";
import { OnlineExamButton } from "@/components/proctor/online-exam-button";
import { onControl } from "@/components/teacher/go-row";
import tb from "@/components/teacher/teacher.module.css";
import { Btn, Chip, Empty, Filter, FilterBar } from "@/ui/parts";
import { FactsTable, OpenButton, SidePanel } from "@/ui/kit";
import { day, num, span } from "./fmt";

export type OnlinePaper = { paper_id: number; session: string; class: string; subject: string; component: string | null; exam_date: string; starts_at: string | null; ends_at: string | null; max_marks: number;
  test_id: number | null; published: boolean | null; questions: number; submitted: number; released: boolean | null; marks_sent: boolean | null };

const State = ({ r }: { r: OnlinePaper }) => r.test_id == null ? <Chip>Not online</Chip> : r.marks_sent ? <Chip tone="ok">Marks sent</Chip> : r.released ? <Chip tone="ok">Results released</Chip>
  : r.published ? <Chip tone="ok">Published</Chip> : <Chip>Draft</Chip>;
const nameOf = (r: OnlinePaper) => `${r.subject}${r.component && r.component !== "Theory" ? ` (${r.component})` : ""}`;

export function OnlineExams({ rows, today }: { rows: OnlinePaper[]; today: string }) {
  const [exam, setExam] = useState(""), [state, setState] = useState("");
  const [limit, setLimit] = useState(50);
  const [openId, setOpenId] = useState<number | null>(null);
  if (!rows.length) return <Empty art="no-exams" icon="exams" title="No papers in the exam timetable" action={<Btn href="/dashboard/exam-timetable">Exam timetable</Btn>} />;
  const list = rows.filter((r) => (!exam || r.session === exam) && (!state || (state === "on") === (r.test_id != null)))
    // the papers still to come first, the nearest on top; then the ones that are over, the last on top
    .sort((a, b) => Number(a.exam_date < today) - Number(b.exam_date < today) || (a.exam_date < today ? b.exam_date.localeCompare(a.exam_date) : a.exam_date.localeCompare(b.exam_date)) || (a.starts_at ?? "").localeCompare(b.starts_at ?? ""));
  const cur = rows.find((r) => r.paper_id === openId && r.test_id != null);
  return (
    <>
      <FilterBar clear={exam || state ? () => { setExam(""); setState(""); } : undefined}>
        <Filter label="Exam" value={exam} changed={!!exam} onChange={setExam} options={[{ value: "", label: "All" }, ...[...new Set(rows.map((r) => r.session))].map((x) => ({ value: x, label: x }))]} />
        <Filter label="Online" value={state} changed={!!state} onChange={setState} options={[{ value: "", label: "All" }, { value: "on", label: "Online" }, { value: "off", label: "Not online" }]} />
      </FilterBar>
      {!list.length ? <Empty art="no-results" icon="exams" title="No papers match" /> : (
        <table className={`w-full text-left ${tb.table}`}>
          <thead><tr><th>Paper</th><th>Class</th><th className="max-lg:hidden">Exam</th><th>Date</th><th className="max-lg:hidden">Time</th><th className="text-center max-lg:hidden">Questions</th><th className="text-center max-lg:hidden">Submitted</th><th className="max-lg:hidden">Status</th><th><span className="sr-only">Open</span></th></tr></thead>
          <tbody>{list.slice(0, limit).map((r) => (
            <tr key={r.paper_id} data-row={r.test_id != null ? "" : undefined} onClick={(e) => { if (r.test_id != null && !onControl(e) && !window.getSelection()?.toString()) setOpenId(r.paper_id); }}>
              <th scope="row">{nameOf(r)}</th>
              <td>{r.class}</td>
              <td className="max-lg:hidden">{r.session}</td>
              <td className="whitespace-nowrap tabular-nums">{day(r.exam_date)}</td>
              <td className="whitespace-nowrap tabular-nums max-lg:hidden">{span(r.starts_at, r.ends_at)}</td>
              <td className="text-center tabular-nums max-lg:hidden">{r.test_id == null ? "" : num(r.questions)}</td>
              <td className="text-center tabular-nums max-lg:hidden">{r.test_id == null ? "" : num(r.submitted)}</td>
              <td className="max-lg:hidden"><State r={r} /></td>
              <td className="w-px whitespace-nowrap text-right">{r.test_id == null ? <OnlineExamButton paperId={r.paper_id} /> : <OpenButton label={`Online exam, ${nameOf(r)}`} open={openId === r.paper_id} onClick={() => setOpenId(r.paper_id)} />}</td>
            </tr>))}
          </tbody>
        </table>
      )}
      {list.length > limit && <div className="more-row"><Btn size={28} onClick={() => setLimit(limit + 100)}>Show more</Btn></div>}
      <SidePanel open={!!cur} onClose={() => setOpenId(null)} title={cur ? nameOf(cur) : "Online exam"} foot={cur && <Btn kind="primary" href={`/dashboard/tests?edit=${cur.test_id}`}>Questions and rules</Btn>}>
        {cur && <>
          <FactsTable facts={[["Class", cur.class], ["Exam", cur.session], ["Date", day(cur.exam_date)], ["Time", span(cur.starts_at, cur.ends_at)], ["Marks", num(cur.max_marks)], ["Questions", num(cur.questions)], ["Submitted", num(cur.submitted)], ["Status", <State key="s" r={cur} />]]} />
          <div className="mt-5 flex flex-wrap gap-2">
            <Btn href={`/dashboard/tests?invigilate=${cur.test_id}`}>Invigilators</Btn>
            <Btn href={`/dashboard/tests?monitor=${cur.test_id}`}>Live view</Btn>
            <Btn href={`/dashboard/tests?results=${cur.test_id}`}>Results</Btn>
          </div>
        </>}
      </SidePanel>
    </>
  );
}

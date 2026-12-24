import Link from "next/link";
import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { numParam } from "@/lib/utils";
import { Btn, Card, Chip, Empty, Metric, PageHead, Track } from "@/ui/parts";
import { CFB_KIND, fmtWhen, getCourseFeedbackReport, getCourseFeedbackWindows, getMyCourseFeedback, pct } from "@/lib/data/course-feedback";
import { None } from "@/components/student/record-list";
import { TeacherResults, TeacherRounds } from "@/components/course-feedback/teacher";
import { StudentCourseFeedback } from "@/components/course-feedback/student";
import { Comments, WindowButtons, WindowForm } from "@/components/course-feedback/staff";

type SP = Promise<Record<string, string | string[] | undefined>>;
const BASE = "/dashboard/course-feedback";

// Course feedback (0982): students rate each teacher of each course they are registered in, mid-semester and end-semester.
// Not the parent-to-teacher Feedback of schools. Staff see what their role allows (own, department, all); scores only after
// a window closes and only above the institution's minimum number of answers.
export default async function CourseFeedbackPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab(BASE);
  if (denied) return denied;
  const [session, sp] = await Promise.all([getSession(), searchParams]);
  if (!session) return null;
  if (!session.school.higherEd) return <div className="mx-auto max-w-[1240px]"><PageHead title="Course feedback" /><Card><Empty icon="overview" title="For colleges and universities" /></Card></div>;

  if (session.role === "student") {
    const mine = await getMyCourseFeedback();
    return (
      <div>
        <PageHead title="Course feedback" />
        {"error" in mine ? <None>Course feedback is not available just now.</None> : <StudentCourseFeedback mine={mine} />}
      </div>
    );
  }

  const data = await getCourseFeedbackWindows();
  if ("error" in data) return <div className="mx-auto max-w-[1240px]"><PageHead title="Course feedback" /><Card><Empty icon="overview" title="Not available" /></Card></div>;
  const wid = numParam(sp.w);
  const current = data.windows.find((w) => w.id === wid) ?? null;
  const report = current ? await getCourseFeedbackReport(current.id) : null;

  // a teacher reads only their own courses
  if (!data.canRun && !data.canAll && !data.isHod) return current && report ? <TeacherResults w={current} report={report} /> : <TeacherRounds windows={data.windows} />;

  if (current && report) {
    const back = { href: BASE, label: "Course feedback" };
    const q = report.questions;
    return (
      <div className="mx-auto flex max-w-[1240px] flex-col gap-4">
        <PageHead title={`${CFB_KIND[current.kind]} feedback, ${current.semester}`} back={back}
          sub={<Chip tone={current.closed ? "neutral" : current.status === "open" ? "ok" : "link"}>{current.closed ? "Closed" : current.status === "open" ? "Open" : "Draft"}</Chip>}>
          {report.canAll && current.status !== "draft" && <Btn href={`${BASE}/csv?w=${current.id}`} kind="secondary">Download for NAAC</Btn>}
        </PageHead>
        <Card>
          <div className="grid gap-4 sm:grid-cols-4">
            <Metric label="Ratings given" value={`${current.done} of ${current.due}`} />
            <Metric label="Response rate" value={`${pct(current.done, current.due)}%`} />
            <Metric label="Students finished" value={`${current.studentsDone} of ${current.students}`} />
            <Metric label={current.closed ? "Closed" : "Closes"} value={fmtWhen(current.closesAt)} size={16} />
          </div>
          {data.canRun && !current.closed && <div className="mt-4"><WindowButtons w={current} /></div>}
          {data.canRun && current.status !== "closed" && !current.closed && <div className="mt-4 border-t border-[var(--ct-line)] pt-4"><WindowForm data={data} edit={current} /></div>}
        </Card>
        {!report.closed && <p className="ct-meta">Scores and comments show after the window closes, for teachers with at least {report.minResponses} answers.</p>}
        <Card flush title="Teachers">
          {report.rows.length === 0 ? <div className="p-5"><p className="ct-meta">Nobody to show yet.</p></div> : (
            <div className="overflow-x-auto">
              <table className="ct-table">
                <thead><tr><th className="pl-5!">Teacher</th><th>Course</th><th>Department</th><th>Answered</th><th className="text-right">Average (of 5)</th><th>Comments</th></tr></thead>
                <tbody>
                  {report.rows.map((r) => (
                    <tr key={`${r.courseId}:${r.staffId}`}>
                      <td className="pl-5!">{r.teacher}{r.mine && <span className="ct-meta"> (you)</span>}</td>
                      <td>{r.code} {r.course}</td>
                      <td>{r.department ?? ""}</td>
                      <td className="min-w-[140px]"><div className="tabular-nums">{r.done} of {r.due}</div><Track done={r.done} total={r.due} /></td>
                      <td className="text-right tabular-nums">{r.shown ? r.average?.toFixed(2) : <span className="ct-meta">{report.closed ? `Under ${report.minResponses} answers` : "After closing"}</span>}</td>
                      <td>{r.shown ? <Comments windowId={report.id} courseId={r.courseId} staffId={r.staffId} count={r.commentCount ?? 0} /> : <span className="ct-meta">Hidden</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        {report.closed && report.rows.some((r) => r.shown) && (
          <Card flush title="Question by question">
            <div className="overflow-x-auto">
              <table className="ct-table">
                <thead><tr><th className="pl-5!">Teacher</th>{q.map((x, i) => <th key={x.k} className="text-right" title={x.prompt}>Q{i + 1}</th>)}</tr></thead>
                <tbody>
                  {report.rows.filter((r) => r.shown).map((r) => (
                    <tr key={`${r.courseId}:${r.staffId}`}><td className="pl-5!">{r.teacher} <span className="ct-meta">{r.code}</span></td>
                      {q.map((x) => <td key={x.k} className="text-right tabular-nums">{r.byQuestion?.[x.k]?.toFixed(2) ?? ""}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ol className="ct-meta list-decimal px-10 pb-5 pt-3">{q.map((x) => <li key={x.k}>{x.prompt}</li>)}</ol>
          </Card>
        )}
        {report.sections.length > 0 && (
          <Card flush title="By section">
            <table className="ct-table">
              <thead><tr><th className="pl-5!">Section</th><th className="text-right">Students</th><th className="text-right">Finished</th><th className="text-right">Rate</th></tr></thead>
              <tbody>{report.sections.map((s) => <tr key={s.section}><td className="pl-5!">{s.section}</td><td className="text-right tabular-nums">{s.students}</td><td className="text-right tabular-nums">{s.finished}</td><td className="text-right tabular-nums">{pct(s.finished, s.students)}%</td></tr>)}</tbody>
            </table>
          </Card>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-[1240px] flex-col gap-4">
      <PageHead title="Course feedback">{data.canRun && <Btn href={`${BASE}/settings`} kind="secondary">Questions and rules</Btn>}</PageHead>
      <Card flush title="Feedback windows">
        {data.windows.length === 0 ? <div className="p-5"><p className="ct-meta">{data.canRun ? "No window yet. Make one below." : "No feedback to show yet."}</p></div> : (
          <table className="ct-table">
            <thead><tr><th className="pl-5!">Window</th><th>Opens</th><th>Closes</th><th>Answered</th><th>Status</th>{data.canRun && <th />}</tr></thead>
            <tbody>
              {data.windows.map((w) => (
                <tr key={w.id}>
                  <td className="pl-5!"><Link prefetch={false} className="ct-title-link" href={`${BASE}?w=${w.id}`}>{CFB_KIND[w.kind]}, {w.semester}</Link></td>
                  <td>{fmtWhen(w.opensAt)}</td>
                  <td>{fmtWhen(w.closesAt)}</td>
                  <td className="min-w-[140px]"><div className="tabular-nums">{w.done} of {w.due} ({pct(w.done, w.due)}%)</div><Track done={w.done} total={w.due} /></td>
                  <td><Chip tone={w.closed ? "neutral" : w.status === "open" ? "ok" : "link"}>{w.closed ? "Closed" : w.status === "open" ? "Open" : "Draft"}</Chip></td>
                  {data.canRun && <td className="pr-5!"><WindowButtons w={w} /></td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {data.canRun && <Card title="New window"><WindowForm data={data} /></Card>}
    </div>
  );
}

import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { numParam } from "@/lib/utils";
import { PageHead } from "@/ui/parts";
import { getCourseFeedbackReport, getCourseFeedbackWindows, getMyCourseFeedback } from "@/lib/data/course-feedback";
import { None } from "@/components/student/record-list";
import { TeacherResults, TeacherRounds } from "@/components/course-feedback/teacher";
import { StudentCourseFeedback } from "@/components/course-feedback/student";
import { FeedbackHome, FeedbackWindow } from "@/components/course-feedback/staff";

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
  if (!session.school.higherEd) return <div><PageHead title="Course feedback" /><None art="no-access">Course feedback is for colleges and universities.</None></div>;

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
  if ("error" in data) return <div><PageHead title="Course feedback" /><None>Course feedback is not available just now.</None></div>;
  const wid = numParam(sp.w);
  const current = data.windows.find((w) => w.id === wid) ?? null;
  const report = current ? await getCourseFeedbackReport(current.id) : null;

  // a teacher reads only their own courses
  if (!data.canRun && !data.canAll && !data.isHod) return current && report ? <TeacherResults w={current} report={report} /> : <TeacherRounds windows={data.windows} />;

  return current && report ? <FeedbackWindow key={current.id} w={current} data={data} report={report} /> : <FeedbackHome data={data} />;
}

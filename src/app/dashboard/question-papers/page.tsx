import { exam } from "@/lib/exam-db";
import { guardTab } from "@/lib/access";
import { getSession, getCurrentYear } from "@/lib/session";
import { istToday } from "@/lib/clock";
import { Btn, Empty, PageHead } from "@/ui/parts";
import { ExamFilter } from "@/components/exams/desk-parts";
import { createClient } from "@/lib/supabase/server";
import { MyQuestionPapers, SessionQuestionPapers, type MyPaper, type SessionPaper } from "@/components/exams/question-papers";

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// Question papers: setters and moderators per paper; private upload; release to the exam cell near the start.
export default async function QuestionPapersPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/question-papers");
  if (denied) return denied;
  const [session, year, sp] = await Promise.all([getSession(), getCurrentYear(), searchParams]);
  if (!session) return null;
  const supabase = await createClient();
  const runs = ["confidential", "exams_head", "exams_deputy", "exams_staff"].some((t) => session.accessTypes.includes(t)) || session.isAdminScope || session.isUniversityAdmin;
  const { data: mine } = await supabase.rpc("my_question_papers" as never);
  let sessions: { id: number; name: string }[] = []; let sessionId = 0; let rows: SessionPaper[] = []; let staff: { id: number; name: string }[] = [];
  if (runs && year) {
    const { data: ses } = await exam(supabase).from("exam_session" as never).select("id, name").eq("academic_year_id", year.id).order("created_at", { ascending: false });
    sessions = (ses ?? []) as unknown as { id: number; name: string }[];
    sessionId = Number(one(sp.session)) || sessions[0]?.id || 0;
    const [{ data: qp }, { data: st }] = await Promise.all([
      sessionId ? supabase.rpc("session_question_papers" as never, { p_session: sessionId } as never) : Promise.resolve({ data: [] }),
      supabase.from("staff").select("id, full_name").in("role", ["subject_teacher", "class_teacher", "principal"]).order("full_name").limit(1000),
    ]);
    rows = (qp ?? []) as unknown as SessionPaper[];
    staff = (st ?? []).map((x) => ({ id: x.id, name: x.full_name }));
    // central administration chooses setters and moderators from every campus
    if (session.isUniversityAdmin) {
      const { data: us } = await supabase.rpc("university_evaluators" as never, { p_school: session.schoolId } as never);
      staff = ((us ?? []) as unknown as { staff_id: number; name: string; campus: string }[]).map((x) => ({ id: x.staff_id, name: `${x.name} (${x.campus})` }));
    }
  }
  const my = (mine ?? []) as unknown as MyPaper[];
  return (
    <div>
      <PageHead title="Question papers" />
      {my.length > 0 && <MyQuestionPapers rows={my} titled={runs} />}
      {runs && (sessionId
        ? <SessionQuestionPapers key={sessionId} rows={rows} staff={staff} today={istToday()} titled={my.length > 0} filter={<ExamFilter sessions={sessions} sessionId={sessionId} />} />
        : <Empty art="no-exams" icon="exams" title="No exams this year yet" action={<Btn href="/dashboard/exam-timetable">Exam timetable</Btn>} />)}
      {!runs && my.length === 0 && <Empty art="no-exams" icon="exams" title="No papers to set or moderate" />}
    </div>
  );
}

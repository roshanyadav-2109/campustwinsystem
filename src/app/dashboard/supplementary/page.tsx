import { termName } from "@/lib/terms";
import { attachRows, exam } from "@/lib/exam-db";
import { acad } from "@/lib/acad-db";
import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { isExams } from "@/lib/roles";
import { EmptyState } from "@/components/ui/empty";
import { createClient } from "@/lib/supabase/server";
import { SupplementaryPage as Desk, type SuppRow } from "@/components/exams/supplementary-desk";

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// Backlogs and supplementary exams (colleges and universities): the exam cell.
export default async function SupplementaryPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/supplementary");
  if (denied) return denied;
  const [session, sp] = await Promise.all([getSession(), searchParams]);
  if (!session || !isExams(session)) return <EmptyState art="no-access" title="For the exam cell" />;
  const supabase = await createClient();
  const [{ data: sessData }, { data: semData }, { data: pub }, { data: regData }] = await Promise.all([
    exam(supabase).from("exam_session" as never).select("id, name, kind, for_semester_id, fee_per_course, registration_closes, created_at").in("kind", ["supplementary", "improvement"]).order("created_at", { ascending: false }).limit(30),
    supabase.from("semester" as never).select("id, kind, starts_on").neq("kind", "summer").order("starts_on", { ascending: false }).limit(12),
    supabase.rpc("can_publish_results" as never),
    exam(supabase).from("exam_session" as never).select("id, name").eq("kind", "regular").order("created_at", { ascending: false }).limit(20),
  ]);
  const regulars = (regData ?? []) as unknown as { id: number; name: string }[];
  const sessions = (sessData ?? []) as unknown as { id: number; name: string; kind: string; for_semester_id: number | null; fee_per_course: number | null; registration_closes: string | null }[];
  // only semesters with published results can have backlogs
  const semIds = ((semData ?? []) as unknown as { id: number }[]).map((x) => x.id);
  const withResults = new Set<number>();
  await Promise.all(semIds.map(async (id) => {
    const { count } = await exam(supabase).from("semester_result" as never).select("id", { count: "exact", head: true }).eq("semester_id", id);
    if (count) withResults.add(id);
  }));
  const allSems = ((semData ?? []) as unknown as { id: number; kind: string; starts_on: string }[]).map((s) => ({ id: s.id, label: `${termName(s.kind)} ${s.starts_on.slice(0, 4)}` }));
  const sems = allSems.filter((s) => withResults.has(s.id));
  const sessionId = Number(one(sp.session)) || sessions[0]?.id || 0;
  const cur = sessions.find((s) => s.id === sessionId) ?? null;
  let rows: SuppRow[] = [];
  let backlogCount = 0;
  let courses: { id: number; code: string; name: string }[] = [];
  let courseId = 0;
  let paperCount = 0;
  if (cur) {
    const course = Number(one(sp.course)) || 0;
    const { data: cl } = await exam(supabase).from("supp_registration" as never).select("course_id").eq("session_id", cur.id).limit(5000);
    // one read of the courses (acad) serves both the course picker and the rows below
    const cr = [...new Set(((cl ?? []) as unknown as { course_id: number }[]).map((x) => x.course_id))].map((id) => ({ course_id: id, course: null as { id: number; code: string; name: string } | null }));
    await attachRows(acad(supabase), cr, "course_id", "course", "course", "code, name");
    const courseById = new Map(cr.flatMap((x) => (x.course ? [[x.course_id, x.course] as const] : [])));
    courses = [...courseById.values()].map((c) => ({ id: c.id, code: c.code, name: c.name })).sort((a, b) => a.code.localeCompare(b.code));
    courseId = course && courses.some((c) => c.id === course) ? course : courses[0]?.id ?? 0;
    const [{ data: regs }, { data: bl }] = await Promise.all([
      exam(supabase).from("supp_registration" as never).select("id, attempt, cia, cia_max, ese_marks, ese_max, is_absent, status, student_id, course_id, result:course_result!result_id(grade, passed)")
        .eq("session_id", cur.id).eq("course_id", courseId).order("id").limit(1000),
      supabase.rpc("session_open_backlogs" as never, { p_session: cur.id } as never),
    ]);
    const regRows = (regs ?? []) as unknown as (SuppRow & { course_id: number })[];
    await attachRows(supabase, regRows, "student_id", "student", "student", "full_name, admission_no, photo_path, gender");
    for (const r of regRows) { const c = courseById.get(r.course_id); r.course = c ? { code: c.code, name: c.name } : (null as unknown as SuppRow["course"]); }
    rows = regRows;
    backlogCount = Number(bl ?? 0);
    if (cur.for_semester_id == null) {
      const { count } = await exam(supabase).from("exam_paper" as never).select("id", { count: "exact", head: true }).eq("session_id", cur.id).is("class_id", null);
      paperCount = count ?? 0;
    }
  }
  return (
    <Desk key={`${cur?.id ?? 0}-${courseId}`} semesters={sems} sessions={sessions} courses={courses} courseId={courseId} rows={rows} openBacklogs={backlogCount} canPublish={pub === true} papers={paperCount}
      regulars={cur?.kind === "supplementary" ? regulars : []}
      exam={cur && { id: cur.id, name: cur.name, kind: cur.kind, fee: cur.fee_per_course, closes: cur.registration_closes, semester: cur.for_semester_id == null ? "" : allSems.find((s) => s.id === cur.for_semester_id)?.label ?? "" }} />
  );
}

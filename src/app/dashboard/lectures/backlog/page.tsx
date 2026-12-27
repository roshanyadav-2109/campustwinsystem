import { StudentName } from "@/ui/student-name";
import { exam } from "@/lib/exam-db";
import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { BacklogClasses, NewBacklogClass } from "@/components/lead/backlog-desk";
import { Records } from "@/components/student/record-list";
import { BacklogTeacher } from "@/components/teacher/backlog-teacher";
import { Empty, PageHead, Tabs } from "@/ui/parts";
import type { Batch, Waiting, ModeRow } from "@/app/dashboard/courses/backlog-actions";

// Backlog classes (colleges): students taking a failed course again in a class of its own, at any day and time.
export default async function BacklogClassesPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const denied = await guardTab("/dashboard/lectures");
  if (denied) return denied;
  const session = await getSession();
  if (!session || session.role !== "staff") return <Empty art="no-access" icon="staff" title="For staff" />;
  const supabase = await createClient();
  const { data: semData } = await supabase.from("semester" as never).select("id").eq("is_current", true).maybeSingle();
  const sem = semData as unknown as { id: number } | null;
  if (!sem) return <div><PageHead title="Backlog classes" back={{ href: "/dashboard/lectures", label: "Lectures" }} /><Empty icon="calendar" title="No current semester" /></div>;
  const [{ data: b }, { data: w }, { data: st }, { data: modes }, { data: types }, { data: iss }] = await Promise.all([
    supabase.rpc("backlog_batches" as never, { p_semester: sem.id } as never),
    supabase.rpc("backlog_waiting" as never, { p_semester: sem.id } as never),
    supabase.from("staff").select("id, full_name").order("full_name").limit(2000),
    supabase.rpc("course_backlog_modes" as never),
    exam(supabase).from("assessment_type").select("id, name, is_numeric").order("name"),
    supabase.rpc("repeat_issues" as never, { p_semester: sem.id } as never),
  ]);
  const courses = ((modes ?? []) as unknown as ModeRow[]).filter((m) => m.backlog_mode === "separate" && m.can_change).map((m) => ({ id: m.course_id, code: m.code, name: m.name }));
  const batches = (b ?? []) as unknown as Batch[], numeric = ((types ?? []) as unknown as { id: number; name: string; is_numeric: boolean }[]).filter((t) => t.is_numeric).map((t) => ({ id: t.id, name: t.name }));
  const issues = (iss ?? []) as unknown as { student_id: number; student_name: string; course_code: string; issue: string }[];
  const manages = courses.length > 0 || batches.some((x) => x.can_manage), teach = !manages || (await searchParams).view === "teach";
  const people = ((st ?? []) as unknown as { id: number; full_name: string }[]).map((s) => ({ id: s.id, name: s.full_name })), waiting = (w ?? []) as unknown as Waiting[];
  // a teacher only marks and enters; whoever makes the classes (office, exam department, head of department) has the classes first
  return (
    <div>
      <PageHead title="Backlog classes" back={{ href: "/dashboard/lectures", label: "Lectures" }}>{courses.length > 0 && !teach && <NewBacklogClass semesterId={sem.id} courses={courses} staff={people} />}</PageHead>
      {manages && <Tabs label="Backlog classes" items={[{ href: "/dashboard/lectures/backlog", label: "Classes", active: !teach }, { href: "/dashboard/lectures/backlog?view=teach", label: "Attendance and marks", active: teach }]} />}
      {teach ? <BacklogTeacher batches={batches} types={numeric} issues={issues} /> : (
        <>
          <BacklogClasses semesterId={sem.id} batches={batches} waiting={waiting} staff={people} />
          {issues.length > 0 && <div className="mt-9"><Records label="Needs attention" title="Needs attention" columns={[{ label: "Student" }, { label: "Course", width: "20%" }, { label: "What is wrong", width: "45%" }]}
            rows={issues.map((i) => ({ id: `${i.student_id}-${i.course_code}`, name: i.student_name, cells: [<StudentName key="n" id={i.student_id} name={i.student_name} />, i.course_code, i.issue] }))} /></div>}
        </>
      )}
    </div>
  );
}

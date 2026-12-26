import { termsPerYear } from "@/lib/terms-server";
import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { ProgrammesPage as Programmes, type ClassYearRow, type CourseOpt, type DeptView, type Prereq, type ProgrammeView, type SemesterView } from "@/components/settings/programmes";
import type { ModeRow } from "@/app/dashboard/courses/backlog-actions";
import { canSetUp } from "@/lib/roles";

// Settings → Programmes and courses: departments, programmes (regulation,
// years, semesters) and the courses of each semester with their credits.
export default async function ProgrammesPage() {
  const denied = await guardTab("/dashboard/settings/programmes");
  if (denied) return denied;
  const session = await getSession();
  const supabase = await createClient();
  const terms = await termsPerYear();
  const [d, p, pc, sem, cr, pq, cl, bm] = await Promise.all([
    supabase.from("department" as never).select("id, code, name").order("code"),
    supabase.from("programme" as never).select("id, department_id, code, name, level, regulation, years, semesters, total_credits, intake").order("code"),
    supabase.schema("acad" as never).from("programme_course" as never).select("id, programme_id, semester_no, elective_group, course:course_id(code, name, kind, lecture, tutorial, practical, credits, audit)").order("semester_no").limit(5000),
    supabase.from("semester" as never).select("id, kind, starts_on, ends_on, is_current").order("starts_on"),
    supabase.schema("acad" as never).from("course" as never).select("id, code, name, shared_seat_limit, offered:programme_course(programme_id)").order("code").limit(3000),
    supabase.schema("acad" as never).from("course_prerequisite" as never).select("id, course_id, needs_course_id, kind").limit(3000),
    supabase.from("class" as never).select("id, name, programme_id, year_no").order("level"),
    supabase.rpc("course_backlog_modes" as never),
  ]);
  // programme codes from the programme list above (programme stays in public; course and programme_course are in acad)
  const progCode = new Map(((p.data ?? []) as unknown as { id: number; code: string }[]).map((x) => [x.id, x.code]));
  const courseOpts: CourseOpt[] = ((cr.data ?? []) as unknown as { id: number; code: string; name: string; shared_seat_limit: number | null; offered: { programme_id: number }[] }[])
    .map((c) => ({ id: c.id, code: c.code, name: c.name, shared_seat_limit: c.shared_seat_limit, programmes: [...new Set((c.offered ?? []).map((o) => progCode.get(o.programme_id) ?? "").filter(Boolean))] }));
  const links = (pc.data ?? []) as unknown as { id: number; programme_id: number; semester_no: number; elective_group: string | null; course: ProgrammeView["courses"][number]["course"] }[];
  const programmes: ProgrammeView[] = ((p.data ?? []) as unknown as Omit<ProgrammeView, "courses">[]).map((x) => ({ ...x, courses: links.filter((l) => l.programme_id === x.id) }));
  return (
    <Programmes departments={(d.data ?? []) as unknown as DeptView[]} programmes={programmes} semesters={(sem.data ?? []) as unknown as SemesterView[]} courses={courseOpts} prereqs={(pq.data ?? []) as unknown as Prereq[]}
      classes={(cl.data ?? []) as unknown as ClassYearRow[]} modes={(bm.data ?? []) as unknown as ModeRow[]} canEdit={canSetUp(session)} terms={terms} />
  );
}

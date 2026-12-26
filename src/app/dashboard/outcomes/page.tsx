import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { VisionMission } from "@/components/accreditation/vision-mission";
import { Empty, PageHead, Tabs } from "@/ui/parts";
import { createClient } from "@/lib/supabase/server";
import { CourseOutcomes } from "@/components/accreditation/course-outcomes";

// Course outcomes for a teacher (0270): the COs of the courses they teach this year, the CO-PO mapping,
// which tests measure each CO, and attainment from the marks they already entered.
export default async function OutcomesPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const denied = await guardTab("/dashboard/outcomes");
  if (denied) return denied;
  const session = await getSession();
  if (!session) return null;
  if (!session.school.higherEd) return <><PageHead title="Course outcomes" /><Empty art="no-access" icon="exams" title="Course outcomes are for colleges and universities" /></>;
  const supabase = await createClient();
  const { data: year } = await supabase.from("academic_year").select("id").eq("is_current", true).maybeSingle();
  const { data: allot } = year && session.staffId
    ? await supabase.from("teacher_allotment").select("subject:subject_id(course_id)" as "id").eq("staff_id", session.staffId).eq("academic_year_id", (year as { id: number }).id)
    : { data: [] };
  // subjects stay in public, courses moved to acad: the course ids first, then the courses
  const courseIds = [...new Set(((allot ?? []) as unknown as { subject: { course_id: number | null } | null }[]).map((a) => a.subject?.course_id).filter((c): c is number => c != null))];
  const { data: crs } = courseIds.length ? await supabase.schema("acad" as never).from("course" as never).select("id, code, name").in("id", courseIds) : { data: [] };
  const byId = new Map(((crs ?? []) as unknown as { id: number; code: string; name: string }[]).map((c) => [c.id, c]));
  const courses = courseIds.map((id) => byId.get(id)).filter((c): c is { id: number; code: string; name: string } => !!c).map((c) => ({ id: c.id, label: `${c.code} ${c.name}` }));
  const vision = (await searchParams).tab === "vision";
  return (
    <div>
      <PageHead title="Course outcomes" />
      <Tabs label="Course outcomes" items={[{ href: "?", label: "Course outcomes", active: !vision }, { href: "?tab=vision", label: "Vision and mission", active: vision }]} />
      {vision ? <VisionMission /> : <CourseOutcomes courses={courses} />}
    </div>
  );
}

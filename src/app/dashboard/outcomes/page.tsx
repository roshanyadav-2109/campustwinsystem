import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { createClient } from "@/lib/supabase/server";
import { CourseOutcomes } from "@/components/accreditation/course-outcomes";

// Course outcomes for a teacher (0270): the COs of the courses they teach this year, the CO-PO mapping,
// which tests measure each CO, and attainment from the marks they already entered.
export default async function OutcomesPage() {
  const denied = await guardTab("/dashboard/outcomes");
  if (denied) return denied;
  const session = await getSession();
  if (!session) return null;
  if (!session.school.higherEd) return <EmptyState art="no-results" title="Course outcomes are for colleges and universities" hint="Schools don't track CO attainment." />;
  const supabase = await createClient();
  const { data: year } = await supabase.from("academic_year").select("id").eq("is_current", true).maybeSingle();
  const { data: allot } = year && session.staffId
    ? await supabase.from("teacher_allotment").select("subject:subject_id(course:course!course_id(id, code, name))" as "id").eq("staff_id", session.staffId).eq("academic_year_id", (year as { id: number }).id)
    : { data: [] };
  const courses = [...new Map(((allot ?? []) as unknown as { subject: { course: { id: number; code: string; name: string } | null } | null }[])
    .map((a) => a.subject?.course).filter((c): c is { id: number; code: string; name: string } => !!c).map((c) => [c.id, { id: c.id, label: `${c.code} ${c.name}` }])).values()];
  return (
    <div className="space-y-4">
      <PageHeader title="Course outcomes" description="Write the outcomes (CO) of the courses you teach, map them to the programme outcomes, and tick which tests measure each. Attainment comes from the marks you enter." />
      <CourseOutcomes courses={courses} />
    </div>
  );
}

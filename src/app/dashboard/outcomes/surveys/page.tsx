import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { createClient } from "@/lib/supabase/server";
import { StudentSurveys, type MySurvey } from "@/components/accreditation/student-surveys";

// Course surveys for students (0491): how well each course (and, in the final year, the programme) met its
// outcomes. Anonymous; one answer per survey.
export default async function CourseSurveysPage() {
  const denied = await guardTab("/dashboard/outcomes/surveys");
  if (denied) return denied;
  const session = await getSession();
  if (!session) return null;
  if (!session.school.higherEd) return <EmptyState art="no-results" title="Course surveys are for colleges and universities" hint="Schools don't run outcome surveys." />;
  const supabase = await createClient();
  const { data } = await supabase.rpc("obe_my_surveys" as never);
  return (
    <div className="space-y-4">
      <PageHeader title="Course surveys" description="Rate how well your courses helped you reach their outcomes. Your answers are anonymous: teachers see only totals." />
      <StudentSurveys surveys={(data ?? []) as unknown as MySurvey[]} />
    </div>
  );
}

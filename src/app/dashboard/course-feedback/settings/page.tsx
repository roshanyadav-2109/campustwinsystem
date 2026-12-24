import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { None } from "@/components/student/record-list";
import { PageHead } from "@/ui/parts";
import { getCourseFeedbackSettings } from "@/lib/data/course-feedback";
import { SettingsForm } from "@/components/course-feedback/staff";

const BASE = "/dashboard/course-feedback";

// The institution's course feedback questions, the minimum number of answers and the hall ticket rule (IQAC / academic office).
export default async function CourseFeedbackSettingsPage() {
  const denied = await guardTab(BASE);
  if (denied) return denied;
  const session = await getSession();
  if (!session) return null;
  const back = { href: BASE, label: "Course feedback" };
  const s = session.school.higherEd && session.role !== "student" ? await getCourseFeedbackSettings() : null;
  if (!s || !s.canEdit) return <div><PageHead title="Questions and rules" back={back} /><None>Only the IQAC or the academic office can change these.</None></div>;
  return (
    <div>
      <PageHead title="Questions and rules" back={back} />
      <SettingsForm min={s.minResponses} hallTicket={s.hallTicketRule} questions={s.questions.map((q) => q.prompt)} isDefault={s.defaultQuestions} />
    </div>
  );
}

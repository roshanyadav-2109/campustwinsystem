import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { PageHeader } from "@/components/ui/page-header";
import { StudentMenuForm } from "./student-menu-form";

// Schools (0252): in a school, parents pay fees and apply for leave, so students
// don't see those pages unless the school chooses to show them.
export default async function StudentMenuSettings() {
  const denied = await guardTab("/dashboard/settings/student-menu");
  if (denied) return denied;
  const session = (await getSession())!;
  const m = session.school.modules ?? {};
  return (
    <div>
      <PageHeader title="Student menu" description="In a school, parents pay fees and apply for leave. Choose whether students also see these pages." />
      <StudentMenuForm fees={!!m.student_fees} leave={!!m.student_leave} feesModule={!!m.fees} />
    </div>
  );
}

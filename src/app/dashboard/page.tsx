import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { StudentDashboard } from "@/components/dashboards/student-dashboard";
import { GuardianDashboard } from "@/components/dashboards/guardian-dashboard";
import { TeacherDashboard } from "@/components/dashboards/teacher-dashboard";
import { PrincipalDashboard } from "@/components/dashboards/principal-dashboard";
import { OfficeDashboard } from "@/components/dashboards/office-dashboard";
import { ManagementDashboard } from "@/components/dashboards/management-dashboard";
import { HigherEdDashboard } from "@/components/dashboards/higher-ed/higher-ed-dashboard";
import { TransportHeadPanel } from "@/components/dashboards/transport-head-panel";

// Thin router: each role has its OWN dashboard file, not one file with hiding.
export default async function DashboardPage() {
  const session = (await getSession())!;
  // college and university staff: the parts their positions need (migration 0251)
  if (session.school.higherEd && ["principal", "office", "subject_teacher", "class_teacher"].includes(session.effectiveRole) && !session.accessTypes.includes("governing"))
    return <HigherEdDashboard session={session} />;
  // the head of the institution (Management / governing, 0249): read-only overview of everything
  if (session.staffRole === "management") return <ManagementDashboard session={session} />;
  switch (session.effectiveRole) {
    case "student":
      return <StudentDashboard session={session} />;
    case "guardian":
      return <GuardianDashboard session={session} />;
    case "principal":
      return <PrincipalDashboard session={session} />;
    case "office":
      return <OfficeDashboard session={session} />;
    case "transport":
      // Crew have one job on this portal; do not make them find it.
      redirect("/dashboard/transport/conductor");
    default: // subject_teacher | class_teacher (a teacher may also be the transport in-charge, 0257)
      return session.transportHead ? <><TransportHeadPanel /><TeacherDashboard session={session} /></> : <TeacherDashboard session={session} />;
  }
}

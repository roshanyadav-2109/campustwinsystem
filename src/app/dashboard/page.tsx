import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { StudentDashboard } from "@/components/dashboards/student-dashboard";
import { GuardianDashboard } from "@/components/dashboards/guardian-dashboard";
import { TeacherDashboard } from "@/components/dashboards/teacher-dashboard";
import { PrincipalDashboard } from "@/components/dashboards/principal-dashboard";
import { OfficeHome } from "@/components/dashboards/office-home";
import { ManagementDashboard } from "@/components/dashboards/management-dashboard";
import { HigherEdDashboard } from "@/components/dashboards/higher-ed/higher-ed-dashboard";
import { TransportHeadPanel } from "@/components/dashboards/transport-head-panel";
import { HealthRoomHome } from "@/components/medical/health-room-home";
import { SetupHealthPanel, ErpLinks } from "@/components/dashboards/setup-health-panel";
import { LeadHome } from "@/components/lead/parts";
import { None } from "@/components/student/record-list";
import { HealthRoomButtons } from "@/components/medical/health-room";
import { Btn } from "@/ui/parts";
import { isExams } from "@/lib/roles";
import { GoLiveHome } from "@/components/settings/golive-home";

// Thin router: each role has its OWN dashboard file, not one file with hiding.
async function DashboardBody() {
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
      return <OfficeHome session={session} />;
    case "support":
      // non-teaching staff: the school nurse gets the health room as home; others get the pages their ticks open
      if (session.medicalOfficer) return <NurseHome name={session.fullName} />;
      // the IT coordinator (0263): setup health as home
      if (session.erpCoordinator) return <ErpHome name={session.fullName} />;
      // the exam-cell account of a college or university (1004): its own office, its own home
      if (session.school.higherEd && isExams(session)) redirect("/dashboard/exam-cell");
      // college/university non-teaching staff (Finance Officer, Librarian...): their position's parts
      if (session.school.higherEd) return <HigherEdDashboard session={session} />;
      return <LeadHome name={session.fullName}><None>Your pages are in the menu.</None></LeadHome>;
    case "transport":
      // the transport in-charge (non-teaching transport staff with the in-charge tick or position) gets a transport home
      if (session.transportHead) return <TransportHome name={session.fullName} />;
      // Crew have one job on this portal; do not make them find it.
      redirect("/dashboard/transport/conductor");
    default: // subject_teacher | class_teacher (a teacher may also be the transport in-charge, 0257, or the IT coordinator, 0263)
      if (session.erpCoordinator) return <TeacherDashboard session={session} lead={<SetupHealthPanel />} />;
      if (session.medicalOfficer) return <TeacherDashboard session={session} lead={<div className="my-9"><HealthRoomHome /></div>} />;
      return <TeacherDashboard session={session} lead={session.transportHead && <TransportHeadPanel />} />;
  }
}

// Home for the transport in-charge: the fleet today, with the jobs they come here to do in its buttons.
function TransportHome({ name }: { name: string | null }) {
  return (
    <LeadHome name={name} actions={<>
      <Btn href="/dashboard/settings/transport">Buses, routes and crew</Btn>
      <Btn href="/dashboard/transport/riders">Riders</Btn>
      <Btn kind="primary" icon="transport" href="/dashboard/transport">Live buses and trips</Btn>
    </>}>
      <TransportHeadPanel />
    </LeadHome>
  );
}

// Home for the school nurse (0260): the health room today.
function NurseHome({ name }: { name: string | null }) {
  return <LeadHome name={name} actions={<HealthRoomButtons />}><HealthRoomHome bare /></LeadHome>;
}

// Home for the IT coordinator: the setup pages, then what still needs setting up.
function ErpHome({ name }: { name: string | null }) {
  return (
    <LeadHome name={name}>
      <ErpLinks />
      <SetupHealthPanel />
    </LeadHome>
  );
}

// "Who to contact" lives on its own page (Campus > Who to contact), not on the home (owner, 5 Dec).
// A new institution: the go-live checklist comes first for those who set it up (1005), above their usual home.
// A phone home has it on its own sheet, under the blue top (src/phone/home/parts.tsx).
export default async function DashboardPage() {
  const session = (await getSession())!;
  return <><div className="ph-above"><GoLiveHome session={session} /></div>{await DashboardBody()}</>;
}

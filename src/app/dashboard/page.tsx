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
import { HealthRoomHome } from "@/components/medical/health-room-home";
import { SetupHealthPanel, ErpLinks } from "@/components/dashboards/setup-health-panel";
import { PageHeader } from "@/components/ui/page-header";
import Link from "@/components/ui/hover-link";
import { WhoToContactCard } from "@/components/contacts/who-to-contact-card";

// Thin router: each role has its OWN dashboard file, not one file with hiding.
async function DashboardBody() {
  const session = (await getSession())!;
  // college and university staff: the parts their positions need (migration 0251)
  if (session.school.higherEd && ["principal", "office", "subject_teacher", "class_teacher"].includes(session.effectiveRole) && !session.accessTypes.includes("governing"))
    return session.erpCoordinator ? <><SetupHealthPanel /><HigherEdDashboard session={session} /></> : <HigherEdDashboard session={session} />;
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
    case "support":
      // non-teaching staff: the school nurse gets the health room as home; others get the pages their ticks open
      if (session.medicalOfficer) return <NurseHome name={session.fullName} />;
      // the ERP coordinator (0263): setup health as home
      if (session.erpCoordinator) return <ErpHome name={session.fullName} />;
      // college/university non-teaching staff (Finance Officer, Librarian...): their position's parts
      if (session.school.higherEd) return <HigherEdDashboard session={session} />;
      return <div><PageHeader title={`Welcome, ${session.fullName}`} description="Your pages are in the menu." /></div>;
    case "transport":
      // the transport in-charge (non-teaching transport staff with the in-charge tick or position) gets a transport home
      if (session.transportHead) return <TransportHome name={session.fullName} />;
      // Crew have one job on this portal; do not make them find it.
      redirect("/dashboard/transport/conductor");
    default: // subject_teacher | class_teacher (a teacher may also be the transport in-charge, 0257, or the ERP coordinator, 0263)
      if (session.erpCoordinator) return <><SetupHealthPanel /><TeacherDashboard session={session} /></>;
      if (session.medicalOfficer) return <><HealthRoomHome /><div className="mt-6" /><TeacherDashboard session={session} /></>;
      return session.transportHead ? <><TransportHeadPanel /><TeacherDashboard session={session} /></> : <TeacherDashboard session={session} />;
  }
}

// Home for the transport in-charge: the fleet today, then the jobs they come here to do.
function TransportHome({ name }: { name: string | null }) {
  const links: [string, string, string][] = [
    ["/dashboard/transport", "Live buses and trips", "Where every bus is, today's trips and alerts"],
    ["/dashboard/transport/riders", "Riders", "Put students on a route and stop"],
    ["/dashboard/settings/transport", "Buses, routes and crew", "Add buses and stops, assign drivers and conductors"],
  ];
  return (
    <div>
      <PageHeader title={name ? `Welcome, ${name}` : "Transport"} description="You run the institution's transport." />
      <TransportHeadPanel />
      <div className="grid gap-3 sm:grid-cols-3">
        {links.map(([href, title, sub]) => (
          <Link key={href} href={href} className="rounded-sm border border-hair bg-surface p-4 transition-colors hover:border-[#B4D6FA] hover:bg-[#F5F9FE]">
            <div className="text-[14px] font-semibold text-ink-900">{title}</div>
            <div className="mt-1 text-[13px] text-ink-700">{sub}</div>
          </Link>
        ))}
      </div>
    </div>
  );
}

// Home for the school nurse (0260): the health room today.
function NurseHome({ name }: { name: string | null }) {
  return (
    <div>
      <PageHeader title={name ? `Welcome, ${name}` : "Health room"} description="You keep the school's medical records and run the health room." />
      <HealthRoomHome />
    </div>
  );
}

// Home for the ERP coordinator: what still needs setting up, then the setup pages.
function ErpHome({ name }: { name: string | null }) {
  return (
    <div>
      <PageHeader title={name ? `Welcome, ${name}` : "Setup"} description="You look after the institution's CampusTwin setup." />
      <SetupHealthPanel />
      <ErpLinks />
    </div>
  );
}

// Every role's dashboard ends with "Who to contact" (0266): who handles what, and how to reach them.
export default async function DashboardPage() {
  const body = await DashboardBody();
  const session = (await getSession())!;
  return (<>{body}<WhoToContactCard session={session} /></>);
}

import { Suspense } from "react";
import type { Session } from "@/lib/session";
import { TodoPanel } from "@/components/dashboards/todo-panel";
import { OfficeDashboard } from "@/components/dashboards/office-dashboard";
import { TeacherDashboard } from "@/components/dashboards/teacher-dashboard";
import { DashHeader, AnnouncementsPanel, EventsPanel } from "@/components/dashboards/parts";
import { TransportHeadPanel } from "@/components/dashboards/transport-head-panel";
import {
  AffairsPanel, CoePanel, FinancePanel, HeadPanel, MenteesPanel, PanelSkeleton, RegistrarPanel, TodayStrip, WardenPanel,
} from "@/components/dashboards/higher-ed/panels";

// Home for staff at a college or university: the parts each position needs,
// on top of (or, for the head, in place of) the role's usual dashboard.
const EXAMS = ["exams_head", "exams_deputy", "exams_staff"];

function Part({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<PanelSkeleton />}>{children}</Suspense>;
}

export async function HigherEdDashboard({ session }: { session: Session }) {
  const types = session.accessTypes;
  const has = (t: string) => types.includes(t);
  const exams = types.some((t) => EXAMS.includes(t));
  // parts for positions a person may hold on top of their role
  const extra = (
    <>
      {has("finance_head") && <Part><FinancePanel /></Part>}
      {exams && <Part><CoePanel /></Part>}
      {has("student_affairs") && <Part><AffairsPanel /></Part>}
      {has("hostel") && <Part><WardenPanel /></Part>}
      {has("transport_head") && <Part><TransportHeadPanel /></Part>}
    </>
  );

  if (session.effectiveRole === "principal") {
    return (
      <div>
        <DashHeader name={session.fullName} />
        <TodoPanel session={session} />
        <Part><HeadPanel schoolId={session.schoolId} /></Part>
        {has("registrar") && <Part><RegistrarPanel /></Part>}
        {extra}
        <div className="grid gap-5 lg:grid-cols-2">
          <AnnouncementsPanel />
          <EventsPanel />
        </div>
      </div>
    );
  }

  if (session.effectiveRole === "office") {
    return (
      <div>
        <Part><RegistrarPanel /></Part>
        {extra}
        <OfficeDashboard session={session} />
      </div>
    );
  }

  // faculty (subject or class teacher), with any positions they hold
  return (
    <div>
      <Part><TodayStrip /></Part>
      {extra}
      <Part><MenteesPanel /></Part>
      <TeacherDashboard session={session} />
    </div>
  );
}

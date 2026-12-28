import { seesMoney } from "@/lib/money";
import { Suspense } from "react";
import type { Session } from "@/lib/session";
import { getDashT } from "@/i18n/server";
import { OfficeDashboard } from "@/components/dashboards/office-dashboard";
import { TeacherDashboard } from "@/components/dashboards/teacher-dashboard";
import { TransportHeadPanel } from "@/components/dashboards/transport-head-panel";
import { SetupHealthPanel } from "@/components/dashboards/setup-health-panel";
import { DepartmentPanel } from "@/components/dashboards/department-panel";
import { isScopedLead } from "@/lib/roles";
import { AccreditationPanel } from "@/components/accreditation/accreditation-panel";
import { LeadHome, News, Row, Tile, Waiting } from "@/components/lead/parts";
import { onPhone } from "@/phone/on-phone";
import { HeadPhoneHome, PositionPhoneHome } from "@/phone/home/office";
import { TeacherPhoneHome } from "@/phone/home/teacher";
import { Btn } from "@/ui/parts";
import {
  AffairsPanel, CoePanel, FinancePanel, HeadAttention, HeadPanel, LibrarianPanel, MenteesPanel, PanelSkeleton, RegistrarPanel, WardenPanel,
} from "@/components/dashboards/higher-ed/panels";

// Home for staff at a college or university: the parts each position needs,
// on top of (or, for the head, in place of) the role's usual dashboard.
// the roles whose holder may also be the IT coordinator (0263): what is still to set up shows on their home
const SETUP = ["principal", "office", "subject_teacher", "class_teacher"];
const EXAMS = ["exams_head", "exams_deputy", "exams_staff"];

function Part({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<PanelSkeleton />}>{children}</Suspense>;
}

export async function HigherEdDashboard({ session }: { session: Session }) {
  const types = session.accessTypes;
  const has = (...t: string[]) => t.some((x) => types.includes(x));
  const phone = await onPhone(); // the phone homes (src/phone/home) bring the department and the figures themselves
  const exams = types.some((t) => EXAMS.includes(t));
  // parts for positions a person may hold on top of their role
  const extra = (
    <>
      {session.erpCoordinator && SETUP.includes(session.effectiveRole) && <Part><SetupHealthPanel /></Part>}
      {has("finance_head") && <Part><FinancePanel /></Part>}
      {exams && <Part><CoePanel /></Part>}
      {has("student_affairs") && <Part><AffairsPanel /></Part>}
      {has("hostel") && <Part><WardenPanel /></Part>}
      {has("transport_head") && <Part><TransportHeadPanel /></Part>}
      {has("librarian") && <Part><LibrarianPanel /></Part>}
      {has("accreditation") && <Part><AccreditationPanel /></Part>}
    </>
  );

  if (session.effectiveRole === "principal") {
    if (phone) return <HeadPhoneHome session={session} extra={<>{has("registrar") && <Part><RegistrarPanel /></Part>}{extra}</>} />;
    const { t } = await getDashT();
    return (
      <LeadHome name={session.fullName} actions={<Btn kind="primary" href="/dashboard/announcements#new-notice">{t("dashboard.ctaPostNotice")}</Btn>}>
        <Row>
          <Tile title={t("todo.title")} size="c7"><Waiting session={session} /></Tile>
          <Tile title="Needs attention" size="c5"><HeadAttention schoolId={session.schoolId} money={seesMoney(session)} /></Tile>
        </Row>
        <Part><HeadPanel schoolId={session.schoolId} money={seesMoney(session)} /></Part>
        {has("registrar") && <Part><RegistrarPanel /></Part>}
        {extra}
        <News />
      </LeadHome>
    );
  }

  // staff whose job is a position and who teach nothing this year (Controller of Examinations, Librarian, Warden,
  // Dean of Students, Finance Officer...): only their position's parts, no teacher or office dashboard
  if (session.navRole === "support") {
    if (phone) return <PositionPhoneHome session={session} extra={extra} />;
    return (
      <LeadHome name={session.fullName}>
        {isScopedLead(session) && <Part><DepartmentPanel session={session} /></Part>}
        {extra}
        <News />
      </LeadHome>
    );
  }

  // the Finance Officer / Accounts Officer on the office role: money only, not the front office
  if (session.effectiveRole === "office" && has("finance_head") && !has("registrar", "office_staff")) {
    if (phone) return <PositionPhoneHome session={session} extra={extra} />;
    return <LeadHome name={session.fullName}><Part><FinancePanel /></Part>{session.erpCoordinator && <Part><SetupHealthPanel /></Part>}<News /></LeadHome>;
  }

  if (session.effectiveRole === "office") return <OfficeDashboard session={session} lead={<><Part><RegistrarPanel /></Part>{extra}</>} />;

  // faculty (subject or class teacher), with any positions they hold
  if (phone) return <TeacherPhoneHome session={session} extra={extra} />;
  return (
    <TeacherDashboard session={session} lead={<>{isScopedLead(session) && <Part><DepartmentPanel session={session} /></Part>}{extra}{(has("advisor") || session.isClassTeacher) && <Part><MenteesPanel /></Part>}</>} />
  );
}

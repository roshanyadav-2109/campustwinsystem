// The homes of the people who run the institution: principal, office, and college or university positions.
import { Suspense } from "react";
import { getMedicalSummary } from "@/lib/data/medical";
import { FactsTable } from "@/ui/kit";
import { roleCanOpen } from "@/lib/access";
import { getCurrentYear, type Session } from "@/lib/session";
import { financeHref, staffIn } from "@/lib/product-redirect";
import { getT } from "@/i18n/server";
import { Btn } from "@/ui/parts";
import { isScopedLead } from "@/lib/roles";
import { num, waitingLines, type Line } from "@/components/lead/parts";
import { attentionLines, Numbers as SchoolNumbers } from "@/components/dashboards/principal-dashboard";
import { frontLines, Today } from "@/components/dashboards/office-home";
import { Numbers as RecordNumbers } from "@/components/dashboards/office-dashboard";
import { headAttentionLines, HeadPanel } from "@/components/dashboards/higher-ed/panels";
import { seesMoney } from "@/lib/money";
import { QuickNav } from "@/components/dashboards/student/student-home";
import { Home, News, Part, Rows, lineRows } from "./parts";
import { Fold } from "./fold";
import { DepartmentParts, departmentRows } from "./teacher";

const D = "/dashboard";
const notice = (kind: "primary" | "secondary") => <Btn kind={kind} href={`${D}/announcements#new-notice`}>Post a notice</Btn>;

const quick = (session: Session) => {
  const he = !!session.school.higherEd;
  const all: [string, string, string][] = [
    ["Attendance", "attendance", he ? `${D}/lectures` : `${D}/attendance`], [he ? "Results" : "Progress", "results", he ? `${D}/results` : `${D}/progress`],
    ["Exam timetable", "exam-timetable", `${D}/exam-timetable`], ["Students", "hall-ticket", `${D}/students`],
  ];
  return all.filter(([, , href]) => roleCanOpen(session.navRole, href, session.school.modules, session.school.edition, session.accessTypes));
};
async function Waits({ session, more }: { session: Session; more: () => Promise<Line[] | null> }) {
  const [todo, bad] = await Promise.all([waitingLines(session), more()]);
  return <Rows title="Needs you" rows={lineRows([...todo, ...(bad ?? [])])} />;
}

export function PrincipalPhoneHome({ session }: { session: Session }) {
  return (
    <Home name={session.fullName} actions={notice("primary")}>
      <Part h={200}><Waits session={session} more={() => attentionLines(true)} /></Part>
      <Part h={210}><SchoolNumbers /></Part>
      <QuickNav links={quick(session)} />
      <Part h={180}><News /></Part>
      <Suspense fallback={null}><Health /></Suspense>
    </Home>
  );
}
// counts only, never a child's record
async function Health() {
  const m = await getMedicalSummary();
  if (!m) return null;
  return <Fold title="Health"><FactsTable facts={[["With a condition", num(m.with_conditions)], ["Visits this month", num(m.visits_month)], ["Checked this year", `${num(m.checked_this_year)}/${num(m.students)}`], ["Vaccines due soon", num(m.vaccines_due)]]} /></Fold>;
}

/** The head of a college or university. */
export function HeadPhoneHome({ session, extra }: { session: Session; extra?: React.ReactNode }) {
  const money = seesMoney(session);
  return (
    <Home name={session.fullName} actions={notice("primary")}>
      <Part h={200}><Waits session={session} more={() => headAttentionLines(session.schoolId, money)} /></Part>
      <Part h={210}><HeadPanel schoolId={session.schoolId} money={money} part="figures" /></Part>
      <QuickNav links={quick(session)} />
      {extra}
      <Part h={180}><News /></Part>
      <Fold title="Departments and exams"><HeadPanel schoolId={session.schoolId} money={money} part="lists" /></Fold>
    </Home>
  );
}

export async function OfficePhoneHome({ session, extra }: { session: Session; extra?: React.ReactNode }) {
  const he = !!session.school.higherEd, { t } = await getT(session.school.edition);
  const year = await getCurrentYear();
  return (
    <Home name={session.fullName} actions={<>
      {notice("secondary")}
      {he ? <Btn kind="primary" href={`${D}/students`}>Student records</Btn> : <Btn kind="primary" icon="fees" href={financeHref(session, "fees", "/fees/collect", `${D}/fees`)}>Collect fees</Btn>}
    </>}>
      <Part h={200}><Waits session={session} more={async () => []} /></Part>
      <Part h={210}>{he ? <RecordNumbers /> : <Today yearId={year?.id ?? null} higherEd={false} fees={!staffIn(session, "finance", "fees")} t={t} />}</Part>
      {!he && <Part h={150}><Front /></Part>}
      <QuickNav links={quick(session)} />
      {extra}
      <Part h={180}><News /></Part>
    </Home>
  );
}
async function Front() {
  return <Rows title="Front office today" rows={lineRows(await frontLines())} />;
}

/** Staff whose job is a position and who teach nothing: only what that position needs. */
export function PositionPhoneHome({ session, extra }: { session: Session; extra?: React.ReactNode }) {
  const lead = isScopedLead(session);
  return (
    <Home name={session.fullName}>
      {lead && <Part h={150}><DepartmentWaits session={session} /></Part>}
      {lead && <DepartmentParts session={session} />}
      {extra}
      <Part h={180}><News /></Part>
    </Home>
  );
}
async function DepartmentWaits({ session }: { session: Session }) {
  return <Rows title="Needs you" rows={await departmentRows(session)} />;
}

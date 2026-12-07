import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { isFinance } from "@/lib/roles";
import { numParam, strParam } from "@/lib/utils";
import { getMyChildren } from "@/lib/data/analytics";
import { chosenChildCookie } from "@/lib/chosen-child-server";
import { getFamilyScholarships, getScholarshipDesk } from "@/lib/data/scholarships";
import { Card, Choice, Empty, PageHead, Tabs } from "@/ui/parts";
import { ApplicationsView, GovtView, ReportsView, SchemesView, SponsorsView } from "@/components/scholarships/office";
import { FamilyScholarships } from "@/components/scholarships/family";

type SP = Promise<Record<string, string | string[] | undefined>>;
const BASE = "/dashboard/scholarships";
const VIEWS = [
  { key: "schemes", label: "Schemes" },
  { key: "applications", label: "Applications" },
  { key: "government", label: "Government" },
  { key: "sponsors", label: "Sponsors" },
  { key: "reports", label: "Reports" },
] as const;
type ViewKey = (typeof VIEWS)[number]["key"];

// Scholarships and sponsorships. The office (office, registrar, finance head) runs them; the principal and Management read;
// students (colleges) and parents apply and follow their own.
export default async function ScholarshipsPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab(BASE);
  if (denied) return denied;
  const [session, sp] = await Promise.all([getSession(), searchParams]);
  if (!session) return null;

  if (session.role === "student" || session.role === "guardian") {
    let studentId = session.studentId;
    let children: { id: number; full_name: string }[] = [];
    if (session.role === "guardian") {
      children = await getMyChildren();
      const asked = numParam(sp.child) ?? await chosenChildCookie();
      studentId = children.find((c) => c.id === asked)?.id ?? children[0]?.id ?? null;
    }
    if (!studentId) return <div className="mx-auto max-w-[1240px]"><PageHead title="Scholarships" /><Card><Empty icon="fees" title="No student found" /></Card></div>;
    const view = await getFamilyScholarships(studentId);
    return (
      <div className="mx-auto flex max-w-[1240px] flex-col gap-4">
        <PageHead title="Scholarships" />
        {session.role === "guardian" && children.length > 1 && (
          <Choice label="Choose a child" items={children.map((c) => ({ href: `${BASE}?child=${c.id}`, label: c.full_name, active: c.id === studentId }))} />
        )}
        <FamilyScholarships key={studentId} studentId={studentId} view={view} />
      </div>
    );
  }

  const canManage = !!session.staffId && isFinance(session);
  const desk = await getScholarshipDesk();
  const asked = strParam(sp.view);
  const waiting = desk.applications.filter((a) => a.status === "submitted").length;
  const view: ViewKey = VIEWS.find((v) => v.key === asked)?.key ?? (waiting > 0 ? "applications" : "schemes");
  return (
    <div className="mx-auto max-w-[1240px]">
      <PageHead title="Scholarships" sub={canManage ? undefined : <span>View only</span>} />
      <Tabs label="Scholarship sections" items={VIEWS.map((v) => ({ href: `${BASE}?view=${v.key}`, label: v.label, active: v.key === view, needs: v.key === "applications" ? waiting : 0 }))} />
      {view === "schemes" && <SchemesView desk={desk} canManage={canManage} />}
      {view === "applications" && <ApplicationsView desk={desk} canManage={canManage} />}
      {view === "government" && <GovtView desk={desk} canManage={canManage} />}
      {view === "sponsors" && <SponsorsView desk={desk} canManage={canManage} />}
      {view === "reports" && <ReportsView desk={desk} />}
    </div>
  );
}

import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { numParam } from "@/lib/utils";
import { getMyChildren } from "@/lib/data/analytics";
import { chosenChildCookie } from "@/lib/chosen-child-server";
import { getFamilyScholarships } from "@/lib/data/scholarships";
import { Card, Choice, Empty, PageHead } from "@/ui/parts";
import { FamilyScholarships } from "@/components/scholarships/family";

type SP = Promise<Record<string, string | string[] | undefined>>;
const BASE = "/dashboard/scholarships";

// Scholarships for students and parents: schemes open now, apply, and follow applications, awards, payments and the government
// portal status. The office runs scholarships in Eternity Finance, not here.
export default async function ScholarshipsPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab(BASE);
  if (denied) return denied;
  const [session, sp] = await Promise.all([getSession(), searchParams]);
  if (!session) return null;
  if (session.role !== "student" && session.role !== "guardian") return null;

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
      {view.offered ? <FamilyScholarships key={studentId} studentId={studentId} view={view} />
        : <Card><Empty icon="fees" title="Scholarships are not offered here" /></Card>}
    </div>
  );
}

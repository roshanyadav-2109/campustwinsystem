import { StudentName } from "@/ui/student-name";
import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { numParam } from "@/lib/utils";
import { getMyChildren } from "@/lib/data/analytics";
import { chosenChildCookie } from "@/lib/chosen-child-server";
import { getFamilyScholarships, getScholarshipsAtRisk } from "@/lib/data/scholarships";
import { Card, Chip, Choice, Empty, PageHead } from "@/ui/parts";
import { None } from "@/components/student/record-list";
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
  if (session.role !== "student" && session.role !== "guardian") {
    // 0983: mentors, class teachers, HoDs and the head see the students whose scholarship renewal is at risk
    const list = session.staffId ? await getScholarshipsAtRisk() : null;
    return (
      <div className="flex flex-col gap-4">
        <PageHead title="Scholarships at risk" />
        {!list || list.length === 0 ? <Card><Empty icon="fees" title="Nobody at risk" line="Students you mentor or teach as class teacher show here when attendance, a backlog or CGPA puts a scholarship renewal at risk." /></Card> : (
          <Card flush title="Students">
            <table className="ct-table">
              <thead><tr><th className="pl-5!">Student</th><th>Class</th><th>What puts it at risk</th></tr></thead>
              <tbody>
                {list.map((x) => (
                  <tr key={x.studentId}>
                    <td className="pl-5!"><StudentName id={x.studentId} name={x.name}>{x.name}<span className="ct-meta block">{x.admissionNo}</span></StudentName></td>
                    <td>{x.className ?? ""}</td>
                    <td><div className="flex flex-wrap gap-1.5 py-1">{x.warnings.map((w) => <Chip key={`${w.scheme}-${w.kind}`} tone="bad">{w.message}</Chip>)}</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}
      </div>
    );
  }

  let studentId = session.studentId;
  let children: { id: number; full_name: string }[] = [];
  if (session.role === "guardian") {
    children = await getMyChildren();
    const asked = numParam(sp.child) ?? await chosenChildCookie();
    studentId = children.find((c) => c.id === asked)?.id ?? children[0]?.id ?? null;
  }
  if (!studentId) return <div><PageHead title="Scholarships" /><None>No student is linked to your account.</None></div>;
  const view = await getFamilyScholarships(studentId);
  return (
    <div>
      <PageHead title="Scholarships" />
      {session.role === "guardian" && children.length > 1 && (
        <Choice label="Choose a child" items={children.map((c) => ({ href: `${BASE}?child=${c.id}`, label: c.full_name, active: c.id === studentId }))} />
      )}
      {view.offered ? <FamilyScholarships key={studentId} studentId={studentId} view={view} />
        : <None>Scholarships are not offered here.</None>}
    </div>
  );
}

import Link from "@/components/ui/hover-link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";

// Leavers by reason this year (UDISE+/AISHE dropouts, management) and students
// absent many marked days in a row (0622). Read-only; the office acts from the
// student's page or Left the school.
export type LeaverRow = { reason: string; to_status: string; class_name: string; students: number };
export type AbsenteeRow = { student_id: number; full_name: string; admission_no: string; class_section: string | null; absent_days: number; absent_since: string };

const REASON: Record<string, string> = {
  transfer: "Transfer (TC)", campus_transfer: "Campus transfer", migration: "Migration", dropout: "Dropped out", long_absence: "Long absence",
  cancelled: "Admission cancelled", rusticated: "Rusticated", expelled: "Expelled", deceased: "Passed away", graduated: "Graduated",
  passed_out: "Passed out", other: "Other", "not given": "Not given",
};

export function LeavingReports({ yearName, leavers, absentees, days }: { yearName: string; leavers: LeaverRow[]; absentees: AbsenteeRow[]; days: number }) {
  const byReason = new Map<string, number>();
  for (const r of leavers) byReason.set(r.reason, (byReason.get(r.reason) ?? 0) + Number(r.students));
  return (
    <>
      <Card>
        <CardHeader title={`Who left, and why · ${yearName}`} />
        <CardBody className="text-[13px]">
          {byReason.size === 0 ? <p className="text-ink-500">No one has left this year.</p> : (
            <table className="w-full"><tbody>
              {[...byReason.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => (
                <tr key={k}><td className="py-1 text-ink-900">{REASON[k] ?? k}</td><td className="py-1 text-right tabular text-ink-900">{n}</td></tr>
              ))}
            </tbody></table>
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={`Absent ${days} or more school days in a row`} />
        <CardBody className="text-[13px]">
          {absentees.length === 0 ? <p className="text-ink-500">No one.</p> : (
            <ul className="space-y-1">{absentees.slice(0, 50).map((a) => (
              <li key={a.student_id}><Link href={`/dashboard/students/${a.student_id}`} className="text-[#0F6CBD] hover:underline">{a.full_name}</Link>
                <span className="text-ink-500"> · {a.class_section ?? a.admission_no} · {a.absent_days} days since {a.absent_since}</span></li>
            ))}</ul>
          )}
          <p className="mt-2 text-ink-500">Talk to the family first. If the student has stopped coming, use Left the school, Long absence.</p>
        </CardBody>
      </Card>
    </>
  );
}

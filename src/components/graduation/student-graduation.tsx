import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Kpi, Note, StatusDot, day, inr, num } from "@/components/graduation/bits";
import { AuditDetail } from "@/components/graduation/audit-panel";
import { AttendanceChoice } from "@/components/graduation/attendance-choice";
import type { AuditRow } from "@/app/dashboard/graduation/actions";
import type { NepStatus } from "@/app/dashboard/graduation/nep-actions";
import { NepStudent } from "@/components/graduation/nep-student";

export type MyClearance = { run_status: string; closes_on: string | null; dept: string; status: string; amount: number | null; note: string | null };
export type MyEntry = { id: number; degree_title: string; division: string | null; cgpa: number | null; rank: number | null; medal: string | null; seat_no: number | null;
  attendance: string; graduated_at: string | null; convocation: { title: string; held_on: string; venue: string | null; choice_until: string | null; status: string } | null };

// A student's own graduation: where they stand for the degree, their clearance, and the convocation.
export function StudentGraduation({ audit, clearance, entry, today, nep }: { audit: AuditRow | null; clearance: MyClearance[]; entry: MyEntry | null; today: string; nep?: NepStatus | null }) {
  const due = clearance.filter((c) => c.status === "due");
  const waiting = clearance.filter((c) => c.status === "pending");
  return (
    <div className="space-y-4">
      {audit ? (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <Kpi label="Credits earned" value={num(audit.credits_earned)} hint={audit.credits_required != null ? `of ${num(audit.credits_required)} needed` : undefined} />
            <Kpi label="CGPA" value={audit.cgpa ?? "-"} hint={audit.min_cgpa != null ? `at least ${audit.min_cgpa} needed` : undefined} />
            <Kpi label="Active backlogs" value={audit.backlogs} />
            <Kpi label="For the degree" value={audit.eligible ? <StatusDot tone="ok" className="text-[20px]">Eligible</StatusDot> : <StatusDot tone="warn" className="text-[20px]">Not yet</StatusDot>} />
          </div>
          <Card>
            <CardHeader title="Degree audit" />
            <CardBody className="space-y-3">
              {!audit.eligible && <Note tone="warn">Still to do: {audit.reasons.join("; ")}.</Note>}
              <AuditDetail r={audit} />
            </CardBody>
          </Card>
        </>
      ) : <Note>Your degree audit is not ready.</Note>}

      {nep?.on && <NepStudent s={nep} />}

      <Card>
        <CardHeader title="Clearance (no dues)" />
        <CardBody className="text-[13.5px]">
          {!clearance.length ? <p className="text-ink-500">Clearance has not started for your batch.</p> : (
            <>
              {due.length > 0 && <div className="mb-3"><Note tone="bad">Clear these with the departments: {due.map((d) => `${d.dept}${d.amount ? ` ${inr(d.amount)}` : ""}`).join(", ")}.</Note></div>}
              {!due.length && !waiting.length && <div className="mb-3"><Note tone="ok">Every department has cleared you.</Note></div>}
              <table className="w-full"><tbody>
                {clearance.map((c) => (
                  <tr key={c.dept} className="border-t border-hair first:border-t-0">
                    <td className="py-2 pr-3">{c.dept}</td>
                    <td className="py-2 pr-3">{c.status === "clear" ? <StatusDot tone="ok">Clear</StatusDot> : c.status === "due" ? <StatusDot tone="bad">Due{c.amount ? ` ${inr(c.amount)}` : ""}</StatusDot> : <StatusDot tone="none">Waiting</StatusDot>}</td>
                    <td className="py-2 text-ink-500">{c.note}</td>
                  </tr>
                ))}
              </tbody></table>
              {clearance[0]?.closes_on && <p className="mt-2 text-[12px] text-muted">Departments clear by {day(clearance[0].closes_on)}.</p>}
            </>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Convocation" />
        <CardBody className="space-y-3 text-[13.5px]">
          {!entry ? <p className="text-ink-500">Not on a convocation roll yet. You are added when eligible and cleared by every department.</p> : (
            <>
              <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
                {entry.convocation && <><dt className="text-ink-500">Convocation</dt><dd>{entry.convocation.title}, {day(entry.convocation.held_on)}{entry.convocation.venue ? `, ${entry.convocation.venue}` : ""}</dd></>}
                <dt className="text-ink-500">Degree</dt><dd>{entry.degree_title}</dd>
                {entry.division && <><dt className="text-ink-500">Class</dt><dd>{entry.division}</dd></>}
                {entry.rank != null && <><dt className="text-ink-500">Rank in programme</dt><dd>{entry.rank}{entry.medal ? `, ${entry.medal} medal` : ""}</dd></>}
                {entry.seat_no != null && <><dt className="text-ink-500">Seat</dt><dd>{entry.seat_no}</dd></>}
                {entry.graduated_at && <><dt className="text-ink-500">Graduated</dt><dd>{day(entry.graduated_at)}</dd></>}
              </dl>
              {entry.convocation && entry.convocation.status !== "done" && (
                <AttendanceChoice entryId={entry.id} current={entry.attendance}
                  closed={!!entry.convocation.choice_until && entry.convocation.choice_until < today} until={entry.convocation.choice_until} />
              )}
            </>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

"use client";
// Teachers' leave waiting for the Head of Department or the Dean (then the registrar or office decides).
import { advanceStaffLeave, recommendStaffLeaves } from "@/app/dashboard/hr/actions";
import { Decisions, type Request } from "@/components/lead/decisions";
import { day } from "@/components/student/records";

export type LeaveStep = { id: number; staff_name: string; from_date: string; to_date: string; days: number; reason: string | null; step: string; leave_type: string | null; balance_left?: number | null; lessons?: number; covered?: number };
const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

export function LeaveSteps({ rows }: { rows: LeaveStep[] }) {
  if (!rows.length) return null;
  const list = rows.map((r) => {
    const dates = r.to_date !== r.from_date ? `${day(r.from_date)} to ${day(r.to_date)}` : day(r.from_date);
    const lessons = r.lessons ? `${r.covered ?? 0} of ${r.lessons} covered` : "None";
    return { id: r.id, name: r.staff_name, waiting: true, dates, days: Number(r.days), type: r.leave_type ?? "Leave", lessons, open: (r.lessons ?? 0) > (r.covered ?? 0),
      facts: [["Leave", r.leave_type ?? "Leave"], ["Dates", dates], ["Length", days(Number(r.days))], ["Reason", r.reason], ["Left after this", r.balance_left != null ? days(Number(r.balance_left)) : null], ["Classes in these days", lessons]] } satisfies Request & Record<string, unknown>;
  });
  return (
    <div className="mb-9" id="staff-leave">
      <Decisions title="Staff leave to decide" named rows={list} none="No leave is waiting." page={8}
        cols={[
          { head: "Teacher", lead: true, cell: (r) => r.name }, { head: "Leave", cell: (r) => r.type }, { head: "Dates", cell: (r) => r.dates }, { head: "Days", align: "r", width: "90px", cell: (r) => r.days },
          { head: "Classes with a substitute", cell: (r) => r.lessons },
        ]}
        yes={{ word: "Recommend", done: "Recommended and passed on" }} no={{ word: "Refuse", done: "Refused", needsNote: true }}
        decide={(r, ok, note) => advanceStaffLeave(r.id, ok, note)} many={recommendStaffLeaves} />
    </div>
  );
}

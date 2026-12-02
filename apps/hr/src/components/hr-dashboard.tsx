import Link from "next/link";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { Kpi, kpiStrip, linkCls } from "@/components/ui";
import { monthLabel, RUN_STATUS } from "@/lib/payroll";

type D = {
  headcount: number; joined_30: number; left_30: number; on_leave_today: number;
  pending_approvals?: number; probation_30?: number; docs_30?: number; docs_expired?: number; birthdays_7?: number;
  latest_run?: { month: string; status: string; employees: number } | null;
};

// People numbers for HR roles (and the owner, with fewer), from one database call. Counts only: no
// salary figures. Shown on Home; renders nothing for everyone else.
export async function HrDashboard({ checkedIn }: { checkedIn?: number }) {
  const ctx = await getCtx();
  if (!ctx.roles.some((r) => ["owner", "hr_head", "hr_exec"].includes(r))) return null;
  const { data } = await loose(ctx.db).rpc("home_dashboard", { p_org: ctx.org.id });
  const d = data as D | null;
  if (!d) return null;
  const hr = d.pending_approvals !== undefined;
  // Tiles link only to pages this person can open (the same tests as the menu).
  const staffList = ctx.isAdmin || ctx.isManager;
  return (
    <section aria-label="People at a glance" className="mb-4">
      <div className={kpiStrip}>
        <Kpi label="Headcount" value={d.headcount} href={staffList ? "/employees" : undefined} />
        <Kpi label="Joined, last 30 days" value={d.joined_30} />
        <Kpi label="Left, last 30 days" value={d.left_30} />
        <Kpi label="On leave today" value={d.on_leave_today} href={staffList || ctx.employeeId ? "/leave/team" : undefined} />
        {checkedIn !== undefined && <Kpi label="Checked in today" value={checkedIn} href="/register" />}
        {hr && <Kpi label="Waiting for approval" value={d.pending_approvals ?? 0} sub="leave, fixes, comp-off" href={staffList || ctx.canDecide ? "/approvals" : undefined} />}
        {hr && <Kpi label="Probation ending" value={d.probation_30 ?? 0} sub="within 30 days or overdue" />}
        {hr && <Kpi label="Documents expiring" value={d.docs_30 ?? 0} sub={d.docs_expired ? `${d.docs_expired} already expired` : "within 30 days"} href="/documents/expiring" />}
        {hr && <Kpi label="Birthdays, next 7 days" value={d.birthdays_7 ?? 0} />}
        {d.latest_run && <Kpi label="Latest payroll run" value={monthLabel(d.latest_run.month)} sub={RUN_STATUS[d.latest_run.status] ?? d.latest_run.status} href={ctx.canSeePay || ctx.isOwner ? "/payroll" : undefined} />}
      </div>
      <p className="-mt-2 text-[12.5px]"><Link href="/reports" className={linkCls}>All reports</Link></p>
    </section>
  );
}

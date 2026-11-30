import Link from "next/link";
import { requireApprover } from "@/lib/context";
import { todayIST } from "@/lib/format";
import { fmtN, monthLabel, monthStart, shiftMonth, num } from "@/lib/time";
import { PageHeader, Section, Empty, Table, td, btnGhost, Kpi, kpiStrip } from "@/components/ui";
import { TimeTabs, ATTENDANCE_TABS } from "@/components/time-nav";

export const metadata = { title: "Monthly attendance summary" };

export default async function MonthlySummary({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { db, org, isAdmin } = await requireApprover();
  const today = todayIST();
  const m1 = monthStart((await searchParams).month, today);
  const [sum, people] = await Promise.all([
    db.rpc("attendance_summary", { p_org: org.id, p_month: m1 }),
    db.from("employee").select("id, code, full_name").eq("org_id", org.id).order("full_name").limit(2000),
  ]);
  const who = new Map((people.data ?? []).map((p) => [p.id, p]));
  const rows = (sum.data ?? []).filter((r) => who.has(r.employee_id)).sort((a, b) => (who.get(a.employee_id)!.full_name).localeCompare(who.get(b.employee_id)!.full_name));
  const complete = rows[0]?.month_complete ?? m1 < today.slice(0, 8) + "01";
  const total = (k: keyof (typeof rows)[number]) => rows.reduce((s, r) => s + num(r[k]), 0);

  return (
    <div>
      <PageHeader title="Monthly attendance summary" sub={`${monthLabel(m1)}${complete ? "" : ", month not over yet"}`}>
        <Link href={`/register/month?month=${shiftMonth(m1, -1).slice(0, 7)}`} className={btnGhost}>Earlier</Link>
        {m1 < today.slice(0, 8) + "01" && <Link href={`/register/month?month=${shiftMonth(m1, 1).slice(0, 7)}`} className={btnGhost}>Later</Link>}
        <a href={`/register/month/csv?month=${m1.slice(0, 7)}`} className={btnGhost}>Download CSV</a>
      </PageHeader>
      {isAdmin && <TimeTabs items={ATTENDANCE_TABS} current="/register/month" />}

      <div className={kpiStrip}>
        <Kpi label="Employees" value={rows.length} />
        <Kpi label="Days worked" value={fmtN(total("present_days"))} />
        <Kpi label="Paid leave" value={fmtN(total("paid_leave_days"))} />
        <Kpi label="Loss of pay days" value={fmtN(total("lwp_days"))} sub="unpaid leave and absence" />
        <Kpi label="Late arrivals" value={total("late_days")} />
      </div>

      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Employee" }, { label: "Working days", right: true }, { label: "Present", right: true }, { label: "Paid leave", right: true }, { label: "Holidays and week-offs", right: true }, { label: "Loss of pay", right: true }, { label: "Late", right: true }, { label: "Early exit", right: true }, { label: "Payable", right: true }, ...(complete ? [] : [{ label: "Not decided yet", right: true }])]}>
            {rows.map((r) => {
              const p = who.get(r.employee_id)!;
              return (
                <tr key={r.employee_id}>
                  <td className={td}><span className="font-medium text-cx-text">{p.full_name}</span> <span className="text-cx-faint">{p.code}</span></td>
                  <td className={`${td} text-right tabular-nums`}>{r.working_days}</td>
                  <td className={`${td} text-right tabular-nums`}>{fmtN(r.present_days)}</td>
                  <td className={`${td} text-right tabular-nums`}>{fmtN(r.paid_leave_days)}</td>
                  <td className={`${td} text-right tabular-nums`}>{fmtN(num(r.holiday_days) + num(r.week_off_days))}</td>
                  <td className={`${td} text-right tabular-nums`}>{fmtN(r.lwp_days)}{num(r.absent_days) > 0 && <span className="text-cx-faint"> ({fmtN(r.absent_days)} absent)</span>}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.late_days}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.early_exit_days}</td>
                  <td className={`${td} text-right tabular-nums font-medium text-cx-text`}>{fmtN(r.payable_days)} / {r.employed_days}</td>
                  {!complete && <td className={`${td} text-right tabular-nums`}>{fmtN(r.pending_days)}</td>}
                </tr>
              );
            })}
          </Table>
        ) : <Empty>No employees in this month.</Empty>}
      </Section>
      <p className="mt-3 max-w-[80ch] text-[12.5px] text-cx-muted">
        Payable days = days worked, paid leave, holidays and week-offs, out of the days the person was employed this month. Days with no punch, leave or approved fix count as loss of pay once they are over.
        Payroll reads exactly these numbers.
      </p>
    </div>
  );
}

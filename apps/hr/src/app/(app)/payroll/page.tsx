import Link from "next/link";
import { loose } from "@/lib/loose";
import { requirePayOrOwner, canManagePay, inr, periodLabel, FREQ, RUN_STATUS, withCampusTotals, type CampusTotals } from "@/lib/payroll";
import { todayIST } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputCls, labelCls, btnGhost, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { createRun } from "./actions";

export const metadata = { title: "Payroll" };

type Run = { id: number; month: string; frequency: string; period_start: string; period_end: string; status: string; employee_count: number; total_gross: number | null; total_deduction: number | null; total_net: number | null; created_at: string };

export default async function Payroll() {
  const ctx = await requirePayOrOwner();
  const [{ data }, { data: ct }] = await Promise.all([
    loose(ctx.db).from("payroll_run").select("id, month, frequency, period_start, period_end, status, employee_count, total_gross, total_deduction, total_net, created_at")
      .eq("org_id", ctx.org.id).order("month", { ascending: false }).order("id", { ascending: false }),
    loose(ctx.db).rpc("run_campus_totals", { p_org: ctx.org.id }),
  ]);
  // 0900: someone limited to some campuses sees the totals of their campuses only
  const runs = ((data ?? []) as Run[]).map((r) => withCampusTotals(r, (ct ?? null) as CampusTotals));
  const manage = canManagePay(ctx);
  const lastMonth = new Date(todayIST() + "T00:00:00Z");
  lastMonth.setUTCDate(1); lastMonth.setUTCMonth(lastMonth.getUTCMonth() - 1);

  return (
    <div className="space-y-4">
      <PageHeader title="Payroll">
        {manage && <Link href="/payroll/pay" className={btnGhost}>Salaries</Link>}
        {manage && <Link href="/payroll/setup" className={btnGhost}>Components and structures</Link>}
        {ctx.canSeePay && <Link href="/payroll/people" className={btnGhost}>Statutory details</Link>}
        {ctx.canSeePay && ctx.examPay && <Link href="/payroll/exam-pay" className={btnGhost}>Exam duty pay</Link>}
      </PageHeader>

      {manage && (
        <Section title="Start a run" desc="Run it after the period ends and attendance is final. Each person is paid in the run of their pay frequency.">
          <ActionForm action={createRun} className="flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="run-freq" className={labelCls}>Pay frequency</label>
              <select required id="run-freq" name="frequency" defaultValue="monthly" className={inputCls}>
                {Object.entries(FREQ).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="run-month" className={labelCls}>Month (monthly runs)</label>
              <input id="run-month" name="month" type="month" defaultValue={lastMonth.toISOString().slice(0, 7)} className={inputCls} />
            </div>
            <div>
              <label htmlFor="run-start" className={labelCls}>First day (other runs)</label>
              <input required id="run-start" name="start" type="date" className={inputCls} />
              <p className="mt-1 max-w-[220px] text-[12px] text-cx-faint">Semi-monthly: the 1st or the 16th. A period counts in the month it ends.</p>
            </div>
            <div>
              <label htmlFor="run-note" className={labelCls}>Note (optional)</label>
              <input id="run-note" name="note" maxLength={300} className={inputCls} />
            </div>
            <Submit className={btnPrimary} pending="Starting and calculating">Start run</Submit>
          </ActionForm>
        </Section>
      )}

      <Section title="Runs" flush>
        {runs.length ? (
          <Table head={[{ label: "Period" }, { label: "Pay" }, { label: "Status" }, { label: "People", right: true }, { label: "Gross", right: true }, { label: "Net pay", right: true }, { label: "" }]}>
            {runs.map((r) => (
              <tr key={r.id}>
                <td className={td}><span className="font-medium text-cx-text">{periodLabel(r)}</span></td>
                <td className={td}>{FREQ[r.frequency] ?? r.frequency}</td>
                <td className={td}>{RUN_STATUS[r.status] ?? r.status}</td>
                <td className={`${td} text-right tabular-nums`}>{r.employee_count}</td>
                <td className={`${td} text-right tabular-nums`}>{inr(r.total_gross)}</td>
                <td className={`${td} text-right tabular-nums`}>{inr(r.total_net)}</td>
                <td className={`${td} text-right`}><Link href={`/payroll/${r.id}`} className="font-medium text-cx-link hover:underline">Open</Link></td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No runs yet.</Empty>}
      </Section>
    </div>
  );
}

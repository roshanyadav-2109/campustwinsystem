import Link from "next/link";
import { loose } from "@/lib/loose";
import { requirePayOrOwner, canManagePay, inr, monthLabel, RUN_STATUS } from "@/lib/payroll";
import { todayIST } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputCls, labelCls, btnGhost, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { createRun } from "./actions";

export const metadata = { title: "Payroll" };

type Run = { id: number; month: string; status: string; employee_count: number; total_gross: number; total_deduction: number; total_net: number; created_at: string };

export default async function Payroll() {
  const ctx = await requirePayOrOwner();
  const { data } = await loose(ctx.db).from("payroll_run").select("id, month, status, employee_count, total_gross, total_deduction, total_net, created_at")
    .eq("org_id", ctx.org.id).order("month", { ascending: false }).order("id", { ascending: false });
  const runs = (data ?? []) as Run[];
  const manage = canManagePay(ctx);
  const lastMonth = new Date(todayIST() + "T00:00:00Z");
  lastMonth.setUTCDate(1); lastMonth.setUTCMonth(lastMonth.getUTCMonth() - 1);

  return (
    <div className="space-y-4">
      <PageHeader title="Payroll" sub="Monthly runs: prepare, check, approve by a different person, pay.">
        {manage && <Link href="/payroll/pay" className={btnGhost}>Salaries</Link>}
        {manage && <Link href="/payroll/setup" className={btnGhost}>Components and structures</Link>}
        {ctx.canSeePay && <Link href="/payroll/people" className={btnGhost}>Statutory details</Link>}
      </PageHeader>

      {manage && (
        <Section title="Start a run" desc="Payroll can be run once the month has ended and attendance is final.">
          <ActionForm action={createRun} className="flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="run-month" className={labelCls}>Month</label>
              <input id="run-month" name="month" type="month" required defaultValue={lastMonth.toISOString().slice(0, 7)} className={inputCls} />
            </div>
            <div>
              <label htmlFor="run-note" className={labelCls}>Note (optional)</label>
              <input id="run-note" name="note" maxLength={300} className={inputCls} />
            </div>
            <Submit className={btnPrimary} pending="Starting">Start run</Submit>
          </ActionForm>
        </Section>
      )}

      <Section title="Runs" flush>
        {runs.length ? (
          <Table head={[{ label: "Month" }, { label: "Status" }, { label: "People", right: true }, { label: "Gross", right: true }, { label: "Net pay", right: true }, { label: "" }]}>
            {runs.map((r) => (
              <tr key={r.id}>
                <td className={td}><span className="font-medium text-cx-text">{monthLabel(r.month)}</span></td>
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

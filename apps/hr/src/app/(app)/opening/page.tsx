import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { inr } from "@/lib/payroll";
import { PageHeader, Section, Table, td, Empty, btnGhost } from "@/components/ui";
import { OpeningClient } from "@/components/opening/opening-client";

export const metadata = { title: "Opening balances" };

type Row = { id: number; employee_id: number; as_of: string; ytd_gross: number; ytd_tds: number; prev_employer_income: number; prev_employer_tds: number };

// For organisations that start Eternity part-way through the year: income and tax so far, and leave balances.
export default async function OpeningBalances() {
  const ctx = await getCtx();
  const lv = loose(ctx.db);
  const { data: types } = await lv.rpc("opening_leave_types", { p_org: ctx.org.id });
  const mayPay = ctx.roles.includes("payroll") || ctx.roles.includes("hr_head");
  const mayLeave = ctx.roles.includes("hr_head") || ctx.roles.includes("hr_exec");
  if (!mayPay && !mayLeave) redirect("/home");

  let rows: Row[] = [];
  let names = new Map<number, string>();
  if (mayPay) {
    const { data } = await lv.from("opening_balance").select("id, employee_id, as_of, ytd_gross, ytd_tds, prev_employer_income, prev_employer_tds")
      .eq("org_id", ctx.org.id).order("id", { ascending: false }).limit(50);
    rows = (data ?? []) as Row[];
    if (rows.length) {
      await lv.rpc("log_view", { p_org: ctx.org.id, p_entity: "opening balances", p_entity_id: null, p_label: "Opening balances" });
      const { data: emps } = await ctx.db.from("employee").select("id, code, full_name").in("id", rows.map((r) => r.employee_id));
      names = new Map((emps ?? []).map((e) => [e.id, `${e.code} ${e.full_name}`]));
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Opening balances" sub="For organisations that start in the middle of a tax year: income and tax so far, and leave balances">
        <Link href="/employees/import" className={btnGhost}>Import employees first</Link>
      </PageHeader>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <OpeningClient leaveTypes={(types ?? []) as { code: string; name: string }[]} mayPay={mayPay} mayLeave={mayLeave} />
        <Section title="Saved for pay and tax" desc="The latest 50" flush>
          {rows.length ? (
            <Table head={[{ label: "Employee" }, { label: "Salary so far", right: true }, { label: "Tax so far", right: true }]}>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className={td}><span className="text-cx-text">{names.get(r.employee_id) ?? "Employee"}</span><div className="text-[12.5px] text-cx-muted">First month in Eternity: {fmtDate(r.as_of)}</div></td>
                  <td className={`${td} text-right tabular-nums`}>{inr(Number(r.ytd_gross) + Number(r.prev_employer_income))}</td>
                  <td className={`${td} text-right tabular-nums`}>{inr(Number(r.ytd_tds) + Number(r.prev_employer_tds))}</td>
                </tr>
              ))}
            </Table>
          ) : <Empty>{mayPay ? "Nothing saved yet." : "Pay and tax figures are visible to payroll and the HR Head."}</Empty>}
        </Section>
      </div>
    </div>
  );
}

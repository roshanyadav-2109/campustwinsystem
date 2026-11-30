import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { inr, monthLabel } from "@/lib/payroll";
import { PageHeader, Section, Table, td, Empty } from "@/components/ui";

export const metadata = { title: "My payslips" };

type Row = { payslip_id: number; month: string; gross: number; net: number; status: string };

export default async function MyPayslips() {
  const ctx = await getCtx();
  if (!ctx.employeeId) redirect("/home");
  const { data } = await loose(ctx.db).rpc("my_payslips", { p_org: ctx.org.id });
  const rows = (data ?? []) as Row[];
  return (
    <div className="space-y-4">
      <PageHeader title="My payslips" sub="A payslip appears here once the month's payroll is approved." />
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Month" }, { label: "Gross", right: true }, { label: "Net pay", right: true }, { label: "" }]}>
            {rows.map((r) => (
              <tr key={r.payslip_id}>
                <td className={td}>{monthLabel(r.month)}</td>
                <td className={`${td} text-right tabular-nums`}>{inr(r.gross)}</td>
                <td className={`${td} text-right tabular-nums`}>{inr(r.net)}</td>
                <td className={`${td} text-right`}><Link href={`/print/payslip/${r.payslip_id}`} className="font-medium text-cx-link hover:underline">Open</Link></td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No payslips yet.</Empty>}
      </Section>
    </div>
  );
}

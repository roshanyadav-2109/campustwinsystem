import { Who } from "@/components/who";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { inr, monthLabel } from "@/lib/payroll";
import { PageHeader, Section, Table, td, tdHide, Empty } from "@/components/ui";

export const metadata = { title: "Old payslips" };
export const dynamic = "force-dynamic";

type Row = { id: number; staff_code: string | null; staff_name: string | null; month: string; gross: number; pf_deduction: number; tax_deduction: number; other_deduction: number; lwp_deduction: number; net: number };

// Payslips from before the organisation moved to Eternity, copied once by Eternity staff and kept for reading only.
export default async function Archive({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const ctx = await getCtx();
  if (!(ctx.roles.includes("payroll") || ctx.roles.includes("hr_head") || ctx.roles.includes("accounts"))) redirect("/home");
  const sp = await searchParams;
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? `${sp.month}-01` : null;
  const { data } = await loose(ctx.db).rpc("legacy_payslips", { p_org: ctx.org.id, p_month: month });
  const rows = (data ?? []) as Row[];
  return (
    <div className="space-y-4">
      <PageHeader title="Old payslips" sub="From before Eternity. Read only." />
      <form className="flex items-end gap-2" method="get">
        <div>
          <label htmlFor="month" className="mb-1 block text-[12.5px] font-medium text-cx-text-2">Month</label>
          <input id="month" name="month" type="month" defaultValue={sp.month ?? ""} className="rounded-md border border-cx-line-strong bg-cx-card px-2.5 py-1.5 text-[13.5px]" />
        </div>
        <button type="submit" className="inline-flex h-8 items-center rounded-md border border-cx-line-strong bg-cx-card px-3 text-[13px] font-medium text-cx-text hover:bg-cx-raised">Show</button>
      </form>
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Month" }, { label: "Name" }, { label: "ID no.", hide: true }, { label: "Before cuts", right: true }, { label: "PF", right: true }, { label: "Tax", right: true }, { label: "Other", right: true }, { label: "Take-home pay", right: true }]}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={td}>{monthLabel(r.month)}</td>
                <td className={td}><Who id={r.staff_code} name={r.staff_name ?? "Staff member"} /></td><td className={tdHide}>{r.staff_code}</td>
                <td className={`${td} text-right tabular-nums`}>{inr(r.gross)}</td>
                <td className={`${td} text-right tabular-nums`}>{inr(r.pf_deduction)}</td>
                <td className={`${td} text-right tabular-nums`}>{inr(r.tax_deduction)}</td>
                <td className={`${td} text-right tabular-nums`}>{inr(Number(r.other_deduction) + Number(r.lwp_deduction))}</td>
                <td className={`${td} text-right tabular-nums`}>{inr(r.net)}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No old payslips{month ? " for this month" : ""}.</Empty>}
      </Section>
      {rows.length >= 1000 && <p className="text-[13px] text-cx-muted">Showing the first 1000. Choose a month to narrow the list.</p>}
    </div>
  );
}

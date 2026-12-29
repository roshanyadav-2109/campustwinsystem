import Link from "next/link";
import { bankCtx } from "@/lib/bank/ctx";
import { loose } from "@/lib/loose";
import { STATUS } from "@/lib/bank/status";
import { amt, fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, Status, btnPrimary, linkCls } from "@/components/ui";

export const metadata = { title: "Pay many by bank file" };
export default async function Page() {
  const ctx = await bankCtx("view");
  const { data } = await loose(ctx.db).from("pay_batch").select("id, title, status, value_date, item_count, total, pay_format, created_at").eq("org_id", ctx.org.id).order("id", { ascending: false }).limit(60);
  const rows = (data ?? []) as { id: number; title: string; status: string; value_date: string; item_count: number; total: number; pay_format: string }[];
  return (
    <div>
      <PageHeader title="Pay many by bank file" sub="Pick the bills to pay, a second person approves, then you download the bulk NEFT / RTGS file and upload it to your own bank. Eternity never holds or moves your money.">
        {ctx.manage && <Link href="/bank/payments/new" className={btnPrimary}>New bank payment file</Link>}
      </PageHeader>
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Batch" }, { label: "Pay on" }, { label: "Payments", right: true }, { label: "Total", right: true }, { label: "Layout" }, { label: "Status" }]}>
            {rows.map((r) => (
              <tr key={r.id}><td className={td}><Link href={`/bank/payments/${r.id}`} className={linkCls}>{r.title}</Link></td><td className={td}>{fmtDate(r.value_date)}</td>
                <td className={`${td} text-right tabular-nums`}>{r.item_count}</td><td className={`${td} text-right tabular-nums`}>{amt(r.total)}</td><td className={td}>{r.pay_format.toUpperCase()}</td>
                <td className={td}><Status tone={STATUS[r.status]?.[1] ?? "off"}>{STATUS[r.status]?.[0] ?? r.status}</Status></td></tr>
            ))}
          </Table>
        ) : <Empty>No payment file yet. Pick the bills to pay and make one.</Empty>}
      </Section>
    </div>
  );
}

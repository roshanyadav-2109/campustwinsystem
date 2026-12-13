import Link from "@/components/ui/hover-link";
import { requirePerm } from "@/lib/support";
import * as B from "@/lib/billing";
import { inr, dmy } from "@/lib/sales-shared";
import { ZoneHeader, ConsoleTable } from "@/components/console/table";

export const metadata = { title: "Invoices" };
const TABS: [string, string][] = [["", "All"], ["open", "Open"], ["paid", "Paid"], ["proforma", "Proforma"]];

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const u = await requirePerm("money.view");
  const s = (await searchParams).s ?? "";
  const r = await B.invoices(u.email, s || null);
  return (
    <div>
      <ZoneHeader title="Invoices" sub={r.company_ready ? "Tax invoices in the CT series, one per financial year." : "Our GSTIN or state is not set yet, so new invoices are proforma. Set them in Company details."} />
      <div className="mb-3 flex gap-1.5">{TABS.map(([k, l]) => (
        <Link key={k} href={k ? `/console/billing/invoices?s=${k}` : "/console/billing/invoices"}
          className={`inline-flex h-8 items-center rounded-md border px-3 text-[13px] font-medium ${s === k ? "border-cx-text bg-cx-raised text-cx-text" : "border-cx-line-strong bg-cx-card text-cx-text-2 hover:bg-cx-raised"}`}>{l}</Link>))}</div>
      <ConsoleTable rows={r.rows ?? []} rowKey={(i) => i.id} empty="No invoices yet."
        columns={[
          { key: "n", label: "Invoice", render: (i) => <a href={`/console/billing/invoices/${i.id}/print`} target="_blank" rel="noreferrer" className="font-medium text-cx-link hover:underline">{i.number}</a> },
          { key: "k", label: "Kind", render: (i) => (i.kind === "tax" ? "Tax invoice" : "Proforma") },
          { key: "c", label: "Customer", render: (i) => <Link href={`/console/billing/customers/${i.customer_id}`} className="hover:underline">{i.customer}</Link> },
          { key: "d", label: "Date", render: (i) => dmy(i.issue_date) },
          { key: "u", label: "Due", render: (i) => dmy(i.due_date) },
          { key: "t", label: "Total", align: "right", render: (i) => inr(i.total) },
          { key: "p", label: "Waiting to clear", align: "right", render: (i) => inr(i.money.pending) },
          { key: "b", label: "Balance", align: "right", render: (i) => inr(Math.max(0, i.money.due)) },
          { key: "s", label: "Status", render: (i) => (i.status === "paid" ? "Paid" : i.status === "cancelled" ? "Cancelled" : i.due_date < new Date().toISOString().slice(0, 10) ? "Overdue" : "Open") },
        ]} />
    </div>
  );
}

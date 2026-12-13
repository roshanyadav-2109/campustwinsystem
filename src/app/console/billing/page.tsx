import Link from "@/components/ui/hover-link";
import { requirePerm } from "@/lib/support";
import * as B from "@/lib/billing";
import { inr, dmy } from "@/lib/sales-shared";
import { ZoneHeader, ConsoleTable, Kpi, kpiStrip } from "@/components/console/table";
import { Dot } from "@/components/console/ui";

export const metadata = { title: "Billing" };

// Every accepted quote is a customer here: waiting to go live (ready or not), live, or restricted.
export default async function BillingCustomers() {
  const u = await requirePerm("money.view", "golive");
  const r = await B.customers(u.email);
  const rows = r.rows ?? [];
  const waiting = rows.filter((c) => !c.live_at);
  const ready = waiting.filter((c) => c.ready.ready).length;
  const state = (c: B.Customer) => c.restricted ? <span className="inline-flex items-center gap-1.5"><Dot tone="bad" />Restricted</span>
    : c.live_at ? <span className="inline-flex items-center gap-1.5"><Dot tone="ok" />Live</span>
    : c.ready.ready ? <span className="inline-flex items-center gap-1.5"><Dot tone="warn" />Ready to go live</span>
    : <span className="inline-flex items-center gap-1.5"><Dot tone="off" />Waiting for payment</span>;
  return (
    <div>
      <ZoneHeader title="Customers" sub="Accepted quotes. Each has its invoices and payments; Onboarding starts the account once the go-live rule is met." />
      <div className={kpiStrip}>
        <Kpi label="Waiting to go live" value={waiting.length} sub={`${ready} ready`} />
        <Kpi label="Live" value={rows.filter((c) => c.live_at).length} />
        <Kpi label="Waiting to clear" value={inr(rows.reduce((n, c) => n + Number(c.money.pending), 0))} />
        <Kpi label="Still owed" value={inr(rows.reduce((n, c) => n + Math.max(0, Number(c.money.due) - Number(c.money.pending)), 0))} />
      </div>
      <ConsoleTable rows={rows} rowKey={(c) => c.id} empty="No accepted quotes yet. They appear here when a customer accepts one."
        columns={[
          { key: "n", label: "Customer", render: (c) => <Link href={`/console/billing/customers/${c.id}`} className="font-medium text-cx-link hover:underline">{c.name}</Link> },
          { key: "q", label: "Quote", render: (c) => `${c.quote.number} v${c.quote.revision}` },
          { key: "s", label: "State", render: state },
          { key: "t", label: "Invoiced", align: "right", render: (c) => inr(c.money.total) },
          { key: "c", label: "Cleared", align: "right", render: (c) => inr(c.money.cleared) },
          { key: "p", label: "Waiting to clear", align: "right", render: (c) => inr(c.money.pending) },
          { key: "d", label: "Latest cheque date", render: (c) => dmy(c.latest_instrument_date) },
          { key: "a", label: "Accepted", render: (c) => dmy(c.created_at) },
        ]} />
    </div>
  );
}

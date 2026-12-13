import Link from "@/components/ui/hover-link";
import { can, requirePerm } from "@/lib/support";
import * as B from "@/lib/billing";
import { inr, dmy } from "@/lib/sales-shared";
import { ZoneHeader, ConsoleTable, Kpi, kpiStrip } from "@/components/console/table";
import { RemindedButton } from "@/components/console/billing-forms";

export const metadata = { title: "Money pending" };

// Money not in hand yet: post-dated and uncleared cheques / DDs, bounces not paid again, transfers to confirm, POs coming due,
// unpaid and overdue invoices. Reminders show as due; no email is sent automatically (there is no sender yet), so whoever
// reminds the customer marks it here.
export default async function PendingPage() {
  const u = await requirePerm("money.view", "golive");
  const r = await B.pending(u.email);
  const rows = r.rows ?? [];
  const last = r.last_reminders ?? {};
  const limit = r.restrict_after_days ?? 15;
  const remind = can(u, "money.manage", "golive");
  return (
    <div>
      <ZoneHeader title="Money pending" sub={`Live and waiting accounts with money not yet cleared. Past ${limit} days overdue, or after a bounce, Billing may restrict access.`} />
      <div className={kpiStrip}>
        <Kpi label="Post-dated or uncleared" value={inr(rows.filter((x) => ["post-dated", "to deposit", "deposited, not cleared"].includes(x.kind)).reduce((n, x) => n + Number(x.amount), 0))} />
        <Kpi label="Bounced" value={rows.filter((x) => x.kind === "bounced").length} />
        <Kpi label="Overdue" value={inr(rows.filter((x) => x.overdue_days > 0 && x.kind !== "bounced").reduce((n, x) => n + Number(x.amount), 0))} />
        <Kpi label="Reminders due" value={rows.filter((x) => x.reminder_due).length} />
      </div>
      <ConsoleTable rows={rows} rowKey={(x) => x.ref} empty="Nothing pending."
        columns={[
          { key: "c", label: "Customer", render: (x) => <Link href={`/console/billing/customers/${x.customer_id}`} className="font-medium text-cx-link hover:underline">{x.customer}</Link> },
          { key: "k", label: "What", render: (x) => <span>{x.kind[0].toUpperCase() + x.kind.slice(1)}<span className="block text-[12px] text-cx-muted">{x.what} · {x.invoice}</span></span> },
          { key: "a", label: "Amount", align: "right", render: (x) => inr(x.amount) },
          { key: "w", label: "Date", render: (x) => dmy(x.when) },
          { key: "o", label: "Overdue", align: "right", render: (x) => (x.overdue_days > 0 ? `${x.overdue_days} days` : "-") },
          { key: "l", label: "Account", render: (x) => (x.restricted ? "Restricted" : x.live ? (x.overdue_days >= limit || x.kind === "bounced" ? "Live, may restrict" : "Live") : "Not live") },
          { key: "r", label: "Reminder", render: (x) => (
            <span className="inline-flex flex-wrap items-center gap-2">{x.reminder_due ? <strong className="text-cx-text">Due</strong> : <span className="text-cx-muted">Not yet</span>}
              {last[x.ref] && <span className="text-[12px] text-cx-muted">last {dmy(last[x.ref])}</span>}
              {remind && x.reminder_due && <RemindedButton customer={x.customer_id} refKey={x.ref} />}</span>) },
        ]} />
    </div>
  );
}

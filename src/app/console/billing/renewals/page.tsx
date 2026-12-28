import Link from "@/components/ui/hover-link";
import { requirePerm } from "@/lib/support";
import * as B from "@/lib/billing";
import { inr, dmy } from "@/lib/sales-shared";
import { ZoneHeader, ConsoleTable, Kpi, kpiStrip } from "@/components/console/table";
import { Section } from "@/components/console/ui";
import { RemindedButton } from "@/components/console/billing-forms";
import { IssuePeriod } from "@/components/console/contract-forms";

export const metadata = { title: "Renewals and growth" };

const cust = (id: number, name: string) => <Link href={`/console/billing/customers/${id}`} className="font-medium text-cx-link hover:underline">{name}</Link>;
const periodName = (p: B.Period) => `Year ${p.year}${p.periods === 4 ? `, quarter ${p.period}` : p.periods === 12 ? `, month ${p.period}` : ""}`;
const TU: Record<string, string> = { draft: "To tell the customer", told: "Customer told", invoiced: "Invoiced", waived: "Waived" };

// Renewals coming (reminders due 90, 60 and 30 days before), scheduled invoices to issue, and customers with more students than
// their contract (1021). Reminders are shown, not sent: there is no email sender yet, so whoever reminds marks it here.
export default async function RenewalsPage() {
  const u = await requirePerm("money.view");
  const r = await B.renewals(u.email);
  const ren = r.renewals ?? [];
  const toIssue = r.to_issue ?? [];
  const over = r.over ?? [];
  const manage = !!r.can_manage;
  return (
    <div className="space-y-4">
      <ZoneHeader title="Renewals and growth" />
      <div className={kpiStrip}>
        <Kpi label="Renewals in 120 days" value={ren.filter((x) => x.days >= 0).length} />
        <Kpi label="Renewal reminders due" value={ren.filter((x) => x.due && !x.reminded?.[String(x.due)]).length} />
        <Kpi label="Invoices to issue" value={toIssue.length} />
        <Kpi label="Over contract" value={over.length} />
        <Kpi label="True-ups open" value={r.trueups_open ?? 0} />
      </div>

      <Section title="Renewals coming" flush>
        <ConsoleTable bare rows={ren} rowKey={(x) => x.customer_id} empty="No contract ends in the next 120 days."
          columns={[
            { key: "c", label: "Customer", render: (x) => <span>{cust(x.customer_id, x.customer)}<span className="block text-[12px] text-cx-muted">{x.years}-year contract{x.restricted ? " · restricted" : ""}</span></span> },
            { key: "d", label: "Renews", render: (x) => dmy(x.renewal_on) },
            { key: "n", label: "Days", align: "right", render: (x) => (x.days < 0 ? <strong className="text-cx-bad">{-x.days} days past</strong> : x.days) },
            { key: "r", label: "Reminder", render: (x) => {
              const done = x.due ? x.reminded?.[String(x.due)] : null;
              return x.due ? (
                <span className="inline-flex flex-wrap items-center gap-2">
                  {done ? <span className="text-cx-muted">{x.due}-day reminder done {dmy(done)}</span> : <strong className="text-cx-text">{x.due}-day reminder due</strong>}
                  {manage && !done && <RemindedButton customer={x.customer_id} refKey={`ren:${x.customer_id}:${x.due}`} />}
                </span>
              ) : <span className="text-cx-muted">Not yet</span>;
            } },
          ]} />
      </Section>

      <Section title="Invoices to issue" desc="Scheduled invoices whose period starts within 30 days (or has started). Year 2 and 3 invoices use the latest student count, never below the contracted minimum." flush>
        <ConsoleTable bare rows={toIssue} rowKey={(x) => `${x.customer_id}-${x.year}-${x.period}`} empty="Nothing to issue."
          columns={[
            { key: "c", label: "Customer", render: (x) => cust(x.customer_id, x.customer) },
            { key: "p", label: "Period", render: (x) => periodName(x) },
            { key: "o", label: "From", render: (x) => dmy(x.on) },
            { key: "a", label: "", align: "right", render: (x) => (manage ? <IssuePeriod id={x.customer_id} year={x.year} period={x.period} /> : null) },
          ]} />
      </Section>

      <Section title="Students over contract" desc="The latest count above the students billed for that contract year. Extra students beyond the allowance become a true-up, which the customer is told about first." flush>
        <ConsoleTable bare rows={over} rowKey={(x) => x.customer_id} empty="No customer has more students than billed."
          columns={[
            { key: "c", label: "Customer", render: (x) => cust(x.customer_id, x.customer) },
            { key: "n", label: "Counted", align: "right", render: (x) => <span>{x.counted.toLocaleString("en-IN")}<span className="block text-[12px] text-cx-muted">{dmy(x.counted_on)}</span></span> },
            { key: "b", label: "Billed for", align: "right", render: (x) => x.base.toLocaleString("en-IN") },
            { key: "o", label: "Over", align: "right", render: (x) => <strong className="text-cx-text">{x.over.toLocaleString("en-IN")}</strong> },
            { key: "a", label: "Allowance", align: "right", render: (x) => x.allowance.toLocaleString("en-IN") },
            { key: "t", label: "True-up", render: (x) => (x.trueup ? <span>{TU[x.trueup.status] ?? x.trueup.status} · {inr(x.trueup.amount)}</span> : <span className="text-cx-muted">Within the allowance</span>) },
          ]} />
      </Section>
    </div>
  );
}

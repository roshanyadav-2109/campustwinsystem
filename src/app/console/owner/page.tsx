import Link from "@/components/ui/hover-link";
import { requirePerm } from "@/lib/support";
import { dashboard } from "@/lib/owner-dashboard";
import { inr, dmy } from "@/lib/sales-shared";
import { roleNames } from "@/lib/console-roles";
import { ZoneHeader, ConsoleTable, Kpi, kpiStrip } from "@/components/console/table";
import { Section } from "@/components/console/ui";
import { MeterList } from "@/components/console/meter-list";
import { ColumnBars } from "@/components/console/column-bars";

export const metadata = { title: "Owner dashboard" };

// The period: this financial year so far (default), the last 30 or 90 days.
const PERIODS = { fy: "This financial year", "90d": "Last 90 days", "30d": "Last 30 days" } as const;
type Period = keyof typeof PERIODS;
const lakh = (n: number) => (Math.abs(n) >= 1e5 ? `₹${(n / 1e5).toLocaleString("en-IN", { maximumFractionDigits: 2 })} L` : inr(n));
const sinceDays = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const month = (m: string) => new Date(m + "-01T00:00:00Z").toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });

export default async function OwnerDashboard({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const u = await requirePerm("owner.dash");
  const raw = (await searchParams).p;
  const p: Period = raw && raw in PERIODS ? (raw as Period) : "fy";
  const from = p === "fy" ? null : sinceDays(p === "30d" ? 30 : 90);
  const d = await dashboard(u.email, from, null);
  if (d.error) return <p role="alert" className="text-[13.5px] text-cx-bad">{d.error}</p>;
  const f = d.funnel;
  const winRate = f.won + f.lost ? Math.round((f.won / (f.won + f.lost)) * 100) : null;
  const collectedPct = d.revenue.invoiced ? Math.round((d.revenue.collected / d.revenue.invoiced) * 100) : null;
  return (
    <div className="space-y-4">
      <ZoneHeader title="Owner dashboard" sub={`${dmy(d.from)} to ${dmy(d.to)}`} />
      <div role="tablist" aria-label="Period" className="inline-flex rounded-md border border-cx-line-strong bg-cx-card p-0.5">
        {(Object.keys(PERIODS) as Period[]).map((k) => (
          <Link key={k} role="tab" aria-selected={k === p} href={k === "fy" ? "/console/owner" : `/console/owner?p=${k}`} scroll={false}
            className={`rounded-[5px] px-3 py-1 text-[13px] leading-5 ${k === p ? "bg-cx-sel font-medium text-cx-text" : "text-cx-text-2 hover:bg-cx-hover hover:text-cx-text"}`}>{PERIODS[k]}</Link>
        ))}
      </div>

      <div className={kpiStrip}>
        <Kpi label="Invoiced" value={lakh(d.revenue.invoiced)} />
        <Kpi label="Collected" value={lakh(d.revenue.collected)} sub={collectedPct != null ? `${collectedPct}% of invoiced` : undefined} />
        <Kpi label="Waiting to clear" value={lakh(d.revenue.pending)} sub={d.revenue.cheques_count ? `${d.revenue.cheques_count} cheques / DDs, ${lakh(d.revenue.pending_cheques)}` : undefined} href="/console/billing/pending" />
        <Kpi label="Outstanding" value={lakh(d.revenue.outstanding)} sub={d.revenue.overdue ? `${lakh(d.revenue.overdue)} overdue` : "none overdue"} />
        <Kpi label="Customers live" value={d.customers.live} sub={`${d.customers.won_in_period} won in the period`} href="/console/billing" />
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Section title="Sales funnel" desc={`Leads made in the period, by where they stand now${winRate != null ? ` · win rate ${winRate}%` : ""}`} flush>
          <MeterList max={Math.max(1, f.leads)} format={(v) => v.toLocaleString("en-IN")} labelWidth={110}
            rows={[{ label: "Leads", value: f.leads }, { label: "Demo done", value: f.demo_done }, { label: "Quoted", value: f.quoted }, { label: "Won", value: f.won }, { label: "Lost", value: f.lost }]} />
          <div className="grid grid-cols-2 gap-px border-t border-cx-line bg-cx-line sm:grid-cols-4">
            {[["Quotes made", d.quotes.total], ["Out with customers", d.quotes.sent], ["Accepted", d.quotes.accepted], ["Accepted value", lakh(d.quotes.accepted_value)]].map(([l, v]) => (
              <div key={String(l)} className="bg-cx-card px-4 py-2.5"><p className="text-[12px] text-cx-muted">{l}</p><p className="text-[16px] font-semibold tabular-nums text-cx-text">{typeof v === "number" ? v.toLocaleString("en-IN") : v}</p></div>
            ))}
          </div>
          {f.lost_reasons.length > 0 && (
            <div className="border-t border-cx-line px-5 py-3">
              <p className="text-[12.5px] text-cx-muted">Why lost</p>
              <ul className="mt-1 space-y-0.5 text-[13px]">{f.lost_reasons.map((x) => <li key={x.reason} className="flex justify-between gap-3"><span className="text-cx-text-2">{x.reason}</span><span className="tabular-nums text-cx-text">{x.n}</span></li>)}</ul>
            </div>
          )}
        </Section>
        <div className="space-y-4">
          <Section title="Collected by month" desc="Cleared payments with TDS, last 6 months" flush>
            <ColumnBars height={130} data={d.revenue.months.map((m) => ({ label: month(m.month), value: Math.round(m.collected) }))} />
          </Section>
          <Section title="Invoiced by month" desc="Invoices issued, last 6 months" flush>
            <ColumnBars height={130} data={d.revenue.months.map((m) => ({ label: month(m.month), value: Math.round(m.invoiced) }))} />
          </Section>
        </div>
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Section title="Renewals in 90 days" flush>
          <ConsoleTable bare rows={d.renewals} rowKey={(x) => x.customer_id} empty="No contract ends in the next 90 days."
            columns={[
              { key: "c", label: "Customer", render: (x) => <Link href={`/console/billing/customers/${x.customer_id}`} className="font-medium text-cx-link hover:underline">{x.customer}</Link> },
              { key: "d", label: "Renews", render: (x) => dmy(x.renewal_on) },
              { key: "n", label: "Days", align: "right", render: (x) => x.days },
              { key: "v", label: "Last year's value", align: "right", render: (x) => (x.value != null ? lakh(x.value) : "-") },
            ]} />
        </Section>
        <Section title="Customers at risk" desc={d.health_day ? `Customer health of ${dmy(d.health_day)}` : "Customer health not worked out yet"} flush>
          <ConsoleTable bare rows={d.at_risk.slice(0, 8)} rowKey={(x) => `${x.kind}-${x.id}`} empty="No customer is at risk."
            columns={[
              { key: "n", label: "Institution", render: (x) => <Link href={`/console/customer-health/${x.kind}/${x.id}`} className="font-medium text-cx-link hover:underline">{x.name}</Link> },
              { key: "s", label: "Score", align: "right", render: (x) => x.score },
              { key: "r", label: "Main reason", render: (x) => x.reasons[0] ?? "-" },
            ]} />
        </Section>
      </div>

      <Section title="Team" desc="In the period. Actions come from the console activity log." flush>
        <ConsoleTable bare rows={d.team} rowKey={(x) => x.id} empty="No one on the team."
          columns={[
            { key: "n", label: "Person", render: (x) => <span><span className="font-medium text-cx-text">{x.name}</span><span className="block text-[12px] text-cx-muted">{roleNames(x.roles)}</span></span> },
            { key: "a", label: "Actions", align: "right", render: (x) => x.actions.toLocaleString("en-IN") },
            { key: "l", label: "Leads made", align: "right", render: (x) => x.leads },
            { key: "o", label: "Open leads", align: "right", render: (x) => x.leads_owned },
            { key: "q", label: "Quotes sent", align: "right", render: (x) => x.quotes_sent },
            { key: "w", label: "Won", align: "right", render: (x) => (x.won ? `${x.won} · ${lakh(x.won_value)}` : "0") },
            { key: "p", label: "Payments", align: "right", render: (x) => x.payments },
            { key: "t", label: "Ticket replies", align: "right", render: (x) => x.ticket_replies },
            { key: "b", label: "Onboarding tasks", align: "right", render: (x) => x.onboarding_done },
            { key: "s", label: "Last seen", render: (x) => (x.last_seen ? dmy(x.last_seen) : "-") },
          ]} />
      </Section>
    </div>
  );
}

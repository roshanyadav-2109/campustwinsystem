import { YearPicker } from "@/components/year-picker";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, tdHide, Empty, Chip } from "@/components/ui";
import { FilterBox, Filters } from "@/components/dash/filter-box";
import { LineChart, BarChart } from "@/components/dash/charts";
import { ReportTabs } from "../report-tabs";
import { pct } from "../parts";
import { onPhone } from "@/phone/on-phone";
import { PhoneWeeks } from "@/phone/reports/weeks";

export const metadata = { title: "By intake month" };
export const dynamic = "force-dynamic";

type C = { week: string; leads: number; applied_7: number; applied_30: number; applied_90: number; admitted_30: number; admitted_90: number };
const short = (d: string) => fmtDate(d).replace(/ \d{4}$/, "");

// Enquiries by the week they came in, and how many had applied or been admitted within 7, 30 and 90 days. Recent weeks are still filling up.
export default async function Cohorts({ searchParams }: { searchParams: Promise<{ weeks?: string }> }) {
  const ctx = await requireOffice();
  const weeks = Math.min(104, Math.max(4, Number((await searchParams).weeks) || 12));
  const { data } = await loose(ctx.db).rpc("cohorts", { p_org: ctx.org.id, p_weeks: weeks });
  const rows = (data ?? []) as C[];
  const old = [...rows].sort((a, b) => a.week.localeCompare(b.week));
  // the chart counts the padding when it decides how many dates fit, so neighbours do not run into each other
  const labels = old.map((r) => short(r.week) + "  ");
  const cell = (a: number, b: number, hide?: boolean) => <td className={`${hide ? tdHide : td} text-right tabular-nums`}>{a} <span className="text-cx-muted">{pct(a, b)}</span></td>;
  const phone = await onPhone();
  return (
    <div>
      <PageHeader title="Reports"><YearPicker /></PageHeader>
      <ReportTabs />
      <Filters>
        <FilterBox name="weeks" label="Weeks back" icon="pulse" value={String(weeks)} options={[...new Set([8, 12, 26, 52, 104, weeks])].sort((a, b) => a - b).map((n): [string, string] => [String(n), `Last ${n} weeks`])} />
      </Filters>
      {phone && rows.length ? <PhoneWeeks rows={rows} /> : rows.length ? (
        <>
          <div className="mb-4 grid gap-4 lg:grid-cols-2">
            <Section title="Enquiries each week"><LineChart labels={labels} series={[{ name: "Enquiries", colour: "#3b63ea", values: old.map((r) => r.leads) }]} /></Section>
            <Section title="What became of them"><BarChart labels={labels} series={[{ name: "Applied in 30 days", colour: "#f5a524", values: old.map((r) => r.applied_30) }, { name: "Admitted in 90 days", colour: "#16a765", values: old.map((r) => r.admitted_90) }]} /></Section>
          </div>
          <Section title="By week" right={<Chip tone="off">Recent weeks are still filling up</Chip>} flush>
            <Table head={[{ label: "Week of" }, { label: "Enquiries", right: true }, { label: "Applied in 7 days", right: true, hide: true }, { label: "In 30 days", right: true }, { label: "In 90 days", right: true, hide: true }, { label: "Admitted in 30 days", right: true, hide: true }, { label: "In 90 days", right: true, hide: true }]}>
              {rows.map((r) => (
                <tr key={r.week}>
                  <td className={`${td} whitespace-nowrap font-medium`}>{fmtDate(r.week)}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.leads}</td>
                  {cell(r.applied_7, r.leads, true)}{cell(r.applied_30, r.leads)}{cell(r.applied_90, r.leads, true)}{cell(r.admitted_30, r.leads, true)}{cell(r.admitted_90, r.leads, true)}
                </tr>
              ))}
            </Table>
          </Section>
        </>
      ) : <Section><Empty>No enquiries in this period</Empty></Section>}
    </div>
  );
}

import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputBase, btnGhost } from "@/components/ui";
import { ReportTabs } from "../report-tabs";

export const metadata = { title: "By intake month" };
export const dynamic = "force-dynamic";

type C = { week: string; leads: number; applied_7: number; applied_30: number; applied_90: number; admitted_30: number; admitted_90: number };
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "");

// Enquiries by the week they came in, and how many had applied or been admitted within 7, 30 and 90 days. Recent weeks are still filling up.
export default async function Cohorts({ searchParams }: { searchParams: Promise<{ weeks?: string }> }) {
  const ctx = await requireOffice();
  const weeks = Math.min(104, Math.max(4, Number((await searchParams).weeks) || 12));
  const { data } = await loose(ctx.db).rpc("cohorts", { p_org: ctx.org.id, p_weeks: weeks });
  const rows = (data ?? []) as C[];
  const cell = (a: number, b: number) => <td className={`${td} text-right tabular-nums`}>{a} <span className="text-cx-muted">{pct(a, b)}</span></td>;
  return (
    <div>
      <PageHeader title="Reports" sub="Each row is the enquiries that came in during one week. Recent weeks have had less time to apply." />
      <ReportTabs />
      <form className="mb-4 flex items-end gap-2" action="/reports/cohorts">
        <div><label htmlFor="weeks" className="mb-1 block text-[12px] text-cx-muted">Weeks back</label>
          <select id="weeks" name="weeks" defaultValue={String(weeks)} className={inputBase}>{[8, 12, 26, 52, 104].map((n) => <option key={n} value={n}>{n}</option>)}</select></div>
        <button className={btnGhost}>Show</button>
      </form>
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Week starting" }, { label: "Enquiries", right: true }, { label: "Applied in 7 days", right: true }, { label: "In 30 days", right: true }, { label: "In 90 days", right: true }, { label: "Admitted in 30 days", right: true }, { label: "In 90 days", right: true }]}>
            {rows.map((r) => (
              <tr key={r.week}>
                <td className={td}>{fmtDate(r.week)}</td>
                <td className={`${td} text-right tabular-nums`}>{r.leads}</td>
                {cell(r.applied_7, r.leads)}{cell(r.applied_30, r.leads)}{cell(r.applied_90, r.leads)}{cell(r.admitted_30, r.leads)}{cell(r.admitted_90, r.leads)}
              </tr>
            ))}
          </Table>
        ) : <Empty>No enquiries in this period.</Empty>}
      </Section>
    </div>
  );
}

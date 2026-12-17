import { requireOffice } from "@/lib/context";
import { logAudit } from "@/lib/access";
import { GROUPS, asDate, asGroup, funnelBy } from "@/lib/reports";
import { PageHeader, Section, Table, td, Empty, inputBase, btnGhost } from "@/components/ui";
import { ReportTabs } from "../report-tabs";

export const metadata = { title: "By source and campaign" };
export const dynamic = "force-dynamic";

const rupees = (n: number | null | undefined) => (n == null ? "" : `₹${Math.round(n).toLocaleString("en-IN")}`);
const num = `${td} text-right tabular-nums`;

// The funnel grouped by source, campaign, utm tag, programme, counsellor, city, state or week, for enquiries that came in between two dates
// (blank = the current cycle). Spend comes from Set-up, Sources and campaigns.
export default async function BySource({ searchParams }: { searchParams: Promise<{ by?: string; from?: string; to?: string }> }) {
  const ctx = await requireOffice();
  const sp = await searchParams;
  const by = asGroup(sp.by), from = asDate(sp.from), to = asDate(sp.to);
  const rows = await funnelBy(ctx, by, from, to);
  await logAudit(ctx, "view", "funnel_by", "report", null, by);
  const csv = `/reports/sources/csv?${new URLSearchParams({ by, ...(from ? { from } : {}), ...(to ? { to } : {}) }).toString()}`;
  const spendKnown = rows.some((r) => r.cost != null);
  return (
    <div>
      <PageHeader title="Reports" sub="Enquiries grouped by where they came from, who has them or where they live.">
        <a href={csv} className={btnGhost}>Download CSV</a>
      </PageHeader>
      <ReportTabs />
      <form className="mb-4 flex flex-wrap items-end gap-2" action="/reports/sources">
        <div><label htmlFor="by" className="mb-1 block text-[12px] text-cx-muted">Group by</label>
          <select id="by" name="by" defaultValue={by} className={inputBase}>{GROUPS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div><label htmlFor="from" className="mb-1 block text-[12px] text-cx-muted">Came in from</label><input id="from" name="from" type="date" defaultValue={from ?? ""} className={inputBase} /></div>
        <div><label htmlFor="to" className="mb-1 block text-[12px] text-cx-muted">Came in until</label><input id="to" name="to" type="date" defaultValue={to ?? ""} className={inputBase} /></div>
        <button className={btnGhost}>Show</button>
        <p className="pb-1.5 text-[12.5px] text-cx-muted">{from || to ? "" : "No dates: the current admission cycle."}</p>
      </form>
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: GROUPS.find(([k]) => k === by)?.[1] ?? "Group" }, { label: "Enquiries", right: true }, { label: "Contacted", right: true }, { label: "Interested", right: true }, { label: "Visited", right: true },
            { label: "Applied", right: true }, { label: "Fee paid", right: true }, { label: "Offered", right: true }, { label: "Admitted", right: true }, { label: "Lost", right: true },
            ...(spendKnown ? [{ label: "Spent", right: true }, { label: "Per enquiry", right: true }, { label: "Per admission", right: true }] : [])]}>
            {rows.map((r) => (
              <tr key={r.key}>
                <td className={td}>{r.label}</td>
                <td className={num}>{r.leads}</td><td className={num}>{r.contacted}</td><td className={num}>{r.interested}</td><td className={num}>{r.visited}</td>
                <td className={num}>{r.applied}</td><td className={num}>{r.fee_paid}</td><td className={num}>{r.offered}</td><td className={num}>{r.admitted}</td><td className={num}>{r.lost}</td>
                {spendKnown && <>
                  <td className={num}>{rupees(r.cost)}</td>
                  <td className={num}>{r.cost != null && r.leads ? rupees(r.cost / r.leads) : ""}</td>
                  <td className={num}>{r.cost != null && r.admitted ? rupees(r.cost / r.admitted) : ""}</td>
                </>}
              </tr>
            ))}
          </Table>
        ) : <Empty>No enquiries in this period.</Empty>}
      </Section>
    </div>
  );
}

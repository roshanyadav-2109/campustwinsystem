import { YearPicker } from "@/components/year-picker";
import { requireOffice } from "@/lib/context";
import { logAudit } from "@/lib/access";
import { sourcesOf } from "@/lib/data";
import { GROUPS, asDate, asGroup, funnelBy, type FunnelRow } from "@/lib/reports";
import { PageHeader, Section, Table, td, tdHide, Empty, btnGhost } from "@/components/ui";
import { Staff } from "@/components/people";
import { Face, SourceMark, logoOf, Logo } from "@/components/dash/marks";
import { FilterBox, Filters } from "@/components/dash/filter-box";
import { BarChart } from "@/components/dash/charts";
import { ReportTabs } from "../report-tabs";
import { BarRows, DateRange, rupees } from "../parts";
import { onPhone } from "@/phone/on-phone";
import { PhoneSources } from "@/phone/reports/sources";

export const metadata = { title: "By source and campaign" };
export const dynamic = "force-dynamic";

const num = `${td} text-right tabular-nums`, numHide = `${tdHide} text-right tabular-nums`;
// Plain words for the three tags that ads put in a link.
const SAY: Record<string, string> = { utm_source: "Link source", utm_medium: "Link type", utm_campaign: "Link campaign" };

// The funnel grouped by source, campaign, utm tag, programme, counsellor, city, state or week, for enquiries that came in between two dates
// (blank = the current cycle). Spend comes from Set-up, Sources and campaigns.
export default async function BySource({ searchParams }: { searchParams: Promise<{ by?: string; from?: string; to?: string }> }) {
  const ctx = await requireOffice();
  const sp = await searchParams;
  const by = asGroup(sp.by), from = asDate(sp.from), to = asDate(sp.to);
  const [rows, known] = await Promise.all([funnelBy(ctx, by, from, to), sourcesOf(ctx)]);
  await logAudit(ctx, "view", "funnel_by", "report", null, by);
  const csv = `/reports/sources/csv?${new URLSearchParams({ by, ...(from ? { from } : {}), ...(to ? { to } : {}) }).toString()}`;
  const spendKnown = rows.some((r) => r.cost != null);
  const groups = GROUPS.map(([k, l]): [string, string] => [k, SAY[k] ?? l]);
  const head = groups.find(([k]) => k === by)?.[1] ?? "Group";
  const name = (r: FunnelRow) => {
    if (by === "counsellor") return <Staff name={r.label} />;
    const kind = by === "source" ? known.find((s) => s.name === r.label)?.kind ?? "other" : null;
    const logo = kind ? null : logoOf(r.label);
    return <span className="flex min-w-0 items-center gap-2.5">{kind ? <SourceMark kind={kind} name={r.label} /> : logo ? <Logo file={logo} /> : null}<span className="truncate">{r.label}</span></span>;
  };
  const top = [...rows].sort((a, b) => b.leads - a.leads).slice(0, 5);
  const costs = rows.filter((r) => r.cost != null && r.admitted).map((r) => ({ r, each: (r.cost as number) / r.admitted })).sort((a, b) => a.each - b.each).slice(0, 8);
  const phone = await onPhone();
  const icon = (r: FunnelRow) => {
    if (by === "counsellor") return <Face name={r.label} size={42} />;
    if (by === "source") return <SourceMark kind={known.find((s) => s.name === r.label)?.kind ?? "other"} name={r.label} size={22} />;
    const logo = logoOf(r.label);
    return logo ? <Logo file={logo} size={22} /> : <b className="text-[15px] tabular-nums text-[#2b4fd8]">{r.label.charAt(0).toUpperCase()}</b>;
  };
  return (
    <div>
      <PageHeader title="Reports"><YearPicker />
        <a href={csv} className={btnGhost}>Export</a>
      </PageHeader>
      <ReportTabs />
      <Filters>
        <FilterBox name="by" label="Group by" icon="classes" value={by} options={groups} />
        <DateRange action="/reports/sources" from={from} to={to} keep={{ by }} />
      </Filters>
      {phone && rows.length ? <PhoneSources rows={rows} mark={icon} /> : rows.length ? (
        <>
          <div className="mb-4 grid gap-4 lg:grid-cols-2">
            <Section title="Top five">
              <BarChart labels={top.map((r) => r.label)} series={[{ name: "Enquiries", colour: "#3b63ea", values: top.map((r) => r.leads) }, { name: "Applied", colour: "#f5a524", values: top.map((r) => r.applied) }, { name: "Admitted", colour: "#16a765", values: top.map((r) => r.admitted) }]} />
            </Section>
            {costs.length ? (
              <Section title="Cost per admission"><BarRows wide rows={costs.map(({ r, each }) => ({ key: r.key, label: name(r), value: each, text: rupees(each) }))} /></Section>
            ) : (
              <Section title="Admitted"><BarRows wide colour="#16a765" rows={[...rows].sort((a, b) => b.admitted - a.admitted).slice(0, 8).map((r) => ({ key: r.key, label: name(r), value: r.admitted }))} /></Section>
            )}
          </div>
          <Section flush className="pt-4 [&_td]:!px-1.5 [&_th]:!px-1.5">
            <Table head={[{ label: head }, { label: "Enquiries", right: true }, { label: "Contacted", right: true, hide: true }, { label: "Interested", right: true, hide: true }, { label: "Visited", right: true, hide: true },
              { label: "Applied", right: true, hide: true }, { label: "Fee paid", right: true, hide: true }, { label: "Offered", right: true, hide: true }, { label: "Admitted", right: true }, { label: "Lost", right: true, hide: true },
              ...(spendKnown ? [{ label: "Spent", right: true, hide: true }, { label: "Per admission", right: true, hide: true }] : [])]}>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td className={`${td} font-medium`}>{name(r)}</td>
                  <td className={num}>{r.leads}</td><td className={numHide}>{r.contacted}</td><td className={numHide}>{r.interested}</td><td className={numHide}>{r.visited}</td>
                  <td className={numHide}>{r.applied}</td><td className={numHide}>{r.fee_paid}</td><td className={numHide}>{r.offered}</td><td className={num}>{r.admitted}</td><td className={numHide}>{r.lost}</td>
                  {spendKnown && <>
                    <td className={numHide}>{rupees(r.cost)}{r.cost != null && r.leads ? <span className="block whitespace-nowrap text-[12px] text-cx-muted">{rupees(r.cost / r.leads)} each</span> : null}</td>
                    <td className={numHide}>{r.cost != null && r.admitted ? rupees(r.cost / r.admitted) : ""}</td>
                  </>}
                </tr>
              ))}
            </Table>
          </Section>
        </>
      ) : <Section><Empty>No enquiries in this period</Empty></Section>}
    </div>
  );
}

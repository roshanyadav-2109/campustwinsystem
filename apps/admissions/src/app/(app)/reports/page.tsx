import { YearPicker } from "@/components/year-picker";
import { requireOffice } from "@/lib/context";
import { funnelOf, reached } from "@/lib/funnel";
import { sourcesOf } from "@/lib/data";
import { LOST_NAME, STAGE_NAME } from "@/lib/leads";
import { logAudit } from "@/lib/access";
import { ReportTabs } from "./report-tabs";
import { BarRows, pct, rupees } from "./parts";
import { PageHeader, Section, Table, td, tdHide, Empty, Kpi, kpiStrip, Meter } from "@/components/ui";
import { Staff } from "@/components/people";
import { SourceMark, StageChip } from "@/components/dash/marks";
import { BarChart } from "@/components/dash/charts";
import { onPhone } from "@/phone/on-phone";
import { PhoneOverview } from "@/phone/reports/overview";

export const metadata = { title: "From enquiry to admission" };
export const dynamic = "force-dynamic";

// The admissions funnel for the current cycle: stages, sources with cost per enquiry and per admission, counsellors, programmes
// against intake, and why enquiries were lost. Counts only what this person may see.
export default async function Reports() {
  const ctx = await requireOffice();
  const [f, known] = await Promise.all([funnelOf(ctx), sourcesOf(ctx)]);
  await logAudit(ctx, "view", "funnel", "report", null, f?.cycle ?? null);
  if (!f || !f.total) return (<div><PageHeader title="Reports"><YearPicker /></PageHeader><ReportTabs /><Section><Empty>No enquiries in this session yet</Empty></Section></div>);
  const lost = f.stages.lost ?? 0;
  const source = (name: string) => <span className="flex min-w-0 items-center gap-2.5"><SourceMark kind={known.find((s) => s.name === name)?.kind ?? "other"} name={name} /><span className="truncate">{name}</span></span>;
  const top = [...f.sources].sort((a, b) => b.leads - a.leads).slice(0, 5);
  const costs = f.sources.filter((s) => s.cost != null && s.admitted).map((s) => ({ name: s.name, each: (s.cost as number) / s.admitted })).sort((a, b) => a.each - b.each);
  const phone = await onPhone();
  return (
    <div>
      <PageHeader title="Reports"><YearPicker /></PageHeader>
      <ReportTabs />
      <div className={kpiStrip}>
        <Kpi label="Enquiries" value={f.total.toLocaleString("en-IN")} />
        <Kpi label="Contacted" ink="violet" value={reached(f, "contacted")} sub={pct(reached(f, "contacted"), f.total)} />
        <Kpi label="Visited" ink="amber" value={reached(f, "visited")} sub={pct(reached(f, "visited"), f.total)} />
        <Kpi label="Applied" value={reached(f, "applied")} sub={pct(reached(f, "applied"), f.total)} />
        <Kpi label="Admitted" ink="green" value={reached(f, "admitted")} sub={pct(reached(f, "admitted"), f.total)} />
        <Kpi label="Lost" ink="red" value={lost} sub={pct(lost, f.total)} />
      </div>
      {phone ? <PhoneOverview f={f} kindOf={(name) => known.find((s) => s.name === name)?.kind ?? "other"} /> : <>
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Section title="Where they are now">
          <BarRows rows={["new", "contacted", "interested", "visit_booked", "visited", "applied", "offered", "admitted"].map((s) => ({ key: s, label: <StageChip stage={s}>{STAGE_NAME[s]}</StageChip>, value: f.stages[s] ?? 0 }))} />
        </Section>
        <Section title="Why they were lost">
          {lost ? <BarRows wide colour="#fb4766" rows={Object.entries(f.lost).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ key: k, label: LOST_NAME[k] ?? k, value: v }))} /> : <Empty>None lost</Empty>}
        </Section>
        <Section title="Top sources">
          <BarChart labels={top.map((s) => s.name)} series={[{ name: "Enquiries", colour: "#3b63ea", values: top.map((s) => s.leads) }, { name: "Applied", colour: "#f5a524", values: top.map((s) => s.applied) }, { name: "Admitted", colour: "#16a765", values: top.map((s) => s.admitted) }]} />
        </Section>
        <Section title="Cost per admission">
          {costs.length ? <BarRows wide rows={costs.map((c) => ({ key: c.name, label: source(c.name), value: c.each, text: rupees(c.each) }))} /> : <Empty>No spend with admissions yet</Empty>}
        </Section>
      </div>
      <Section title="Sources" flush className="mb-4">
        <Table head={[{ label: "Source" }, { label: "Enquiries", right: true }, { label: "Applied", right: true, hide: true }, { label: "Admitted", right: true }, { label: "Spent", right: true, hide: true }, { label: "Per enquiry", right: true, hide: true }, { label: "Per admission", right: true, hide: true }]}>
          {f.sources.map((s) => (
            <tr key={s.name}>
              <td className={`${td} font-medium`}>{source(s.name)}</td>
              <td className={`${td} text-right tabular-nums`}>{s.leads}</td>
              <td className={`${tdHide} text-right tabular-nums`}>{s.applied} <span className="text-cx-muted">{pct(s.applied, s.leads)}</span></td>
              <td className={`${td} text-right tabular-nums`}>{s.admitted}</td>
              <td className={`${tdHide} text-right tabular-nums`}>{rupees(s.cost)}</td>
              <td className={`${tdHide} text-right tabular-nums`}>{s.cost != null && s.leads ? rupees(s.cost / s.leads) : ""}</td>
              <td className={`${tdHide} text-right tabular-nums`}>{s.cost != null && s.admitted ? rupees(s.cost / s.admitted) : ""}</td>
            </tr>
          ))}
        </Table>
      </Section>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Section title="Counsellors" flush>
          <Table head={[{ label: "Counsellor" }, { label: "Enquiries", right: true }, { label: "Contacted", right: true, hide: true }, { label: "Applied", right: true, hide: true }, { label: "Overdue", right: true }]}>
            {f.counsellors.map((c) => (
              <tr key={c.user_id ?? "none"}>
                <td className={`${td} font-medium`}><Staff name={c.user_id ? c.name : null} none="Nobody yet" /></td>
                <td className={`${td} text-right tabular-nums`}>{c.leads}</td>
                <td className={`${tdHide} text-right tabular-nums`}>{pct(c.contacted, c.leads)}</td>
                <td className={`${tdHide} text-right tabular-nums`}>{pct(c.applied, c.leads)}</td>
                <td className={`${td} text-right font-semibold tabular-nums ${c.overdue ? "text-cx-bad" : ""}`}>{c.overdue}</td>
              </tr>
            ))}
          </Table>
        </Section>
        <Section title="Seats applied for" flush>
          <Table head={[{ label: "Programme" }, { label: "Applied / seats", width: "46%" }, { label: "Enquiries", right: true, hide: true }]}>
            {f.programmes.map((p) => (
              <tr key={p.code}>
                <td className={`${td} font-medium`}>{p.name}</td>
                <td className={td}>{p.intake ? <Meter value={p.applied} of={p.intake} /> : <span className="tabular-nums">{p.applied}</span>}</td>
                <td className={`${tdHide} text-right tabular-nums`}>{p.leads}</td>
              </tr>
            ))}
          </Table>
        </Section>
      </div>
      </>}
    </div>
  );
}

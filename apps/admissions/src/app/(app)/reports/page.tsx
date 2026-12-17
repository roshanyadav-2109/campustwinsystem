import { requireOffice } from "@/lib/context";
import { funnelOf, reached } from "@/lib/funnel";
import { LOST_NAME, STAGE_NAME } from "@/lib/leads";
import { logAudit } from "@/lib/access";
import { Bars } from "@/components/bars";
import { ReportTabs } from "./report-tabs";
import { PageHeader, Section, Table, td, Empty, Kpi, kpiStrip } from "@/components/ui";

export const metadata = { title: "From enquiry to admission" };
export const dynamic = "force-dynamic";

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "");
const rupees = (n: number | null | undefined) => (n == null ? "" : `₹${Math.round(n).toLocaleString("en-IN")}`);

// The admissions funnel for the current cycle: stages, sources with cost per enquiry and per admission, counsellors, programmes
// against intake, and why enquiries were lost. Counts only what this person may see.
export default async function Reports() {
  const ctx = await requireOffice();
  const f = await funnelOf(ctx);
  await logAudit(ctx, "view", "funnel", "report", null, f?.cycle ?? null);
  if (!f || !f.total) return (<div><PageHeader title="Reports" sub={f?.cycle ? `Admission cycle ${f.cycle}` : undefined} /><ReportTabs /><Section><Empty>No enquiries in this cycle yet.</Empty></Section></div>);
  const lost = f.stages.lost ?? 0;
  return (
    <div className="space-y-4">
      <PageHeader title="Reports" sub={`Admission cycle ${f.cycle}`} />
      <ReportTabs />
      <div className={kpiStrip}>
        <Kpi label="Enquiries" value={f.total.toLocaleString("en-IN")} />
        <Kpi label="Contacted" value={reached(f, "contacted")} sub={pct(reached(f, "contacted"), f.total)} />
        <Kpi label="Visited" value={reached(f, "visited")} sub={pct(reached(f, "visited"), f.total)} />
        <Kpi label="Applied" value={reached(f, "applied")} sub={pct(reached(f, "applied"), f.total)} />
        <Kpi label="Admitted" value={reached(f, "admitted")} sub={pct(reached(f, "admitted"), f.total)} />
        <Kpi label="Lost" value={lost} sub={pct(lost, f.total)} />
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Section title="Stages" desc="Where each open enquiry is now.">
          <Bars rows={["new", "contacted", "interested", "visit_booked", "visited", "applied", "offered", "admitted"].map((s) => ({ label: STAGE_NAME[s], value: f.stages[s] ?? 0 }))} />
        </Section>
        <Section title="Why enquiries were lost">
          {lost ? <Bars rows={Object.entries(f.lost).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: LOST_NAME[k] ?? k, value: v }))} /> : <Empty>None lost.</Empty>}
        </Section>
      </div>
      <Section title="Sources and campaigns" desc="Cost is what was spent on the source (Set-up, Sources and campaigns)." flush>
        <Table head={[{ label: "Source" }, { label: "Enquiries", right: true }, { label: "Applied", right: true }, { label: "Admitted", right: true }, { label: "Cost", right: true }, { label: "Per enquiry", right: true }, { label: "Per admission", right: true }]}>
          {f.sources.map((s) => (
            <tr key={s.name}>
              <td className={td}>{s.name}</td>
              <td className={`${td} text-right tabular-nums`}>{s.leads}</td>
              <td className={`${td} text-right tabular-nums`}>{s.applied} <span className="text-cx-muted">{pct(s.applied, s.leads)}</span></td>
              <td className={`${td} text-right tabular-nums`}>{s.admitted}</td>
              <td className={`${td} text-right tabular-nums`}>{rupees(s.cost)}</td>
              <td className={`${td} text-right tabular-nums`}>{s.cost != null && s.leads ? rupees(s.cost / s.leads) : ""}</td>
              <td className={`${td} text-right tabular-nums`}>{s.cost != null && s.admitted ? rupees(s.cost / s.admitted) : ""}</td>
            </tr>
          ))}
        </Table>
      </Section>
      <Section title="Counsellors" flush>
        <Table head={[{ label: "Counsellor" }, { label: "Enquiries", right: true }, { label: "Contacted", right: true }, { label: "Applied", right: true }, { label: "Overdue", right: true }]}>
          {f.counsellors.map((c) => (
            <tr key={c.user_id ?? "none"}>
              <td className={td}>{c.user_id ? c.name : "Unassigned"}</td>
              <td className={`${td} text-right tabular-nums`}>{c.leads}</td>
              <td className={`${td} text-right tabular-nums`}>{c.contacted} <span className="text-cx-muted">{pct(c.contacted, c.leads)}</span></td>
              <td className={`${td} text-right tabular-nums`}>{c.applied} <span className="text-cx-muted">{pct(c.applied, c.leads)}</span></td>
              <td className={`${td} text-right tabular-nums ${c.overdue ? "text-cx-bad" : ""}`}>{c.overdue}</td>
            </tr>
          ))}
        </Table>
      </Section>
      <Section title="Programmes" desc="Enquiries against the seats you plan to fill." flush>
        <Table head={[{ label: "Programme" }, { label: "Enquiries", right: true }, { label: "Applied", right: true }, { label: "Intake", right: true }, { label: "Enquiries per seat", right: true }]}>
          {f.programmes.map((p) => (
            <tr key={p.code}>
              <td className={td}>{p.name}{p.code !== "-" && <span className="ml-1 text-cx-muted">({p.code})</span>}</td>
              <td className={`${td} text-right tabular-nums`}>{p.leads}</td>
              <td className={`${td} text-right tabular-nums`}>{p.applied}</td>
              <td className={`${td} text-right tabular-nums`}>{p.intake ?? ""}</td>
              <td className={`${td} text-right tabular-nums`}>{p.intake ? (p.leads / p.intake).toFixed(1) : ""}</td>
            </tr>
          ))}
        </Table>
      </Section>
    </div>
  );
}

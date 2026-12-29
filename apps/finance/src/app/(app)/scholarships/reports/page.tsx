import { scholarCtx, loadDesk, SCHEME_KIND, SPONSOR_KIND } from "@/lib/scholarships";
import { amt } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, Kpi, kpiStrip, linkCls } from "@/components/ui";

export const metadata = { title: "Scholarship reports" };
const CSV: [string, string][] = [["schemes", "Schemes"], ["applications", "Applications"], ["payouts", "Payouts"], ["government", "Government records"], ["sponsors", "Sponsors"]];

export default async function Reports() {
  const ctx = await scholarCtx("all");
  const d = await loadDesk(ctx);
  const live = d.applications.filter((a) => a.status !== "withdrawn");
  const approved = live.filter((a) => a.status === "approved");
  const awarded = approved.reduce((t, a) => t + (a.awarded ?? 0), 0), paid = d.payouts.reduce((t, p) => t + p.amount, 0);
  const students = new Set(approved.map((a) => (a.payerId ? `p${a.payerId}` : `c${a.campusStudentId}`))).size;
  return (
    <div>
      <PageHeader title="Scholarship reports" sub="Read from the schemes, applications and payouts" />
      <div className={kpiStrip}>
        <Kpi label="Applications" value={live.length} sub={`${live.filter((a) => a.status === "submitted" || a.status === "shortlisted").length} waiting`} />
        <Kpi label="Students benefited" value={students} />
        <Kpi label="Awarded" value={amt(awarded)} />
        <Kpi label="Paid" value={amt(paid)} sub={`${amt(Math.max(awarded - paid, 0))} still to pay`} />
      </div>
      <Section title="By scheme" flush>
        {d.schemes.length ? (
          <Table head={[{ label: "Scheme" }, { label: "Kind" }, { label: "Applications", right: true }, { label: "Approved", right: true }, { label: "Awarded", right: true }, { label: "Paid", right: true }, { label: "Fund left", right: true }]}>
            {d.schemes.map((s) => (
              <tr key={s.id}><td className={td}>{s.name}</td><td className={td}>{SCHEME_KIND[s.kind]}</td><td className={`${td} text-right tabular-nums`}>{s.applicants}</td><td className={`${td} text-right tabular-nums`}>{s.approved}</td>
                <td className={`${td} text-right tabular-nums`}>{amt(s.awarded)}</td><td className={`${td} text-right tabular-nums`}>{amt(s.paid)}</td><td className={`${td} text-right tabular-nums`}>{s.fund != null ? amt(Math.max(s.fund - s.awarded, 0)) : ""}</td></tr>
            ))}
          </Table>
        ) : <Empty>No scheme yet.</Empty>}
      </Section>
      <div className="mt-4">
        <Section title="By sponsor" flush>
          {d.sponsors.length ? (
            <Table head={[{ label: "Sponsor" }, { label: "Kind" }, { label: "Promised", right: true }, { label: "Awarded", right: true }, { label: "Paid", right: true }]}>
              {d.sponsors.map((s) => <tr key={s.id}><td className={td}>{s.name}</td><td className={td}>{SPONSOR_KIND[s.kind]}</td><td className={`${td} text-right tabular-nums`}>{amt(s.pledged)}</td><td className={`${td} text-right tabular-nums`}>{amt(s.awarded)}</td><td className={`${td} text-right tabular-nums`}>{amt(s.paid)}</td></tr>)}
            </Table>
          ) : <Empty>No sponsor yet.</Empty>}
        </Section>
      </div>
      <div className="mt-4">
        <Section title="Download as CSV">
          <ul className="flex flex-wrap gap-x-6 gap-y-2 text-[13.5px]">{CSV.map(([k, label]) => <li key={k}><a href={`/scholarships/reports/csv?kind=${k}`} className={linkCls}>{label}</a></li>)}</ul>
        </Section>
      </div>
    </div>
  );
}

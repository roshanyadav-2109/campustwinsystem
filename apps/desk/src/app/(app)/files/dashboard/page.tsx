import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { heldText, hoursLabel, type EoReport } from "@/lib/eoffice";
import { Section, Empty, Table, td, Kpi, kpiStrip, linkCls } from "@/components/ui";

export const metadata = { title: "File dashboard" };
export const dynamic = "force-dynamic";

export default async function FileDashboard() {
  const ctx = await requireSetUp();
  const { data, error } = await loose(ctx.db).rpc("eo_report", { p_org: ctx.org.id });
  if (error || !data) return <Section><p className="text-[13.5px] text-cx-text-2">The dashboard is for team leads, desk admins and viewers.</p></Section>;
  const r = data as EoReport;
  return (
    <div className="space-y-4">
      <div className={kpiStrip + " !mb-0"}>
        <Kpi label="Open files" value={r.open} href="/files/list/open" />
        <Kpi label="Overdue" value={r.overdue} sub={`held more than ${r.sla_days} days`} href="/files/list/overdue" />
        <Kpi label="Closed in 30 days" value={r.closed_30d} href="/files/list/closed" />
        <Kpi label="Average days to close" value={r.avg_close_days ?? "None yet"} sub="files closed in 90 days" />
      </div>
      <Section title="Pending by person" desc="Open files and how long each person has held them." right={<Link href="/api/eoffice-export?r=person" className={`${linkCls} text-[13px]`}>Download CSV</Link>} flush>
        {r.by_person.length ? (
          <Table head={[{ label: "Person" }, { label: "Post" }, { label: "Pending", right: true }, { label: "Overdue", right: true }, { label: "Oldest", right: true }]}>
            {r.by_person.map((p, i) => (
              <tr key={p.user_id ?? i}>
                <td className={td}>{p.name}</td><td className={td}>{p.position ?? ""}</td>
                <td className={`${td} text-right tabular-nums`}>{p.pending}</td><td className={`${td} text-right tabular-nums`}>{p.overdue}</td>
                <td className={`${td} text-right tabular-nums`}>{heldText(p.oldest_days)}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No open files.</Empty>}
      </Section>
      <Section title="Average time per desk" desc="How long files stayed with each post (or person, where there is no post). Last 180 days." right={<Link href="/api/eoffice-export?r=desk" className={`${linkCls} text-[13px]`}>Download CSV</Link>} flush>
        {r.by_desk.length ? (
          <Table head={[{ label: "Desk" }, { label: "Stays", right: true }, { label: "Average held", right: true }]}>
            {r.by_desk.map((d) => (
              <tr key={d.desk}><td className={td}>{d.desk}</td><td className={`${td} text-right tabular-nums`}>{d.stays}</td><td className={`${td} text-right tabular-nums`}>{hoursLabel(d.avg_hours)}</td></tr>
            ))}
          </Table>
        ) : <Empty>No file has moved yet.</Empty>}
      </Section>
    </div>
  );
}

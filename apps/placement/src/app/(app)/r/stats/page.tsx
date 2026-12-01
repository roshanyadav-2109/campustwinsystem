import { requireRecruiter } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td } from "@/components/ui";

export const metadata = { title: "Numbers" };
export const dynamic = "force-dynamic";

type Cell = number | null;
type Stats = { note: string; drives: { drive_id: number; title: string; starts_on: string | null; applied: Cell; shortlisted: Cell; offered: Cell; joined: Cell;
  by_programme: { programme: string; applied: Cell; shortlisted: Cell }[] }[] };
const show = (v: Cell) => (v == null ? "<5" : String(v));

export default async function RecruiterStats() {
  const c = await requireRecruiter();
  const { data } = await loose(c.db).rpc("r_stats", { p_org: c.org.id });
  const s = (data ?? { note: "", drives: [] }) as Stats;
  return (
    <div className="max-w-[1000px] space-y-4">
      <PageHeader title="Numbers" sub="How your drives went. Any count under 5 is shown as <5 so no student can be singled out." />
      {s.drives.length ? s.drives.map((d) => (
        <Section key={d.drive_id} title={d.title || "Drive"} desc={d.starts_on ? `Started ${fmtDate(d.starts_on)}` : undefined} flush>
          <Table head={[{ label: "" }, { label: "Applied", right: true }, { label: "Shortlisted", right: true }, { label: "Offered", right: true }, { label: "Joined", right: true }]}>
            <tr><td className={td}>All applicants</td><td className={td + " text-right"}>{show(d.applied)}</td><td className={td + " text-right"}>{show(d.shortlisted)}</td>
              <td className={td + " text-right"}>{show(d.offered)}</td><td className={td + " text-right"}>{show(d.joined)}</td></tr>
            {d.by_programme.map((p) => (
              <tr key={p.programme}><td className={td}>{p.programme} (sharing students)</td><td className={td + " text-right"}>{show(p.applied)}</td><td className={td + " text-right"}>{show(p.shortlisted)}</td><td className={td} /><td className={td} /></tr>
            ))}
          </Table>
        </Section>
      )) : <Empty>No drives are open to you yet.</Empty>}
    </div>
  );
}

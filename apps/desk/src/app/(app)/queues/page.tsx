import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { lookups } from "@/lib/queue";
import { PageHeader, Section, Table, td, Empty, linkCls } from "@/components/ui";

export const metadata = { title: "Queues" };
type Row = { team_id: number; name: string; open_count: number; unassigned: number; overdue: number; replied: number };

// One line per team: how much is open, how much nobody has picked up, what is late.
export default async function Queues() {
  const ctx = await requireSetUp();
  const [lk, { data }] = await Promise.all([lookups(ctx), loose(ctx.db).rpc("team_counts", { p_org: ctx.org.id })]);
  const rows = (data ?? []) as Row[];
  const mine = new Set(lk.myTeams);
  return (
    <div>
      <PageHeader title="Queues" sub="Each team's open requests" />
      <Section flush>
        {rows.length === 0 ? <Empty>No teams yet. A desk admin can add them in Settings, Teams, or install the starter set.</Empty> : (
          <Table head={[{ label: "Team" }, { label: "Open", right: true }, { label: "Nobody has", right: true }, { label: "Requester replied", right: true }, { label: "Overdue", right: true }]}>
            {rows.map((r) => (
              <tr key={r.team_id}>
                <td className={td}><Link href={`/tickets?view=open&team=${r.team_id}`} className={linkCls}>{r.name}</Link>{mine.has(r.team_id) && <span className="ml-2 text-[12px] text-cx-muted">your team</span>}</td>
                <td className={`${td} text-right tabular-nums`}>{r.open_count}</td>
                <td className={`${td} text-right tabular-nums`}>{r.unassigned ? <Link href={`/tickets?view=unassigned&team=${r.team_id}`} className={linkCls}>{r.unassigned}</Link> : 0}</td>
                <td className={`${td} text-right tabular-nums`}>{r.replied}</td>
                <td className={`${td} text-right tabular-nums ${r.overdue ? "font-medium text-cx-bad" : ""}`}>{r.overdue}</td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
    </div>
  );
}

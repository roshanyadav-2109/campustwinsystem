import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { lookups } from "@/lib/queue";
import { PageHeader, Section, Table, td, Empty, linkCls } from "@/components/ui";

export const metadata = { title: "Work by team" };
type Row = { team_id: number; name: string; open_count: number; unassigned: number; overdue: number; replied: number };

// One line per team: how much is open, how much nobody has picked up, what is late.
export default async function Queues() {
  const ctx = await requireSetUp();
  const [lk, { data }] = await Promise.all([lookups(ctx), loose(ctx.db).rpc("team_counts", { p_org: ctx.org.id })]);
  const rows = (data ?? []) as Row[];
  const mine = new Set(lk.myTeams);
  return (
    <div>
      <PageHeader back={{ href: "/tickets", label: "Requests" }} title="Work by team" />
      <Section flush>
        {rows.length === 0 ? <Empty>No teams yet. {ctx.isAdmin ? <Link href="/settings/teams" className={linkCls}>Add a team</Link> : "A desk admin adds them in Settings."}</Empty> : (
          <Table head={[{ label: "Team" }, { label: "Open", right: true }, { label: "Not taken", right: true }, { label: "New reply", right: true }, { label: "Overdue", right: true }]}>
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

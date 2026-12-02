import Link from "next/link";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { lookups, counts } from "@/lib/queue";
import { sweepSoon } from "@/lib/attachments";
import { PageHeader, Section, Kpi, kpiStrip, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { TicketTable, ROW_COLS, type Row } from "@/components/ticket-table";
import { setupDesk } from "../actions";
import { ListKeys } from "@/components/queue-tools";

export const metadata = { title: "Home" };

export default async function Home() {
  const ctx = await getCtx();
  const { db: sdb, org, setUp, isAdmin, userId } = ctx;
  if (!setUp) {
    return (
      <div>
        <PageHeader title="Welcome to Eternity Desk" sub={org.name} />
        <Section>
          <p className="text-[14px] leading-6 text-cx-text-2">{isAdmin ? "Start your help desk. You get a public help page to share with students, parents and staff, queues for each team with deadlines, and a help centre." : "The help desk for this organisation has not been started yet."}</p>
          {isAdmin && <ActionForm action={setupDesk} className="mt-4"><Submit className={btnPrimary} pending="Starting">Start the help desk</Submit></ActionForm>}
        </Section>
      </div>
    );
  }
  const db = loose(sdb);
  if (ctx.isDeskAdmin) await sweepSoon(db, org.id);
  const [lk, c, mine, queue, set] = await Promise.all([
    lookups(ctx), counts(ctx),
    db.from("ticket").select(ROW_COLS).eq("org_id", org.id).eq("assignee_id", userId).is("merged_into", null).not("status", "in", "(resolved,closed)").order("resolve_by", { nullsFirst: false }).limit(15),
    db.from("ticket").select(ROW_COLS).eq("org_id", org.id).is("assignee_id", null).is("merged_into", null).not("status", "in", "(resolved,closed)").order("created_at").limit(10),
    db.from("settings").select("public_code").eq("org_id", org.id).single(),
  ]);

  return (
    <div>
      <PageHeader title="Home" sub="Your queue">
        {ctx.canWork && <Link href="/tickets/new" className={btnPrimary}>Log a request</Link>}
      </PageHeader>
      <div className={kpiStrip}>
        <Kpi label="Open requests" value={c.all_open} href="/tickets?view=open" />
        <Kpi label="Assigned to you" value={c.mine} href="/tickets?view=mine" />
        <Kpi label="Nobody has these" value={c.unassigned} href="/tickets?view=unassigned" />
        <Kpi label="Requester replied" value={c.replied} href="/tickets?view=replied" />
        <Kpi label="Overdue" value={c.overdue} href="/tickets?view=overdue" />
      </div>
      <div className="space-y-4">
        <Section title="Assigned to you" right={<Link href="/tickets?view=mine" className={linkCls}>See all</Link>} flush>
          <TicketTable rows={(mine.data ?? []) as Row[]} agents={lk.agents.names} types={lk.typeNames} teams={lk.teamNames} empty="Nothing assigned to you." from="mine" />
        </Section>
        <Section title="Nobody has these yet" desc="Oldest first" right={<Link href="/tickets?view=unassigned" className={linkCls}>See all</Link>} flush>
          <TicketTable rows={(queue.data ?? []) as Row[]} agents={lk.agents.names} types={lk.typeNames} teams={lk.teamNames} empty="Every open request has someone on it." take={ctx.canWork} from="unassigned" />
        </Section>
        <ListKeys />
        {set.data && (
          <p className="text-[13px] text-cx-muted">Public help page: <a href={`/help/${set.data.public_code}`} className="font-mono text-cx-link hover:underline">/help/{set.data.public_code}</a></p>
        )}
      </div>
    </div>
  );
}

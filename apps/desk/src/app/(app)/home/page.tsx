import Link from "next/link";
import { redirect } from "next/navigation";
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
  // the IT coordinator with no Desk role has the IT home only (0976)
  if (ctx.itOnly) redirect("/it");
  if (!setUp) {
    return (
      <div>
        <PageHeader title="Welcome to Eternity Desk" show />
        <Section>
          <p className="text-[14px] leading-6 text-cx-text-2">{isAdmin ? "You get a help page to share with students, parents and staff. Their requests come here, sorted by team, each with a time limit." : "The help desk is not started yet. Ask a desk admin to start it."}</p>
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

  // a person who only sits on a committee has a short menu; the other pages they may read stay one click away here
  const committeeOnly = !isAdmin && !ctx.hasAny(["owner", "desk_admin", "team_lead", "agent", "viewer"]);
  return (
    <div>
      <PageHeader title="Home">
        {ctx.canWork && <Link href="/tickets/new" className={btnPrimary}>Log a request</Link>}
      </PageHeader>
      {committeeOnly && (
        <p className="mb-4 flex flex-wrap gap-x-5 gap-y-1 text-[13.5px]">
          <Link href="/committees" className={linkCls}>Your committees</Link><Link href="/tickets" className={linkCls}>Requests</Link><Link href="/articles" className={linkCls}>Help articles</Link><Link href="/reports" className={linkCls}>Reports</Link>
        </p>
      )}
      <div className={kpiStrip}>
        <Kpi label="Open requests" value={c.all_open} href="/tickets?view=open" />
        <Kpi label="New replies" value={c.replied} href="/tickets?view=replied" />
        <Kpi label="Overdue" value={c.overdue} href="/tickets?view=overdue" />
      </div>
      <div className="space-y-4">
        <Section title="Yours" right={<Link href="/tickets?view=mine" className={linkCls}>See all</Link>} flush>
          <TicketTable rows={(mine.data ?? []) as Row[]} agents={lk.agents.names} types={lk.typeNames} teams={lk.teamNames} empty="You have no requests now." from="mine" />
        </Section>
        <Section title="Not taken" right={<Link href="/tickets?view=unassigned" className={linkCls}>See all</Link>} flush>
          <TicketTable rows={(queue.data ?? []) as Row[]} agents={lk.agents.names} types={lk.typeNames} teams={lk.teamNames} empty="Every open request has someone on it." take={ctx.canWork} from="unassigned" />
        </Section>
        <ListKeys />
        {set.data && (
          <p className="text-[13px] text-cx-muted">Your public help page: <a href={`/help/${set.data.public_code}`} className="font-mono text-cx-link hover:underline">/help/{set.data.public_code}</a></p>
        )}
      </div>
    </div>
  );
}

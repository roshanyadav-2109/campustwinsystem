import Link from "next/link";
import { requireIt } from "@/lib/context";
import { itRpc, type Issue, type TicketRow } from "@/lib/it";
import { PageHeader, Section, Kpi, kpiStrip, linkCls } from "@/components/ui";

export const metadata = { title: "IT summary" };
export const dynamic = "force-dynamic";

// The IT coordinator's home in Desk (0976): settings and fixes, never requests, cases or people's details.
export default async function ItHome() {
  const ctx = await requireIt();
  const [issues, tickets] = await Promise.all([
    itRpc<{ rows: Issue[] }>(ctx, "it_issues", { p_org: ctx.org.id }),
    itRpc<{ rows: TicketRow[] }>(ctx, "it_ticket_list", { p_org: ctx.org.id }),
  ]);
  const problems = issues.data?.rows?.length ?? null;
  const open = tickets.data ? tickets.data.rows.filter((t) => t.status !== "resolved").length : null;
  const waiting = tickets.data ? tickets.data.rows.filter((t) => t.waiting_on_you).length : null;
  const links: [string, string, string, boolean][] = [
    ["/settings/roles", "People and roles", "Add and remove team leads, staff and viewers.", ctx.it],
    ["/it/sign-in-help", "Sign-in help", "Password links, 2-step reset and devices.", ctx.it],
    ["/settings/email", "Email", "Addresses, sorting rules and email texts.", ctx.it && ctx.setUp],
    ["/settings/types", "Request types and forms", "What people can ask for, and the form for each.", ctx.it && ctx.setUp],
    ["/settings/teams", "Teams", "Teams and who is in them.", ctx.it && ctx.setUp],
    ["/settings/sla", "Reply time limits", "Time limits, working hours and holidays.", ctx.it && ctx.setUp],
    ["/settings/developer", "Connect other software", "Your website or other systems.", ctx.it && ctx.setUp],
    ["/settings/campuses", "Campus links", "You suggest a link, the main admin approves it.", ctx.it],
  ];
  return (
    <div className="space-y-4">
      <PageHeader title={ctx.itOnly ? "Home" : "IT summary"} back={ctx.itOnly ? undefined : { href: "/settings", label: "Settings" }} />
      <div className={kpiStrip}>
        <Kpi label="Problems now" value={problems ?? "-"} sub={issues.missing ? "Not available yet" : undefined} href="/it/issues" />
        <Kpi label="Open questions to Eternity" value={open ?? "-"} href="/it/tickets" />
        <Kpi label="Waiting for you" value={waiting ?? "-"} href="/it/tickets" />
      </div>
      {!ctx.setUp && ctx.it && (
        <Section><p className="text-[13.5px] text-cx-text-2">The help desk is not started yet. Its settings open here once the account owner or a desk admin starts it.</p></Section>
      )}
      <Section title="What you can change" flush>
        <ul className="divide-y divide-cx-line">
          {links.filter((l) => l[3]).map(([href, label, what]) => (
            <li key={href} className="px-5 py-3">
              <Link href={href} className={linkCls}>{label}</Link>
              <p className="text-[12.5px] text-cx-muted">{what}</p>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

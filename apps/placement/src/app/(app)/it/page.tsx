import Link from "next/link";
import { requireIt } from "@/lib/context";
import { itRpc, type Issue, type TicketRow } from "@/lib/it";
import { PageHeader, Section, Kpi, kpiStrip, linkCls } from "@/components/ui";

export const metadata = { title: "IT" };
export const dynamic = "force-dynamic";

// The IT coordinator's home in Placement (0978): settings and fixes, never students, offers or salaries.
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
    ["/settings/team", "Roles", "Give and remove coordinator, faculty coordinator and viewer.", ctx.it],
    ["/it/sign-in-help", "Sign-in help", "Set-password links, 2-step reset and devices for the placement team.", ctx.it],
    ["/office/settings", "Institution settings", "Name, colour, campuses, departments and contact details.", ctx.it],
    ["/it/email", "Email", "Sender name and reply-to address.", ctx.it],
    ["/office/developer", "API keys and webhooks", "Connect your ERP or other software.", ctx.it],
    ["/it/issues", "Issues", "Problems across your institution's products.", true],
    ["/it/tickets", "Tickets to Eternity", "Ask Eternity's support team for help.", true],
  ];
  return (
    <div className="space-y-4">
      <PageHeader title="IT" sub={`${ctx.org.name} · settings and fixes. Students, drives, offers and salaries stay with the placement cell.`} />
      <div className={kpiStrip}>
        <Kpi label="Issues now" value={problems ?? "-"} sub={issues.missing ? "Not available yet" : undefined} />
        <Kpi label="Open tickets to Eternity" value={open ?? "-"} />
        <Kpi label="Waiting on you" value={waiting ?? "-"} />
      </div>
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

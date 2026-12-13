import { redirect } from "next/navigation";
import { getConsoleUser } from "@/lib/support";
import { Shell, PanelTitle } from "@/components/console/shell";
import { PanelLink } from "@/components/console/nav-link";
import { Crumbs } from "@/components/console/crumbs";

// Sales: leads, quotes and the rate card (migration 1000). Owners and CampusTwin support officers (CSMs); the database
// limits a CSM to the leads assigned to them.
export default async function SalesLayout({ children }: { children: React.ReactNode }) {
  const u = await getConsoleUser();
  if (!u) redirect("/console");
  const owner = u.kind === "owner";
  return (
    <Shell
      panel={
        <>
          <PanelTitle title="Sales" sub={owner ? "CampusTwin pricing" : u.kind === "support" ? u.name : undefined} />
          <div className="space-y-0.5">
            <PanelLink href="/console/sales" exact icon="enquiry" label="Leads" />
            <PanelLink href="/console/sales/new" icon="new" label="New lead" />
            <PanelLink href="/console/sales/quotes" icon="print" label="Quotes" />
            {owner && <PanelLink href="/console/sales/approvals" icon="check" label="Approvals" />}
            {owner && <PanelLink href="/console/sales/rate-card" icon="fees" label="Rate card" />}
            {owner && <PanelLink href="/console/sales/audit" icon="access" label="Audit log" />}
          </div>
        </>
      }
      crumbs={<Crumbs trail={[{ label: "Console", href: "/console" }]} base="/console/sales" zones={{}} />}
    >
      {children}
    </Shell>
  );
}

import { redirect } from "next/navigation";
import { can, getConsoleUser } from "@/lib/support";
import { Shell, PanelTitle } from "@/components/console/shell";
import { PanelLink } from "@/components/console/nav-link";
import { Crumbs } from "@/components/console/crumbs";

// Owner dashboard (migration 1023): sales funnel, revenue, renewals, customers at risk and the team. Owner and Admin only.
export default async function OwnerLayout({ children }: { children: React.ReactNode }) {
  const u = await getConsoleUser();
  if (!u || !can(u, "owner.dash")) redirect("/console?denied=1");
  return (
    <Shell
      panel={
        <>
          <PanelTitle title="Owner dashboard" sub="The business at a glance" />
          <div className="space-y-0.5">
            <PanelLink href="/console/owner" exact icon="overview" label="Overview" />
            {can(u, "settings") && <PanelLink href="/console/owner/ai" icon="talk" label="AI keys" />}
          </div>
        </>
      }
      crumbs={<Crumbs trail={[{ label: "Console", href: "/console" }, { label: "Owner dashboard", href: "/console/owner" }]} base="/console/owner" zones={{ ai: "AI keys" }} />}
    >
      {children}
    </Shell>
  );
}

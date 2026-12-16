import { redirect } from "next/navigation";
import { can, getConsoleUser } from "@/lib/support";
import { Shell, PanelTitle } from "@/components/console/shell";
import { PanelLink } from "@/components/console/nav-link";
import { Crumbs } from "@/components/console/crumbs";

// Customer health (migration 1022): one score per institution from its use of CampusTwin, payments, tickets and onboarding.
export default async function CustomerHealthLayout({ children }: { children: React.ReactNode }) {
  const u = await getConsoleUser();
  if (!u || !can(u, "cust.health")) redirect("/console?denied=1");
  return (
    <Shell
      panel={
        <>
          <PanelTitle title="Customer health" sub="Last 30 days" />
          <div className="space-y-0.5">
            <PanelLink href="/console/customer-health" exact icon="alert" label="At risk" />
            <PanelLink href="/console/customer-health/all" icon="institution" label="All institutions" />
          </div>
        </>
      }
      crumbs={<Crumbs trail={[{ label: "Console", href: "/console" }, { label: "Customer health", href: "/console/customer-health" }]} base="/console/customer-health" zones={{ all: "All institutions" }} />}
    >
      {children}
    </Shell>
  );
}

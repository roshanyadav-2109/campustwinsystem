import { redirect } from "next/navigation";
import { can, getConsoleUser } from "@/lib/support";
import { Shell, PanelTitle } from "@/components/console/shell";
import { PanelLink } from "@/components/console/nav-link";
import { Crumbs } from "@/components/console/crumbs";

// Billing (migration 1003): accepted quotes become customers with invoices and payments; Onboarding starts the account.
// Billing, Owner and Admin see the money; Onboarding sees customers and money pending to set dates and go live.
export default async function BillingLayout({ children }: { children: React.ReactNode }) {
  const u = await getConsoleUser();
  if (!u || !can(u, "money.view", "golive")) redirect("/console?denied=1");
  const money = can(u, "money.view");
  return (
    <Shell
      panel={
        <>
          <PanelTitle title="Billing" sub="CampusTwin customers" />
          <div className="space-y-0.5">
            <PanelLink href="/console/billing" exact icon="institution" label="Customers" />
            {money && <PanelLink href="/console/billing/invoices" icon="print" label="Invoices" />}
            <PanelLink href="/console/billing/pending" icon="alert" label="Money pending" />
            {money && <PanelLink href="/console/billing/renewals" icon="calendar" label="Renewals and growth" />}
            {money && <PanelLink href="/console/billing/settings" icon="settings" label="Company details" />}
          </div>
        </>
      }
      crumbs={<Crumbs trail={[{ label: "Console", href: "/console" }, { label: "Billing", href: "/console/billing" }]} base="/console/billing" zones={{ customers: "Customers", invoices: "Invoices", pending: "Money pending", renewals: "Renewals and growth", settings: "Company details" }} />}
    >
      {children}
    </Shell>
  );
}

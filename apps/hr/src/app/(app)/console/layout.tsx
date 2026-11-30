import { requireOperator } from "@/lib/context";
import { PageHeader } from "@/components/ui";
import { Tabs } from "@/components/tabs";

// Eternity's own team: every HR customer, trials, plans, invoices and payments.
export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  await requireOperator();
  return (
    <div>
      <PageHeader title="Eternity console" sub="HR customers, trials, plans and invoices" />
      <Tabs items={[{ href: "/console", label: "Customers" }, { href: "/console/invoices", label: "Invoices" }]} />
      {children}
    </div>
  );
}

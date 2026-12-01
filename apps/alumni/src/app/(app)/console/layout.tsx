import { requireOperator } from "@/lib/context";
import { PageHeader } from "@/components/ui";
import { Tabs } from "@/components/tabs";

// Eternity's own team: every Alumni customer, trials, plans, invoices and payments.
export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  await requireOperator();
  return (
    <div>
      <PageHeader title="Eternity console" sub="Alumni customers, trials, plans and invoices" />
      <Tabs items={[{ href: "/console", label: "Customers", exact: true }, { href: "/console/invoices", label: "Invoices" }]} />
      {children}
    </div>
  );
}

import { requireOperator } from "@/lib/context";
import { PageHeader } from "@/components/ui";

// Eternity's own team: every HR customer, trials, plans, invoices and payments.
export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  await requireOperator();
  return (
    <div>
      <PageHeader title="Eternity console" sub="HR customers, trials, plans and invoices" />
      {children}
    </div>
  );
}

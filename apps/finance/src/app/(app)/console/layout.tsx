import { requireOperator } from "@/lib/context";

// Eternity's own team: every Finance customer, trials, plans, invoices and payments.
export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  await requireOperator();
  return children;
}

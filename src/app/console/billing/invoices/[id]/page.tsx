import { notFound, redirect } from "next/navigation";
import { requirePerm } from "@/lib/support";
import * as B from "@/lib/billing";

// An invoice is worked on from its customer's page (payments, PO, tax invoice).
export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requirePerm("money.view");
  const g = await B.invoiceGet(u.email, Number((await params).id));
  if (!g.invoice) notFound();
  redirect(`/console/billing/customers/${g.invoice.customer_id}`);
}

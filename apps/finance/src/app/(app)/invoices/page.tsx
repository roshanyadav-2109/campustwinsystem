import { TaxList } from "@/components/tax-pages";

export const metadata = { title: "Invoices" };

export default function Page({ searchParams }: { searchParams: Promise<{ status?: string; q?: string; page?: string; show?: string }> }) {
  return <TaxList kind="sales_invoice" searchParams={searchParams} />;
}

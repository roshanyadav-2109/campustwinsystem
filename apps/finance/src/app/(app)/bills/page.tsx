import { TaxList } from "@/components/tax-pages";

export const metadata = { title: "Bills" };

export default function Page({ searchParams }: { searchParams: Promise<{ status?: string; q?: string; page?: string }> }) {
  return <TaxList kind="purchase_bill" searchParams={searchParams} />;
}

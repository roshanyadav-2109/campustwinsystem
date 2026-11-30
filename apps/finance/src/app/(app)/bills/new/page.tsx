import { TaxEdit } from "@/components/tax-pages";

export const metadata = { title: "New" };

export default async function Page({ searchParams }: { searchParams: Promise<{ party?: string }> }) {
  return <TaxEdit kind="purchase_bill" party={Number((await searchParams).party) || null} />;
}

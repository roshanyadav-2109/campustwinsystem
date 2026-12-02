import { TaxEdit } from "@/components/tax-pages";

export const metadata = { title: "New" };

export default async function Page({ searchParams }: { searchParams: Promise<{ party?: string; copy?: string }> }) {
  const sp = await searchParams;
  return <TaxEdit kind="purchase_bill" party={Number(sp.party) || null} copy={sp.copy} />;
}

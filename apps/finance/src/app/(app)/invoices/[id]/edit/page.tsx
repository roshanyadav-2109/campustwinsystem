import { notFound } from "next/navigation";
import { TaxEdit } from "@/components/tax-pages";

export const metadata = { title: "Edit draft" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  return <TaxEdit kind="sales_invoice" id={Number(id)} />;
}

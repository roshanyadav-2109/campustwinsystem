import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { isCashierOnly } from "@/lib/roles";
import { VoucherList } from "@/components/voucher-pages";

export const metadata = { title: "Receipts" };

export default async function Page({ searchParams }: { searchParams: Promise<{ status?: string; q?: string; page?: string; show?: string }> }) {
  // a cashier sees their own fee receipts, not the books' receipt vouchers
  if (isCashierOnly(await getCtx())) redirect("/fees/receipts");
  return <VoucherList kind="receipt" searchParams={searchParams} />;
}

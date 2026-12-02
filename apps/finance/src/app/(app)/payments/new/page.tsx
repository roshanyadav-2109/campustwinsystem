import { NewVoucher } from "@/components/voucher-pages";

export const metadata = { title: "New" };

export default function Page({ searchParams }: { searchParams: Promise<{ party?: string; copy?: string }> }) {
  return <NewVoucher kind="payment" searchParams={searchParams} />;
}

import { ContraList } from "@/components/ledger-pages";

export const metadata = { title: "Transfer" };

export default function Page({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  return <ContraList searchParams={searchParams} />;
}

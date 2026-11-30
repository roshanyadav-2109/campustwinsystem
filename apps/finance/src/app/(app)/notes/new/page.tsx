import { NewNote } from "@/components/ledger-pages";

export const metadata = { title: "New note" };

export default function Page({ searchParams }: { searchParams: Promise<{ kind?: string; party?: string; original?: string }> }) {
  return <NewNote searchParams={searchParams} />;
}

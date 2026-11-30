import { NotesList } from "@/components/ledger-pages";

export const metadata = { title: "Credit and debit notes" };

export default function Page({ searchParams }: { searchParams: Promise<{ kind?: string; page?: string }> }) {
  return <NotesList searchParams={searchParams} />;
}

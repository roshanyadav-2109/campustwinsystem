import { FileList } from "./file-list";

export const metadata = { title: "Files" };
export const dynamic = "force-dynamic";

export default async function Files({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const sp = await searchParams;
  return <FileList box="inbox" q={(sp.q ?? "").trim().slice(0, 80)} />;
}

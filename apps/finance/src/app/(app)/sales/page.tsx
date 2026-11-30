import { redirect } from "next/navigation";

// Replaced by invoices (with GST and TDS); old links and bookmarks land there.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = new URLSearchParams(Object.entries(await searchParams).flatMap(([k, v]) => (v ? [[k, v]] : [])));
  redirect("/invoices" + (q.size ? "?" + q : ""));
}

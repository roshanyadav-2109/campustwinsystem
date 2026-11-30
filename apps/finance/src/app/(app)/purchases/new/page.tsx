import { redirect } from "next/navigation";

export default async function Page({ searchParams }: { searchParams: Promise<{ party?: string }> }) {
  const p = (await searchParams).party;
  redirect("/bills/new" + (p ? "?party=" + encodeURIComponent(p) : ""));
}

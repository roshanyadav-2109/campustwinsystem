import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { requireStrong } from "@/lib/strong";
import { loose } from "@/lib/loose";
import { Statement } from "@/components/people/settlement-statement";

export const metadata = { title: "Final settlement" };
export const dynamic = "force-dynamic";

type Line = { kind: string; label: string; amount: number };

// The approved settlement statement of a person who has left, read only.
export default async function FormerSettlement({ params }: { params: Promise<{ org: string }> }) {
  const { org } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(org)) notFound();
  await requireStrong((await (await createClient()).auth.getClaims()).data?.claims);
  const { data: f } = await loose(await createClient()).rpc("former_settlement", { p_org: org });
  if (!f) notFound();
  const lines = (f.lines ?? []) as Line[];
  return <Statement f={f} earn={lines.filter((l) => l.kind === "earning")} ded={lines.filter((l) => l.kind === "deduction")} />;
}

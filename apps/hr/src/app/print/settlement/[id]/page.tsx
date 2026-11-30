import { notFound } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { Statement } from "@/components/people/settlement-statement";

export const metadata = { title: "Final settlement" };
export const dynamic = "force-dynamic";

type Line = { kind: string; label: string; amount: number };

// The full and final settlement statement, laid out to print or save as PDF with the browser. The database
// function decides who may open it (payroll, the HR Head; Accounts once approved) and logs the opening.
export default async function SettlementStatement({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const ctx = await getCtx();
  const { data: f } = await loose(ctx.db).rpc("ff_get", { p_ff: Number(id) });
  if (!f) notFound();
  const lines = (f.lines ?? []) as Line[];
  const earn = lines.filter((l) => l.kind === "earning");
  const ded = lines.filter((l) => l.kind === "deduction");
  return <Statement f={f} earn={earn} ded={ded} />;
}


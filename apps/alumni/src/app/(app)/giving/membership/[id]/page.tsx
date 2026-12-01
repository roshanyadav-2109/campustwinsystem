import { notFound } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader } from "@/components/ui";
import { MembershipDoc } from "@/components/receipt-doc";
import type { MembershipReceipt } from "@/lib/receipt";

export const metadata = { title: "Dues receipt" };

export default async function DuesReceipt({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireSetUp();
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const { data } = await loose(ctx.db).rpc("membership_receipt", { p_org: ctx.org.id, p_id: Number(id) });
  if (!data) notFound();
  const r = data as MembershipReceipt;
  return (
    <div>
      <PageHeader title={r.receipt_number ? `Dues receipt ${r.receipt_number}` : "Membership"} />
      <MembershipDoc r={{ ...r, org_name: ctx.org.name }} />
    </div>
  );
}

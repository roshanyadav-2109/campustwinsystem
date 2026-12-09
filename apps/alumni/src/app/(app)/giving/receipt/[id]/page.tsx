import { notFound } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import Link from "next/link";
import { PageHeader, btnDanger, btnPrimary, inputCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { DonationDoc } from "@/components/receipt-doc";
import type { DonationReceipt } from "@/lib/receipt";
import { cancelDonationAction } from "../../actions";

export const metadata = { title: "Receipt" };

// The donation and, when it qualifies, its 80G receipt. A donor opens their own; finance sees everything, the office sees it
// without PAN and address. All of that is decided by alum.receipt_view in the database.
export default async function Receipt({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireSetUp();
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const { data } = await loose(ctx.db).rpc("receipt_view", { p_org: ctx.org.id, p_id: Number(id) });
  const r = data as DonationReceipt | null;
  if (!r) notFound();
  return (
    <div>
      <PageHeader title={r.receipt_number ? `Receipt ${r.receipt_number}` : "Donation"}>
        {ctx.isFinance && <Link href="/office/donations" className={`${btnPrimary} print:hidden`}>Record another</Link>}
        {ctx.isFinance && r.status !== "cancelled" && (
          <ActionForm action={cancelDonationAction} className="flex items-center gap-2">
            <input type="hidden" name="id" value={r.id} />
            <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Reason for cancelling <input name="reason" required minLength={3} maxLength={300} placeholder="Reason for cancelling" aria-label="Reason for cancelling" className={`${inputCls} w-56`} /></label>
            <Submit className={btnDanger} pending="Cancelling">Cancel donation</Submit>
          </ActionForm>
        )}
      </PageHeader>
      <DonationDoc r={r} />
    </div>
  );
}

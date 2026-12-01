import { notFound } from "next/navigation";
import { GiveFrame } from "@/components/give-frame";
import { DonationDoc, MembershipDoc } from "@/components/receipt-doc";
import { payService, rpc } from "@/lib/payments/service";
import type { DonationReceipt, MembershipReceipt } from "@/lib/receipt";

export const metadata = { title: "Receipt", robots: { index: false } };
export const dynamic = "force-dynamic";

// The payer's own receipt, opened with the unguessable payment reference they were sent back with. No sign-in needed.
export default async function PublicReceipt({ params }: { params: Promise<{ ref: string }> }) {
  const { ref } = await params;
  if (!/^[a-f0-9]{24}$/.test(ref)) notFound();
  const { data } = await rpc<(DonationReceipt | MembershipReceipt) & { kind: string }>(payService(), "receipt_by_payment", { p_public_id: ref });
  if (!data) notFound();
  return (
    <GiveFrame org={"org_name" in data ? data.org_name : undefined} wide>
      {data.kind === "membership" ? <MembershipDoc r={data as MembershipReceipt} /> : <DonationDoc r={data as DonationReceipt} />}
      {data.kind !== "membership" && <p className="mt-3 text-[12px] text-cx-faint">The PAN is shown in part and the address is left out on this public copy. The full receipt is in the donor&apos;s signed-in giving page and with the alumni office.</p>}
    </GiveFrame>
  );
}

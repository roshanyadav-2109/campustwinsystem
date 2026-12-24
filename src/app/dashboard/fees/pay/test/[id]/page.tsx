import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { checkTestOrder } from "@/core/payments/gateways";
import { finishTestPayment } from "@/app/dashboard/fees/pay/actions";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/ui/parts";

// The built-in test gateway: what a real gateway's payment page would be.
// No money moves; the school sees the receipt marked TEST.
export default async function TestGatewayPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ s?: string }> }) {
  const [{ id }, { s = "" }] = await Promise.all([params, searchParams]);
  if (!/^[a-f0-9]{24}$/.test(id) || !checkTestOrder(id, s)) redirect("/dashboard/fees");
  const supabase = await createClient();
  const { data } = await supabase.rpc("payment_order_status" as never, { p_public_id: id } as never);   // the payer's own order (0865)
  const o = ((data ?? []) as unknown as { amount: number; status: string; provider: string; mode: string }[])[0] ?? null;
  if (!o || o.provider !== "test") redirect("/dashboard/fees");
  if (o.status !== "created") redirect(`/dashboard/fees/payment/${id}`);
  const amount = Number(o.amount).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  return (
    <div className="max-w-[540px]">
      <PageHeader title="Test payment" />
      <Card title={`Pay ₹${amount}`}>
        <p>No real money moves. This page stands in for the payment company while it is being set up, and Pay records a test receipt.</p>
        <form action={finishTestPayment} className="mt-6 flex flex-wrap gap-2">
          <input type="hidden" name="order" value={id} />
          <input type="hidden" name="s" value={s} />
          <button name="outcome" value="pay" className="kc-btn kc-btn-primary kc-btn-md">Pay ₹{amount}, test</button>
          <button name="outcome" value="cancel" className="kc-btn kc-btn-subtle kc-btn-md">Cancel</button>
        </form>
      </Card>
    </div>
  );
}

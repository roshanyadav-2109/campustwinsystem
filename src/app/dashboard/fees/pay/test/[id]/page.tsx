import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { checkTestOrder } from "@/core/payments/gateways";
import { finishTestPayment } from "@/app/dashboard/fees/pay/actions";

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
  const amount = Number(o.amount).toLocaleString("en-IN", { minimumFractionDigits: 2 });
  return (
    <div className="mx-auto max-w-[480px]">
      <section className="ct-card border-dashed! border-[var(--ct-warn)]! p-6">
        <span className="ct-needs">Test gateway: no real money</span>
        <h1 className="ct-h1 mt-3">Pay Rs {amount}</h1>
        <p className="mt-1.5 text-[14px] text-[var(--ct-text-2)]">This page stands in for your payment gateway while it is being set up. Pay records a test receipt.</p>
        <form action={finishTestPayment} className="mt-5 flex gap-2">
          <input type="hidden" name="order" value={id} />
          <input type="hidden" name="s" value={s} />
          <button name="outcome" value="pay" className="ct-btn ct-btn-primary h-10! px-5!">Pay Rs {amount} (test)</button>
          <button name="outcome" value="cancel" className="ct-btn h-10!">Cancel</button>
        </form>
      </section>
    </div>
  );
}

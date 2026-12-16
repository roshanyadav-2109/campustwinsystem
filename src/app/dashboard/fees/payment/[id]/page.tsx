import Link from "@/components/ui/hover-link";
import { createClient } from "@/lib/supabase/server";
import { Icon } from "@/components/console/icons";
import { AutoRefresh } from "@/components/fees/auto-refresh";

// A payment the gateway has not confirmed to us yet (the payer closed the gateway's page, or its notice is late)
// is asked about directly, with the institution's keys, when the payer opens this page.
async function recheck(publicId: string) {
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const { HOSTED } = await import("@/core/payments/hosted-list");
  const { keysOf, recordVerified } = await import("@/core/payments/hosted");
  const admin = createAdminClient();
  const { data } = await admin.rpc("payment_order_for_gateway" as never, { p_public_id: publicId } as never);
  const order = ((data ?? []) as unknown as import("@/core/payments/gateways").GatewayOrder[])[0];
  const g = order ? HOSTED[order.provider] : undefined;
  if (!order || !g || !["created", "pending", "failed", "expired"].includes(order.status)) return;
  if (["failed", "expired"].includes(order.status) && Date.now() - new Date(order.expires_at).getTime() > 24 * 3600 * 1000) return;
  const keys = keysOf(order, g.fields);
  if (!keys) return;
  try { const v = await g.verify(order, keys); if (v.status === "paid" || v.status === "failed") await recordVerified(admin as never, order, v); } catch { /* asked again on the next visit */ }
}

// Where the payer lands after the gateway: what happened to this payment.
export const dynamic = "force-dynamic";
export default async function PaymentResultPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const valid = /^[a-f0-9]{24}$/.test(id);
  type Row = { amount: number; status: string; mode: string; failure_reason: string | null; credited_amount: number | null; refund_due: number; receipt_no: string | null };
  // the payer's own order, CampusTwin's or (a cut-over school) Finance's (0865)
  const read = async () => (valid ? ((await supabase.rpc("payment_order_status" as never, { p_public_id: id } as never)).data ?? []) as unknown as Row[] : []);
  let rows = await read();
  // the gateway is asked again only for a payment that is not settled yet; one already confirmed (the usual return) skips that round trip
  if (valid && rows[0] && ["created", "pending", "failed", "expired"].includes(rows[0].status)) { await recheck(id); rows = await read(); }
  const o = rows[0] ?? null;
  const money = (v: number | null) => `Rs ${Number(v ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;
  const view = !o ? { title: "Payment not found", text: "We could not find this payment.", tone: "plain" }
    : o.status === "paid" ? { title: "Payment received", text: `${money(o.credited_amount)} was paid${o.receipt_no ? `. Receipt ${o.receipt_no}` : ""}.${Number(o.refund_due) > 0 ? ` ${money(o.refund_due)} more than the bill arrived; it will be refunded.` : ""}${o.mode === "test" ? " (Test payment: no money moved.)" : ""}`, tone: "ok" }
    : o.status === "pending" ? { title: "Payment being processed", text: "Your bank has not confirmed it yet. Do not pay again. This page updates when it does.", tone: "wait" }
    : o.status === "review" ? { title: "Payment received, being checked", text: "We will check this payment and contact you if needed. Do not pay again.", tone: "wait" }
    : o.status === "created" ? { title: "Payment not finished", text: "The payment was not completed. You can try again from Fees.", tone: "plain" }
    : { title: "Payment not completed", text: `${o.failure_reason ?? "The payment did not go through."} If money was taken from your account, it shows here once the bank confirms it, or the bank returns it in a few days. You can try again from Fees.`, tone: "bad" };
  return (
    <div className="mx-auto max-w-[560px]">
      <header className="mb-4"><h1 className="ct-h1">Online payment</h1></header>
      <section className="ct-card p-6">
        <div className="flex items-start gap-3">
          {view.tone === "ok" && <span className="ct-clear is-check shrink-0"><svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="square" aria-hidden><path d="M4.5 10.5L8.25 14.25L15.5 6.5" style={{ strokeDasharray: "none", strokeDashoffset: 0, animation: "none" }} /></svg></span>}
          {view.tone === "wait" && <span className="ct-clear shrink-0" style={{ background: "var(--ct-paper)", color: "var(--ct-warn)" }}><Icon name="pulse" size={18} /></span>}
          {view.tone === "bad" && <span className="ct-clear shrink-0" style={{ background: "var(--ct-bad-soft)", color: "var(--ct-bad)" }}><Icon name="alert" size={18} /></span>}
          <div>
            <h2 className="ct-h2">{view.title}</h2>
            <p className="mt-1.5 text-[14px] text-[var(--ct-text-2)]">{view.text}</p>
            {o?.status === "paid" && o.receipt_no && <p className="ct-meta mt-2">Download the receipt from Fees, Payments.</p>}
            {o?.status === "pending" && <AutoRefresh seconds={10} />}
          </div>
        </div>
        <Link href="/dashboard/fees" className="ct-btn ct-btn-primary mt-6">Back to Fees</Link>
      </section>
    </div>
  );
}

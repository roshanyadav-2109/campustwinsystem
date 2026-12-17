import { NextResponse, type NextRequest } from "next/server";
import { portalRpc } from "@/lib/portal";
import { serviceClient } from "@/lib/service";
import { HOSTED } from "@/lib/payments/hosted-list";
import { keysOf, type Verified } from "@/lib/payments/hosted";
import type { GatewayOrder } from "@/lib/payments/gateways";

export const dynamic = "force-dynamic";
type Order = GatewayOrder & { application_id: number; code: string | null };

// Where the gateway sends the payer back (GET or POST; also Cashfree's notice). Nothing posted is trusted: the result is read from the
// gateway's status API with the institution's keys (a posted, secret-keyed hash only when the API cannot be reached), then recorded once
// by Finance (adm.pay_complete). The applicant's cookie is not needed here (a cross-site POST does not carry it); the order's own id is.
async function handle(req: NextRequest, publicId: string, posted: URLSearchParams | null) {
  if (!/^[a-f0-9]{24}$/.test(publicId)) return new NextResponse("Not found", { status: 404 });
  const { data: order } = await portalRpc<Order>("pay_order", { p_public_id: publicId });
  const g = order ? HOSTED[order.provider] : undefined;
  if (!order || !g || !order.code) return new NextResponse("Not found", { status: 404 });
  const { data: app } = await serviceClient("adm").from("application").select("form_id").eq("id", order.application_id).maybeSingle();
  const back = (msg: string) => NextResponse.redirect(new URL(`/apply/${order.code}/form/${(app as { form_id?: number } | null)?.form_id ?? ""}?pay=${encodeURIComponent(msg)}`, req.url), 303);
  if (order.status === "paid") return back("Your fee is paid.");
  const keys = keysOf(order, g.fields);
  if (!keys) return back("The payment could not be confirmed. If money was taken, it will show here once the bank confirms it.");
  let v: Verified = await g.verify(order, keys).catch(() => ({ status: "unknown" }) as Verified);
  if (v.status === "unknown" && posted && g.verifyPosted && order.status === "created") v = g.verifyPosted(order, keys, posted);
  if (v.status === "paid") {
    const r = await portalRpc<{ ok: boolean; receipt_no: string | null }>("pay_complete", {
      p_public_id: publicId, p_provider_payment_id: v.paymentId, p_amount: v.amount, p_provider_order_id: v.providerOrderId ?? null,
      p_paid_at: v.paidAt ?? null, p_method: v.method ?? null, p_gateway_fee: v.fee ?? null,
    });
    if (r.error || !r.data?.ok) return back("Your payment is being confirmed by the bank. This page will show it as paid in a few minutes.");
    return back(r.data.receipt_no ? `Payment received. Your receipt number is ${r.data.receipt_no}.` : "Payment received.");
  }
  if (v.status === "pending") {
    await portalRpc("pay_pending", { p_public_id: publicId, p_note: "Waiting for the bank's confirmation" });
    return back("Your payment is being confirmed by the bank. This page will show it as paid in a few minutes.");
  }
  if (v.status === "failed" && new Date(order.expires_at).getTime() < Date.now()) await portalRpc("pay_fail", { p_public_id: publicId, p_reason: v.reason.slice(0, 200) });
  return back(v.status === "failed" ? `The payment did not go through (${v.reason}). You can try again.` : "The payment could not be confirmed yet. If money was taken, it will show here once the bank confirms it.");
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string; publicId: string }> }) {
  return handle(req, (await params).publicId, null);
}
export async function POST(req: NextRequest, { params }: { params: Promise<{ code: string; publicId: string }> }) {
  const text = (await req.text().catch(() => "")).slice(0, 20000);
  return handle(req, (await params).publicId, new URLSearchParams(text));
}

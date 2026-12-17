import { NextResponse, type NextRequest } from "next/server";
import { CODE_RE, portalRpc, portalToken } from "@/lib/portal";
import { capturedPayment, razorpayKeys, razorpayPaymentSigned } from "@/lib/razorpay";

export const dynamic = "force-dynamic";

type Order = { status: string; amount: number; provider: string; provider_order_id: string | null; config: unknown; secret: string | null; application_id: number };

// Where the checkout posts after paying. Nothing the browser says is trusted: the signature is checked with the institution's key, the
// payment is read back from Razorpay, and its order and amount must be the ones saved here.
export async function POST(req: NextRequest, { params }: { params: Promise<{ code: string; publicId: string }> }) {
  const { code, publicId } = await params;
  if (!CODE_RE.test(code) || !/^[a-f0-9]{24}$/.test(publicId)) return new NextResponse("Not found", { status: 404 });
  const token = await portalToken();
  if (!token) return NextResponse.redirect(new URL(`/apply/${code}`, req.url), 303);
  const [{ data: order }, { data: me }] = await Promise.all([
    portalRpc<Order>("pay_order", { p_public_id: publicId }),
    portalRpc<{ applications: { id: number; form_id: number }[] }>("portal_me", { p_code: code, p_token: token }),
  ]);
  const mine = me?.applications.find((a) => a.id === order?.application_id);
  if (!order || !mine || order.provider !== "razorpay") return new NextResponse("Not found", { status: 404 });
  const back = (msg: string) => NextResponse.redirect(new URL(`/apply/${code}/form/${mine.form_id}?pay=${encodeURIComponent(msg)}`, req.url), 303);

  const f = await req.formData().catch(() => null);
  const paymentId = String(f?.get("razorpay_payment_id") ?? ""), orderId = String(f?.get("razorpay_order_id") ?? ""), signature = String(f?.get("razorpay_signature") ?? "");
  if (!/^pay_[A-Za-z0-9]{6,40}$/.test(paymentId) || !/^order_[A-Za-z0-9]{6,40}$/.test(orderId) || !/^[a-f0-9]{64}$/.test(signature)) return back("The payment could not be confirmed. If money was taken, it will show here once the bank confirms it.");
  const keys = razorpayKeys(order);
  if (!keys || !order.provider_order_id || order.provider_order_id !== orderId) return back("The payment could not be confirmed. If money was taken, it will show here once the bank confirms it.");
  if (order.status === "paid") return back("Your fee is already paid.");
  if (!razorpayPaymentSigned(keys.key_secret, orderId, paymentId, signature)) return back("The payment could not be confirmed. If money was taken, it will show here once the bank confirms it.");

  const waiting = "Your payment is being confirmed by the bank. This page will show it as paid in a few minutes.";
  let done;
  try { done = await capturedPayment(keys, paymentId); } catch { await portalRpc("pay_pending", { p_public_id: publicId, p_note: "Payment could not be read from the gateway yet" }); return back(waiting); }
  if (!done) { await portalRpc("pay_pending", { p_public_id: publicId, p_note: "Payment not captured yet" }); return back(waiting); }
  if (done.order_id !== order.provider_order_id || done.amount !== Math.round(Number(order.amount) * 100)) {
    await portalRpc("pay_pending", { p_public_id: publicId, p_note: "Payment does not match the order; held for the office to check" });
    return back("Your payment is being checked by the office.");
  }
  const r = await portalRpc<{ ok: boolean; receipt_no: string | null; message: string | null }>("pay_complete", {
    p_public_id: publicId, p_provider_payment_id: done.id, p_amount: done.amount / 100, p_provider_order_id: done.order_id,
    p_paid_at: done.created_at ? new Date(done.created_at * 1000).toISOString() : null, p_method: done.method ?? null, p_gateway_fee: done.fee != null ? done.fee / 100 : null,
  });
  if (r.error || !r.data?.ok) return back(waiting);
  return back(r.data.receipt_no ? `Payment received. Your receipt number is ${r.data.receipt_no}.` : "Payment received.");
}

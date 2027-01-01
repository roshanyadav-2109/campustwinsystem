import { NextResponse, type NextRequest } from "next/server";
import * as B from "@/lib/billing";
import { TOKEN_RE, proofFor, razorpayCompanyKeys } from "@/lib/quote-link";
import { capturedPayment, razorpayPaymentSigned } from "@/core/payments/razorpay";

// Razorpay checkout's success message: the signature is checked with our key secret, then the payment is read from Razorpay
// (and captured if only authorised) before it is recorded, once.
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string; order: string }> }) {
  const { token, order } = await params;
  const keys = razorpayCompanyKeys();
  if (!keys || !TOKEN_RE.test(token) || !/^[a-f0-9]{24}$/.test(order) || !(await proofFor(token))) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const o = await B.onlineGet(order);
  if (!o || o.token !== token || o.provider !== "razorpay" || !o.provider_order_id) return NextResponse.json({ error: "Unknown payment." }, { status: 404 });
  const b = (await req.json().catch(() => ({}))) as { razorpay_payment_id?: string; razorpay_order_id?: string; razorpay_signature?: string };
  if (!b.razorpay_payment_id || b.razorpay_order_id !== o.provider_order_id || !razorpayPaymentSigned(keys.key_secret, o.provider_order_id, b.razorpay_payment_id, b.razorpay_signature ?? ""))
    return NextResponse.json({ error: "We couldn't confirm your payment. Please don't pay again until you check with us." }, { status: 400 });
  let pay;
  try { pay = await capturedPayment(keys, b.razorpay_payment_id); } catch { return NextResponse.json({ error: "We're waiting for Razorpay to confirm. Please don't pay again." }, { status: 502 }); }
  if (!pay || pay.order_id !== o.provider_order_id) return NextResponse.json({ error: "Your payment isn't complete yet" }, { status: 409 });
  const r = await B.onlineComplete(order, pay.id, pay.amount / 100);
  return r.error ? NextResponse.json({ error: r.error }, { status: 409 }) : NextResponse.json({ ok: true });
}

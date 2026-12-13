import { NextResponse, type NextRequest } from "next/server";
import * as B from "@/lib/billing";
import { TOKEN_RE, onlineProvider, proofFor, razorpayCompanyKeys } from "@/lib/quote-link";
import { razorpayApi } from "@/core/payments/razorpay";

// Start paying an invoice online: Razorpay on our company account, or the built-in test gateway in the demo.
// The amount is what is still open on the invoice, worked out by the database.
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TOKEN_RE.test(token)) return new NextResponse("Not found.", { status: 404 });
  const back = (q: string) => NextResponse.redirect(new URL(`/q/${token}?${q}`, req.url), 303);
  const secret = await proofFor(token);
  if (!secret) return back("e=" + encodeURIComponent("Please confirm your email again."));
  const provider = await onlineProvider();
  if (!provider) return back("e=" + encodeURIComponent("Online payment is not available yet. Please pay by bank transfer, cheque or DD."));
  const invoice = Number((await req.formData().catch(() => null))?.get("invoice"));
  const r = await B.onlineStart(token, secret, invoice, provider);
  if (r.error || !r.public_id || !r.amount) return back("e=" + encodeURIComponent(r.error ?? "Could not start the payment."));
  if (provider === "razorpay") {
    const keys = razorpayCompanyKeys();
    if (!keys) return back("e=" + encodeURIComponent("Online payment is not available yet."));
    const o = await razorpayApi<{ id: string }>(keys, "/orders", { method: "POST", body: { amount: Math.round(r.amount * 100), currency: "INR", receipt: r.public_id, notes: { billing_order: r.public_id, invoice: r.invoice } } });
    if (!o.ok) { await B.onlineFail(r.public_id, o.error); return back("e=" + encodeURIComponent("Razorpay could not start the payment. Try again.")); }
    await B.onlineSetRef(r.public_id, o.data.id);
  }
  return NextResponse.redirect(new URL(`/q/${token}/pay/${r.public_id}`, req.url), 303);
}

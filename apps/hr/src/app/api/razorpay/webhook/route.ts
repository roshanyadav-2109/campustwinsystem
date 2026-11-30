import { NextResponse, type NextRequest } from "next/server";
import { razorpayOn, verifySignature } from "@/lib/razorpay";
import { serviceClient } from "@/lib/service";

// Razorpay tells us a payment succeeded. Only active when the online-payment
// switch is on; the message must carry a valid signature, and the amount must
// match the open invoice exactly before it is marked paid.
export async function POST(request: NextRequest) {
  if (!razorpayOn()) return new NextResponse(null, { status: 404 });
  const raw = await request.text();
  if (!(await verifySignature(raw, request.headers.get("x-razorpay-signature")))) return new NextResponse(null, { status: 400 });

  type Payload = { event?: string; payload?: { payment?: { entity?: { id?: string; amount?: number; status?: string; order_id?: string; notes?: { invoice_id?: string } } } } };
  let body: Payload;
  try { body = JSON.parse(raw) as Payload; } catch { return new NextResponse(null, { status: 400 }); }
  const pay = body.payload?.payment?.entity;
  if (body.event !== "payment.captured" || !pay?.id || !pay.order_id) return NextResponse.json({ ok: true, ignored: true });

  const hr = serviceClient("hr");
  const { data: inv } = await hr.from("invoice").select("id, amount_paise, status, razorpay_order").eq("razorpay_order", pay.order_id).maybeSingle();
  if (!inv || inv.status !== "open") return NextResponse.json({ ok: true, ignored: true });
  if (Number(inv.amount_paise) !== pay.amount) return new NextResponse(null, { status: 409 });
  const { error } = await hr.rpc("record_online_payment", { p_invoice: inv.id, p_ref: pay.id });
  if (error) return new NextResponse(null, { status: 500 });
  return NextResponse.json({ ok: true });
}

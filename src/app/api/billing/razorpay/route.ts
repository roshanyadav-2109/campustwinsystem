import { NextResponse, type NextRequest } from "next/server";
import { createHmac, timingSafeEqual } from "node:crypto";
import * as B from "@/lib/billing";
import { razorpayCompanyKeys } from "@/lib/quote-link";

// Razorpay's webhook for OUR company account (payment.captured): records an invoice payment if the customer closed the page
// before our checkout handler did. Signed with BILLING_RAZORPAY_WEBHOOK_SECRET; the amount must match the order.
export async function POST(req: NextRequest) {
  const keys = razorpayCompanyKeys();
  if (!keys?.webhook_secret) return new NextResponse("off", { status: 404 });
  const raw = await req.text();
  const want = Buffer.from(createHmac("sha256", keys.webhook_secret).update(raw).digest("hex"));
  const got = Buffer.from(req.headers.get("x-razorpay-signature") ?? "");
  if (want.length !== got.length || !timingSafeEqual(want, got)) return new NextResponse("bad signature", { status: 401 });
  let ev: { event?: string; payload?: { payment?: { entity?: { id: string; order_id: string; amount: number; status: string; notes?: Record<string, string> } } } };
  try { ev = JSON.parse(raw); } catch { return new NextResponse("bad body", { status: 400 }); }
  const p = ev.payload?.payment?.entity;
  const order = p?.notes?.billing_order;
  if (ev.event !== "payment.captured" || !p || !order || !/^[a-f0-9]{24}$/.test(order)) return NextResponse.json({ ignored: true });
  const o = await B.onlineGet(order);
  if (!o || o.provider !== "razorpay" || o.provider_order_id !== p.order_id) return NextResponse.json({ ignored: true });
  const r = await B.onlineComplete(order, p.id, p.amount / 100);
  return r.error ? NextResponse.json({ error: r.error }, { status: 409 }) : NextResponse.json({ ok: true });
}

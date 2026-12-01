import { NextResponse, type NextRequest } from "next/server";
import { back, linkOk, loadOrder, settle } from "@/lib/payments/return";

// The test gateway's Pay and Cancel buttons. No money moves; the result is recorded as a test payment.
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const ret = linkOk(id, request.nextUrl.searchParams);
  if (!ret) return new NextResponse("This link is not valid", { status: 400 });
  const order = await loadOrder(id);
  if (!order || order.provider !== "test" || order.mode !== "test") return new NextResponse("Not a test payment", { status: 404 });
  const form = await request.formData().catch(() => null);
  const pay = form?.get("action") === "pay";
  const state = await settle(order, async () => pay
    ? { kind: "paid", publicId: id, paymentId: `test_${id}`, amount: Number(order.amount), method: "upi" }
    : { kind: "failed", publicId: id, reason: "Cancelled by the payer" });
  return back(request, ret, state, id);
}

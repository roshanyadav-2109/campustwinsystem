import type { NextRequest } from "next/server";
import { returnFlow } from "@/lib/payments/return";

// The payer comes back from the gateway (GET query, or a POST form from Razorpay and PayU). The payment is proved with the
// gateway itself (signature and a read-back); the page the payer returns to only shows the result.
export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return returnFlow(request, (await ctx.params).id, new URLSearchParams());
}
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const extra = new URLSearchParams();
  try {
    const form = await request.formData();
    form.forEach((v, k) => { if (typeof v === "string" && v.length < 2000) extra.set(k, v); });
  } catch { /* no form */ }
  return returnFlow(request, (await ctx.params).id, extra);
}

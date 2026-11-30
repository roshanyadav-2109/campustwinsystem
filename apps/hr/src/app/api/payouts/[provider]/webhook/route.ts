import { NextResponse, type NextRequest } from "next/server";
import { handleWebhook } from "@/lib/payouts/server";

// Payout providers call this with a payment's new status (/api/payouts/razorpayx|cashfree|payu|decentro/webhook). The payment is found in
// our own table and its organisation's secret checks the signature (see lib/payouts/server.ts). Repeated deliveries change nothing.
export async function POST(request: NextRequest, ctx: { params: Promise<{ provider: string }> }) {
  const { provider } = await ctx.params;
  const raw = await request.text();
  if (raw.length > 200_000) return new NextResponse(null, { status: 413 });
  try {
    const status = await handleWebhook(provider, raw, (n) => request.headers.get(n));
    return status === 200 ? NextResponse.json({ ok: true }) : new NextResponse(null, { status });
  } catch {
    return new NextResponse(null, { status: 500 });   // the provider sends it again
  }
}

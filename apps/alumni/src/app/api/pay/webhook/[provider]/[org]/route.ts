import { NextResponse, type NextRequest } from "next/server";
import { CONNECTORS } from "@/lib/payments/connectors";
import { recordOutcome } from "@/lib/payments";
import { loadOrder } from "@/lib/payments/return";

// One webhook URL per institution and gateway: /api/pay/webhook/<gateway>/<webhook id>. The notice must be signed with THAT
// institution's secret (checked by the connector); an order of another institution is never touched. A repeat is harmless:
// recording is idempotent. 400 = bad signature (do not retry), 500 = could not read the gateway (retry).
export async function POST(request: NextRequest, ctx: { params: Promise<{ provider: string; org: string }> }) {
  const { provider, org } = await ctx.params;
  const conn = CONNECTORS[provider];
  if (!conn?.webhook || !/^[a-f0-9]{24}$/.test(org)) return new NextResponse("Not found", { status: 404 });
  try {
    const out = await conn.webhook(request, async (publicId) => {
      const o = await loadOrder(publicId);
      return o && o.webhook_public_id === org && o.provider === provider ? o : null;
    });
    if (out.kind !== "ignored") await recordOutcome(out);
    return NextResponse.json({ ok: true });
  } catch (e) {
    const bad = e instanceof Error && e.message === "bad signature";
    return new NextResponse(bad ? "Bad signature" : "Try again", { status: bad ? 400 : 500 });
  }
}

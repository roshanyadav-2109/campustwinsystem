import type { NextRequest } from "next/server";
import { handleReturn } from "@/core/payments/return-handler";

// The payer comes back from a gateway that refuses a return address with a query string (HDFC SmartGateway):
// /api/payments/back/<provider>/<payment>/<our signature>/<where to go next>. Whatever the gateway adds is ignored.
type P = { params: Promise<{ provider: string; o: string; s: string; r: string[] }> };
async function back(request: NextRequest, { params }: P) {
  const { provider, o, s, r } = await params;
  return handleReturn(request, provider, o, `/${r.map(decodeURIComponent).join("/")}`, s);
}
export async function POST(request: NextRequest, ctx: P) { return back(request, ctx); }
export async function GET(request: NextRequest, ctx: P) { return back(request, ctx); }

import type { NextRequest } from "next/server";
import { handleReturn } from "@/core/payments/return-handler";

// The payer comes back from the gateway; the link carries the payment (o), where to go next (r) and our signature (s).
async function back(request: NextRequest, provider: string) {
  const q = request.nextUrl.searchParams;
  return handleReturn(request, provider, q.get("o") ?? "", q.get("r") ?? "", q.get("s") ?? "");
}
export async function POST(request: NextRequest, { params }: { params: Promise<{ provider: string }> }) { return back(request, (await params).provider); }
export async function GET(request: NextRequest, { params }: { params: Promise<{ provider: string }> }) { return back(request, (await params).provider); }

import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";

// Opening a notice marks it read (the database only does that for the signed-in person's own notice)
// and goes to the page it is about.
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // A browser looking ahead must never mark anything read.
  if (request.headers.get("next-router-prefetch") || /prefetch/i.test(request.headers.get("purpose") ?? "") || /prefetch/i.test(request.headers.get("sec-purpose") ?? "")) {
    return new NextResponse(null, { status: 204 });
  }
  const ctx = await getCtx();
  let to = "/notifications";
  if (/^\d{1,15}$/.test(id)) {
    const { data } = await loose(ctx.db).rpc("mark_notification_read", { p_id: Number(id) });
    if (typeof data === "string" && data.startsWith("/") && !data.startsWith("//")) to = data;
  }
  return NextResponse.redirect(new URL(to, request.url));
}

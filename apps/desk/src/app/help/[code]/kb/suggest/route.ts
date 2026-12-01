import { NextResponse, type NextRequest } from "next/server";
import { kbSuggest, isCode, tooMany } from "@/lib/kb";

// As-you-type suggestions for the request form: GET /help/<code>/kb/suggest?text=... -> [{slug, title}] (public articles only).
export async function GET(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  const { code } = await ctx.params;
  const head = { "Cache-Control": "no-store" };
  if (!isCode(code)) return NextResponse.json([], { headers: head });
  const ip = req.headers.get("cf-connecting-ip") ?? (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
  if (tooMany(`sg:${ip}`, 40)) return NextResponse.json([], { status: 429, headers: { ...head, "Retry-After": "30" } });
  const text = (req.nextUrl.searchParams.get("text") ?? "").slice(0, 200);
  if (text.trim().length < 4) return NextResponse.json([], { headers: head });
  return NextResponse.json(await kbSuggest(code, text), { headers: head });
}

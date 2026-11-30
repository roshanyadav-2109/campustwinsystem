import { NextResponse, type NextRequest } from "next/server";
import { serviceClient } from "@/lib/service";
import { cleanSrc } from "@/lib/apply-form";

// Short link for an opening (WhatsApp, newspaper ads, notice boards, QR codes): /j/<code>[?src=naukri] goes to its careers page.
export async function GET(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const { data } = await serviceClient("hr").rpc("public_short", { p_code: code.toLowerCase() });
  const t = data as { sub?: string; opening?: number } | null;
  if (!t?.sub || !t.opening) return new NextResponse("This link is not available.", { status: 404, headers: { "Cache-Control": "no-store" } });
  const dest = new URL(`/careers/${t.sub}/${t.opening}`, request.url);
  const src = cleanSrc(request.nextUrl.searchParams.get("src"));
  if (src) dest.searchParams.set("src", src);
  return NextResponse.redirect(dest, { status: 302, headers: { "Cache-Control": "no-store" } });
}

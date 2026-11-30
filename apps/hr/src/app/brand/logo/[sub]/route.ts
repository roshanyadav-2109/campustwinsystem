import { NextResponse, type NextRequest } from "next/server";
import { serviceClient } from "@/lib/service";

// An organisation's logo, by its address. Public (it only shows on the sign-in
// page and inside the product); browsers keep it for a day and the ?v= number
// changes whenever a new logo is saved.
export async function GET(_: NextRequest, { params }: { params: Promise<{ sub: string }> }) {
  const { sub } = await params;
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(sub)) return new NextResponse(null, { status: 404 });
  const { data } = await serviceClient("hr").from("settings").select("logo_data").eq("sub_address", sub).maybeSingle();
  const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(data?.logo_data ?? "");
  if (!m) return new NextResponse(null, { status: 404 });
  const bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
  return new NextResponse(bytes, {
    headers: { "Content-Type": m[1], "Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff" },
  });
}

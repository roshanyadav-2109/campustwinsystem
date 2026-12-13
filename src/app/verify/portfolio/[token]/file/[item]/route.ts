import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/supabase/config";

// A file of a shared portfolio item, through a live share link (no sign-in). The database checks the link
// (not withdrawn, not expired) and that the item is shared; the file opens through a short-lived private link.
export const dynamic = "force-dynamic";
export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string; item: string }> }) {
  const { token, item } = await params;
  const id = Number(item);
  if (!/^[a-f0-9]{48}$/.test(token) || !Number.isInteger(id) || id <= 0) return new NextResponse("This link does not work.", { status: 404 });
  const anon = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { data: key } = await anon.rpc("portfolio_shared_file_key" as never, { p_token: token, p_item: id } as never);
  if (!key) return new NextResponse("This file is not shared, or the link has expired.", { status: 404 });
  const { presignGetNamed } = await import("@/lib/r2");
  const ext = String(key).split(".").pop() ?? "pdf";
  // a share link is its own credential (checked again on every click): the file link is made for no one person, two minutes
  const url = await presignGetNamed(String(key), `portfolio-${id}.${ext}`, false, 120, { user: null });
  return NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}

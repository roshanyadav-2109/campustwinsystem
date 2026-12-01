import { NextResponse, type NextRequest } from "next/server";
import { createClient, ORG_COOKIE, SLUG_RE } from "@/lib/supabase";
import { loose } from "@/lib/loose";

// Remembers the chosen institution (only one the person is staff of) and opens Operations there.
export async function GET(request: NextRequest) {
  const slug = (request.nextUrl.searchParams.get("slug") ?? "").toLowerCase();
  const db = await createClient();
  const { data: list } = await loose(db).rpc("ops_my_institutions");
  const ok = SLUG_RE.test(slug) && ((list ?? []) as { slug: string }[]).some((i) => i.slug === slug);
  const res = NextResponse.redirect(new URL(ok ? "/home" : "/org", request.url), 303);
  if (ok) res.cookies.set(ORG_COOKIE, slug, { httpOnly: true, sameSite: "lax", secure: request.nextUrl.protocol === "https:", path: "/", maxAge: 60 * 60 * 24 * 365 });
  return res;
}

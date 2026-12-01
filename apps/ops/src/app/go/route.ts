import { NextResponse, type NextRequest } from "next/server";
import { ORG_COOKIE, SLUG_RE } from "@/lib/supabase-names";

// Opened from another Eternity product's switcher: /go?org=<campus address>. Remembers the campus and opens the home
// page; the database honours the choice only where the person is a member (otherwise they are asked to choose).
export async function GET(req: NextRequest) {
  const org = (req.nextUrl.searchParams.get("org") ?? "").toLowerCase();
  const res = NextResponse.redirect(new URL("/home", req.url));
  if (SLUG_RE.test(org)) {
    res.cookies.set(ORG_COOKIE, org, { httpOnly: true, sameSite: "lax", secure: req.nextUrl.hostname !== "localhost", path: "/", maxAge: 60 * 60 * 24 * 365 });
  }
  return res;
}

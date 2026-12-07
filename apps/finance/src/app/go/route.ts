import { NextResponse, type NextRequest } from "next/server";
import { ORG_COOKIE } from "@/lib/context";

// Opened from another Eternity product's switcher: /go?org=<organisation id>[&next=<path>]. Remembers the organisation and
// opens the page (home by default; only a path on this site); the database still decides whether this person belongs to it
// (otherwise their first one opens).
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function GET(req: NextRequest) {
  const org = req.nextUrl.searchParams.get("org") ?? "";
  const next = req.nextUrl.searchParams.get("next") ?? "";
  const dest = /^\/(?![/\\])[^\s\\]*$/.test(next) ? next : "/home";   // a path on this site only (no //, backslash or spaces)
  const res = NextResponse.redirect(new URL(dest, req.url));
  if (UUID.test(org)) {
    res.cookies.set(ORG_COOKIE, org.toLowerCase(), { httpOnly: true, sameSite: "lax", secure: req.nextUrl.hostname !== "localhost", path: "/", maxAge: 60 * 60 * 24 * 365 });
  }
  return res;
}

import { NextResponse, type NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { getSession } from "@/lib/session";
import { getFileRoles } from "@/lib/files/file-roles";
import { cookieDomainForHost } from "@/lib/supabase/cookie-domain";
import { authorizeUrl, msConfigured, signOdState } from "@/lib/onedrive";
import { callbackOrigin } from "../../shared";

// Step 1 of connecting an institution's OneDrive: only the head of the institution (or the office, where there is no head) of the current institution may
// start it. The school and the person are bound into a signed, short-lived cookie that the callback checks.
export async function GET(request: NextRequest) {
  const back = (reason: string) => NextResponse.redirect(new URL(`/dashboard/settings/files?onedrive=error&reason=${reason}`, request.url));
  if (!msConfigured()) return back("not_set_up");
  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL("/login?next=/dashboard/settings/files", request.url));
  if (!session.staffId || !(await getFileRoles()).storage) return back("not_allowed");

  const host = request.headers.get("host") || request.nextUrl.host;
  const redirectUri = new URL("/api/onedrive/connect/callback", callbackOrigin(host, request.nextUrl.origin)).toString();
  const state = randomBytes(24).toString("base64url");
  const cookie = await signOdState({ state, schoolId: session.schoolId, staffId: session.staffId, userId: session.userId, origin: request.nextUrl.origin, exp: Date.now() + 600_000 });

  const domain = cookieDomainForHost(host.split(":")[0].toLowerCase());
  const res = NextResponse.redirect(authorizeUrl({ redirectUri, state }));
  res.cookies.set("ms_drive", cookie, { httpOnly: true, secure: request.nextUrl.protocol === "https:", sameSite: "lax", path: "/api/onedrive", maxAge: 600, ...(domain ? { domain } : {}) });
  return res;
}

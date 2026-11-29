import { NextResponse, type NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { getSession } from "@/lib/session";
import { safeNext } from "@/lib/safe-next";
import { cookieDomainForHost } from "@/lib/supabase/cookie-domain";
import { authorizeUrl, msConfigured, signOdPersonalState } from "@/lib/onedrive";
import { callbackOrigin } from "../../shared";

// Step 1 of a student or parent connecting their OWN OneDrive from the homework page, so their hand-ins go there.
// The person is bound into a signed, short-lived cookie that the callback checks.
export async function GET(request: NextRequest) {
  const next = safeNext(request.nextUrl.searchParams.get("next") || "/dashboard/homework");
  const back = (q: string) => NextResponse.redirect(new URL(`${next}${next.includes("?") ? "&" : "?"}${q}`, request.url));
  if (!msConfigured()) return back("onedrive=error&reason=not_set_up");
  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(next)}`, request.url));
  if (session.role !== "student" && session.role !== "guardian") return back("onedrive=error&reason=not_allowed");

  const host = request.headers.get("host") || request.nextUrl.host;
  const redirectUri = new URL("/api/onedrive/personal/callback", callbackOrigin(host, request.nextUrl.origin)).toString();
  const state = randomBytes(24).toString("base64url");
  const cookie = await signOdPersonalState({ state, userId: session.userId, next, origin: request.nextUrl.origin, exp: Date.now() + 600_000 });

  const domain = cookieDomainForHost(host.split(":")[0].toLowerCase());
  const res = NextResponse.redirect(authorizeUrl({ redirectUri, state, selectAccount: true }));
  res.cookies.set("ms_pdrive", cookie, { httpOnly: true, secure: request.nextUrl.protocol === "https:", sameSite: "lax", path: "/api/onedrive/personal", maxAge: 600, ...(domain ? { domain } : {}) });
  return res;
}

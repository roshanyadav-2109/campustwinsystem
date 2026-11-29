import { NextResponse, type NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { getSession } from "@/lib/session";
import { safeNext } from "@/lib/safe-next";
import { cookieDomainForHost } from "@/lib/supabase/cookie-domain";
import { DRIVE_SCOPE, signPersonalState } from "@/lib/gdrive";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

// Step 1 of a student or parent connecting their OWN Google Drive, from the homework page, so their hand-ins
// go to their Drive. The person is bound into a signed, short-lived cookie that the callback checks. On a campus
// subdomain the handshake finishes on the apex, so Google needs one redirect address for every institution.
export async function GET(request: NextRequest) {
  const next = safeNext(request.nextUrl.searchParams.get("next") || "/dashboard/homework");
  const back = (q: string) => NextResponse.redirect(new URL(`${next}${next.includes("?") ? "&" : "?"}${q}`, request.url));
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId || !process.env.GOOGLE_CLIENT_SECRET) return back("pdrive=error&reason=not_set_up");
  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(next)}`, request.url));
  if (session.role !== "student" && session.role !== "guardian") return back("pdrive=error&reason=not_allowed");

  const host = (request.headers.get("host") || request.nextUrl.host).split(":")[0].toLowerCase();
  const onCampus = host !== BASE && host.endsWith("." + BASE);
  const callbackOrigin = onCampus ? `https://${BASE}` : request.nextUrl.origin;
  const redirectUri = new URL("/api/drive/personal/callback", callbackOrigin).toString();

  const state = randomBytes(24).toString("base64url");
  const cookie = await signPersonalState({ state, userId: session.userId, next, origin: request.nextUrl.origin, exp: Date.now() + 600_000 });

  const g = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  g.searchParams.set("client_id", clientId);
  g.searchParams.set("redirect_uri", redirectUri);
  g.searchParams.set("response_type", "code");
  g.searchParams.set("scope", DRIVE_SCOPE);
  g.searchParams.set("access_type", "offline");
  g.searchParams.set("prompt", "consent select_account");
  g.searchParams.set("include_granted_scopes", "false");
  g.searchParams.set("state", state);

  const domain = cookieDomainForHost(host);
  const res = NextResponse.redirect(g);
  res.cookies.set("g_pdrive", cookie, { httpOnly: true, secure: request.nextUrl.protocol === "https:", sameSite: "lax", path: "/api/drive/personal", maxAge: 600, ...(domain ? { domain } : {}) });
  return res;
}

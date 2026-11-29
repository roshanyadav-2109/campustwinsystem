import { NextResponse, type NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { getSession } from "@/lib/session";
import { getFileRoles } from "@/lib/files/file-roles";
import { cookieDomainForHost } from "@/lib/supabase/cookie-domain";
import { DRIVE_SCOPE, signState } from "@/lib/gdrive";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

// Step 1 of connecting an institution's Google Drive: only the head of the institution (or the office, where there is no head) of the current
// institution may start it. The school and the person are bound into a signed, short-lived cookie that the
// callback checks. On a campus subdomain the handshake finishes on the apex, so Google needs one redirect address.
export async function GET(request: NextRequest) {
  const back = (reason: string) => NextResponse.redirect(new URL(`/dashboard/settings/files?drive=error&reason=${reason}`, request.url));
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId || !process.env.GOOGLE_CLIENT_SECRET) return back("not_set_up");
  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL("/login?next=/dashboard/settings/files", request.url));
  if (!session.staffId || !(await getFileRoles()).storage) return back("not_allowed");

  const host = (request.headers.get("host") || request.nextUrl.host).split(":")[0].toLowerCase();
  const onCampus = host !== BASE && host.endsWith("." + BASE);
  const callbackOrigin = onCampus ? `https://${BASE}` : request.nextUrl.origin;
  const redirectUri = new URL("/api/drive/connect/callback", callbackOrigin).toString();

  const state = randomBytes(24).toString("base64url");
  const cookie = await signState({ state, schoolId: session.schoolId, staffId: session.staffId, userId: session.userId, origin: request.nextUrl.origin, exp: Date.now() + 600_000 });

  const g = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  g.searchParams.set("client_id", clientId);
  g.searchParams.set("redirect_uri", redirectUri);
  g.searchParams.set("response_type", "code");
  g.searchParams.set("scope", DRIVE_SCOPE);
  g.searchParams.set("access_type", "offline");
  g.searchParams.set("prompt", "consent");
  g.searchParams.set("include_granted_scopes", "false");
  g.searchParams.set("state", state);

  const domain = cookieDomainForHost(host);
  const res = NextResponse.redirect(g);
  res.cookies.set("g_drive", cookie, { httpOnly: true, secure: request.nextUrl.protocol === "https:", sameSite: "lax", path: "/api/drive", maxAge: 600, ...(domain ? { domain } : {}) });
  return res;
}

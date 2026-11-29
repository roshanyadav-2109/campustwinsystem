import { NextResponse, type NextRequest } from "next/server";
import { randomBytes, createHash } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { cookieDomainForHost } from "@/lib/supabase/cookie-domain";
import { DRIVE_SCOPE, signState, type ConnectState } from "@/lib/gdrive";
import { invitePage } from "../html";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
type Invite = { id: number; school_id: number; school_name: string; email: string; created_by: number; created_user: string };

// A one-time invite to connect an institution's Google Drive (0236). No CampusTwin sign-in is needed: the link
// itself (only its hash is stored) proves the principal or office sent it. Opening it shows what will happen; the
// button starts the same Google flow as Settings → Files, bound to the invite's institution. The callback
// (/api/drive/connect/callback) checks the invite is still open and marks it used.
export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const token = (await params).token ?? "";
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return invitePage("This link does not work", "Ask the person who sent it for a new invite.", undefined, 404);
  const admin = createAdminClient();
  const { data } = await admin.rpc("drive_invite_open" as never, { p_token_hash: createHash("sha256").update(token).digest("hex") } as never);
  const inv = ((data ?? []) as Invite[])[0];
  if (!inv) return invitePage("This invite has expired or was already used", "Ask the principal or the office to send a new invite.", undefined, 410);
  // an invite for OneDrive (0238) opens the Microsoft flow instead
  if ((inv as Invite & { provider?: string }).provider === "microsoft") return NextResponse.redirect(new URL(`/api/onedrive/invite/${token}${request.nextUrl.search}`, request.url));

  if (request.nextUrl.searchParams.get("go") !== "1") {
    return invitePage(`Connect Google Drive for ${inv.school_name}`,
      `${inv.school_name} would like homework files to be kept in a Google Drive you look after.\n`
      + "Sign in with that Google account and allow access. CampusTwin makes one folder there and can only see what is in it; nothing else in the Drive.\n"
      + "Use the institution's own account (not a personal one), so the files stay with the institution.",
      { href: `/api/drive/invite/${token}?go=1`, label: "Continue with Google" });
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId || !process.env.GOOGLE_CLIENT_SECRET) return invitePage("Google Drive is not set up yet", "Please try again later.", undefined, 503);
  const host = (request.headers.get("host") || request.nextUrl.host).split(":")[0].toLowerCase();
  const onCampus = host !== BASE && host.endsWith("." + BASE);
  const callbackOrigin = onCampus ? `https://${BASE}` : request.nextUrl.origin;
  const state = randomBytes(24).toString("base64url");
  // the invite id rides in the signed state; the callback reads it
  const cookie = await signState({ state, schoolId: Number(inv.school_id), staffId: Number(inv.created_by), userId: inv.created_user,
    origin: request.nextUrl.origin, exp: Date.now() + 600_000, invite: Number(inv.id) } as ConnectState & { invite: number });

  const g = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  g.searchParams.set("client_id", clientId);
  g.searchParams.set("redirect_uri", new URL("/api/drive/connect/callback", callbackOrigin).toString());
  g.searchParams.set("response_type", "code");
  g.searchParams.set("scope", DRIVE_SCOPE);
  g.searchParams.set("access_type", "offline");
  g.searchParams.set("prompt", "consent");
  g.searchParams.set("include_granted_scopes", "false");
  g.searchParams.set("login_hint", inv.email);
  g.searchParams.set("state", state);

  const domain = cookieDomainForHost(host);
  const res = NextResponse.redirect(g);
  res.cookies.set("g_drive", cookie, { httpOnly: true, secure: request.nextUrl.protocol === "https:", sameSite: "lax", path: "/api/drive", maxAge: 600, ...(domain ? { domain } : {}) });
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}

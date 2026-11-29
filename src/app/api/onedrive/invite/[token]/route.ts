import { NextResponse, type NextRequest } from "next/server";
import { randomBytes, createHash } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { cookieDomainForHost } from "@/lib/supabase/cookie-domain";
import { authorizeUrl, msConfigured, signOdState } from "@/lib/onedrive";
import { invitePage } from "@/app/api/drive/invite/html";
import { callbackOrigin } from "../../shared";

type Invite = { id: number; school_id: number; school_name: string; email: string; created_by: number; created_user: string; provider: string };

// A one-time invite to connect an institution's OneDrive (0236, 0238). No CampusTwin sign-in is needed: the link
// itself (only its hash is stored) proves the principal or office sent it. The button starts the same Microsoft
// flow as Settings → Files, bound to the invite's institution; the callback marks the invite used.
export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const token = (await params).token ?? "";
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return invitePage("This link does not work", "Ask the person who sent it for a new invite.", undefined, 404);
  const admin = createAdminClient();
  const { data } = await admin.rpc("drive_invite_open" as never, { p_token_hash: createHash("sha256").update(token).digest("hex") } as never);
  const inv = ((data ?? []) as Invite[])[0];
  if (!inv) return invitePage("This invite has expired or was already used", "Ask the principal or the office to send a new invite.", undefined, 410);
  // an invite for Google Drive opens the Google flow instead
  if (inv.provider !== "microsoft") return NextResponse.redirect(new URL(`/api/drive/invite/${token}${request.nextUrl.search}`, request.url));

  if (request.nextUrl.searchParams.get("go") !== "1") {
    return invitePage(`Connect OneDrive for ${inv.school_name}`,
      `${inv.school_name} would like homework files to be kept in a OneDrive you look after.\n`
      + "Sign in with that Microsoft account and allow access. CampusTwin works only in its own folder there (Apps / CampusTwin); it cannot see anything else in the OneDrive.\n"
      + "Use the institution's own account (not a personal one), so the files stay with the institution.",
      { href: `/api/onedrive/invite/${token}?go=1`, label: "Continue with Microsoft" });
  }

  if (!msConfigured()) return invitePage("OneDrive is not set up yet", "Please try again later.", undefined, 503);
  const host = request.headers.get("host") || request.nextUrl.host;
  const state = randomBytes(24).toString("base64url");
  const cookie = await signOdState({ state, schoolId: Number(inv.school_id), staffId: Number(inv.created_by), userId: inv.created_user,
    origin: request.nextUrl.origin, exp: Date.now() + 600_000, invite: Number(inv.id) });

  const domain = cookieDomainForHost(host.split(":")[0].toLowerCase());
  const res = NextResponse.redirect(authorizeUrl({ redirectUri: new URL("/api/onedrive/connect/callback", callbackOrigin(host, request.nextUrl.origin)).toString(), state, loginHint: inv.email }));
  res.cookies.set("ms_drive", cookie, { httpOnly: true, secure: request.nextUrl.protocol === "https:", sameSite: "lax", path: "/api/onedrive", maxAge: 600, ...(domain ? { domain } : {}) });
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}

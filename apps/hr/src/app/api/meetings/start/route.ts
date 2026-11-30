import { NextResponse, type NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { getCtx } from "@/lib/context";
import { meetAuthorizeUrl } from "@/lib/meeting";
import { meetConfig, meetRedirectUri, type MeetKind } from "@/lib/meeting-config";
import { redirectBase } from "@/lib/directory-config";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

// Starts connecting the organisation's calendar for interview video links. Owner or HR Head only (the database checks again when the
// token is saved). Same pattern as the directory connection: a random state in a short-lived cookie shared across the base domain.
export async function GET(request: NextRequest) {
  const back = (m: string) => NextResponse.redirect(new URL(`/settings/meetings?msg=${m}`, request.url));
  const provider = request.nextUrl.searchParams.get("provider");
  if (provider !== "google" && provider !== "microsoft") return back("bad");
  const cfg = meetConfig(provider as MeetKind);
  if (!cfg || !redirectBase().startsWith("https://")) return back("off");
  const ctx = await getCtx();
  if (!ctx.isOwner && !ctx.isHrHead) return back("denied");
  const host = (request.headers.get("host") ?? "").split(":")[0].toLowerCase();
  if (!host.endsWith("." + BASE) && host !== BASE) return back("off");
  const state = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(meetAuthorizeUrl(provider as MeetKind, cfg.id, meetRedirectUri(), state));
  res.cookies.set("hr_meet_oauth", JSON.stringify({ state, provider, org: ctx.org.id, origin: `https://${host}` }), {
    httpOnly: true, secure: true, sameSite: "lax", path: "/api/meetings", maxAge: 600, domain: "." + BASE,
  });
  return res;
}

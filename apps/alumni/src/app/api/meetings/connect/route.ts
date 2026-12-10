import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/context";
import { meetConfig, meetRedirectUri, type MeetKind } from "@/lib/meeting-config";
import { meetAuthorizeUrl } from "@/lib/meeting";

// An office admin starts connecting the institution's Google or Microsoft account (for event video links). Stays OFF until Eternity has
// set the OAuth app values. The one-time state is kept in a short cookie and checked on the way back.
export async function GET(request: NextRequest) {
  const { org, isOfficeAdmin, isOwner, it } = await getCtx();
  const p = request.nextUrl.searchParams.get("provider");
  const kind: MeetKind | null = p === "google" ? "google" : p === "microsoft" ? "microsoft" : null;
  // the IT coordinator (0977) connects from IT settings and comes back there
  const page = request.nextUrl.searchParams.get("from") === "it" ? "/it/settings" : "/office/events";
  const back = (m: string) => NextResponse.redirect(new URL(`${page}?meet=${m}`, request.nextUrl.origin));
  if (!kind || !(isOfficeAdmin || isOwner || it)) return back("denied");
  const cfg = meetConfig(kind);
  if (!cfg) return back("off");
  const state = crypto.randomUUID();
  const res = NextResponse.redirect(meetAuthorizeUrl(kind, cfg.id, meetRedirectUri(request.nextUrl.origin), state));
  res.cookies.set("alum_meet_oauth", JSON.stringify({ state, provider: kind, org: org.id, page }), { httpOnly: true, secure: true, sameSite: "lax", path: "/api/meetings", maxAge: 600 });
  return res;
}

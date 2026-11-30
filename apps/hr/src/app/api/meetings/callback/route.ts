import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase";
import { loose } from "@/lib/loose";
import { MS_MEET_SCOPE } from "@/lib/meeting";
import { meetConfig, meetRedirectUri, type MeetKind } from "@/lib/meeting-config";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

// The provider sends the administrator back here with a one-time code. We swap it for a refresh token and keep that in Vault
// (hr.meeting_connect). The token is never put in a page, a log or a URL.
export async function GET(request: NextRequest) {
  let st: { state?: string; provider?: MeetKind; org?: string; origin?: string } = {};
  try { st = JSON.parse(request.cookies.get("hr_meet_oauth")?.value ?? "{}"); } catch { /* treated as a bad return below */ }
  const origin = typeof st.origin === "string" && new URL(st.origin).hostname.endsWith("." + BASE) ? st.origin : request.nextUrl.origin;
  const back = (m: string) => {
    const r = NextResponse.redirect(new URL(`/settings/meetings?msg=${m}`, origin));
    r.cookies.set("hr_meet_oauth", "", { path: "/api/meetings", maxAge: 0, domain: "." + BASE });
    return r;
  };
  const code = request.nextUrl.searchParams.get("code");
  const cfg = st.provider ? meetConfig(st.provider) : null;
  if (!code || !cfg || !st.org || !st.provider || st.state !== request.nextUrl.searchParams.get("state")) return back("failed");
  const body = new URLSearchParams({ grant_type: "authorization_code", code, client_id: cfg.id, client_secret: cfg.secret, redirect_uri: meetRedirectUri() });
  if (st.provider === "microsoft") body.set("scope", MS_MEET_SCOPE);
  const tokenUrl = st.provider === "google" ? "https://oauth2.googleapis.com/token" : "https://login.microsoftonline.com/organizations/oauth2/v2.0/token";
  try {
    const r = await fetch(tokenUrl, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: body.toString() });
    const j = (await r.json()) as { refresh_token?: string };
    if (!r.ok || !j.refresh_token) return back("norefresh");
    const db = await createClient();
    const { data: u } = await db.auth.getUser();
    const { error } = await loose(db).rpc("meeting_connect", { p_org: st.org, p_provider: st.provider, p_account: u.user?.email ?? null, p_secret: j.refresh_token });
    return back(error ? "denied" : "connected");
  } catch {
    return back("failed");
  }
}

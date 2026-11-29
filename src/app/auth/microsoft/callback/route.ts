import { NextResponse, type NextRequest } from "next/server";
import { cookieDomainForHost } from "@/lib/supabase/cookie-domain";
import { completeSignIn, readClaims, returnOrigin, type SavedSignIn } from "@/app/auth/complete-sign-in";
import { logSignInAttempt } from "@/lib/access-log";
import { MS_AUTHORITY, MS_CONSUMER_TENANT, MS_FILES_SCOPE } from "../ms";
import { keepOneDrive } from "../keep-onedrive";

type MsClaims = { email?: string; name?: string; aud?: string; tid?: string; xms_edov?: boolean | string | number };

// Step 2 of "Continue with Microsoft": Microsoft sends the person back with a
// one-time code. We swap it (with our secret) for Microsoft's signed ID token and
// hand that to Supabase, which checks the signature and opens the session. Who
// they are follows the email on the institutions' records, the same as Google
// (complete-sign-in.ts).
//
// An email is only trusted when Microsoft vouches for it: a personal Microsoft
// account, or an organisation whose ownership of the email's domain Microsoft
// has verified (the xms_edov claim). Otherwise anyone could type someone else's
// email into their own Microsoft tenant and sign in as them.
export async function GET(request: NextRequest) {
  const cookieDomain = cookieDomainForHost(request.headers.get("host"));
  const cookie = { name: "ms_oauth", path: "/auth/microsoft", ...(cookieDomain ? { domain: cookieDomain } : {}) };

  let saved: SavedSignIn | null = null;
  try { saved = JSON.parse(request.cookies.get("ms_oauth")?.value ?? "null"); } catch { saved = null; }

  const fail = async (code: string, detail?: string) => {
    if (detail) console.error("[mscb]", code, detail);
    await logSignInAttempt(request, { ok: false, reason: code, provider: "microsoft", origin: saved?.origin });
    const res = NextResponse.redirect(new URL(`/login?error=${code}`, returnOrigin(saved, request)));
    res.cookies.delete(cookie);
    return res;
  };
  const params = request.nextUrl.searchParams;
  if (params.get("error")) return fail(params.get("error") === "access_denied" ? "microsoft_cancelled" : "microsoft_failed", params.get("error") ?? "");
  const code = params.get("code");
  // no start cookie: it expired (over 10 minutes away) or the return opened in another browser
  if (!saved) return fail("microsoft_expired", "no start cookie");
  if (!code || params.get("state") !== saved.state) return fail("microsoft_failed", "state/code mismatch");

  const scope = saved.files ? `openid email profile offline_access ${MS_FILES_SCOPE}` : "openid email profile";
  const tokenRes = await fetch(`${MS_AUTHORITY}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.MS_CLIENT_ID ?? "",
      client_secret: process.env.MS_CLIENT_SECRET ?? "",
      redirect_uri: new URL("/auth/microsoft/callback", request.nextUrl.origin).toString(),
      grant_type: "authorization_code",
      scope,
    }),
  });
  const tokens = (await tokenRes.json().catch(() => ({}))) as { id_token?: string; refresh_token?: string; scope?: string; error?: string; error_description?: string };
  if (!tokenRes.ok || !tokens.id_token) return fail("microsoft_failed", `token ${tokenRes.status} ${tokens.error ?? ""} ${(tokens.error_description ?? "").slice(0, 60)}`);

  const claims = readClaims<MsClaims>(tokens.id_token);
  const email = claims?.email?.trim().toLowerCase();
  if (!claims || claims.aud !== process.env.MS_CLIENT_ID) return fail("microsoft_failed", "audience");
  const vouched = claims.tid === MS_CONSUMER_TENANT || claims.xms_edov === true || claims.xms_edov === "1" || claims.xms_edov === 1 || claims.xms_edov === "true";
  if (!email || !vouched) return fail("microsoft_unverified", `email=${!!email} tid=${claims.tid} edov=${String(claims.xms_edov)}`);

  const granted = (tokens.scope ?? "").split(" ").map((s) => s.toLowerCase());
  const filesGranted = !!saved.files && !!tokens.refresh_token && granted.some((s) => s.endsWith(MS_FILES_SCOPE.toLowerCase()));

  return completeSignIn({
    provider: "azure", code: "microsoft", idToken: tokens.id_token, email, name: claims.name, saved, request, cookie,
    after: async (who) => {
      // only students and parents hand homework in; nobody else needs their OneDrive kept
      if (!filesGranted || (who.kind !== "student" && who.kind !== "guardian")) return;
      await keepOneDrive(who.userId, { refreshToken: tokens.refresh_token!, email });
    },
  });
}

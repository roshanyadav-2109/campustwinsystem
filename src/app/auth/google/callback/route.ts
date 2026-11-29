import { NextResponse, type NextRequest } from "next/server";
import { cookieDomainForHost } from "@/lib/supabase/cookie-domain";
import { completeSignIn, readClaims, returnOrigin, type SavedSignIn } from "@/app/auth/complete-sign-in";
import { logSignInAttempt } from "@/lib/access-log";

type GoogleClaims = { email?: string; email_verified?: boolean; name?: string; aud?: string };
const DRIVE_FILE = "https://www.googleapis.com/auth/drive.file";

// Step 2 of "Continue with Google": Google sends the person back here with a
// one-time code. We swap it (with our secret) for Google's signed ID token and
// hand that to Supabase, which checks Google's signature and opens the session.
// Who they are follows the email on the institutions' records (complete-sign-in.ts).
//
// Where the institution's files follow sign-in, the same step may also carry
// permission for the person's own Drive: a student or parent then has it kept
// as their Drive connection, so homework goes there with no separate step.
export async function GET(request: NextRequest) {
  const cookieDomain = cookieDomainForHost(request.headers.get("host"));
  const cookie = { name: "g_oauth", path: "/auth/google", ...(cookieDomain ? { domain: cookieDomain } : {}) };

  let saved: SavedSignIn | null = null;
  try { saved = JSON.parse(request.cookies.get("g_oauth")?.value ?? "null"); } catch { saved = null; }

  const fail = async (code: string, detail?: string) => {
    if (detail) console.error("[gcb]", code, detail);
    await logSignInAttempt(request, { ok: false, reason: code, provider: "google", origin: saved?.origin });
    const res = NextResponse.redirect(new URL(`/login?error=${code}`, returnOrigin(saved, request)));
    res.cookies.delete(cookie);
    return res;
  };
  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  // no start cookie: it expired (over 10 minutes away) or the return opened in another browser
  if (!saved) return fail("google_expired", "no start cookie");
  if (!code || params.get("state") !== saved.state) return fail("google_failed", "state/code mismatch");

  // Code -> ID token, straight from Google over TLS.
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID ?? "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      redirect_uri: new URL("/auth/google/callback", request.nextUrl.origin).toString(),
      grant_type: "authorization_code",
    }),
  });
  const tokens = (await tokenRes.json().catch(() => ({}))) as { id_token?: string; access_token?: string; refresh_token?: string; scope?: string; error?: string; error_description?: string };
  if (!tokenRes.ok || !tokens.id_token) return fail("google_failed", `token ${tokenRes.status} ${tokens.error ?? ""} ${(tokens.error_description ?? "").slice(0, 60)}`);

  const claims = readClaims<GoogleClaims>(tokens.id_token);
  const email = claims?.email?.trim().toLowerCase();
  if (!email || !claims?.email_verified || claims.aud !== process.env.GOOGLE_CLIENT_ID) return fail("google_failed", `claims v=${claims?.email_verified} audMatch=${claims?.aud === process.env.GOOGLE_CLIENT_ID}`);

  const driveGranted = !!saved.files && !!tokens.refresh_token && !!tokens.access_token && (tokens.scope ?? "").split(" ").includes(DRIVE_FILE);
  const res = await completeSignIn({
    provider: "google", code: "google", idToken: tokens.id_token, email, name: claims.name, saved, request, cookie,
    after: async (who) => {
      // only students and parents hand homework in; nobody else needs their Drive kept
      if (!driveGranted || (who.kind !== "student" && who.kind !== "guardian")) return;
      const { savePersonalGoogleFromLogin } = await import("@/lib/gdrive");
      await savePersonalGoogleFromLogin(who.userId, { accessToken: tokens.access_token!, refreshToken: tokens.refresh_token!, email });
    },
  });
  // Not kept (staff, owner, not signed in): the token is simply not stored. It is not revoked, because revoking ends
  // the whole grant to CampusTwin for that Google account, which would also cut a Drive the person connected earlier.
  return res;
}

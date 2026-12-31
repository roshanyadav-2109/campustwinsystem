import { NextResponse, type NextRequest } from "next/server";
import { cookieDomainForHost } from "@/lib/supabase/cookie-domain";
import { completeSignIn, readClaims, returnOrigin, type SavedSignIn } from "@/app/auth/complete-sign-in";
import { logSignInAttempt } from "@/lib/access-log";
import { zohoEmail, zohoServer, type ZohoClaims } from "../zoho";

// Step 2 of "Continue with Zoho": Zoho sends the person back with a one-time code, swapped (with our secret) for Zoho's ID token.
// Only an email Zoho says is verified is used; who the person is follows the institutions' records, as with Google.
export async function GET(request: NextRequest) {
  const cookieDomain = cookieDomainForHost(request.headers.get("host"));
  const cookie = { name: "z_oauth", path: "/auth/zoho", ...(cookieDomain ? { domain: cookieDomain } : {}) };
  let saved: SavedSignIn | null = null;
  try { saved = JSON.parse(request.cookies.get("z_oauth")?.value ?? "null"); } catch { saved = null; }

  const fail = async (code: string, detail?: string) => {
    if (detail) console.error("[zcb]", code, detail);
    await logSignInAttempt(request, { ok: false, reason: code, provider: "zoho", origin: saved?.origin });
    const res = NextResponse.redirect(new URL(`/login?error=${code}`, returnOrigin(saved, request)));
    res.cookies.delete(cookie);
    return res;
  };
  const params = request.nextUrl.searchParams, code = params.get("code");
  if (!saved) return fail("zoho_expired", "no start cookie");
  if (!params.get("state") || params.get("state") !== saved.state) return fail("zoho_failed", "state mismatch");
  if (params.get("error")) return fail(params.get("error") === "access_denied" ? "zoho_cancelled" : "zoho_failed", String(params.get("error")).slice(0, 40));
  const server = zohoServer(params.get("accounts-server"));
  if (!code || !server) return fail("zoho_failed", "code/server");

  let tokens: { id_token?: string; error?: string } = {};
  try {
    const r = await fetch(`${server}/oauth/v2/token`, {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({ code, client_id: process.env.ZOHO_CLIENT_ID ?? "", client_secret: process.env.ZOHO_CLIENT_SECRET ?? "", redirect_uri: new URL("/auth/zoho/callback", request.nextUrl.origin).toString(), grant_type: "authorization_code" }),
    });
    tokens = await r.json();
  } catch { return fail("zoho_failed", "token request"); }
  // Zoho answers 200 with { error } when it refuses
  if (!tokens.id_token) return fail("zoho_failed", `token ${String(tokens.error ?? "none").slice(0, 40)}`);
  const who = zohoEmail(readClaims<ZohoClaims>(tokens.id_token), process.env.ZOHO_CLIENT_ID ?? "", saved.nonce);
  if ("why" in who) return fail(`zoho_${who.why}`, who.detail);
  return completeSignIn({ provider: "zoho", code: "zoho", idToken: tokens.id_token, email: who.email, name: who.name, saved, request, cookie });
}

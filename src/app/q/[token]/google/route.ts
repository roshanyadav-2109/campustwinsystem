import { NextResponse, type NextRequest } from "next/server";
import { randomBytes, createHash } from "node:crypto";
import { cookieDomainForHost } from "@/lib/supabase/cookie-domain";
import { TOKEN_RE } from "@/lib/quote-link";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

// "Continue with Google" on a customer's quote page: the same Google handshake as sign-in (state + nonce cookie, the one
// registered callback /auth/google/callback on the apex), marked with the quote. The callback only reads Google's verified
// email and, if it is one the quote was sent to, opens the quote; it never opens a CampusTwin session (src/app/auth/google/callback).
export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TOKEN_RE.test(token)) return new NextResponse("Not found.", { status: 404 });
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) return NextResponse.redirect(new URL(`/q/${token}?e=${encodeURIComponent("Google sign-in is not available here.")}`, request.url));
  const state = randomBytes(24).toString("base64url");
  const nonce = randomBytes(24).toString("base64url");
  const host = (request.headers.get("host") || request.nextUrl.host).split(":")[0].toLowerCase();
  const sub = host !== BASE && host.endsWith("." + BASE);
  const redirectUri = new URL("/auth/google/callback", sub ? `https://${BASE}` : request.nextUrl.origin).toString();
  const google = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  google.searchParams.set("client_id", clientId);
  google.searchParams.set("redirect_uri", redirectUri);
  google.searchParams.set("response_type", "code");
  google.searchParams.set("scope", "openid email profile");
  google.searchParams.set("state", state);
  google.searchParams.set("nonce", createHash("sha256").update(nonce).digest("hex"));
  google.searchParams.set("prompt", "select_account");
  const domain = cookieDomainForHost(host);
  const res = NextResponse.redirect(google);
  res.cookies.set("g_oauth", JSON.stringify({ state, nonce, next: "/", origin: request.nextUrl.origin, quote: token }), {
    httpOnly: true, secure: request.nextUrl.protocol === "https:", sameSite: "lax", path: "/auth/google", maxAge: 600, ...(domain ? { domain } : {}),
  });
  return res;
}

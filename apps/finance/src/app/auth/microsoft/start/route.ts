import { NextResponse, type NextRequest } from "next/server";
import { randomBytes, createHash } from "node:crypto";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

// "Continue with Microsoft" (work, school or personal accounts) for every Eternity product on the base domain uses
// ONE return address, https://<base>/auth/microsoft/callback, which CampusTwin's sign-in service on the base domain
// already handles (the same one campus subdomains use). This route only starts the handshake: a random state
// (against forged returns) and a nonce (against replays) in a short-lived cookie shared across the base domain,
// with where to come back to (this product, and the page asked for).
export async function GET(request: NextRequest) {
  const clientId = process.env.MS_CLIENT_ID;
  if (!clientId) return NextResponse.redirect(new URL("/login?error=microsoft_off", request.url));

  const host = (request.headers.get("host") ?? "").split(":")[0].toLowerCase();
  if (!host.endsWith("." + BASE)) return NextResponse.redirect(new URL("/login?error=microsoft_off", request.url));

  const asked = request.nextUrl.searchParams.get("next") ?? "/home";
  const next = asked.startsWith("/") && !asked.startsWith("//") && !asked.startsWith("/\\") && !asked.startsWith("/login") ? asked : "/home";
  const state = randomBytes(24).toString("base64url");
  const nonce = randomBytes(24).toString("base64url");

  const ms = new URL("https://login.microsoftonline.com/common/oauth2/v2.0/authorize");
  ms.searchParams.set("client_id", clientId);
  ms.searchParams.set("redirect_uri", `https://${BASE}/auth/microsoft/callback`);
  ms.searchParams.set("response_type", "code");
  ms.searchParams.set("response_mode", "query");
  ms.searchParams.set("scope", "openid email profile");
  ms.searchParams.set("state", state);
  ms.searchParams.set("nonce", createHash("sha256").update(nonce).digest("hex"));
  ms.searchParams.set("prompt", "select_account");

  const res = NextResponse.redirect(ms);
  res.cookies.set("ms_oauth", JSON.stringify({ state, nonce, next, origin: `https://${host}`, files: false }), {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/auth/microsoft",
    maxAge: 600,
    domain: "." + BASE,
  });
  // where they started, kept longer than the sign-in itself: a late return still finds its way back
  res.cookies.set("signin_from", `https://${host}`, { httpOnly: true, secure: true, sameSite: "lax", path: "/auth", maxAge: 86400, domain: "." + BASE });
  return res;
}

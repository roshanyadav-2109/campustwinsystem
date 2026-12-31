import { NextResponse, type NextRequest } from "next/server";
import { randomBytes, createHash } from "node:crypto";
import { customHost, liveCustomHost } from "@/lib/web-address";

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
  // On an organisation's own address (0901) the handshake runs on placement.<base>, and the session comes back with a
  // one-time code (src/app/auth/handoff). Arriving here with ?back=: return there, only to a live Placement address.
  if (await customHost(host)) {
    const u = new URL(`https://placement${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${BASE}/auth/microsoft/start`);
    const nx = request.nextUrl.searchParams.get("next");
    if (nx) u.searchParams.set("next", nx);
    u.searchParams.set("back", host);
    return NextResponse.redirect(u);
  }
  const askedBack = request.nextUrl.searchParams.get("back");
  const back = askedBack ? await liveCustomHost(askedBack, "placement") : null;
  if (askedBack && !back) return new NextResponse("Sign-in isn't ready on this address yet. Use placement.campustwin.org for now.", { status: 400, headers: { "content-type": "text/plain; charset=utf-8" } });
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
  res.cookies.set("ms_oauth", JSON.stringify({ state, nonce, next, origin: `https://${back ?? host}`, files: false }), {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/auth/microsoft",
    maxAge: 600,
    domain: "." + BASE,
  });
  // where they started, kept longer than the sign-in itself: a late return still finds its way back
  res.cookies.set("signin_from", `https://${back ?? host}`, { httpOnly: true, secure: true, sameSite: "lax", path: "/auth", maxAge: 86400, domain: "." + BASE });
  return res;
}

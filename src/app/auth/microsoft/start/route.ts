import { NextResponse, type NextRequest } from "next/server";
import { randomBytes, createHash } from "node:crypto";
import { safeNext } from "@/lib/safe-next";
import { cookieDomainForHost } from "@/lib/supabase/cookie-domain";
import { FROM_COOKIE, signInOptions, ownAddressHop, backFromOwnAddress, notReady, pendingFromStart } from "@/app/auth/complete-sign-in";
import { cleanParentCode } from "@/lib/auth/parent-code";
import { MS_AUTHORITY } from "../ms";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

// Step 1 of "Continue with Microsoft" (work, school or personal Microsoft accounts).
// The same as Google: a random `state` (checked on the way back) and a `nonce`
// (tied into Microsoft's ID token, against replays) are kept in a short-lived
// cookie with the page they were trying to reach. On a campus subdomain the
// handshake finishes on the apex, so one redirect address covers every campus.
export async function GET(request: NextRequest) {
  const clientId = process.env.MS_CLIENT_ID;
  if (!clientId) return NextResponse.redirect(new URL("/login?error=microsoft_off", request.url));

  const state = randomBytes(24).toString("base64url");
  const nonce = randomBytes(24).toString("base64url");
  const next = safeNext(request.nextUrl.searchParams.get("next"));

  const host = (request.headers.get("host") || request.nextUrl.host).split(":")[0].toLowerCase();
  // On an institution's own address (0901) the handshake runs on our fixed address, which hands the session back.
  const hop = await ownAddressHop(request, host, "microsoft");
  if (hop) return hop;
  const back = await backFromOwnAddress(request);
  if (back === false) return notReady();
  // "Confirm with Microsoft" for a new browser after a right PIN (1062): the sealed proof rides in the start cookie
  const pin = await pendingFromStart(request, back);
  if (pin === null) return NextResponse.redirect(new URL("/login?error=microsoft_device_unconfirmed", request.url));
  const opts = await signInOptions(back ?? host);
  if (opts && !opts.methods.includes("microsoft")) return NextResponse.redirect(new URL("/login?error=microsoft_off", request.url));

  const isCampusSubdomain = host !== BASE && host.endsWith("." + BASE);
  const callbackOrigin = isCampusSubdomain ? `https://${BASE}` : request.nextUrl.origin;
  const redirectUri = new URL("/auth/microsoft/callback", callbackOrigin).toString();

  const ms = new URL(`${MS_AUTHORITY}/authorize`);
  ms.searchParams.set("client_id", clientId);
  ms.searchParams.set("redirect_uri", redirectUri);
  ms.searchParams.set("response_type", "code");
  ms.searchParams.set("response_mode", "query");
  ms.searchParams.set("scope", "openid email profile");
  ms.searchParams.set("state", state);
  // Microsoft puts this value in the ID token; Supabase is given the raw nonce and checks that its SHA-256 matches.
  ms.searchParams.set("nonce", createHash("sha256").update(nonce).digest("hex"));
  ms.searchParams.set("prompt", "select_account");

  const domain = cookieDomainForHost(host);
  const res = NextResponse.redirect(ms);
  // a parent sign-up code (0511) rides along and is used in the callback once the provider has proven the email
  const parent = cleanParentCode(request.nextUrl.searchParams.get("parent"));
  res.cookies.set("ms_oauth", JSON.stringify({ state, nonce, next, origin: back ? `https://${back}` : request.nextUrl.origin, ...(parent ? { parent } : {}), ...(pin ? { pin } : {}) }), {
    httpOnly: true,
    secure: request.nextUrl.protocol === "https:",
    sameSite: "lax",
    path: "/auth/microsoft",
    maxAge: 600,
    ...(domain ? { domain } : {}),
  });
  // where they started, kept longer than the sign-in itself: a late return still finds its way back
  res.cookies.set(FROM_COOKIE, back ? `https://${back}` : request.nextUrl.origin, { httpOnly: true, secure: request.nextUrl.protocol === "https:", sameSite: "lax", path: "/auth", maxAge: 86400, ...(domain ? { domain } : {}) });
  return res;
}

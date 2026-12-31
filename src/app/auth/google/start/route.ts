import { NextResponse, type NextRequest } from "next/server";
import { randomBytes, createHash } from "node:crypto";
import { safeNext } from "@/lib/safe-next";
import { cookieDomainForHost } from "@/lib/supabase/cookie-domain";
import { FROM_COOKIE, signInOptions, ownAddressHop, backFromOwnAddress, notReady, pendingFromStart } from "@/app/auth/complete-sign-in";
import { cleanParentCode } from "@/lib/auth/parent-code";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

// Step 1 of "Continue with Google": send the person to Google's sign-in page.
// A random `state` (checked on the way back, against forged returns) and a
// `nonce` (tied into Google's ID token, against replays) are kept in a short-
// lived cookie along with the page they were trying to reach.
//
// On a campus subdomain (name.campustwin.org) the whole handshake is completed
// on the base apex (campustwin.org), so Google needs only ONE registered redirect
// URI to cover every campus. The originating subdomain is remembered in the
// cookie (shared across *.campustwin.org) and we return the signed-in user there.
export async function GET(request: NextRequest) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) return NextResponse.redirect(new URL("/login?error=google_off", request.url));

  const state = randomBytes(24).toString("base64url");
  const nonce = randomBytes(24).toString("base64url");
  const next = safeNext(request.nextUrl.searchParams.get("next"));

  const host = (request.headers.get("host") || request.nextUrl.host).split(":")[0].toLowerCase();
  // On an institution's own address (erp.youruni.ac.in, 0901) the whole handshake runs on our fixed address, which hands
  // the session back with a one-time code (src/app/auth/handoff). Google then needs no address of theirs.
  const hop = await ownAddressHop(request, host, "google");
  if (hop) return hop;
  const back = await backFromOwnAddress(request);
  if (back === false) return notReady();
  // "Confirm with Google" for a new browser after a right PIN (1062): the sealed proof rides in the start cookie
  const pin = await pendingFromStart(request, back);
  if (pin === null) return NextResponse.redirect(new URL("/login?error=google_device_unconfirmed", request.url));
  const isCampusSubdomain = host !== BASE && host.endsWith("." + BASE);
  const callbackOrigin = isCampusSubdomain ? `https://${BASE}` : request.nextUrl.origin;
  const redirectUri = new URL("/auth/google/callback", callbackOrigin).toString();

  const google = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  google.searchParams.set("client_id", clientId);
  google.searchParams.set("redirect_uri", redirectUri);
  google.searchParams.set("response_type", "code");
  const opts = await signInOptions(back ?? host);
  if (opts && !opts.methods.includes("google")) return NextResponse.redirect(new URL("/login?error=google_off", request.url));
  google.searchParams.set("scope", "openid email profile");
  google.searchParams.set("state", state);
  // Google puts this value in the ID token; Supabase is given the raw nonce and
  // checks that its SHA-256 matches.
  google.searchParams.set("nonce", createHash("sha256").update(nonce).digest("hex"));
  google.searchParams.set("prompt", "select_account");

  const domain = cookieDomainForHost(host);
  const res = NextResponse.redirect(google);
  // a parent sign-up code (0511) rides along and is used in the callback once the provider has proven the email
  const parent = cleanParentCode(request.nextUrl.searchParams.get("parent"));
  res.cookies.set("g_oauth", JSON.stringify({ state, nonce, next, origin: back ? `https://${back}` : request.nextUrl.origin, ...(parent ? { parent } : {}), ...(pin ? { pin } : {}) }), {
    httpOnly: true,
    secure: request.nextUrl.protocol === "https:",
    sameSite: "lax",
    path: "/auth/google",
    maxAge: 600,
    ...(domain ? { domain } : {}),
  });
  // where they started, kept longer than the sign-in itself: a late return still finds its way back
  res.cookies.set(FROM_COOKIE, back ? `https://${back}` : request.nextUrl.origin, { httpOnly: true, secure: request.nextUrl.protocol === "https:", sameSite: "lax", path: "/auth", maxAge: 86400, ...(domain ? { domain } : {}) });
  return res;
}

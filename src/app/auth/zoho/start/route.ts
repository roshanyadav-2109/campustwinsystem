import { NextResponse, type NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { safeNext } from "@/lib/safe-next";
import { cookieDomainForHost } from "@/lib/supabase/cookie-domain";
import { FROM_COOKIE, signInOptions, ownAddressHop, backFromOwnAddress, notReady, pendingFromStart } from "@/app/auth/complete-sign-in";
import { cleanParentCode } from "@/lib/auth/parent-code";
import { ZOHO_HOME } from "../zoho";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
const PRODUCT = /^(hrms|finance|desk|alumni|placement|admissions|ops)(-sbx)?$/;

// Step 1 of "Continue with Zoho", the same as Google and Microsoft: a random `state` (checked on the way back) and a `nonce` in a
// short-lived cookie with the page they were trying to reach. The handshake always finishes on the apex, so Zoho knows one address.
// The Eternity products (finance.<base>, hrms.<base>, ...) link here with ?app=<product>: they need no Zoho keys of their own.
export async function GET(request: NextRequest) {
  const clientId = process.env.ZOHO_CLIENT_ID;
  const host = (request.headers.get("host") || request.nextUrl.host).split(":")[0].toLowerCase();
  const app = request.nextUrl.searchParams.get("app");
  const product = app && PRODUCT.test(app) ? `https://${app}.${BASE}` : null;
  const off = () => NextResponse.redirect(new URL("/login?error=zoho_off", product ?? request.url));
  if (!clientId || !process.env.ZOHO_CLIENT_SECRET) return off();

  const hop = await ownAddressHop(request, host, "zoho");
  if (hop) return hop;
  const back = await backFromOwnAddress(request);
  if (back === false) return notReady();
  const pin = await pendingFromStart(request, back);
  if (pin === null) return NextResponse.redirect(new URL("/login?error=zoho_device_unconfirmed", request.url));
  if (!product) {
    const opts = await signInOptions(back ?? host);
    if (opts && !opts.methods.includes("zoho")) return off();
  }

  const state = randomBytes(24).toString("base64url"), nonce = randomBytes(24).toString("base64url");
  const next = safeNext(request.nextUrl.searchParams.get("next"));
  const callbackOrigin = host !== BASE && host.endsWith("." + BASE) ? `https://${BASE}` : request.nextUrl.origin;
  const zoho = new URL(`${ZOHO_HOME}/oauth/v2/auth`);
  zoho.searchParams.set("client_id", clientId);
  zoho.searchParams.set("redirect_uri", new URL("/auth/zoho/callback", callbackOrigin).toString());
  zoho.searchParams.set("response_type", "code");
  zoho.searchParams.set("scope", "openid email profile");
  zoho.searchParams.set("state", state);
  zoho.searchParams.set("nonce", nonce);

  const domain = cookieDomainForHost(host);
  const parent = cleanParentCode(request.nextUrl.searchParams.get("parent"));
  const res = NextResponse.redirect(zoho);
  res.cookies.set("z_oauth", JSON.stringify({ state, nonce, next, origin: back ? `https://${back}` : product ?? request.nextUrl.origin, ...(parent ? { parent } : {}), ...(pin ? { pin } : {}) }), {
    httpOnly: true, secure: request.nextUrl.protocol === "https:", sameSite: "lax", path: "/auth/zoho", maxAge: 600, ...(domain ? { domain } : {}),
  });
  // where they started, kept longer than the sign-in itself: a late return still finds its way back
  res.cookies.set(FROM_COOKIE, back ? `https://${back}` : product ?? request.nextUrl.origin, { httpOnly: true, secure: request.nextUrl.protocol === "https:", sameSite: "lax", path: "/auth", maxAge: 86400, ...(domain ? { domain } : {}) });
  return res;
}

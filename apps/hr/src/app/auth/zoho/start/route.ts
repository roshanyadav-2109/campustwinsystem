import { NextResponse, type NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { ZOHO_DCS, ZOHO_SCOPE, zohoAccounts } from "@/lib/accounting";

// Connect the customer's own Zoho Books organisation. Eternity has one Zoho OAuth app (ZOHO_CLIENT_ID / ZOHO_CLIENT_SECRET); each
// organisation signs in to Zoho and approves it, and the tokens for that organisation are kept in the vault.
export async function GET(request: NextRequest) {
  const ctx = await getCtx();
  const back = (e: string) => NextResponse.redirect(new URL(`/payroll/accounting?zoho=${e}`, request.url));
  const id = process.env.ZOHO_CLIENT_ID;
  if (!id || !process.env.ZOHO_CLIENT_SECRET) return back("off");
  const { data: may } = await loose(ctx.db).rpc("acct_zoho_may_connect", { p_org: ctx.org.id });
  if (may !== true) return back("denied");
  const dcAsked = request.nextUrl.searchParams.get("dc") ?? "in";
  const dc = (ZOHO_DCS as readonly string[]).includes(dcAsked) ? dcAsked : "in";
  const state = randomBytes(24).toString("base64url");
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "").split(",")[0];
  const redirect = process.env.ZOHO_REDIRECT_URI || `https://${host}/auth/zoho/callback`;
  const z = new URL(`${zohoAccounts(dc)}/oauth/v2/auth`);
  z.searchParams.set("scope", ZOHO_SCOPE);
  z.searchParams.set("client_id", id);
  z.searchParams.set("response_type", "code");
  z.searchParams.set("access_type", "offline");
  z.searchParams.set("prompt", "consent");
  z.searchParams.set("redirect_uri", redirect);
  z.searchParams.set("state", state);
  const res = NextResponse.redirect(z);
  res.cookies.set("zoho_oauth", JSON.stringify({ state, org: ctx.org.id, dc, redirect }), { httpOnly: true, secure: true, sameSite: "lax", path: "/auth/zoho", maxAge: 600 });
  return res;
}

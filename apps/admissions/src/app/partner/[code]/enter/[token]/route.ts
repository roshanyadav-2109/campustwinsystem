import { NextResponse, type NextRequest } from "next/server";
import { CODE_RE, portalRpc } from "@/lib/portal";
import { setPartnerToken } from "@/lib/partner";

export const dynamic = "force-dynamic";

// An access link made by the admissions head (1058): /partner/<code>/enter/<token>. The token is checked, kept in the portal cookie,
// and the address is left at once (the token does not stay in the address bar).
export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string; token: string }> }) {
  const { code, token } = await params;
  if (!CODE_RE.test(code) || !/^[0-9a-f]{64}$/.test(token)) return new NextResponse("Not found", { status: 404 });
  const { data } = await portalRpc("partner_me", { p_code: code, p_token: token });
  if (!data) return new NextResponse("This link has ended. Ask the admissions office for a new one.", { status: 410, headers: { "content-type": "text/plain; charset=utf-8" } });
  await setPartnerToken(code, token);
  return NextResponse.redirect(new URL(`/partner/${code}`, req.url), 303);
}

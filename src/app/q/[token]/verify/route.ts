import { NextResponse, type NextRequest } from "next/server";
import * as B from "@/lib/billing";
import { TOKEN_RE, proofCookie, requestInfo } from "@/lib/quote-link";
import { cookieDomainForHost } from "@/lib/supabase/cookie-domain";

// Step 2 of the one-time code: a right code opens the quote in this browser for 12 hours.
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TOKEN_RE.test(token)) return new NextResponse("Not found.", { status: 404 });
  const f = await req.formData().catch(() => null);
  const email = String(f?.get("email") ?? "").trim().toLowerCase().slice(0, 200), code = String(f?.get("code") ?? "").trim().slice(0, 12);
  const { ip, ua } = await requestInfo();
  const r = await B.qVerify(token, email, code, ip, ua);
  if (r.error || !r.secret) return NextResponse.redirect(new URL(`/q/${token}?step=code&email=${encodeURIComponent(email)}&e=${encodeURIComponent(r.error ?? "Try again.")}`, req.url), 303);
  const res = NextResponse.redirect(new URL(`/q/${token}`, req.url), 303);
  const domain = cookieDomainForHost(req.headers.get("host"));
  res.cookies.set({ ...proofCookie(token, r.secret), ...(domain ? { domain } : {}) });
  return res;
}

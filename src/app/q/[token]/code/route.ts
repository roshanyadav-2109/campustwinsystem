import { NextResponse, type NextRequest } from "next/server";
import * as B from "@/lib/billing";
import { TOKEN_RE, codeCookie, codeDelivery, requestInfo } from "@/lib/quote-link";

// Step 1 of the one-time code: for one of the quote's emails. No email sender is set up yet, so the code is shown on the
// page in the demo only; on live this route is not offered and refuses.
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TOKEN_RE.test(token)) return new NextResponse("Not found.", { status: 404 });
  const back = (q: string) => NextResponse.redirect(new URL(`/q/${token}?${q}`, req.url), 303);
  const delivery = await codeDelivery();
  if (!delivery) return back("e=" + encodeURIComponent("Codes by email are not available yet. Please continue with Google."));
  const email = String((await req.formData().catch(() => null))?.get("email") ?? "").trim().toLowerCase().slice(0, 200);
  const { ip } = await requestInfo();
  const r = await B.qCode(token, email, ip);
  if (r.error || !r.code) return back("e=" + encodeURIComponent(r.error ?? "Could not make a code."));
  // the email stays out of the address bar: it (and the demo's code) go in a short cookie for this link
  const res = back("step=code");
  res.cookies.set(codeCookie(token, email, r.code));
  return res;
}

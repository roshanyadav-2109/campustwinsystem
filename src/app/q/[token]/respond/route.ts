import { NextResponse, type NextRequest } from "next/server";
import * as B from "@/lib/billing";
import { TOKEN_RE, proofFor, requestInfo } from "@/lib/quote-link";

// Accept (terms tick, name, designation), ask for changes, or decline. The database checks the proof and the quote's state.
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TOKEN_RE.test(token)) return new NextResponse("Not found.", { status: 404 });
  const back = (q: string) => NextResponse.redirect(new URL(`/q/${token}?${q}`, req.url), 303);
  const secret = await proofFor(token);
  if (!secret) return back("e=" + encodeURIComponent("Please confirm your email again."));
  const f = await req.formData().catch(() => null);
  const kind = String(f?.get("kind") ?? "");
  if (!["accept", "changes", "decline"].includes(kind)) return back("e=" + encodeURIComponent("Unknown answer."));
  const { ip, ua } = await requestInfo();
  const r = await B.qRespond(token, secret, kind, {
    name: String(f?.get("name") ?? "").slice(0, 120), designation: String(f?.get("designation") ?? "").slice(0, 120),
    note: String(f?.get("note") ?? "").slice(0, 4000), terms: f?.get("terms") === "yes",
  }, ip, ua);
  if (r.error) return back("e=" + encodeURIComponent(r.error));
  return back("m=" + (kind === "accept" ? "accepted" : kind === "changes" ? "changes" : "declined"));
}

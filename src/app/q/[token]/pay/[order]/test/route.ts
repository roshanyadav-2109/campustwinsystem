import { NextResponse, type NextRequest } from "next/server";
import * as B from "@/lib/billing";
import { TOKEN_RE, proofFor } from "@/lib/quote-link";
import { sandboxReady } from "@/lib/sandbox";

// The demo's test gateway: Pay records a TEST payment (no money), Cancel marks the attempt failed. Demo environment only.
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string; order: string }> }) {
  const { token, order } = await params;
  if (!TOKEN_RE.test(token) || !/^[a-f0-9]{24}$/.test(order) || !(await sandboxReady()) || !(await proofFor(token))) return new NextResponse("Not found.", { status: 404 });
  const o = await B.onlineGet(order);
  if (!o || o.token !== token || o.provider !== "test") return new NextResponse("Not found.", { status: 404 });
  const back = (q: string) => NextResponse.redirect(new URL(`/q/${token}?${q}`, req.url), 303);
  if (o.status !== "created") return back(o.status === "paid" ? "m=paid" : "m=cancelled");
  if (String((await req.formData().catch(() => null))?.get("outcome") ?? "") === "pay") {
    const r = await B.onlineComplete(order, `test_${order}`, Number(o.amount));
    return back(r.error ? "e=" + encodeURIComponent(r.error) : "m=paid");
  }
  await B.onlineFail(order, "Cancelled on the test gateway");
  return back("m=cancelled");
}

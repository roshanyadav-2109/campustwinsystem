import { NextResponse } from "next/server";
import * as B from "@/lib/billing";
import { TOKEN_RE, proofFor } from "@/lib/quote-link";
import { invoiceHtml } from "@/lib/invoice-html";

// The customer's own invoice, to print or save as PDF (the same page Billing prints).
export async function GET(_req: Request, { params }: { params: Promise<{ token: string; id: string }> }) {
  const { token, id } = await params;
  const secret = TOKEN_RE.test(token) ? await proofFor(token) : null;
  const g = secret ? await B.qInvoice(token, secret, Number(id)) : null;
  if (!g?.invoice) return new NextResponse("Not found. Open your quote link again.", { status: 404 });
  return new NextResponse(invoiceHtml(g.invoice), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store" } });
}

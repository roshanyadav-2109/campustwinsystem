import { NextResponse, type NextRequest } from "next/server";
import { can, getConsoleUser, logActivity } from "@/lib/support";
import * as B from "@/lib/billing";
import { invoiceHtml } from "@/lib/invoice-html";

// The invoice to print or save as PDF (Billing, Owner, Admin, Read-only views).
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const u = await getConsoleUser();
  if (!u || !can(u, "money.view")) return new NextResponse("Not allowed.", { status: 403 });
  const g = await B.invoiceGet(u.email, Number((await params).id));
  if (!g.invoice) return new NextResponse("Not found.", { status: 404 });
  await logActivity(u, "billing", "opened invoice", g.invoice.number);
  const download = req.nextUrl.searchParams.get("download") === "1";
  return new NextResponse(invoiceHtml(g.invoice), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
    ...(download ? { "content-disposition": `attachment; filename="${g.invoice.number.replace(/\//g, "-")}.html"` } : {}) } });
}

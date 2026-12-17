import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/context";
import { logAudit } from "@/lib/access";
import { csvCell } from "@/lib/csv";
import { asDate, asGroup, funnelBy } from "@/lib/reports";

export const dynamic = "force-dynamic";

// The funnel by source, campaign and so on as a CSV file, read with the signed-in person's own session.
export async function GET(req: NextRequest) {
  const ctx = await getCtx();
  if (!ctx.isOffice) return new NextResponse("Not found", { status: 404 });
  const q = req.nextUrl.searchParams;
  const by = asGroup(q.get("by") ?? undefined), from = asDate(q.get("from") ?? undefined), to = asDate(q.get("to") ?? undefined);
  const rows = await funnelBy(ctx, by, from, to);
  await logAudit(ctx, "export", "funnel_by", "report", null, by);
  const lines = [["group", "enquiries", "contacted", "interested", "visited", "applied", "fee_paid", "offered", "admitted", "lost", "spent", "per_enquiry", "per_admission"].join(",")];
  for (const r of rows) {
    lines.push([r.label, r.leads, r.contacted, r.interested, r.visited, r.applied, r.fee_paid, r.offered, r.admitted, r.lost, r.cost,
      r.cost != null && r.leads ? Math.round(r.cost / r.leads) : "", r.cost != null && r.admitted ? Math.round(r.cost / r.admitted) : ""].map(csvCell).join(","));
  }
  return new NextResponse("\uFEFF" + lines.join("\r\n") + "\r\n", {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="funnel-by-${by}.csv"`, "Cache-Control": "no-store" },
  });
}

import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { logAudit } from "@/lib/access";
import { csvCell } from "@/lib/csv";
import { decodeSpec, type Result, type Spec } from "../spec";

export const dynamic = "force-dynamic";

// A report as CSV (1059): a built one (?s=) or a saved one (?id=), with the signed-in person's own rights.
export async function GET(req: NextRequest) {
  const ctx = await getCtx();
  if (!ctx.isOffice) return new NextResponse("Not found", { status: 404 });
  const q = req.nextUrl.searchParams;
  let spec: Spec | null = decodeSpec(q.get("s")), name = "report";
  const id = q.get("id");
  if (!spec && id && /^\d{1,18}$/.test(id)) {
    const { data } = await loose(ctx.db).rpc("reports_mine", { p_org: ctx.org.id });
    const r = ((data ?? []) as { id: number; name: string; spec: Spec }[]).find((x) => x.id === Number(id));
    if (r) { spec = r.spec; name = r.name; }
  }
  if (!spec) return new NextResponse("Not found", { status: 404 });
  const { data, error } = await loose(ctx.db).rpc("report_run", { p_org: ctx.org.id, spec: { ...spec, limit: 5000 } });
  if (error || !data) return new NextResponse(error?.message ?? "Not found", { status: 400 });
  const r = data as Result;
  await logAudit(ctx, "export", "custom_report", "report", id ?? null, name);
  const lines = [r.columns.map((c) => csvCell(c.label)).join(","), ...r.rows.map((row) => r.columns.map((c) => csvCell(row[c.key])).join(","))];
  return new NextResponse("\uFEFF" + lines.join("\r\n") + "\r\n", {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name.replace(/[^A-Za-z0-9 _-]/g, "").slice(0, 60) || "report"}.csv"`, "Cache-Control": "no-store" },
  });
}

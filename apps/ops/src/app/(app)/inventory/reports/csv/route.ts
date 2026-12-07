import { getOpsCtx, seesArea } from "@/lib/context";
import { loose } from "@/lib/loose";
import { csvLine } from "@/lib/csv";
import { buildReport, REPORTS } from "@/lib/purchase/reports";

// CSV of one store and purchase report. Row security and the 0850 functions decide which rows come back.
export async function GET(req: Request) {
  const ctx = await getOpsCtx();
  if (!seesArea(ctx, "inventory")) return new Response("Not found", { status: 404 });
  const u = new URL(req.url);
  const what = u.searchParams.get("r") ?? "";
  if (!REPORTS[what]) return new Response("Unknown report", { status: 400 });
  const day = (s: string | null) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);
  const item = /^\d+$/.test(u.searchParams.get("item") ?? "") ? Number(u.searchParams.get("item")) : null;
  const rep = await buildReport(loose(ctx.db), what, { from: day(u.searchParams.get("from")), to: day(u.searchParams.get("to")), item });
  if (!rep) return new Response("Nothing to download", { status: 400 });
  const lines = [csvLine(rep.cols), ...rep.rows.map((r) => csvLine(r))];
  return new Response("﻿" + lines.join("\r\n") + "\r\n", {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="purchase-${what}.csv"`, "Cache-Control": "no-store" },
  });
}

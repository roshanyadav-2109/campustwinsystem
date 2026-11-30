import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { REPORT_FIELDS, argsFrom } from "@/lib/reports";

// A report as a CSV file. The database builds the file (making text that a spreadsheet could run as a
// formula safe) and writes the download to the access log; this only hands it over.
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!REPORT_FIELDS[key]) return new Response("Unknown report.", { status: 404 });
  const ctx = await getCtx();
  const u = new URL(request.url);
  const args = argsFrom(key, (n) => u.searchParams.get(n));
  const { data, error } = await loose(ctx.db).rpc("report", { p_org: ctx.org.id, p_key: key, p_args: args, p_export: true });
  if (error) return new Response(error.message, { status: /cannot open/i.test(error.message) ? 403 : 400 });
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response("﻿" + String(data.csv ?? ""), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${key.replace(/_/g, "-")}-${stamp}.csv"`, "Cache-Control": "no-store" },
  });
}

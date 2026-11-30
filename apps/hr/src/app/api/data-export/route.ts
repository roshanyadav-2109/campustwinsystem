import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { csvLine } from "@/lib/csv";

// One person's own data as a download (the right to access). The database function decides who may
// ask (the person, or HR) and writes the download to the access log. No file is kept.
const scalar = (v: unknown) => (v !== null && typeof v === "object" ? JSON.stringify(v) : v);

function toCsv(doc: Record<string, unknown>): string {
  const lines: string[] = [];
  for (const [section, val] of Object.entries(doc)) {
    lines.push(csvLine([`# ${section}`]));
    if (Array.isArray(val)) {
      const rows = val.filter((r): r is Record<string, unknown> => !!r && typeof r === "object");
      const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
      if (cols.length) {
        lines.push(csvLine(cols));
        for (const r of rows) lines.push(csvLine(cols.map((c) => scalar(r[c]))));
      } else lines.push(csvLine(["(none)"]));
    } else if (val && typeof val === "object") {
      lines.push(csvLine(["field", "value"]));
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) lines.push(csvLine([k, scalar(v)]));
    } else if (val === null || val === undefined) {
      lines.push(csvLine(["(withheld or none)"]));
    } else lines.push(csvLine([val]));
    lines.push("");
  }
  return lines.join("\r\n");
}

export async function GET(request: NextRequest) {
  const ctx = await getCtx();
  const q = request.nextUrl.searchParams;
  const format = q.get("format") === "csv" ? "csv" : "json";
  const db = loose(ctx.db);
  let id: number | null = null;
  const who = (q.get("employee") ?? "").trim();
  const code = (q.get("code") ?? "").trim();
  if (who === "me") id = ctx.employeeId;
  else if (/^\d+$/.test(who)) id = Number(who);
  else if (code) {
    const { data } = await db.from("employee").select("id").eq("org_id", ctx.org.id).eq("code", code.slice(0, 30)).maybeSingle();
    id = (data?.id as number | undefined) ?? null;
  }
  if (!id) return new NextResponse("No such employee.", { status: 404, headers: { "Cache-Control": "no-store" } });
  const { data, error } = await db.rpc("employee_data_export", { p_employee: id, p_format: format });
  if (error || !data) return new NextResponse("You cannot download this person's data.", { status: 403, headers: { "Cache-Control": "no-store" } });
  const stamp = new Date().toISOString().slice(0, 10);
  const name = `my-data-${id}-${stamp}.${format}`;
  const body = format === "csv" ? "﻿" + toCsv(data as Record<string, unknown>) : JSON.stringify(data, null, 2);
  return new NextResponse(body, {
    headers: {
      "Content-Type": format === "csv" ? "text/csv; charset=utf-8" : "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}

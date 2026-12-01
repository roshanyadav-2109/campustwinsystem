import { NextResponse } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";

// Data exports as JSON files. ?mine=1: the signed-in student's own data (plc.my_data_export). ?table=<name>&after=<id>: the owner or
// TPO head exports the organisation one table at a time, 500 rows a file (plc.export_table). The database checks who may and logs it.
const head = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

export async function GET(req: Request) {
  const u = new URL(req.url);
  const c = await getCtx();
  const L = loose(c.db);
  if (u.searchParams.get("mine") === "1") {
    const { data, error } = await L.rpc("my_data_export", { p_org: c.org.id });
    if (error || !data) return new NextResponse("Not available", { status: 403, headers: head });
    return new NextResponse(JSON.stringify(data, null, 2), { headers: { ...head, "Content-Type": "application/json; charset=utf-8", "Content-Disposition": 'attachment; filename="my-placement-data.json"' } });
  }
  const table = u.searchParams.get("table") ?? "";
  const after = Math.max(0, Math.trunc(Number(u.searchParams.get("after")) || 0));
  if (!/^[a-z_]{2,30}$/.test(table)) return new NextResponse("Not found", { status: 404, headers: head });
  const { data, error } = await L.rpc("export_table", { p_org: c.org.id, p_table: table, p_after: after, p_limit: 500 });
  if (error) return new NextResponse(error.message.length < 120 ? error.message : "Not available", { status: 403, headers: head });
  return new NextResponse(JSON.stringify(data ?? []), {
    headers: { ...head, "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="placement-${table}${after ? `-after-${after}` : ""}.json"` },
  });
}

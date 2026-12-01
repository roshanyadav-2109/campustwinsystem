import { NextResponse } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";

// Data export. ?scope=me : the signed-in alumnus's own data as one JSON file (always allowed).
// ?scope=org&table=member&after=0 : one page of an organisation table for the owner or office admin (follow next_after until it is null).
const noStore = { "Cache-Control": "private, no-store" };

export async function GET(req: Request) {
  const u = new URL(req.url);
  const { db, org, memberId, isOfficeAdmin, isOwner } = await getCtx();
  const l = loose(db);
  if (u.searchParams.get("scope") === "org") {
    if (!isOfficeAdmin && !isOwner) return NextResponse.json({ error: "Not allowed" }, { status: 403, headers: noStore });
    const table = u.searchParams.get("table") ?? "";
    const after = Math.max(0, Math.trunc(Number(u.searchParams.get("after") ?? 0)) || 0);
    const { data, error } = await l.rpc("export_table", { p_org: org.id, p_table: table, p_after: after, p_limit: 500 });
    if (error) return NextResponse.json({ error: error.message }, { status: 400, headers: noStore });
    const rows = (data ?? []) as { id: number }[];
    return NextResponse.json({ table, rows, next_after: rows.length === 500 ? rows[rows.length - 1].id : null }, { headers: noStore });
  }
  if (!memberId) return NextResponse.json({ error: "Only a verified alumnus can export their own data." }, { status: 403, headers: noStore });
  const { data, error } = await l.rpc("my_data_export", { p_org: org.id });
  if (error) return NextResponse.json({ error: error.message }, { status: 400, headers: noStore });
  return new NextResponse(JSON.stringify(data, null, 2), { headers: { ...noStore, "Content-Type": "application/json", "Content-Disposition": 'attachment; filename="my-alumni-data.json"' } });
}

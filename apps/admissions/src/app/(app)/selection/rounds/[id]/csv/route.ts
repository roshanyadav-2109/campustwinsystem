import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { logAccess } from "@/lib/access";
import { csvCell } from "@/lib/csv";
import { RESULT, SEAT_CAT, type RoundEntry } from "@/lib/selection";

export const dynamic = "force-dynamic";

// The merit list of one round as a CSV file, read with the signed-in person's own session (the database decides who may read it).
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) return new NextResponse("Not found", { status: 404 });
  const ctx = await getCtx();
  if (!ctx.isOffice) return new NextResponse("Not found", { status: 404 });
  const db = loose(ctx.db);
  const { data: round } = await db.from("round").select("id, no").eq("org_id", ctx.org.id).eq("id", Number(id)).maybeSingle();
  if (!round) return new NextResponse("Not found", { status: 404 });
  const { data, error } = await db.rpc("round_list", { p_org: ctx.org.id, p_round: Number(id) });
  if (error) return new NextResponse("The list could not be read.", { status: 500 });
  const rows = (data ?? []) as RoundEntry[];
  await logAccess(ctx, "export", `round:${id}`, `Merit round ${(round as { no: number }).no}`);
  const head = ["rank", "rank_in_category", "application_no", "name", "category", "disability", "score", "last_exam", "entrance", "test", "interview", "group_discussion", "result", "seat_category", "reason"];
  const lines = [head.join(",")];
  for (const e of rows) {
    const p = e.parts ?? {};
    lines.push([e.rank, e.category_rank, e.app_no, e.full_name, e.category, e.pwd ? "yes" : "", e.score, p.last_exam, p.entrance, p.test, p.interview, p.gd, RESULT[e.result] ?? e.result,
      e.seat_category ? SEAT_CAT[e.seat_category] ?? e.seat_category : "", e.reason].map(csvCell).join(","));
  }
  return new NextResponse("\uFEFF" + lines.join("\r\n") + "\r\n", {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="merit-round-${id}.csv"`, "Cache-Control": "no-store" },
  });
}

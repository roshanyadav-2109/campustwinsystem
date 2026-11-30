import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";

// /api/export/tally?fy=2025-26&part=all|masters|vouchers: Tally XML in TallyPrime's import format. Logged in the audit trail by the database.
export async function GET(req: Request) {
  const { db, org } = await getCtx();
  const sp = new URL(req.url).searchParams;
  const fy = sp.get("fy") ?? "", part = sp.get("part") ?? "all";
  if (!/^\d{4}-\d{2}$/.test(fy) || !["all", "masters", "vouchers"].includes(part)) return new Response("Choose the financial year.", { status: 400 });
  const { data, error } = await loose(db).rpc("export_tally", { p_org: org.id, p_fy: fy, p_part: part });
  if (error || typeof data !== "string") return new Response("Could not make the export.", { status: 400 });
  return new Response(data, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="tally-${part}-${fy}.xml"`,
      "Cache-Control": "no-store",
    },
  });
}

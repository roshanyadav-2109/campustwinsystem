import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { logAudit } from "@/lib/access";
import { csvCell } from "@/lib/csv";

export const dynamic = "force-dynamic";

// One partner's referrals to hand over (1056): only requests the applicant consented to share with this partner, and not withdrawn.
export async function GET(req: NextRequest) {
  const ctx = await getCtx();
  if (!ctx.isCounsellor) return new NextResponse("Not found", { status: 404 });
  const partner = req.nextUrl.searchParams.get("partner") ?? "";
  if (!/^\d{1,18}$/.test(partner)) return new NextResponse("Not found", { status: 404 });
  const { data } = await loose(ctx.db).rpc("loan_requests", { p_org: ctx.org.id, p_partner: Number(partner) });
  const rows = ((data ?? []) as Record<string, unknown>[]).filter((r) => r.status !== "withdrawn");
  await logAudit(ctx, "export", "loan_referrals", "loan_partner", partner, `${rows.length} referrals`);
  const cols = ["ref_no", "full_name", "phone", "email", "programme", "amount", "tenure_months", "status", "consent_at"];
  const lines = [cols.join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))];
  return new NextResponse("\uFEFF" + lines.join("\r\n") + "\r\n", {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="loan-referrals-${partner}.csv"`, "Cache-Control": "no-store" },
  });
}

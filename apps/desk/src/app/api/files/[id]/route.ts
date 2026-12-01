import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { presignGetNamed } from "@/lib/r2";

// A staff download. The attachment row is read through the signed-in person's session, so row security (including confidential
// cases) decides whether it exists for them; the download is logged; the answer is a redirect to a two-minute storage link.
// Works for files from any channel (portal, staff, email: keys under desk/ or mail/att/).
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^\d{1,12}$/.test(id)) return new NextResponse("Not found", { status: 404 });
  const c = await getCtx();
  const db = loose(c.db);
  const { data: a } = await db.from("attachment").select("id, org_id, ticket_id, r2_key, name").eq("id", Number(id)).eq("org_id", c.org.id).maybeSingle();
  if (!a) return new NextResponse("Not found", { status: 404 });
  await db.rpc("access_event", { p_org: c.org.id, p_action: "download", p_entity: "attachment", p_entity_id: String(a.id), p_label: a.name, p_reason: null, p_detail: { ticket: a.ticket_id } });
  return NextResponse.redirect(await presignGetNamed(a.r2_key, a.name, 120), { status: 302, headers: { "Cache-Control": "no-store" } });
}

import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { presignGetNamed } from "@/lib/r2";

// An agent opens an issued certificate's file (0946). The database answers only for a certificate of a campus this help desk
// serves (and the agent's campus limit); the open is logged; the answer is a redirect to a two-minute storage link.
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^\d{1,12}$/.test(id)) return new NextResponse("Not found", { status: 404 });
  const c = await getCtx();
  const db = loose(c.db);
  const { data } = await db.rpc("cert_file", { p_org: c.org.id, p_cert: Number(id) });
  const f = data as { key: string; store: string; name: string } | null;
  if (!f?.key) return new NextResponse("Not found", { status: 404 });
  if (f.store !== "desk") return new NextResponse("This file was uploaded in CampusTwin before certificates moved to Eternity Desk.", { status: 404 });
  await db.rpc("access_event", { p_org: c.org.id, p_action: "download", p_entity: "certificate", p_entity_id: id, p_label: f.name, p_reason: null, p_detail: {} });
  const ext = (/\.([a-z0-9]{1,8})$/i.exec(f.key)?.[1] ?? "pdf").toLowerCase();
  return NextResponse.redirect(await presignGetNamed(f.key, `${f.name}.${ext}`, 120), { status: 302, headers: { "Cache-Control": "no-store" } });
}

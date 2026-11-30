import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { presignGetNamed, storageReady } from "@/lib/r2";

// Opens a piece of promotion evidence through a short-lived link, after row security has said this
// person (HR, the claimant, or a committee member of this file) may see it. Each opening is logged.
export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string; evId: string }> }) {
  const { id, evId } = await params;
  if (!/^\d+$/.test(id) || !/^\d+$/.test(evId) || !storageReady()) return new NextResponse("Not found", { status: 404 });
  const { db: sdb, org } = await getCtx();
  const db = loose(sdb);
  const { data: ev } = await db.from("promotion_evidence").select("storage_key, title").eq("org_id", org.id).eq("case_id", Number(id)).eq("id", Number(evId)).maybeSingle();
  if (!ev) return new NextResponse("Not found", { status: 404 });
  await db.rpc("log_view", { p_org: org.id, p_entity: "promotion_evidence", p_entity_id: evId, p_label: null });
  const url = await presignGetNamed(ev.storage_key, ev.title || "evidence");
  return NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": "private, no-store" } });
}

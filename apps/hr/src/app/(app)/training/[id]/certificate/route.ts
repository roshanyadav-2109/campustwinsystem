import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { presignGetNamed, storageReady } from "@/lib/r2";

// Opens a training certificate through a short-lived link, after row security has said this person
// (HR, the employee, or their manager) may see the record. Each opening is logged.
export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id) || !storageReady()) return new NextResponse("Not found", { status: 404 });
  const { db: sdb, org } = await getCtx();
  const db = loose(sdb);
  const { data: t } = await db.from("training").select("certificate_key, title, employee_id").eq("org_id", org.id).eq("id", Number(id)).maybeSingle();
  if (!t?.certificate_key) return new NextResponse("Not found", { status: 404 });
  await db.rpc("log_view", { p_org: org.id, p_entity: "training_certificate", p_entity_id: id, p_label: null });
  const url = await presignGetNamed(t.certificate_key, t.title || "certificate");
  return NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": "private, no-store" } });
}

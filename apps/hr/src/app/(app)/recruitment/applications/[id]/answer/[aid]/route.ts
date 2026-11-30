import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { presignGetNamed, storageReady } from "@/lib/r2";

// Opens a file a candidate uploaded as an answer, through a short-lived link, after row security has said this person may see the
// application (HR, or a panel member of this candidate's interview). Each opening is logged.
export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string; aid: string }> }) {
  const { id, aid } = await params;
  if (!/^\d+$/.test(id) || !/^\d+$/.test(aid) || !storageReady()) return new NextResponse("Not found", { status: 404 });
  const { db: sdb, org } = await getCtx();
  const db = loose(sdb);
  const { data: w } = await db.from("application_answer").select("file_key, label").eq("org_id", org.id).eq("application_id", Number(id)).eq("id", Number(aid)).maybeSingle();
  if (!w?.file_key) return new NextResponse("Not found", { status: 404 });
  await db.rpc("log_view", { p_org: org.id, p_entity: "candidate_answer_file", p_entity_id: id, p_label: null });
  const url = await presignGetNamed(w.file_key, String(w.label ?? "Answer").slice(0, 60));
  return NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": "private, no-store" } });
}

import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { presignGetNamed, storageReady } from "@/lib/r2";

// Opens a resume through a short-lived link, after row security has said this person (HR, or a
// panel member of this candidate's interview) may see the application. Each opening is logged.
export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id) || !storageReady()) return new NextResponse("Not found", { status: 404 });
  const { db: sdb, org } = await getCtx();
  const db = loose(sdb);
  const { data: a } = await db.from("application").select("resume_key, applicant_id").eq("org_id", org.id).eq("id", Number(id)).maybeSingle();
  if (!a?.resume_key) return new NextResponse("Not found", { status: 404 });
  const { data: p } = await db.from("applicant").select("full_name").eq("org_id", org.id).eq("id", a.applicant_id).maybeSingle();
  await db.rpc("log_view", { p_org: org.id, p_entity: "candidate_resume", p_entity_id: id, p_label: null });
  const url = await presignGetNamed(a.resume_key, `Resume ${p?.full_name ?? "candidate"}`);
  return NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": "private, no-store" } });
}

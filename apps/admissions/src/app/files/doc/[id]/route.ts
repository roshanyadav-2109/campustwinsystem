import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { logAccess } from "@/lib/access";
import { presignGetNamed, storageReady } from "@/lib/r2";

export const dynamic = "force-dynamic";

// The office opens an applicant's document: the database says whether this person may (doc_can_open), the opening is logged, and the
// short link carries the same check so the file route runs it again with this person's own session.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) return new NextResponse("Not found", { status: 404 });
  const ctx = await getCtx();
  if (!ctx.isOffice) return new NextResponse("Not found", { status: 404 });
  const { data: key } = await loose(ctx.db).rpc("doc_can_open", { p_org: ctx.org.id, p_doc: Number(id) });
  if (!key || typeof key !== "string") return new NextResponse("Not found", { status: 404 });
  if (!storageReady()) return new NextResponse("File storage is not set up yet.", { status: 503 });
  const { data: row } = await loose(ctx.db).from("application_doc").select("label, file_name").eq("id", Number(id)).maybeSingle();
  const name = String((row as { file_name?: string; label?: string } | null)?.file_name ?? (row as { label?: string } | null)?.label ?? "document");
  await logAccess(ctx, "download", `application_doc:${id}`, name);
  try {
    const url = await presignGetNamed(key, name, 120, { user: ctx.userId, check: { f: "doc_can_open", sc: "adm", a: { p_org: ctx.org.id, p_doc: Number(id) } } });
    return NextResponse.redirect(url, 303);
  } catch {
    return new NextResponse("The file could not be opened.", { status: 500 });
  }
}

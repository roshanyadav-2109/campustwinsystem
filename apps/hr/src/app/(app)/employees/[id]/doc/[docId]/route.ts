import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/context";
import { presignGetNamed, storageReady } from "@/lib/r2";

// Opens a document through a short-lived link, after row security has said this
// person may see it. Each opening is written to the access log.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string; docId: string }> }) {
  const { id, docId } = await params;
  if (!/^\d+$/.test(id) || !/^\d+$/.test(docId) || !storageReady()) return new NextResponse("Not found", { status: 404 });
  const { db, org } = await getCtx();
  const { data: doc } = await db.from("document").select("storage_key, title, employee_id")
    .eq("org_id", org.id).eq("id", Number(docId)).eq("employee_id", Number(id)).maybeSingle();
  if (!doc) return new NextResponse("Not found", { status: 404 });
  const { error } = await db.rpc("note_private_view", { p_org: org.id, p_employee: doc.employee_id, p_what: "document_open" });
  if (error) return new NextResponse("Not found", { status: 404 });
  const url = await presignGetNamed(doc.storage_key, doc.title || "document");
  return NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": "private, no-store" } });
}

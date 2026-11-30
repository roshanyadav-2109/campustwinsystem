import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/context";
import { presignGetNamed, storageReady } from "@/lib/r2";

// A photo is opened through a short-lived link, after row security has said this person may see the
// employee. The same address serves the list, the record and the payslip header.
export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id) || !storageReady()) return new NextResponse("Not found", { status: 404 });
  const { db, org } = await getCtx();
  const { data } = await db.from("employee").select("photo_key").eq("org_id", org.id).eq("id", Number(id)).maybeSingle();
  if (!data?.photo_key) return new NextResponse("Not found", { status: 404 });
  const url = await presignGetNamed(data.photo_key, "photo", 600);
  return NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": "private, max-age=300" } });
}

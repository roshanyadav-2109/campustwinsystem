import { NextResponse, type NextRequest } from "next/server";
import { CODE_RE, portalRpc, portalToken } from "@/lib/portal";
import { presignGetNamed, storageReady } from "@/lib/r2";

export const dynamic = "force-dynamic";

// An applicant opens their own uploaded file: the portal session decides, then a short link (two minutes) is made.
export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string; docId: string }> }) {
  const { code, docId } = await params;
  if (!CODE_RE.test(code) || !/^\d{1,18}$/.test(docId)) return new NextResponse("Not found", { status: 404 });
  const token = await portalToken();
  if (!token) return NextResponse.redirect(new URL(`/apply/${code}`, req.url), 303);
  const { data } = await portalRpc<{ key: string; name: string; type: string; org_id: string } | null>("portal_doc_file", { p_code: code, p_token: token, p_doc: Number(docId) });
  if (!data) return new NextResponse("Not found", { status: 404 });
  if (!storageReady()) return new NextResponse("File storage is not set up yet.", { status: 503 });
  try {
    const url = await presignGetNamed(data.key, data.name, 120, { user: null });
    return NextResponse.redirect(url, 303);
  } catch {
    return new NextResponse("The file could not be opened.", { status: 500 });
  }
}

import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Open one homework file. The database decides whether the signed-in person may
// (0233 homework_file_get). Files in CampusTwin storage open through a short-lived
// link; files in the institution's Google Drive are streamed through, so nobody
// needs access to that Drive. A video or audio link lasts 30 minutes so seeking keeps working while it plays.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return new NextResponse("Not found", { status: 404 });
  const supabase = await createClient();
  const { data } = await supabase.rpc("homework_file_get" as never, { p_id: id } as never);
  const f = ((data ?? []) as { provider: string; ref: string | null; school_id: number; name: string; mime: string }[])[0];
  if (!f?.ref) return new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  const download = request.nextUrl.searchParams.get("download") === "1";

  if (f.provider === "r2") {
    const { presignGetNamed } = await import("@/lib/r2");
    const res = NextResponse.redirect(await presignGetNamed(f.ref, f.name, download, /^(video|audio)\//.test(f.mime) && !download ? 1800 : 60));
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  }

  const { driveStream } = await import("@/lib/gdrive");
  const res = await driveStream(Number(f.school_id), f.ref, request.headers.get("range"));
  if (res.ok || res.status === 206) {
    const safe = f.name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
    res.headers.set("Cache-Control", "private, no-store");
    res.headers.set("Content-Disposition", `${download ? "attachment" : "inline"}; filename="${safe}"; filename*=UTF-8''${encodeURIComponent(f.name)}`);
  }
  return res;
}

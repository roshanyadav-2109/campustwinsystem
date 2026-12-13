import { NextResponse, type NextRequest } from "next/server";
import { openHomeworkFile } from "@/lib/files/homework-files";

// Open one homework file. The database decides whether the signed-in person may (0233 homework_file_get); the file then
// opens through a short signed link on the media address (or the institution's own address) that works only in this
// person's own session and checks homework_file_get again (src/app/files/g/[token]).
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return new NextResponse("Not found", { status: 404 });
  const download = request.nextUrl.searchParams.get("download") === "1";
  const res = await openHomeworkFile(id, download);
  if (download && res.status < 400) { const { logAccess } = await import("@/lib/access-log"); await logAccess("download", "Homework file", `File ${id}`, id); }
  return res;
}

import { NextResponse, type NextRequest } from "next/server";
import { openHomeworkFile } from "@/lib/files/homework-files";

// Open one homework file. The database decides whether the signed-in person may
// (0233 homework_file_get). Files in CampusTwin storage open through a short-lived
// link; files in the institution's Google Drive, or in a student's own Drive (0235),
// are streamed through, so nobody needs access to that Drive. A video or audio link
// lasts 30 minutes so seeking keeps working while it plays. A file the student has
// removed from their Drive opens from the school's copy when one was kept.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return new NextResponse("Not found", { status: 404 });
  return openHomeworkFile(id, request.headers.get("range"), request.nextUrl.searchParams.get("download") === "1");
}

import type { NextRequest } from "next/server";
import { homeworkFileBytes } from "@/lib/files/homework-files";

// The bytes of one homework file, for the in-app Word / Excel / PowerPoint preview. The same permission check as opening it
// (0233 homework_file_get); the file is read here from CampusTwin storage and passed on, so the browser reads it from this
// site only: no outside viewer and no link ever sees it. Previews stop at 15 MB.
const MAX = 15 * 1024 * 1024;
const H = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return new Response("Not found", { status: 404, headers: H });
  const f = await homeworkFileBytes(id);
  if (!f) return new Response("Not found", { status: 404, headers: H });
  if (f.size > MAX) { await f.body.cancel(); return new Response("Too big to preview", { status: 413, headers: H }); }
  return new Response(f.body, { status: 200, headers: { ...H, "Content-Type": "application/octet-stream", "Content-Length": String(f.size) } });
}

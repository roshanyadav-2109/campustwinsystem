import type { NextRequest } from "next/server";
import { openHomeworkFile } from "@/lib/files/homework-files";

// The bytes of one homework file, for the in-app Word / Excel / PowerPoint preview.
// The same permission check as opening it (0233 homework_file_get, inside
// openHomeworkFile). A file in CampusTwin storage is fetched here from its short-lived
// link and passed on, so the browser reads it from this site only: no outside viewer
// and no public link ever sees the file. Previews stop at 15 MB.
const MAX = 15 * 1024 * 1024;
const H = { "Cache-Control": "private, no-store" };

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return new Response("Not found", { status: 404, headers: H });
  let res = await openHomeworkFile(id, null, false);
  const to = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
  if (to) res = await fetch(to);
  if (!res.ok || !res.body) return new Response(res.status === 404 ? "Not found" : "This file can't be opened now.", { status: res.status === 404 ? 404 : 502, headers: H });
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > MAX) { await res.body.cancel(); return new Response("Too big to preview", { status: 413, headers: H }); }
  return new Response(res.body, { status: 200, headers: { ...H, "Content-Type": "application/octet-stream", ...(len ? { "Content-Length": String(len) } : {}) } });
}

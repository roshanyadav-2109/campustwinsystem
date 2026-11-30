import { NextResponse, type NextRequest } from "next/server";
import { chatDb } from "@/lib/chat";

// A conversation as a text file, for the people in it (the database refuses anyone else and logs the export).
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const c = Number(request.nextUrl.searchParams.get("c"));
  if (!Number.isInteger(c) || c <= 0) return new NextResponse("Bad request", { status: 400 });
  const { ldb, org } = await chatDb();
  const { data, error } = await ldb.rpc("chat_export", { p_org: org, p_conv: c });
  if (error || !data) return new NextResponse("This conversation is not available.", { status: 403 });
  const when = (t: string) => new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour12: false });
  const lines = (data.rows as { at: string; name: string; text: string; file: string | null }[]).map(
    (r) => `[${when(r.at)}] ${r.name}: ${r.text}${r.file ? ` (file: ${r.file})` : ""}`);
  const title = String(data.title);
  const body = `${title}\r\n${"=".repeat(title.length)}\r\n\r\n${lines.join("\r\n")}\r\n`;
  const name = title.replace(/[^A-Za-z0-9 _-]/g, "").trim().replace(/\s+/g, "-") || "chat";
  return new NextResponse(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.txt"`, "Cache-Control": "no-store" },
  });
}

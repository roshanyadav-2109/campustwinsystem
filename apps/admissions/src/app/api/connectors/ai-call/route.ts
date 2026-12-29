import { NextResponse, type NextRequest } from "next/server";
import { settleCall } from "@/lib/ai-calling";

export const dynamic = "force-dynamic";
// The calling company says a call changed (1173). It does not sign its messages, so only the call's id is taken from it and we ask the company ourselves.
export async function POST(req: NextRequest) {
  if (Number(req.headers.get("content-length") ?? 0) > 512 * 1024) return NextResponse.json({ error: "body too large" }, { status: 413 });
  const text = await req.text();
  if (text.length > 512 * 1024) return NextResponse.json({ error: "body too large" }, { status: 413 });
  let id = "";
  try { const j = JSON.parse(text); id = String(j?.id ?? j?.execution_id ?? ""); } catch { /* not ours */ }
  const r = await settleCall(id);
  return NextResponse.json({ ok: r !== "unknown" }, { status: r === "unknown" ? 404 : 200, headers: { "cache-control": "no-store" } });
}

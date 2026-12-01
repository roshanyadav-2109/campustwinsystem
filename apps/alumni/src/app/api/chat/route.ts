import { NextResponse } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";

// Polling for a conversation: messages after an id. The database checks the person is in the conversation; nothing is cached.
export async function GET(req: Request) {
  const u = new URL(req.url);
  const thread = Number(u.searchParams.get("thread")), after = Number(u.searchParams.get("after") ?? 0);
  if (!Number.isInteger(thread) || thread <= 0 || !Number.isInteger(after) || after < 0) return NextResponse.json([], { status: 400 });
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("chat_messages", { p_org: org.id, p_thread: thread, p_after: after, p_limit: 100 });
  if (error) return NextResponse.json([], { status: 403, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json(data ?? [], { headers: { "Cache-Control": "private, no-store" } });
}
